// ════════════════════════════════════════════════════════════════════
// Video Pitch Profesional — la capa COMERCIAL, el criterio puro (v4.1296.0)
//
// Planes, órdenes y estado comercial, separados del estado de PRODUCCIÓN
// (`videoPitchSpec.js`). Una solicitud puede estar «Pagada» y «En producción»
// a la vez: son dos campos, nunca uno.
//
//   · PLANES: lo que vende el comité (Esencial USD 99, Integral USD 135 al
//     inicio). Viven en la base y se editan desde el panel; el precio NUNCA se
//     escribe en el navegador. Cada cambio de precio o características crea
//     una VERSIÓN inmutable del plan, y cada orden apunta a la versión con la
//     que se compró: cambiar el catálogo no mueve una orden ya creada.
//   · ÓRDENES: la fotografía de la compra (plan, versión, importe, moneda) y
//     su recorrido en Stripe. El importe que se cobra sale de la orden, nunca
//     del cuerpo de la petición.
//   · ESTADO COMERCIAL de la solicitud: sin plan → plan elegido → pendiente de
//     pago → pago en proceso → pagado | fallido | cancelado | reembolsado.
//   · COMPUERTA DE PRODUCCIÓN: el comité no pasa de la revisión a preparar el
//     guion sin pago confirmado, salvo que un administrador lo autorice
//     expresamente (queda auditado).
// ════════════════════════════════════════════════════════════════════

export const COMMERCIAL_STATUSES = [
    { key: 'no_plan',         label: 'Sin plan',           tone: 'slate' },
    { key: 'plan_selected',   label: 'Plan seleccionado',  tone: 'blue' },
    { key: 'pending_payment', label: 'Pendiente de pago',  tone: 'amber' },
    { key: 'processing',      label: 'Pago en proceso',    tone: 'indigo' },
    { key: 'paid',            label: 'Pagado',             tone: 'emerald' },
    { key: 'failed',          label: 'Pago fallido',       tone: 'orange' },
    { key: 'cancelled',       label: 'Cancelado',          tone: 'slate' },
    { key: 'refunded',        label: 'Reembolsado',        tone: 'violet' },
];
export const COMMERCIAL_KEYS = COMMERCIAL_STATUSES.map(s => s.key);
export const commercialMeta = (key) => COMMERCIAL_STATUSES.find(s => s.key === key) || COMMERCIAL_STATUSES[0];
/**
 * v4.1480 — Cómo se le dice al CLUB: en términos de aporte, no de compra
 * (pedido del cliente). El comité conserva sus rótulos contables, porque
 * concilia contra la pasarela. Cambia la palabra, no el cobro ni el estado.
 */
export const CLUB_COMMERCIAL_LABELS = {
    no_plan: 'Sin plan', plan_selected: 'Plan seleccionado', pending_payment: 'Aporte pendiente', processing: 'En proceso',
    paid: 'Aporte confirmado', failed: 'Aporte no completado', cancelled: 'Cancelado', refunded: 'Aporte devuelto',
};
export const clubWording = (text) => (text ? String(text)
    .replace(/Pago reembolsado/g, 'Aporte devuelto').replace(/\bPago\b/g, 'Aporte').replace(/\bpago\b/g, 'aporte') : text);
export const isCommercialStatus = (k) => COMMERCIAL_KEYS.includes(k);

/** Estados de una ORDEN (lo que pasó con un cobro concreto). */
export const ORDER_STATUSES = ['pending_payment', 'processing', 'paid', 'failed', 'cancelled', 'refunded'];
export const ORDER_LABELS = {
    pending_payment: 'Pendiente de pago', processing: 'Pago en proceso', paid: 'Pagado', failed: 'Pago fallido',
    cancelled: 'Cancelada', refunded: 'Reembolsada',
};
/** Una orden ABIERTA es la que todavía puede cobrarse. */
export const OPEN_ORDER_STATUSES = ['pending_payment', 'processing', 'failed'];

