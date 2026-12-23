// Prueba de INTEGRACIÓN del Marketing por Correo Electrónico por sitio (v4.1442).
//
// Corre contra una base Postgres LOCAL y desechable (se niega a usar otra) y
// con la red SIMULADA: ningún correo real sale. Comprueba lo que una prueba
// estática no puede: que cada sitio envía con SU credencial, que la cola no
// duplica, que el cron conserva el sitio dueño y que el webhook de un sitio no
// toca los datos de otro.
//
//   DATABASE_URL=postgresql://…@localhost/… npm run test:email:tenancy
//
// Preparación de la base (una vez): `npx prisma db push` apuntando a ESA base.
import crypto from 'node:crypto';

const url = process.env.DATABASE_URL || '';
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
    console.error('✗ Esta prueba sólo corre contra una base LOCAL (localhost). DATABASE_URL no lo es: no se ejecuta.');
    process.exit(2);
}
process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
process.env.RESEND_API_KEY = 're_CENTRAL_KEY';
delete process.env.RESEND_WEBHOOK_SECRET;

const CENTRAL = crypto.randomUUID();
const A = crypto.randomUUID(); // Club Rotario Tuluá El Lago
const B = crypto.randomUUID(); // segundo sitio de prueba
const C = crypto.randomUUID(); // sitio sin proveedor
process.env.EMAIL_MARKETING_CENTRAL_CLUB_ID = CENTRAL;

// ── Red simulada ──────────────────────────────────────────────────────
const calls = [];
const badKeys = new Set();
let msgSeq = 0;
globalThis.fetch = async (input, opts = {}) => {
    const u = String(input);
    const auth = opts.headers?.Authorization || opts.headers?.authorization || '';
    const key = auth.replace(/^Bearer /, '');
    const body = opts.body ? JSON.parse(opts.body) : null;
    const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data, text: async () => JSON.stringify(data) });
    if (!u.startsWith('https://api.resend.com')) throw new Error(`Petición de red inesperada en la prueba: ${u}`);
    if (badKeys.has(key)) { calls.push({ u, key, body, rejected: true }); return reply(401, { name: 'validation_error', message: 'API key is invalid' }); }
    if (u.endsWith('/domains')) {
        const dom = { re_A_KEY: 'rotarytulua.org', re_B_KEY: 'sitiob.org', re_CENTRAL_KEY: 'clubplatform.org' }[key];
        return reply(200, { data: dom ? [{ name: dom, status: 'verified' }] : [] });
    }
    if (u.endsWith('/emails')) {
        const id = `msg_${++msgSeq}`;
        calls.push({ u, key, body, id, idem: opts.headers?.['Idempotency-Key'] });
        return reply(200, { id });
    }
    return reply(404, {});
};

const { default: prisma } = await import('../server/lib/prisma.js');
const { default: db } = await import('../server/lib/db.js');
const em = await import('../server/controllers/emailMarketingController.js');
const pc = await import('../server/controllers/emailProviderController.js');
const store = await import('../server/lib/emailProviderStore.js');

