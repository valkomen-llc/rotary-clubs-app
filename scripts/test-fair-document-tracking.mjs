// ════════════════════════════════════════════════════════════════════
// test:fair:document-tracking — Seguimiento documental (v4.1332), sin base ni
// red: el motor de avance, el criterio documental y las invariantes leídas de
// los archivos. Corre en `prebuild`.
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const read = (p) => readFileSync(`${REPO}/${p}`, 'utf8');
const { formProgressOf, completionOf, missingRequired, fieldApplies, fieldIsRequired } = await import(`${REPO}/server/lib/projectFormEngine.js`);
const T = await import(`${REPO}/server/lib/projectDocumentTracking.js`);
const { OWNED_TABLES, OWNED_COLUMNS } = await import(`${REPO}/server/lib/ensureProjectDocumentSchema.js`);

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log(`  ✓ ${m}`); };

console.log('── Motor de avance (la única cuenta)');
const tpl = { sections: [
    { key: 's1', title: 'Datos', fields: [
        { key: 'name', label: 'Nombre', type: 'text', required: true },
        { key: 'mail', label: 'Correo', type: 'email', required: true },
        { key: 'opt', label: 'Opcional', type: 'text' },
        { key: 'calc', label: 'Total', type: 'computed', required: true, compute: { op: 'sum', sources: [] } },
    ] },
    { key: 's2', title: 'Subvención', fields: [
        { key: 'asked', label: '¿Solicitó?', type: 'select', required: true, options: ['Sí', 'No'] },
        { key: 'gg', label: 'Número GG', type: 'text', requiredIf: { field: 's2.asked', equals: 'Sí' } },
        { key: 'doc', label: 'Soporte', type: 'file', required: true, appliesIf: { field: 's2.asked', equals: 'Sí' } },
    ] },
    { key: 'adm', title: 'Distrito', adminOnly: true, fields: [{ key: 'firma', label: 'Firma', type: 'text', required: true }] },
] };
ok(formProgressOf(tpl, {}).pct === 0, 'vacío: 0 %');
let p = formProgressOf(tpl, { s1: { name: 'Ana', mail: 'ana@club.org' }, s2: { asked: 'No' } });
ok(p.pct === 100 && p.total === 3, 'con «No», el GG y el soporte no aplican: 3 obligatorios, 100 %');
ok(!p.missing.length && !p.invalid.length, 'nada pendiente');
p = formProgressOf(tpl, { s1: { name: 'Ana', mail: 'ana@club.org' }, s2: { asked: 'Sí' } });
ok(p.total === 5 && p.pct === 60, 'con «Sí», el GG (requiredIf) y el soporte (appliesIf) entran: 3 de 5 = 60 %');
ok(p.missing.map(m => m.key).sort().join() === 'doc,gg', 'y se nombran los dos que faltan');
p = formProgressOf(tpl, { s1: { name: 'Ana', mail: 'no-es-correo' }, s2: { asked: 'No' } });
ok(p.pct === 67 && p.invalid[0]?.key === 'mail', 'un correo inválido NO cuenta como diligenciado (2 de 3)');
ok(p.sections.find(s => s.key === 's1').complete === false, 'la sección con el inválido queda incompleta');
p = formProgressOf(tpl, { s1: { name: 'Ana', mail: 'ana@club.org', opt: '' }, s2: { asked: 'No' } });
ok(p.pct === 100, 'un opcional vacío no impide el 100 %');
ok(!formProgressOf(tpl, {}).sections.some(s => s.key === 'adm'), 'la sección del Distrito no cuenta para el club');
const big = { sections: [{ key: 'a', title: 'A', fields: Array.from({ length: 300 }, (_, i) => ({ key: `f${i}`, label: `F${i}`, type: 'text', required: true })) }] };
const almost = { a: Object.fromEntries(Array.from({ length: 299 }, (_, i) => [`f${i}`, 'x'])) };
ok(completionOf(big, almost) === 99, '299 de 300 se muestra 99 %, nunca 100 % con algo pendiente');
ok(completionOf(tpl, { s1: { name: 'A', mail: 'a@b.org' }, s2: { asked: 'No' } }) === 100, 'completionOf es formProgressOf');
ok(missingRequired(tpl, { s1: {}, s2: { asked: 'No' } }).map(m => m.key).sort().join() === 'mail,name', 'missingRequired respeta las condiciones');
ok(fieldIsRequired({ requiredIf: { field: 's2.asked', in: ['Sí', 'Tal vez'] } }, { s2: { asked: 'Tal vez' } }), 'requiredIf con «in»');
ok(!fieldApplies({ sectionKey: 's2', appliesIf: { field: 's2.asked', filled: true } }, tpl, {}), 'appliesIf con «filled»');

