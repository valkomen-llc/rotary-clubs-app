// INTEGRACIÓN de la actividad por destinatario de una campaña (v4.1474).
// Sólo Postgres LOCAL y proveedor simulado.
//   DATABASE_URL=postgresql://…@localhost/… npm run test:email:recipients:db
import crypto from 'node:crypto';
const url = process.env.DATABASE_URL || '';
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) { console.error('✗ Sólo corre contra una base LOCAL.'); process.exit(2); }
const [CENTRAL, A, B] = [0, 0, 0].map(() => crypto.randomUUID());
process.env.EMAIL_MARKETING_CENTRAL_CLUB_ID = CENTRAL;
process.env.RESEND_API_KEY = 'prueba';
globalThis.fetch = async (u) => { throw new Error(`Red inesperada: ${u}`); };

const { default: prisma } = await import('../server/lib/prisma.js');
const { default: db } = await import('../server/lib/db.js');
const rc = await import('../server/controllers/emailRecipientsController.js');
const em = await import('../server/controllers/emailMarketingController.js');
const act = await import('../server/lib/emailRecipientActivity.js');

let good = 0; let bad = 0;
const ok = (n, cond, x = '') => { if (cond) { good++; console.log(`  ✓ ${n}`); } else { bad++; console.log(`  ✗ ${n} ${JSON.stringify(x)}`); } };
const uA = { id: crypto.randomUUID(), role: 'club_admin', clubId: A };
const uB = { id: crypto.randomUUID(), role: 'club_admin', clubId: B };
const run = async (h, { user = uA, query = {}, params = {}, headers = {} } = {}) => {
    const out = { status: 200 };
    const r = { status(s) { out.status = s; return r; }, json(p) { out.data = p; return r; }, send(p) { out.data = p; return r; }, set() { return r; }, redirect(u) { out.to = u; return r; } };
    await h({ user, body: {}, query, params, headers, method: 'GET', protocol: 'https', get: () => 'app.test' }, r);
    return out;
};
const PHONE = { 'user-agent': 'Mozilla/5.0 (iPhone)' };
const open = (rid) => run(em.trackOpen, { params: { rid }, headers: PHONE });
const click = (rid, u) => run(em.trackClick, { params: { rid }, query: { u }, headers: PHONE });

