#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// Marketing por Correo Electrónico por sitio — barrera de prebuild (v4.1442)
// Sin base y sin red. El recorrido completo con Postgres real (aislamiento,
// cola, cron y webhooks) está en scripts/test-email-site-tenancy-db.mjs.
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

const S = await import('../server/lib/emailProviderSpec.js');

// ── Modo de envío: nunca el proveedor central como respaldo ──
ok(S.resolveSendMode({ isCentral: true, row: null }).mode === 'central', 'el sitio central usa la configuración de la plataforma');
const none = S.resolveSendMode({ isCentral: false, row: null });
ok(none.mode === 'none' && none.canSend === false && none.code === 'PROVIDER_NOT_CONFIGURED', 'un sitio sin proveedor NO puede enviar');
const pend = S.resolveSendMode({ isCentral: false, row: { provider: 'resend', status: 'pending', hasSecret: true } });
ok(pend.canSend === false && pend.code === 'PROVIDER_NOT_VERIFIED', 'proveedor sin verificar: no envía');
const err = S.resolveSendMode({ isCentral: false, row: { provider: 'resend', status: 'error', hasSecret: true } });
ok(err.canSend === false && err.code === 'PROVIDER_ERROR', 'proveedor con error: no envía');
ok(S.resolveSendMode({ isCentral: false, row: { provider: 'resend', status: 'connected', hasSecret: true } }).mode === 'own', 'proveedor conectado: envío propio');
ok(S.resolveSendMode({ isCentral: false, row: { delegated: true } }).mode === 'delegated', 'la delegación es explícita');
ok(S.resolveSendMode({ isCentral: false, row: { delegated: true, provider: 'resend', status: 'connected', hasSecret: true } }).mode === 'own', 'con proveedor propio conectado, manda el propio');

// ── Validación de la configuración ──
const v1 = S.validateProviderInput({ provider: 'resend', secret: 're_x', fromName: 'Club', fromEmail: 'a@club.org' }, { hasStoredSecret: false });
ok(v1.ok && v1.secret === 're_x' && !('secret' in v1.value), 'la credencial viaja aparte de lo que se guarda en claro');
ok(!S.validateProviderInput({ provider: 'resend', fromName: 'Club', fromEmail: 'a@club.org' }, { hasStoredSecret: false }).ok, 'sin credencial no se guarda');
ok(S.validateProviderInput({ provider: 'resend', fromName: 'Club', fromEmail: 'a@club.org' }, { hasStoredSecret: true }).ok, 'editar sin reescribir la credencial');
ok(!S.validateProviderInput({ provider: 'otro', secret: 'x', fromName: 'C', fromEmail: 'a@c.org' }, {}).ok, 'proveedor fuera de la lista');
ok(!S.validateProviderInput({ provider: 'resend', secret: 'x', fromName: 'C', fromEmail: 'no-es-correo' }, {}).ok, 'remitente inválido');
for (const host of ['localhost', '127.0.0.1', '10.0.0.5', '169.254.169.254', 'db.internal', 'x.local', '[::1]']) {
    ok(S.isForbiddenSmtpHost(host), `SMTP hacia ${host} se rechaza (SSRF)`);
}
ok(!S.isForbiddenSmtpHost('smtp-relay.brevo.com'), 'un host público de SMTP pasa');
ok(!S.validateProviderInput({ provider: 'smtp', host: 'smtp.x.com', port: 8080, username: 'u', secret: 'p', fromName: 'C', fromEmail: 'a@c.org' }, {}).ok, 'puerto SMTP fuera de la lista');
for (const k of ['brevo', 'sendgrid', 'mailgun', 'ses', 'postmark']) ok(!!S.SMTP_PRESETS[k], `preajuste SMTP de ${k}`);

// ── Lo que sale por la API nunca trae secretos ──
const view = S.publicProviderView({ provider: 'resend', status: 'connected', hasSecret: true, hasWebhookSecret: true, secretEnc: 'v1:abc', webhookSecretEnc: 'v1:def', webhookToken: 'tok', fromEmail: 'a@c.org' }, { baseUrl: 'https://app.x' });
ok(view.hasSecret === true && !JSON.stringify(view).includes('v1:'), 'la vista pública no incluye la credencial cifrada');
ok(view.webhookUrl === 'https://app.x/api/public/em/webhook/tok', 'URL del webhook propia del sitio');

