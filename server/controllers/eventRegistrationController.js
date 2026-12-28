import { emitAgentEvent } from '../lib/agentEvents.js'; // v4.1316 — eventos para el AI Agent Command Center
// ════════════════════════════════════════════════════════════════════
// Inscripciones a un evento — flujo público — v4.983.0
//
// El público elige su categoría, llena el formulario que esa categoría define,
// agrega acompañantes si aplica y paga con Stripe. Todo cuelga de un `eventId`:
// la XII Feria de Valledupar no comparte inscripciones, precios ni formularios
// con las ediciones siguientes.
//
// Reglas del módulo:
//
// - **El precio no viene del navegador, nunca.** Se calcula en el servidor a
//   partir de la categoría y se CONGELA en la inscripción (`pricing`). El
//   checkout lee esa foto guardada, no la configuración viva: así el
//   administrador puede cambiar el precio o la moneda de una categoría sin
//   afectar a quien ya se inscribió.
// - **La confirmación la da el webhook, no el navegador.** El retorno de Stripe
//   sólo sirve para mostrar el estado; quien pasa la inscripción a "Pago
//   confirmado" es `/api/payments/webhook`.
// - **Moneda doble.** Si la categoría publica en pesos y la pasarela liquida en
//   dólares, se guardan el valor original, el convertido y la tasa usada.
// - **Reconocer una sesión no es ofrecerla** (v4.983). La audiencia decide a
//   quién se le OFRECE «¿ya tienes cuenta?»; a quien YA entró se le reconoce
//   la sesión en cualquier categoría. Pedirle una segunda contraseña a quien
//   ya tiene cuenta es una contradicción, y con la de asistente además un
//   callejón: escribir una distinta lo mandaba a un 409.
// - **Se reutiliza la cuenta y el webhook de Stripe que ya existen.** No hay
//   integración nueva: la Checkout Session viaja con
//   `metadata.type = 'event_registration'`.
//
// Persistencia: tablas creadas en runtime (ver `ensureEventRegistrationSchema`),
// fuera de Prisma. Ninguna operación de este archivo es destructiva.
// ════════════════════════════════════════════════════════════════════
import Stripe from 'stripe';
import db from '../lib/db.js';
import EmailService from '../services/EmailService.js';
import { ensureEventRegistrationSchema } from '../lib/ensureEventRegistrationSchema.js';
import {
    STATUS, STATUSES, SETTLED_STATUSES, COMMITTED_STATUSES,
    toStripeAmount, ZERO_DECIMAL, formatMoney, buildFormSchema, validateAnswers, validateCompanion,
    categoryWindow, resolveCharge, deriveSystemTags, SYSTEM_TAG_KEYS,
    COMPANION_FIELDS, randomCodeSuffix, tariffVersionOf,
    resolveAudienceHint, resolveCtaButtons, normalizeCtaConfig,
    validateCredentials, PASSWORD_MIN, accountLinkingFor, audienceOfCategory,
    rotaryCatalogFor, defaultAnswersFor,
} from '../lib/eventRegistrationSpec.js';
// v4.980 — El recargo que paga quien se inscribe. Se SUMA al precio congelado,
// al revés que la retención de los aportes, que se descuenta del receptor.
// Alcanza a las TRES audiencias —nacional, internacional y CADRE—: no depende
// de la categoría sino del flujo, así que una categoría nueva lo hereda sola.
import { buildChargeLines, computeSurcharge, describeSurcharge, resolveSurchargeRates, surchargeEnabled } from '../lib/checkoutSurcharge.js';
import { getSurchargeConfig } from '../lib/checkoutSurchargeStore.js';
// v4.1251 — PayPal de la plataforma (COLROTARIOS) como vía POR DEFECTO, con la
// tarjeta como alternativa. Se reutiliza lo de los aportes —el interruptor de
// Métodos de pago, la cuenta, la conversión a la vista y la lectura de la
// captura— en vez de escribir un segundo criterio.
import { normalizeCurrency, roundMoney } from '../lib/money.js';
import { resolvePaypalCharge, MOTIVOS_MONEDA, parseCapture } from '../lib/paypalSpec.js';
import { isFairPayment, FAIR_CARD_ONLY } from '../lib/fairPaymentPolicy.js';
import {
    paypalConfigured, createPaypalOrder, capturePaypalOrder, getPaypalOrder, paypalEnv,
} from '../lib/paypalService.js';
import { isMethodOffered } from '../lib/paymentMethods.js';
import { getPaymentMethods } from '../lib/paymentMethodsStore.js';
import { getEffectiveRates } from '../lib/fxRatesStore.js';
import {
    resolveEventPaymentOptions, pickEventPaymentMethod, paypalCustomIdFor,
    registrationIdFromCustomId, paypalPaymentKey,
} from '../lib/eventPaymentMethods.js';
import store, {
    clean, isEmail, loadEvent, ensureEdition, listCategories, findCategory,
    categoryUsage, findRegistration, listCompanions, replaceCompanions,
    toPublicRegistration, recordHistory, recordMessage, recordPayment,
    assignRegistrationCode,
} from '../lib/eventRegistrationStore.js';
import {
    ensureAttendeeAccount, ensurePendingAccountFor, linkRegistrationToAccount,
    attachOrphanRegistrations, sendVerificationEmail, ATTENDEE_PATH,
    issueAttendeeSession,
    identityFromRequest, prefillForIdentity, linkAttendeeAccountTo,
} from './eventAttendeeController.js';

console.log('[eventRegistrationController] v4.1483.0 cargado — la Feria de Proyectos cobra SÓLO con tarjeta (Stripe): PayPal no se ofrece ni se acepta en sus inscripciones; el Distrito 4281 lo conserva.');
console.log('[eventRegistrationController] v4.1310.0 cargado — confirmación MANUAL del pago de una inscripción (transferencia, consignación, COLROTARIOS…) con comprobante adjunto: deja su fila de pago y termina en el mismo final que Stripe y PayPal.');
console.log('[eventRegistrationController] v4.1251.0 cargado — el pago de la inscripción va POR DEFECTO por el PayPal de la plataforma (COLROTARIOS) cuando está activado en Métodos de pago y puede cobrar la moneda —convertida a la vista con la tasa del día si hace falta—; la tarjeta (Stripe) queda como alternativa.');
console.log('[eventRegistrationController] v4.709.0 cargado — inscripciones por categoría; el botón principal de la ficha lo decide el IDIOMA activo del sitio (es-CO → nacional, resto → internacional), CADRES siempre visible, formulario bloqueado por categoría, acompañantes, multimoneda y pago por Stripe. El formulario ya no pide el idioma y crea la cuenta de Asistente al Evento con la que se consulta la inscripción. El esquema se comprueba con 2 consultas en vez de ejecutar 62 sentencias en cada arranque en frío. Quien ya tiene cuenta (Gestor de Proyectos) se inscribe al Registro Nacional con esa misma sesión, sin crear otra contraseña; la audiencia de la categoría se deduce del botón que lleva a ella o de su clave cuando la categoría no la declara. El paso 1 pide ubicación y datos rotarios, con listas cuando el país declarado es Colombia y texto libre fuera; el rol EN LA FERIA reemplaza al cargo dentro de Rotary. Cada bloque del paso decide sus columnas: ubicación y club van a tres, como en Postular Proyecto.');

const getStripe = () => new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_12345');

/** La moneda que la cuenta de PayPal puede recibir. VACÍA = la que venga: la
 *  misma lectura que los aportes, para que las dos vías digan lo mismo. */
const paypalSettlement = () => normalizeCurrency(process.env.PAYPAL_CURRENCY || '');

/**
 * Con qué se puede pagar un cobro en `currency`, y cuál va por defecto.
 *
 * NUNCA lanza: corre al abrir el formulario y al cobrar. Si no se puede saber
 * si PayPal está disponible, se degrada a la tarjeta —no poder ofrecer PayPal
 * es mucho menos grave que dejar a alguien sin poder pagar su inscripción—.
 */
export const paymentOptionsFor = async (currency, { clubId = null, eventId = null } = {}) => {
    // v4.1483 — La Feria de Proyectos cobra SÓLO con tarjeta (Stripe).
    if (await isFairPayment({ clubId, eventId })) return resolveEventPaymentOptions({ blockedReason: FAIR_CARD_ONLY });
    let offered = false;
    let plan = null;
    try {
        offered = paypalConfigured() && isMethodOffered('paypal', await getPaymentMethods(), process.env);
        if (offered) {
            plan = resolvePaypalCharge({
                currency, settlement: paypalSettlement(), rates: await getEffectiveRates(),
            });
        }
    } catch (err) {
        console.warn('[event-registrations] disponibilidad de PayPal no resuelta:', err?.message);
        offered = false;
    }
    return resolveEventPaymentOptions({ paypalOffered: offered, plan, env: paypalEnv() });
};
const DEFAULT_FRONTEND_URL = 'https://app.clubplatform.org';
const PLATFORM_SENDER = '"Registro de eventos" <noreply@clubplatform.org>';

export { STATUS };

/** Estados desde los que se puede retomar una inscripción sin duplicarla. */
const RESUMABLE = [STATUS.DRAFT, STATUS.STARTED, STATUS.PENDING, STATUS.FAILED, STATUS.EXPIRED];

