// ════════════════════════════════════════════════════════════════════
// Seguimiento de presentaciones y videos — por CLUBES y por PROYECTOS
// (v4.1455.0)
//
// El comité necesita saber, sin contar a mano, cuántos CLUBES ya entregaron
// su presentación y su video. Un club puede postular más de un proyecto, así
// que contar filas daría cifras infladas: aquí se agrupa por club.
//
// Este archivo es el CRITERIO, puro (sin base ni red). Lee el seguimiento que
// ya calcula `trackingOf` (projectDocumentTracking.js): NO vuelve a decidir
// qué es una presentación «cargada» o un video «cargado» —lo dice el estado de
// entrega de ESE motor—, así que las tarjetas, el filtro de la tabla, el
// detalle por club, las exportaciones y los recordatorios cuentan lo mismo.
//
// Reglas:
// - Sólo cuentan los proyectos ACTIVOS: postulados (no borradores), no
//   retirados ni rechazados, no archivados. No depende del pago.
// - «Cargado» = entregado según el motor (cargada, en revisión o validada).
//   Una corrección pedida, un rechazo, un archivo retirado o una referencia
//   vacía NO cuentan. «Validado» se informa aparte: cargado ≠ validado.
// - «No aplica» (de la Convocatoria o del proyecto) no se exige.
// - El CLUB se identifica por su distrito + el nombre normalizado
//   (`clubKey`, el mismo de la sustitución de postulaciones): «Club Rotario
//   Cúcuta» y «cucuta» son el mismo club, también si sus proyectos vinieron
//   en inscripciones distintas. Sin nombre, la llave es la inscripción.
// - Un club CUMPLE un requisito cuando TODOS sus proyectos que lo deben lo
//   entregaron; si sólo algunos, es «parcial».
// ════════════════════════════════════════════════════════════════════
import { clubKey, districtKey } from './projectFairSubstitution.js';
import { isApplied, projectStateOf } from './projectFairLifecycle.js';

export const DELIVERY_REQS = ['presentation', 'video'];

/** ¿Entra el proyecto en el seguimiento activo? */
export const isActiveForDelivery = (row) =>
    !!row && isApplied(row) && !['withdrawn', 'rejected'].includes(projectStateOf(row)) && !row.archivedAt;

/** La llave de club de una fila (distrito + nombre normalizado). */
export const clubIdentityOf = (row) => {
    const name = clubKey(row?.clubName);
    if (name) return `${districtKey(row?.district) || '-'}|${name}`;
    return `reg|${row?.registrationId || row?.id}`;
};

/**
 * El estado de UN requisito de archivo de UN proyecto.
 * `state`: delivered | pending | na. `review`: el estado del motor
 * (uploaded, in_review, validated, changes_requested, rejected, pending).
 */
export const requirementDelivery = (tracking, key) => {
    const r = tracking?.requirements?.find(x => x.key === key);
    if (!r) return { state: 'na', review: 'not_applicable', label: 'No aplica', validated: false, uploadedAt: null };
    const delivered = !!(r.applies && r.delivered);
    const required = !!(r.applies && r.counts);
    const state = delivered ? 'delivered' : required ? 'pending' : 'na';
    return {
        state,
        review: r.status?.key || 'pending',
        label: r.status?.label || '',
        validated: delivered && r.status?.key === 'validated',
        uploadedAt: delivered ? (r.file?.uploadedAt || null) : null,
        fileName: delivered ? (r.file?.fileName || null) : null,
    };
};

const fulfilled = (d) => d.state !== 'pending';

/** Presentación y video de un proyecto, con su clasificación. */
export const projectDeliveryOf = (tracking) => {
    const presentation = requirementDelivery(tracking, 'presentation');
    const video = requirementDelivery(tracking, 'video');
    const both = fulfilled(presentation) && fulfilled(video) && (presentation.state === 'delivered' || video.state === 'delivered');
    const pendingCount = [presentation, video].filter(d => d.state === 'pending').length;
    const deliveredCount = [presentation, video].filter(d => d.state === 'delivered').length;
    return {
        presentation, video, both,
        bothPending: presentation.state === 'pending' && video.state === 'pending',
        // Proyecto parcial: entregó uno de los dos y le falta el otro.
        partial: deliveredCount > 0 && pendingCount > 0,
    };
};