// ── Planes ───────────────────────────────────────────────────────────
export const SUPPORTED_CURRENCIES = ['USD', 'COP'];
export const DELIVERABLE_FORMATS = [
    { key: '16:9', label: 'Video horizontal 16:9' },
    { key: '9:16', label: 'Versión vertical 9:16 (Reel)' },
];

/**
 * Los CRÉDITOS DE PRODUCCIÓN IA (v4.1297): lo que el club compra es el trabajo
 * de la IA integrada —generar el guion, dar voz, animar y componer las escenas
 * con sus materiales, renderizar y ajustar—. Cada plan trae un cupo de
 * créditos y un reparto por etapa que se MUESTRA en el modal, para que el
 * precio se lea como producción y no como una tarifa arbitraria. Es
 * explicativo y configurable; el cobro sigue saliendo del precio del plan.
 */
export const CREDIT_UNIT_LABEL = 'créditos de producción IA';
export const CREDIT_STAGES = [
    { key: 'script',    label: 'Guion y storytelling',                 hint: 'La IA convierte tu postulación, tu Formulación y tu información adicional en un guion de cinco escenas.' },
    { key: 'voice',     label: 'Narración y subtítulos',               hint: 'Voz sintética profesional en el idioma elegido y subtítulos sincronizados.' },
    { key: 'scenes',    label: 'Animación y composición de escenas',   hint: 'Tus fotos y videos cobran vida: movimiento, transiciones, textos en pantalla e identidad gráfica.' },
    { key: 'vertical',  label: 'Versión vertical 9:16 (Reel)',        hint: 'Recomposición de encuadres y textos para el móvil y las redes sociales.' },
    { key: 'render',    label: 'Render y rondas de ajustes',           hint: 'Generación del video final y las rondas de ajustes incluidas.' },
];
export const creditStageMeta = (key) => CREDIT_STAGES.find(s => s.key === key) || null;
/** Normaliza el reparto: etapas conocidas, porcentajes enteros, suma 100 (la última absorbe el redondeo). */
export const normalizeCreditsBreakdown = (input) => {
    const rows = (Array.isArray(input) ? input : []).map(r => ({ key: String(r?.key || ''), share: Math.max(0, Math.round(Number(r?.share) || 0)) }))
        .filter(r => creditStageMeta(r.key) && r.share > 0);
    const seen = new Set(); const uniq = rows.filter(r => (seen.has(r.key) ? false : (seen.add(r.key), true)));
    const total = uniq.reduce((a, r) => a + r.share, 0);
    if (!uniq.length || total <= 0) return [];
    const scaled = uniq.map(r => ({ ...r, share: Math.round((r.share / total) * 100) }));
    const diff = 100 - scaled.reduce((a, r) => a + r.share, 0);
    scaled[scaled.length - 1].share += diff;
    return scaled.map(r => ({ ...r, label: creditStageMeta(r.key).label }));
};

