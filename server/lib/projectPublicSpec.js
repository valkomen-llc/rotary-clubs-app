// ════════════════════════════════════════════════════════════════════════════
// Códigos QR y ficha pública de los proyectos de la Feria — el CRITERIO (v4.1405)
//
// PURO: sin base, sin red, sin reloj propio. Decide:
//   - la forma del código permanente que va impreso en el QR (`/p/FP-XXXXXX`);
//   - QUÉ se publica de un proyecto (lista BLANCA sobre el expediente: nunca
//     documento de identidad, correos, teléfonos, firmas, pagos, aprobación del
//     Distrito ni notas internas);
//   - el estado PÚBLICO de un proyecto (publicado, no disponible, retirado,
//     archivo histórico) a partir de la publicación y del estado del proyecto;
//   - si se PUEDE publicar (el estado administrativo no es la publicación);
//   - la versión inglesa: SÓLO la traducción VERIFICADA por un Cadre, campo por
//     campo, y sólo si corresponde exactamente al texto español publicado;
//   - de dónde llegó una visita (QR, enlace, correo, WhatsApp, redes…).
//
// Lo usan el controlador (`projectFairPublicController.js`) y la prueba
// (`scripts/test-fair-project-qr.mjs`).
// ════════════════════════════════════════════════════════════════════════════
import crypto from 'crypto';
import { attributeSource, classifyAgent } from './linkTracking.js';

const str = (v) => (v === null || v === undefined ? '' : String(v));
const hashText = (text) => crypto.createHash('sha256').update(str(text), 'utf8').digest('hex').slice(0, 24);

// ── El código permanente ───────────────────────────────────────────────────
//
// ⚠️ EL CÓDIGO ES EL QUE VA IMPRESO: NO CAMBIA NUNCA. Se emite UNA vez por
// proyecto y se guarda; renombrar el proyecto, editar su descripción, cambiar
// el presupuesto o aprobar la traducción no lo tocan. De fábrica es la misma
// referencia del proyecto (`FP-JLDHLN`, la que el club ya conoce); si otra
// fila ya la usa (la referencia no tiene índice único), se genera otro código
// con el mismo alfabeto. Un código emitido no se reutiliza jamás.
export const CODE_RE = /^FP-[A-Z2-9]{4,10}$/;
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const normalizeCode = (raw) => {
    const c = str(raw).trim().toUpperCase().replace(/\s+/g, '');
    return CODE_RE.test(c) ? c : null;
};

export const randomCode = (rand = () => crypto.randomInt(0, CODE_ALPHABET.length)) => {
    let s = '';
    for (let i = 0; i < 7; i++) s += CODE_ALPHABET[rand()];
    return `FP-${s}`;
};

/** La dirección pública de un proyecto. Sin `?src`: es la que se copia y comparte. */
export const publicPathOf = (code) => `/p/${encodeURIComponent(code)}`;

/**
 * La dirección que va DENTRO del QR. Lleva `src=qr` para distinguir el escaneo
 * de la misma dirección copiada en un chat (el `Referer` no sirve: la cámara
 * no lo manda). No lleva ningún identificador de sesión ni dato privado.
 */
export const QR_SOURCE_PARAM = 'src';
export const qrUrlOf = (baseUrl, code) => `${str(baseUrl).replace(/\/+$/, '')}${publicPathOf(code)}?${QR_SOURCE_PARAM}=qr`;
export const publicUrlOf = (baseUrl, code) => `${str(baseUrl).replace(/\/+$/, '')}${publicPathOf(code)}`;

/**
 * El origen público del sitio de la Feria, a partir del dominio guardado en su
 * `Club`. Sin dominio (o mal escrito) cae en el origen de la petición: nunca se
 * inventa uno.
 */
export const baseUrlOf = ({ domain = '', fallbackOrigin = '' } = {}) => {
    const d = str(domain).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/[^a-z0-9.-]/g, '');
    if (d && d.includes('.')) return `https://${d}`;
    const f = str(fallbackOrigin).trim().replace(/\/+$/, '');
    return /^https?:\/\/[^\s/]+$/i.test(f) ? f : '';
};

// ── Publicación ────────────────────────────────────────────────────────────
//
// `status` guardado en `ProjectFairPublicLink`: unpublished | published | retired.
// La PUBLICACIÓN es una decisión explícita del comité y es una FOTOGRAFÍA
// (`content`) de lo autorizado en ese momento: si después el club cambia algo,
// el público sigue viendo la última versión publicada hasta que se vuelva a
// publicar («Publicado con cambios pendientes»).
export const LINK_STATUSES = ['unpublished', 'published', 'retired'];