/** El estado de un requisito sumado sobre los proyectos de un club. */
const aggregate = (items) => {
    const applicable = items.filter(d => d.state !== 'na');
    const delivered = applicable.filter(d => d.state === 'delivered');
    const validated = delivered.filter(d => d.validated).length;
    const total = applicable.length;
    let state;
    if (!total) state = 'na';
    else if (delivered.length === total) state = 'complete';
    else if (delivered.length) state = 'partial';
    else state = 'pending';
    const label = state === 'complete' ? (total > 1 ? `Completo (${total}/${total})` : 'Entregado')
        : state === 'partial' ? `${delivered.length}/${total} Parcial`
            : state === 'pending' ? (total > 1 ? `Pendiente (0/${total})` : 'Pendiente')
                : 'No aplica';
    return { state, label, delivered: delivered.length, total, validated };
};

/**
 * Agrupa los proyectos ACTIVOS por club.
 * @param {Array} rows       filas de `ProjectFairSubmission`
 * @param {Map}   trackingMap id → `trackingOf(...)`
 */
export const groupClubs = (rows = [], trackingMap = new Map()) => {
    const map = new Map();
    for (const row of rows) {
        if (!isActiveForDelivery(row)) continue;
        const t = trackingMap.get(row.id);
        if (!t) continue;
        const key = clubIdentityOf(row);
        if (!map.has(key)) map.set(key, { key, clubName: row.clubName || '(sin nombre)', district: row.district || null, projects: [] });
        const d = projectDeliveryOf(t);
        const stamps = [d.presentation.uploadedAt, d.video.uploadedAt].filter(Boolean).map(v => new Date(v).getTime()).filter(Number.isFinite);
        map.get(key).projects.push({
            id: row.id, publicRef: row.publicRef || null, projectName: row.projectName || '(sin nombre)',
            workflowStatus: projectStateOf(row), email: row.email || null, phone: row.phone || null,
            // v4.1462 — El encargado y si se le puede escribir. `email` y `phone` NO
            // salen tal cual: el controlador los retira y arma `contact` por perfil.
            responsable: [row.firstName, row.lastName].filter(Boolean).join(' ') || null,
            hasEmail: !!String(row.email || '').trim(),
            hasPhone: !!String(row.phone || '').replace(/\D/g, ''),
            presentation: d.presentation, video: d.video, both: d.both, bothPending: d.bothPending, partial: d.partial,
            lastUploadAt: stamps.length ? new Date(Math.max(...stamps)).toISOString() : null,
        });
    }
    const clubs = [];
    for (const c of map.values()) {
        c.projects.sort((a, b) => String(a.publicRef || a.id).localeCompare(String(b.publicRef || b.id)));
        const presentation = aggregate(c.projects.map(p => p.presentation));
        const video = aggregate(c.projects.map(p => p.video));
        const ok = (s) => s === 'complete' || s === 'na';
        const both = ok(presentation.state) && ok(video.state) && (presentation.state === 'complete' || video.state === 'complete');
        const bothPending = presentation.state === 'pending' && video.state === 'pending';
        const partial = presentation.state === 'partial' || video.state === 'partial';
        const stamps = c.projects.map(p => p.lastUploadAt).filter(Boolean).sort();
        clubs.push({
            ...c,
            projectCount: c.projects.length,
            presentation, video, both, bothPending, partial,
            lastUploadAt: stamps.length ? stamps[stamps.length - 1] : null,
        });
    }
    return clubs.sort((a, b) => a.clubName.localeCompare(b.clubName, 'es'));
};

