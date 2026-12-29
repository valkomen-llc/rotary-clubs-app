// ════════════════════════════════════════════════════════════════════
// test:crm:rotary-clubs — Clubes de My Rotary en el CRM (v4.1486)
//   Sin base: el criterio y el lector. Con
//   FAIR_E2E_DATABASE_URL=postgres://…@127.0.0.1/vacia: además, la base.
// ⚠️ ESCRIBE EN LA BASE QUE SE LE DÉ: exige una URL a localhost. Sin red.
// ════════════════════════════════════════════════════════════════════
import { execSync } from 'node:child_process';
const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
let good = 0; let bad = 0;
const ok = (cond, name, x) => { if (cond) { good++; console.log(`  ✓ ${name}`); } else { bad++; console.log(`  ✗ ${name} ${JSON.stringify(x)}`); } };
const fails = async (p, status) => { try { await p; return false; } catch (e) { return e.status === status; } };

const S = await import(`${REPO}/server/lib/rotaryClubCardSpec.js`);
const R = await import(`${REPO}/server/lib/rotaryClubReader.js`);
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// La forma real de la respuesta, con datos inventados.
const org = (n, name, o = {}) => ({ wfRes: {
    id: U(n), name, type: o.type || 'Rotary Club', status: o.status || 'Active', riClubId: 90000 + n, charteredDate: '2010-04-16',
    phones: o.phone === null ? [] : [{ number: o.phone || `305-987-${7000 + n}`, areaCode: null, country: 'United States', isPrimary: true }],
    addresses: [{ country: 'United States', state: 'Florida', city: '', isPrimary: true }],
    emails: o.email === null ? [] : [{ email: 'secundario@demo.org', isPrimary: false }, { email: o.email || `club${n}@demo.org`, isPrimary: true }],
    websites: [{ webUrlCode: 'www.viejo.org', isPrimary: false }, { webUrlCode: `www.club${n}.org`, isPrimary: true }],
    officialLanguage: { language: 'English' }, district: { riDistrictId: o.district || 6990 },
    meetings: [{ name: 'Weekly', weekday: 'Tuesday', time: '18:30', language: 'English', comment: 'Nota\nIG: demo', type: 'Physical', locationNameOrDetail: 'Hotel Demo',
        latitude: o.lat ?? 25.76, longitude: o.lng ?? -80.19, onlineLocation: 'https://zoom.demo', detailForJoiningRemotely: 'Passcode: 12345',
        address: { lineOne: 'Calle 1', lineTwo: 'Piso 2', lineThree: '', city: o.city || 'Miami', postalCode: '33130', country: 'United States' } }],
    clubSponsoredBy: o.by || [], clubSponsorOf: o.of || [],
} });
const web = new Map();
const calls = [];
globalThis.fetch = async (u) => {
    calls.push(String(u));
    const r = web.get(new URL(String(u)).searchParams.get('id'));
    return new Response(typeof r === 'object' ? JSON.stringify(r) : '<html></html>', { status: typeof r === 'number' ? r : r ? 200 : 404 });
};

