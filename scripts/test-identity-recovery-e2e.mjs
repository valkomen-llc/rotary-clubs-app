#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// Recuperación de acceso de la identidad única — recorrido COMPLETO (v4.1440)
// IDENTITY_RECOVERY_E2E_DATABASE_URL=postgres://…@127.0.0.1/…?sslmode=disable npm run test:identity-recovery:e2e
//
// Postgres REAL y los controladores reales. Reproduce el INCIDENTE: el
// encabezado anterior llamaba en paralelo a las tres recuperaciones (Feria,
// participante y plataforma) y una persona con las tres credenciales recibía
// varios correos. ⚠️ ESCRIBE EN LA BASE QUE SE LE DÉ: sólo local y desechable.
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const E2E_DB = process.env.IDENTITY_RECOVERY_E2E_DATABASE_URL || process.env.CLUB_SELF_SERVICE_E2E_DATABASE_URL || '';
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(E2E_DB)) {
    console.log('[test:identity-recovery:e2e] Sin IDENTITY_RECOVERY_E2E_DATABASE_URL local: se omite (nunca corre contra una base remota).');
    process.exit(0);
}
process.env.DATABASE_URL = E2E_DB;
process.env.NODE_ENV = 'production';   // la identidad no puede caer al «localhost» de desarrollo
delete process.env.RESEND_API_KEY; delete process.env.SMTP_HOST;

const { default: db } = await import(`${REPO}/server/lib/db.js`);
const R = await import(`${REPO}/server/lib/identityRecovery.js`);
const { clearSiteIdentityCache } = await import(`${REPO}/server/lib/siteIdentity.js`);
const fair = await import(`${REPO}/server/controllers/projectFairPortalController.js`);
const att = await import(`${REPO}/server/controllers/eventAttendeeController.js`);
const auth = await import(`${REPO}/server/controllers/authController.js`);
const ctrl = await import(`${REPO}/server/controllers/identityRecoveryController.js`);
const { resolveSession } = await import(`${REPO}/server/controllers/sessionController.js`);
const { ensureTables } = await import(`${REPO}/server/controllers/projectFairController.js`);
const { ensureEventRegistrationSchema } = await import(`${REPO}/server/lib/ensureEventRegistrationSchema.js`);
const { ensureInstitutionalSchema } = await import(`${REPO}/server/lib/ensureInstitutionalSchema.js`);
const { resetThrottle } = await import(`${REPO}/server/lib/loginThrottle.js`);

await ensureTables(); await ensureEventRegistrationSchema(); await ensureInstitutionalSchema(); await R.ensureRecoverySchema();

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log(`  ✓ ${m}`); };
const RUN = Date.now().toString(36);
const mail = (k) => `${k}.${RUN}@prueba.org`;

// Buzón de prueba: nunca un correo real.
const outbox = [];
R.__setRecoveryMailerForTests(async (msg) => { outbox.push(msg); return { success: true, messageId: `msg-${outbox.length}` }; });
const linkOf = (msg) => (msg.text.match(/https?:\/\/\S+\/restablecer\?token=[A-Za-z0-9_%-]+/) || [])[0];
const tokenOf = (msg) => decodeURIComponent(new URL(linkOf(msg)).searchParams.get('token'));

let ipSeq = 0;
const call = async (handler, { body = {}, origin = 'https://app.clubplatform.org', ip = null } = {}) => {
    let status = 200; let data = null;
    const res = { status(s) { status = s; return this; }, json(d) { data = d; return this; }, set() { return this; } };
    const req = { body, headers: { origin, 'user-agent': 'e2e' }, socket: { remoteAddress: ip || `10.1.0.${(++ipSeq % 200) + 1}` } };
    await handler(req, res);
    return { status, data };
};

// ── Un Distrito con dominio propio ──
const distId = `dist-${RUN}`;
const DOMAIN = `rotary${RUN}.org`;
await db.query(`INSERT INTO "District" (id, number, name, domain, colors, "updatedAt") VALUES ($1, 9999, 'Distrito 9999', $2, '{"primary":"#0C3C7C"}', NOW())`, [distId, DOMAIN]);
clearSiteIdentityCache();