console.log('── Criterio documental');
const cfg = T.normalizeTrackingConfig({ deadline: '2027-01-20' });
ok(cfg.deadline === '2027-01-20' && cfg.requirements.master.mode === 'required', 'configuración por defecto + fecha de la edición');
ok(T.normalizeTrackingConfig({ deadline: '20/01/2027', reminders: { minDays: 0, max: 99 } }).deadline === null, 'una fecha mal escrita no se guarda');
ok(T.normalizeTrackingConfig({ reminders: { minDays: 0, max: 99 } }).reminders.max === 20, 'los límites se acotan');
ok(!/\d{4}-\d{2}-\d{2}/.test(JSON.stringify(T.DOCUMENT_TRACKING_DEFAULTS)), 'ninguna fecha escrita en la configuración de fábrica');
const forms = [
    { key: 'master', title: 'Formulación', template: tpl, record: { answers: { s1: { name: 'A', mail: 'a@b.org' }, s2: { asked: 'No' } }, status: 'submitted', lastEditedAt: '2026-11-01T10:00:00Z' } },
    { key: T.FDD_KEY, title: 'FDD', template: tpl, record: null },
];
const now = new Date('2027-01-15T12:00:00-05:00').getTime();
let t = T.trackingOf({ submission: { createdAt: '2026-10-01' }, forms, config: cfg, now });
ok(t.requirements.find(r => r.key === 'master').pct === 100 && t.requirements.find(r => r.key === T.FDD_KEY).status.label === 'Sin iniciar', 'Formulación 100 % y FDD «Sin iniciar»');
ok(t.overallPct === 25 && !t.complete, 'global sobre 4 obligatorios de igual peso: 25 %');
ok(t.risk.key === 'attention' && t.risk.daysLeft === 5 && t.risk.label === 'Vence en 5 días', 'semáforo en días de calendario de Colombia: del 15 al 20, «Vence en 5 días» → atención');
ok(t.pitch.label === 'No solicitado', 'Video Pitch: «No solicitado» por defecto');
const reviews = { [T.FDD_KEY]: { applicability: 'not_applicable', applicabilityReason: 'No solicita FDD' } };
t = T.trackingOf({ forms, reviews, config: cfg, now, presentation: { file: { id: 'f1', fileName: 'p.pdf' } }, video: { status: 'approved', currentVersionId: 'v1' } });
ok(t.requirements.find(r => r.key === T.FDD_KEY).status.label === 'No aplica' && t.overallPct === 100 && t.complete, '«No aplica» sale del cálculo: puede llegar al 100 %');
ok(t.requirements.find(r => r.key === 'presentation').status.label === 'Cargada', 'presentación con archivo: «Cargada»');
ok(t.requirements.find(r => r.key === 'presentation').review === null, 'cargada NO es validada');
ok(t.requirements.find(r => r.key === 'video').status.label === 'Validado', 'video aprobado en su módulo: «Validado»');
ok(t.validation.key === 'pending_review', 'con cosas entregadas sin revisar: «Pendiente de validación»');
ok(t.risk.key === 'complete', 'completo: semáforo «Al día»');
const rv = { ...reviews, presentation: { status: 'validated', fingerprint: 'f1' }, master: { status: 'validated', fingerprint: '2026-11-01T10:00:00.000Z' } };
t = T.trackingOf({ forms, reviews: rv, config: cfg, now, presentation: { file: { id: 'f1' } }, video: { status: 'approved', currentVersionId: 'v1' } });
ok(t.validation.key === 'validated', 'todo lo aplicable validado: «Validado»');
t = T.trackingOf({ forms, reviews: rv, config: cfg, now, presentation: { file: { id: 'f2' } }, video: { status: 'approved', currentVersionId: 'v1' } });
ok(t.requirements.find(r => r.key === 'presentation').status.key === 'uploaded' && t.requirements.find(r => r.key === 'presentation').reviewStale, 'una versión nueva deja la validación desactualizada');
t = T.trackingOf({ forms, reviews: { ...rv, presentation: { status: 'changes_requested', fingerprint: 'f1', note: 'x' } }, config: cfg, now, presentation: { file: { id: 'f1' } }, video: null });
ok(t.requirements.find(r => r.key === 'presentation').status.label === 'Requiere corrección' && !t.complete, 'corrección pedida: no cuenta como entregada');
ok(t.validation.key === 'changes_requested', 'y la validación dice «Requiere correcciones»');
const optCfg = T.normalizeTrackingConfig({ requirements: { video: { mode: 'optional' }, presentation: { mode: 'not_applicable' } } });
t = T.trackingOf({ forms, reviews, config: optCfg, now });
ok(t.overallPct === 100 && t.requirements.find(r => r.key === 'video').counts === false, 'opcional: se muestra pero no cuenta');
const weighted = T.normalizeTrackingConfig({ requirements: { master: { weight: 3 } } });
t = T.trackingOf({ forms, config: weighted, now });
ok(t.overallPct === 50, 'ponderación configurable: Formulación ×3 → 3/6 = 50 %');
ok(T.pitchStateOf({ status: 'submitted', commercialStatus: 'pending_payment' }) === 'payment_pending', 'Video Pitch con orden abierta: «Pago pendiente»');
ok(T.pitchStateOf({ status: 'in_production', commercialStatus: 'paid' }) === 'in_production' && T.pitchStateOf({ status: 'delivered' }) === 'delivered', '«En producción» y «Entregado»');
ok(T.pitchStateOf({ status: 'submitted', commercialStatus: 'pending_payment', paymentWaived: true }) === 'requested', 'exonerado por el comité: no es «Pago pendiente»');
t = T.trackingOf({ forms, config: cfg, now: new Date('2027-01-25T12:00:00-05:00').getTime() });
ok(t.risk.key === 'overdue', 'después de la fecha con pendientes: «Vencido»');
ok(T.trackingOf({ forms, config: T.normalizeTrackingConfig({}), now }).risk.key === 'no_deadline', 'sin fecha: «Sin fecha límite»');

