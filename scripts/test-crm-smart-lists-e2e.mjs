// ════════════════════════════════════════════════════════════════════
// test:crm:smart-lists:e2e — Listas inteligentes de la Feria (v4.1485)
//   FAIR_E2E_DATABASE_URL=postgres://…@127.0.0.1/vacia npm run test:crm:smart-lists:e2e
// ⚠️ ESCRIBE EN LA BASE QUE SE LE DÉ: exige una URL a localhost. Sin red.
// ════════════════════════════════════════════════════════════════════
import { execSync } from 'node:child_process';
const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const URL_DB = process.env.FAIR_E2E_DATABASE_URL || '';
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(URL_DB)) { console.log('Sin FAIR_E2E_DATABASE_URL local: se omite.'); process.exit(0); }
process.env.DATABASE_URL = URL_DB;
const calls = [];
globalThis.fetch = async (u) => { calls.push(String(u)); throw new Error('sin red en la prueba'); };

const { default: db } = await import(`${REPO}/server/lib/db.js`);
await db.query(execSync(`npx prisma migrate diff --from-empty --to-schema-datamodel ${REPO}/server/prisma/schema.prisma --script`, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const { default: prisma } = await import(`${REPO}/server/lib/prisma.js`);
const smart = await import(`${REPO}/server/lib/crmSmartLists.js`);
const lists = await import(`${REPO}/server/controllers/crm/lists.controller.js`);
const contacts = await import(`${REPO}/server/controllers/crm/contacts.controller.js`);
const crm = await import(`${REPO}/server/controllers/crmController.js`);
const email = await import(`${REPO}/server/controllers/emailContactsController.js`);
const fair = await import(`${REPO}/server/controllers/projectFairController.js`);

let good = 0; let bad = 0;
const ok = (cond, name, x) => { if (cond) { good++; console.log(`  ✓ ${name}`); } else { bad++; console.log(`  ✗ ${name} ${JSON.stringify(x)}`); } };
const CLUB = 'club-crm'; const FAIR = 'evt-xii';
const admin = { id: 'u1', role: 'administrator', clubId: CLUB };
const run = async (h, { user = admin, body = {}, query = {}, params = {} } = {}) => {
    const out = { status: 200 };
    const r = { headersSent: false, status(s) { out.status = s; return r; }, json(d) { out.data = d; r.headersSent = true; return r; } };
    await h({ user, body, query, params, headers: {}, get: () => 'app.test' }, r);
    return out;
};

await db.query(`INSERT INTO "Club" (id, name, "updatedAt") VALUES ($1,'Origen',NOW())`, [CLUB]);
await db.query(`INSERT INTO "CalendarEvent" (id, title, "startDate", "clubId", "updatedAt") VALUES ($1,'Feria Valledupar 2027','2027-02-05',$2,NOW())`, [FAIR, CLUB]).catch(async () =>
    db.query(`INSERT INTO "CalendarEvent" (id, title, "startDate", "clubId") VALUES ($1,'Feria Valledupar 2027','2027-02-05',$2)`, [FAIR, CLUB]));
await fair.listEditions();
await (await import(`${REPO}/server/lib/ensureProjectVideoSchema.js`)).ensureProjectVideoSchema();
await db.query(`INSERT INTO "ProjectFairConfig" (key, "eventId", config) VALUES ('edition:evt-xii',$1,'{}'::jsonb)`, [FAIR]);

const sub = async (ref, { name = ref, phone = null, mail = null, wf = 'submitted', archived = false } = {}) => (await db.query(`
    INSERT INTO "ProjectFairSubmission" ("publicRef","eventId","firstName","lastName",email,"clubName",district,"projectName","workflowStatus",status,phone,"focusArea","amountCop","projectIndex","appliedAt","archivedAt")
    VALUES ($1,$2,$3,'Demo',$4,'Club Demo','4271',$5,$6,'pending_payment',$7,'agua',250000,1,NOW(),$8) RETURNING id`,
[ref, FAIR, name, mail || `${ref.toLowerCase()}@demo.org`, `Proyecto ${ref}`, wf, phone, archived ? new Date() : null])).rows[0].id;
const video = async (id, status = 'submitted') => db.query(`INSERT INTO "ProjectVideo" ("submissionId","eventId",status,"currentVersionId","submittedAt") VALUES ($1,$2,$3,'v-'||$1,NOW())`, [id, FAIR, status]);
const members = async (listId) => (await db.query(`SELECT c.name, c.phone, c.email, c.status FROM "WhatsAppListMember" m JOIN "WhatsAppContact" c ON c.id = m."contactId" WHERE m."listId" = $1 ORDER BY c.name`, [listId])).rows;
const names = async (listId) => (await members(listId)).map(m => m.name).join(',');
const age = (listId) => db.query(`UPDATE "WhatsAppContactList" SET metadata = jsonb_set(metadata::jsonb,'{smart,syncedAt}','"2026-01-01T00:00:00Z"')::text WHERE id = $1`, [listId]);

try {
    const ana = await sub('ANA', { phone: '300 111 2233' });
    const beto1 = await sub('BETO1', { name: 'Beto', phone: '+573002223344', mail: 'beto@demo.org' });
    const beto2 = await sub('BETO2', { name: 'Beto', phone: '3002223344', mail: 'beto@demo.org' });
    await sub('CARO', { phone: 'no tengo' });
    const dora = await sub('DORA', { phone: '+573005556677' }); await video(dora);
    await sub('BORRADOR', { phone: '+573006667788', wf: 'draft' });
    await sub('RETIRADO', { phone: '+573007778899', wf: 'withdrawn' });
    await sub('ARCHIVADO', { phone: '+573008889900', archived: true });
    await sub('NADA', { phone: '123', mail: 'x' });
    await sub('EVA', { phone: '+573004445566' });
    // Ya existían en el CRM: Ana con otro nombre, y Eva dada de baja.
    await db.query(`INSERT INTO "WhatsAppContact" (id,"clubId",name,phone,status,tags,"updatedAt") VALUES ('c-ana',$1,'Ana María','573001112233','active','{}',NOW()),('c-eva',$1,'Eva','+573004445566','unsubscribed','{}',NOW())`, [CLUB]);
    await db.query(`ALTER TABLE "WhatsAppContact" ALTER COLUMN phone SET NOT NULL`); // como nació en producción

    console.log('\n1. Vista previa y creación');
    const RULE = { eventId: FAIR, criterion: 'video' };
    ok((await run(lists.previewSmartList, { user: { role: 'club_admin', clubId: CLUB }, body: RULE })).status === 403, 'un administrador de club no ve los datos de la Feria');
    ok((await run(lists.createList, { user: { role: 'club_admin', clubId: CLUB }, body: { name: 'x', smart: RULE } })).status === 403, '… ni crea la lista');
    ok((await run(lists.getSmartListOptions)).data.editions?.[0]?.eventId === FAIR, 'ofrece la edición');
    const pre = (await run(lists.previewSmartList, { body: RULE })).data;
    ok(pre.stats.people === 4 && pre.stats.projects === 6 && pre.stats.withWhatsapp === 3, 'cuatro personas pendientes: dos proyectos de Beto son UNA', pre.stats);
    ok(pre.unreachable.length === 1 && pre.unreachable[0].publicRef === 'NADA', 'quien no tiene contacto válido se nombra, no se pierde', pre.unreachable);
    ok((await db.query('SELECT count(*)::int n FROM "WhatsAppContact"')).rows[0].n === 2, 'la vista previa no escribe contactos');
    ok((await run(lists.createList, { body: { name: 'x', smart: { eventId: 'otra', criterion: 'video' } } })).status === 404, 'una edición que no existe se rechaza');
    const made = await run(lists.createList, { body: { name: 'Video pendiente', tags: ['Feria'], smart: RULE } });
    const L = made.data?.id;
    ok(made.status === 201 && made.data._count.members === 4 && made.data.smart?.criterion === 'video', 'se crea ya llena', made);
    const m1 = await members(L);
    ok(m1.map(m => m.name).join(',') === 'Ana María,Beto,CARO,Eva', 'reutiliza a quien ya estaba, sin cambiarle el nombre', m1);
    ok(m1.find(m => m.name === 'Eva').status === 'unsubscribed', 'quien se dio de baja sigue de baja');
    ok(m1.find(m => m.name === 'CARO').phone === null, 'sin teléfono válido entra con su correo');
    ok((await db.query('SELECT count(*)::int n FROM "WhatsAppContact"')).rows[0].n === 4, 'sin contactos duplicados');

    console.log('\n2. Se actualiza sola');
    await video(beto1); await age(L);
    let r = await smart.refreshSmartLists({});
    ok(r.updated === 1 && (await names(L)).includes('Beto'), 'Beto sigue: le falta el video de su otro proyecto');
    await video(beto2); await age(L);
    const all = (await run(lists.getLists)).data.find(l => l.id === L);
    ok(all._count.members === 3 && !(await names(L)).includes('Beto'), 'subió el segundo: al abrir Listas ya salió', all?._count);
    ok(all.smart.lastChange?.removed === 1, 'y la lista lo cuenta', all.smart);
    ok((await db.query(`SELECT count(*)::int n FROM "WhatsAppContact" WHERE name='Beto'`)).rows[0].n === 1, 'el contacto se conserva en el CRM');
    await db.query(`UPDATE "ProjectVideo" SET "currentVersionId" = NULL, status = 'draft' WHERE "submissionId" = $1`, [beto2]);
    await smart.refreshSmartLists({ listIds: [L] });
    ok((await names(L)).includes('Beto'), 'si se quita el video, vuelve a entrar');
    await db.query(`DELETE FROM "WhatsAppListMember" WHERE "listId" = $1`, [L]);
    await db.query(`INSERT INTO "WhatsAppContact" (id,"clubId",name,phone,tags,"updatedAt") VALUES ('c-z',$1,'Zoe','+573009990011','{}',NOW())`, [CLUB]);
    await db.query(`INSERT INTO "WhatsAppListMember" (id,"listId","contactId") VALUES ('mz',$1,'c-z')`, [L]);
    await run(lists.refreshSmartList, { params: { id: L } });
    ok((await names(L)) === 'Ana María,Beto,CARO,Eva', '«Actualizar ahora» corrige lo que se tocó a mano');
    await Promise.all([1, 2, 3].map(() => smart.refreshSmartLists({ listIds: [L] })));
    ok((await members(L)).length === 4, 'tres actualizaciones a la vez no duplican a nadie');

    console.log('\n3. Otras puertas');
    await age(L); await video(beto2).catch(() => {}); await db.query(`UPDATE "ProjectVideo" SET "currentVersionId"='v2', status='submitted' WHERE "submissionId" = $1`, [beto2]);
    const inList = (await run(contacts.getContacts, { query: { lists: L } })).data;
    ok((inList.contacts || inList.data || inList).length === 3, 'al abrir los contactos de la lista ya no está', inList?.total);
    ok((await run(email.getLists)).status === 200, 'Marketing por Correo la lee sin error');
    ok(JSON.parse((await db.query('SELECT metadata FROM "WhatsAppContactList" WHERE id=$1', [L])).rows[0].metadata).prefsHidden === true, 'fuera de la página de preferencias');

    console.log('\n4. Antes de enviar');
    await video(ana);
    await db.query(`INSERT INTO "WhatsAppCampaign" (id,"clubId",name,"listIds",status,"updatedAt") VALUES ('camp',$1,'Recordatorio',ARRAY[$2]::text[],'draft',NOW())`, [CLUB, L]).catch(async (e) => { console.log('   ', e.message); });
    await age(L);
    const pf = (await run(crm.getCampaignPreflight, { params: { id: 'camp' } }));
    ok(!(await names(L)).includes('Ana'), 'la verificación previa ya no cuenta a Ana', pf.data?.stats);

    console.log('\n5. Si la Feria no se puede leer');
    const before = await names(L);
    await db.query('ALTER TABLE "ProjectVideo" RENAME TO "ProjectVideo_x"');
    r = await smart.refreshSmartLists({ listIds: [L] });
    ok(r.failed === 1 && (await names(L)) === before, 'la lista NO cambia: nadie entra ni sale por un fallo', r);
    ok(!!(await run(lists.getLists)).data.find(l => l.id === L).smart.error, 'y el fallo se dice en la tarjeta');
    await prisma.whatsAppTemplate.create({ data: { id: 'tpl', clubId: CLUB, name: 'aviso', displayName: 'Aviso', status: 'approved', category: 'UTILITY', language: 'es', bodyText: 'Hola' } });
    await prisma.whatsAppConfig.create({ data: { clubId: CLUB, phoneNumberId: '1', wabaId: '1', accessToken: 'x', verifyToken: 'v', enabled: true } });
    await db.query(`UPDATE "WhatsAppCampaign" SET "templateId"='tpl' WHERE id='camp'`);
    const send = await run(crm.sendCampaign, { params: { id: 'camp' } });
    ok(send.status === 503 && send.data.code === 'SMART_LIST_STALE', 'la campaña no sale con una lista sin actualizar', send);
    ok((await db.query(`SELECT status FROM "WhatsAppCampaign" WHERE id='camp'`)).rows[0]?.status === 'draft', '… y queda como estaba');
    await db.query('ALTER TABLE "ProjectVideo_x" RENAME TO "ProjectVideo"');
    await smart.refreshSmartLists({ listIds: [L] });
    ok(!smart.smartSummary((await db.query('SELECT metadata FROM "WhatsAppContactList" WHERE id=$1', [L])).rows[0].metadata).error, 'al recuperarse, el aviso desaparece');
    ok(calls.length === 0, 'ninguna llamada a la red', calls);
} catch (e) { bad++; console.error('✗', e); }
console.log(`\n${good} ✅  ${bad} ❌`);
process.exit(bad ? 1 : 0);