/**
 * Estados del PROYECTO (`workflowStatus`) en los que se puede publicar. El
 * estado administrativo no es la publicación: un proyecto «En revisión» tiene
 * su QR (el comité lo genera y lo imprime) pero su contenido no sale al público
 * hasta que esté aprobado. Lo fija la tabla del pedido.
 */
export const PUBLISHABLE_WORKFLOW = new Set(['approved', 'sent_to_grants', 'closed']);
/** Estados del proyecto que RETIRAN lo publicado (mensaje de no disponible). */
export const RETIRING_WORKFLOW = new Set(['withdrawn', 'rejected']);

export const WORKFLOW_HINT = {
    draft: 'El proyecto está en borrador: no se publica.',
    formulating: 'El proyecto está en formulación: no se publica.',
    received: 'El proyecto está postulado pero no aprobado: el código QR se puede generar e imprimir, el contenido se publica cuando el comité lo apruebe.',
    in_review: 'El proyecto está en revisión: el código QR se puede generar e imprimir, el contenido se publica cuando el comité lo apruebe.',
    needs_changes: 'El proyecto requiere ajustes: el contenido se publica cuando el comité lo apruebe.',
    rejected: 'El proyecto fue rechazado: no se publica.',
    withdrawn: 'El proyecto fue retirado: no se publica.',
};

/** ¿Se puede publicar (o volver a publicar) este proyecto? */
export const publishEligibility = (submission) => {
    const row = submission || {};
    if (!row.id) return { ok: false, code: 'missing', reason: 'El proyecto no existe.' };
    if (row.archivedAt) return { ok: false, code: 'archived', reason: 'El proyecto está archivado: restáuralo para publicarlo.' };
    const wf = str(row.workflowStatus || 'received');
    if (!PUBLISHABLE_WORKFLOW.has(wf)) {
        return { ok: false, code: 'workflow', reason: WORKFLOW_HINT[wf] || 'El proyecto debe estar Aprobado para publicarse.' };
    }
    return { ok: true, code: 'ok', reason: null };
};

/**
 * El estado PÚBLICO del proyecto: lo que verá quien escanea. Orden de
 * severidad (el primero que aplica manda):
 *   eliminado → retirado (por el comité o por el estado del proyecto) →
 *   archivado sin acceso histórico → no publicado → archivo histórico → publicado.
 */
export const PUBLIC_STATES = {
    published: { label: 'Publicado', visible: true },
    historic: { label: 'Archivo histórico', visible: true },
    not_published: { label: 'Sin publicar', visible: false },
    retired: { label: 'Retirado', visible: false },
};

export const publicStateOf = ({ submission = null, link = null } = {}) => {
    if (!link) return { state: 'not_published', ...PUBLIC_STATES.not_published, reason: 'no_link' };
    if (!submission) return { state: 'retired', ...PUBLIC_STATES.retired, reason: 'deleted' };
    if (link.status === 'retired') return { state: 'retired', ...PUBLIC_STATES.retired, reason: 'retired_by_committee' };
    if (RETIRING_WORKFLOW.has(str(submission.workflowStatus))) return { state: 'retired', ...PUBLIC_STATES.retired, reason: `workflow_${submission.workflowStatus}` };
    const published = link.status === 'published' && link.content && typeof link.content === 'object';
    if (submission.archivedAt) {
        if (published && link.keepWhenArchived !== false) return { state: 'historic', ...PUBLIC_STATES.historic, reason: 'archived' };
        return { state: 'retired', ...PUBLIC_STATES.retired, reason: 'archived' };
    }
    if (!published) return { state: 'not_published', ...PUBLIC_STATES.not_published, reason: 'not_published' };
    return { state: 'published', ...PUBLIC_STATES.published, reason: null };
};