// ── Remitente y errores ──
ok(S.pickFromAddress({ row: { fromEmail: 'a@club.org' }, campaignFromEmail: 'otro@club.org' }).email === 'otro@club.org', 'remitente de campaña del MISMO dominio');
ok(S.pickFromAddress({ row: { fromEmail: 'a@club.org' }, campaignFromEmail: 'x@ajeno.org' }).email === 'a@club.org', 'un dominio ajeno cae al remitente configurado');
ok(S.classifySendError({ status: 401 }) === 'auth' && S.classifySendError({ status: 429 }) === 'temporary' && S.classifySendError({ status: 422 }) === 'permanent', 'clasificación de errores del proveedor');

// ── Firma del webhook ──
const secret = `whsec_${Buffer.from('clave').toString('base64')}`;
const ts = String(Math.floor(Date.now() / 1000));
const raw = '{"type":"email.delivered"}';
const sig = `v1,${crypto.createHmac('sha256', Buffer.from('clave')).update(`evt1.${ts}.${raw}`).digest('base64')}`;
ok(S.verifySvixSignature({ secret, id: 'evt1', timestamp: ts, signature: sig, rawBody: raw }), 'firma válida');
ok(!S.verifySvixSignature({ secret, id: 'evt1', timestamp: ts, signature: sig, rawBody: raw + ' ' }), 'cuerpo alterado: firma inválida');
ok(!S.verifySvixSignature({ secret, id: 'evt1', timestamp: String(Number(ts) - 3600), signature: sig, rawBody: raw }), 'evento viejo: rechazado');
ok(S.mapProviderEvent({ type: 'email.delivered' }).field === 'deliveredAt' && S.mapProviderEvent({ type: 'email.opened' }).field === null, 'aperturas del proveedor no se cuentan como entrega');

// ── El tenant no se toma del cliente ──
const T = await import('../server/lib/emailMarketingTenant.js');
ok(typeof T.resolveMarketingClubId === 'function' && typeof T.isPlatformAdmin === 'function', 'criterio único del sitio dueño');
const tenantSrc = read('server/lib/emailMarketingTenant.js');
ok(tenantSrc.indexOf('isPlatformAdmin(req?.user)) {') > 0 && tenantSrc.split('x-club-id').length === 3 && tenantSrc.lastIndexOf('x-club-id') < tenantSrc.indexOf('if (req?.user?.clubId) return String'), 'la cabecera x-club-id sólo cuenta para el administrador de la plataforma');

// ── Estáticas: los controladores usan el criterio y el emisor por sitio ──
for (const f of ['emailMarketingController.js', 'emailAutomationController.js', 'emailAiController.js', 'emailProviderController.js']) {
    ok(/emailMarketingTenant\.js/.test(read(`server/controllers/${f}`)), `${f} resuelve el sitio con emailMarketingTenant`);
}
const mk = read('server/controllers/emailMarketingController.js');
ok(!/EmailService\.sendEmail/.test(mk) && /getSiteSender/.test(mk), 'las campañas envían por el emisor del sitio, no por EmailService directo');
ok(/FOR UPDATE SKIP LOCKED/.test(mk), 'la cola reclama filas sin bloquearse entre instancias');
const routes = read('server/routes/email-marketing.js');
ok(/requireSiteModule\('email_marketing'\)/.test(routes), 'el módulo se puede apagar por sitio');
ok(routes.indexOf("'/provider/sites'") < routes.indexOf("'/:id'"), 'rutas literales antes que /:id');
ok(/em\/webhook\/:token/.test(read('server/routes/public.js')), 'webhook por sitio montado');
for (const f of ['api/index.js', 'server/server.js']) ok(/\/api\/public\/em\/webhook\//.test(read(f)), `${f} conserva el cuerpo crudo para la firma`);
ok(/email-queue-tick/.test(read('vercel.json')) && /email-queue-tick/.test(read('server/routes/cron.js')), 'cron de la cola');
for (const f of ['server/lib/siteModulesSpec.js', 'src/lib/siteModulesSpec.ts']) ok(/email_marketing/.test(read(f)), `módulo email_marketing en ${f}`);
const store = read('server/lib/emailProviderStore.js');
for (const t of ['EmailSiteProvider', 'EmailSiteProviderAudit', 'EmailSendDelivery', 'EmailProviderWebhookEvent']) ok(store.includes(`"${t}"`), `tabla ${t}`);
ok(/encryptToken/.test(store), 'las credenciales se cifran con tokenCrypto');
const page = read('src/pages/admin/EmailMarketing.tsx');
ok(page.includes('Activa el marketing por correo electrónico de tu organización') && page.includes('Configurar proveedor'), 'mensaje de primera vez y su botón');

console.log(`✅ Marketing por correo por sitio: ${n} comprobaciones`);