// ── Vistas (cada tarjeta es un filtro) ───────────────────────────────
// `test` recibe la unidad (club o proyecto) con la misma forma:
// presentation.state / video.state y las banderas both/bothPending/partial.
const pendingState = (s) => s === 'pending' || s === 'partial';
const deliveredState = (s) => s === 'delivered' || s === 'complete';
export const DELIVERY_VIEWS = [
    { key: 'presentacion_cargada', label: 'Presentaciones cargadas', test: (u) => deliveredState(u.presentation.state) },
    { key: 'video_cargado', label: 'Videos cargados', test: (u) => deliveredState(u.video.state) },
    { key: 'ambos_cargados', label: 'Presentación y video cargados', test: (u) => u.both },
    { key: 'presentacion_pendiente', label: 'Presentaciones pendientes', test: (u) => pendingState(u.presentation.state) },
    { key: 'video_pendiente', label: 'Videos pendientes', test: (u) => pendingState(u.video.state) },
    { key: 'ambos_pendientes', label: 'Ambos requisitos pendientes', test: (u) => u.bothPending },
    { key: 'parcial', label: 'Cumplimiento parcial', test: (u) => u.partial },
];
export const DELIVERY_VIEW_KEYS = DELIVERY_VIEWS.map(v => v.key);
export const deliveryViewOptions = () => DELIVERY_VIEWS.map(({ key, label }) => ({ key, label }));
export const DELIVERY_UNITS = ['clubes', 'proyectos'];
export const deliveryUnitOf = (q = {}) => (String(q.entregaPor || '') === 'proyectos' ? 'proyectos' : 'clubes');
export const hasDeliveryQuery = (q = {}) => DELIVERY_VIEW_KEYS.includes(String(q.entrega || ''));

const pct = (n, total) => (total ? Math.round((n / total) * 1000) / 10 : 0);

const countUnits = (units) => {
    const total = units.length;
    const c = (key) => units.filter(DELIVERY_VIEWS.find(v => v.key === key).test).length;
    const counts = {
        total,
        presentationDelivered: c('presentacion_cargada'),
        videoDelivered: c('video_cargado'),
        bothDelivered: c('ambos_cargados'),
        presentationPending: c('presentacion_pendiente'),
        videoPending: c('video_pendiente'),
        bothPending: c('ambos_pendientes'),
        partial: c('parcial'),
    };
    return {
        ...counts,
        pct: {
            presentationDelivered: pct(counts.presentationDelivered, total),
            videoDelivered: pct(counts.videoDelivered, total),
            bothDelivered: pct(counts.bothDelivered, total),
        },
    };
};

/**
 * Indicadores en las dos unidades. Los porcentajes los calcula el servidor
 * (el navegador sólo los pinta). La validación se informa por ARCHIVO.
 */
export const summarizeDelivery = (rows = [], trackingMap = new Map()) => {
    const clubs = groupClubs(rows, trackingMap);
    const projects = clubs.flatMap(c => c.projects);
    const files = (key) => {
        const delivered = projects.filter(p => p[key].state === 'delivered');
        return {
            delivered: delivered.length,
            validated: delivered.filter(p => p[key].validated).length,
            inReview: delivered.filter(p => p[key].review === 'in_review').length,
            changesRequested: projects.filter(p => p[key].review === 'changes_requested').length,
        };
    };
    return {
        clubs: countUnits(clubs),
        projects: countUnits(projects),
        validation: { presentation: files('presentation'), video: files('video') },
    };
};

/**
 * Filtra las filas del listado por la vista de entrega elegida. En la
 * unidad «clubes», una fila pasa si SU CLUB está en el grupo (la tabla
 * muestra todos los proyectos de esos clubes); en «proyectos», si el
 * proyecto lo está. Las filas no activas nunca pasan un filtro de entrega.
 */
export const filterByDelivery = (rows = [], trackingMap = new Map(), q = {}) => {
    const view = DELIVERY_VIEWS.find(v => v.key === String(q.entrega || ''));
    if (!view) return rows;
    const clubs = groupClubs(rows, trackingMap);
    if (deliveryUnitOf(q) === 'proyectos') {
        const ok = new Set(clubs.flatMap(c => c.projects).filter(view.test).map(p => p.id));
        return rows.filter(r => ok.has(r.id));
    }
    const ok = new Set(clubs.filter(view.test).flatMap(c => c.projects.map(p => p.id)));
    return rows.filter(r => ok.has(r.id));
};

/** Los clubes (o proyectos) de una vista, para el detalle. */
export const clubsInView = (clubs = [], q = {}) => {
    const view = DELIVERY_VIEWS.find(v => v.key === String(q.entrega || ''));
    if (!view) return clubs;
    if (deliveryUnitOf(q) === 'proyectos') {
        return clubs.map(c => ({ ...c, projects: c.projects.filter(view.test) })).filter(c => c.projects.length);
    }
    return clubs.filter(view.test);
};

export default {
    isActiveForDelivery, clubIdentityOf, projectDeliveryOf, groupClubs, summarizeDelivery,
    filterByDelivery, clubsInView, DELIVERY_VIEWS, deliveryViewOptions, hasDeliveryQuery,
};