// ── Qué se publica ─────────────────────────────────────────────────────────
//
// ⚠️ LISTA BLANCA. Cada bloque dice de qué campo del expediente sale (`path`):
// así la versión inglesa se arma con la traducción verificada DE ESE campo, y
// la prueba comprueba que nada de lo privado viaje. El orden de las fuentes es
// el de la libreta (`BOOKLET_BLOCKS`): Formulación → Solicitud del FDD →
// registro inicial.
export const PUBLIC_TEXT_BLOCKS = [
    { key: 'summary', label: 'Descripción del proyecto', labelEn: 'About the project', sources: ['master.objetivos.projectDescription', 'submission.projectDescription'] },
    { key: 'problem', label: 'Problemática identificada', labelEn: 'The need', sources: ['master.necesidades.needs', 'fdd_2026_2027.necesidades.needsAssessmentSummary'] },
    { key: 'objective', label: 'Objetivo del proyecto', labelEn: 'Project objective', sources: ['master.objetivos.generalObjective', 'fdd_2026_2027.objetivo.mainObjective'] },
    { key: 'beneficiaries', label: 'Población beneficiaria', labelEn: 'Beneficiaries', sources: ['master.necesidades.beneficiaries', 'fdd_2026_2027.objetivo.beneficiaries'] },
    { key: 'beneficiariesCount', label: 'Número de beneficiarios', labelEn: 'Number of beneficiaries', sources: ['fdd_2026_2027.objetivo.beneficiariesCount', 'master.necesidades.beneficiariesCount'], short: true },
    { key: 'impact', label: 'Impacto esperado', labelEn: 'Expected impact', sources: ['master.necesidades.needsResponse'] },
    { key: 'sustainability', label: 'Sostenibilidad', labelEn: 'Sustainability', sources: ['master.sostenibilidad.sustainability'] },
    { key: 'community', label: 'Participación de la comunidad', labelEn: 'Community involvement', sources: ['master.sostenibilidad.communityRole'] },
];

export const PROJECT_NAME_SOURCES = ['master.identificacion.projectName', 'fdd_2026_2027.proyecto.projectName', 'submission.projectName'];
export const CLUB_SOURCES = ['master.identificacion.clubName', 'fdd_2026_2027.club.clubName', 'submission.clubName'];
export const LOCATION_SOURCES = ['fdd_2026_2027.proyecto.location', 'master.identificacion.city', 'submission.city'];
export const FOCUS_SOURCES = ['master.identificacion.focusAreas', 'fdd_2026_2027.proyecto.focusArea', 'submission.focusArea'];

/** Rutas que JAMÁS se publican, aunque una plantilla futura las ponga en una fuente. */
export const NEVER_PUBLIC = [
    /^submission\.(email|phone|document|firstName|lastName|notes|clubRole)$/,
    /(Email|Phone|Signature|SignatureDate)$/,
    /^fdd_2026_2027\.(presidente|lfri|contactos|declaraciones|aprobacion)\./,
    /^master\.contacto\./,
];
export const isNeverPublic = (path) => NEVER_PUBLIC.some(re => re.test(str(path)));

/** Montos escritos con miles: «30.000», «30,000», «US$ 30.000,50». */
export const moneyNumber = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    let s = str(v).replace(/[^\d.,-]/g, '');
    if (!s || !/\d/.test(s)) return null;
    const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    if (lastDot >= 0 && lastComma >= 0) {
        const dec = lastDot > lastComma ? '.' : ',';
        s = s.split(dec === '.' ? ',' : '.').join('');
        if (dec === ',') s = s.replace(',', '.');
    } else if (lastComma >= 0 || lastDot >= 0) {
        const sep = lastComma >= 0 ? ',' : '.';
        const parts = s.split(sep);
        // Un separador seguido de exactamente tres cifras (y más de un grupo,
        // o sin decimales posibles) son miles: «30.000» es treinta mil.
        s = parts.length > 2 || (parts.length === 2 && parts[1].length === 3) ? parts.join('') : parts.join('.');
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
};

const fieldMap = (dossier) => {
    const out = new Map();
    for (const g of dossier?.groups || []) for (const s of g.sections || []) for (const f of s.fields || []) out.set(f.path, f);
    return out;
};

const textOf = (f) => {
    if (!f) return '';
    if (Array.isArray(f.value)) return f.value.map(str).map(x => x.trim()).filter(Boolean).join(', ');
    return str(f.value).trim();
};

const firstFilled = (idx, sources) => {
    for (const path of sources) {
        if (isNeverPublic(path)) continue;
        const f = idx.get(path);
        const text = textOf(f);
        if (text) return { path, text, field: f };
    }
    return null;
};

/** «Rotary Distrito 4281» → «Distrito 4281». */
export const districtLabel = (raw) => {
    const s = str(raw).trim();
    const m = s.match(/(\d{4})/);
    return m ? `Distrito ${m[1]}` : s;
};