// ── Una persona con LAS TRES credenciales (el caso del incidente) ──
const P = mail('triple');
const oldHash = await bcrypt.hash('Vieja1234', 10);
await db.query(`INSERT INTO "EventAttendeeAccount" (email, "passwordHash", "firstName", role) VALUES ($1,$2,'Daniela','event_attendee')`, [P, oldHash]);
const sub = (await db.query(`INSERT INTO "ProjectFairSubmission" (email, "clubName", "firstName") VALUES ($1,'Club X','Daniela') RETURNING *`, [P])).rows[0];
await db.query(`INSERT INTO "ProjectFairAccount" ("submissionId", email, "passwordHash", "clubName") VALUES ($1,$2,$3,'Club X')`, [sub.id, P, oldHash]);
const userId = `u-${RUN}`;
await db.query(`INSERT INTO "User" (id, email, password, role, "updatedAt") VALUES ($1,$2,$3,'club_admin',NOW())`, [userId, P, oldHash]);

console.log('1) Causa raíz: el encabezado anterior (tres llamadas a la vez) → UN correo');
const origin = `https://${DOMAIN}`;
const t0 = Date.now();
const three = await Promise.all([
    call(fair.forgotPassword, { body: { email: P }, origin }),
    call(att.forgotPassword, { body: { email: P }, origin }),
    call(auth.forgotPassword, { body: { email: P }, origin }),
]);
ok(three.every(r => r.status === 200 && r.data?.success), 'las tres puertas antiguas siguen respondiendo 200 con el mensaje genérico');
ok(outbox.length === 1, `sale UN solo correo (salieron ${outbox.length})`);
const rows = (await db.query(`SELECT status FROM "IdentityRecoveryRequest" WHERE email = $1 ORDER BY "createdAt"`, [P])).rows.map(r => r.status);
ok(rows.filter(s => s === 'sent').length === 1 && rows.filter(s => s === 'deduplicated').length === 2, `registro: 1 enviado + 2 deduplicados (${rows.join(',')})`);
ok(Date.now() - t0 >= 800, 'la respuesta tiene latencia mínima (no delata si la cuenta existe)');