console.log('\n1. Enlaces y lectura');
const l = S.parseClubLinks(`https://my.rotary.org/es/domui/club/${U(1)}/details\n my.rotary.org/en/domui/club/${U(1).toUpperCase()}/details?x=1, https://otro.org/club/${U(2)}/details https://my.rotary.org.malo.com/club/${U(3)}/details`);
ok(l.uuids.length === 1 && l.ignored.length === 2, 'reconoce la ficha, sin repetir, y sólo la de my.rotary.org', l);
const pegados = S.parseClubLinks([1, 2, 3].map(n => `https://my.rotary.org/es/domui/club/${U(n)}/details`).join(''));
ok(pegados.uuids.length === 3 && !pegados.ignored.length, 'los enlaces pegados sin separación se leen todos', pegados);
web.set(U(1), org(1, 'Bahía Demo', { by: [{ parentClubId: U(2), type: 'Rotary Club', clubName: 'Cayo Demo', status: 'Active' }], of: [{ childClubId: U(9), type: 'Rotaract Club', clubName: 'Joven Demo', status: 'Terminated' }] }));
const c1 = await R.readFromMyRotary(U(1));
ok(c1.name === 'Bahía Demo' && c1.clubNumber === '90001' && c1.district === 6990 && c1.foundedYear === 2010 && c1.state === 'Florida' && c1.city === 'Miami' && c1.language === 'English', 'trae los datos del club', c1);
ok(c1.phone === '+13059877001' && c1.website === 'https://www.club1.org' && c1.email === 'club1@demo.org', 'teléfono con indicativo, sitio y correo principales');
ok(c1.meetings[0].weekday === 'Martes' && c1.meetings[0].address === 'Calle 1, Piso 2' && c1.meetings[0].notes.includes('IG: demo'), 'reunión completa');
ok(!/zoom|Passcode|secundario|viejo/.test(JSON.stringify(c1)), 'no guarda lo que la ficha no muestra (acceso virtual, correos secundarios)');
ok(c1.sponsoredBy[0].uuid === U(2) && c1.sponsorOf[0].status === 'terminated' && c1.sponsorOf[0].type === 'rotaract', 'patrocinios con su estado');
web.set(U(8), 403);
ok(await fails(R.readFromMyRotary(U(8)), 503) && await fails(R.readFromMyRotary(U(7)), 404) && await fails(R.readFromMyRotary('../x'), 400), 'bloqueada, inexistente o inválida: lo dice');
ok(R.normalizeClubPhone('4441 5555', 'Costa Rica') === '4441 5555' || R.normalizeClubPhone('2222 5555', 'Costa Rica') === '+50622225555', 'teléfono de otro país');
ok(R.normalizeClubPhone('305-987-7392', 'País raro') === '305-987-7392', 'sin país conocido no inventa el indicativo');

console.log('\n2. Capturas');
const img = 'data:image/jpeg;base64,AAAA';
const seen = { name: 'Club Rotario Bahía Demo', clubNumber: '90001', district: '6990', country: 'United States', city: 'Miami', phone: '+1 305-987-7001', email: '' };
let cap = await R.readFromCapture([img], { ask: async () => ({ ...seen, link: `my.rotary.org/es/domui/club/${U(1)}/details` }) });
ok(cap.verified && cap.uuid === U(1) && cap.card.email === 'club1@demo.org', 'si el enlace se lee y es ESE club, manda la ficha en vivo');
cap = await R.readFromCapture([img], { ask: async () => ({ ...seen, clubNumber: '55555', link: `my.rotary.org/es/domui/club/${U(1)}/details` }) });
ok(!cap.verified && cap.uuid === null && cap.card.name === 'Bahía Demo', 'un enlace mal leído (otro club) se descarta');
let turn = 0;
cap = await R.readFromCapture([img, img], { ask: async () => (turn++ ? { email: 'x@demo.org', meetings: [{ name: 'M' }] } : { ...seen, meetings: [] }) });
ok(cap.card.email === 'x@demo.org' && cap.card.meetings.length === 1 && cap.card.district === 6990, 'dos capturas se completan');
ok(await fails(R.readFromCapture(['http://x/y.png'], { ask: async () => seen }), 400) && await fails(R.readFromCapture([img], { ask: async () => ({}) }), 422), 'rechaza lo que no es una captura de la ficha');

console.log('\n3. Filtros y cambios');
const far = S.shapeCard({ name: 'Lejos', district: 6890, country: 'United States', state: 'Florida', city: 'Tampa', meetings: [{ name: 'x', lat: 27.95, lng: -82.45 }] });
const near = S.shapeFilter({ near: { lat: 25.7, lng: -80.17, km: 30, label: 'Miami' } });
ok(S.matchesFilter(c1, near) && !S.matchesFilter(far, near), 'a 30 km entra lo vecino y no lo lejano');
ok(S.matchesFilter(c1, { cities: ['MIAMI'], districts: ['6990'] }) && !S.matchesFilter(far, { states: ['Florida'], districts: ['6990'] }), 'entre criterios se cumplen todos');
ok(S.isEmptyFilter(S.shapeFilter({ cities: [], near: { lat: 0, lng: 0, km: 5 }, otro: ['x'] })), 'un filtro sin criterios queda vacío');
ok(S.diffCards(c1, { ...c1, email: '' }, { partial: true }).length === 0 && S.diffCards(c1, { ...c1, email: '' }).length === 1, 'lo que una captura no muestra no es un cambio');
ok(S.periodOf('2026-06-30T12:00:00Z') === '2025–2026' && S.periodOf('2026-07-01T00:00:00Z') === '2026–2027', 'el período cambia el 1 de julio');

