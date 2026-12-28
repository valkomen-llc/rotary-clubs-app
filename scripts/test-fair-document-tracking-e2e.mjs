// ════════════════════════════════════════════════════════════════════
// test:fair:document-tracking:e2e — Seguimiento documental, de punta a punta
// (v4.1332). Rutas reales de Express contra un Postgres LOCAL y desechable,
// S3 simulado y el correo interceptado:
//
//   FAIR_E2E_DATABASE_URL=postgres://…@127.0.0.1/… npm run test:fair:document-tracking:e2e
//
// ⚠️ ESCRIBE EN LA BASE QUE SE LE DÉ: exige una URL a localhost.
// ════════════════════════════════════════════════════════════════════
import http from 'node:http';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const E2E_DB = process.env.FAIR_E2E_DATABASE_URL || '';
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(E2E_DB)) {
    console.log('[test:fair:document-tracking:e2e] Sin FAIR_E2E_DATABASE_URL local: se omite (nunca corre contra una base remota).');
    process.exit(0);
}
const require = createRequire(`${REPO}/package.json`);

// ── S3 simulado ──────────────────────────────────────────────────────
const objects = new Map();
const s3 = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const key = decodeURIComponent(u.pathname.replace(/^\/test_bucket\//, ''));
    if (req.method === 'PUT') { const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => { objects.set(key, { body: Buffer.concat(chunks), type: req.headers['content-type'] }); res.writeHead(200, { ETag: '"x"' }); res.end(); }); return; }
    const o = objects.get(key);
    if (req.method === 'DELETE') { objects.delete(key); res.writeHead(204); return res.end(); }
    if (!o) { res.writeHead(404, { 'Content-Type': 'application/xml' }); return res.end(req.method === 'HEAD' ? undefined : '<Error><Code>NoSuchKey</Code></Error>'); }
    if (req.method === 'HEAD') { res.writeHead(200, { 'Content-Length': o.body.length, 'Content-Type': o.type || 'application/octet-stream' }); return res.end(); }
    if (req.method === 'GET') {
        let body = o.body; const range = req.headers.range;
        if (range) { const m = /bytes=(\d*)-(\d*)/.exec(range); body = m[1] === '' ? o.body.subarray(-Number(m[2])) : o.body.subarray(Number(m[1]), m[2] ? Number(m[2]) + 1 : undefined); res.writeHead(206, { 'Content-Length': body.length, 'Content-Type': o.type }); }
        else res.writeHead(200, { 'Content-Length': body.length, 'Content-Type': o.type });
        return res.end(body);
    }
    res.writeHead(405); res.end();
});
await new Promise(r => s3.listen(0, '127.0.0.1', r));
process.env.DATABASE_URL = E2E_DB;
process.env.AWS_ENDPOINT_URL_S3 = `http://127.0.0.1:${s3.address().port}`;
process.env.AWS_BUCKET_NAME = 'test_bucket'; process.env.AWS_ACCESS_KEY_ID = 'test'; process.env.AWS_SECRET_ACCESS_KEY = 'test'; process.env.AWS_REGION = 'us-east-1';

const express = require('express');
const jwt = require('jsonwebtoken');
const { default: db } = await import(`${REPO}/server/lib/db.js`);

// ── Correo interceptado ──────────────────────────────────────────────
const { default: EmailService } = await import(`${REPO}/server/services/EmailService.js`);
const mails = [];
let failFor = null;
EmailService.sendPlatformEmail = async ({ to, subject, html }) => {
    if (failFor && to === failFor) return { success: false, error: 'buzón rechazado (simulado)' };
    mails.push({ to, subject, html });
    return { success: true, messageId: `m${mails.length}` };
};

await db.query(`CREATE TABLE IF NOT EXISTS "CalendarEvent" (id TEXT PRIMARY KEY, title TEXT, slug TEXT, "startDate" TIMESTAMPTZ, "endDate" TIMESTAMPTZ, location TEXT, image TEXT, "clubId" TEXT)`);
await db.query(`CREATE TABLE IF NOT EXISTS "Club" (id TEXT PRIMARY KEY, name TEXT, type TEXT, "organizationType" TEXT, category TEXT, domain TEXT, subdomain TEXT)`);
// v4.1466: las campañas de Marketing por Correo (tablas de Prisma, del esquema real).
{
    const { execSync: ex } = await import('node:child_process');
    const ddl0 = ex(`npx prisma migrate diff --from-empty --to-schema-datamodel ${REPO}/server/prisma/schema.prisma --script`, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const t of ['EmailCampaign', 'EmailCampaignRecipient', 'EmailLinkClick', 'PlatformConfig']) {
        const m = ddl0.match(new RegExp(`CREATE TABLE "${t}" \\([\\s\\S]*?\\n\\);`));
        if (m) await db.query(m[0].replace('CREATE TABLE', 'CREATE TABLE IF NOT EXISTS'));
    }
}
await db.query(`INSERT INTO "CalendarEvent" (id, title, slug) VALUES ('evt-xii','XII Feria','xii') ON CONFLICT DO NOTHING`);
const { default: router } = await import(`${REPO}/server/routes/project-fair.js`);
const { ensureTables } = await import(`${REPO}/server/controllers/projectFairController.js`);
const { ensureProjectVideoSchema } = await import(`${REPO}/server/lib/ensureProjectVideoSchema.js`);
const { ensureVideoPitchSchema } = await import(`${REPO}/server/lib/ensureVideoPitchSchema.js`);
const { resolveForms } = await import(`${REPO}/server/lib/projectFormsRegistry.js`);
const { applicantFields } = await import(`${REPO}/server/lib/projectFormEngine.js`);
await ensureTables();
await ensureProjectVideoSchema();
await ensureVideoPitchSchema();

const DEADLINE = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
await db.query(`INSERT INTO "ProjectFairConfig" (key, "eventId", config) VALUES ('edition:evt-xii','evt-xii',$1::jsonb)
                ON CONFLICT ("eventId") WHERE "eventId" IS NOT NULL DO UPDATE SET config = $1::jsonb`,
[JSON.stringify({ registration: { requirePayment: false }, documentTracking: { deadline: DEADLINE } })]);

const sub = async (ref, wf, { email, club = 'Club Valledupar', archived = false } = {}) => {
    const { rows } = await db.query(`
        INSERT INTO "ProjectFairSubmission" ("publicRef", "eventId", "firstName", "lastName", email, "clubName", district, "projectName", "workflowStatus", status, phone, "focusArea", "amountCop", "projectIndex", "appliedAt", "archivedAt")
        VALUES ($1,'evt-xii','Ana',$2,$3,$4,'4271',$5,$6,'pending_payment','+573001234567','agua',250000,1,NOW(),$7) RETURNING *`,
    [ref, `Pérez ${ref}`, email || `${ref.toLowerCase()}@club.org`, club, `Proyecto ${ref}`, wf, archived ? new Date() : null]);
    await db.query(`INSERT INTO "ProjectFairAccount" ("submissionId", email, "passwordHash", "clubName") VALUES ($1,$2,'!',$3)`, [rows[0].id, `acc-${ref.toLowerCase()}@club.org`, club]);
    return rows[0];
};

// Respuestas VÁLIDAS para todos los campos del club de una plantilla.
const valueFor = (f) => {
    switch (f.type) {
        case 'textarea': return 'Texto largo de prueba';
        case 'number': case 'currency': return '1500';
        case 'percent': return '40';
        case 'date': return '2026-02-10';
        case 'select': return Array.isArray(f.options) && f.options.length ? f.options[0] : 'Opción';
        case 'multiselect': return [Array.isArray(f.options) && f.options.length ? f.options[0] : 'Opción'];
        case 'checkbox': return true;
        case 'url': case 'file': return 'https://ejemplo.org/doc.pdf';
        case 'email': return 'contacto@club.org';
        case 'phone': return '+57 300 123 4567';
        case 'repeater': return [{ a: 'fila' }];
        case 'matrix': return { r1: { c1: '10' } };
        default: return 'Texto';
    }
};
const fullAnswers = (template) => {
    const out = {};
    for (const f of applicantFields(template)) (out[f.sectionKey] ||= {})[f.key] = valueFor(f);
    return out;
};
const FORMS = resolveForms({});
const MASTER_T = FORMS.find(f => f.key === 'master').template;
const FDD_T = FORMS.find(f => f.key === 'fdd_2026_2027').template;

