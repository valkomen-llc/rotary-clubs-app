// INTEGRACIÓN del reenvío a quienes recibieron el enlace dañado (v4.1476).
// Sólo Postgres LOCAL y proveedor simulado: ningún correo real sale.
//   DATABASE_URL=postgresql://…@localhost/… npm run test:email:link-repair:db
import crypto from 'node:crypto';
const url = process.env.DATABASE_URL || '';
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) { console.error('✗ Sólo corre contra una base LOCAL.'); process.exit(2); }
const [CENTRAL, A, B] = [0, 0, 0].map(() => crypto.randomUUID());
process.env.EMAIL_MARKETING_CENTRAL_CLUB_ID = CENTRAL;
process.env.RESEND_API_KEY = 'prueba';
const BAD = 'https://rotary-clubs-website-x1-valkomen.vercel.app'; const GOOD = 'https://app.clubplatform.org';
const sent = []; const reads = []; const stored = new Map(); let readStatus = 200; let flaky = 1;
const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, o = {}) => {
    const u = String(input?.url || input);
    if (u.endsWith('/emails') && o.method === 'POST') { sent.push(JSON.parse(o.body)); return reply(200, { id: `n${sent.length}` }); }
    const id = /\/emails\/([^/?]+)$/.exec(u)?.[1];
    if (id) {
        reads.push(id);
        if (readStatus !== 200) return reply(readStatus, { message: 'x' });
        if (flaky-- > 0) return reply(429, {});
        return stored.has(id) ? reply(200, { id, html: stored.get(id) }) : reply(404, {});
    }
    throw new Error(`Red inesperada: ${u}`);
};
const { default: prisma } = await import('../server/lib/prisma.js');
const { default: db } = await import('../server/lib/db.js');
const rc = await import('../server/controllers/emailRecipientsController.js');
const em = await import('../server/controllers/emailMarketingController.js');
const { linkStateOf, repairIdOf, withNotice } = await import('../server/lib/emailLinkRepair.js');
let good = 0; let bad = 0;
const ok = (n, c, x = '') => { if (c) { good++; console.log(`  ✓ ${n}`); } else { bad++; console.log(`  ✗ ${n} ${JSON.stringify(x)}`); } };
const uA = { id: crypto.randomUUID(), role: 'club_admin', clubId: A }; const uB = { ...uA, clubId: B };
const run = async (h, id, { user = uA, body = {} } = {}) => {
    const out = { status: 200 };
    const r = { status(s) { out.status = s; return r; }, json(p) { out.data = p; return r; } };
    await h({ user, body, query: {}, params: { id }, headers: { host: 'x.vercel.app' }, method: 'POST', protocol: 'https', get: () => 'x.vercel.app' }, r);
    return out;
};
const T0 = Date.parse('2026-12-23T15:00:00Z');
// [nombre, segundo en que se reclamó, enlace, extras]
const seed = async (campId, people, { at = T0 } = {}) => {
    await prisma.emailCampaign.create({ data: { id: campId, clubId: A, name: 'Carrera', subject: 'Corre', content: '<p><a href="https://run.org/x">Ir</a></p>', design: JSON.stringify({ settings: {}, blocks: [{ id: 'b', type: 'text', text: 'Hola' }], _template: { id: 't' } }), audience: 'all', status: 'sent', sentAt: new Date(at) } });
    for (const [name, sec, base, x = {}] of people) {
        const email = `${name}@x.org`; const rid = crypto.randomUUID(); const when = new Date(at + sec * 1000);
        const c = await prisma.crmContact.findFirst({ where: { clubId: A, email } }) || await prisma.crmContact.create({ data: { clubId: A, name, email, phone: `p-${name}`, status: x.status || 'subscribed', optedOutAt: x.out ? new Date() : null } });
        await prisma.emailCampaignRecipient.create({ data: { id: rid, campaignId: campId, clubId: A, contactId: x.gone ? 'borrado' : c.id, email, status: x.failed ? 'failed' : 'sent', openedAt: x.opened ? when : null, createdAt: new Date(at) } });
        await db.query(`INSERT INTO "EmailSendDelivery" (rid,"clubId","campaignId",provider,mode,"providerMessageId","claimedAt","acceptedAt","bouncedAt") VALUES ($1,$2,$3,'platform','delegated',$4,$5,$5,$6)`,
            [rid, A, campId, x.noId ? null : `${campId}-${name}`, when, x.bounced ? when : null]);
        if (base) stored.set(`${campId}-${name}`, `<a href="${base}/api/public/em/c/${rid}?u=https%3A%2F%2Frun.org">Ir</a><img src="${base}/api/public/em/o/${rid}">`);
    }
};
try {
    await prisma.club.createMany({ data: [{ id: CENTRAL, name: 'Central' }, { id: A, name: 'Sitio A' }, { id: B, name: 'Sitio B' }] });
    const { ensureEmailProviderSchema } = await import('../server/lib/emailProviderStore.js');
    await ensureEmailProviderSchema();
    await db.query(`INSERT INTO "EmailSiteProvider" ("clubId", status, delegated) VALUES ($1,'unconfigured',TRUE) ON CONFLICT ("clubId") DO UPDATE SET delegated = TRUE`, [A]);

    console.log('\n1. Quién recibió el enlace dañado');
    ok('se reconoce por el enlace', linkStateOf(`<a href="${BAD}/api/public/em/c/1">`) === 'internal' && linkStateOf(`<a href="${GOOD}/api/public/unsubscribe?cid=1">`) === 'public' && linkStateOf('<p>x</p>') === 'unknown');
    await seed('c1', [
        ['ana', 0, GOOD], ['beto', 10, BAD], ['caro', 90, BAD], ['dani', 95, GOOD], ['eva', 100, BAD, { opened: true }],
        ['fito', 110, BAD, { out: true }], ['gabi', 120, BAD, { failed: true }], ['hugo', 125, BAD, { bounced: true }], ['ines', 130, null], ['juan', 5, null], ['kike', 140, BAD, { gone: true }],
    ]);
    let s = (await run(rc.getLinkRepair, 'c1')).data;
    ok('antes de leer: ofrece revisar y no consulta al proveedor', s.applicable && s.unread === 8 && reads.length === 0 && !('contactIds' in s), s);
    ok('otro sitio no la ve', (await run(rc.getLinkRepair, 'c1', { user: uB })).status === 404 && (await run(rc.createLinkRepair, 'c1', { user: uB })).status === 404);
    s = (await run(rc.checkLinkRepair, 'c1')).data;
    ok('lee cada correo y reintenta el que el proveedor frenó', s.unread === 0 && !s.stopped && reads.length === 9, { s, n: reads.length });
    // beto (salió por la cola en el primer tramo), caro, fito, kike por lectura; ines por la hora.
    ok('afectados exactos: también quien salió por la cola al principio', s.affected === 5 && s.estimated === 1, s);
    ok('recibirán sólo los contactables', s.willReceive === 3, s);
    ok('analizar no envía nada', sent.length === 0);
    const before = reads.length; await run(rc.checkLinkRepair, 'c1');
    ok('no vuelve a leer lo ya leído', reads.length === before);

    console.log('\n2. La corrección');
    const mk = await run(rc.createLinkRepair, 'c1', { body: { subject: 'Enlace corregido', notice: 'Aviso <b>\nlisto' } });
    const id = repairIdOf('c1');
    const c = await prisma.emailCampaign.findUnique({ where: { id } });
    ok('queda en borrador, sólo para ellos', mk.data.recipients === 3 && c.status === 'draft' && c.audience === 'list' && sent.length === 0, mk);
    ok('el aviso va arriba, escapado, y el resto igual', c.content.includes('Aviso &lt;b&gt;<br>listo') && c.content.endsWith('<p><a href="https://run.org/x">Ir</a></p>'), c.content);
    const d = JSON.parse(c.design);
    ok('también en el editor visual, sin perder la plantilla', d.blocks.length === 2 && d.blocks[0].text.startsWith('Aviso') && d._template.id === 't');
    const list = await prisma.crmList.findUnique({ where: { id }, include: { members: true } });
    ok('el listado es interno', list.members.length === 3 && JSON.parse(list.metadata).prefsHidden === true);
    await run(rc.createLinkRepair, 'c1', { body: { subject: 'Otro asunto' } });
    ok('repetir actualiza el borrador, no crea otro', (await prisma.emailCampaign.count({ where: { clubId: A } })) === 2 && (await prisma.emailCampaign.findUnique({ where: { id } })).subject === 'Otro asunto');
    // Se da de baja entre preparar y enviar.
    await prisma.crmContact.updateMany({ where: { clubId: A, email: 'ines@x.org' }, data: { optedOutAt: new Date() } });
    const sends = await Promise.all([run(em.sendCampaign, id), run(em.sendCampaign, id)]);
    ok('dos clics a la vez: cada persona recibe uno', sent.map((m) => [m.to].flat()[0]).sort().join() === 'beto@x.org,caro@x.org', { sent: sent.map((m) => m.to), sends });
    ok('y con enlaces públicos', sent.every((m) => m.html.includes(`${GOOD}/api/public/em/c/`) && !m.html.includes('vercel.app')));
    const again = await run(rc.createLinkRepair, 'c1');
    ok('una vez enviada no se repite', again.status === 409 && again.data.existing.status === 'sent' && (await run(rc.getLinkRepair, 'c1')).data.existing.status === 'sent', again);
    ok('la corrección no ofrece otra corrección', (await run(rc.getLinkRepair, id)).data.applicable === false);

    console.log('\n3. Cuando no se puede leer');
    await seed('c2', [['lola', 0, GOOD], ['mia', 39, GOOD], ['nico', 60, BAD], ['omar', 300, BAD]]);
    readStatus = 401;
    s = (await run(rc.checkLinkRepair, 'c2')).data;
    ok('se estima por la hora y lo dice', s.affected === 2 && s.estimated === 2 && /sólo envío/.test(s.stopped), s);
    await seed('c3', [['pepe', 0, GOOD], ['quin', 300, GOOD]], { at: Date.parse('2026-12-24T15:00:00Z') });
    ok('una campaña posterior al arreglo no muestra nada', (await run(rc.getLinkRepair, 'c3')).data.applicable === false);
    ok('sin afectados no crea nada', (await run(rc.createLinkRepair, 'c3')).status === 409);
    ok('sin aviso el correo queda igual', withNotice({ content: 'x', design: null }, ' ').content === 'x');
} catch (e) { bad++; console.error(e); }
console.log(`\n${bad ? '✗' : '✅'} ${good} correctas, ${bad} con fallas`);
await prisma.$disconnect(); process.exit(bad ? 1 : 0);
