// INTEGRACIÓN de contactos, listados y campañas por listado (v4.1472).
// Sólo Postgres LOCAL y red simulada: ningún correo real sale.
//   DATABASE_URL=postgresql://…@localhost/… npm run test:email:contacts:db
import crypto from 'node:crypto';
const url = process.env.DATABASE_URL || '';
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) { console.error('✗ Sólo corre contra una base LOCAL.'); process.exit(2); }
process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
const [CENTRAL, A, B] = [0, 0, 0].map(() => crypto.randomUUID());
process.env.EMAIL_MARKETING_CENTRAL_CLUB_ID = CENTRAL;

const sent = [];
globalThis.fetch = async (u, o = {}) => {
    if (!String(u).startsWith('https://api.resend.com')) throw new Error(`Red inesperada: ${u}`);
    const reply = (d) => ({ ok: true, status: 200, json: async () => d, text: async () => JSON.stringify(d) });
    if (String(u).endsWith('/domains')) return reply({ data: [{ name: 'a.org', status: 'verified' }] });
    sent.push(JSON.parse(o.body)); return reply({ id: `m${sent.length}` });
};
const { default: prisma } = await import('../server/lib/prisma.js');
const { default: db } = await import('../server/lib/db.js');
const c = await import('../server/controllers/emailContactsController.js');
const em = await import('../server/controllers/emailMarketingController.js');
const pc = await import('../server/controllers/emailProviderController.js');
const prefs = await import('../server/controllers/emailPreferencesController.js');