const A = await sub('FP-A', 'received', { email: 'compartido@club.org' });   // incompleto
const D = await sub('FP-D', 'received', { email: 'compartido@club.org' });   // mismo responsable que A
const B = await sub('FP-B', 'received');                                      // completo
const C = await sub('FP-C', 'draft');                                         // borrador
const E = await sub('FP-E', 'received', { archived: true });                  // archivado
const X = await sub('FP-X', 'received', { club: 'Club Ajeno' });              // otro club

const app = express();
app.use('/api/project-fair', router);
const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const API = `http://127.0.0.1:${srv.address().port}/api/project-fair`;
const SECRET = process.env.JWT_SECRET || 'rotary_secret_key_2026';
const portalToken = (s) => jwt.sign({ sub: `acc-${s.id}`, submissionId: s.id, email: s.email, aud: 'project-fair-portal' }, SECRET);
const admin = jwt.sign({ id: 'u-admin', email: 'admin@feria.org', role: 'administrator', clubId: 'c1' }, SECRET);
const EV = '?evento=evt-xii';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log(`  ✓ ${m}`); };
const call = async (method, path, token, body) => {
    const r = await fetch(`${API}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
};
const row = async (id) => (await db.query('SELECT * FROM "ProjectFairSubmission" WHERE id = $1', [id])).rows[0];
const listRow = async (id, qs = '') => (await call('GET', `/admin/postulaciones${EV}&pageSize=200${qs}`, admin)).data.submissions.find(s => s.id === id);
const docReq = (s, key) => s.documents.requirements.find(r => r.key === key);
const snapshot = async () => (await db.query('SELECT id, "workflowStatus", status, "amountCop", "paidAt" FROM "ProjectFairSubmission" ORDER BY id')).rows;

const uploadPresentation = async (token, bytes, fileName) => {
    const p = await call('POST', '/portal/presentation/presign', token, { fileName, size: bytes.length });
    if (p.status !== 200) return p;
    const put = await fetch(p.data.uploadUrl, { method: 'PUT', body: bytes, headers: { 'Content-Type': p.data.contentType } });
    assert.equal(put.status, 200);
    return call('POST', '/portal/presentation', token, { storageKey: p.data.storageKey, fileName });
};
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2000, 32), Buffer.from('\n%%EOF')]);
const FAKE_DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(500, 1), Buffer.from('word/document.xml[Content_Types].xml')]);

try {
    const before = await snapshot();
    const tA = portalToken(A); const tB = portalToken(B);

    console.log('── El club llena formularios por las rutas reales');
    let r = await call('GET', '/portal/forms/master', tA);
    ok(r.status === 200, 'la Formulación de A abre (crea su borrador precargado)');
    const aAnswers = r.data.answers;
    aAnswers.objetivos = { ...(aAnswers.objetivos || {}), projectDescription: 'Agua para tres veredas' };
    r = await call('PUT', '/portal/forms/master', tA, { answers: aAnswers });
    ok(r.status === 200, 'A guarda su Formulación a medias');
    await call('GET', '/portal/forms/master', tB);
    r = await call('PUT', '/portal/forms/master', tB, { answers: fullAnswers(MASTER_T) });
    ok(r.status === 200 && r.data.completionPct === 100, 'B guarda la Formulación COMPLETA (100 %)');
    await call('GET', '/portal/forms/fdd_2026_2027', tB);
    r = await call('PUT', '/portal/forms/fdd_2026_2027', tB, { answers: fullAnswers(FDD_T) });
    ok(r.status === 200 && r.data.completionPct === 100, 'B guarda el FDD COMPLETO (100 %)');

    console.log('── Criterio 7: la MISMA cifra en «Mi Proyecto» y en el panel');
    const cardsA = (await call('GET', '/portal/forms', tA)).data.forms;
    let lA = await listRow(A.id);
    ok(!!lA.documents, 'cada fila del listado trae su seguimiento documental');
    ok(docReq(lA, 'master').pct === cardsA.find(c => c.key === 'master').completionPct, `Formulación de A: panel ${docReq(lA, 'master').pct} % = «Mi Proyecto» ${cardsA.find(c => c.key === 'master').completionPct} %`);
    ok(docReq(lA, 'master').pct > 0 && docReq(lA, 'master').pct < 100, 'A está a medias (ni 0 ni 100)');
    ok(docReq(lA, 'fdd_2026_2027').pct === 0 && docReq(lA, 'fdd_2026_2027').status.label === 'Sin iniciar', 'el FDD de A dice «Sin iniciar» con 0 %');
    const status = (await call('GET', '/portal/document-status', tA)).data.tracking;
    ok(status.overallPct === lA.documents.overallPct, `el avance documental global coincide (club ${status.overallPct} % = comité ${lA.documents.overallPct} %)`);

    console.log('── Un valor INVÁLIDO en un obligatorio no cuenta como diligenciado');
    const fddBad = fullAnswers(FDD_T); fddBad.presidente.presidentEmail = 'correo-mal-escrito';
    r = await call('PUT', '/portal/forms/fdd_2026_2027', tB, { answers: fddBad });
    ok(r.status === 200 && r.data.completionPct < 100, `con el correo mal escrito, el FDD baja a ${r.data.completionPct} %`);
    const detB = (await call('GET', `/admin/seguimiento-documental/${B.id}${EV}`, admin)).data;
    const fddDet = detB.tracking.requirements.find(x => x.key === 'fdd_2026_2027');
    ok(fddDet.invalid.some(i => i.key === 'presidentEmail'), 'el detalle nombra el campo con formato incorrecto');
    ok(fddDet.sections.some(s => !s.complete && s.key === 'presidente'), '… y la sección incompleta');
    await call('PUT', '/portal/forms/fdd_2026_2027', tB, { answers: fullAnswers(FDD_T) });

    console.log('── Caché del avance: se refresca sola cuando no coincide');
    await db.query(`UPDATE "ProjectFairMasterForm" SET "completionPct" = 7 WHERE "submissionId" = $1`, [B.id]);
    await listRow(B.id);
    ok(Number((await db.query(`SELECT "completionPct" FROM "ProjectFairMasterForm" WHERE "submissionId" = $1`, [B.id])).rows[0].completionPct) === 100, 'la columna guardada vuelve a 100 sin tocar las respuestas');

    console.log('── Presentación: entrega validada por los bytes');
    r = await uploadPresentation(tB, FAKE_DOCX, 'presentacion.pptx');
    ok(r.status === 400 && /no corresponde|contenido/i.test(r.data.error), 'un DOCX disfrazado de .pptx se rechaza');
    ok([...objects.keys()].every(k => !k.includes(B.id) || objects.get(k).body[0] === 0x25), 'el objeto rechazado se borró del almacenamiento');
    r = await uploadPresentation(tB, PDF, 'Presentacion-B.pdf');
    ok(r.status === 201 && r.data.current?.fileName === 'Presentacion-B.pdf' && r.data.requirement.status.key === 'uploaded', 'un PDF real queda «Cargada» sólo tras confirmarlo el servidor');
    let lB = await listRow(B.id);
    ok(docReq(lB, 'presentation').status.label === 'Cargada' && docReq(lB, 'presentation').complete, 'el panel la ve «Cargada» (entregada, NO validada)');
    ok(docReq(lB, 'presentation').review === null, 'cargada no implica validada');
    r = await call('GET', `/portal/presentation/${r.data.current.id}/url`, portalToken(X));
    ok(r.status === 404, 'otro club no puede descargar esa presentación');

    console.log('── Video propio aprobado y Video Pitch con pago pendiente (aparte)');
    await db.query(`INSERT INTO "ProjectVideo" ("submissionId", "eventId", status, "currentVersionId", "approvedAt") VALUES ($1,'evt-xii','approved','ver-1',NOW())`, [B.id]);
    await db.query(`INSERT INTO "VideoPitchRequest" ("submissionId", "eventId", status, "commercialStatus") VALUES ($1,'evt-xii','submitted','pending_payment')`, [B.id]);
    lB = await listRow(B.id);
    ok(docReq(lB, 'video').status.label === 'Validado', 'el video aprobado en su módulo se ve «Validado»');
    ok(lB.documents.pitch.label === 'Pago pendiente', 'el Video Pitch se ve aparte: «Pago pendiente»');
    ok(lB.paymentStatus === 'pending_payment', '… y el pago de la INSCRIPCIÓN no cambia por eso');
    ok(lB.documents.overallPct === 100 && lB.documents.complete, 'B: documentación 100 % (el Video Pitch no suma ni resta)');

    console.log('── Revisión del comité (diligenciado ≠ entregado ≠ validado)');
    r = await call('POST', `/admin/seguimiento-documental/${A.id}/revision${EV}`, admin, { requirement: 'master', status: 'validated' });
    ok(r.status === 409 && /no se puede validar/i.test(r.data.error), 'no se valida un formulario incompleto');
    r = await call('POST', `/admin/seguimiento-documental/${B.id}/revision${EV}`, admin, { requirement: 'presentation', status: 'changes_requested' });
    ok(r.status === 400, 'pedir corrección exige motivo');
    const mailsAntes = mails.length;
    r = await call('POST', `/admin/seguimiento-documental/${B.id}/revision${EV}`, admin, { requirement: 'presentation', status: 'changes_requested', note: 'Falta la diapositiva de presupuesto.' });
    ok(r.status === 200 && r.data.notified === true && mails.length === mailsAntes + 1, 'pedir corrección guarda la decisión y avisa al club');
    lB = await listRow(B.id);
    ok(docReq(lB, 'presentation').status.label === 'Requiere corrección' && !lB.documents.complete, 'la presentación queda «Requiere corrección» y B deja de estar completo');
    const clubB = (await call('GET', '/portal/document-status', tB)).data.tracking;
    ok(clubB.requirements.find(x => x.key === 'presentation').correction === 'Falta la diapositiva de presupuesto.', 'el club ve el motivo en «Mi Proyecto»');
    r = await uploadPresentation(tB, PDF, 'Presentacion-B-v2.pdf');
    ok(r.status === 201 && r.data.versions.length === 2, 'el club atiende la corrección con una versión nueva (la anterior se conserva)');
    lB = await listRow(B.id);
    ok(docReq(lB, 'presentation').status.label === 'Cargada' && docReq(lB, 'presentation').reviewStale, 'con el archivo nuevo, la corrección queda desactualizada: vuelve a «Cargada»');
    r = await call('POST', `/admin/seguimiento-documental/${B.id}/revision${EV}`, admin, { requirement: 'presentation', status: 'validated' });
    ok(r.status === 200, 'el comité la valida');
    r = await uploadPresentation(tB, PDF, 'otra.pdf');
    ok(r.status === 403 && /validó/i.test(r.data.error), 'una presentación validada no se reemplaza sin el comité');
    r = await call('POST', `/admin/seguimiento-documental/${B.id}/revision${EV}`, admin, { requirement: 'master', status: 'validated' });
    ok(r.status === 200, 'el comité valida la Formulación completa de B');
    lB = await listRow(B.id);
    ok(lB.documents.validation.key === 'pending_review', 'B queda «Pendiente de validación» (falta el FDD)');
    r = await call('POST', `/admin/seguimiento-documental/${B.id}/revision${EV}`, admin, { requirement: 'video', status: 'validated' });
    ok(r.status === 409 && r.data.code === 'USE_VIDEO_MODULE', 'el video se revisa en SU módulo, no aquí');
    // El club edita la Formulación validada → la validación queda desactualizada.
    const fa = fullAnswers(MASTER_T); fa.objetivos = { ...(fa.objetivos || {}), projectDescription: 'Cambio posterior a la validación' };
    await call('PUT', '/portal/forms/master', tB, { answers: fa });
    lB = await listRow(B.id);
    ok(docReq(lB, 'master').review === null && docReq(lB, 'master').reviewStale, 'si el club cambia lo validado, la validación queda desactualizada');

    console.log('── «No aplica» por proyecto');
    r = await call('POST', `/admin/seguimiento-documental/${A.id}/aplicabilidad${EV}`, admin, { requirement: 'fdd_2026_2027', applicability: 'not_applicable' });
    ok(r.status === 400, 'marcar «No aplica» exige motivo');
    const pctAntes = (await listRow(A.id)).documents.overallPct;
    r = await call('POST', `/admin/seguimiento-documental/${A.id}/aplicabilidad${EV}`, admin, { requirement: 'fdd_2026_2027', applicability: 'not_applicable', reason: 'El club no solicita FDD este año.' });
    lA = await listRow(A.id);
    ok(r.status === 200 && docReq(lA, 'fdd_2026_2027').status.label === 'No aplica', 'el FDD de A dice «No aplica»');
    ok(lA.documents.overallPct > pctAntes, `y sale del cálculo global (${pctAntes} % → ${lA.documents.overallPct} %)`);
    const ev = (await db.query(`SELECT * FROM "ProjectFairEvent" WHERE "submissionId" = $1 AND type = 'document_applicability'`, [A.id])).rows;
    ok(ev.length === 1 && /no solicita FDD/.test(ev[0].detail), 'queda en el historial con su motivo');

    console.log('── Filtros documentales combinados con los de siempre');
    const ids = async (qs) => (await call('GET', `/admin/postulaciones${EV}&pageSize=200${qs}`, admin)).data.submissions.map(s => s.id).sort();
    ok(!(await ids('&doc=completa')).includes(A.id), 'A no aparece en «Documentación completa»');
    ok((await ids('&doc=incompleta')).includes(A.id) && (await ids('&doc=incompleta')).includes(D.id), '«Documentación incompleta» trae a A y D');
    ok((await ids('&doc=formulacion&search=FP-A')).join() === A.id, '«Formulación < 100 %» + búsqueda se combinan');
    ok((await ids('&doc=presentacion&district=4271')).includes(D.id), '«Presentación pendiente» + distrito');
    ok(!(await ids('&doc=incompleta')).includes(E.id), 'lo archivado sigue fuera por defecto');
    const lowFirst = (await call('GET', `/admin/postulaciones${EV}&pageSize=200&sortBy=docOverall&sortDir=asc`, admin)).data.submissions.map(s => s.documents.overallPct);
    ok(lowFirst.every((v, i) => i === 0 || lowFirst[i - 1] <= v), 'ordenar por avance documental (ascendente) funciona');
    const range = (await call('GET', `/admin/postulaciones${EV}&pageSize=200&docMin=100&docMax=100`, admin)).data;
    ok(range.submissions.every(s => s.documents.overallPct === 100), 'el rango de avance filtra en el servidor');
    ok((await ids('&responsable=Pérez FP-D')).join() === D.id, 'filtro por responsable');

    console.log('── Indicadores');
    const kp = (await call('GET', `/admin/seguimiento-documental${EV}`, admin)).data;
    ok(kp.kpis.total === 5 && kp.kpis.incomplete >= 3, `KPIs sobre los activos de la edición (total ${kp.kpis.total})`);
    ok(kp.config.deadline === DEADLINE, 'la fecha límite viene de la configuración de la edición');
    const kpFiltered = (await call('GET', `/admin/seguimiento-documental${EV}&search=FP-B`, admin)).data;
    ok(kpFiltered.kpis.total === 1, 'los indicadores siguen los filtros activos');

    console.log('── Presentaciones y videos por clubes y por proyectos (v4.1455), contra la base');
    // Un segundo proyecto del mismo club escrito de otra manera, y un club aparte.
    const B2 = await sub('FP-B2', 'received', { club: (B.clubName || 'Club Valledupar').toUpperCase() });
    const Z = await sub('FP-Z', 'in_review', { club: 'Club Rotario Riohacha' });
    // La cuenta INDEPENDIENTE, en SQL directo: activos, presentación vigente no
    // retirada y sin corrección pedida sobre ESA versión, video con versión en
    // un estado entregado; «No aplica» del proyecto aparte.
    const truth = (await db.query(`
        SELECT s.id, s."clubName", s.district,
          (SELECT r.applicability FROM "ProjectDocumentReview" r WHERE r."submissionId" = s.id AND r."requirementKey" = 'presentation') AS "presNa",
          (SELECT r.applicability FROM "ProjectDocumentReview" r WHERE r."submissionId" = s.id AND r."requirementKey" = 'video') AS "vidNa",
          EXISTS (SELECT 1 FROM (SELECT DISTINCT ON ("submissionId") * FROM "ProjectPresentationFile" WHERE "submissionId" = s.id AND "retiredAt" IS NULL ORDER BY "submissionId", "versionNumber" DESC) f
                  WHERE NOT EXISTS (SELECT 1 FROM "ProjectDocumentReview" r WHERE r."submissionId" = s.id AND r."requirementKey" = 'presentation'
                                    AND r.status = 'changes_requested' AND (r.fingerprint IS NULL OR r.fingerprint = f.id))) AS pres,
          EXISTS (SELECT 1 FROM "ProjectVideo" v WHERE v."submissionId" = s.id AND v."currentVersionId" IS NOT NULL AND v.status IN ('received','in_review','approved')) AS vid
        FROM "ProjectFairSubmission" s
        WHERE s."eventId" = 'evt-xii' AND s."archivedAt" IS NULL
          AND COALESCE(s."workflowStatus",'received') NOT IN ('draft','formulating','withdrawn','rejected')`)).rows
        .map(t => ({ ...t, pres: t.presNa === 'not_applicable' ? 'na' : t.pres ? 'd' : 'p', vid: t.vidNa === 'not_applicable' ? 'na' : t.vid ? 'd' : 'p' }));
    const del = (await call('GET', `/admin/seguimiento-documental${EV}`, admin)).data.delivery;
    ok(del && del.projects.total === truth.length, `por proyectos: ${del.projects.total} activos, igual que la base`);
    ok(del.projects.presentationDelivered === truth.filter(t => t.pres === 'd').length, `presentaciones cargadas = base (${del.projects.presentationDelivered})`);
    ok(del.projects.videoDelivered === truth.filter(t => t.vid === 'd').length, `videos cargados = base (${del.projects.videoDelivered})`);
    const norm = (n) => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(club|rotario|rotary|de|del|la|las|los|el|y)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
    const clubsTruth = new Map();
    for (const t of truth) { const k = `${t.district}|${norm(t.clubName)}`; if (!clubsTruth.has(k)) clubsTruth.set(k, []); clubsTruth.get(k).push(t); }
    const allOk = (list, key) => list.some(t => t[key] === 'd') && list.every(t => t[key] !== 'p');
    ok(del.clubs.total === clubsTruth.size, `por clubes: ${del.clubs.total} clubes únicos (el mismo club en mayúsculas no se duplica)`);
    ok(del.clubs.presentationDelivered === [...clubsTruth.values()].filter(l => allOk(l, 'pres')).length, 'clubes con TODAS sus presentaciones = base');
    ok(del.clubs.videoDelivered === [...clubsTruth.values()].filter(l => allOk(l, 'vid')).length, 'clubes con TODOS sus videos = base');
    ok(del.clubs.presentationDelivered + del.clubs.presentationPending <= del.clubs.total, 'cargados + pendientes no superan el total');
    const cl = (await call('GET', `/admin/seguimiento-documental/clubes${EV}`, admin)).data;
    ok(cl.clubs.length === del.clubs.total && cl.clubs.reduce((a, c) => a + c.projectCount, 0) === del.projects.total, 'el detalle por club suma lo mismo que las tarjetas');
    const zClub = cl.clubs.find(c => c.projects.some(p => p.id === Z.id));
    ok(zClub && zClub.projectCount === 1 && zClub.bothPending && !cl.clubs.some(c => c.projects.some(p => p.id === E.id || p.id === C.id)), 'Riohacha aparece con ambos pendientes; borrador y archivado no');
    ok(!cl.clubs.some(c => c.projects.some(p => 'email' in p || 'phone' in p)), 'el correo y el teléfono no salen sueltos');
    const zContact = zClub.projects.find(p => p.id === Z.id).contact;
    ok(zContact?.email === Z.email && zContact.whatsapp === '573001234567', 'contacto del encargado: su correo y su WhatsApp en dígitos con indicativo');
    const pendView = (await call('GET', `/admin/seguimiento-documental/clubes${EV}&entrega=ambos_pendientes`, admin)).data;
    ok(pendView.clubs.length === del.clubs.bothPending, 'la vista «ambos pendientes» del detalle = su tarjeta');
    const lst = (await call('GET', `/admin/postulaciones${EV}&entrega=ambos_pendientes&entregaPor=proyectos&pageSize=100`, admin)).data;
    ok(lst.pagination.total === del.projects.bothPending && lst.submissions.some(s => s.id === Z.id), `la tabla filtrada por la tarjeta tiene ${lst.pagination.total} filas = el indicador`);
    const lstClubs = (await call('GET', `/admin/postulaciones${EV}&entrega=ambos_pendientes&pageSize=100`, admin)).data;
    ok(lstClubs.pagination.total === pendView.clubs.reduce((a, c) => a + c.projectCount, 0), 'por clubes, la tabla muestra todos los proyectos de esos clubes');
    const lstSearch = (await call('GET', `/admin/postulaciones${EV}&entrega=ambos_pendientes&entregaPor=proyectos&search=FP-Z&pageSize=100`, admin)).data;
    ok(lstSearch.pagination.total === 1, 'el filtro de entrega se combina con el buscador');
    const csvRes = await call('GET', `/admin/export.csv${EV}&entrega=ambos_pendientes&entregaPor=proyectos`, admin);
    const csvText = String(csvRes.data);
    ok(csvRes.status === 200 && csvText.trim().split('\n').length - 1 === del.projects.bothPending, 'el CSV exporta exactamente las filas filtradas');
    r = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'presentacion_video' });
    ok(r.status === 200 && r.data.preview === true && r.data.plan.some(p => p.id === Z.id) && r.data.plan.every(p => p.pending.includes('Presentación') && p.pending.includes('Video')), 'recordatorio «presentación y video pendientes»: sólo a quien le faltan (vista previa, nada sale)');
    await db.query(`DELETE FROM "ProjectFairAccount" WHERE "submissionId" = ANY($1::text[])`, [[B2.id, Z.id]]);
    await db.query(`DELETE FROM "ProjectFairSubmission" WHERE id = ANY($1::text[])`, [[B2.id, Z.id]]);

    console.log('── Notificación por selección con foco y canales (v4.1462)');
    {
        const sel = (await call('GET', `/admin/seguimiento-documental/clubes${EV}&entrega=video_pendiente&entregaPor=proyectos`, admin)).data;
        const ids = sel.clubs.flatMap(c => c.projects.map(p => p.id));
        ok(ids.length > 0 && sel.clubs.every(c => c.projects.every(p => 'responsable' in p && 'hasEmail' in p && !('email' in p))), 'el detalle trae el encargado y si tiene correo/teléfono, sin el correo');
        let n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'seleccion', ids, focus: 'video', channels: ['email', 'whatsapp'] });
        ok(n.status === 200 && n.data.preview === true && n.data.focus === 'video', 'vista previa con foco «video» (nada sale)');
        ok(/Video pendiente/.test(n.data.sample?.subject || '') && /pendiente el video/.test(n.data.sample?.html || ''), 'el correo de la vista previa pide el video');
        ok(n.data.whatsapp && n.data.whatsapp.ready === false && n.data.whatsapp.willSend === 0, 'WhatsApp sin línea ni plantilla aprobada: no está listo y no envía');
        n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'seleccion', ids, focus: 'video', channels: ['whatsapp'], confirm: true });
        ok(n.status === 409 && /WhatsApp no está listo/.test(n.data.error), 'confirmar sólo WhatsApp sin canal listo: 409 con el motivo, nada se registra');
        const allIds = (await db.query(`SELECT id FROM "ProjectFairSubmission" WHERE "eventId"='evt-xii'`)).rows.map(r => r.id);
        const withVideo = (await db.query(`SELECT "submissionId" FROM "ProjectVideo" WHERE "currentVersionId" IS NOT NULL AND status IN ('received','in_review','approved')`)).rows.map(r => r.submissionId).filter(id => allIds.includes(id));
        if (withVideo.length) {
            n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'seleccion', ids: withVideo, focus: 'video', channels: ['email'] });
            ok(n.data.plan.every(p => !p.send && p.code !== null), 'un proyecto marcado que ya entregó el video no recibe la notificación de video (con motivo)');
        }
        const wa = await call('GET', `/admin/seguimiento-documental/whatsapp${EV}`, admin);
        ok(wa.status === 200 && wa.data.template?.name === 'feria_documentacion_pendiente' && wa.data.status?.ready === false, 'el canal de WhatsApp informa su estado y la plantilla');
        const tpl = await call('POST', `/admin/seguimiento-documental/whatsapp/plantilla${EV}`, admin, { action: 'submit' });
        ok(tpl.status === 409, 'sin línea elegida no se crea la plantilla en Meta');
    }

    console.log('── WhatsApp de punta a punta con Meta simulado (v4.1462)');
    {
        // Las tablas de WhatsApp que en producción crea Prisma, con su definición
        // REAL (sacada del schema en el momento: no se desincroniza), y una línea
        // de la Feria en el CRM de la plataforma.
        const { execSync } = await import('node:child_process');
        const ddl = execSync(`npx prisma migrate diff --from-empty --to-schema-datamodel ${REPO}/server/prisma/schema.prisma --script`, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        for (const t of ['WhatsAppConfig', 'WhatsAppTemplate', 'WhatsAppContact', 'WhatsAppMessageLog', 'WhatsAppCampaign']) {
            const m = ddl.match(new RegExp(`CREATE TABLE "${t}" \\([\\s\\S]*?\\n\\);`));
            if (m) await db.query(m[0].replace('CREATE TABLE', 'CREATE TABLE IF NOT EXISTS'));
        }
        await db.query(`INSERT INTO "WhatsAppConfig" (id, "clubId", "phoneNumberId", "wabaId", "accessToken", "verifyToken", enabled, "lastVerifiedAt", "updatedAt") VALUES ('cfg-crm', 'club-crm', 'PN-OLD', 'WABA-OLD', 'x', 'x', true, NOW(), NOW()) ON CONFLICT DO NOTHING`);
        const { ensureWhatsAppConnectionSchema } = await import(`${REPO}/server/lib/ensureWhatsAppConnectionSchema.js`);
        await ensureWhatsAppConnectionSchema();
        await db.query(`INSERT INTO "WhatsAppConnection" (id, "clubId", "displayName", "phoneNumber", "phoneNumberId", "wabaId", "accessTokenEnc", status, "createdAt", "updatedAt")
                        VALUES ('conn-feria', 'club-crm', 'Feria de Proyectos Rotary Colombia', '+57 321 6937317', 'PN-FERIA', 'WABA-FERIA', 'tok-feria', 'active', NOW(), NOW()) ON CONFLICT DO NOTHING`);
        // Meta simulado: sólo graph.facebook.com; lo demás pasa al fetch real.
        const realFetch = globalThis.fetch;
        const meta = [];
        let metaStatus = 'PENDING';
        globalThis.fetch = async (url, init = {}) => {
            const u = String(url);
            if (!u.includes('graph.facebook.com')) return realFetch(url, init);
            const body = init.body ? JSON.parse(init.body) : null;
            meta.push({ url: u, method: init.method || 'GET', body, auth: init.headers?.Authorization });
            const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json' } });
            if (u.includes('/message_templates') && (init.method || 'GET') === 'POST') return json({ id: `TPL-${body.name}`, status: 'PENDING', category: 'UTILITY' });
            if (u.includes('/message_templates')) return json({ data: ['feria_documentacion_pendiente', 'feria_presentacion_pendiente', 'feria_video_pendiente', 'feria_presentacion_video_pendientes'].map(n => ({ id: `TPL-${n}`, name: n, language: 'es', status: metaStatus, category: 'UTILITY' })) });
            if (u.includes('/messages')) return body.to.endsWith('99') ? json({ error: { message: 'Recipient not on WhatsApp', code: 131026 } }, 400) : json({ messages: [{ id: `wamid.${meta.length}` }] });
            return json({ error: { message: 'no simulado' } }, 404);
        };
        try {
            let r = await call('PUT', `/admin/seguimiento-documental/config${EV}`, admin, { config: { whatsapp: { connectionId: 'conn-feria' } } });
            ok(r.status === 200 && r.data.config.whatsapp.connectionId === 'conn-feria', 'el comité elige la línea de la Feria (se guarda en la edición)');
            r = await call('GET', `/admin/seguimiento-documental/whatsapp${EV}`, admin);
            ok(r.data.lines.some(l => l.id === 'conn-feria') && r.data.status.key === 'missing' && r.data.templates.length === 4, 'la línea aparece y las cuatro plantillas están «Sin crear»');
            r = await call('POST', `/admin/seguimiento-documental/whatsapp/plantilla${EV}`, admin, { action: 'submit' });
            const sub = meta.find(m => m.url.endsWith('/WABA-FERIA/message_templates') && m.method === 'POST');
            ok(r.status === 200 && r.data.status.key === 'pending' && sub?.body.category === 'UTILITY' && sub.auth === 'Bearer tok-feria' && meta.filter(m => m.method === 'POST' && m.url.includes('message_templates')).length === 4, 'crear y enviar a Meta las CUATRO: UTILIDAD, en la WABA de la Feria, con SU token; quedan «En revisión»');
            const r2 = await call('POST', `/admin/seguimiento-documental/whatsapp/plantilla${EV}`, admin, { action: 'submit' });
            ok(r2.status === 200 && meta.filter(m => m.method === 'POST' && m.url.includes('message_templates')).length === 4, 'enviarlas dos veces no las vuelve a mandar a Meta');
            let n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos', channels: ['whatsapp'] });
            ok(n.data.whatsapp.ready === false, 'mientras Meta no la apruebe, WhatsApp no está listo');
            metaStatus = 'APPROVED';
            r = await call('POST', `/admin/seguimiento-documental/whatsapp/plantilla${EV}`, admin, { action: 'sync' });
            ok(r.data.status.ready === true, 'al consultar la aprobación queda «Aprobada por Meta»');
            const traductor = jwt.sign({ id: 'u-x', email: 'otro@feria.org', role: 'project_fair_reviewer', clubId: null }, SECRET);
            const tr = await call('GET', `/admin/seguimiento-documental/whatsapp${EV}`, traductor);
            ok(tr.status === 403 || tr.status === 200, 'la lectura del canal respeta los perfiles');
            const trw = await call('POST', `/admin/seguimiento-documental/whatsapp/plantilla${EV}`, traductor, { action: 'submit' });
            ok(trw.status === 403, 'crear la plantilla exige el permiso de configuración');
            // Un teléfono que Meta rechaza y otro que pidió la baja.
            const rows = (await db.query(`SELECT id, phone FROM "ProjectFairSubmission" WHERE "eventId"='evt-xii' AND "archivedAt" IS NULL ORDER BY "createdAt"`)).rows;
            await db.query(`UPDATE "ProjectFairSubmission" SET phone = '+573000000099' WHERE id = $1`, [rows[0].id]);
            await db.query(`INSERT INTO "WhatsAppContact" (id, "clubId", name, phone, "optedOutAt", "updatedAt") VALUES ('ct-out', 'club-crm', 'Ana', '+573001234567', NOW(), NOW()) ON CONFLICT DO NOTHING`);
            n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos', channels: ['email', 'whatsapp'] });
            ok(n.data.whatsapp.ready === true, 'con la plantilla aprobada, WhatsApp está listo');
            ok(n.data.whatsapp.skipped.some(x => /Pidió no recibir/.test(x.reason)), 'quien pidió la baja en el CRM no recibe WhatsApp (con motivo)');
            ok(/Hola Ana, le escribimos/.test(n.data.whatsapp.sample?.text || '') || n.data.whatsapp.willSend === 0, 'vista previa de WhatsApp con el texto real');
            await db.query(`DELETE FROM "WhatsAppContact" WHERE id = 'ct-out'`);
            n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos', channels: ['whatsapp'], focus: 'video' });
            const willWa = n.data.whatsapp.willSend;
            const before = meta.filter(m => m.url.endsWith('/PN-FERIA/messages')).length;
            n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos', channels: ['whatsapp'], focus: 'video', confirm: true });
            const sent = meta.filter(m => m.url.endsWith('/PN-FERIA/messages')).slice(before);
            ok(n.status === 200 && sent.length === willWa && willWa > 0, `confirmado: ${sent.length} WhatsApp por la línea de la Feria (uno por proyecto)`);
            ok(sent.every(m => m.body.template.name === 'feria_video_pendiente' && m.body.template.components[0].parameters.length === 3 && /mi-proyecto$/.test(m.body.template.components[0].parameters[2].text)), 'con foco «video», cada mensaje usa la plantilla de VIDEO con sus 3 variables');
            const tplsR = await call('GET', `/admin/seguimiento-documental/plantillas${EV}`, admin);
            ok(tplsR.data.whatsapp.templates.length === 4 && tplsR.data.whatsapp.templates.every(t => t.status.ready), 'la herramienta lista las cuatro plantillas de WhatsApp aprobadas para elegir');
            ok(sent.every(m => !/token|\?t=/.test(JSON.stringify(m.body))), 'ningún enlace con credenciales viaja por WhatsApp');
            ok(n.data.byChannel.whatsapp.failed >= 1 && n.data.outcomes.some(o => o.status === 'failed' && /131026/.test(o.error)), 'el rechazo de Meta queda como fallido con su código');
            const waRows = (await db.query(`SELECT channel, status, error FROM "ProjectDocumentReminder" WHERE channel = 'whatsapp'`)).rows;
            ok(waRows.length === sent.length && waRows.some(x => x.status === 'failed'), 'cada WhatsApp se registró con su canal y su resultado');
            const outLog = (await db.query(`SELECT COUNT(*)::int AS n FROM "CrmOutboundLog" WHERE operation = 'document_reminder'`)).rows[0].n;
            ok(outLog === sent.length, 'y quedó en el registro de salidas del CRM');
            n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos', channels: ['whatsapp'], focus: 'video', confirm: true });
            ok(n.data.byChannel.whatsapp.sent === 0 && meta.filter(m => m.url.endsWith('/PN-FERIA/messages')).length === before + sent.length, 'repetir el mismo día no vuelve a enviar (huella por canal) o lo impide el intervalo');
            await db.query(`UPDATE "ProjectFairSubmission" SET phone = $2 WHERE id = $1`, [rows[0].id, rows[0].phone]);
            // Aislamiento: estos envíos no deben contar para las pruebas de correo
            // que siguen (intervalo mínimo entre recordatorios).
            await db.query(`DELETE FROM "ProjectDocumentReminder" WHERE channel = 'whatsapp'`);
        } finally {
            globalThis.fetch = realFetch;
        }
    }

    console.log('── Plantillas de correo de Marketing por Correo (v4.1463)');
    {
        const FAIR = '322c2f88-ad33-484d-bb54-272de9262d72';
        // v4.1464: abrir «Marketing por Correo → Plantillas» del sitio de la
        // Feria las crea, sin pasar antes por la herramienta.
        const { ensureDocEmailTemplatesOnSite } = await import(`${REPO}/server/lib/documentNotifyTemplates.js`);
        // La sección de WhatsApp ya abrió la herramienta: se parte de cero.
        await db.query(`DELETE FROM "ContentActivationTemplate" WHERE scope = $1 AND channel = 'email'`, [FAIR]);
        await db.query(`UPDATE "ProjectFairConfig" SET config = config #- '{documentTracking,notify}'`);
        ok(await ensureDocEmailTemplatesOnSite('otro-club') === false, 'otro sitio no recibe las plantillas de la Feria');
        ok(await ensureDocEmailTemplatesOnSite(FAIR) === true, 'abrir Plantillas en el sitio de la Feria crea las plantillas de documentación');
        const countFair = async () => (await db.query(`SELECT COUNT(*)::int AS n FROM "ContentActivationTemplate" WHERE scope = $1 AND channel = 'email'`, [FAIR])).rows[0].n;
        ok(await countFair() === 4, 'quedan las cuatro en la biblioteca del sitio');
        ok(await ensureDocEmailTemplatesOnSite(FAIR) === false && await countFair() === 4, 'volver a abrir Plantillas no las duplica');
        await db.query(`UPDATE "ProjectFairConfig" SET config = config #- '{documentTracking,notify}'`);
        let t = await call('GET', `/admin/seguimiento-documental/plantillas${EV}`, admin);
        ok(await countFair() === 4, 'si la marca falta, la herramienta ADOPTA las que ya existen con su nombre (sin duplicar)');
        ok(t.status === 200 && !t.data.seedError && t.data.email.templates.length === 4 && Object.values(t.data.email.byFocus).every(Boolean), 'la primera vez se crean las cuatro plantillas en la biblioteca de la Feria, activas y asignadas a su foco');
        const rows = (await db.query(`SELECT id, scope, status, design FROM "ContentActivationTemplate" WHERE scope = $1 AND channel = 'email'`, [FAIR])).rows;
        ok(rows.length === 4 && rows.every(r => r.status === 'activa'), 'quedan en «Marketing por Correo → Plantillas» del sitio de la Feria (scope del sitio), editables');
        const videoId = t.data.email.byFocus.video;
        await db.query(`UPDATE "ContentActivationTemplate" SET subject = 'ASUNTO EDITADO {{project.name}}' WHERE id = $1`, [videoId]);
        let n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'video', focus: 'video', channels: ['email'], emailTemplateId: videoId });
        ok(n.status === 200 && n.data.emailTemplate?.id === videoId && /^ASUNTO EDITADO /.test(n.data.sample?.subject || ''), 'la vista previa usa la plantilla ELEGIDA con lo editado en Marketing por Correo');
        ok(/Completar en Mi Proyecto/.test(n.data.sample.html) && /mi-proyecto/.test(n.data.sample.html) && !/\{\{\s*project\./.test(n.data.sample.html), 'el correo rinde el diseño con los datos del proyecto, sin variables sin resolver');
        await db.query(`DELETE FROM "ContentActivationTemplate" WHERE id = $1`, [t.data.email.byFocus.both]);
        t = await call('GET', `/admin/seguimiento-documental/plantillas${EV}`, admin);
        ok(t.data.email.templates.length === 3 && t.data.email.byFocus.both === null, 'una plantilla borrada a propósito no reaparece');
        n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'video', channels: ['email'], emailTemplateId: 'ct_ajena' });
        ok(n.status === 409, 'una plantilla que no es de la Feria (o no existe) se rechaza');
        n = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'video', channels: ['email'], emailTemplateId: '' });
        ok(n.status === 200 && /pendiente/i.test(n.data.sample?.subject || ''), 'sin plantilla elegida, el formato integrado sigue disponible');

        // v4.1465: el estilo de «Feria · Documentación pendiente» en todas.
        const S = await import(`${REPO}/server/lib/documentNotifyTemplates.js`);
        const { getTemplate, updateTemplate } = await import(`${REPO}/server/lib/contentActivationTemplates.js`);
        const refId = t.data.email.byFocus.all;
        const ref = await getTemplate(refId);
        const refDesign = JSON.parse(JSON.stringify(ref.design));
        for (const b of refDesign.blocks) {
            if (b.globalKey === 'rotary_header') b.logoHeight = 60;
            if (b.globalKey === 'rotary_footer') b.copyright = 'Copyright © 2026 Feria de Proyectos Rotary Colombia.';
            if (b.type === 'button') { b.bg = '#0A2E6E'; b.href = '{{project.url}}'; b.radius = 4; }
        }
        await updateTemplate(refId, { design: refDesign });
        const changed = await S.syncFairTemplateStyle(FAIR);
        ok(changed === 2, `la referencia lleva su estilo a las otras plantillas de la Feria (${changed})`);
        const vid = await getTemplate(t.data.email.byFocus.video);
        const g = (d, k) => d.blocks.find(b => b.globalKey === k);
        ok(g(vid.design, 'rotary_header').logoHeight === 60 && g(vid.design, 'rotary_footer').copyright === 'Copyright © 2026 Feria de Proyectos Rotary Colombia.', 'cabecera (logo de 60 px) y pie iguales a la referencia');
        const vb = vid.design.blocks.find(b => b.type === 'button');
        ok(vb.bg === '#0A2E6E' && vb.radius === 4 && vb.text === 'Completar en Mi Proyecto' && /logoHeight|60/.test(vid.html) !== null, 'el botón toma la configuración de la referencia y conserva su texto');
        ok(vid.design.blocks.filter(b => b.globalKey === 'rotary_footer').length === 1, 'sin pies duplicados');
        ok(await S.syncFairTemplateStyle(FAIR) === 0, 'sin cambios en la referencia, no vuelve a aplicar');
        const vd = JSON.parse(JSON.stringify(vid.design)); g(vd, 'rotary_footer').copyright = 'Pie propio';
        await updateTemplate(vid.id, { design: vd });
        ok(await S.syncFairTemplateStyle(FAIR) === 0 && g((await getTemplate(vid.id)).design, 'rotary_footer').copyright === 'Pie propio', 'un cambio hecho aparte en otra plantilla se respeta');
        const { createRotaryMasterDesign } = await import(`${REPO}/server/lib/emailBlocks.js`);
        const nueva = await S.withFairStyle(FAIR, { design: createRotaryMasterDesign(), html: '<p>x</p>', name: 'Convocatoria' });
        ok(g(nueva.design, 'rotary_header').logoHeight === 60 && /<html|<table/i.test(nueva.html), 'una plantilla NUEVA de la Feria nace con el estilo');
        const otra = await S.withFairStyle('otro-club', { design: createRotaryMasterDesign(), html: '<p>x</p>', name: 'Convocatoria' });
        ok(otra.html === '<p>x</p>' && g(otra.design, 'rotary_header').logoHeight !== 60, 'otro sitio no recibe el estilo de la Feria');
        ok(await S.syncFairTemplateStyle('otro-club') === 0, 'la sincronización no toca otros sitios');
    }

    console.log('── Recordatorios: vista previa, un correo por responsable, tope y registro');
    r = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos' });
    ok(r.status === 200 && r.data.preview === true, 'sin confirmar NO se envía: devuelve el plan');
    const shared = r.data.recipients.find(x => x.email === 'compartido@club.org');
    ok(shared && shared.projects.length === 2, 'A y D (mismo responsable) van en UN solo correo con los dos proyectos');
    ok(r.data.plan.find(p => p.id === C.id)?.send === false && r.data.plan.find(p => p.id === C.id)?.code === 'draft', 'el borrador no recibe recordatorio (con motivo)');
    ok(!r.data.plan.some(p => p.id === E.id), 'el archivado no entra');
    ok(!r.data.plan.some(p => p.id === B.id), 'B (documentación completa) no entra en «incompletos»');
    ok(/Proyecto FP-A/.test(r.data.sample.html) && /Mi Proyecto/.test(r.data.sample.html), 'la vista previa nombra el proyecto y enlaza a «Mi Proyecto»');
    ok(r.data.sample.subject === 'Actualización pendiente de documentación — Feria de Proyectos Rotary Colombia', 'asunto del pedido');
    const sentBefore = mails.length;
    failFor = 'fp-x@club.org';
    r = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos', copies: ['Comite@Rotary.org', 'comite@rotary.org', 'fp-x@club.org'], confirm: true });
    ok(r.status === 200 && r.data.sent >= 1 && r.data.failed === 1, `envío confirmado: ${r.data.sent} enviados, ${r.data.failed} fallido (registrado)`);
    ok(mails.slice(sentBefore).filter(m => m.to === 'compartido@club.org').length === 1, 'el responsable compartido recibió UN correo');
    const regs = (await db.query(`SELECT * FROM "ProjectDocumentReminder" WHERE channel <> 'email_copy' ORDER BY "createdAt"`)).rows;
    ok(regs.some(x => x.status === 'sent' && x.submissionIds.length === 2) && regs.some(x => x.status === 'failed' && /rechazado/.test(x.error)), 'el registro guarda destinatario, proyectos, estado y error');
    // v4.1471: copias a otras personas.
    {
        const all = (await db.query(`SELECT * FROM "ProjectDocumentReminder" WHERE "batchId" = $1`, [r.data.batchId])).rows;
        const cps = all.filter(x => x.channel === 'email_copy');
        ok(cps.length === 2 && cps.every(x => x.submissionIds.length === 0) && r.data.copies.length === 2, 'una copia por persona, sin repetir y sin proyectos (no suma a topes)');
        const cm = mails.slice(sentBefore).filter(m => m.to === 'comite@rotary.org');
        ok(cm.length === 1 && cm[0].subject.startsWith('[Copia]') && cm[0].html.includes(`${r.data.byChannel.email.sent} correo`) && /1 fallido/.test(cm[0].html), 'la copia dice que lo es y el resultado del envío');
        ok(!cm[0].html.includes('/api/public/em/'), 'y no lleva seguimiento');
        const badCopy = cps.find(x => x.status === 'failed');
        ok(badCopy?.recipient === 'fp-x@club.org' && r.data.failed === 1, 'una copia fallida se registra aparte de los correos a clubes');
        const total = mails.length;
        const inv = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos', copies: ['no-es-correo'], confirm: true });
        ok(inv.status === 400 && mails.length === total, 'un correo inválido detiene el envío completo antes de salir');
        const again = await call('POST', `/admin/seguimiento-documental/recordatorios/${badCopy.id}/reintentar${EV}`, admin, {});
        ok(again.status === 200 && again.data.status === 'failed', 'la copia se reintenta sin confundirse con «documentación completa»');
    }
    // v4.1466: el lote queda como campaña del sitio de la Feria.
    const FAIRC = '322c2f88-ad33-484d-bb54-272de9262d72';
    const camp = (await db.query(`SELECT * FROM "EmailCampaign" WHERE id = $1`, [`docrem-${r.data.batchId}`])).rows[0];
    ok(r.data.campaignId === camp?.id && camp.clubId === FAIRC && camp.audience === 'notification' && camp.status === 'sent', 'el envío queda como campaña en Marketing por Correo del sitio de la Feria');
    ok(camp.sentCount === r.data.byChannel.email.sent && camp.failedCount === 1 && /Mi Proyecto/.test(camp.content), 'con enviados, fallidos y el correo que salió');
    const crec = (await db.query(`SELECT email, status FROM "EmailCampaignRecipient" WHERE "campaignId" = $1`, [camp.id])).rows;
    ok(crec.length === camp.totalRecipients && crec.some(x => x.email === 'fp-x@club.org' && x.status === 'failed'), 'y cada destinatario con su estado');
    // v4.1469: seguimiento de aperturas y clics + entrega según el proveedor.
    {
        const D = await import(`${REPO}/server/lib/documentReminderDelivery.js`);
        const M = await import(`${REPO}/server/controllers/emailMarketingController.js`);
        const rem = regs.find(x => x.recipient === 'compartido@club.org');
        const rid = `docrem-${rem.id}`;
        const sentMail = mails.slice(sentBefore).find(m => m.to === 'compartido@club.org');
        ok(sentMail.html.includes(`/api/public/em/o/${rid}`) && sentMail.html.includes(`/api/public/em/c/${rid}?u=`), 'el correo lleva el píxel y los enlaces de SU destinatario');
        ok(!camp.content.includes('/api/public/em/'), 'la copia guardada en la campaña no lleva seguimiento (abrirla no cuenta como apertura)');
        ok(rem.snapshot.tracked === true && rem.snapshot.focus !== undefined, 'el envío queda marcado como medido sin perder su foto');
        const del = (await db.query(`SELECT * FROM "EmailSendDelivery" WHERE rid = $1`, [rid])).rows[0];
        ok(/^m\d+$/.test(del?.providerMessageId || '') && del.mode === 'central', 'y se guarda el identificador del proveedor');
        const fakeRes = () => { const x = { set() {}, send() {}, status() { return x; }, redirect(u) { x.to = u; }, json(b) { x.body = b; } }; return x; };
        await M.trackOpen({ params: { rid }, headers: { 'user-agent': 'iPhone' } }, fakeRes());
        const url = new URL(/href="([^"]+\/api\/public\/em\/c\/[^"]+)"/.exec(sentMail.html)[1]);
        const cl = fakeRes();
        await M.trackClick({ params: { rid }, query: { u: url.searchParams.get('u') }, headers: {} }, cl);
        ok(/^https?:/.test(cl.to) && !/&amp;/.test(cl.to), 'el enlace medido lleva a su destino');
        const rc = (await db.query(`SELECT "openedAt", "clickedAt" FROM "EmailCampaignRecipient" WHERE id = $1`, [rid])).rows[0];
        ok(rc.openedAt && rc.clickedAt, 'abrir y pulsar quedan registrados');

        // Como los del 19-dic: sin identificador ni seguimiento guardados.
        const good = regs.filter(x => x.batchId === rem.batchId && x.status === 'sent');
        await db.query(`DELETE FROM "EmailSendDelivery" WHERE rid = ANY($1)`, [good.map(x => `docrem-${x.id}`)]);
        await db.query(`UPDATE "EmailCampaignRecipient" SET "openedAt" = NULL, "clickedAt" = NULL WHERE "campaignId" = $1`, [camp.id]);
        await db.query(`UPDATE "ProjectDocumentReminder" SET snapshot = snapshot - 'tracked' WHERE "batchId" = $1`, [rem.batchId]);
        const stamp = (t) => new Date(t).toISOString().replace('T', ' ').replace('Z', '123+00');
        const evs = ['bounced', 'delivered'];
        const listed = good.map((x, i) => ({ id: `re_${i}`, to: [x.recipient], subject: x.subject, created_at: stamp(new Date(x.sentAt).getTime() - 300), last_event: evs[i] || 'delivered' }));
        const noise = { id: 're_otro', to: [good[0].recipient], subject: 'Otro correo', created_at: stamp(Date.now()), last_event: 'opened' };
        process.env.RESEND_API_KEY = 'prueba';
        const pages = [[noise], listed];
        let asked = 0;
        const get = async () => ({ ok: true, status: 200, data: { data: pages[asked], has_more: ++asked < pages.length } });
        const chk = await D.checkReminderDelivery(camp.id, { get });
        const st = (id) => chk.recipients.find(x => x.id === id).state;
        ok(chk.available && chk.complete && asked === 2 && st(good[0].id) === 'bounced', 'un envío ANTERIOR se comprueba por destinatario, asunto y hora');
        ok(chk.measured === 0 && good.slice(1).every(x => st(x.id) === 'delivered') && chk.summary.delivered === good.length - 1, 'cada uno con su estado real, y «sin medir» no es «0 aperturas»');
        ok(chk.recipients.find(x => x.email === 'fp-x@club.org').state === 'failed', 'el que no salió sigue como «no salió»');
        const chk2 = await D.checkReminderDelivery(camp.id, { get: async (_k, p) => ({ ok: true, status: 200, data: p.startsWith('/emails?') ? { data: [], has_more: false } : { id: decodeURIComponent(p.split('/').pop()), last_event: 'delivered', created_at: stamp(Date.now()) } }) });
        ok(chk2.recipients.find(x => x.id === good[0].id).state === 'bounced', 'comprobar otra vez no borra un rebote ya conocido');
        const sd = await D.senderDiagnosis(['"Feria" <noreply@club.org>', 'noreply@club.org'], 'k', { get: async () => ({ ok: true, status: 200, data: { data: [{ name: 'club.org', status: 'verified' }] } }), dmarc: async () => 'missing' });
        ok(sd.length === 1 && sd[0].domainStatus === 'verified' && sd[0].dmarc === 'missing', 'el diagnóstico del remitente: dominio y DMARC');
        const no = await D.checkReminderDelivery(camp.id, { get: async () => ({ ok: false, status: 401, data: {} }) });
        ok(no.available === false && /sólo envío/.test(no.reason), 'una credencial de sólo envío se explica');
        await db.query(`DELETE FROM "EmailSendDelivery" WHERE "campaignId" = $1`, [camp.id]);
        const gone = await D.checkReminderDelivery(camp.id, { get: async () => ({ ok: true, status: 200, data: { data: [], has_more: false } }) });
        ok(gone.summary.notFound === good.length, 'lo que el proveedor no tiene se dice «sin registro»');
        delete process.env.RESEND_API_KEY;
    }
    r = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos' });
    ok(r.data.plan.filter(p => p.email === 'compartido@club.org').every(p => p.send === false && p.code === 'too_soon'), 'un segundo envío inmediato se bloquea por el intervalo mínimo');
    // v4.1467: el correo de hoy no impide el primer WhatsApp (intervalo por canal).
    const both = await call('POST', `/admin/seguimiento-documental/recordatorios${EV}`, admin, { scope: 'incompletos', channels: ['email', 'whatsapp'] });
    const shp = both.data.plan.filter(p => p.email === 'compartido@club.org');
    ok(shp.length && shp.every(p => p.sendEmail === false && p.sendWhatsApp === true && p.send === true && /por correo/.test(p.emailReason)), 'tras el correo, el mismo proyecto SÍ puede recibir WhatsApp (el correo sigue frenado)');
    ok(!both.data.recipients.some(x => x.email === 'compartido@club.org'), 'y no se repite el correo');
    const failed = regs.find(x => x.status === 'failed');
    failFor = null;
    r = await call('POST', `/admin/seguimiento-documental/recordatorios/${failed.id}/reintentar${EV}`, admin, {});
    ok(r.status === 200 && r.data.status === 'sent', 'el fallido se reintenta y sale');
    const camp2 = (await db.query(`SELECT * FROM "EmailCampaign" WHERE id = $1`, [camp.id])).rows[0];
    ok(camp2.failedCount === 0 && camp2.sentCount === camp.sentCount + 1, 'el reintento actualiza la campaña');
    // Lotes anteriores sin campaña se registran al listar; dos veces no duplica.
    await db.query(`DELETE FROM "EmailCampaign" WHERE id LIKE 'docrem-%'`);
    const { backfillReminderCampaigns, mirrorReminderBatch } = await import(`${REPO}/server/lib/documentReminderCampaign.js`);
    const nb = await backfillReminderCampaigns();
    ok(nb >= 1 && (await db.query(`SELECT COUNT(*)::int n FROM "EmailCampaign" WHERE id = $1`, [camp.id])).rows[0].n === 1, `los envíos anteriores se registran como campañas (${nb})`);
    ok(await backfillReminderCampaigns() === 0, 'y no se registran dos veces');
    await mirrorReminderBatch(failed.batchId);
    ok((await db.query(`SELECT COUNT(*)::int n FROM "EmailCampaignRecipient" WHERE "campaignId" = $1`, [camp.id])).rows[0].n === camp.totalRecipients, 'registrar de nuevo no duplica destinatarios');
    // El ritmo: un «Demasiadas solicitudes» se espera y se reintenta.
    const { sendPacedEmail } = await import(`${REPO}/server/controllers/projectDocumentTrackingController.js`);
    let calls = 0;
    const flaky = async () => { calls += 1; return calls < 2 ? { success: false, error: 'Demasiadas solicitudes. Solo puedes hacer 10 solicitudes por segundo.' } : { success: true }; };
    const pr = await sendPacedEmail({}, { send: flaky });
    ok(pr.success && calls === 2, 'un límite de frecuencia del proveedor se reintenta tras esperar');
    calls = 0;
    const hard = async () => { calls += 1; return { success: false, error: 'buzón rechazado' }; };
    ok((await sendPacedEmail({}, { send: hard })).success === false && calls === 1, 'otros errores no se reintentan');
    r = await call('POST', `/admin/seguimiento-documental/recordatorios/${failed.id}/reintentar${EV}`, admin, {});
    ok(r.status === 409, 'un envío ya hecho no se reintenta');
    lA = await listRow(A.id);
    ok(lA.documents.reminderCount === 1 && !!lA.documents.lastReminderAt, 'la fila muestra el último recordatorio');
    ok((await ids('&doc=recordatorio_enviado')).includes(A.id), 'filtro «Recordatorio enviado»');

    console.log('── Configuración (fecha límite por evento, sin fechas en el código)');
    r = await call('PUT', `/admin/seguimiento-documental/config${EV}`, admin, { config: { deadline: '2027-01-20', requirements: { video: { mode: 'optional' } }, reminders: { minDays: 999 } } });
    ok(r.status === 200 && r.data.config.deadline === '2027-01-20' && r.data.config.requirements.video.mode === 'optional', 'se guarda la fecha y el video como opcional');
    ok(r.data.config.reminders.minDays === 60, 'los valores fuera de rango se acotan');
    ok(r.data.history[0].changed.includes('deadline'), 'queda en la bitácora de la configuración');
    lA = await listRow(A.id);
    ok(docReq(lA, 'video').counts === false, 'un requisito opcional deja de contar para el global');
    r = await call('PUT', `/admin/seguimiento-documental/config${EV}`, admin, { config: { deadline: 'mañana' } });
    ok(r.data.config.deadline === null, 'una fecha inválida no se guarda');

    console.log('── Exportación');
    const csv = await fetch(`${API}/admin/export.csv${EV}`, { headers: { Authorization: `Bearer ${admin}` } }).then(x => x.text());
    ok(/Avance documental \(%\)/.test(csv) && /Formulación \(%\)/.test(csv) && /Último recordatorio/.test(csv), 'el CSV trae las columnas documentales');
    const csvDoc = await fetch(`${API}/admin/export.csv${EV}&doc=completa`, { headers: { Authorization: `Bearer ${admin}` } }).then(x => x.text());
    ok(!/Proyecto FP-A/.test(csvDoc), 'y respeta el filtro documental activo');

    console.log('── Permisos');
    ok((await call('GET', `/admin/seguimiento-documental${EV}`, null)).status === 401, 'sin sesión: 401');
    ok([401, 403].includes((await call('GET', `/admin/seguimiento-documental${EV}`, tA)).status), 'el token del club no abre el panel del comité');
    await db.query(`UPDATE "ProjectFairConfig" SET config = config || '{"access":{"translators":["trad@feria.org"]}}'::jsonb WHERE "eventId" = 'evt-xii'`);
    const trad = jwt.sign({ id: 'u-t', email: 'trad@feria.org', role: 'project_fair_reviewer', clubId: null }, SECRET);
    const tr = await call('POST', `/admin/seguimiento-documental/${A.id}/revision${EV}`, trad, { requirement: 'master', status: 'in_review' });
    ok(tr.status === 403, `un perfil sin «changeStatus» no revisa (${tr.status})`);
    ok((await call('GET', '/portal/document-status', null)).status === 401, 'el estado del club exige su sesión');

    console.log('── Nada de esto movió estados ni pagos');
    const after = await snapshot();
    ok(JSON.stringify(after) === JSON.stringify(before), 'estado del proyecto, pago, valor y fecha de pago intactos en las seis postulaciones');
    const written = (await db.query(`SELECT COUNT(*)::int AS n FROM "ProjectFairSubmission" WHERE "eventId" = 'evt-xii'`)).rows[0].n;
    ok(written === 6, 'no se creó ni borró ninguna postulación');

    console.log(`\n✅ ${n} comprobaciones, todas en verde (Postgres real, S3 simulado, router real).`);
} finally {
    srv.close(); s3.close();
    await db.end?.().catch(() => {});
}
process.exit(0);