/** El catálogo inicial. Se siembra UNA vez si la tabla está vacía; después manda el panel. */
export const DEFAULT_PLANS = [
    {
        code: 'essential', name: 'Video Pitch Esencial', badge: '',
        description: 'Presentación profesional para pantallas grandes.',
        priceAmount: 99, currency: 'USD', sortOrder: 1, active: true,
        maxDurationSec: 180, revisionRounds: 3, deliverables: ['16:9'],
        creditsIncluded: 1000,
        creditsBreakdown: [{ key: 'script', share: 20 }, { key: 'voice', share: 15 }, { key: 'scenes', share: 45 }, { key: 'render', share: 20 }],
        features: [
            'Un video profesional horizontal, formato 16:9 para pantallas grandes.',
            'Duración máxima de 3 minutos.',
            'Guion narrativo estructurado: gancho, contexto, solución, impacto y llamado a la acción.',
            'Edición audiovisual con los materiales suministrados y recursos visuales complementarios autorizados cuando sean necesarios.',
            'Narración y subtítulos según las capacidades y condiciones definidas por el servicio.',
            'Identidad gráfica institucional autorizada.',
            'Hasta 3 rondas de ajustes sobre la propuesta entregada.',
            'Archivo final preparado para presentaciones y eventos.',
        ],
    },
    {
        code: 'integral', name: 'Video Pitch Integral', badge: 'Recomendado',
        description: 'Presentación y difusión digital del proyecto.',
        priceAmount: 135, currency: 'USD', sortOrder: 2, active: true,
        maxDurationSec: 180, revisionRounds: 3, deliverables: ['16:9', '9:16'],
        creditsIncluded: 1400,
        creditsBreakdown: [{ key: 'script', share: 15 }, { key: 'voice', share: 15 }, { key: 'scenes', share: 40 }, { key: 'vertical', share: 15 }, { key: 'render', share: 15 }],
        features: [
            'Todo lo del plan Esencial.',
            'Una versión vertical en formato 9:16, tipo Reel para redes sociales.',
            'Ajuste de composición, textos y encuadres para visualización móvil.',
            'Material audiovisual listo para compartir en redes del club, del distrito y de la Feria, sujeto a sus políticas editoriales.',
            'Archivos finales horizontal y vertical.',
        ],
    },
];

/**
 * v4.1477 — LA CONFIGURACIÓN COMERCIAL DE VALLEDUPAR 2027: un plan PROPIO, no
 * una edición de los anteriores. Entra una sola vez y, en esa misma sentencia,
 * retira de la venta los dos planes que reemplaza (Esencial e Integral). No los
 * borra ni les cambia el precio: las órdenes ya pagadas siguen apuntando a su
 * versión. Después manda el panel: si el comité reactiva un plan o cambia este
 * precio, la aplicación no lo vuelve a tocar.
 */
export const SPECIAL_PLAN = {
    code: 'valledupar-2027', name: 'Video Pitch Profesional · Valledupar 2027', badge: '',
    description: 'Producción audiovisual con inteligencia artificial.',
    priceAmount: 65, referencePriceAmount: 130, priceNote: 'Valor especial para clubes participantes',
    currency: 'USD', sortOrder: 0, active: true,
    maxDurationSec: 150, revisionRounds: 3, deliverables: ['16:9', '9:16'],
    creditsIncluded: 1400,
    creditsBreakdown: [{ key: 'script', share: 15 }, { key: 'voice', share: 15 }, { key: 'scenes', share: 40 }, { key: 'vertical', share: 15 }, { key: 'render', share: 15 }],
    features: [
        'Storytelling especializado en fundraising y crowdfunding.',
        'Generación cinematográfica de texto e imagen a video.',
        'Voces masculinas y femeninas.',
        'Selección de idioma y subtítulos.',
        'Infografías animadas y motion graphics.',
        'Formatos horizontal 16:9 y vertical 9:16.',
        'Producción según los lineamientos de marca de Rotary International.',
    ],
};
/** Los planes que el especial reemplaza. Cualquier otro plan del catálogo queda como está. */
export const SUPERSEDED_PLAN_CODES = ['essential', 'integral'];

/** El precio de referencia sólo existe si es MAYOR que el que se cobra; si no, no hay reducción que mostrar. */
export const savingsPercent = (price, reference) => {
    const p = Number(price), ref = Number(reference);
    return ref > 0 && p >= 0 && ref > p ? Math.round((1 - p / ref) * 100) : 0;
};

/**
 * ¿Qué se hace con una orden abierta de un plan reemplazado, según lo que diga
 * Stripe de su sesión? `replace`: rehacerla con el precio nuevo. `paid`: el
 * club ya pagó, se confirma con su valor histórico. `keep`: no se sabe, no se toca.
 */
export const staleOrderDecision = ({ hasSession, outcome }) => {
    if (!hasSession) return 'replace';
    if (outcome === 'paid') return 'paid';
    if (outcome === 'expired') return 'replace';
    return 'keep';
};

const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const money = (v) => { const n = Math.round(Number(v) * 100) / 100; return Number.isFinite(n) ? n : NaN; };