let good = 0; let bad = 0;
const ok = (n, cond, x = '') => { if (cond) { good++; console.log(`  ✓ ${n}`); } else { bad++; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const run = async (h, { user = uA, body = {}, query = {}, params = {}, method = 'POST' } = {}) => {
    const out = { status: 200 };
    const r = { status(s) { out.status = s; return r; }, json(p) { out.data = p; return r; }, send(p) { out.data = p; return r; } };
    await h({ user, body, query, params, headers: {}, method, protocol: 'https', get: () => 'app.test' }, r);
    return out;
};
const uA = { id: crypto.randomUUID(), role: 'club_admin', clubId: A };
const uB = { id: crypto.randomUUID(), role: 'club_admin', clubId: B };
const list = async (user, name) => (await run(c.createList, { user, body: { name } })).data.list;
const page = async (user, query = {}) => (await run(c.getContacts, { user, query, method: 'GET' })).data;
const lists = async (user) => (await run(c.getLists, { user, method: 'GET' })).data.lists;

try {
    await prisma.club.createMany({ data: [{ id: CENTRAL, name: 'Central' }, { id: A, name: 'Sitio A', country: 'Colombia' }, { id: B, name: 'Sitio B' }] });
    // Simula la tabla original de producción, con el teléfono obligatorio.
    await db.query(`ALTER TABLE "WhatsAppContact" ALTER COLUMN phone SET NOT NULL`);

    console.log('\n1. Listados por sitio');
    const socios = await list(uA, 'Socios'); const amigos = await list(uA, 'Amigos'); const deB = await list(uB, 'Socios');
    ok('dos sitios pueden tener un listado con el mismo nombre', socios.id && deB.id);
    ok('en un mismo sitio no se repite', (await run(c.createList, { body: { name: ' socios ' } })).status === 409);
    ok('cada sitio ve sólo los suyos', (await lists(uA)).length === 2 && (await lists(uB)).length === 1);
    ok('un sitio no edita el listado de otro', (await run(c.updateList, { params: { id: deB.id }, body: { name: 'Robado' }, method: 'PUT' })).status === 404);
    ok('un sitio no elimina el listado de otro', (await run(c.deleteList, { params: { id: deB.id }, method: 'DELETE' })).status === 404 && (await lists(uB)).length === 1);
    ok('el clubId del navegador no cuenta', (await run(c.getLists, { query: { clubId: B }, method: 'GET' })).data.lists.length === 2);

    console.log('\n2. Contactos');
    const ana = await run(c.createContact, { body: { email: 'Ana@X.org', name: 'Ana', listIds: [socios.id] } });
    ok('crear sin teléfono (la columna deja de ser obligatoria)', ana.status === 200, ana.data);
    ok('correo repetido → 409', (await run(c.createContact, { body: { email: 'ana@x.org' } })).status === 409);
    ok('el mismo correo sí cabe en otro sitio', (await run(c.createContact, { user: uB, body: { email: 'ana@x.org', name: 'Ana B' } })).status === 200);
    const ajeno = await run(c.createContact, { body: { email: 'z@x.org', listIds: [deB.id] } });
    ok('no se agrega a un listado ajeno, y no queda a medias', ajeno.status === 404 && (await page(uA)).total === 1);
    ok('editar un contacto ajeno → 404', (await run(c.updateContact, { user: uB, params: { contactId: ana.data.id }, body: { email: 'q@x.org' }, method: 'PUT' })).status === 404);
    await run(c.updateContact, { params: { contactId: ana.data.id }, body: { email: 'ana@x.org', name: 'Ana', phone: '300 111 2233', listIds: [socios.id, amigos.id] }, method: 'PUT' });
    ok('editar cambia sus listados', (await page(uA)).contacts[0].lists.length === 2);

    console.log('\n3. Importación');
    await prisma.crmContact.create({ data: { clubId: A, name: 'Sólo WhatsApp', phone: '573009998877', status: 'active' } });
    await prisma.crmContact.create({ data: { clubId: A, name: 'De Baja', email: 'baja@x.org', phone: 'b1', status: 'subscribed', optedOutAt: new Date() } });
    const imp = (rows, extra = {}) => run(c.importContacts, { body: { rows, listIds: [socios.id], consent: true, ...extra } });
    ok('sin autorización declarada no se importa', (await imp([{ email: 'q@x.org' }], { consent: false })).status === 400);
    ok('a un listado ajeno no se importa', (await imp([{ email: 'q@x.org' }], { listIds: [deB.id] })).status === 404);
    const filas = [
        { row: 2, email: 'ana@x.org', name: 'Otro nombre', city: 'Tuluá' }, { row: 3, email: 'nuevo@x.org', name: 'Nuevo', lists: 'Junta; Amigos', tags: 'vip' },
        { row: 4, email: 'NUEVO@x.org', lastName: 'Pérez' }, { row: 5, email: 'mal' }, { row: 6, email: 'baja@x.org' },
        { row: 7, email: 'wa@x.org', phone: '300 999 8877' }, { row: 8, email: 'choque@x.org', phone: '3001112233' },
    ];
    const i1 = (await imp(filas)).data;
    ok('nuevos, actualizados, repetidos y errores bien contados', i1.created === 2 && i1.duplicates === 1 && i1.errors.length === 1 && i1.errors[0].row === 5 && i1.optedOut === 1 && i1.listsCreated === 1 && i1.phonesIgnored === 1, i1);
    const todos = (await page(uA, { limit: 100 })).contacts; const de = (e) => todos.find((x) => x.email === e);
    ok('completar no pisa el nombre y llena la ciudad', de('ana@x.org').name === 'Ana' && de('ana@x.org').city === 'Tuluá');
    ok('la columna «Listado» reparte y reutiliza el existente', de('nuevo@x.org').lists.map((l) => l.name).join() === 'Amigos,Junta,Socios', de('nuevo@x.org').lists);
    ok('el contacto que sólo tenía WhatsApp recibe su correo, sin duplicarse', todos.filter((x) => /3009998877/.test(x.phone || '')).length === 1 && de('wa@x.org')?.name === 'Sólo WhatsApp');
    ok('un teléfono de otra persona no se copia', de('choque@x.org') && !de('choque@x.org').phone);
    ok('importar NO vuelve a suscribir a quien se dio de baja', de('baja@x.org').optedOutAt && !de('baja@x.org').sendable);
    const i2 = (await imp(filas)).data;
    ok('repetir la importación no duplica nada', i2.created === 0 && i2.added === 0 && i2.listsCreated === 0 && (await page(uA)).total === todos.length, i2);
    ok('«Actualizar» sí cambia el nombre', (await imp([{ email: 'ana@x.org', name: 'Ana María' }], { mode: 'update' })).data.updated === 1 && (await page(uA, { search: 'ana maría' })).total === 1);
    const t0 = Date.now();
    const big = (await imp(Array.from({ length: 1000 }, (_, i) => ({ email: `masivo${i}@x.org`, name: `M ${i}`, phone: `+57310${String(1000000 + i)}` })), { listIds: [amigos.id] })).data;
    ok(`1.000 filas por lote (${Date.now() - t0} ms)`, big.created === 1000 && big.added === 1000, big);
    const par = [{ email: 'par@x.org' }];
    await Promise.all([imp(par), imp(par), imp(par)]);
    ok('importaciones simultáneas no duplican', (await page(uA, { search: 'par@x.org' })).total === 1);
    ok('nada llegó al otro sitio', (await page(uB)).total === 1);

    console.log('\n4. Acciones en lote');
    const bulk = (body, user) => run(c.bulkContacts, { user, body });
    const lote = await bulk({ action: 'addToLists', filter: { search: 'masivo' }, listIds: [socios.id] });
    ok('«todos los que coinciden» alcanza más de una página', lote.data.contacts === 1000 && lote.data.changed === 1000, lote.data);
    ok('quitar de un listado', (await bulk({ action: 'removeFromLists', filter: { search: 'masivo' }, listIds: [socios.id] })).data.changed === 1000);
    ok('ids de otro sitio no se tocan', (await bulk({ action: 'delete', ids: [ana.data.id] }, uB)).status === 400);
    ok('una búsqueda con % es literal', (await page(uA, { search: '%' })).total === 0);
    ok('eliminar borra a quien no tiene historial', (await bulk({ action: 'delete', filter: { search: 'masivo' } })).data.deleted === 1000);

    console.log('\n5. Campaña por listado');
    await run(pc.putProvider, { body: { provider: 'resend', secret: 're_A', fromName: 'A', fromEmail: 'c@a.org' } });
    await run(pc.verifyProvider);
    const pend = await prisma.crmContact.create({ data: { clubId: A, name: 'Pendiente', email: 'pend@x.org', phone: 'p1', status: 'pending' } });
    const doble = await prisma.crmContact.create({ data: { clubId: A, name: 'Otra ficha de la baja', email: 'BAJA@x.org', phone: 'p2', status: 'active' } });
    await bulk({ action: 'addToLists', ids: [pend.id, doble.id], listIds: [socios.id] });
    const esperado = ['ana@x.org', 'choque@x.org', 'nuevo@x.org', 'par@x.org', 'wa@x.org'];
    const cuenta = (await run(em.previewAudience, { query: { audience: 'list', listIds: `${socios.id},${amigos.id}` }, method: 'GET' })).data.count;
    ok('la vista previa cuenta una vez a quien está en dos listados', cuenta === esperado.length, String(cuenta));
    const camp = (await run(em.createCampaign, { body: { name: 'Sólo socios', subject: 'Hola', content: '<p>Hola</p>', audience: 'list', listIds: [socios.id, amigos.id] } })).data;
    const todosA = (await run(em.previewAudience, { query: { audience: 'all' }, method: 'GET' })).data;
    const todosB = (await run(em.previewAudience, { user: uB, query: { audience: 'all', clubId: A }, method: 'GET' })).data;
    ok('la audiencia dice de qué sitio es', todosA.siteName === 'Sitio A' && todosB.siteName === 'Sitio B', [todosA.siteName, todosB.siteName]);
    const correosA = new Set((await prisma.crmContact.findMany({ where: { clubId: A } })).map((x) => x.email));
    ok('«Todos los contactos» son sólo los del sitio', todosA.recipients.length > 0 && todosA.recipients.length === Math.min(200, todosA.count) && todosA.recipients.every((x) => correosA.has(x.email)), todosA.count);
    const correosB = new Set((await prisma.crmContact.findMany({ where: { clubId: B } })).map((x) => x.email));
    ok('otro sitio no ve los de A aunque lo pida', todosB.count <= correosB.size && todosB.recipients.every((x) => correosB.has(x.email)), todosB);
    ok('el sitio B no puede apuntar al listado de A', (await run(em.previewAudience, { user: uB, query: { audience: 'list', listIds: socios.id }, method: 'GET' })).data.count === 0);
    const envio = await run(em.sendCampaign, { params: { id: camp.id } });
    const to = sent.map((s) => String([].concat(s.to)[0]).toLowerCase()).sort();
    ok('llega a los suscritos del listado: ni bajas, ni pendientes, ni la segunda ficha de una baja', to.join() === esperado.join(), { to, r: envio.data });
    ok('el listado muestra su última campaña', !!(await lists(uA)).find((l) => l.id === socios.id).lastCampaignAt);

    console.log('\n6. Eliminar y preferencias');
    await prisma.emailCampaign.create({ data: { clubId: A, name: 'Programada', subject: 's', content: 'c', audience: 'list', listIds: [amigos.id], status: 'scheduled', scheduledAt: new Date(Date.now() + 9e6) } });
    ok('un listado con campaña programada no se elimina', (await run(c.deleteList, { params: { id: amigos.id }, method: 'DELETE' })).status === 409);
    const antes = (await page(uA)).total;
    ok('eliminar el listado conserva los contactos', (await run(c.deleteList, { params: { id: socios.id }, method: 'DELETE' })).status === 200 && (await page(uA)).total === antes);
    const baja = de('baja@x.org');
    ok('eliminar a quien se dio de baja lo archiva (la baja no se pierde)', (await run(c.deleteContact, { params: { contactId: baja.id }, method: 'DELETE' })).data.archived === 1);
    await run(c.setSubscription, { params: { contactId: baja.id }, body: { subscribed: true, confirmed: true } });
    ok('volver a suscribir vale para todas las fichas de ese correo', (await run(em.previewAudience, { query: { audience: 'all' }, method: 'GET' })).data.count === 6);
    await run(c.setSubscription, { params: { contactId: baja.id }, body: { subscribed: false } });
    await prisma.crmContact.delete({ where: { id: doble.id } });
    await imp([{ email: 'baja@x.org' }], { listIds: [] });
    ok('reimportarlo lo recupera, todavía de baja', (await page(uA, { status: 'unsubscribed', search: 'baja@' })).contacts.some((x) => x.id === baja.id));
    ok('volver a suscribir exige confirmarlo', (await run(c.setSubscription, { params: { contactId: baja.id }, body: { subscribed: true } })).status === 400);
    const html = (await run(prefs.getPreferencesPage, { query: { cid: ana.data.id }, method: 'GET' })).data;
    ok('los listados internos no salen en la página pública de preferencias', !html.includes('Amigos') && !html.includes('Junta'));
    await run(c.updateList, { params: { id: amigos.id }, body: { name: 'Amigos', visibleInPreferences: true }, method: 'PUT' });
    ok('el que se marca visible sí sale', (await run(prefs.getPreferencesPage, { query: { cid: ana.data.id }, method: 'GET' })).data.includes('Amigos'));
} catch (e) { bad++; console.error(e); }
console.log(`\n${good} en verde, ${bad} en rojo`);
process.exit(bad ? 1 : 0);
