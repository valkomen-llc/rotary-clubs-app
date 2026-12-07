// ════════════════════════════════════════════════════════════════════
// RECUPERACIÓN DE ACCESO de la identidad única — v4.1440.0
//
// CAUSA DEL INCIDENTE (diciembre de 2026): un clic en «Olvidé mi contraseña»
// del encabezado llamaba EN PARALELO a tres recuperaciones —Feria de
// Proyectos, cuenta de participante y plataforma—, cada una con su almacén
// de credenciales, su token, su plantilla y su remitente. Quien tenía dos o
// tres de esas credenciales recibía dos o tres correos distintos («XII Feria
// de Proyectos…», «Registro de eventos — Club Platform»…), ninguno con el
// nombre del sitio donde lo pidió. Dos de las tres no tenían freno, así que
// cada reintento sumaba otra tanda.
//
// AHORA la recuperación pertenece a la IDENTIDAD, no a cada módulo:
//   · UNA solicitud lógica → UN correo, con la plantilla AUTH_PASSWORD_RESET y
//     la identidad del sitio de origen (`siteIdentity.js`).
//   · El enlace abre UNA página (/restablecer) y la contraseña nueva queda en
//     TODAS las credenciales de ese correo que ya existían (o que el sistema
//     ya creaba al recuperar: inscripción a un evento, postulación a la Feria,
//     cuenta del portal anterior de clubes). Abrir el enlace prueba el correo:
//     es el mismo fundamento con el que cada módulo ya restablecía la suya.
//     No se fusionan cuentas ni se tocan permisos: cada módulo sigue
//     autorizando como siempre.
//   · Idempotencia y deduplicación EN LA BASE (válidas entre instancias): un
//     candado por correo, un enfriamiento de 60 s y un tope por hora. Las tres
//     llamadas de una pestaña con el código anterior en caché producen UNA.
//   · Token de 256 bits; en la base sólo su SHA-256; un solo uso; vence en 60
//     minutos; pedir otro invalida el anterior (y los tokens de los módulos).
//     ABRIR el enlace no lo consume (los antivirus de correo lo abren): sólo
//     guardar la contraseña.
//   · Cada solicitud deja su fila en "IdentityRecoveryRequest": correlación,
//     sitio, estado del envío, error del proveedor. Nunca el token ni la
//     contraseña.
// ════════════════════════════════════════════════════════════════════
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import db from './db.js';
import EmailService from '../services/EmailService.js';
import { resolveSiteIdentity, senderFor, platformEmailLogo } from './siteIdentity.js';
import { renderAuthPasswordReset } from './authEmailTemplates.js';
import { PASSWORD_MIN } from './institutionalAccess.js';

export const RECOVERY_TTL_MINUTES = Math.min(Math.max(Number(process.env.AUTH_RESET_TTL_MINUTES) || 60, 15), 120);
export const COOLDOWN_SECONDS = 60;
export const MAX_PER_HOUR_PER_EMAIL = 5;
export const MAX_PER_WINDOW_PER_IP = 20;
export const IP_WINDOW_MINUTES = 15;

export const GENERIC_MESSAGE = 'Si existe una cuenta asociada a este correo electrónico, recibirás un mensaje con las instrucciones para recuperar tu acceso. Revisa también tu carpeta de correo no deseado.';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{40,64}$/;

export const normalizeEmail = (e) => String(e || '').trim().toLowerCase().slice(0, 200);
export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
export const maskEmail = (e) => {
    const [u, d] = String(e || '').split('@');
    if (!d) return '***';
    return `${u.slice(0, 2)}${'*'.repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}`;
};
/** ¿Es un token del sistema unificado (y no un JWT de los módulos)? */
export const isRecoveryToken = (t) => TOKEN_RE.test(String(t || ''));

/**
 * Ruta interna a la que volver tras restablecer. Sólo rutas RELATIVAS del
 * propio sitio: ni «//otro.com», ni «/\otro.com», ni esquemas. Nada de
 * redirecciones abiertas.
 */