/** Valida y normaliza lo que el panel manda para un plan. Devuelve { ok, errores, plan }. */
export const normalizePlanInput = (input = {}, { existingCode = null } = {}) => {
    const errores = [];
    const code = str(input.code ?? existingCode, 40).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!code) errores.push('El código interno es obligatorio (letras, números, guion o guion bajo).');
    const name = str(input.name, 120);
    if (!name) errores.push('El nombre del plan es obligatorio.');
    const priceAmount = money(input.priceAmount);
    if (!Number.isFinite(priceAmount) || priceAmount < 0) errores.push('El precio debe ser un número mayor o igual a cero.');
    const rawReference = input.referencePriceAmount;
    const referencePriceAmount = rawReference === undefined || rawReference === null || rawReference === '' || Number(rawReference) === 0 ? null : money(rawReference);
    if (referencePriceAmount !== null && !(referencePriceAmount > priceAmount)) errores.push('El valor habitual de referencia debe ser mayor que el precio (déjalo vacío si no hay reducción).');
    const currency = str(input.currency || 'USD', 3).toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(currency)) errores.push(`Moneda no admitida. Usa ${SUPPORTED_CURRENCIES.join(' o ')}.`);
    const features = (Array.isArray(input.features) ? input.features : String(input.features || '').split('\n'))
        .map(f => str(f, 300)).filter(Boolean).slice(0, 20);
    const deliverables = (Array.isArray(input.deliverables) ? input.deliverables : []).map(String).filter(d => DELIVERABLE_FORMATS.some(f => f.key === d));
    if (!deliverables.length) errores.push('Elige al menos un formato de entrega.');
    const maxDurationSec = Math.max(30, Math.min(600, Math.round(Number(input.maxDurationSec) || 180)));
    const revisionRounds = Math.max(0, Math.min(10, Math.round(Number(input.revisionRounds) || 0)));
    const sortOrder = Math.max(0, Math.min(99, Math.round(Number(input.sortOrder) || 0)));
    const creditsIncluded = Math.max(0, Math.min(1000000, Math.round(Number(input.creditsIncluded) || 0)));
    const creditsBreakdown = normalizeCreditsBreakdown(input.creditsBreakdown);
    return {
        ok: errores.length === 0, errores,
        plan: {
            code, name, description: str(input.description, 300), badge: str(input.badge, 40),
            priceAmount, referencePriceAmount, priceNote: str(input.priceNote, 120), currency, features, deliverables, maxDurationSec, revisionRounds, sortOrder,
            creditsIncluded, creditsBreakdown,
            active: input.active === undefined ? true : Boolean(input.active),
        },
    };
};

/** Lo que define una VERSIÓN: si cambia algo de esto, la compra siguiente es otra versión. */
export const VERSIONED_FIELDS = ['name', 'description', 'priceAmount', 'referencePriceAmount', 'priceNote', 'currency', 'features', 'deliverables', 'maxDurationSec', 'revisionRounds', 'creditsIncluded', 'creditsBreakdown'];
export const planNeedsNewVersion = (before, after) =>
    !before || VERSIONED_FIELDS.some(f => JSON.stringify(before[f] ?? null) !== JSON.stringify(after[f] ?? null));

/** La fotografía que guarda una orden (y una versión): nunca se recalcula. */
export const planSnapshot = (plan) => ({
    code: plan.code, name: plan.name, description: plan.description || '', priceAmount: Number(plan.priceAmount), currency: plan.currency,
    referencePriceAmount: plan.referencePriceAmount === null || plan.referencePriceAmount === undefined ? null : Number(plan.referencePriceAmount), priceNote: plan.priceNote || '',
    features: Array.isArray(plan.features) ? plan.features : [], deliverables: Array.isArray(plan.deliverables) ? plan.deliverables : [],
    maxDurationSec: Number(plan.maxDurationSec) || 180, revisionRounds: Number(plan.revisionRounds) || 0,
    creditsIncluded: Number(plan.creditsIncluded) || 0, creditsBreakdown: normalizeCreditsBreakdown(plan.creditsBreakdown),
});