let passed = 0, failed = 0;
const ok = (name, cond, extra = '') => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { failed++; console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ''}`); }
};

const run = async (handler, { user, body = {}, query = {}, params = {}, headers = {}, rawBody } = {}) => {
    const res = { statusCode: 200, payload: undefined };
    const r = {
        status(c) { res.statusCode = c; return r; },
        json(p) { res.payload = p; return r; },
        send(p) { res.payload = p; return r; },
    };
    const req = { user, body, query, params, headers, rawBody, protocol: 'https', get: () => 'app.test.local' };
    await handler(req, r);
    return res;
};

// ── Datos ─────────────────────────────────────────────────────────────
await db.query(`DROP TABLE IF EXISTS "EmailSiteProvider", "EmailSiteProviderAudit", "EmailSendDelivery", "EmailProviderWebhookEvent"`);
await prisma.club.createMany({ data: [
    { id: CENTRAL, name: 'Sistema Central' },
    { id: A, name: 'Club Rotario Tuluá El Lago' },
    { id: B, name: 'Sitio de Prueba B' },
    { id: C, name: 'Sitio sin proveedor' },
] });
const mkContacts = async (clubId, tag, n, extra = []) => {
    const data = [];
    for (let i = 1; i <= n; i++) data.push({ clubId, name: `${tag} ${i}`, email: `${tag}${i}@example.test`, phone: `${tag}-${i}-${clubId.slice(0, 6)}`, status: 'active' });
    for (const e of extra) data.push({ clubId, phone: `${e.email}-${clubId.slice(0, 6)}`, status: 'active', ...e });
    await prisma.crmContact.createMany({ data });
};
await mkContacts(CENTRAL, 'central', 3);
await mkContacts(A, 'tulua', 4, [
    { name: 'Dado de baja', email: 'baja@example.test', optedOutAt: new Date() },
    { name: 'Repetido', email: 'TULUA1@example.test' },
    { name: 'Compartido', email: 'compartido@example.test' },
]);
await mkContacts(B, 'sitiob', 2, [{ name: 'Compartido', email: 'compartido@example.test' }]);
await mkContacts(C, 'sitioc', 2);

const admin = { id: null, role: 'administrator' };
const uA = { id: crypto.randomUUID(), role: 'club_admin', clubId: A };
const uB = { id: crypto.randomUUID(), role: 'club_admin', clubId: B };
const uC = { id: crypto.randomUUID(), role: 'club_admin', clubId: C };
const uHuerfano = { id: crypto.randomUUID(), role: 'club_admin' }; // token sin sitio

const newCampaign = async (user, name) => {
    const r = await run(em.createCampaign, { user, body: { name, subject: `Asunto ${name}`, content: `<p>Hola {{contact.first_name|default:"amigo"}}</p><a href="https://example.test/x">ver</a>` } });
    return r.payload;
};
const emailsOf = (key) => calls.filter((c) => c.u.endsWith('/emails') && c.key === key && !c.rejected);

try {
    console.log('\n1. Sitio sin proveedor: prepara, no envía');
    const st0 = await run(pc.getProvider, { user: uA });
    ok('el sitio nuevo no puede enviar y se dice por qué', st0.payload.canSend === false && st0.payload.code === 'PROVIDER_NOT_CONFIGURED');
    const campA1 = await newCampaign(uA, 'Tuluá 1');
    ok('puede crear (preparar) la campaña', !!campA1?.id && campA1.clubId === A);
    const send0 = await run(em.sendCampaign, { user: uA, params: { id: campA1.id } });
    ok('enviar sin proveedor → 409, sin tocar la red', send0.statusCode === 409 && calls.length === 0, `status ${send0.statusCode}`);
    ok('la campaña sigue en borrador', (await prisma.emailCampaign.findUnique({ where: { id: campA1.id } })).status === 'draft');
    const test0 = await run(em.sendTest, { user: uA, body: { to: 'x@example.test', subject: 's', content: 'c' } });
    ok('el correo de prueba de campaña tampoco usa el proveedor central', test0.statusCode === 409 && calls.length === 0);

    console.log('\n2. Cada sitio configura SU proveedor');
    const saveA = await run(pc.putProvider, { user: uA, body: { provider: 'resend', secret: 're_A_KEY', fromName: 'Rotary Tuluá El Lago', fromEmail: 'comunicaciones@rotarytulua.org', webhookSecret: `whsec_${Buffer.from('secreto-del-sitio-A').toString('base64')}` } });
    ok('guardar deja el proveedor «pendiente»', saveA.statusCode === 200 && saveA.payload.provider.status === 'pending' && saveA.payload.canSend === false);
    ok('la respuesta no trae la credencial', !JSON.stringify(saveA.payload).includes('re_A_KEY') && !JSON.stringify(saveA.payload).includes('whsec_'));
    const rawA = (await db.query(`SELECT "secretEnc", "webhookSecretEnc" FROM "EmailSiteProvider" WHERE "clubId" = $1`, [A])).rows[0];
    ok('en la base la credencial está CIFRADA', rawA.secretEnc.startsWith('v1:') && !rawA.secretEnc.includes('re_A_KEY') && rawA.webhookSecretEnc.startsWith('v1:'));
    const verA = await run(pc.verifyProvider, { user: uA });
    ok('verificar con el dominio autenticado → conectado', verA.payload.provider.status === 'connected' && verA.payload.canSend === true && verA.payload.mode === 'own');
    await run(pc.putProvider, { user: uB, body: { provider: 'resend', secret: 're_B_KEY', fromName: 'Sitio B', fromEmail: 'hola@sitiob.org' } });
    const verB = await run(pc.verifyProvider, { user: uB });
    ok('el segundo sitio conecta un proveedor DISTINTO', verB.payload.canSend === true);
    const wrongDomain = await run(pc.putProvider, { user: uC, body: { provider: 'resend', secret: 're_B_KEY', fromName: 'C', fromEmail: 'c@otrodominio.org' } });
    const verC = await run(pc.verifyProvider, { user: uC });
    ok('un dominio que no está en la cuenta → error, no envía', wrongDomain.statusCode === 200 && verC.payload.provider.status === 'error' && verC.payload.canSend === false);
    await run(pc.deleteProvider, { user: uC });
    const audit = await run(pc.getProviderAudit, { user: uA });
    ok('queda registro de actividad, sin credenciales', audit.payload.events.length >= 2 && !JSON.stringify(audit.payload).includes('re_A_KEY'));
    const badInput = await run(pc.putProvider, { user: uC, body: { provider: 'smtp', host: '127.0.0.1', port: 587, username: 'u', secret: 'p', fromName: 'C', fromEmail: 'c@c.org' } });
    ok('un SMTP hacia una IP interna se rechaza', badInput.statusCode === 400);

    console.log('\n3. Los envíos usan sólo la credencial del sitio dueño');
    calls.length = 0;
    const sendA = await run(em.sendCampaign, { user: uA, params: { id: campA1.id } });
    const sentA = emailsOf('re_A_KEY');
    ok('Tuluá envía a sus 5 contactos válidos (sin la baja ni el repetido)', sendA.statusCode === 200 && sendA.payload.sent === 5 && sentA.length === 5, `sent ${sendA.payload?.sent}, red ${sentA.length}`);
    ok('todas las peticiones llevan la clave de Tuluá y ninguna la central', calls.every((c) => c.key === 're_A_KEY'));
    ok('el remitente es el institucional del sitio', sentA.every((c) => c.body.from.includes('comunicaciones@rotarytulua.org')));
    ok('cada envío lleva su clave de idempotencia', sentA.every((c) => /^em-/.test(c.idem || '')));
    ok('nadie dado de baja recibió el correo', !sentA.some((c) => c.body.to.includes('baja@example.test')));
    const cA1 = await prisma.emailCampaign.findUnique({ where: { id: campA1.id } });
    ok('la campaña queda «enviada» con sus contadores', cA1.status === 'sent' && cA1.sentCount === 5 && cA1.totalRecipients === 5);
    const delA = (await db.query(`SELECT COUNT(*)::int n FROM "EmailSendDelivery" WHERE "clubId" = $1 AND "providerMessageId" IS NOT NULL AND mode = 'own'`, [A])).rows[0].n;
    ok('trazabilidad por destinatario (id del mensaje del proveedor)', delA === 5);

    calls.length = 0;
    const campB1 = await newCampaign(uB, 'B 1');
    const sendB = await run(em.sendCampaign, { user: uB, params: { id: campB1.id } });
    ok('el sitio B envía con SU clave y su remitente', sendB.payload.sent === 3 && calls.every((c) => c.key === 're_B_KEY' && c.body.from.includes('hola@sitiob.org')));

    calls.length = 0;
    const campCen = await newCampaign(admin, 'Central 1');
    ok('la campaña del administrador central pertenece al sitio central', campCen.clubId === CENTRAL);
    const sendCen = await run(em.sendCampaign, { user: admin, params: { id: campCen.id } });
    ok('el central sigue enviando con su configuración de siempre', sendCen.payload.sent === 3 && calls.every((c) => c.key === 're_CENTRAL_KEY'));

    console.log('\n4. Aislamiento entre sitios');
    const listA = await run(em.listCampaigns, { user: uA });
    const listB = await run(em.listCampaigns, { user: uB });
    ok('cada sitio lista sólo sus campañas', listA.payload.every((c) => c.clubId === A) && listB.payload.every((c) => c.clubId === B) && listA.payload.length === 1);
    const spoof = await run(em.listCampaigns, { user: uB, query: { clubId: A }, headers: { 'x-club-id': A } });
    ok('pedir otro sitio por query o cabecera no cambia el alcance', spoof.payload.every((c) => c.clubId === B));
    for (const [name, h] of [['ver', em.getCampaign], ['editar', em.updateCampaign], ['enviar', em.sendCampaign], ['reporte', em.getReport], ['duplicar', em.duplicateCampaign], ['eliminar', em.deleteCampaign], ['cancelar', em.cancelCampaign], ['programar', em.scheduleCampaign]]) {
        const r = await run(h, { user: uB, params: { id: campA1.id }, body: { name: 'x', scheduledAt: new Date(Date.now() + 3600e3).toISOString() } });
        ok(`el sitio B no puede ${name} una campaña de Tuluá (404)`, r.statusCode === 404, `status ${r.statusCode}`);
    }
    ok('la campaña de Tuluá sigue intacta', (await prisma.emailCampaign.findUnique({ where: { id: campA1.id } }))?.name === 'Tuluá 1');
    const orphan = await run(em.listCampaigns, { user: uHuerfano });
    ok('una sesión de sitio SIN sitio no cae al sistema central', Array.isArray(orphan.payload) && orphan.payload.length === 0);
    const orphanProv = await run(pc.getProvider, { user: uHuerfano });
    ok('…ni puede ver el proveedor central', orphanProv.statusCode === 400);
    const statsA = await run(em.getStats, { user: uA });
    const statsB = await run(em.getStats, { user: uB });
    ok('las métricas son de cada sitio', statsA.payload.emailsSent === 5 && statsB.payload.emailsSent === 3);
    const sitesDenied = await run(pc.listSitesStatus, { user: uA });
    const delegDenied = await run(pc.setSiteDelegation, { user: uA, params: { clubId: A }, body: { enabled: true } });
    ok('un sitio no accede a la supervisión central ni se auto-delega', sitesDenied.statusCode === 403 && delegDenied.statusCode === 403);
    const provB = await run(pc.getProvider, { user: uB, query: { clubId: A } });
    ok('el proveedor que ve cada sitio es el suyo', provB.payload.provider.fromEmail === 'hola@sitiob.org');

    console.log('\n5. Idempotencia: dos clics no son dos envíos');
    calls.length = 0;
    const campA2 = await newCampaign(uA, 'Tuluá 2');
    const [r1, r2] = await Promise.all([
        run(em.sendCampaign, { user: uA, params: { id: campA2.id } }),
        run(em.sendCampaign, { user: uA, params: { id: campA2.id } }),
    ]);
    const tos = emailsOf('re_A_KEY').map((c) => c.body.to[0]);
    ok('exactamente un correo por destinatario', tos.length === 5 && new Set(tos).size === 5, `${tos.length} envíos`);
    ok('el segundo intento se rechaza', [r1.statusCode, r2.statusCode].sort().join() === '200,409' || [r1.statusCode, r2.statusCode].sort().join() === '200,400');
    const again = await run(em.sendCampaign, { user: uA, params: { id: campA2.id } });
    ok('una campaña ya enviada no se reenvía', again.statusCode === 400 && emailsOf('re_A_KEY').length === 5);

    console.log('\n6. Cron: el sitio dueño viaja con la tarea');
    calls.length = 0;
    const past = new Date(Date.now() - 60000);
    const campA3 = await newCampaign(uA, 'Tuluá programada');
    const campB2 = await newCampaign(uB, 'B programada');
    const campC1 = await newCampaign(uC, 'C programada');
    await prisma.emailCampaign.updateMany({ where: { id: { in: [campA3.id, campB2.id, campC1.id] } }, data: { status: 'scheduled', scheduledAt: past } });
    badKeys.add('re_B_KEY'); // el proveedor del sitio B deja de aceptar su credencial
    const sched = await em.processScheduledCampaigns({ baseUrl: 'https://app.test.local' });
    ok('las programadas se encolan sin enviar dentro del cron de programación', sched.processed === 2 && sched.waiting === 1 && emailsOf('re_A_KEY').length === 0, JSON.stringify(sched));
    const queuedA = (await db.query(`SELECT COUNT(*)::int n FROM "EmailCampaignRecipient" WHERE "campaignId" = $1 AND status = 'queued' AND "clubId" = $2`, [campA3.id, A])).rows[0].n;
    ok('cada fila de la cola lleva su sitio', queuedA === 5);
    const q = await em.processEmailQueue({ baseUrl: 'https://rotary-clubs-website-abc-valkomen.vercel.app', budgetMs: 30000 });
    ok('la cola envía la de Tuluá con la clave de Tuluá', emailsOf('re_A_KEY').length === 5 && (await prisma.emailCampaign.findUnique({ where: { id: campA3.id } })).status === 'sent', JSON.stringify(q));
    // v4.1475 — el cron entra por la dirección interna del despliegue: ningún
    // enlace, píxel ni baja puede salir con ella (pide iniciar sesión en Vercel).
    const htmlA = calls.filter((c) => c.key === 're_A_KEY' && c.body?.html).map((c) => c.body.html);
    ok('los correos de la cola salen con enlaces públicos', htmlA.length === 5 && htmlA.every((h) => !h.includes('vercel.app') && h.includes('https://app.clubplatform.org/api/public/em/o/') && h.includes('https://app.clubplatform.org/api/public/unsubscribe?cid=')), htmlA[0]?.slice(0, 300));
    const cB2 = await prisma.emailCampaign.findUnique({ where: { id: campB2.id } });
    const provBrow = await store.getProviderRow(B);
    ok('el fallo del proveedor de B detiene SÓLO la campaña de B', cB2.status === 'failed' && provBrow.status === 'error' && q.paused === 1);
    ok('…sin usar la clave central como respaldo', emailsOf('re_CENTRAL_KEY').length === 0);
    const pendB = (await db.query(`SELECT COUNT(*)::int n FROM "EmailCampaignRecipient" WHERE "campaignId" = $1 AND status = 'queued'`, [campB2.id])).rows[0].n;
    ok('lo pendiente de B se conserva para reanudar', pendB === 3);
    const cC1 = await prisma.emailCampaign.findUnique({ where: { id: campC1.id } });
    ok('la programada de un sitio sin proveedor queda en espera, no fallida', cC1.status === 'scheduled');
    const sendBblocked = await run(em.sendCampaign, { user: uB, params: { id: campB2.id } });
    ok('B no puede reintentar hasta corregir su proveedor', sendBblocked.statusCode === 409);
    badKeys.delete('re_B_KEY');
    await run(pc.verifyProvider, { user: uB });
    calls.length = 0;
    const resumeB = await run(em.sendCampaign, { user: uB, params: { id: campB2.id } });
    ok('corregido el proveedor, B reanuda y envía con su clave', resumeB.payload.sent === 3 && calls.every((c) => c.key === 're_B_KEY'));

    console.log('\n7. Cancelar y recuperar');
    const campA4 = await newCampaign(uA, 'Tuluá a cancelar');
    await prisma.emailCampaign.update({ where: { id: campA4.id }, data: { status: 'scheduled', scheduledAt: past } });
    await em.processScheduledCampaigns({ baseUrl: 'https://app.test.local' });
    calls.length = 0;
    const cancelByB = await run(em.cancelCampaign, { user: uB, params: { id: campA4.id } });
    const cancel = await run(em.cancelCampaign, { user: uA, params: { id: campA4.id } });
    await em.processEmailQueue({ baseUrl: 'https://app.test.local', budgetMs: 5000 });
    ok('cancelar quita de la cola lo pendiente y nada sale', cancelByB.statusCode === 404 && cancel.payload.cancelled === 5 && calls.length === 0 && cancel.payload.campaign.status === 'draft');

    const campA5 = await newCampaign(uA, 'Tuluá interrumpida');
    await prisma.emailCampaign.update({ where: { id: campA5.id }, data: { status: 'sending', totalRecipients: 1 } });
    const rid = crypto.randomUUID();
    await prisma.emailCampaignRecipient.create({ data: { id: rid, campaignId: campA5.id, clubId: A, email: 'tulua1@example.test', status: 'sending' } });
    await db.query(`INSERT INTO "EmailSendDelivery" (rid, "clubId", "campaignId", "claimedAt") VALUES ($1, $2, $3, NOW() - INTERVAL '1 hour')`, [rid, A, campA5.id]);
    calls.length = 0;
    await em.processEmailQueue({ baseUrl: 'https://app.test.local', budgetMs: 5000 });
    const stale = await prisma.emailCampaignRecipient.findUnique({ where: { id: rid } });
    ok('un envío interrumpido se marca incierto y NO se repite', stale.status === 'failed' && calls.length === 0);

    console.log('\n8. Webhooks: firma, duplicados y alcance por sitio');
    const tokenA = (await db.query(`SELECT "webhookToken" FROM "EmailSiteProvider" WHERE "clubId" = $1`, [A])).rows[0].webhookToken;
    const secretA = `whsec_${Buffer.from('secreto-del-sitio-A').toString('base64')}`;
    const msgA = (await db.query(`SELECT "providerMessageId" m, rid FROM "EmailSendDelivery" WHERE "campaignId" = $1 LIMIT 1`, [campA1.id])).rows[0];
    const sign = (secret, id, ts, raw) => `v1,${crypto.createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64')).update(`${id}.${ts}.${raw}`).digest('base64')}`;
    const hook = async (token, secret, event, { id = `evt_${crypto.randomUUID()}`, tamper = false } = {}) => {
        const raw = JSON.stringify(event);
        const ts = String(Math.floor(Date.now() / 1000));
        return run(pc.handleSiteWebhook, {
            params: { token }, body: event, rawBody: Buffer.from(raw),
            headers: { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': tamper ? 'v1,AAAA' : sign(secret, id, ts, raw) },
        });
    };
    const delivered = { type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: msgA.m, to: ['tulua1@example.test'] } };
    const h1 = await hook(tokenA, secretA, delivered, { id: 'evt_fijo' });
    const rowDel = (await db.query(`SELECT "deliveredAt" FROM "EmailSendDelivery" WHERE rid = $1`, [msgA.rid])).rows[0];
    ok('un evento firmado marca la entrega del destinatario', h1.statusCode === 200 && !!rowDel.deliveredAt);
    const h2 = await hook(tokenA, secretA, delivered, { id: 'evt_fijo' });
    ok('el mismo evento repetido no se procesa dos veces', h2.payload.duplicate === true);
    const h3 = await hook(tokenA, secretA, delivered, { tamper: true });
    ok('una firma inválida se rechaza (401)', h3.statusCode === 401);
    const h4 = await hook('token-inexistente-1234567890', secretA, delivered);
    ok('un token desconocido no revela nada (404)', h4.statusCode === 404);
    const tokenB = (await db.query(`SELECT "webhookToken" FROM "EmailSiteProvider" WHERE "clubId" = $1`, [B])).rows[0].webhookToken;
    const h5 = await hook(tokenB, secretA, delivered);
    ok('el sitio B sin secreto propio no acepta eventos', h5.statusCode === 401);
    const secretB = `whsec_${Buffer.from('secreto-del-sitio-B').toString('base64')}`;
    await run(pc.putProvider, { user: uB, body: { provider: 'resend', fromName: 'Sitio B', fromEmail: 'hola@sitiob.org', webhookSecret: secretB } });
    ok('guardar sólo el secreto del webhook no desconecta el proveedor', (await store.getProviderRow(B)).status === 'connected');
    const msgA2 = (await db.query(`SELECT "providerMessageId" m, rid FROM "EmailSendDelivery" WHERE "campaignId" = $1 AND "deliveredAt" IS NULL LIMIT 1`, [campA1.id])).rows[0];
    const cross = await hook(tokenB, secretB, { type: 'email.bounced', data: { email_id: msgA2.m, to: ['compartido@example.test'], bounce: { type: 'Permanent' } } });
    const untouched = (await db.query(`SELECT "bouncedAt" FROM "EmailSendDelivery" WHERE rid = $1`, [msgA2.rid])).rows[0];
    const sharedA = await prisma.crmContact.findFirst({ where: { clubId: A, email: 'compartido@example.test' } });
    const sharedB = await prisma.crmContact.findFirst({ where: { clubId: B, email: 'compartido@example.test' } });
    ok('un evento de B con el id de un mensaje de Tuluá NO toca a Tuluá', cross.statusCode === 200 && !untouched.bouncedAt);
    ok('el rebote da de baja el contacto sólo en el sitio del evento', !!sharedB.optedOutAt && !sharedA.optedOutAt);
    const dash = await run(em.getDashboard, { user: uA, query: { period: '30d' } });
    ok('el panel de Tuluá muestra su entrega confirmada', dash.payload.delivery?.delivered === 1 && dash.payload.sending?.mode === 'own');

    console.log('\n9. Administración central');
    const sites = await run(pc.listSitesStatus, { user: admin });
    const rowA = sites.payload.sites.find((s) => s.id === A);
    ok('el central ve el estado de cada sitio, sin credenciales', rowA?.mode === 'own' && rowA.status === 'connected' && !JSON.stringify(sites.payload).match(/re_[AB]_KEY|whsec_|v1:/));
    ok('el central identifica al sitio sin proveedor', sites.payload.sites.find((s) => s.id === C)?.canSend === false);
    calls.length = 0;
    await run(pc.setSiteDelegation, { user: admin, params: { clubId: C }, body: { enabled: true, note: 'prueba' } });
    const sendC = await run(em.sendCampaign, { user: uC, params: { id: campC1.id } });
    ok('con delegación EXPLÍCITA el sitio C envía por la infraestructura central', sendC.payload.sent === 2 && calls.every((c) => c.key === 're_CENTRAL_KEY'));
    await run(pc.setSiteDelegation, { user: admin, params: { clubId: C }, body: { enabled: false } });
    const campC2 = await newCampaign(uC, 'C 2');
    const sendC2 = await run(em.sendCampaign, { user: uC, params: { id: campC2.id } });
    ok('retirada la delegación, vuelve a no poder enviar', sendC2.statusCode === 409);
    ok('las campañas centrales no se asignaron a ningún sitio', (await prisma.emailCampaign.count({ where: { clubId: CENTRAL } })) === 1);
} catch (e) {
    failed++;
    console.error('\n✗ La prueba se interrumpió:', e);
} finally {
    await prisma.club.deleteMany({ where: { id: { in: [CENTRAL, A, B, C] } } }).catch(() => {});
    await db.query(`DELETE FROM "EmailSiteProvider" WHERE "clubId" = ANY($1)`, [[CENTRAL, A, B, C]]).catch(() => {});
    await db.query(`DELETE FROM "EmailSendDelivery" WHERE "clubId" = ANY($1)`, [[CENTRAL, A, B, C]]).catch(() => {});
    await prisma.$disconnect().catch(() => {});
    await db.pool.end().catch(() => {});
}

console.log(`\n${failed === 0 ? '✅' : '❌'} Marketing por correo por sitio (integración): ${passed} correctas, ${failed} fallidas`);
process.exit(failed === 0 ? 0 : 1);