console.log('── Filtros, indicadores y orden');
const a = T.trackingOf({ forms, config: cfg, now });
const b = T.trackingOf({ forms, reviews, config: cfg, now, presentation: { file: { id: 'f1' } }, video: { status: 'approved', currentVersionId: 'v1' } });
ok(T.matchesDocFilters(a, { doc: 'incompleta' }) && !T.matchesDocFilters(b, { doc: 'incompleta' }), 'vista «incompleta»');
ok(T.matchesDocFilters(a, { doc: 'fdd' }) && !T.matchesDocFilters(b, { doc: 'fdd' }), 'vista «FDD inferior al 100 %» (no cuenta un «No aplica»)');
ok(T.matchesDocFilters(a, { docMin: '0', docMax: '30' }) && !T.matchesDocFilters(b, { docMax: '99' }), 'rango de avance');
ok(!T.matchesDocFilters(a, { doc: 'no-existe-xyz' }) === false, 'una vista desconocida no filtra');
const k = T.summarizeTracking([a, b]);
ok(k.total === 2 && k.complete === 1 && k.incomplete === 1 && k.pendingFdd === 1 && k.pendingPresentation === 1, 'indicadores');
ok(T.hasDocQuery({ doc: 'completa' }) && T.hasDocQuery({ sortBy: 'docOverall' }) && !T.hasDocQuery({ search: 'x' }), 'el listado sabe cuándo tomar el camino documental');

console.log('── Recordatorios');
const sub = { email: 'a@club.org', workflowStatus: 'received' };
ok(T.documentReminderVerdict({ submission: sub, tracking: a, config: cfg, now }).ok, 'proyecto postulado e incompleto: se le escribe');
ok(T.documentReminderVerdict({ submission: { ...sub, workflowStatus: 'draft' }, tracking: a, config: cfg, now }).code === 'draft', 'borrador: no');
ok(T.documentReminderVerdict({ submission: { ...sub, archivedAt: new Date() }, tracking: a, config: cfg, now }).code === 'archived', 'archivado: no');
ok(T.documentReminderVerdict({ submission: sub, tracking: b, config: cfg, now }).code === 'complete', 'completo: no');
ok(T.documentReminderVerdict({ submission: sub, tracking: a, config: cfg, formsOpen: false, now }).code === 'forms_closed', 'si no puede editar: no (sería pedir lo imposible)');
ok(T.documentReminderVerdict({ submission: sub, tracking: { ...a, reminderCount: 1, lastReminderAt: new Date(now - 86400000).toISOString() }, config: cfg, now }).code === 'too_soon', 'intervalo mínimo');
ok(T.documentReminderVerdict({ submission: sub, tracking: { ...a, reminderCount: 5, lastReminderAt: new Date(now - 30 * 86400000).toISOString() }, config: cfg, now }).code === 'cap', 'tope por proyecto');
const g = T.groupByRecipient([{ id: '1', email: 'X@club.org' }, { id: '2', email: 'x@club.org' }, { id: '3', email: 'y@club.org' }]);
ok(g.length === 2 && g[0].projects.length === 2, 'un correo por responsable, con todos sus proyectos');
ok(T.reminderDedupeKey('a@b.org', ['2', '1'], now) === T.reminderDedupeKey('A@B.org', ['1', '2'], now), 'huella del envío estable (sin duplicados el mismo día)');