console.log('2) Identidad del sitio de origen');
const m = outbox[0];
ok(m.from === `"Rotary Distrito 9999" <noreply@clubplatform.org>`, `remitente con el nombre del sitio y la dirección verificada (${m.from})`);
ok(m.subject === 'Restablece tu contraseña — Rotary Distrito 9999', 'asunto estándar');
ok(linkOf(m).startsWith(`https://${DOMAIN}/restablecer?token=`), 'el enlace va al dominio REGISTRADO del sitio');
ok(/Recupera el acceso a tu cuenta/.test(m.html) && /Hola, Daniela:/.test(m.html), 'encabezado y saludo con el nombre');
ok(!/Feria|proyecto|evento/i.test(m.subject + m.text), 'sin referencias a la Feria, proyectos ni eventos');
ok(/bgcolor="#FFFFFF"/.test(m.html) && /color-scheme" content="light"/.test(m.html), 'HTML con fondos explícitos para el modo oscuro');
ok(/Restablecer mi contraseña/.test(m.text) && m.text.includes(linkOf(m)), 'versión en texto plano con el enlace');
ok(/60 minutos|1 hora/.test(m.text) && /solo podrá utilizarse una vez/.test(m.text), 'vigencia y un solo uso');
ok(!/Vieja1234/.test(m.html + m.text), 'nunca una contraseña en el correo');

console.log('3) El Origin no se usa para construir el enlace');
const Q = mail('spoof');
await db.query(`INSERT INTO "EventAttendeeAccount" (email, "passwordHash", role) VALUES ($1,$2,'event_attendee')`, [Q, oldHash]);
await call(ctrl.requestRecoveryHandler, { body: { email: Q }, origin: 'https://evil.example.com' });
const spoof = outbox.at(-1);
ok(linkOf(spoof).startsWith('https://app.clubplatform.org/restablecer'), 'un Origin desconocido cae en la identidad de la plataforma');
ok(spoof.from.startsWith('"Club Platform"'), 'y el remitente es Club Platform');

console.log('4) Sin cuenta: misma respuesta, ningún correo');
const before = outbox.length;
const none = await call(ctrl.requestRecoveryHandler, { body: { email: mail('nadie') }, origin });
ok(none.data.message === three[0].data.message || none.data.message === R.GENERIC_MESSAGE, 'mensaje genérico idéntico');
ok(outbox.length === before, 'no se envía nada');

console.log('5) Enfriamiento, idempotencia y rotación del enlace');
await call(ctrl.requestRecoveryHandler, { body: { email: P }, origin });
ok(outbox.length === before, 'pedirlo de nuevo antes de 60 s no envía otro correo');
const firstToken = tokenOf(m);
await db.query(`UPDATE "IdentityRecoveryRequest" SET "createdAt" = "createdAt" - interval '2 minutes' WHERE email = $1`, [P]);
const rid = `req-${RUN}-abcdef`;
await call(ctrl.requestRecoveryHandler, { body: { email: P, requestId: rid, returnTo: '/clubes/registro?paso=1' }, origin });
await call(ctrl.requestRecoveryHandler, { body: { email: P, requestId: rid }, origin });
ok(outbox.length === before + 1, 'pasado el enfriamiento sale uno; el mismo requestId no repite');
const second = outbox.at(-1);
const old = await call(ctrl.checkRecoveryHandler, { body: { token: firstToken } });
ok(old.data.valid === false && old.data.reason === 'superseded', 'el enlace anterior queda invalidado');

console.log('6) Abrir el enlace no lo consume; guardar sí, una sola vez');
const tok = tokenOf(second);
const c1 = await call(ctrl.checkRecoveryHandler, { body: { token: tok } });
const c2 = await call(ctrl.checkRecoveryHandler, { body: { token: tok } });
ok(c1.data.valid && c2.data.valid, 'comprobar dos veces (antivirus) no lo gasta');
ok(c1.data.siteName === 'Rotary Distrito 9999' && c1.data.returnPath === '/clubes/registro?paso=1', 'la página sabe el sitio y a dónde volver');
ok(!String(c1.data.email).includes(P.split('@')[0]), 'el correo se muestra enmascarado');
const weak = await call(ctrl.completeRecoveryHandler, { body: { token: tok, password: 'corta', passwordConfirm: 'corta' } });
ok(weak.status === 400 && weak.data.reason === 'weak', 'contraseña débil rechazada sin gastar el enlace');
const mism = await call(ctrl.completeRecoveryHandler, { body: { token: tok, password: 'Nueva12345', passwordConfirm: 'Otra12345' } });
ok(mism.status === 400, 'confirmación distinta rechazada');
const done = await call(ctrl.completeRecoveryHandler, { body: { token: tok, password: 'Nueva12345', passwordConfirm: 'Nueva12345' } });
ok(done.status === 200 && done.data.returnPath === '/clubes/registro?paso=1', 'contraseña guardada; vuelve al formulario donde estaba');
const again = await call(ctrl.completeRecoveryHandler, { body: { token: tok, password: 'Otra98765', passwordConfirm: 'Otra98765' } });
ok(again.status === 400 && again.data.reason === 'used', 'un segundo uso se rechaza');

console.log('7) Una contraseña para todas las credenciales de ese correo');
const a = (await db.query(`SELECT "passwordHash", "emailVerifiedAt" FROM "EventAttendeeAccount" WHERE email = $1`, [P])).rows[0];
const f = (await db.query(`SELECT "passwordHash" FROM "ProjectFairAccount" WHERE email = $1`, [P])).rows[0];
const u = (await db.query(`SELECT password FROM "User" WHERE id = $1`, [userId])).rows[0];
ok(await bcrypt.compare('Nueva12345', a.passwordHash) && a.emailVerifiedAt, 'cuenta de Club Platform: contraseña nueva y correo demostrado');
ok(await bcrypt.compare('Nueva12345', f.passwordHash), 'panel de la Feria: misma contraseña');
ok(await bcrypt.compare('Nueva12345', u.password), 'identidad de plataforma: misma contraseña');
resetThrottle();
const login = await call(resolveSession, { body: { email: P, password: 'Nueva12345' } });
ok(login.status === 200 && (login.data.sessions || [login.data]).length >= 2, `el ingreso unificado abre las sesiones con la contraseña nueva (${(login.data.sessions || []).map(s => s.realm).join(',')})`);

console.log('8) Vencido y caso de cuenta suspendida');
await db.query(`UPDATE "IdentityRecoveryRequest" SET "createdAt" = "createdAt" - interval '2 minutes' WHERE email = $1`, [Q]);
await call(ctrl.requestRecoveryHandler, { body: { email: Q }, origin });
const qtok = tokenOf(outbox.at(-1));
await db.query(`UPDATE "IdentityRecoveryRequest" SET "expiresAt" = NOW() - interval '1 minute' WHERE "tokenHash" = $1`, [R.hashToken(qtok)]);
const exp = await call(ctrl.completeRecoveryHandler, { body: { token: qtok, password: 'Nueva12345', passwordConfirm: 'Nueva12345' } });
ok(exp.status === 400 && exp.data.reason === 'expired', 'un enlace vencido se rechaza con su motivo');
const S2 = mail('susp');
await db.query(`INSERT INTO "User" (id, email, password, role, "updatedAt") VALUES ($1,$2,$3,'editor',NOW())`, [`us-${RUN}`, S2, oldHash]);
await db.query(`INSERT INTO "InstitutionalProfile" (id, "userId", "clubId", status) VALUES ($1,$1,'club-x','suspended')`, [`us-${RUN}`]);
const bs = outbox.length;
await call(ctrl.requestRecoveryHandler, { body: { email: S2 }, origin });
ok(outbox.length === bs, 'una cuenta de plataforma suspendida no recibe enlace');

console.log('9) Sólo inscripción a la Feria (sin cuenta): se crea al restablecer');
const F = mail('soloferia');
await db.query(`INSERT INTO "ProjectFairSubmission" (email, "clubName") VALUES ($1,'Club Y')`, [F]);
await call(ctrl.requestRecoveryHandler, { body: { email: F }, origin });
const ftok = tokenOf(outbox.at(-1));
const fdone = await call(ctrl.completeRecoveryHandler, { body: { token: ftok, password: 'Feria2026x', passwordConfirm: 'Feria2026x' } });
const facc = (await db.query(`SELECT "passwordHash" FROM "ProjectFairAccount" WHERE email = $1`, [F])).rows[0];
ok(fdone.status === 200 && facc && await bcrypt.compare('Feria2026x', facc.passwordHash), 'la cuenta de la Feria nace con la contraseña elegida');
ok(fdone.data.returnPath === '/mi-inscripcion', 'sin destino pedido vuelve al panel personal');

console.log('10) Ruta de vuelta: sin redirecciones abiertas');
for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', '/restablecer?token=x', 'javascript:alert(1)']) {
    ok(R.safeReturnPath(bad) === '/mi-inscripcion', `rechaza ${bad}`);
}
const tokenInLogs = (await db.query(`SELECT count(*)::int AS n FROM "IdentityRecoveryRequest" WHERE "tokenHash" = $1`, [tok])).rows[0].n;
ok(tokenInLogs === 0, 'la base guarda el hash, nunca el token');

R.__setRecoveryMailerForTests(null);
console.log(`\n${n} comprobaciones OK`);
await db.pool.end?.();
process.exit(0);