export const safeReturnPath = (p, fallback = '/mi-inscripcion') => {
    const s = String(p ?? '').trim();
    if (!s || s.length > 300) return fallback;
    if (!s.startsWith('/') || s.startsWith('//') || s.startsWith('/\\')) return fallback;
    if (/[\u0000-\u001f\u007f]/.test(s) || /^\/[^?#]*:/.test(s)) return fallback;
    if (/^\/(restablecer|login)(\/|\?|#|$)/.test(s)) return fallback;
    return s;
};

const clientIp = (req) => {
    const f = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
    return (f || req?.socket?.remoteAddress || req?.ip || '').slice(0, 64) || null;
};

// El envío es inyectable para las pruebas (nunca un correo real desde ellas).
let mailer = (msg) => EmailService.sendPlatformEmail(msg);
export const __setRecoveryMailerForTests = (fn) => { mailer = fn || ((msg) => EmailService.sendPlatformEmail(msg)); };

// ── Esquema ──────────────────────────────────────────────────────────
let schemaReady = null;
export const ensureRecoverySchema = () => {
    if (!schemaReady) {
        schemaReady = (async () => {
            await db.query(`
                CREATE TABLE IF NOT EXISTS "IdentityRecoveryRequest" (
                    id TEXT PRIMARY KEY,
                    "correlationId" TEXT NOT NULL,
                    "clientRequestId" TEXT,
                    email TEXT NOT NULL,
                    "tokenHash" TEXT UNIQUE,
                    status TEXT NOT NULL,
                    targets JSONB NOT NULL DEFAULT '[]'::jsonb,
                    "siteKind" TEXT,
                    "siteId" TEXT,
                    "siteName" TEXT,
                    "siteDomain" TEXT,
                    "baseUrl" TEXT,
                    "returnPath" TEXT,
                    via TEXT,
                    ip TEXT,
                    "userAgent" TEXT,
                    "providerMessageId" TEXT,
                    "sendError" TEXT,
                    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    "expiresAt" TIMESTAMPTZ,
                    "sentAt" TIMESTAMPTZ,
                    "usedAt" TIMESTAMPTZ,
                    "supersededAt" TIMESTAMPTZ
                )`);
            await db.query(`CREATE INDEX IF NOT EXISTS "IdentityRecoveryRequest_email_idx" ON "IdentityRecoveryRequest" (email, "createdAt" DESC)`);
            await db.query(`CREATE INDEX IF NOT EXISTS "IdentityRecoveryRequest_ip_idx" ON "IdentityRecoveryRequest" (ip, "createdAt" DESC)`);
            await db.query(`CREATE INDEX IF NOT EXISTS "IdentityRecoveryRequest_client_idx" ON "IdentityRecoveryRequest" ("clientRequestId")`);
        })().catch((e) => { schemaReady = null; throw e; });
    }
    return schemaReady;
};

// ── ¿Qué credenciales tiene (o tendría) ese correo? ─────────────────
const one = async (sql, params) => (await db.query(sql, params).catch(() => ({ rows: [] }))).rows[0] || null;

/**
 * Las credenciales de ese correo, SIN crear nada (la solicitud no está
 * autenticada). `attendee` es la identidad central; las demás se mantienen
 * sincronizadas mientras existan.
 */
export async function resolveTargets(email) {
    const targets = [];
    let firstName = null;
    const acc = await one(`SELECT id, "firstName" FROM "EventAttendeeAccount" WHERE lower(email) = $1 LIMIT 1`, [email]);
    let attendeeSource = acc ? 'account' : null;
    firstName = acc?.firstName || null;
    if (!acc) {
        const reg = await one(`SELECT "firstName" FROM "EventRegistration" WHERE lower(email) = $1 ORDER BY "createdAt" DESC LIMIT 1`, [email])
            || await one(`SELECT "firstName" FROM "EventCompletedRegistration" WHERE lower(email) = $1 ORDER BY "createdAt" DESC LIMIT 1`, [email]);
        if (reg) { attendeeSource = 'registration'; firstName = reg.firstName || null; }
        else if (await one(`SELECT "fullName" FROM "DistrictClubAccount" WHERE lower(email) = $1 LIMIT 1`, [email])) attendeeSource = 'legacy_club_portal';
    }
    if (attendeeSource) targets.push('attendee');

    if (await one(`SELECT id FROM "ProjectFairAccount" WHERE lower(email) = $1 LIMIT 1`, [email])
        || await one(`SELECT id FROM "ProjectFairSubmission" WHERE lower(email) = $1 LIMIT 1`, [email])) targets.push('fair');

    const user = await one(
        `SELECT u.id FROM "User" u LEFT JOIN "InstitutionalProfile" p ON p."userId" = u.id
          WHERE lower(u.email) = $1 AND COALESCE(p.status, 'active') <> 'suspended' LIMIT 1`, [email])
        || await one(`SELECT id FROM "User" WHERE lower(email) = $1 LIMIT 1`, [email]).then(async (u) => {
            // Sin la tabla de perfiles (instalación antigua) la consulta de arriba falla: se mira sólo "User".
            if (!u) return null;
            const p = await one(`SELECT status FROM "InstitutionalProfile" WHERE "userId" = $1`, [u.id]);
            return p?.status === 'suspended' ? null : u;
        });
    if (user) targets.push('platform');
    return { targets, firstName, attendeeSource };
}

/** Los tokens de recuperación de cada módulo dejan de valer: manda el último. */
async function invalidateModuleTokens(email) {
    await db.query(`UPDATE "EventAttendeeAccount" SET "resetToken" = NULL, "resetExpiry" = NULL WHERE lower(email) = $1 AND "resetToken" IS NOT NULL`, [email]).catch(() => {});
    await db.query(`UPDATE "ProjectFairAccount" SET "resetToken" = NULL, "resetExpiry" = NULL WHERE lower(email) = $1 AND "resetToken" IS NOT NULL`, [email]).catch(() => {});
    await db.query(`UPDATE "InstitutionalProfile" SET "resetToken" = NULL, "resetExpiry" = NULL
                     WHERE "userId" IN (SELECT id FROM "User" WHERE lower(email) = $1) AND "resetToken" IS NOT NULL`, [email]).catch(() => {});
}

// ── Solicitar ────────────────────────────────────────────────────────
/**
 * Registra la solicitud y, si corresponde, envía UN correo.
 * Siempre devuelve el mismo resultado público (no revela si el correo existe).
 * @returns {Promise<{status:string, correlationId:string}>}  (status sólo para pruebas/registro)
 */
export async function requestRecovery({ email: rawEmail, req, returnPath, via = 'identity', clientRequestId = null, now = new Date() }) {
    await ensureRecoverySchema();
    const correlationId = crypto.randomUUID();
    const email = normalizeEmail(rawEmail);
    const ip = clientIp(req);
    const userAgent = String(req?.headers?.['user-agent'] || '').slice(0, 300) || null;
    const crid = /^[A-Za-z0-9-]{8,64}$/.test(String(clientRequestId || '')) ? String(clientRequestId) : null;
    if (!EMAIL_RE.test(email)) return { status: 'invalid_email', correlationId };

    const identity = await resolveSiteIdentity(req);
    const back = safeReturnPath(returnPath);
    const base = { email, ip, userAgent, via: String(via).slice(0, 40), returnPath: back, identity, correlationId, crid };

    const client = await db.pool.connect();
    let row; let token = null; let firstName = null;
    try {
        await client.query('BEGIN');
        // UN candado por correo: las tres llamadas simultáneas de una pestaña
        // con el código anterior se ponen en fila y sólo la primera envía.
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`identity-recovery:${email}`]);

        const insert = async (status, extra = {}) => {
            const r = await client.query(
                `INSERT INTO "IdentityRecoveryRequest"
                    (id, "correlationId", "clientRequestId", email, "tokenHash", status, targets, "siteKind", "siteId",
                     "siteName", "siteDomain", "baseUrl", "returnPath", via, ip, "userAgent", "expiresAt", "createdAt")
                 VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
                [crypto.randomUUID(), correlationId, crid, email, extra.tokenHash || null, status,
                    JSON.stringify(extra.targets || []), identity.kind, identity.id, identity.siteName, identity.domain,
                    identity.baseUrl, back, base.via, ip, userAgent, extra.expiresAt || null, now]);
            return r.rows[0];
        };

        if (crid) {
            const dup = await client.query(`SELECT status FROM "IdentityRecoveryRequest" WHERE "clientRequestId" = $1 LIMIT 1`, [crid]);
            if (dup.rows[0]) { await client.query('COMMIT'); return { status: 'idempotent_replay', correlationId }; }
        }
        if (ip) {
            const n = await client.query(
                `SELECT count(*)::int AS n FROM "IdentityRecoveryRequest" WHERE ip = $1 AND "createdAt" > $2::timestamptz - ($3 || ' minutes')::interval`,
                [ip, now, String(IP_WINDOW_MINUTES)]);
            if (n.rows[0].n >= MAX_PER_WINDOW_PER_IP) { await insert('rate_limited_ip'); await client.query('COMMIT'); return { status: 'rate_limited_ip', correlationId }; }
        }
        const recent = await client.query(
            `SELECT count(*) FILTER (WHERE "createdAt" > $2::timestamptz - ($3 || ' seconds')::interval)::int AS cool,
                    count(*)::int AS hour
               FROM "IdentityRecoveryRequest"
              WHERE email = $1 AND status IN ('pending','sent','failed','used') AND "createdAt" > $2::timestamptz - interval '1 hour'`,
            [email, now, String(COOLDOWN_SECONDS)]);
        if (recent.rows[0].cool > 0) { await insert('deduplicated'); await client.query('COMMIT'); return { status: 'deduplicated', correlationId }; }
        if (recent.rows[0].hour >= MAX_PER_HOUR_PER_EMAIL) { await insert('rate_limited'); await client.query('COMMIT'); return { status: 'rate_limited', correlationId }; }

        const found = await resolveTargets(email);
        if (!found.targets.length) { await insert('no_account'); await client.query('COMMIT'); return { status: 'no_account', correlationId }; }
        firstName = found.firstName;

        // Pedir otro enlace invalida el anterior.
        await client.query(
            `UPDATE "IdentityRecoveryRequest" SET status = 'superseded', "supersededAt" = $2
              WHERE email = $1 AND status IN ('pending','sent','failed') AND "usedAt" IS NULL`, [email, now]);

        token = crypto.randomBytes(32).toString('base64url');
        const expiresAt = new Date(now.getTime() + RECOVERY_TTL_MINUTES * 60 * 1000);
        row = await insert('pending', { tokenHash: hashToken(token), targets: found.targets, expiresAt });
        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
    } finally {
        client.release();
    }

    await invalidateModuleTokens(email);

    const link = `${identity.baseUrl}/restablecer?token=${encodeURIComponent(token)}`;
    // v4.1441: el logotipo del sitio en la cabecera; el de Club Platform,
    // pequeño, en el pie (y en la cabecera si el correo es de la plataforma).
    const platformLogo = await platformEmailLogo().catch(() => null);
    const mail = renderAuthPasswordReset({
        site_name: identity.siteName, site_domain: identity.domain,
        logo_url: identity.logoUrl || (identity.kind === 'platform' ? platformLogo : null),
        platform_logo_url: platformLogo,
        primary_color: identity.primaryColor, support_email: identity.supportEmail,
        privacy_policy_url: identity.privacyUrl, reset_url: link, expiration_minutes: RECOVERY_TTL_MINUTES,
        user_first_name: firstName, locale: 'es', platform_branding: identity.kind !== 'platform',
    });
    let sent;
    try {
        sent = await mailer({
            to: email, from: senderFor(identity), replyTo: identity.supportEmail || undefined,
            subject: mail.subject, html: mail.html, text: mail.text,
        });
    } catch (e) { sent = { success: false, error: e?.message }; }
    const okSend = !!sent?.success;
    await db.query(
        `UPDATE "IdentityRecoveryRequest" SET status = $2, "sentAt" = CASE WHEN $2 = 'sent' THEN NOW() ELSE NULL END,
                "providerMessageId" = $3, "sendError" = $4
          WHERE id = $1 AND status = 'pending'`,
        [row.id, okSend ? 'sent' : 'failed', sent?.messageId || sent?.id || null, okSend ? null : String(sent?.error || 'sin detalle').slice(0, 500)]);
    const line = `[identity-recovery] ${correlationId} ${okSend ? 'enviado' : 'FALLÓ el envío'} a ${maskEmail(email)} · sitio ${identity.siteName} (${identity.domain}) · vía ${base.via} · destinos ${row.targets?.join?.(',') || ''}`;
    (okSend ? console.log : console.error)(okSend ? line : `${line} · ${sent?.error || ''}`);
    return { status: okSend ? 'sent' : 'failed', correlationId };
}

/**
 * Responde una solicitud HTTP con el mensaje genérico. Iguala el tiempo de
 * respuesta (un correo que existe tarda lo que tarda el envío; uno que no, nada)
 * para que la demora no revele si hay cuenta.
 */
export async function handleRecoveryRequest(req, res, { via = 'identity', returnPath = null, message = GENERIC_MESSAGE, minLatencyMs = 900 } = {}) {
    const t0 = Date.now();
    let outcome = { status: 'error', correlationId: null };
    try {
        outcome = await requestRecovery({
            email: req.body?.email, req, via,
            returnPath: req.body?.returnTo ?? req.body?.returnPath ?? returnPath,
            clientRequestId: req.body?.requestId || req.headers?.['x-request-id'] || null,
        });
    } catch (e) {
        console.error('[identity-recovery] solicitud:', e?.message);
    }
    const wait = minLatencyMs - (Date.now() - t0);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    res.json({ success: true, message, requestId: outcome.correlationId, cooldownSeconds: COOLDOWN_SECONDS });
}

// ── Comprobar el enlace (NO lo consume) ─────────────────────────────
export async function inspectToken(token) {
    if (!isRecoveryToken(token)) return { valid: false, reason: 'invalid' };
    await ensureRecoverySchema();
    const r = (await db.query(`SELECT * FROM "IdentityRecoveryRequest" WHERE "tokenHash" = $1 LIMIT 1`, [hashToken(token)])).rows[0];
    if (!r) return { valid: false, reason: 'invalid' };
    const site = { siteName: r.siteName, siteDomain: r.siteDomain, siteKind: r.siteKind };
    if (r.usedAt || r.status === 'used') return { valid: false, reason: 'used', ...site, returnPath: r.returnPath };
    if (r.status === 'superseded') return { valid: false, reason: 'superseded', ...site, returnPath: r.returnPath };
    if (!r.expiresAt || new Date(r.expiresAt) <= new Date()) return { valid: false, reason: 'expired', ...site, returnPath: r.returnPath };
    return { valid: true, row: r, ...site, email: maskEmail(r.email), returnPath: r.returnPath, expiresAt: r.expiresAt };
}

// ── Guardar la contraseña nueva ─────────────────────────────────────
export const passwordProblems = (password, confirm) => {
    const p = String(password || '');
    const out = [];
    if (p.length < PASSWORD_MIN) out.push(`La contraseña debe tener al menos ${PASSWORD_MIN} caracteres.`);
    if (p.length > 200) out.push('La contraseña es demasiado larga.');
    if (!/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(p) || !/\d/.test(p)) out.push('Usa letras y al menos un número.');
    if (confirm !== undefined && confirm !== null && String(confirm) !== p) out.push('Las dos contraseñas no coinciden.');
    return out;
};

/**
 * Consume el token (una sola vez, atómico) y deja la contraseña en todas las
 * credenciales de ese correo. Devuelve { ok, email, returnPath, siteName } o
 * { ok:false, reason, error }.
 */
export async function completeRecovery({ token, password, confirm, req }) {
    const problems = passwordProblems(password, confirm);
    if (problems.length) return { ok: false, reason: 'weak', error: problems[0], problems };
    const state = await inspectToken(token);
    if (!state.valid) return { ok: false, reason: state.reason, error: reasonText(state.reason), returnPath: state.returnPath };

    const claimed = (await db.query(
        `UPDATE "IdentityRecoveryRequest" SET status = 'used', "usedAt" = NOW()
          WHERE id = $1 AND "usedAt" IS NULL AND status IN ('pending','sent','failed') AND "expiresAt" > NOW()
          RETURNING *`, [state.row.id])).rows[0];
    if (!claimed) return { ok: false, reason: 'used', error: reasonText('used') };

    const email = claimed.email;
    const hash = await bcrypt.hash(String(password), 10);
    const applied = [];
    try {
        applied.push(...await applyPassword(email, hash, req));
    } catch (e) {
        // Nada quedó a medias de forma insegura, pero el enlace se devuelve para reintentar.
        await db.query(`UPDATE "IdentityRecoveryRequest" SET status = 'sent', "usedAt" = NULL WHERE id = $1`, [claimed.id]).catch(() => {});
        console.error(`[identity-recovery] ${claimed.correlationId} no pude guardar la contraseña:`, e?.message);
        return { ok: false, reason: 'error', error: 'No pudimos guardar tu contraseña. Inténtalo de nuevo.' };
    }
    await db.query(`UPDATE "IdentityRecoveryRequest" SET targets = $2::jsonb WHERE id = $1`, [claimed.id, JSON.stringify(applied)]).catch(() => {});
    console.log(`[identity-recovery] ${claimed.correlationId} contraseña restablecida para ${maskEmail(email)} · credenciales ${applied.join(',') || 'ninguna'}`);
    return { ok: true, email, returnPath: claimed.returnPath || '/mi-inscripcion', siteName: claimed.siteName, applied };
}

export const reasonText = (reason) => ({
    expired: 'Este enlace ya venció. Solicita uno nuevo para continuar.',
    used: 'Este enlace ya fue utilizado. Si necesitas cambiar tu contraseña de nuevo, solicita un enlace nuevo.',
    superseded: 'Solicitaste un enlace más reciente: usa el último que te enviamos o solicita uno nuevo.',
    invalid: 'Este enlace no es válido. Solicita uno nuevo para continuar.',
}[reason] || 'Este enlace no es válido. Solicita uno nuevo para continuar.');

async function applyPassword(email, hash, req) {
    const applied = [];
    const att = await import('../controllers/eventAttendeeController.js');
    const { ensureEventRegistrationSchema } = await import('./ensureEventRegistrationSchema.js');
    await ensureEventRegistrationSchema().catch(() => {});

    // 1) Identidad central: la cuenta de Club Platform (EventAttendeeAccount).
    let account = await att.findAccountByEmail(email);
    if (!account) {
        const reg = await one(`SELECT email, "firstName", "lastName", phone FROM "EventRegistration" WHERE lower(email) = $1 ORDER BY "createdAt" DESC LIMIT 1`, [email])
            || await one(`SELECT email, "firstName", "lastName", phone FROM "EventCompletedRegistration" WHERE lower(email) = $1 ORDER BY "createdAt" DESC LIMIT 1`, [email]);
        const legacy = reg ? null : await one(`SELECT email, "fullName", phone FROM "DistrictClubAccount" WHERE lower(email) = $1 LIMIT 1`, [email]);
        const src = reg || (legacy ? (() => { const [f, ...r] = String(legacy.fullName || '').trim().split(/\s+/); return { email, firstName: f || null, lastName: r.join(' ') || null, phone: legacy.phone }; })() : null);
        if (src) account = await att.ensurePendingAccountFor(src);
    }
    if (account) {
        const { rows } = await db.query(
            `UPDATE "EventAttendeeAccount"
                SET "passwordHash" = $1, "resetToken" = NULL, "resetExpiry" = NULL,
                    "activationTokenHash" = NULL, "activationExpiry" = NULL,
                    "mustChangePassword" = false, "tempPasswordExpiresAt" = NULL,
                    "activatedAt" = COALESCE("activatedAt", NOW()), "updatedAt" = NOW()
              WHERE id = $2 RETURNING *`, [hash, account.id]);
        const acc = rows[0];
        // Abrir el enlace prueba que el correo es suyo: lo que ya se ataba al
        // restablecer en el módulo de eventos se sigue atando igual.
        await att.attachOrphanRegistrations(acc).catch(() => {});
        await att.markEmailProven(acc);
        await att.attachOrphanCompleted(acc, { comment: 'Vinculada al restablecer la contraseña desde el correo del participante.' }).catch(() => {});
        try {
            const S = (await import('./clubSelfServiceStore.js')).default;
            await S.attachLegacyRepresentations({ ...acc, emailVerifiedAt: acc.emailVerifiedAt || new Date() }, { via: 'email_proven' });
        } catch { /* el directorio puede no existir en esta instalación */ }
        await att.auditLogin(req, { accountId: acc.id, email, outcome: 'reset_completed', detail: 'recuperación unificada' });
        applied.push('attendee');
    }

    // 2) Panel de la Feria de Proyectos.
    let fair = await db.query(
        `UPDATE "ProjectFairAccount" SET "passwordHash" = $1, "resetToken" = NULL, "resetExpiry" = NULL, "updatedAt" = NOW()
          WHERE lower(email) = $2`, [hash, email]).catch(() => ({ rowCount: 0 }));
    if (!fair.rowCount) {
        const sub = await one(`SELECT * FROM "ProjectFairSubmission" WHERE lower(email) = $1 ORDER BY "createdAt" DESC LIMIT 1`, [email]);
        if (sub) {
            const pf = await import('../controllers/projectFairPortalController.js');
            const created = await pf.ensureAccountFor(sub).catch(() => null);
            if (created) fair = await db.query(`UPDATE "ProjectFairAccount" SET "passwordHash" = $1, "updatedAt" = NOW() WHERE id = $2`, [hash, created.id]);
        }
    }
    if (fair.rowCount) applied.push('fair');

    // 3) Identidad de plataforma (administradores, cuentas institucionales). Suspendida: no.
    const users = (await db.query(`SELECT id, "clubId" FROM "User" WHERE lower(email) = $1`, [email]).catch(() => ({ rows: [] }))).rows;
    if (users.length) {
        const store = await import('./institutionalStore.js');
        for (const u of users) {
            const p = await store.profileForUser(u.id).catch(() => null);
            if (p?.status === 'suspended') continue;
            await db.query(`UPDATE "User" SET password = $1, "updatedAt" = NOW() WHERE id = $2`, [hash, u.id]);
            await store.markPasswordSet(u.id, { temporary: false }).catch(() => {});
            await store.audit('password_reset', {
                clubId: u.clubId, userId: u.id, email,
                actor: { kind: 'self', id: u.id }, detail: 'contraseña restablecida (recuperación unificada)', req,
            }).catch(() => {});
            if (!applied.includes('platform')) applied.push('platform');
        }
    }
    return applied;
}

export default {
    requestRecovery, handleRecoveryRequest, inspectToken, completeRecovery, ensureRecoverySchema,
    safeReturnPath, passwordProblems, isRecoveryToken, GENERIC_MESSAGE, RECOVERY_TTL_MINUTES, COOLDOWN_SECONDS,
};