console.log('── Presentaciones y videos: por clubes y por proyectos (v4.1455)');
const D = await import(`${REPO}/server/lib/projectDeliveryTracking.js`);
// Seguimiento mínimo con la forma de `trackingOf`: el estado de entrega es el del motor.
const fileReq = (key, st, { applies = true, counts = true, at = '2026-12-10T15:00:00Z' } = {}) => {
    const delivered = ['uploaded', 'in_review', 'validated'].includes(st);
    return { key, applies, counts, delivered: applies && delivered, status: { key: st, label: st }, file: delivered ? { uploadedAt: at, fileName: 'x' } : null };
};
const tk = (pres, vid, opts = {}) => ({ requirements: [fileReq('presentation', pres, opts.p), fileReq('video', vid, opts.v)] });
const row = (id, club, extra = {}) => ({ id, publicRef: `FP-${id}`, clubName: club, district: 'Distrito 4281', workflowStatus: 'received', projectName: `P${id}`, ...extra });
const rows = [
    row('a1', 'Club Rotario Cúcuta'),                            // A: 1 proyecto, ambos
    row('b1', 'Bogotá Norte'), row('b2', 'Club Rotario Bogotá Norte', { registrationId: 'otra' }), // B: 2 proyectos (dos inscripciones), presentación completa, video 1/2
    row('c1', 'Cali'), row('c2', 'Cali'), row('c3', 'Cali'),    // C: 3, presentación 2/3, video 1/3
    row('d1', 'Pasto'),                                          // D: nada
    row('e1', 'Neiva', { workflowStatus: 'draft' }),             // borrador: fuera
    row('f1', 'Ibagué', { workflowStatus: 'rejected' }),         // rechazado: fuera
    row('g1', 'Tunja', { archivedAt: '2026-12-01' }),            // archivado: fuera
    row('h1', 'Pasto', { district: 'Distrito 4271' }),           // MISMO nombre, otro distrito: otro club
];
const tmap = new Map([
    ['a1', tk('validated', 'uploaded')],
    ['b1', tk('uploaded', 'in_review')], ['b2', tk('in_review', 'pending')],
    ['c1', tk('uploaded', 'uploaded')], ['c2', tk('uploaded', 'changes_requested')], ['c3', tk('pending', 'pending')],
    ['d1', tk('pending', 'pending')],
    ['e1', tk('uploaded', 'uploaded')], ['f1', tk('uploaded', 'uploaded')], ['g1', tk('uploaded', 'uploaded')],
    ['h1', tk('changes_requested', 'rejected')],
]);
const clubs = D.groupClubs(rows, tmap);
ok(clubs.length === 5, 'borradores, rechazados y archivados no cuentan; el mismo nombre en otro distrito es otro club');
const byName = (n, dist) => clubs.find(c => c.clubName.includes(n) && (!dist || c.district === dist));
ok(byName('Bogotá').projectCount === 2, 'dos proyectos del mismo club en inscripciones distintas se agrupan (nombre normalizado)');
ok(byName('Cúcuta').both && byName('Cúcuta').presentation.validated === 1, 'club A: ambos entregados; la validación se cuenta aparte');
ok(byName('Bogotá').presentation.state === 'complete' && byName('Bogotá').video.state === 'partial' && byName('Bogotá').video.label === '1/2 Parcial', 'club B: presentación completa, video parcial 1/2');
ok(byName('Cali').presentation.label === '2/3 Parcial' && byName('Cali').video.label === '1/3 Parcial', 'club C: 2/3 y 1/3 (una corrección pedida NO es cargado)');
ok(byName('Pasto', 'Distrito 4281').bothPending && !byName('Pasto', 'Distrito 4281').partial, 'club D: ambos pendientes');
ok(byName('Pasto', 'Distrito 4271').presentation.state === 'pending' && byName('Pasto', 'Distrito 4271').video.state === 'pending', 'rechazado por el comité o con corrección pedida: pendiente');
const sum = D.summarizeDelivery(rows, tmap);
ok(sum.clubs.total === 5 && sum.projects.total === 8, '5 clubes, 8 proyectos activos');
ok(sum.clubs.presentationDelivered === 2 && sum.clubs.videoDelivered === 1 && sum.clubs.bothDelivered === 1, 'por clubes: 2 con presentación completa, 1 con video, 1 con ambos');
ok(sum.clubs.presentationPending === 3 && sum.clubs.videoPending === 4 && sum.clubs.bothPending === 2 && sum.clubs.partial === 2, 'por clubes: pendientes incluyen los parciales');
ok(sum.clubs.presentationDelivered + sum.clubs.presentationPending === sum.clubs.total, 'cargadas + pendientes = total (sin «No aplica»)');
ok(sum.projects.presentationDelivered === 5 && sum.projects.videoDelivered === 3 && sum.projects.bothDelivered === 3, 'por proyectos: 5 presentaciones, 3 videos, 3 con ambos');
ok(sum.clubs.pct.bothDelivered === 20 && sum.projects.pct.presentationDelivered === 62.5, 'porcentajes del servidor con un decimal');
ok(sum.validation.presentation.validated === 1 && sum.validation.video.inReview === 1, 'validación por archivo: cargado ≠ validado');
const ids = (q) => D.filterByDelivery(rows, tmap, q).map(r => r.id).sort().join();
ok(ids({ entrega: 'parcial' }) === 'b1,b2,c1,c2,c3', 'filtro «parcial» por clubes: todos los proyectos de los clubes parciales');
ok(ids({ entrega: 'parcial', entregaPor: 'proyectos' }) === 'b2,c2', 'filtro «parcial» por proyectos: los que entregaron uno de los dos');
ok(ids({ entrega: 'ambos_cargados' }) === 'a1' && ids({ entrega: 'ambos_pendientes' }) === 'd1,h1', 'ambos cargados / ambos pendientes');
ok(!ids({ entrega: 'video_pendiente', entregaPor: 'proyectos' }).includes('e1'), 'un borrador nunca entra por un filtro de entrega');
ok(ids({}) === rows.map(r => r.id).sort().join(), 'sin vista de entrega no filtra nada');
const na = D.groupClubs([row('n1', 'Villavicencio')], new Map([['n1', tk('uploaded', 'pending', { v: { applies: false } })]]));
ok(na[0].video.state === 'na' && na[0].both, '«No aplica» no se exige: presentación cargada + video que no aplica = cumple');
ok(D.hasDeliveryQuery({ entrega: 'parcial' }) && !D.hasDeliveryQuery({ entrega: 'x' }) && T.hasDocQuery({ entrega: 'video_cargado' }), 'la vista de entrega activa el camino documental del listado');
ok(T.filterDocRows(rows, tmap, { entrega: 'ambos_cargados' }).length === 1, 'filterDocRows combina las dos puertas');
ok(['presentacion', 'video', 'presentacion_video'].every(k => T.REMINDER_SCOPE_KEYS.includes(k)), 'recordatorios: alcances de presentación, video y ambos');
const full = { requirements: [{ key: 'presentation', counts: true, applies: true, complete: false }, { key: 'video', counts: true, applies: true, complete: true }], complete: false };
ok(T.inReminderScope(full, 'presentacion') && !T.inReminderScope(full, 'video') && !T.inReminderScope(full, 'presentacion_video'), 'cada alcance escribe sólo a quien le falta eso');
const ctlDoc = read('server/controllers/projectDocumentTrackingController.js');
ok(/delivery: \{ \.\.\.summarizeDelivery\(passing, tracking\)/.test(ctlDoc) && /export const getClubs/.test(ctlDoc), 'los indicadores y el detalle por club salen de los mismos proyectos');
const rts = read('server/routes/project-fair.js');
ok(rts.indexOf("'/admin/seguimiento-documental/clubes'") > 0 && rts.indexOf("'/admin/seguimiento-documental/clubes'") < rts.indexOf("'/admin/seguimiento-documental/:id'"), '/clubes va antes de /:id');
const strip = read('src/components/admin/feria/seguimiento/DeliveryTrackingPanel.tsx');
ok(!/\/\s*k\.total|\* 100/.test(strip), 'el navegador no calcula los porcentajes de entrega');

console.log('── Notificaciones por correo y WhatsApp (v4.1462)');
const W = await import(`${REPO}/server/lib/documentNotifyWhatsApp.js`);
const wv = W.docTemplateValidation();
ok(wv.ok && W.DOC_WA_TEMPLATE.category === 'UTILITY', 'la plantilla de WhatsApp cumple las reglas de Meta y es de UTILIDAD (llega a +1)');
ok(!/\{\{\d\}\}\s*$/.test(W.DOC_WA_TEMPLATE.bodyText) && !/^\s*\{\{/.test(W.DOC_WA_TEMPLATE.bodyText), 'no empieza ni termina con variable');
const vars = W.docTemplateVariables({ name: 'María José Pérez', projectName: 'Agua\nlimpia', pending: W.pendingPhrase(['Video'], 'video'), link: 'https://feria.org/mi-proyecto' });
ok(vars.length === 4 && vars[0] === 'María' && vars[1] === 'Agua limpia' && vars[2] === 'el video del proyecto', 'variables: primer nombre, proyecto sin saltos de línea y lo pendiente según el foco');
ok(W.pendingPhrase(['Formulación', 'FDD', 'Video']) === 'la Formulación, la solicitud FDD y el video', 'sin foco: todo lo pendiente en palabras');
ok(!/token|\?t=/.test(W.docTemplatePreview(vars)), 'en WhatsApp no viaja un enlace con credenciales');
ok(T.normalizeChannels(['whatsapp', 'x']).join() === 'whatsapp' && T.normalizeChannels([]).join() === 'email', 'canales de lista cerrada; sin canal, correo');
ok(T.focusOf(null, 'video') === 'video' && T.focusOf('both', 'incompletos') === 'both' && T.focusOf('x', 'incompletos') === null, 'el foco sale de la petición o del alcance');
ok(/Video pendiente/.test(T.reminderSubject('video')) && /Actualización pendiente/.test(T.reminderSubject(null)), 'el asunto dice qué falta');
ok(T.reminderDedupeKey('a@b.org', ['1']) === `a@b.org|1|${new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)}` && T.reminderDedupeKey('+57300', ['1'], Date.now(), 'whatsapp').startsWith('whatsapp|'), 'huella por canal (las del correo conservan su forma)');
ok(T.normalizeTrackingConfig({ whatsapp: { connectionId: ' c1 ' } }).whatsapp.connectionId === 'c1' && T.normalizeTrackingConfig({}).whatsapp.connectionId === null, 'la línea de WhatsApp vive en la configuración de la edición');
const ctl2 = read('server/controllers/projectDocumentTrackingController.js');
ok(/confirm !== true/.test(ctl2) && /channel\)\s*\n\s*VALUES[^]*'whatsapp'\)/.test(ctl2), 'WhatsApp también se registra ANTES de salir, con su canal');
ok(/'config'\);\s*\n\s*\n\/\/ ═+\n\/\/ Club/.test(ctl2), 'crear o consultar la plantilla en Meta exige el permiso de configuración');
const store2 = read('server/lib/projectDocumentTrackingStore.js');
ok(/GROUP BY s\.sid, r\."batchId", COALESCE\(r\.channel, 'email'\)/.test(store2), 'los envíos se leen por lote y por canal');
{
    // v4.1467 — El tope cuenta lotes; el intervalo mínimo se mide por canal.
    const at = new Date(Date.now() - 3600_000).toISOString();
    const tr = T.trackingOf({ submission: { createdAt: '2026-10-01' }, forms, config: cfg, reminders: [{ at, channel: 'email', batchId: 'b1' }, { at, channel: 'whatsapp', batchId: 'b1' }] });
    ok(tr.reminderCount === 1, 'correo y WhatsApp de la misma notificación cuentan como UN recordatorio (el tope)');
    const onlyMail = T.trackingOf({ submission: { createdAt: '2026-10-01' }, forms, config: cfg, reminders: [{ at, channel: 'email', batchId: 'b2' }] });
    const sub = { email: 'a@b.org', workflowStatus: 'received' };
    ok(T.documentReminderVerdict({ submission: sub, tracking: onlyMail, config: cfg, channel: 'email' }).code === 'too_soon', 'un segundo correo el mismo día se frena');
    ok(T.documentReminderVerdict({ submission: sub, tracking: onlyMail, config: cfg, channel: 'whatsapp' }).ok, 'el correo de hoy NO impide el primer WhatsApp');
    ok(T.documentReminderVerdict({ submission: sub, tracking: tr, config: cfg, channel: 'whatsapp' }).code === 'too_soon', 'un segundo WhatsApp el mismo día sí se frena');
    ok(T.documentReminderVerdict({ submission: sub, tracking: onlyMail, config: cfg }).code === 'too_soon', 'sin canal, el último de cualquiera (como antes)');
    const legacy = T.trackingOf({ submission: { createdAt: '2026-10-01' }, forms, config: cfg, reminders: [at, at] });
    ok(legacy.reminderCount === 2 && legacy.lastReminderByChannel.email, 'las fechas sueltas (formato anterior) siguen leyéndose');
}
const panel2 = read('src/components/admin/feria/seguimiento/DeliveryTrackingPanel.tsx');
ok(/Seleccionar todos/.test(panel2) && /onNotify\(\[\.\.\.sel\], notifyFocus\)/.test(panel2), 'detalle por club: selección masiva y «Enviar notificación» con el foco de la vista');