/**
 * El contenido PÚBLICO de un proyecto, en español, a partir del expediente
 * (`buildDossier`). Es lo que se fotografía al publicar. Cada texto lleva su
 * `path` y la huella de su texto (`h`): con eso la versión inglesa se arma
 * campo a campo con la traducción verificada que corresponde EXACTAMENTE.
 */
export const buildPublicContent = (dossier, { submission = {} } = {}) => {
    const idx = fieldMap(dossier);
    const pick = (sources) => {
        const hit = firstFilled(idx, sources);
        return hit ? { path: hit.path, text: hit.text, h: hashText(hit.text) } : null;
    };
    const name = pick(PROJECT_NAME_SOURCES) || { path: 'submission.projectName', text: str(submission.projectName), h: hashText(submission.projectName) };
    const club = pick(CLUB_SOURCES) || { path: 'submission.clubName', text: str(submission.clubName), h: hashText(submission.clubName) };

    // Áreas de enfoque: la lista de la Formulación, o la elegida en el FDD o en
    // el registro (valores de catálogo: se traducen por el glosario, sin IA).
    let focusAreas = [];
    for (const path of FOCUS_SOURCES) {
        const f = idx.get(path);
        if (!f) continue;
        const v = Array.isArray(f.value) ? f.value.map(str).map(x => x.trim()).filter(Boolean) : (textOf(f) ? [textOf(f)] : []);
        if (v.length) { focusAreas = v.slice(0, 7); break; }
    }

    const blocks = [];
    for (const b of PUBLIC_TEXT_BLOCKS) {
        const hit = pick(b.sources);
        if (hit) blocks.push({ key: b.key, ...hit });
    }

    // Presupuesto y necesidades de financiación: sólo cifras del proyecto, nunca
    // pagos de la inscripción. El presupuesto vigente es el del FDD; si no, el
    // de la Formulación; si no, el inscrito.
    const n = (path) => moneyNumber(idx.get(path)?.value);
    const matrixUsd = () => {
        const v = idx.get('master.presupuesto.budgetTable')?.value;
        return v && typeof v === 'object' ? moneyNumber(v?.projectCost?.usd) : null;
    };
    const budgetUsd = n('fdd_2026_2027.presupuesto.budgetUsd') ?? matrixUsd() ?? n('submission.budgetUsd');
    const money = {
        budgetUsd: budgetUsd && budgetUsd > 0 ? budgetUsd : null,
        requestedFddUsd: (n('fdd_2026_2027.fdd.requestedUsd') || null),
        clubsDistrictUsd: (n('fdd_2026_2027.aportes.clubsDistrictUsd') || null),
        foreignClubsUsd: (n('fdd_2026_2027.aportes.foreignClubsUsd') || null),
    };

    return {
        v: 1,
        projectName: name,
        club,
        district: districtLabel(submission.district),
        location: pick(LOCATION_SOURCES),
        focusAreas,
        blocks,
        money,
    };
};

/** La huella del contenido público: cambia sólo si cambia lo que se publicaría. */
export const contentFingerprint = (content) => hashText(JSON.stringify(content ?? null));

// ── La versión inglesa ─────────────────────────────────────────────────────
//
// ⚠️ SÓLO LA VERIFICADA. `version` es la fila de
// `ProjectDossierTranslationVersion` vigente en la cabecera, y sólo cuenta si
// es una VERIFICACIÓN (`kind = 'verification'`: la hizo un Cadre o un perfil
// autorizado con todo revisado). Una aprobación heredada, un borrador de IA o
// un campo sin revisar NO se publican.
//
// Campo por campo: se usa la traducción verificada de ESA ruta sólo si su
// huella de origen (`sourceHash`) corresponde al texto español PUBLICADO. Si
// el club cambió ese texto y se volvió a publicar sin verificar de nuevo, ese
// bloque sale en español con la nota «English version pending verification»:
// nunca se muestra en inglés un texto que dice otra cosa que el original.
export const VERIFICATION_KIND = 'verification';

export const isVerifiedVersion = (header, version) => !!(
    header && header.approvedVersionId && version && version.id === header.approvedVersionId
    && (version.kind === VERIFICATION_KIND || header.approvalKind === VERIFICATION_KIND)
    && !header.revokedAt
);