// ── Importes ─────────────────────────────────────────────────────────
export const ZERO_DECIMAL = ['COP', 'JPY', 'KRW', 'CLP', 'PYG', 'HUF', 'ISK', 'TWD', 'UGX', 'VND', 'XAF', 'XOF'];
/** Unidad mínima de Stripe: centavos salvo monedas sin decimales (COP). */
export const toStripeAmount = (amount, currency) =>
    (ZERO_DECIMAL.includes(String(currency || 'USD').toUpperCase()) ? Math.round(Number(amount)) : Math.round(Number(amount) * 100));
export const fromStripeAmount = (units, currency) =>
    (ZERO_DECIMAL.includes(String(currency || 'USD').toUpperCase()) ? Number(units) : Number(units) / 100);
export const formatMoney = (amount, currency = 'USD') => {
    const n = Number(amount) || 0;
    if (String(currency).toUpperCase() === 'COP') return `$${Math.round(n).toLocaleString('es-CO')} COP`;
    return `USD ${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};

// ── Sesiones de Stripe ───────────────────────────────────────────────
/** El desenlace de una Checkout Session: se mira `payment_status` ANTES que `status`. */
export const readSessionOutcome = (session) => {
    if (!session) return 'unknown';
    if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') return 'paid';
    if (session.status === 'expired') return 'expired';
    if (session.status === 'open') return 'open';
    if (session.status === 'complete') return 'unpaid';
    return 'unknown';
};
export const REUSE_MARGIN_MS = 5 * 60 * 1000;
/** ¿Sirve la sesión abierta para mandar al club otra vez? Misma moneda, mismo importe, con vida. */
export const reusableSession = (session, { now = Date.now(), amount, currency } = {}) => {
    if (readSessionOutcome(session) !== 'open' || !session?.url) return false;
    const expiresAt = Number(session.expires_at || 0) * 1000;
    if (!expiresAt || expiresAt - now < REUSE_MARGIN_MS) return false;
    if (String(session.currency || '').toUpperCase() !== String(currency).toUpperCase()) return false;
    return Number(session.amount_total) === toStripeAmount(amount, currency);
};

// ── Estado comercial derivado ────────────────────────────────────────
/**
 * El estado comercial de la solicitud se DERIVA de su orden vigente y de la
 * exoneración: una orden pagada = pagado; sin orden pero con plan = plan
 * elegido; etc. Derivar evita la segunda verdad.
 */
export const commercialStatusOf = ({ request, order }) => {
    if (!order) return request?.planId ? 'plan_selected' : 'no_plan';
    if (order.status === 'paid') return 'paid';
    if (order.status === 'refunded') return 'refunded';
    if (order.status === 'processing') return 'processing';
    if (order.status === 'failed') return 'failed';
    if (order.status === 'cancelled') return request?.planId ? 'plan_selected' : 'no_plan';
    return 'pending_payment';
};

/** ¿Está la parte comercial resuelta para producir? Pagado o exonerado por un administrador. */
export const commerciallyCleared = ({ commercialStatus, paymentWaived = false }) => commercialStatus === 'paid' || Boolean(paymentWaived);

/** Estados de producción que exigen la compuerta comercial. */
export const GATED_PRODUCTION_STATUSES = ['script_in_progress', 'script_pending_approval', 'script_approved', 'in_production', 'video_in_review', 'finished', 'delivered'];
export const productionGate = (to, ctx) => {
    if (!GATED_PRODUCTION_STATUSES.includes(to)) return null;
    if (commerciallyCleared(ctx)) return null;
    return 'La producción empieza con el pago confirmado (o con la autorización expresa de un administrador).';
};

/** ¿El club puede elegir o cambiar de plan? Sólo mientras no haya pagado ni esté cancelada la solicitud. */
export const canChoosePlan = ({ commercialStatus, requestStatus }) =>
    !['paid', 'refunded'].includes(commercialStatus) && requestStatus !== 'cancelled';

// ── La tarjeta del participante ──────────────────────────────────────
/**
 * Qué dice la tarjeta y qué botones ofrece, según producción + comercio (casos
 * A–E del pedido). `planChoices` es cuántos planes se venden HOY: con uno solo
 * no hay nada que cambiar y el botón no se ofrece (v4.1477).
 */
export const cardCopyOf = ({ exists, requestStatus, commercialStatus, available, planChoices = 2 }) => {
    if (!available) return { headline: null, actions: [] };
    if (!exists || requestStatus === 'not_requested') return { headline: null, actions: [{ key: 'start', label: 'Generar mi Video Pitch' }] };
    if (requestStatus === 'draft') {
        if (['pending_payment', 'failed', 'processing', 'plan_selected'].includes(commercialStatus)) {
            return {
                headline: 'Tu solicitud y materiales están guardados. Solo falta completar tu aporte.',
                actions: [
                    { key: 'pay', label: 'Solicitar Video Pitch' },
                    { key: 'open', label: 'Completar información' },
                    ...(planChoices > 1 ? [{ key: 'plan', label: 'Cambiar plan' }] : []),
                ],
            };
        }
        return { headline: 'Tu configuración está guardada. Puedes continuar cuando quieras.', actions: [{ key: 'open', label: 'Continuar configuración' }] };
    }
    if (requestStatus === 'delivered') return { headline: 'Tu Video Pitch está disponible.', actions: [{ key: 'open', label: 'Ver video' }] };
    if (['in_production', 'video_in_review', 'finished', 'script_approved'].includes(requestStatus)) {
        return { headline: 'Tu Video Pitch está en proceso de producción.', actions: [{ key: 'open', label: 'Consultar estado' }] };
    }
    if (requestStatus === 'info_required') return { headline: 'El comité necesita información adicional.', actions: [{ key: 'open', label: 'Completar información' }] };
    if (requestStatus === 'script_pending_approval') return { headline: 'El guion está listo para tu aprobación.', actions: [{ key: 'open', label: 'Revisar guion' }] };
    if (requestStatus === 'cancelled') return { headline: 'La solicitud fue cancelada.', actions: [{ key: 'open', label: 'Ver solicitud' }] };
    if (commercialStatus === 'paid') return { headline: 'Aporte confirmado. Estamos revisando la información de tu proyecto.', actions: [{ key: 'open', label: 'Ver seguimiento' }] };
    if (['pending_payment', 'failed', 'processing'].includes(commercialStatus)) {
        return { headline: 'Tu solicitud fue recibida. Solo falta completar tu aporte para iniciar la producción.', actions: [{ key: 'pay', label: 'Solicitar Video Pitch' }, { key: 'open', label: 'Ver seguimiento' }] };
    }
    return { headline: 'Tu solicitud fue recibida y está en revisión.', actions: [{ key: 'open', label: 'Ver seguimiento' }] };
};

export default {
    COMMERCIAL_STATUSES, COMMERCIAL_KEYS, commercialMeta, CLUB_COMMERCIAL_LABELS, clubWording, isCommercialStatus, ORDER_STATUSES, ORDER_LABELS, OPEN_ORDER_STATUSES,
    SUPPORTED_CURRENCIES, DELIVERABLE_FORMATS, DEFAULT_PLANS, SPECIAL_PLAN, SUPERSEDED_PLAN_CODES, savingsPercent, staleOrderDecision, normalizePlanInput, VERSIONED_FIELDS, planNeedsNewVersion, planSnapshot,
    CREDIT_UNIT_LABEL, CREDIT_STAGES, creditStageMeta, normalizeCreditsBreakdown,
    ZERO_DECIMAL, toStripeAmount, fromStripeAmount, formatMoney, readSessionOutcome, REUSE_MARGIN_MS, reusableSession,
    commercialStatusOf, commerciallyCleared, GATED_PRODUCTION_STATUSES, productionGate, canChoosePlan, cardCopyOf,
};