console.log('── Escribirle al encargado (v4.1484)');
{
    const { projectContactOf } = await import(`${REPO}/server/lib/projectContact.js`);
    ok(projectContactOf({ phone: '300 123 4567' }).whatsapp === '573001234567' && projectContactOf({ phone: '+52 55 1234 5678' }).whatsapp === '525512345678', 'el teléfono sale en dígitos con su indicativo');
    const bad = projectContactOf({ email: 'sin-correo', phone: '12345' });
    ok(bad.whatsapp === null && bad.phoneRaw === '12345' && bad.email === null, 'un teléfono o correo no válido no da enlace, y se muestra lo escrito');
    ok(projectContactOf({}).whatsapp === null && projectContactOf({}).phoneRaw === null, 'sin datos, sin enlaces');
    ok(/canContact \? projectContactOf\(\{ email, phone \}\) : null/.test(ctl2) && /canContact = access\.viewPersonalData !== false/.test(ctl2), 'el contacto sólo viaja a quien ve datos personales');
    const ci = read('src/components/admin/feria/seguimiento/ContactIcons.tsx');
    ok(/web\.whatsapp\.com\/send\?phone=/.test(ci) && !/[?&]text=/.test(ci) && /noopener noreferrer/.test(ci), 'abre WhatsApp Web en una pestaña nueva, sin mensaje escrito');
}