const translatedFrom = (version, item, dossierHash) => {
    if (!item) return null;
    const f = version?.fields?.[item.path];
    if (!f || !str(f.text).trim()) return null;
    // La huella del expediente (`hashOf` de projectDossier.js) se calcula sobre
    // el texto exacto del campo; la guardamos aparte como `dh` al publicar.
    const expected = dossierHash ?? item.dh ?? null;
    if (expected && f.sourceHash && f.sourceHash !== expected) return null;
    return str(f.text).trim();
};

/**
 * El contenido en inglés. `glossaryLookup(value)` traduce valores de catálogo
 * (áreas de enfoque). Devuelve null si no hay verificación.
 */
export const englishContent = (content, { header = null, version = null, glossaryLookup = () => null } = {}) => {
    if (!content || !isVerifiedVersion(header, version)) return null;
    let pending = 0;
    const tr = (item) => {
        if (!item) return null;
        const t = translatedFrom(version, item);
        if (t) return { ...item, text: t, original: false };
        // Datos (nombres de club, ciudades, cifras escritas) no se traducen: se
        // muestran tal cual y no cuentan como pendientes.
        if (item.data) return { ...item, original: false };
        pending += 1;
        return { ...item, original: true };
    };
    const projectName = tr(content.projectName);
    const blocks = (content.blocks || []).map(b => tr(b));
    return {
        ...content,
        projectName,
        club: content.club ? { ...content.club, original: false } : null,
        location: content.location ? { ...content.location, original: false } : null,
        district: str(content.district).replace(/^Distrito\b/, 'District'),
        focusAreas: (content.focusAreas || []).map(a => glossaryLookup(a) || a),
        blocks,
        pendingBlocks: pending,
    };
};

/**
 * Al PUBLICAR se guarda, junto a cada texto, la huella que el expediente usa
 * para sus traducciones (`dh`). Así la comparación con `sourceHash` es la
 * misma que hace el módulo de traducción, sin recalcularla con otro criterio.
 */
export const withDossierHashes = (content, hashOf) => {
    const add = (item) => (item ? { ...item, dh: hashOf(item.text) } : item);
    return {
        ...content,
        projectName: add(content.projectName),
        club: content.club ? { ...content.club, data: true } : content.club,
        location: content.location ? { ...content.location, data: true } : content.location,
        blocks: (content.blocks || []).map(b => {
            const def = PUBLIC_TEXT_BLOCKS.find(d => d.key === b.key);
            // Un número de beneficiarios escrito como cifra es un dato.
            const data = def?.short && !/\p{L}{3,}/u.test(str(b.text));
            return { ...add(b), ...(data ? { data: true } : {}) };
        }),
    };
};

// ── Idioma ─────────────────────────────────────────────────────────────────
//
// Prioridad: 1) el que pide el visitante (`?lang=`), 2) el que ya eligió en la
// plataforma, 3) el del navegador, 4) español. Un idioma que el proyecto no
// tiene se salta (con aviso si era el pedido o el elegido).
export const PUBLIC_LANGS = ['es', 'en'];
export const resolveLang = ({ explicit = '', chosen = '', browser = '', available = ['es'] } = {}) => {
    const norm = (l) => str(l).trim().toLowerCase().slice(0, 2);
    const avail = new Set(available);
    const steps = [['explicit', norm(explicit)], ['chosen', norm(chosen)], ['browser', norm(browser)]];
    let wanted = null;
    for (const [via, l] of steps) {
        if (!l || !PUBLIC_LANGS.includes(l)) continue;
        if (avail.has(l)) return { lang: l, via, unavailable: wanted };
        if (!wanted && via !== 'browser') wanted = l;
        if (!wanted && via === 'browser' && l !== 'es') wanted = l;
    }
    return { lang: 'es', via: 'default', unavailable: wanted && wanted !== 'es' ? wanted : null };
};

// ── Analítica ──────────────────────────────────────────────────────────────
//
// Qué se registra: vista de la ficha, cambio de idioma y CONVERSIONES
// (contacto enviado, clic en «Contribuir», compartir). Nunca la IP: el
// visitante es un hash seudónimo (misma semilla que los enlaces inteligentes).
export const EVENT_KINDS = ['view', 'lang', 'contact', 'contribute', 'share'];
export const CONVERSION_KINDS = new Set(['contact', 'contribute', 'share']);