try {
    await prisma.club.createMany({ data: [{ id: CENTRAL, name: 'Central' }, { id: A, name: 'Sitio A' }, { id: B, name: 'Sitio B' }] });
    const camp = await prisma.emailCampaign.create({ data: { clubId: A, name: 'C', subject: 'S', content: 'x', audience: 'all', status: 'sent', sentAt: new Date() } });
    const people = ['Ana Ruiz', 'Beto Paz', 'Caro Díaz', 'Dani Sol', 'Eva Luz'];
    const rid = {};
    for (const [i, full] of people.entries()) {
        const [name, lastName] = full.split(' ');
        const email = `${name.toLowerCase()}@x.org`;
        const c = await prisma.crmContact.create({ data: { clubId: A, name, lastName, email, phone: `p${i}`, status: 'subscribed' } });
        rid[name] = crypto.randomUUID();
        await prisma.emailCampaignRecipient.create({ data: { id: rid[name], campaignId: camp.id, clubId: A, contactId: c.id, email, status: name === 'Eva' ? 'failed' : 'sent' } });
    }
    await act.ensureRecipientActivitySchema();
    for (const [name, id] of Object.entries(rid)) {
        await db.query(`INSERT INTO "EmailSendDelivery" (rid, "clubId", "campaignId", provider, mode, "providerMessageId", "acceptedAt", error) VALUES ($1,$2,$3,'platform','delegated',$4,NOW(),$5)`,
            [id, A, camp.id, `m-${name}`, name === 'Eva' ? 'Buzón inexistente' : null]);
    }
    const get = async (query = {}, user = uA) => (await run(rc.getRecipients, { user, query, params: { id: camp.id } })).data;
    const names = (d) => d.recipients.map((r) => r.name.split(' ')[0]).join(',');

    console.log('\n1. Quién la recibió, la abrió y dónde hizo clic');
    // Un clic de ANTES de esta versión: contado, sin enlace por persona.
    await prisma.emailCampaignRecipient.update({ where: { id: rid.Caro }, data: { clickedAt: new Date(), openedAt: new Date(), clickCount: 1, openCount: 1 } });
    await open(rid.Ana); await open(rid.Ana); await open(rid.Beto);
    const go = await click(rid.Ana, 'https://run.org/inscripcion?a=1&amp;b=2');
    await click(rid.Ana, 'https://run.org/inscripcion?a=1&b=2'); await click(rid.Ana, 'https://run.org/mapa');
    await click(rid.Beto, 'https://app.test/api/public/unsubscribe?cid=secreto');
    ok('el clic redirige a la dirección real (sin «&amp;»)', go.to === 'https://run.org/inscripcion?a=1&b=2', go);
    let d = await get();
    ok('los cinco, primero quienes más clics hicieron', d.total === 5 && names(d).startsWith('Ana,'), names(d));
    ok('conteos coherentes', d.counts.opened === 3 && d.counts.clicked === 3 && d.counts.not_opened === 1 && d.counts.failed === 1, d.counts);
    const ana = d.recipients[0];
    ok('cada enlace con sus clics', ana.links.length === 2 && ana.links[0].url.endsWith('a=1&b=2') && ana.links[0].clicks === 2, ana.links);
    ok('el enlace de baja no guarda el identificador del contacto', d.links.some((l) => l.url === 'https://app.test/api/public/unsubscribe') && !JSON.stringify(d.links).includes('secreto'));
    ok('sin confirmación del proveedor nadie figura «entregado»', d.counts.delivered === 0 && d.recipients.find((r) => r.name === 'Dani Sol').state === 'sent');
    ok('el fallido dice por qué', d.recipients.find((r) => r.name === 'Eva Luz').error === 'Buzón inexistente');
    const caro = (await run(rc.getRecipient, { params: { id: camp.id, rid: rid.Caro } })).data;
    ok('lo anterior a esta versión se dice «sin detalle»', caro.undetailed.clicks === 1 && caro.events.length === 0, caro);
    const det = (await run(rc.getRecipient, { params: { id: camp.id, rid: rid.Ana } })).data;
    ok('el detalle trae la actividad en orden, con dispositivo', det.events.map((e) => e.kind).join() === 'open,open,click,click,click' && det.events[0].device === 'mobile', det.events);
    ok('las fechas no se corren de zona', Math.abs(new Date(det.recipient.openedAt) - Date.now()) < 60000, det.recipient.openedAt);

    console.log('\n2. Filtros, búsqueda y exportación');
    ok('hicieron clic', (await get({ filter: 'clicked' })).total === 3);
    ok('sin abrir', names(await get({ filter: 'not_opened' })) === 'Dani');
    ok('no lo recibieron', names(await get({ filter: 'failed' })) === 'Eva');
    ok('por enlace', names(await get({ link: 'https://run.org/mapa' })) === 'Ana');
    ok('por nombre y por correo', names(await get({ q: 'ana ruiz' })) === 'Ana' && names(await get({ q: 'BETO@' })) === 'Beto');
    ok('«%» se busca literal', (await get({ q: '%' })).total === 0);
    ok('un filtro inventado no rompe', (await get({ filter: "x'; DROP" })).total === 5);
    const p2 = await get({ pageSize: 2, page: 3 });
    ok('por páginas', p2.recipients.length === 1 && p2.total === 5, p2.recipients.length);
    ok('exportar respeta el filtro', (await run(rc.exportRecipients, { query: { filter: 'opened' }, params: { id: camp.id } })).data.recipients.length === 3);

    console.log('\n3. Entrega según el proveedor');
    const an = async () => (await run(em.getAnalytics, { params: { id: camp.id }, query: { tz: 'America/Bogota' } })).data;
    let a = await an();
    ok('sin confirmar: «entregados» es desconocido, no igual a enviados', a.funnel.sent === 4 && a.funnel.delivered === null, a.funnel);
    const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hour12: false, timeZone: 'America/Bogota' }).format(new Date())) % 24;
    ok('la hora de interacción es la de quien mira', a.hourly.filter((h) => h.opens).every((h) => Math.abs(h.hour - hour) <= 1), hour);
    const reply = (emails) => async () => ({ ok: true, status: 200, data: { data: emails.map((e) => ({ ...e, created_at: new Date().toISOString() })), has_more: false } });
    const r = await act.checkCampaignDelivery(camp, { get: reply([{ id: 'm-Ana', last_event: 'opened' }, { id: 'm-Beto', last_event: 'delivered' }, { id: 'm-Dani', last_event: 'bounced' }, { id: 'ajeno', last_event: 'delivered' }]) });
    ok('se consulta sólo lo aceptado y se guarda lo informado', r.available && r.checked === 4 && r.updated === 3, r);
    d = await get();
    ok('entregados, rebotados y sin confirmar', d.counts.delivered === 2 && d.counts.failed === 2 && d.counts.unconfirmed === 1, d.counts);
    ok('el rebotado se ve con su motivo', d.recipients.find((x) => x.name === 'Dani Sol').state === 'bounced' && /bounced/.test(d.recipients.find((x) => x.name === 'Dani Sol').error));
    a = await an();
    ok('la analítica cuenta lo confirmado', a.funnel.delivered === 2, a.funnel);
    const denied = await act.checkCampaignDelivery(camp, { get: async () => ({ ok: false, status: 401, data: {} }) });
    ok('una credencial de sólo envío se explica', !denied.available && /sólo envío/.test(denied.reason), denied);

    console.log('\n4. Cada sitio, lo suyo');
    for (const [n, h] of [['lista', rc.getRecipients], ['exportación', rc.exportRecipients], ['detalle', rc.getRecipient]]) {
        ok(`otro sitio no ve la ${n}`, (await run(h, { user: uB, params: { id: camp.id, rid: rid.Ana }, query: { clubId: A } })).status === 404);
    }
    ok('un destinatario de otra campaña → 404', (await run(rc.getRecipient, { params: { id: camp.id, rid: 'no-existe' } })).status === 404);

    console.log('\n5. Medir no rompe el correo');
    ok('un clic de un correo desconocido también redirige', (await click('no-existe', 'https://run.org/')).to === 'https://run.org/');
    for (let i = 0; i < act.MAX_EVENTS_PER_RECIPIENT + 5; i += 1) await act.recordRecipientActivity({ recipient: { id: 'tope', clubId: A, campaignId: 'z' }, kind: 'open' });
    ok('tope de registros por destinatario', (await db.query(`SELECT COUNT(*)::int n FROM "EmailRecipientActivity" WHERE rid = 'tope'`)).rows[0].n === act.MAX_EVENTS_PER_RECIPIENT);
} catch (e) { bad++; console.error(e); }
console.log(`\n${good} en verde, ${bad} en rojo`);
process.exit(bad ? 1 : 0);