console.log('── Plantillas elegibles: correo en Marketing por Correo, WhatsApp por foco (v4.1463)');
ok(W.DOC_WA_TEMPLATES.length === 4 && W.DOC_WA_TEMPLATES.every(t => W.docTemplateValidation(t).ok && t.category === 'UTILITY'), 'cuatro plantillas de WhatsApp (presentación, video, ambos, general), todas válidas y de utilidad');
ok(new Set(W.DOC_WA_TEMPLATES.map(t => t.name)).size === 4 && W.waSpecForFocus('video').name === 'feria_video_pendiente' && W.waSpecForFocus(null).name === 'feria_documentacion_pendiente', 'nombres únicos y una por foco');
const vv = W.docTemplateVariables({ name: 'Ana Ruiz', projectName: 'Agua', pending: 'x', link: 'https://f.org/mi-proyecto' }, W.waSpecForFocus('video'));
ok(vv.length === 3 && vv[0] === 'Ana' && vv[2] === 'https://f.org/mi-proyecto', 'las variables siguen los tokens de CADA plantilla');
const E = await import(`${REPO}/server/lib/documentNotifyTemplates.js`);
ok(E.DOC_EMAIL_TEMPLATES.length === 4 && E.DOC_EMAIL_FOCI.join() === 'presentation,video,both,all', 'cuatro plantillas de correo de fábrica');
const d = E.buildDocDesign(E.DOC_EMAIL_TEMPLATES[1], null);
const gk = d.blocks.filter(b => b.type === 'global').map(b => b.globalKey);
ok(gk[0] === 'rotary_header' && gk.includes('rotary_signature') && gk.includes('rotary_footer') && !gk.includes('club_platform_cta'), 'el diseño usa la Plantilla Maestra (cabecera, firma y pie) sin bloques promocionales');
ok(d.blocks.every(b => !b.isProtected && !b.isLocked) && d.blocks.some(b => b.type === 'html' && b.html === '{{project.details}}'), 'todos los bloques editables y el bloque de proyectos');
const CAV = await import(`${REPO}/server/lib/contentActivationVariables.js`);
ok(['project.name', 'project.details', 'project.url', 'project.deadline', 'project.club'].every(v => CAV.canonicalVar(v)), 'las variables del proyecto existen en el catálogo (guardar la plantilla no las rechaza)');
const tplRow = { html: '<p>Hola {{contact.first_name|equipo}} — {{project.name}}</p><div>{{project.details}}</div><a href="https://{{project.url}}">x</a>', subject: 'Video pendiente: {{project.name}}', preheader: '' };
const subX = { publicRef: 'FP-1', projectName: 'Agua <limpia>', clubName: 'Cali' };
const trk = { overallPct: 50, requirements: [{ key: 'video', status: { key: 'pending' } }], pending: [{ key: 'video', label: 'Video del proyecto', short: 'Video', detail: 'Pendiente' }] };
const out = E.renderDocEmail({ template: tplRow, recipient: { name: 'Paula Cruz', email: 'p@c.org' }, items: [{ submission: subX, tracking: trk }], focus: 'video', link: 'https://feria.org/mi-proyecto', deadline: '10 de enero de 2027' });
ok(out.subject === 'Video pendiente: Agua <limpia>' && /Hola Paula/.test(out.html) && /href="https:\/\/feria\.org\/mi-proyecto"/.test(out.html), 'render: asunto, nombre y enlace real de «Mi Proyecto»');
ok(/Agua &lt;limpia&gt;/.test(out.html) && /Pendiente: Video/.test(out.html) && !/\{\{project\./.test(out.html), 'las tarjetas de proyecto con datos escapados y ninguna variable sin resolver');
const ctl3 = read('server/controllers/projectDocumentTrackingController.js');
ok(/String\(emailTpl\.scope\) !== String\(FAIR_SITE_CLUB_ID\)/.test(ctl3) && /emailTpl\.status !== 'activa'/.test(ctl3), 'sólo se envía con una plantilla ACTIVA de la biblioteca de la Feria');
ok(/!config\.notify\.seededAt/.test(ctl3), 'las plantillas de fábrica se crean UNA vez (una borrada no reaparece)');
const dlg = read('src/components/admin/feria/seguimiento/DocumentRemindersDialog.tsx');
ok(/Plantilla de correo/.test(dlg) && /Plantilla de WhatsApp/.test(dlg) && /email-marketing\?plantilla=/.test(dlg), 'la herramienta sólo ELIGE las plantillas y enlaza a Marketing por Correo para editarlas');

console.log('── Invariantes en los archivos');
const ctl = read('server/controllers/projectDocumentTrackingController.js');
ok(!/UPDATE\s+"ProjectFair(MasterForm|ProjectForm)"/.test(ctl), 'el seguimiento NO escribe las respuestas de los formularios');
ok(!/UPDATE\s+"ProjectFairSubmission"\s+SET\s+(?!metadata)/.test(ctl) && !/"workflowStatus"\s*=/.test(ctl) && !/\bstatus\s*=\s*'paid'/.test(ctl), 'ni el estado del proyecto ni el pago');
ok(/confirm !== true/.test(ctl) && /preview: true/.test(ctl), 'sin confirmación explícita el recordatorio sólo devuelve la vista previa');
ok(/ON CONFLICT \("dedupeKey"\) DO NOTHING/.test(ctl), 'cada envío se registra ANTES de salir, con huella única');
const store = read('server/lib/projectDocumentTrackingStore.js');
ok(!/from '\.\.\/controllers\//.test(store), 'la lectura por lotes no importa controladores (sin ciclos)');
ok((store.match(/db\.query\(/g) || []).length <= 10 && /ANY\(\$1::text\[\]\)/.test(store), 'una consulta por fuente para N proyectos, nunca por proyecto');
const routes = read('server/routes/project-fair.js');
const iCfg = routes.indexOf("'/admin/seguimiento-documental/config'");
const iRec = routes.indexOf("'/admin/seguimiento-documental/recordatorios'");
const iId = routes.indexOf("'/admin/seguimiento-documental/:id'");
ok(iCfg > 0 && iRec > 0 && iCfg < iId && iRec < iId, 'los literales van antes de /:id');
for (const m of routes.split('\n').filter(l => l.includes('/admin/seguimiento-documental'))) ok(m.includes('authMiddleware'), `con sesión: ${m.trim().slice(0, 70)}…`);
for (const m of routes.split('\n').filter(l => /'\/portal\/(document-status|presentation)/.test(l))) ok(m.includes('portal.portalAuth'), `con la sesión del club: ${m.trim().slice(0, 60)}…`);
const forms_ = read('server/controllers/projectFormsController.js');
ok(/const record = withLivePct\(form\.template, rawRecord\)/.test(forms_), '«Mi Proyecto» muestra el avance calculado con la plantilla vigente');
const engine = read('server/lib/projectFormEngine.js');
ok(/export const completionOf = \(template, answers = \{\}\) => formProgressOf\(template, answers\)\.pct;/.test(engine), 'completionOf delega en formProgressOf: una sola cuenta');
const ui = read('src/pages/admin/PostulacionesPagos.tsx');
ok(ui.includes('<DocumentTrackingStrip') && ui.includes('<DocumentTrackingDrawer') && ui.includes('<DocumentRemindersDialog') && ui.includes('<DocumentTrackingConfigDialog'), 'la tabla monta la franja, el detalle, los recordatorios y la configuración');
ok(!/\.reduce\([^)]*completionPct/.test(read('src/components/admin/feria/seguimiento/DocumentTrackingCells.tsx')), 'el navegador no calcula porcentajes');
const mp = read('src/pages/MiProyecto.tsx');
const panel = read('src/components/project-forms/DocumentProgressPanel.tsx');
ok(!/text-3xl[^\n]*overallPct/.test(panel) && panel.includes('data.deadline && !data.complete'), 'el panel no repite el porcentaje de la cabecera ni dice «Sin fecha límite» (v4.1481)');
ok(mp.includes('<DocumentProgressPanel') && mp.includes('<PresentationDeliveryCard'), '«Mi Proyecto» muestra el avance documental y la entrega de la presentación');
ok(mp.indexOf('footer={<PresentationDeliveryCard') > mp.indexOf('<AudiovisualSection') && mp.indexOf('<PresentationDeliveryCard') < mp.indexOf('forms.map(form => <FormCardTile'), 'la entrega cierra la sección audiovisual, antes de los formularios (v4.1477)');
ok(mp.includes('onGoTo={DOC_SECTIONS}') && read('src/components/project-forms/DocumentProgressPanel.tsx').includes('onGoTo?.[r.key]'), 'el video y la presentación del avance llevan a su sección');
ok(/role="progressbar"/.test(read('src/components/admin/feria/seguimiento/DocumentTrackingCells.tsx')) && /aria-valuenow/.test(read('src/components/project-forms/DocumentProgressPanel.tsx')), 'barras accesibles (progressbar con valor)');

console.log('── Esquema');
const claude = read('CLAUDE.md');
const guard = read('scripts/db-push-guard.mjs');
for (const tbl of OWNED_TABLES) ok(claude.includes(`\`${tbl}\``) && guard.includes(tbl), `${tbl}: en CLAUDE.md y en el guardián de db:push`);
ok(Object.values(OWNED_COLUMNS).every(c => Array.isArray(c)), 'OWNED_COLUMNS enumera los ADD COLUMN (hoy ninguno)');
const ens = read('server/lib/ensureProjectDocumentSchema.js');
ok((ens.match(/db\.query\(`[\s\S]*?`[,)]/g) || []).every(q => (q.match(/`/g) || []).length === 2), 'ninguna comilla invertida dentro del SQL');
ok(claude.includes('docs/claude/seguimiento-documental-de-proyectos.md') && read('docs/claude/seguimiento-documental-de-proyectos.md').length > 3000, 'el módulo tiene su archivo en docs/claude y está en la tabla');

console.log(`\n✅ ${n} comprobaciones, todas en verde.`);