export const SOURCE_LABELS = {
    qr: 'Código QR',
    share: 'Compartido desde la ficha',
    mailing: 'Correo / mailing',
    whatsapp: 'WhatsApp',
    social: 'Redes sociales',
    search: 'Buscadores',
    referral: 'Otro sitio',
    internal: 'Navegación en la Feria',
    direct: 'Directo o desconocido',
};
const SOCIAL = new Set(['facebook', 'instagram', 'x', 'linkedin', 'telegram', 'tiktok', 'youtube']);

/**
 * De dónde llegó la visita. El parámetro que pusimos NOSOTROS (`src=qr` en la
 * dirección del QR, `src=share` al compartir) manda; después las UTM de quien
 * armó la campaña; después el `Referer`. Sin nada: «Directo o desconocido»
 * (WhatsApp en el móvil no manda `Referer`: por eso no se dice «Directo» a
 * secas).
 */
export const sourceOf = ({ src = '', utmSource = '', utmMedium = '', referrer = '', ownHost = '' } = {}) => {
    const s = str(src).trim().toLowerCase();
    if (s === 'qr') return 'qr';
    if (s === 'share') return 'share';
    if (['mailing', 'email', 'correo'].includes(s)) return 'mailing';
    if (s === 'whatsapp') return 'whatsapp';
    const medium = str(utmMedium).trim().toLowerCase();
    const source = str(utmSource).trim().toLowerCase();
    if (medium === 'email' || medium === 'mailing' || source === 'mailing' || source === 'newsletter') return 'mailing';
    if (source === 'whatsapp' || medium === 'whatsapp') return 'whatsapp';
    if (['facebook', 'instagram', 'linkedin', 'x', 'twitter', 'tiktok', 'youtube'].includes(source) || medium === 'social') return 'social';
    const attr = attributeSource({ referrer });
    if (attr.kind === 'directo') return 'direct';
    if (ownHost && attr.referrerHost && attr.referrerHost === str(ownHost).toLowerCase().replace(/^www\./, '')) return 'internal';
    if (attr.kind === 'whatsapp') return 'whatsapp';
    if (attr.kind === 'email') return 'mailing';
    if (SOCIAL.has(attr.kind)) return 'social';
    if (attr.kind === 'google' || attr.kind === 'bing') return 'search';
    return 'referral';
};

/** Persona o máquina (mismo criterio que los enlaces inteligentes). */
export const agentOf = (userAgent, headers = {}) => classifyAgent(userAgent, headers);

/** País de la visita: sólo la cabecera de dos letras del borde (Vercel). */
export const countryOf = (headers = {}) => {
    const c = str(headers['x-vercel-ip-country'] || headers['cf-ipcountry'] || '').trim().toUpperCase();
    return /^[A-Z]{2}$/.test(c) && c !== 'XX' ? c : null;
};

export const PERIOD_DAYS = { '7d': 7, '30d': 30, '90d': 90, all: null };
export const periodDays = (p) => (Object.prototype.hasOwnProperty.call(PERIOD_DAYS, p) ? PERIOD_DAYS[p] : 30);

/** Una URL de «Contribuir» aceptable: https, sin credenciales, acotada. */
export const cleanContributeUrl = (raw) => {
    const s = str(raw).trim();
    if (!s) return '';
    try {
        const u = new URL(s);
        if (u.protocol !== 'https:' || u.username || u.password) return null;
        return u.toString().slice(0, 600);
    } catch {
        return null;
    }
};

export default {
    CODE_RE, CODE_ALPHABET, normalizeCode, randomCode, publicPathOf, qrUrlOf, publicUrlOf, baseUrlOf, QR_SOURCE_PARAM,
    LINK_STATUSES, PUBLISHABLE_WORKFLOW, RETIRING_WORKFLOW, WORKFLOW_HINT, publishEligibility, PUBLIC_STATES, publicStateOf,
    PUBLIC_TEXT_BLOCKS, PROJECT_NAME_SOURCES, CLUB_SOURCES, LOCATION_SOURCES, FOCUS_SOURCES, NEVER_PUBLIC, isNeverPublic,
    moneyNumber, districtLabel, buildPublicContent, contentFingerprint, VERIFICATION_KIND, isVerifiedVersion,
    englishContent, withDossierHashes, PUBLIC_LANGS, resolveLang, EVENT_KINDS, CONVERSION_KINDS, SOURCE_LABELS,
    sourceOf, agentOf, countryOf, PERIOD_DAYS, periodDays, cleanContributeUrl,
};