const resolveOrigin = (req, returnUrl) => {
    if (returnUrl && /^https?:\/\//.test(returnUrl)) return returnUrl.replace(/\/$/, '');
    const headerOrigin = req.headers?.origin;
    if (headerOrigin && /^https?:\/\//.test(headerOrigin)) return headerOrigin.replace(/\/$/, '');
    return DEFAULT_FRONTEND_URL;
};

/** Referencia corta que el asistente puede citar antes incluso de pagar. */
const buildPublicRef = () => `EV-${randomCodeSuffix(6)}`;

// ── Disponibilidad ───────────────────────────────────────────────────

/**
 * Estado de una categoría de cara al público: si está abierta, cuánto cupo
 * queda y cuántos asientos ocupa cada inscripción (titular + acompañantes).
 */
const decorateCategory = async (eventId, category, edition, surchargeConfig = null) => {
    const window = categoryWindow(category);
    const usage = category.capacity ? await categoryUsage(eventId, category.key) : { seats: 0, registrations: 0 };
    const remaining = category.capacity ? Math.max(0, category.capacity - usage.seats) : null;
    const charge = resolveCharge({ category, companionsCount: 0, fx: edition?.fx });

    // v4.980 — Las TASAS del recargo, en la moneda de ESTA categoría. Van por
    // categoría y no una sola vez en la respuesta porque la nacional puede
    // cobrar en pesos y la internacional en dólares, y el componente fijo de
    // una tarifa sólo significa algo en su moneda. Es lo que hace que las tres
    // audiencias —nacional, internacional y CADRE— lo hereden solas.
    const activo = surchargeConfig ? surchargeEnabled(surchargeConfig, 'event_registration') : false;
    const surcharge = {
        enabled: activo,
        lines: activo
            ? resolveSurchargeRates(surchargeConfig, { currency: category.currency })
                .map(r => ({ key: r.key, label: r.label, percent: r.percent, fixed: r.fixed }))
            : [],
    };

    return {
        key: category.key,
        name: category.name,
        audience: category.audience,
        description: category.description,
        currency: category.currency,
        price: category.price,
        benefits: category.benefits,
        requireClub: category.requireClub,
        companions: category.companions,
        opensAt: category.opensAt,
        closesAt: category.closesAt,
        capacity: category.capacity,
        // Las tasas del recargo que se le sumará al valor al pagar. El importe
        // lo calcula el SERVIDOR al abrir el pago; esto sólo sirve para pintar
        // el desglose mientras la persona arma su inscripción.
        surcharge,
        // Va explícito porque `resolveCtaButtons` vuelve a pasar esta categoría
        // decorada por `categoryWindow`, y sin `active` la daría por inactiva y
        // escondería todos los botones.
        active: category.active,
        // v4.1266 — Igual que `active`: `resolveCtaButtons` lo lee de esta
        // categoría decorada para saber si su botón se pinta en la ficha.
        // Sólo decide eso; el formulario la sigue aceptando.
        showPublicButton: category.showPublicButton !== false,
        remaining,
        soldOut: remaining !== null && remaining <= 0,
        open: window.open && !(remaining !== null && remaining <= 0),
        closedReason: window.reason,
        /**
         * Con qué nace el formulario de ESTA categoría (v4.708). Va por
         * categoría y no una sola vez en la respuesta porque se puede llegar
         * al asistente sin categoría fijada y elegirla dentro: los valores por
         * defecto son los de la que se elija, no los de la primera.
         */
        defaults: defaultAnswersFor(category, edition?.settings),
        // Lo que realmente cobrará la pasarela, para poder avisarlo antes de
        // que la persona llene el formulario.
        charge: {
            currency: charge.chargeCurrency,
            amount: charge.chargeAmount,
            converted: charge.converted,
            fxRate: charge.fxRate,
            fxMissing: charge.fxMissing === true,
        },
        form: buildFormSchema(category, edition?.settings),
    };
};

// ── Público: configuración ───────────────────────────────────────────

/**
 * Con qué contexto se está mirando la ficha.
 *
 * `?locale=` es el idioma ACTIVO del sitio, el que el visitante tiene puesto en
 * el selector. Es lo único que decide qué registro se le ofrece.
 *
 * Lo demás son respaldos para cuando ese dato no llega —una consulta a la API
 * sin decir en qué idioma está el sitio—: el `Accept-Language` del navegador y,
 * por último, el país que entrega la red (`x-vercel-ip-country`, con los
 * equivalentes de otros proveedores por si se cambia de infraestructura).
 *
 * El país NO decide cuando hay idioma activo. Hasta v4.651 mandaba, y por eso
 * un visitante con el sitio en inglés desde Colombia veía el botón nacional.
 */
const readVisitorOrigin = (req) => {
    const headers = req.headers || {};
    // `lang` se sigue aceptando por compatibilidad con la versión anterior.
    const locale = clean(req.query?.locale || req.query?.lang, 10);
    const countryCode = clean(
        headers['x-vercel-ip-country'] || headers['cf-ipcountry'] || headers['x-geo-country'] || '', 2);

    const languages = [];
    for (const part of String(headers['accept-language'] || '').split(',')) {
        const tag = part.split(';')[0].trim();
        if (tag && tag !== '*') languages.push(tag);
    }
    return { locale, countryCode, languages };
};

// GET /api/event-registrations/config/:clubId/:eventRef
// `?categoria=<clave>` devuelve SÓLO esa categoría. Es lo que usa el formulario
// cuando se entra por uno de los botones: así el navegador no recibe siquiera
// los precios ni los campos de las otras categorías.
export const getPublicRegistrationConfig = async (req, res) => {
    try {
        await ensureEventRegistrationSchema();
        const event = await loadEvent(req.params.eventRef, req.params.clubId);
        if (!event) return res.status(404).json({ error: 'Evento no encontrado' });

        const edition = await ensureEdition(event);
        const all = await listCategories(event.id, { onlyActive: true });

        const requested = clean(req.query?.categoria, 60);
        if (requested && !all.some(c => c.key === requested)) {
            return res.status(404).json({ error: 'Esa categoría de inscripción no existe en este evento.' });
        }
        const categories = requested ? all.filter(c => c.key === requested) : all;
        // Se lee UNA vez y se pasa a las categorías: con una lectura por
        // categoría, un evento con tres audiencias pagaría tres.
        let surchargeConfig = null;
        try { surchargeConfig = await getSurchargeConfig(); } catch (err) {
            console.warn('[event-registrations] No pude leer el recargo:', err?.message);
        }
        const decorated = await Promise.all(categories.map(c => decorateCategory(event.id, c, edition, surchargeConfig)));
        // v4.1251 — Con qué se paga cada categoría. Va por categoría porque la
        // nacional puede cobrar en pesos y la internacional en dólares, y si
        // PayPal tiene que convertir depende de esa moneda. Se resuelve una vez
        // por moneda, no por categoría.
        const optionsByCurrency = {};
        for (const c of decorated) {
            const cur = c.charge?.currency || c.currency;
            if (!optionsByCurrency[cur]) optionsByCurrency[cur] = await paymentOptionsFor(cur, { clubId: event.clubId, eventId: event.id });
            c.payment = optionsByCurrency[cur];
        }

        // Los botones se calculan siempre sobre TODAS las categorías, aunque la
        // respuesta venga filtrada: son la navegación de la ficha, no del
        // formulario.
        const allDecorated = requested
            ? await Promise.all(all.map(c => decorateCategory(event.id, c, edition, surchargeConfig)))
            : decorated;
        const { locale, countryCode, languages } = readVisitorOrigin(req);
        const ctaConfig = edition.settings?.cta || {};
        const hint = resolveAudienceHint({
            locale, countryCode, languages,
            config: normalizeCtaConfig(ctaConfig, allDecorated),
        });
        const cta = resolveCtaButtons({
            categories: allDecorated,
            config: ctaConfig,
            audience: hint.audience,
            language: locale || languages[0] || '',
        });

        const today = new Date().toISOString().slice(0, 10);
        const editionClosed = Boolean(edition.closesAt && today > edition.closesAt)
            || Boolean(edition.opensAt && today < edition.opensAt);

        // ── Cuenta que ya existe (v4.692) ─────────────────────────────
        //
        // Va en ESTA respuesta y no en una petición aparte: el formulario ya la
        // pide al abrirse, y añadir otro viaje de red sería deshacer parte del
        // trabajo de rendimiento de v4.659.
        //
        // `linking` se calcula sobre la categoría fijada; sin categoría fijada
        // se mira si alguna de las ofrecidas lo admite, para poder enseñar el
        // bloque "¿Ya tienes una cuenta?" antes de elegir. Se busca por
        // `offered` y no por `allowed`: desde v4.983 `allowed` es cierto en
        // casi toda categoría, así que buscar por él tomaría la primera de la
        // lista y el bloque saldría en un evento que no lo ofrece.
        const linkingTarget = requested
            ? decorated.find(c => c.key === requested)
            : (decorated.find(c => accountLinkingFor(c, edition.settings).offered) || decorated[0]);
        const linking = linkingTarget
            ? accountLinkingFor(linkingTarget, edition.settings)
            : { allowed: false, offered: false, requiresAccount: false, mode: 'new_only' };

        // ⚠️ LA SESIÓN SE MIRA SEA CUAL SEA LA AUDIENCIA (v4.983). Antes esto
        // colgaba de `linking.allowed`, que estaba acotado a la audiencia
        // nacional: en el CADRE y en el internacional ni siquiera se llegaba a
        // leer el token, así que alguien con la sesión abierta veía el
        // formulario en blanco y un «Crea tu clave de acceso» debajo. La
        // audiencia decide a quién se le OFRECE entrar, no a quién se le
        // reconoce haber entrado.
        const identity = linking.mode === 'new_only'
            ? null
            : await identityFromRequest(req).catch(() => null);
        const identityPrefill = identity ? await prefillForIdentity(identity).catch(() => ({})) : null;

        res.json({
            visitor: {
                audience: hint.audience,
                source: hint.source,
                locale: hint.locale || null,
                countryCode: hint.countryCode || null,
            },
            cta,
            /**
             * Política de reutilización de cuenta para esta categoría, y —si el
             * navegador trajo una sesión válida— quién es y con qué precargar.
             * `identity` es null cuando no hay sesión: entonces el formulario
             * ofrece el bloque "¿Ya tienes una cuenta?".
             */
            accountLinking: {
                allowed: linking.allowed,
                /**
                 * A quien NO ha entrado se le ofrece «¿ya tienes cuenta?»
                 * (v4.983). Es ADITIVO: un navegador con el bundle anterior no
                 * lo lee y se comporta como hasta ahora.
                 */
                offered: linking.offered === true,
                requiresAccount: linking.requiresAccount,
                mode: linking.mode,
                /**
                 * La audiencia con la que se decidió (v4.694). Va en la
                 * respuesta porque es EL dato del que depende todo esto y no
                 * se veía en ninguna parte: cuando el formulario no reconocía
                 * la cuenta, no había forma de saber si era por la política,
                 * por la sesión o porque la categoría no declaraba audiencia.
                 */
                audience: linkingTarget ? audienceOfCategory(linkingTarget, edition.settings) : null,
            },
            identity: identity ? {
                realm: identity.realm,
                roleLabel: identity.roleLabel,
                email: identity.email,
                name: identityPrefill?.firstName
                    ? [identityPrefill.firstName, identityPrefill.lastName].filter(Boolean).join(' ')
                    : (identity.name || identity.email),
                organization: identity.organization || identityPrefill?.clubName || null,
            } : null,
            prefill: identityPrefill || null,
            /**
             * Catálogos del formulario (v4.708). Van aquí y no escritos en el
             * navegador porque los clubes por distrito ya tienen una fuente de
             * verdad (`rotaryClubs.js`) y copiarla al bundle daría dos listas
             * que se separan en silencio. Los países y los departamentos de
             * Colombia los resuelve el navegador con las listas que YA lleva.
             */
            catalogs: { districts: rotaryCatalogFor(edition.settings) },
            /** La categoría que quedó fijada por el botón, si se entró por uno. */
            lockedCategory: requested || null,
            event: {
                id: event.id,
                slug: event.slug,
                title: event.title,
                startDate: event.startDate,
                endDate: event.endDate,
                location: event.location,
            },
            edition: {
                editionNumber: edition.editionNumber,
                editionLabel: edition.editionLabel,
                venue: edition.venue,
                city: edition.city,
                country: edition.country,
                opensAt: edition.opensAt,
                closesAt: edition.closesAt,
            },
            enabled: edition.registrationOpen && decorated.length > 0,
            closed: editionClosed,
            successMessage: clean(edition.settings?.successMessage, 600),
            categories: decorated,
        });
    } catch (error) {
        console.error('[event-registrations] getPublicRegistrationConfig:', error);
        res.status(500).json({ error: 'No se pudo cargar el registro del evento' });
    }
};

// ── Público: guardar la inscripción ──────────────────────────────────

/** Lee del cuerpo los acompañantes, ya recortados a lo que permite la categoría. */
const readCompanions = (body, category) => {
    if (!category.companions.allowed) return [];
    const raw = Array.isArray(body?.companions) ? body.companions : [];
    return raw.slice(0, category.companions.max).map(c => {
        const out = {};
        for (const field of COMPANION_FIELDS) out[field.key] = clean(c?.[field.key], field.max || 200);
        if (out.email) out.email = out.email.toLowerCase();
        return out;
    });
};

/**
 * Crea o actualiza la inscripción.
 *
 * `mode: 'draft'` guarda sin validar (es el autoguardado del asistente).
 * `mode: 'submit'` valida todo, congela el precio y deja la inscripción lista
 * para el cobro.
 */
const saveRegistration = async (req, res, mode) => {
    await ensureEventRegistrationSchema();
    const body = req.body || {};

    const event = await loadEvent(clean(body.eventRef, 200), clean(body.clubId, 100) || null);
    if (!event) return res.status(404).json({ error: 'Evento no encontrado' });

    const edition = await ensureEdition(event);
    if (!edition.registrationOpen) {
        return res.status(400).json({ error: 'El registro de este evento no está abierto.' });
    }
    const today = new Date().toISOString().slice(0, 10);
    if (edition.opensAt && today < edition.opensAt) {
        return res.status(400).json({ error: `El registro abre el ${edition.opensAt}.` });
    }
    if (edition.closesAt && today > edition.closesAt) {
        return res.status(400).json({ error: 'El registro de este evento ya cerró.' });
    }

    const category = await findCategory(event.id, body.categoryKey);
    if (!category || !category.active) {
        return res.status(400).json({ error: 'Elige una categoría de participante válida.' });
    }
    const window = categoryWindow(category);
    if (!window.open) {
        return res.status(400).json({
            error: window.reason === 'not_yet'
                ? `Las inscripciones de "${category.name}" abren el ${window.opensAt}.`
                : `Las inscripciones de "${category.name}" ya cerraron.`,
        });
    }

    const answers = typeof body.answers === 'object' && body.answers ? body.answers : {};
    const companions = readCompanions(body, category);

    // ── ¿Llega con una cuenta que ya existía? (v4.692) ────────────────
    //
    // La política la fija la edición. Desde v4.983 la audiencia acota a quién
    // se le OFRECE entrar, no a quién se le reconoce la sesión: aquí basta con
    // que el modo no sea `new_only`.
    //
    // El token se comprueba en el SERVIDOR. El navegador no puede decir "soy
    // fulano": manda su token y aquí se verifica la firma y la audiencia.
    const linking = accountLinkingFor(category, edition.settings);
    const identity = linking.mode === 'new_only' ? null : await identityFromRequest(req);
    // Sólo vale si el correo del formulario es el de la cuenta: si alguien
    // cambia el correo, se inscribe como esa otra persona y le toca el flujo
    // normal. Nunca se inscribe a nombre de una cuenta ajena.
    const linkedIdentity = identity
        && String(answers.email || '').trim().toLowerCase() === String(identity.email).toLowerCase()
        ? identity : null;

    // ── Validación (sólo al enviar; el borrador se guarda como venga) ──
    if (mode === 'submit') {
        const { ok, errors } = validateAnswers(category, answers, edition.settings);
        if (!ok) {
            return res.status(400).json({ error: 'Revisa los campos marcados.', fieldErrors: errors });
        }
        // Las credenciales viajan APARTE de `answers` y nunca se guardan con
        // ellas: sólo su hash, en `EventAttendeeAccount`. Se validan aquí,
        // antes de tocar la base, para no dejar una inscripción a medio crear
        // porque las contraseñas no coincidían.
        //
        // v4.692 — Salvo que la persona llegue autenticada y la categoría
        // admita reutilizar la cuenta: entonces no hay contraseña que pedir.
        if (!linkedIdentity) {
            if (linking.requiresAccount) {
                return res.status(401).json({
                    error: 'Para inscribirte en esta categoría necesitas ingresar con tu cuenta.',
                    requiresAccount: true,
                });
            }
            const credentials = validateCredentials({
                password: body.password, passwordConfirm: body.passwordConfirm,
            });
            if (!credentials.ok) {
                return res.status(400).json({
                    error: 'Revisa la contraseña con la que consultarás tu inscripción.',
                    fieldErrors: credentials.errors,
                });
            }
        }
        for (let i = 0; i < companions.length; i++) {
            const check = validateCompanion(companions[i], category.companions);
            if (!check.ok) {
                return res.status(400).json({
                    error: `Faltan datos del acompañante ${i + 1}.`,
                    companionErrors: { [i]: check.errors },
                });
            }
        }
    }
    if (!isEmail(answers.email)) {
        return res.status(400).json({ error: 'Escribe un correo electrónico válido.', fieldErrors: { email: 'Correo inválido.' } });
    }

    const email = clean(answers.email, 200).toLowerCase();

    // ── Evitar duplicados ────────────────────────────────────────────
    // La misma persona en la misma categoría del mismo evento retoma su
    // inscripción en vez de crear otra. Si ya la tiene confirmada, se le dice.
    let existing = null;
    if (clean(body.registrationId, 60)) {
        existing = await findRegistration(clean(body.registrationId, 60));
        // El id por sí solo no basta: hay que traer el token que se entregó al
        // crear el borrador, para que nadie edite la inscripción de otro.
        if (existing && existing.accessToken && existing.accessToken !== clean(body.accessToken, 48)) {
            return res.status(403).json({ error: 'No pudimos verificar esta inscripción. Empieza de nuevo.' });
        }
        if (existing && existing.eventId !== event.id) existing = null;
        // Una inscripción ya liquidada o cerrada NO se reescribe, ni siquiera
        // con su propio token: reenviar el formulario la devolvería a "registro
        // iniciado" y borraría la fecha de pago. Sin esta guarda, quien
        // conserve la pestaña abierta puede degradar su propia inscripción
        // pagada volviendo a pulsar enviar.
        if (existing && (SETTLED_STATUSES.includes(existing.status) || !RESUMABLE.includes(existing.status))) {
            return res.status(409).json({
                error: SETTLED_STATUSES.includes(existing.status)
                    ? 'Esta inscripción ya está confirmada. Escríbenos si necesitas cambiar algún dato.'
                    : 'Esta inscripción ya no admite cambios. Escríbenos si necesitas ayuda.',
                duplicate: true,
            });
        }
    }
    if (!existing) {
        const { rows } = await db.query(
            `SELECT * FROM "EventRegistration"
             WHERE "eventId" = $1 AND lower(email) = $2 AND "categoryKey" = $3
             ORDER BY "createdAt" DESC LIMIT 1`,
            [event.id, email, category.key]);
        const candidate = rows[0];
        if (candidate && SETTLED_STATUSES.includes(candidate.status)) {
            return res.status(409).json({
                error: `Ya existe una inscripción confirmada para ${email} en la categoría "${category.name}". Escríbenos si necesitas cambiarla.`,
                duplicate: true,
            });
        }
        if (candidate && RESUMABLE.includes(candidate.status)) existing = candidate;
    }

    // ── Cuenta del asistente ─────────────────────────────────────────
    //
    // Se resuelve ANTES de escribir nada: si el correo ya tiene cuenta y la
    // contraseña no coincide, la inscripción no llega a crearse a medias. No se
    // crea una segunda cuenta con el mismo correo jamás — se vincula a la que
    // ya existe, que es lo que permite que quien vuelva en la edición siguiente
    // conserve una sola clave y vea su historial completo.
    let account = null;
    if (mode === 'submit' && linkedIdentity) {
        // Cuenta de siempre: se vincula, no se crea ninguna nueva ni se toca
        // su contraseña.
        account = await linkAttendeeAccountTo({
            ...linkedIdentity,
            firstName: answers.firstName,
            lastName: answers.lastName,
            phone: answers.phone,
        });
        if (!account) {
            return res.status(500).json({ error: 'No pudimos vincular tu inscripción con tu cuenta.' });
        }
    } else if (mode === 'submit') {
        const resolved = await ensureAttendeeAccount({
            email,
            password: body.password,
            firstName: answers.firstName,
            lastName: answers.lastName,
            phone: answers.phone,
        });
        if (resolved.conflict === 'password') {
            return res.status(409).json({
                error: `Ya tienes una cuenta con ${email}. Escribe la contraseña que usas para entrar y vinculamos esta inscripción a esa cuenta, o restablécela desde "Olvidé mi contraseña".`,
                fieldErrors: { password: 'Esta no es la contraseña de tu cuenta.' },
                accountExists: true,
            });
        }
        if (resolved.conflict === 'needs_password') {
            return res.status(409).json({
                error: `Ya existe una cuenta con ${email} que todavía no tiene contraseña. Créala desde "Olvidé mi contraseña" y vuelve a enviar el formulario.`,
                needsPassword: true,
                accountExists: true,
            });
        }
        if (!resolved.account) {
            return res.status(400).json({
                error: 'No pudimos crear tu cuenta de acceso. Revisa el correo y la contraseña.',
                fieldErrors: resolved.conflict === 'weak'
                    ? { password: `Usa al menos ${PASSWORD_MIN} caracteres.` } : {},
            });
        }
        account = resolved.account;
    }

    // ── Cupo ─────────────────────────────────────────────────────────
    const seats = 1 + companions.length;
    if (category.capacity) {
        const usage = await categoryUsage(event.id, category.key);
        // Si ya ocupaba cupo, sus propios asientos no cuentan contra él.
        const own = existing && COMMITTED_STATUSES.includes(existing.status)
            ? 1 + (existing.companionsCount || 0) : 0;
        const remaining = category.capacity - usage.seats + own;
        if (remaining <= 0) {
            return res.status(409).json({ error: `La categoría "${category.name}" está agotada.`, soldOut: true });
        }
        if (mode === 'submit' && seats > remaining) {
            return res.status(409).json({
                error: `Sólo quedan ${remaining} cupos en "${category.name}" y estás inscribiendo ${seats}.`,
            });
        }
    }

    // ── Precio: se calcula aquí y se congela ─────────────────────────
    const charge = resolveCharge({ category, companionsCount: companions.length, fx: edition.fx });
    const status = mode === 'draft'
        ? STATUS.DRAFT
        : charge.chargeAmount > 0 ? STATUS.STARTED : STATUS.FREE;

    const pricing = {
        categoryKey: category.key,
        categoryName: category.name,
        // Identifica la tarifa vigente al abrir la inscripción. Si mañana se
        // cambia el precio, esta foto sigue diciendo con cuál entró.
        tariffVersion: tariffVersionOf(category),
        holderAmount: charge.holderAmount,
        companionUnit: charge.companionUnit,
        companionsAmount: charge.companionsAmount,
        companionsCount: charge.companionsCount,
        baseCurrency: charge.baseCurrency,
        baseAmount: charge.baseAmount,
        chargeCurrency: charge.chargeCurrency,
        chargeAmount: charge.chargeAmount,
        fxRate: charge.fxRate,
        fxSource: charge.fxSource,
        fxUpdatedAt: charge.fxUpdatedAt,
        converted: charge.converted,
        frozenAt: new Date().toISOString(),
    };

    const tags = deriveSystemTags({
        categoryKey: category.key, audience: category.audience,
        status, companionsCount: companions.length,
    });
    // Las etiquetas manuales que el equipo ya hubiera puesto se conservan.
    const manualTags = (store.parseJson(existing?.tags, []) || []).filter(t => !SYSTEM_TAG_KEYS.includes(t));
    const allTags = [...new Set([...tags, ...manualTags])];

    const columns = {
        eventId: event.id,
        clubId: event.clubId || null,
        categoryId: category.id,
        categoryKey: category.key,
        categoryLabel: category.name,
        audience: category.audience,
        firstName: clean(answers.firstName, 120),
        lastName: clean(answers.lastName, 120),
        email,
        phone: clean(answers.phone, 60),
        country: clean(answers.country, 120),
        city: clean(answers.city, 120),
        district: clean(answers.district, 40),
        documentNumber: clean(answers.documentNumber, 60),
        // v4.708 — El departamento y el rol en la feria se promueven a columna
        // por lo mismo que ya lo estaban la ciudad y el distrito: son ejes de
        // segmentación del comité (cuántos expositores, cuánta prensa, de qué
        // departamentos viene la gente) y leerlos del JSON en cada filtro sale
        // caro y no se puede indexar.
        department: clean(answers.department, 120),
        fairRole: clean(answers.fairRole, 60),
        fairRoleOther: clean(answers.fairRoleOther, 120),
        // El cargo dentro de Rotary dejó de pedirse en v4.708. La columna
        // conserva lo que hubiera guardado una inscripción anterior en vez de
        // vaciarse al reenviar el formulario — misma regla que `language`.
        rotaryRole: clean(answers.rotaryRole, 60) || existing?.rotaryRole || null,
        // v4.655 — El formulario ya no pide el idioma. La columna se conserva
        // con lo que hubiera guardado una inscripción anterior en vez de
        // vaciarse al reenviar el formulario.
        language: clean(answers.language, 20) || existing?.language || null,
        dietary: clean(answers.dietary, 40),
        clubName: clean(answers.clubName, 200),
        answers: JSON.stringify(answers),
        tags: JSON.stringify(allTags),
        baseCurrency: charge.baseCurrency,
        baseAmount: charge.baseAmount,
        chargeCurrency: charge.chargeCurrency,
        chargeAmount: charge.chargeAmount,
        fxRate: charge.fxRate,
        pricing: JSON.stringify(pricing),
        companionsCount: companions.length,
        companionsAmount: charge.companionsAmount,
        notes: clean(answers.accessibility, 1000),
        status,
        // Se mantienen las columnas de v4.606 para que la vista y el CSV
        // anteriores sigan mostrando algo coherente.
        ticketKey: category.key,
        ticketLabel: category.name,
        quantity: seats,
        unitAmount: charge.holderAmount,
        totalAmount: charge.baseAmount,
        currency: charge.baseCurrency,
        lastActivityAt: new Date(),
        // Vínculo con la cuenta del asistente: junto a `eventId` y
        // `categoryKey` completa la relación usuario ↔ evento ↔ categoría ↔
        // inscripción que consulta el panel.
        accountId: account?.id || existing?.accountId || null,
        submittedAt: mode === 'submit' ? new Date() : (existing?.submittedAt || null),
        paidAt: status === STATUS.FREE ? new Date() : (existing?.paidAt || null),
    };

    let row;
    if (existing) {
        const keys = Object.keys(columns);
        const sets = keys.map((k, i) => `"${k}" = $${i + 1}`);
        const values = keys.map(k => columns[k]);
        values.push(existing.id);
        const { rows } = await db.query(
            `UPDATE "EventRegistration" SET ${sets.join(', ')}, "updatedAt" = NOW()
             WHERE id = $${values.length} RETURNING *`, values);
        row = rows[0];
    } else {
        const withIdentity = {
            ...columns,
            publicRef: buildPublicRef(),
            accessToken: randomCodeSuffix(24),
        };
        const keys = Object.keys(withIdentity);
        const { rows } = await db.query(
            `INSERT INTO "EventRegistration" (${keys.map(k => `"${k}"`).join(', ')})
             VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
            keys.map(k => withIdentity[k]));
        row = rows[0];
        // v4.1316 — aviso al AI Agent Command Center (no lanza ni demora).
        if (row) await emitAgentEvent('event_registration.created', row.clubId, { eventId: row.eventId, registrationId: row.id });
    }

    await replaceCompanions(row.id, event.id, companions, {
        amount: charge.companionUnit,
        currency: charge.baseCurrency,
        categoryKey: category.key,
    });

    if (mode === 'submit') {
        await recordHistory({
            registrationId: row.id, eventId: event.id, type: 'submitted',
            fromStatus: existing?.status || null, toStatus: status,
            comment: `Formulario enviado — ${category.name}`,
            payload: { seats, pricing },
        });
        if (account) {
            await linkRegistrationToAccount(row.id, account.id);
            await recordHistory({
                registrationId: row.id, eventId: event.id, type: 'account_linked',
                comment: 'La inscripción quedó vinculada a la cuenta de Asistente al Evento.',
                payload: { accountId: account.id, email: account.email },
            });
            // Sólo hace algo si la verificación de correo está habilitada.
            await sendVerificationEmail(account, resolveOrigin(req, body.returnUrl));
        }
        if (status === STATUS.FREE) {
            await assignRegistrationCode(row.id, edition.codePrefix);
            const fresh = await findRegistration(row.id);
            await notifyRegistration(fresh, event, edition);
            row = fresh;
        }
    }

    return res.json({
        ...toPublicRegistration(row),
        accessToken: row.accessToken,
        companions: await listCompanions(row.id),
        /**
         * Con qué cuenta, en qué ruta y CON QUÉ SESIÓN va a consultar su
         * inscripción (v4.710).
         *
         * El token es lo que faltaba: hasta ahora se devolvía el correo y la
         * ruta, pero ninguna sesión, así que quien acababa de registrarse y
         * pagar se encontraba el formulario de ingreso al pulsar «Ir a mi
         * inscripción» —habiendo creado la contraseña dos pasos antes—. Lo
         * emite el servidor, que es quien acaba de comprobar la credencial.
         */
        account: account
            ? { email: account.email, portalPath: ATTENDEE_PATH, ...(await issueAttendeeSession(account)) }
            : null,
    });
};

// POST /api/event-registrations/draft — autoguardado del asistente.
export const saveDraft = async (req, res) => {
    try {
        return await saveRegistration(req, res, 'draft');
    } catch (error) {
        console.error('[event-registrations] saveDraft:', error);
        return res.status(500).json({ error: 'No pudimos guardar tu avance.' });
    }
};

// POST /api/event-registrations — envío del formulario completo.
export const createRegistration = async (req, res) => {
    try {
        return await saveRegistration(req, res, 'submit');
    } catch (error) {
        console.error('[event-registrations] createRegistration:', error);
        return res.status(500).json({ error: 'No pudimos registrar tu inscripción. Inténtalo de nuevo.' });
    }
};

// ── Público: pago ────────────────────────────────────────────────────

// POST /api/event-registrations/:id/checkout
export const createCheckout = async (req, res) => {
    try {
        await ensureEventRegistrationSchema();
        const registration = await findRegistration(req.params.id);
        if (!registration) return res.status(404).json({ error: 'Inscripción no encontrada' });
        if (registration.accessToken && registration.accessToken !== clean(req.body?.accessToken, 48)) {
            return res.status(403).json({ error: 'No pudimos verificar esta inscripción.' });
        }
        if (SETTLED_STATUSES.includes(registration.status)) {
            return res.status(400).json({ error: 'Esta inscripción ya tiene el pago confirmado.' });
        }
        if (registration.status === STATUS.DRAFT) {
            return res.status(400).json({ error: 'Completa el formulario antes de pagar.' });
        }

        const event = await loadEvent(registration.eventId, registration.clubId);
        if (!event) return res.status(404).json({ error: 'Evento no encontrado' });

        // El importe sale de la foto congelada en la inscripción, que la
        // escribió el servidor al enviar el formulario. No se recalcula contra
        // la configuración viva —cambiar el precio de la categoría no debe
        // mover lo que ya se le prometió a quien está pagando— ni se acepta
        // nada del navegador.
        const pricing = store.parseJson(registration.pricing, {});
        const amount = Number(pricing.chargeAmount ?? registration.chargeAmount ?? 0);
        const currency = String(pricing.chargeCurrency || registration.chargeCurrency || 'USD');
        if (!(amount > 0)) {
            return res.status(400).json({ error: 'Esta inscripción no tiene un importe por cobrar.' });
        }

        // ⚠️ v4.980 — EL RECARGO SE RESUELVE ACÁ, NO SE CONGELA CON EL PRECIO.
        // El precio es una promesa que se le hizo a quien se inscribió y por
        // eso se congela; el recargo es lo que cuesta cobrarlo HOY y se
        // calcula al abrir el pago. Y no viene del navegador: si viniera,
        // cualquiera con el endpoint elegiría cuánto paga.
        const surchargeConfig = await getSurchargeConfig();
        const quote = computeSurcharge(amount, {
            config: surchargeConfig, currency, flow: 'event_registration',
        });
        const charged = quote.total;

        const origin = resolveOrigin(req, req.body?.returnUrl);
        const path = `/eventos/${event.slug || event.id}/registro`;
        const label = `${registration.categoryLabel || 'Inscripción'} — ${event.title}`.slice(0, 250);

        // ⚠️ v4.1251 — POR DÓNDE SE COBRA. PayPal de la plataforma por
        // defecto cuando se puede; la tarjeta si se pide o si PayPal no está.
        // Pedir PayPal cuando no se puede NO cae en silencio a la tarjeta: se
        // dice, y la pantalla ofrece la otra vía.
        const options = await paymentOptionsFor(currency, { clubId: event.clubId, eventId: event.id });
        const method = pickEventPaymentMethod(req.body?.method, options);
        if (!method) {
            const paypal = options.methods.find(m => m.id === 'paypal');
            return res.status(409).json({
                error: paypal?.reason === FAIR_CARD_ONLY
                    ? 'La Feria de Proyectos recibe los pagos con tarjeta de débito o crédito. Ya la dejamos seleccionada: continúa con ella.'
                    : 'PayPal no está disponible para esta inscripción en este momento. Puedes pagar con tarjeta.',
                code: 'PAYMENT_METHOD_UNAVAILABLE',
                method: 'paypal',
                reason: paypal?.reason || null,
                payment: options,
            });
        }
        if (method === 'paypal') {
            return await startPaypalCheckout(req, res, {
                registration, event, pricing, amount, currency, quote, charged, origin, path, label,
            });
        }
        // ⚠️ v4.981 — EL DESGLOSE LO PINTA STRIPE, línea por línea: la
        // inscripción primero y cada comisión con su porcentaje. Las líneas
        // suman EXACTAMENTE `charged`; si no se pudieran repartir se cobra en
        // una sola y el recargo se NOMBRA en la descripción — antes eso que un
        // desglose que no cuadra con lo que se cobra.
        const cargos = buildChargeLines(quote, {
            chargedAmount: charged, currency, baseLabel: label,
        });
        const detail = [
            registration.companionsCount > 0
                ? `Titular + ${registration.companionsCount} acompañante(s)`
                : `Inscripción de ${registration.firstName} ${registration.lastName}`,
            !cargos && quote.surcharge > 0 ? `Incluye ${describeSurcharge(quote)}` : null,
        ].filter(Boolean).join(' · ');

        const partidaDe = (l) => ({
            price_data: {
                currency: currency.toLowerCase(),
                product_data: l.key === 'base'
                    ? { name: l.label.slice(0, 250), description: detail.slice(0, 250) }
                    : { name: l.label.slice(0, 250) },
                unit_amount: toStripeAmount(l.amount, currency),
            },
            quantity: 1,
        });
        const unaSola = [partidaDe({ key: 'base', label, amount: charged })];
        const repartido = (cargos || []).map(partidaDe);
        // ⚠️ Y SE COMPRUEBA EN LA UNIDAD MÍNIMA, no sólo en decimales: lo que
        // Stripe suma son enteros. Si el reparto no diera el mismo cobro se
        // cobra en una sola partida — un cambio de presentación no puede mover
        // ni un céntimo de lo que se le cobra a alguien.
        const cuadra = repartido.length > 0
            && repartido.reduce((a, li) => a + li.price_data.unit_amount, 0)
                === unaSola[0].price_data.unit_amount;
        const lineItems = cuadra ? repartido : unaSola;

        const session = await getStripe().checkout.sessions.create({
            mode: 'payment',
            payment_method_types: ['card'],
            customer_email: registration.email,
            line_items: lineItems,
            success_url: `${origin}${path}?registro=${registration.id}&t=${registration.accessToken || ''}&session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${origin}${path}?registro=${registration.id}&t=${registration.accessToken || ''}&pago=cancelado`,
            // La misma metadata viaja al PaymentIntent para que los eventos de
            // pago fallido y de reembolso lleguen ligados a la inscripción.
            payment_intent_data: {
                metadata: {
                    type: 'event_registration',
                    registrationId: registration.id,
                    publicRef: registration.publicRef || '',
                    eventId: event.id,
                },
            },
            metadata: {
                type: 'event_registration',
                registrationId: registration.id,
                publicRef: registration.publicRef || '',
                eventId: event.id,
                categoryKey: registration.categoryKey || '',
                // Deja rastro del cambio en el propio Stripe: si el cobro se
                // hizo en dólares por un precio publicado en pesos, la
                // conciliación no depende sólo de nuestra base.
                baseCurrency: pricing.baseCurrency || '',
                baseAmount: String(pricing.baseAmount ?? ''),
                fxRate: pricing.fxRate ? String(pricing.fxRate) : '',
                // El desglose viaja a Stripe para que la conciliación no
                // dependa sólo de nuestra base, igual que la tasa de cambio.
                surchargeAmount: quote.surcharge ? String(quote.surcharge) : '',
                surchargeLines: quote.lines.length
                    ? quote.lines.map(l => `${l.key}:${l.amount}`).join(',').slice(0, 200)
                    : '',
                chargedAmount: String(charged),
            },
        });

        await db.query(
            `UPDATE "EventRegistration"
             SET "stripeSessionId" = $1, status = $2, "lastActivityAt" = NOW(), "updatedAt" = NOW()
             WHERE id = $3`,
            [session.id, STATUS.PENDING, registration.id]);

        await recordHistory({
            registrationId: registration.id, eventId: event.id, type: 'checkout_created',
            fromStatus: registration.status, toStatus: STATUS.PENDING,
            comment: quote.surcharge > 0
                ? `Cobro por ${formatMoney(charged, currency)} — ${formatMoney(amount, currency)} de inscripción + ${formatMoney(quote.surcharge, currency)} de ${describeSurcharge(quote)}`
                : `Cobro por ${formatMoney(amount, currency)}`,
            payload: {
                sessionId: session.id, amount, charged, currency,
                fxRate: pricing.fxRate || null,
                surcharge: quote.surcharge > 0
                    ? { amount: quote.surcharge, lines: quote.lines, total: quote.total }
                    : null,
            },
        });

        // El desglose viaja resuelto: la pantalla lo pinta sin recalcular nada.
        res.json({ url: session.url, sessionId: session.id, surcharge: quote });
    } catch (error) {
        console.error('[event-registrations] createCheckout:', error);
        res.status(500).json({ error: error.message || 'No se pudo iniciar el pago.' });
    }
};

// ── Pago por PayPal (v4.1251) ────────────────────────────────────────
//
// Espejo del camino de Stripe con lo que PayPal tiene de distinto: separa
// APROBAR de COBRAR, así que al volver hay que capturar el pedido. La
// confirmación converge en `confirmPaypalCapture`, a la que llegan el retorno
// del navegador y el webhook — idempotente por el índice único del pago y por
// el UPDATE condicional, igual que con Stripe.

/**
 * El recargo expresado en la moneda que cobró PayPal.
 *
 * ⚠️ La conciliación del evento y el panel de ingresos leen `payload.surcharge`
 * EN LA MONEDA DEL PAGO (`currency`): restar un recargo en pesos de un cobro
 * en dólares es el defecto que costó la v4.845. Si hubo conversión, el
 * recargo se convierte con la MISMA tasa con la que se convirtió el cobro, y
 * el original queda al lado.
 */
const surchargeInPaidCurrency = (quote, cobro) => {
    if (!(quote?.surcharge > 0)) return null;
    if (!cobro?.converted) {
        return {
            amount: quote.surcharge,
            lines: quote.lines.map(l => `${l.key}:${l.amount}`).join(',').slice(0, 200),
            charged: quote.total,
        };
    }
    const per = Number(cobro.perUnit) || 0;
    const conv = (v) => (per > 0 ? roundMoney(Number(v) / per, cobro.currency) : 0);
    return {
        amount: conv(quote.surcharge),
        lines: quote.lines.map(l => `${l.key}:${conv(l.amount)}`).join(',').slice(0, 200),
        charged: cobro.amount,
        original: { currency: cobro.originalCurrency, amount: quote.surcharge, charged: quote.total },
    };
};

const startPaypalCheckout = async (req, res, {
    registration, event, pricing, amount, currency, quote, charged, origin, path, label,
}) => {
    // ⚠️ EL MISMO CRITERIO QUE PINTÓ EL BOTÓN, ahora con el importe: con dos,
    // la pantalla podría prometer una cifra y el cobro salir por otra.
    const cobro = resolvePaypalCharge({
        amount: charged, currency, settlement: paypalSettlement(), rates: await getEffectiveRates(),
    });
    if (!cobro.ok) {
        // Sin tasa NO se inventa una: se dice el motivo y se ofrece la tarjeta.
        return res.status(409).json({
            error: `${MOTIVOS_MONEDA[cobro.reason] || 'PayPal no puede cobrar en esta moneda.'} Puedes pagar con tarjeta.`,
            code: 'PAYMENT_METHOD_UNAVAILABLE',
            method: 'paypal',
            reason: cobro.reason,
        });
    }

    const back = `${origin}${path}?registro=${registration.id}&t=${registration.accessToken || ''}`;
    const orden = await createPaypalOrder({
        amount: cobro.amount,
        currency: cobro.currency,
        description: label,
        // PayPal agrega `token=<pedido>` y `PayerID` a la dirección de regreso.
        returnUrl: `${back}&pago=paypal`,
        cancelUrl: `${back}&pago=cancelado`,
        customId: paypalCustomIdFor(registration.id),
    });
    if (!orden?.id || !orden.approveUrl) {
        return res.status(502).json({ error: 'PayPal no devolvió un pedido utilizable.' });
    }

    await db.query(
        `UPDATE "EventRegistration"
         SET status = $1, "lastActivityAt" = NOW(), "updatedAt" = NOW()
         WHERE id = $2 AND status <> ALL($3)`,
        [STATUS.PENDING, registration.id, SETTLED_STATUSES]);

    // ⚠️ LA INTENCIÓN SE GUARDA ANTES de mandar a la persona a PayPal, como en
    // los aportes: `custom_id` sólo lleva la inscripción, y al capturar hace
    // falta saber con qué tasa se convirtió y qué parte fue recargo. Va sin
    // `stripeEventId`, así que no compite con la fila del cobro confirmado.
    const conversion = {
        converted: !!cobro.converted,
        originalAmount: cobro.originalAmount ?? charged,
        originalCurrency: cobro.originalCurrency || currency,
        perUnit: cobro.perUnit ?? null,
        rateSource: cobro.rateSource ?? null,
        rateUpdatedAt: cobro.rateUpdatedAt ?? null,
    };
    await recordPayment({
        registrationId: registration.id, eventId: event.id,
        provider: 'paypal',
        checkoutSessionId: orden.id,
        status: 'created',
        baseCurrency: pricing.baseCurrency || registration.baseCurrency,
        baseAmount: pricing.baseAmount ?? registration.baseAmount,
        currency: cobro.currency,
        amount: cobro.amount,
        fxRate: pricing.fxRate ?? null,
        paymentMethod: 'paypal',
        payload: {
            intent: true, orderId: orden.id, env: paypalEnv(),
            conversion,
            surcharge: surchargeInPaidCurrency(quote, cobro),
        },
    });

    await recordHistory({
        registrationId: registration.id, eventId: event.id, type: 'checkout_created',
        fromStatus: registration.status, toStatus: STATUS.PENDING,
        comment: [
            `Cobro por PayPal: ${formatMoney(cobro.amount, cobro.currency)}`,
            cobro.converted ? `(${formatMoney(charged, currency)} convertidos a la tasa del día)` : null,
            quote.surcharge > 0
                ? `— ${formatMoney(amount, currency)} de inscripción + ${formatMoney(quote.surcharge, currency)} de ${describeSurcharge(quote)}`
                : null,
        ].filter(Boolean).join(' '),
        payload: {
            provider: 'paypal', orderId: orden.id, amount, charged, currency,
            paypal: { amount: cobro.amount, currency: cobro.currency, ...conversion },
            fxRate: pricing.fxRate || null,
            surcharge: quote.surcharge > 0
                ? { amount: quote.surcharge, lines: quote.lines, total: quote.total }
                : null,
        },
    });

    return res.json({
        url: orden.approveUrl, orderId: orden.id, provider: 'paypal', surcharge: quote,
        paypal: { amount: cobro.amount, currency: cobro.currency, ...conversion },
    });
};

/** La intención guardada al crear el pedido, si existe. */
const readPaypalIntent = async (registrationId, orderId) => {
    try {
        const { rows } = await db.query(
            `SELECT payload FROM "EventRegistrationPayment"
             WHERE "registrationId" = $1 AND provider = 'paypal' AND "checkoutSessionId" = $2
             ORDER BY "createdAt" DESC LIMIT 1`,
            [registrationId, orderId]);
        return rows[0] ? store.parseJson(rows[0].payload, {}) : null;
    } catch (err) {
        console.warn('[event-registrations] intención de PayPal no leída:', err?.message);
        return null;
    }
};

/**
 * Confirma una inscripción a partir de una captura de PayPal.
 *
 * Sólo con la captura COMPLETADA: una en `PENDING` (PayPal la retiene para
 * revisión) todavía no es dinero, y confirmarla ocuparía cupo por un pago que
 * puede no llegar. El webhook avisa cuando se completa.
 */
export const confirmPaypalCapture = async ({ registrationId, orderId = null, captura, source = 'retorno' }) => {
    if (!registrationId || !captura?.ok) return null;
    if (String(captura.status || '').toUpperCase() !== 'COMPLETED') return null;

    await ensureEventRegistrationSchema();
    const registration = await findRegistration(registrationId);
    if (!registration) return null;

    const pricing = store.parseJson(registration.pricing, {});
    const intent = orderId ? await readPaypalIntent(registrationId, orderId) : null;

    const fresh = await recordPayment({
        registrationId, eventId: registration.eventId,
        provider: 'paypal',
        stripeEventId: paypalPaymentKey(captura.captureId),
        checkoutSessionId: orderId,
        chargeId: captura.captureId,
        customerId: captura.payer?.payerId || null,
        status: 'succeeded',
        baseCurrency: pricing.baseCurrency || registration.baseCurrency,
        baseAmount: pricing.baseAmount ?? registration.baseAmount,
        currency: captura.currency,
        amount: captura.gross,
        fxRate: pricing.fxRate ?? null,
        paymentMethod: 'paypal',
        payload: {
            provider: 'paypal', source, orderId, captureId: captura.captureId,
            captureStatus: captura.status, payer: captura.payer,
            // La comisión de PayPal viene MEDIDA en la captura; `null` es «no
            // se sabe», no cero.
            processorFee: captura.processorFee, feeCurrency: captura.feeCurrency, feeBasis: captura.basis,
            // LOS TRES DATOS de la conversión: qué se publicó, qué se cobró y
            // con qué tasa. Sin ellos «¿por qué entró en dólares?» no se
            // puede contestar dentro de un año.
            conversion: intent?.conversion || null,
            surcharge: intent?.surcharge || null,
        },
    });
    if (!fresh) return registration; // la otra vía ya la confirmó

    const { rows } = await db.query(
        `UPDATE "EventRegistration"
         SET status = $1, "paidAt" = COALESCE("paidAt", NOW()),
             "stripeChargeId" = COALESCE("stripeChargeId", $2),
             "paymentMethod" = 'paypal',
             "lastActivityAt" = NOW(), "updatedAt" = NOW()
         WHERE id = $3 AND status <> ALL($4) RETURNING *`,
        [STATUS.PAID, captura.captureId, registrationId, SETTLED_STATUSES]);
    if (!rows[0]) return registration;

    return finalizePaidRegistration(rows[0], registration, {
        comment: `Pago confirmado por PayPal — ${formatMoney(captura.gross, captura.currency)}`,
        payload: { provider: 'paypal', orderId, captureId: captura.captureId, source },
    });
};

/**
 * Captura un pedido aprobado y confirma la inscripción que lo originó.
 *
 * Lo usan el retorno del navegador y el webhook `CHECKOUT.ORDER.APPROVED` —la
 * persona puede aprobar y cerrar la pestaña antes de volver—. La captura es
 * idempotente del lado de PayPal (`PayPal-Request-Id`); si el pedido ya estaba
 * capturado se lee en vez de fallar.
 */
export const captureRegistrationOrder = async (orderId, { expectedRegistrationId = null, source = 'retorno' } = {}) => {
    let orden;
    try {
        orden = await capturePaypalOrder(orderId);
    } catch (err) {
        // Ya capturado por la otra vía: se lee el pedido tal como quedó.
        // Cualquier otro rechazo (tarjeta declinada, pedido sin aprobar) se
        // propaga TEXTUAL: es lo que la persona y quien corrige necesitan leer.
        const issue = err?.paypal?.details?.[0]?.issue || '';
        if (issue !== 'ORDER_ALREADY_CAPTURED') throw err;
        orden = await getPaypalOrder(orderId);
    }
    const unidad = orden?.purchase_units?.[0] || {};
    const customId = unidad.custom_id || unidad.payments?.captures?.[0]?.custom_id || null;
    const registrationId = registrationIdFromCustomId(customId);
    // ⚠️ Un pedido de OTRA inscripción —o un aporte— no confirma ésta, aunque
    // alguien arme la dirección de regreso a mano.
    if (!registrationId || (expectedRegistrationId && registrationId !== expectedRegistrationId)) {
        return { ok: false, reason: 'pedido_ajeno' };
    }
    const captura = parseCapture(orden);
    if (!captura.ok) return { ok: false, reason: captura.reason };
    const updated = await confirmPaypalCapture({ registrationId, orderId, captura, source });
    return { ok: true, registrationId, captura, registration: updated };
};

// POST /api/event-registrations/:id/paypal/capture — la persona vuelve de PayPal.
export const capturePaypalRegistration = async (req, res) => {
    try {
        await ensureEventRegistrationSchema();
        const registration = await findRegistration(req.params.id);
        if (!registration) return res.status(404).json({ error: 'Inscripción no encontrada' });
        if (registration.accessToken && registration.accessToken !== clean(req.body?.accessToken, 48)) {
            return res.status(403).json({ error: 'No pudimos verificar esta inscripción.' });
        }
        const orderId = clean(req.body?.orderId, 64);
        if (!orderId) return res.status(400).json({ error: 'Falta el identificador del pedido de PayPal.' });

        if (!SETTLED_STATUSES.includes(registration.status)) {
            const r = await captureRegistrationOrder(orderId, { expectedRegistrationId: registration.id, source: 'retorno' });
            if (!r.ok) {
                return res.status(r.reason === 'pedido_ajeno' ? 403 : 502).json({
                    error: r.reason === 'pedido_ajeno'
                        ? 'Ese pago de PayPal no corresponde a esta inscripción.'
                        : `PayPal no devolvió una captura utilizable (${r.reason}).`,
                });
            }
            if (String(r.captura.status || '').toUpperCase() !== 'COMPLETED') {
                await recordHistory({
                    registrationId: registration.id, eventId: registration.eventId, type: 'payment_pending_review',
                    fromStatus: registration.status, toStatus: registration.status,
                    comment: `PayPal dejó el cobro en estado ${r.captura.status || 'desconocido'}: se confirmará cuando lo complete.`,
                    payload: { orderId, captureId: r.captura.captureId },
                });
            }
        }

        const fresh = await findRegistration(registration.id);
        res.json({
            ...toPublicRegistration(fresh),
            companions: await listCompanions(fresh.id),
        });
    } catch (error) {
        // El error de PayPal se propaga TEXTUAL: convertirlo en «no se pudo
        // cobrar» deja a quien corrige sin saber qué.
        console.error('[event-registrations] capturePaypalRegistration:', error?.message, error?.paypal || '');
        res.status(500).json({ error: error?.message || 'No pudimos confirmar el pago de PayPal.' });
    }
};

/**
 * Lo que el webhook de PayPal entrega cuando el pedido es de una inscripción.
 * Devuelve `false` si no lo es, para que el webhook siga con los aportes.
 */
export const handlePaypalRegistrationEvent = async (evento) => {
    const tipo = evento?.event_type;
    const recurso = evento?.resource || {};

    if (tipo === 'PAYMENT.CAPTURE.COMPLETED') {
        const registrationId = registrationIdFromCustomId(recurso.custom_id);
        if (!registrationId) return false;
        const captura = parseCapture({ purchase_units: [{ payments: { captures: [recurso] } }] });
        if (!captura.ok) return true;
        const orderId = recurso?.supplementary_data?.related_ids?.order_id || null;
        await confirmPaypalCapture({ registrationId, orderId, captura, source: 'webhook' });
        return true;
    }

    if (tipo === 'CHECKOUT.ORDER.APPROVED') {
        // Aprobó y quizá cerró la pestaña antes de volver: sin capturar, PayPal
        // no cobra y la inscripción quedaría pendiente para siempre.
        const registrationId = registrationIdFromCustomId(recurso?.purchase_units?.[0]?.custom_id);
        if (!registrationId || !recurso?.id) return false;
        await captureRegistrationOrder(recurso.id, { expectedRegistrationId: registrationId, source: 'webhook' });
        return true;
    }

    return false;
};

// GET /api/event-registrations/:id?t=<accessToken>
export const getRegistration = async (req, res) => {
    try {
        await ensureEventRegistrationSchema();
        const registration = await findRegistration(req.params.id);
        if (!registration) return res.status(404).json({ error: 'Inscripción no encontrada' });
        // Las filas anteriores a v4.648 no tienen token: se siguen sirviendo
        // como antes para no romper los enlaces ya enviados por correo.
        if (registration.accessToken && registration.accessToken !== clean(req.query?.t, 48)) {
            return res.status(403).json({ error: 'No pudimos verificar esta inscripción.' });
        }
        res.json({
            ...toPublicRegistration(registration),
            companions: await listCompanions(registration.id),
            // v4.1251 — Con qué se puede reintentar el pago. Sólo mientras
            // queda algo por cobrar: una inscripción pagada no lo necesita.
            payment: SETTLED_STATUSES.includes(registration.status)
                ? null
                : await paymentOptionsFor(registration.chargeCurrency || 'USD', { clubId: registration.clubId, eventId: registration.eventId }),
        });
    } catch (error) {
        console.error('[event-registrations] getRegistration:', error);
        res.status(500).json({ error: 'No se pudo cargar la inscripción' });
    }
};

// ── Correos ──────────────────────────────────────────────────────────

const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Cuerpo del comprobante. Se usa para el asistente y para el aviso al equipo. */
const buildReceiptHtml = (registration, event, edition, companions) => {
    const pricing = store.parseJson(registration.pricing, {});
    const lines = [
        ['Código de inscripción', registration.registrationCode || registration.publicRef],
        ['Categoría', registration.categoryLabel],
        ['Participante', `${registration.firstName} ${registration.lastName}`],
        ['Correo', registration.email],
        edition?.venue || event.location ? ['Sede', edition?.venue || event.location] : null,
        event.startDate ? ['Fecha', new Date(event.startDate).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })] : null,
        companions.length ? ['Acompañantes', String(companions.length)] : null,
    ].filter(Boolean);

    if (Number(pricing.baseAmount) > 0) {
        lines.push(['Valor', formatMoney(pricing.baseAmount, pricing.baseCurrency)]);
        // Si se cobró en otra moneda, el comprobante lo dice: el participante
        // ve en su extracto un valor distinto al publicado.
        if (pricing.converted && pricing.chargeCurrency !== pricing.baseCurrency) {
            lines.push(['Cobrado', `${formatMoney(pricing.chargeAmount, pricing.chargeCurrency)} (tasa ${Number(pricing.fxRate).toLocaleString('es-CO', { maximumFractionDigits: 6 })})`]);
        }
    }

    const rows = lines.map(([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#64748b;font-size:13px">${escapeHtml(label)}</td>
             <td style="padding:6px 0;font-weight:600;color:#0f172a;font-size:13px">${escapeHtml(value)}</td></tr>`).join('');

    const companionList = companions.length
        ? `<p style="margin:16px 0 4px;font-size:13px;color:#64748b">Acompañantes registrados:</p>
           <ul style="margin:0;padding-left:18px;color:#0f172a;font-size:13px">
             ${companions.map(c => `<li>${escapeHtml(`${c.firstName} ${c.lastName}`)}</li>`).join('')}
           </ul>`
        : '';

    return `
        <p>Hola ${escapeHtml(registration.firstName)},</p>
        <p>Tu inscripción a <strong>${escapeHtml(event.title)}</strong> quedó confirmada.</p>
        <table style="border-collapse:collapse;margin:12px 0">${rows}</table>
        ${companionList}
        ${edition?.settings?.successMessage ? `<p>${escapeHtml(edition.settings.successMessage)}</p>` : ''}
        <p style="font-size:13px;color:#64748b">Presenta tu código de inscripción el día del evento para recoger tu escarapela.</p>
        <p>¡Nos vemos en ${escapeHtml(edition?.city || event.location || 'el evento')}!</p>
    `;
};

/** Comprobante al asistente y aviso al equipo. Nunca tumba el flujo. */
export const notifyRegistration = async (registration, event, edition) => {
    const companions = await listCompanions(registration.id);
    const html = buildReceiptHtml(registration, event, edition, companions);
    const settings = edition?.settings || {};
    const subject = `Inscripción confirmada — ${event.title}`;

    if (settings.sendReceipt !== false) {
        try {
            await EmailService.sendPlatformEmail({
                to: registration.email, from: PLATFORM_SENDER, subject, html,
            });
            await recordMessage({
                registrationId: registration.id, eventId: event.id, channel: 'email',
                template: 'confirmation', recipient: registration.email, subject, body: html,
            });
        } catch (error) {
            console.error('[event-registrations] comprobante:', error?.message);
            await recordMessage({
                registrationId: registration.id, eventId: event.id, channel: 'email',
                template: 'confirmation', recipient: registration.email, subject,
                status: 'failed', error: error?.message,
            });
        }
    }

    const adminEmails = (Array.isArray(settings.adminEmails) ? settings.adminEmails : []).filter(isEmail);
    if (adminEmails.length) {
        try {
            await EmailService.sendPlatformEmail({
                to: adminEmails.join(','), from: PLATFORM_SENDER,
                subject: `Nueva inscripción — ${event.title} (${registration.registrationCode || registration.publicRef})`,
                html: `<p>${escapeHtml(`${registration.firstName} ${registration.lastName}`)} (${escapeHtml(registration.email)}) se inscribió en <strong>${escapeHtml(registration.categoryLabel || '')}</strong>.</p>${html}`,
            });
        } catch (error) {
            console.error('[event-registrations] aviso al equipo:', error?.message);
        }
    }
};

// ── Webhook de Stripe ────────────────────────────────────────────────
//
// La fuente de verdad del pago. El retorno del navegador sólo consulta estado.

/**
 * Confirma la inscripción a partir de una Checkout Session pagada.
 *
 * Idempotente por partida doble: el UPDATE es condicional (sólo cambia filas
 * que aún no están liquidadas) y el evento de Stripe se registra con id único.
 * Si Stripe reenvía el mismo evento, no se vuelve a notificar ni a cobrar cupo.
 */
export const confirmPaidSession = async (session, stripeEvent = null) => {
    const registrationId = session?.metadata?.registrationId;
    if (!registrationId) return null;

    await ensureEventRegistrationSchema();
    const registration = await findRegistration(registrationId);
    if (!registration) return null;

    const paymentIntentId = typeof session.payment_intent === 'string'
        ? session.payment_intent : session.payment_intent?.id || null;
    const customerId = typeof session.customer === 'string'
        ? session.customer : session.customer?.id || null;

    const pricing = store.parseJson(registration.pricing, {});
    // `amount_total` viene en la unidad mínima de la moneda; las de cero
    // decimales (COP no lo es, pero CLP o JPY sí) no se dividen.
    const amount = session.amount_total != null
        ? session.amount_total / (ZERO_DECIMAL.has(String(session.currency || '').toLowerCase()) ? 1 : 100)
        : Number(pricing.chargeAmount ?? registration.chargeAmount ?? 0);

    const fresh = await recordPayment({
        registrationId, eventId: registration.eventId,
        stripeEventId: stripeEvent?.id || null,
        checkoutSessionId: session.id || null,
        paymentIntentId, customerId,
        status: 'succeeded',
        baseCurrency: pricing.baseCurrency || registration.baseCurrency,
        baseAmount: pricing.baseAmount ?? registration.baseAmount,
        currency: (session.currency || pricing.chargeCurrency || 'USD').toUpperCase(),
        amount,
        fxRate: pricing.fxRate ?? null,
        paymentMethod: session.payment_method_types?.[0] || 'card',
        payload: {
            sessionId: session.id, mode: session.mode, status: session.payment_status,
            // v4.980 — Qué parte de lo cobrado fue recargo. `amount` es el
            // total recibido y `baseAmount` el valor de la inscripción: sin
            // esto, la diferencia entre los dos no tendría explicación dentro
            // de un año.
            surcharge: session.metadata?.surchargeAmount
                ? {
                    amount: Number(session.metadata.surchargeAmount) || 0,
                    lines: session.metadata.surchargeLines || '',
                    charged: Number(session.metadata.chargedAmount) || null,
                }
                : null,
        },
    });
    if (!fresh) return registration; // evento repetido de Stripe

    // Sólo avanza si todavía no estaba liquidada: dos webhocks simultáneos no
    // pueden confirmar la misma inscripción dos veces.
    const { rows } = await db.query(
        `UPDATE "EventRegistration"
         SET status = $1, "paidAt" = COALESCE("paidAt", NOW()),
             "stripeSessionId" = COALESCE($2, "stripeSessionId"),
             "stripePaymentIntentId" = COALESCE($3, "stripePaymentIntentId"),
             "stripeCustomerId" = COALESCE($4, "stripeCustomerId"),
             "paymentMethod" = COALESCE($5, "paymentMethod"),
             "lastActivityAt" = NOW(), "updatedAt" = NOW()
         WHERE id = $6 AND status <> ALL($7) RETURNING *`,
        [
            STATUS.PAID, session.id || null, paymentIntentId, customerId,
            session.payment_method_types?.[0] || null, registrationId, SETTLED_STATUSES,
        ]);
    if (!rows[0]) return registration;

    return finalizePaidRegistration(rows[0], registration, {
        comment: `Pago confirmado por Stripe — ${formatMoney(amount, session.currency?.toUpperCase() || pricing.chargeCurrency)}`,
        payload: { sessionId: session.id, paymentIntentId },
    });
};

/**
 * Lo que sigue a un pago confirmado, sea cual sea la vía: código, cuenta,
 * historial y correo. Uno solo para Stripe y PayPal — con dos, una inscripción
 * pagada por PayPal podría quedarse sin código o sin comprobante.
 */
const finalizePaidRegistration = async (paidRow, registration, { comment, payload, actor = null, notify = true, type = 'payment_confirmed' }) => {
    const rows = [paidRow];

    const event = await loadEvent(rows[0].eventId, rows[0].clubId);
    if (!event) return rows[0];
    const edition = await ensureEdition(event);

    await assignRegistrationCode(rows[0].id, edition.codePrefix);

    // Una inscripción pagada NO puede quedar sin cuenta: sería alguien que pagó
    // y no tiene por dónde consultar su registro. Si el formulario se envió
    // antes de v4.655, o la cuenta no se pudo crear entonces, se crea ahora sin
    // contraseña utilizable y la estrena por "olvidé mi contraseña" — el pago ya
    // demostró que ese correo es suyo.
    if (!rows[0].accountId) {
        const account = await ensurePendingAccountFor(rows[0]);
        if (account) {
            await linkRegistrationToAccount(rows[0].id, account.id);
            await attachOrphanRegistrations(account);
        }
    }

    const updated = await findRegistration(rows[0].id);

    await recordHistory({
        registrationId: updated.id, eventId: updated.eventId, type,
        fromStatus: registration.status, toStatus: STATUS.PAID,
        comment,
        payload,
        actor,
    });

    // v4.1310 — Una confirmación MANUAL puede no avisar (el equipo lo decide
    // en la ventana); Stripe y PayPal avisan siempre, como hasta ahora.
    if (notify) await notifyRegistration(updated, event, edition);
    return updated;
};

/**
 * v4.1310 — CONFIRMACIÓN MANUAL de un pago hecho por fuera de la pasarela
 * (transferencia, consignación, datáfono, COLROTARIOS…), con su soporte.
 *
 * Lo que la diferencia del antiguo «Cambiar a → Pago confirmado»:
 *   · queda una fila en `EventRegistrationPayment` (`provider = 'manual'`,
 *     `succeeded`) con el valor, la moneda, la fecha real del pago, la
 *     referencia, el medio, el motivo, quién confirmó y el comprobante —la
 *     clave del archivo queda en `payload.manual.receipt`, no sale a la
 *     pantalla—. Es la misma traza que lee la conciliación del evento;
 *   · termina en `finalizePaidRegistration`, el MISMO final que Stripe y
 *     PayPal: código de inscripción, cuenta del participante, historial y
 *     (si se pide) el correo de confirmación.
 *
 * ⚠️ El UPDATE es CONDICIONAL al estado (`status = ANY(confirmables)`) y va
 * ANTES de registrar el pago: dos clics, o el webhook de Stripe llegando al
 * mismo tiempo, no confirman dos veces ni dejan un pago huérfano.
 *
 * @returns {Promise<{ ok: true, registration } | { ok: false, status, error }>}
 */
export const confirmManualRegistrationPayment = async ({ registration, input, receipt = null, actor = null, confirmableStatuses }) => {
    const pricing = store.parseJson(registration.pricing, {});
    const { rows } = await db.query(
        `UPDATE "EventRegistration"
         SET status = $1, "paidAt" = $2, "paymentMethod" = $3,
             "lastActivityAt" = NOW(), "updatedAt" = NOW()
         WHERE id = $4 AND status = ANY($5) RETURNING *`,
        [STATUS.PAID, input.paidAt, clean(`Manual · ${input.method}`, 60), registration.id, confirmableStatuses]);
    if (!rows[0]) {
        return { ok: false, status: 409, error: 'La inscripción cambió de estado mientras tanto (¿la confirmó otra persona o llegó el pago en línea?). Recarga la ficha.' };
    }

    const confirmedAt = new Date().toISOString();
    await recordPayment({
        registrationId: registration.id, eventId: registration.eventId,
        provider: 'manual',
        status: 'succeeded',
        baseCurrency: pricing.baseCurrency || registration.baseCurrency || null,
        baseAmount: pricing.baseAmount ?? registration.baseAmount ?? null,
        currency: input.currency,
        amount: input.amount,
        paymentMethod: input.method,
        occurredAt: input.paidAt,
        payload: {
            manual: {
                reference: input.reference,
                paidAt: input.paidAt.toISOString(),
                method: input.method,
                evidence: input.evidence,
                reason: input.reason,
                by: actor?.name || actor?.email || 'Equipo',
                byId: actor?.id || null,
                confirmedAt,
                expected: { amount: Number(registration.chargeAmount ?? pricing.chargeAmount ?? 0) || null, currency: registration.chargeCurrency || pricing.chargeCurrency || null },
                receipt: receipt ? { key: receipt.key, name: receipt.name, mime: receipt.mime, bytes: receipt.bytes } : null,
            },
        },
    });

    const soporte = receipt ? `comprobante adjunto «${receipt.name}»` : `soporte: ${input.evidence}`;
    const updated = await finalizePaidRegistration(rows[0], registration, {
        type: 'payment_confirmed_manually',
        comment: `Pago confirmado manualmente — ${formatMoney(input.amount, input.currency)} · ${input.method} · Ref: ${input.reference} · ${soporte}. Motivo: ${input.reason}`,
        payload: { manual: true, reference: input.reference, amount: input.amount, currency: input.currency, method: input.method, receipt: receipt ? receipt.name : null },
        actor,
        notify: input.notify,
    });
    return { ok: true, registration: updated };
};

/** Aplica a la inscripción el desenlace que informe Stripe. */
export const applyStripeStatus = async (object, kind, stripeEvent = null) => {
    const status = kind === 'failed' ? STATUS.FAILED
        : kind === 'expired' ? STATUS.EXPIRED
            : kind === 'refunded' ? STATUS.REFUNDED
                : null;
    if (!status) return null;

    await ensureEventRegistrationSchema();

    // `charge.refunded` no siempre trae metadata: se resuelve por PaymentIntent.
    const registrationId = object?.metadata?.registrationId || null;
    const intentId = object?.payment_intent || (kind === 'failed' ? object?.id : null);

    const { rows: found } = registrationId
        ? await db.query('SELECT * FROM "EventRegistration" WHERE id = $1 LIMIT 1', [registrationId])
        : intentId
            ? await db.query('SELECT * FROM "EventRegistration" WHERE "stripePaymentIntentId" = $1 LIMIT 1', [intentId])
            : { rows: [] };
    const registration = found[0];
    if (!registration) return null;
    // ⚠️ v4.1251 — Una sesión de Stripe que expira o falla NO deshace un pago
    // ya confirmado: con dos vías, quien abrió la tarjeta, la canceló y pagó
    // por PayPal recibe 24 h después el «expired» de la sesión que no usó. Sólo
    // un reembolso mueve una inscripción liquidada.
    if (kind !== 'refunded' && SETTLED_STATUSES.includes(registration.status)) return registration;

    const refundedAmount = kind === 'refunded' && object?.amount_refunded != null
        ? object.amount_refunded / 100 : null;

    const fresh = await recordPayment({
        registrationId: registration.id, eventId: registration.eventId,
        stripeEventId: stripeEvent?.id || null,
        paymentIntentId: intentId || registration.stripePaymentIntentId,
        chargeId: kind === 'refunded' ? object?.id : null,
        status: kind,
        currency: (object?.currency || registration.chargeCurrency || 'USD').toUpperCase(),
        amount: refundedAmount ?? Number(registration.chargeAmount || 0),
        refundedAmount,
        failureMessage: object?.last_payment_error?.message || object?.failure_message || null,
        payload: { kind, objectId: object?.id },
    });
    if (!fresh) return registration;

    const { rows } = await db.query(
        `UPDATE "EventRegistration"
         SET status = $1,
             "stripeChargeId" = COALESCE($2, "stripeChargeId"),
             "refundedAt" = CASE WHEN $3::text = 'refunded' THEN NOW() ELSE "refundedAt" END,
             "refundedAmount" = COALESCE($4, "refundedAmount"),
             "lastActivityAt" = NOW(), "updatedAt" = NOW()
         WHERE id = $5 RETURNING *`,
        [status, kind === 'refunded' ? object?.id || null : null, kind, refundedAmount, registration.id]);

    await recordHistory({
        registrationId: registration.id, eventId: registration.eventId, type: `payment_${kind}`,
        fromStatus: registration.status, toStatus: status,
        comment: kind === 'refunded' ? 'Stripe reembolsó el pago.'
            : kind === 'failed' ? 'Stripe rechazó el cobro.'
                : 'La sesión de pago expiró.',
        payload: { objectId: object?.id },
    });

    return rows[0] || null;
};

export default {
    getPublicRegistrationConfig,
    saveDraft,
    createRegistration,
    createCheckout,
    getRegistration,
    confirmPaidSession,
    confirmManualRegistrationPayment,
    applyStripeStatus,
    notifyRegistration,
    capturePaypalRegistration,
    confirmPaypalCapture,
    captureRegistrationOrder,
    handlePaypalRegistrationEvent,
    paymentOptionsFor,
    STATUS,
    STATUSES,
};