const URL_DB = process.env.FAIR_E2E_DATABASE_URL || '';
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(URL_DB)) {
    console.log(`\n${good} ✅ · ${bad} ❌ (sin FAIR_E2E_DATABASE_URL local: se omite la base)`);
    process.exit(bad ? 1 : 0);
}
process.env.DATABASE_URL = URL_DB;
const { default: db } = await import(`${REPO}/server/lib/db.js`);
await db.query(execSync(`npx prisma migrate diff --from-empty --to-schema-datamodel ${REPO}/server/prisma/schema.prisma --script`, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const C = await import(`${REPO}/server/controllers/crm/rotary-clubs.controller.js`);
const lists = await import(`${REPO}/server/controllers/crm/lists.controller.js`);
const cat = await import(`${REPO}/server/lib/clubCatalog.js`);
const live = await import(`${REPO}/server/lib/rotaryClubs.js`);
const smart = await import(`${REPO}/server/lib/crmSmartLists.js`);
const CLUB = 'club-crm';
const run = async (h, { user = { id: 'u1', role: 'administrator', name: 'Admin', clubId: CLUB }, body = {}, params = {} } = {}) => {
    const out = { status: 200 };
    const r = { headersSent: false, status(s) { out.status = s; return r; }, json(d) { out.data = d; r.headersSent = true; return r; } };
    let passed = false;
    await h({ user, body, query: {}, params, headers: {}, get: () => 'app.test' }, r, () => { passed = true; });
    return { ...out, passed };
};
const link = (n) => `https://my.rotary.org/es/domui/club/${U(n)}/details`;
const add = async (n, edit = {}) => { const p = (await run(C.readRotaryLink, { body: { link: link(n) } })).data; return run(C.saveRotaryClub, { body: { data: { ...p.data, ...edit }, read: p.data, uuid: p.uuid, source: 'link' } }); };
const contact = async (listId) => (await db.query(`SELECT c.* FROM "WhatsAppListMember" m JOIN "WhatsAppContact" c ON c.id = m."contactId" WHERE m."listId" = $1 ORDER BY c.name`, [listId])).rows;

try {
    await db.query(`INSERT INTO "Club" (id, name, "updatedAt") VALUES ($1,'Origen',NOW())`, [CLUB]);
    console.log('\n4. Importar');
    ok(!(await run(C.platformAdminOnly, { user: { role: 'club_admin' } })).passed && (await run(C.platformAdminOnly)).passed, 'sólo la administración de la plataforma');
    const before = JSON.stringify(live.DISTRICT_CATALOG.map(d => d.value));
    const a = await add(1);
    ok(a.status === 201 && a.data.card.external && a.data.card.url === link(1) && !a.data.card.needsCheck, 'se guarda con su enlace y queda verificado', a);
    const A = a.data.card.id;
    const row = await cat.clubRow(a.data.card.profileId);
    ok(row.catalogStatus === 'externo' && row.status === 'draft' && row.rotaryInternationalId === '90001', 'entra al catálogo como externo, sin publicar', row);
    ok(JSON.stringify(live.DISTRICT_CATALOG.map(d => d.value)) === before && (await cat.searchForForms({ q: 'Bahía' })).length === 0 && !(await cat.catalogDistricts()).some(d => d.number === 6990), 'no aparece en formularios ni agrega su distrito');
    const again = await run(C.readRotaryLink, { body: { link: link(1) } });
    ok(again.data.existing?.id === A && again.data.changes.length === 0 && (await add(1)).data.created === false && (await run(C.getRotaryClubs)).data.clubs.length === 1, 'repetirlo no lo duplica');
    const own = (await cat.allCatalogRows()).find(r => r.districtNumber === 4281);
    web.set(U(5), org(5, own.shortName, { district: 4281, city: 'Bogotá', lat: 4.65, lng: -74.05 }));
    const o = await add(5);
    const ownAfter = await cat.clubRow(own.id);
    ok(o.data.card.profileId === own.id && !o.data.card.external && ownAfter.catalogStatus === 'activo' && ownAfter.officialName === own.officialName && ownAfter.rotaryInternationalId === '90005', 'un club que ya estaba en el catálogo se reconoce y no cambia', ownAfter);

    console.log('\n5. Listas por ubicación');
    web.set(U(2), org(2, 'Cayo Demo', { city: 'Key Demo', lat: 25.69, lng: -80.16, phone: '305-987-7001' })); // mismo teléfono que el 1
    web.set(U(3), org(3, 'Tampa Demo', { city: 'Tampa', lat: 27.95, lng: -82.45, district: 6890 }));
    web.set(U(4), org(4, 'Sin Contacto Demo', { email: null, phone: null }));
    await add(2); await add(3); await add(4);
    await db.query(`INSERT INTO "WhatsAppContact" (id,"clubId",name,email,phone,status,tags,"updatedAt") VALUES ('p3',$1,'Persona Tampa','club3@demo.org',NULL,'unsubscribed','{}',NOW())`, [CLUB]).catch(async () => {
        await db.query(`ALTER TABLE "WhatsAppContact" ALTER COLUMN phone DROP NOT NULL`);
        await db.query(`INSERT INTO "WhatsAppContact" (id,"clubId",name,email,status,tags,"updatedAt") VALUES ('p3',$1,'Persona Tampa','club3@demo.org','unsubscribed','{}',NOW())`, [CLUB]);
    });
    ok((await run(lists.createList, { body: { name: 'x', smart: { kind: 'rotary_clubs', filter: {} } } })).status === 400, 'sin criterio no hay lista');
    ok((await run(lists.createList, { user: { role: 'club_admin', clubId: CLUB }, body: { name: 'x', smart: { kind: 'rotary_clubs', filter: { states: ['Florida'] } } } })).status === 403, 'un club no la crea');
    const fl = (await run(lists.createList, { body: { name: 'Florida', smart: { kind: 'rotary_clubs', filter: { states: ['Florida'], districts: ['6990', '6890'] } } } })).data;
    let m = await contact(fl.id);
    ok(fl.smart.stats.clubs === 4 && fl.smart.stats.unreachable === 1 && m.length === 2, 'reúne los clubes; el que no tiene contacto se cuenta aparte', { s: fl.smart, m: m.map(x => x.name) });
    ok(m.find(x => x.id === 'p3')?.name === 'Persona Tampa' && m.find(x => x.id === 'p3').status === 'unsubscribed', 'quien ya estaba en el CRM se reutiliza sin cambios y sigue de baja');
    const mi = (await run(lists.createList, { body: { name: 'Miami 30', smart: { kind: 'rotary_clubs', filter: { near: { lat: 25.76, lng: -80.19, km: 30, label: 'Miami' } } } } })).data;
    ok(mi.smart.stats.clubs === 3 && /30 km de Miami/.test(mi.smart.criterionLabel), 'por cercanía incluye la ciudad vecina', mi.smart);
    web.set(U(6), org(6, 'Nuevo Demo', { city: 'Miami' })); await add(6);
    await smart.refreshSmartLists({ listIds: [mi.id] });
    ok((await contact(mi.id)).some(x => /Nuevo Demo/.test(x.name)), 'un club nuevo que cumple entra solo');

    console.log('\n6. Actualizar');
    let ck = await run(C.checkRotaryClub, { params: { id: A } });
    ok(ck.data.changes.length === 0, 'sin cambios lo dice');
    await run(C.editRotaryClub, { params: { id: A }, body: { data: { website: 'https://dominio-correcto.org' } } });
    await db.query(`UPDATE "RotaryClubCard" SET "verifiedPeriod" = '2020–2021' WHERE id = $1`, [A]);
    ok((await run(C.getRotaryClubs)).data.clubs.find(c => c.id === A).needsCheck, 'con otro período queda por verificar');
    web.set(U(1), org(1, 'Bahía Demo', { email: 'presidente.nuevo@demo.org', phone: '305-987-7999' }));
    ck = await run(C.checkRotaryClub, { params: { id: A } });
    const f = Object.fromEntries(ck.data.changes.map(c => [c.field, c]));
    ok(f.email.from === 'club1@demo.org' && f.email.to === 'presidente.nuevo@demo.org' && f.phone && f.website.locked && !f.email.locked, 'muestra antes y después, y distingue lo corregido a mano', ck.data.changes);
    ok((await run(C.getRotaryClub, { params: { id: A } })).data.card.data.email === 'club1@demo.org', 'comprobar no aplica nada');
    const ap = await run(C.applyRotaryClub, { params: { id: A }, body: { fields: ['email', 'phone'], fresh: ck.data.fresh, source: 'link' } });
    ok(ap.data.card.data.email === 'presidente.nuevo@demo.org' && ap.data.card.data.website === 'https://dominio-correcto.org' && !ap.data.card.needsCheck, 'aplica lo aprobado y respeta la corrección');
    const h = (await run(C.getRotaryClub, { params: { id: A } })).data.history;
    ok(h.map(x => x.action).join() === 'my_rotary_update,my_rotary_edit,my_rotary_import' && h[0].changes.some(c => c.from === 'club1@demo.org'), 'el correo anterior queda en el historial', h.map(x => x.action));
    ok((await cat.clubRow(a.data.card.profileId)).contactEmail === 'presidente.nuevo@demo.org', 'el catálogo del externo lo refleja');
    await smart.refreshSmartLists({ listIds: [mi.id] });
    m = await contact(mi.id);
    ok(m.some(x => x.email === 'presidente.nuevo@demo.org' && x.phone === '+13059877999') && !m.some(x => x.email === 'club1@demo.org') && m.some(x => /Cayo/.test(x.name)), 'el contacto de la lista toma el dato nuevo', m.map(x => [x.name, x.email, x.phone]));
    const n = (await db.query('SELECT count(*)::int n FROM "WhatsAppContact"')).rows[0].n;
    await smart.refreshSmartLists({}); await smart.refreshSmartLists({});
    ok((await db.query('SELECT count(*)::int n FROM "WhatsAppContact"')).rows[0].n === n, 'refrescar no duplica contactos');
    web.set(U(1), 403);
    ok((await run(C.checkRotaryClub, { params: { id: A } })).status === 503 && (await run(C.getRotaryClub, { params: { id: A } })).data.card.data.phone === '+13059877999', 'si My Rotary no responde, no se pierde nada');
    web.set(U(1), org(2, 'Otro'));
    ok((await run(C.checkRotaryClub, { params: { id: A } })).status === 409, 'la ficha de otro club no pisa ésta');

    console.log('\n7. Quitar');
    ok((await run(C.removeRotaryClub, { params: { id: A } })).data.ok && (await cat.clubRow(a.data.card.profileId)).status === 'archived', 'sale y el catálogo lo archiva');
    await smart.refreshSmartLists({ listIds: [mi.id] });
    ok(!(await contact(mi.id)).some(x => /Bahía/.test(x.name)), 'también sale de sus listas');
    await run(C.removeRotaryClub, { params: { id: o.data.card.id } });
    ok((await cat.clubRow(own.id)).catalogStatus === 'activo', 'un club propio del Distrito no se toca al quitarlo');
    web.set(U(1), org(1, 'Bahía Demo')); const back = await add(1);
    ok(back.data.card?.profileId === a.data.card.profileId && back.data.card.external, 'volver a agregarlo recupera el mismo club', back);
    ok(calls.every(u => u.startsWith('https://my-api.rotary.org/')), 'sólo consulta My Rotary');
} catch (e) { bad++; console.error(e); }
console.log(`\n${good} ✅ · ${bad} ❌`);
process.exit(bad ? 1 : 0);
