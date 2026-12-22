// ════════════════════════════════════════════════════════════════════
// PROVEEDOR DE CORREO POR SITIO — almacén (v4.1442.0)
//
// Cuatro tablas propias, creadas en tiempo de ejecución (fuera de Prisma;
// están en `scripts/db-push-guard.mjs` y en CLAUDE.md):
//
//   EmailSiteProvider          una fila por sitio: proveedor, remitente,
//                              credencial CIFRADA (AES-256-GCM, `tokenCrypto`),
//                              estado de la conexión y, si el administrador
//                              central lo autorizó, el envío delegado.
//   EmailSiteProviderAudit     quién configuró, verificó, delegó o detuvo qué.
//                              Nunca una credencial.
//   EmailSendDelivery          tabla LATERAL de "EmailCampaignRecipient" (que
//                              es de Prisma y no se toca): por destinatario,
//                              con qué proveedor salió, el id del mensaje y lo
//                              que el proveedor informó después (entregado,
//                              rebotado, queja). También el reloj del reclamo
//                              de la cola.
//   EmailProviderWebhookEvent  cada evento de webhook ya aplicado (idempotencia).
//
// Las credenciales NUNCA salen de este archivo salvo por `loadSecrets`, que
// sólo usa el emisor (`siteEmailSender.js`).
// ════════════════════════════════════════════════════════════════════
import crypto from 'node:crypto';
import db from './db.js';
import { encryptToken, decryptToken } from './tokenCrypto.js';
import { newWebhookToken, publicProviderView, resolveSendMode } from './emailProviderSpec.js';

let _ensured = null;

export const ensureEmailProviderSchema = () => {
    if (_ensured) return _ensured;
    _ensured = (async () => {
        const before = await db.query(`SELECT to_regclass('public."EmailSiteProvider"') AS t`).catch(() => ({ rows: [{ t: 'x' }] }));
        const isFirstRun = !before.rows?.[0]?.t;

        await db.query(`
            CREATE TABLE IF NOT EXISTS "EmailSiteProvider" (
                "clubId" TEXT PRIMARY KEY,
                provider TEXT,
                "smtpPreset" TEXT,
                host TEXT,
                port INT,
                username TEXT,
                "secretEnc" TEXT,
                "fromName" TEXT,
                "fromEmail" TEXT,
                "replyTo" TEXT,
                "sendingDomain" TEXT,
                "domainStatus" TEXT,
                "webhookToken" TEXT,
                "webhookSecretEnc" TEXT,
                "ratePerSecond" NUMERIC,
                "dailyLimit" INT,
                status TEXT NOT NULL DEFAULT 'unconfigured',
                "lastVerifiedAt" TIMESTAMPTZ,
                "lastError" TEXT,
                "lastErrorAt" TIMESTAMPTZ,
                delegated BOOLEAN NOT NULL DEFAULT FALSE,
                "delegatedAt" TIMESTAMPTZ,
                "delegatedById" TEXT,
                "delegatedNote" TEXT,
                "updatedById" TEXT,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`);
        await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "EmailSiteProvider_webhookToken_key" ON "EmailSiteProvider" ("webhookToken") WHERE "webhookToken" IS NOT NULL`);
        await db.query(`
            CREATE TABLE IF NOT EXISTS "EmailSiteProviderAudit" (
                id TEXT PRIMARY KEY,
                "clubId" TEXT NOT NULL,
                action TEXT NOT NULL,
                "actorId" TEXT,
                "actorRole" TEXT,
                detail JSONB NOT NULL DEFAULT '{}',
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`);
        await db.query(`CREATE INDEX IF NOT EXISTS "EmailSiteProviderAudit_club_idx" ON "EmailSiteProviderAudit" ("clubId", "createdAt" DESC)`);
        await db.query(`
            CREATE TABLE IF NOT EXISTS "EmailSendDelivery" (
                rid TEXT PRIMARY KEY,
                "clubId" TEXT NOT NULL,
                "campaignId" TEXT,
                provider TEXT,
                mode TEXT,
                "providerMessageId" TEXT,
                "claimedAt" TIMESTAMPTZ,
                "acceptedAt" TIMESTAMPTZ,
                "deliveredAt" TIMESTAMPTZ,
                "bouncedAt" TIMESTAMPTZ,
                "bounceType" TEXT,
                "complainedAt" TIMESTAMPTZ,
                "failedAt" TIMESTAMPTZ,
                error TEXT,
                attempts INT NOT NULL DEFAULT 0
            )`);
        await db.query(`CREATE INDEX IF NOT EXISTS "EmailSendDelivery_msg_idx" ON "EmailSendDelivery" ("providerMessageId")`);
        await db.query(`CREATE INDEX IF NOT EXISTS "EmailSendDelivery_club_idx" ON "EmailSendDelivery" ("clubId", "acceptedAt")`);
        await db.query(`CREATE INDEX IF NOT EXISTS "EmailSendDelivery_campaign_idx" ON "EmailSendDelivery" ("campaignId")`);
        await db.query(`
            CREATE TABLE IF NOT EXISTS "EmailProviderWebhookEvent" (
                id TEXT PRIMARY KEY,
                "clubId" TEXT NOT NULL,
                type TEXT,
                "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`);

        // ── Migración única, NO destructiva ──────────────────────────────
        // Hasta esta versión, un sitio con el módulo enviaba por la
        // infraestructura central sin decirlo. Para no cortar de golpe a
        // quien ya tenía campañas enviadas o programadas, la PRIMERA vez se
        // deja constancia explícita: esos sitios quedan con «envío delegado»,
        // visible y revocable por el administrador central. Los sitios nuevos
        // no heredan nada: necesitan su proveedor.
        if (isFirstRun) {
            try {
                const r = await db.query(`
                    INSERT INTO "EmailSiteProvider" ("clubId", status, delegated, "delegatedAt", "delegatedNote")
                    SELECT DISTINCT c."clubId", 'unconfigured', TRUE, NOW(),
                           'Migración v4.1442: el sitio ya enviaba por la infraestructura central.'
                    FROM "EmailCampaign" c
                    WHERE c.status IN ('sent', 'sending', 'scheduled')
                    ON CONFLICT ("clubId") DO NOTHING
                    RETURNING "clubId"`);
                for (const row of r.rows) {
                    await audit(row.clubId, 'delegation_migrated', null, { note: 'Sitio con campañas previas: envío delegado conservado.' }, { skipEnsure: true });
                }
                if (r.rows.length) console.log(`[emailProvider] migración: ${r.rows.length} sitio(s) conservan el envío delegado`);
            } catch (e) {
                console.warn('[emailProvider] migración de delegación omitida:', e?.message);
            }
        }
    })().catch((e) => { _ensured = null; throw e; });
    return _ensured;
};

export async function audit(clubId, action, actor, detail = {}, { skipEnsure = false } = {}) {
    try {
        if (!skipEnsure) await ensureEmailProviderSchema();
        await db.query(
            `INSERT INTO "EmailSiteProviderAudit" (id, "clubId", action, "actorId", "actorRole", detail) VALUES ($1,$2,$3,$4,$5,$6)`,
            [crypto.randomUUID(), clubId, action, actor?.id || null, actor?.role || null, JSON.stringify(detail || {})]
        );
    } catch (e) {
        console.warn('[emailProvider] no se pudo registrar la auditoría:', e?.message);
    }
}

const SAFE_COLS = `"clubId", provider, "smtpPreset", host, port, username, "fromName", "fromEmail", "replyTo",
    "sendingDomain", "domainStatus", "webhookToken", "ratePerSecond", "dailyLimit", status,
    "lastVerifiedAt", "lastError", "lastErrorAt", delegated, "delegatedAt", "delegatedNote", "updatedAt",
    ("secretEnc" IS NOT NULL) AS "hasSecret", ("webhookSecretEnc" IS NOT NULL) AS "hasWebhookSecret"`;

/** La fila SIN credenciales (ni cifradas). */
export async function getProviderRow(clubId) {
    if (!clubId) return null;
    await ensureEmailProviderSchema();
    const r = await db.query(`SELECT ${SAFE_COLS} FROM "EmailSiteProvider" WHERE "clubId" = $1`, [clubId]);
    return r.rows[0] || null;
}

/** Sólo para el emisor y el webhook: descifra en memoria. */
export async function loadSecrets(clubId) {
    await ensureEmailProviderSchema();
    const r = await db.query(`SELECT "secretEnc", "webhookSecretEnc" FROM "EmailSiteProvider" WHERE "clubId" = $1`, [clubId]);
    const row = r.rows[0];
    if (!row) return { secret: null, webhookSecret: null };
    return {
        secret: row.secretEnc ? decryptToken(row.secretEnc) : null,
        webhookSecret: row.webhookSecretEnc ? decryptToken(row.webhookSecretEnc) : null,
    };
}

export async function getProviderByWebhookToken(token) {
    if (!token || typeof token !== 'string' || token.length < 16 || token.length > 80) return null;
    await ensureEmailProviderSchema();
    const r = await db.query(`SELECT ${SAFE_COLS} FROM "EmailSiteProvider" WHERE "webhookToken" = $1`, [token]);
    return r.rows[0] || null;
}

/**
 * Guarda la configuración. Cambiar el proveedor, el servidor, el usuario, el
 * remitente o la credencial devuelve el estado a «pendiente»: hay que
 * verificar de nuevo antes de enviar.
 */
export async function saveProvider(clubId, value, { secret, webhookSecret, actor } = {}) {
    await ensureEmailProviderSchema();
    const cur = await getProviderRow(clubId);
    const changed = !cur || secret !== undefined
        || ['provider', 'host', 'port', 'username', 'fromEmail'].some((k) => String(cur[k] ?? '') !== String(value[k] ?? ''));
    const status = changed ? 'pending' : (cur.status === 'unconfigured' ? 'pending' : cur.status);
    const secretEnc = secret !== undefined ? encryptToken(secret) : null;
    const webhookSecretEnc = webhookSecret !== undefined ? encryptToken(webhookSecret) : null;
    const webhookToken = cur?.webhookToken || newWebhookToken();

    await db.query(
        `INSERT INTO "EmailSiteProvider"
            ("clubId", provider, "smtpPreset", host, port, username, "secretEnc", "fromName", "fromEmail", "replyTo",
             "sendingDomain", "webhookToken", "webhookSecretEnc", "ratePerSecond", "dailyLimit", status, "updatedById")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT ("clubId") DO UPDATE SET
            provider = EXCLUDED.provider, "smtpPreset" = EXCLUDED."smtpPreset", host = EXCLUDED.host,
            port = EXCLUDED.port, username = EXCLUDED.username,
            "secretEnc" = COALESCE(EXCLUDED."secretEnc", "EmailSiteProvider"."secretEnc"),
            "fromName" = EXCLUDED."fromName", "fromEmail" = EXCLUDED."fromEmail", "replyTo" = EXCLUDED."replyTo",
            "sendingDomain" = EXCLUDED."sendingDomain",
            "webhookToken" = COALESCE("EmailSiteProvider"."webhookToken", EXCLUDED."webhookToken"),
            "webhookSecretEnc" = COALESCE(EXCLUDED."webhookSecretEnc", "EmailSiteProvider"."webhookSecretEnc"),
            "ratePerSecond" = EXCLUDED."ratePerSecond", "dailyLimit" = EXCLUDED."dailyLimit",
            status = EXCLUDED.status,
            "domainStatus" = CASE WHEN $18 THEN NULL ELSE "EmailSiteProvider"."domainStatus" END,
            "lastError" = CASE WHEN $18 THEN NULL ELSE "EmailSiteProvider"."lastError" END,
            "updatedById" = EXCLUDED."updatedById", "updatedAt" = NOW()`,
        [clubId, value.provider, value.smtpPreset, value.host, value.port, value.username, secretEnc,
            value.fromName, value.fromEmail, value.replyTo, value.sendingDomain, webhookToken, webhookSecretEnc,
            value.ratePerSecond, value.dailyLimit, status, actor?.id || null, changed]
    );
    await audit(clubId, cur?.provider ? 'provider_updated' : 'provider_configured', actor, {
        provider: value.provider, fromEmail: value.fromEmail, host: value.host || undefined,
        credentialChanged: secret !== undefined, webhookSecretChanged: webhookSecret !== undefined,
    });
    return getProviderRow(clubId);
}

export async function setProviderStatus(clubId, { status, error = null, domainStatus, actor = null, action = null } = {}) {
    await ensureEmailProviderSchema();
    await db.query(
        `UPDATE "EmailSiteProvider" SET status = $2,
            "lastVerifiedAt" = CASE WHEN $2 = 'connected' THEN NOW() ELSE "lastVerifiedAt" END,
            "lastError" = $3, "lastErrorAt" = CASE WHEN $3::text IS NULL THEN "lastErrorAt" ELSE NOW() END,
            "domainStatus" = COALESCE($4, "domainStatus"), "updatedAt" = NOW()
         WHERE "clubId" = $1`,
        [clubId, status, error ? String(error).slice(0, 500) : null, domainStatus ?? null]
    );
    if (action) await audit(clubId, action, actor, { status, error: error ? String(error).slice(0, 300) : undefined });
}

/** Quita el proveedor propio (la delegación, si la hay, no se toca). */
export async function disconnectProvider(clubId, actor) {
    await ensureEmailProviderSchema();
    await db.query(
        `UPDATE "EmailSiteProvider" SET provider = NULL, "smtpPreset" = NULL, host = NULL, port = NULL, username = NULL,
            "secretEnc" = NULL, "webhookSecretEnc" = NULL, "webhookToken" = NULL, "domainStatus" = NULL,
            status = 'unconfigured', "lastError" = NULL, "updatedById" = $2, "updatedAt" = NOW()
         WHERE "clubId" = $1`,
        [clubId, actor?.id || null]
    );
    await audit(clubId, 'provider_disconnected', actor, {});
}

/** Sólo el administrador central: autoriza (o retira) el envío por su infraestructura. */
export async function setDelegation(clubId, enabled, { actor, note = '' } = {}) {
    await ensureEmailProviderSchema();
    await db.query(
        `INSERT INTO "EmailSiteProvider" ("clubId", status, delegated, "delegatedAt", "delegatedById", "delegatedNote")
         VALUES ($1, 'unconfigured', $2, CASE WHEN $2 THEN NOW() ELSE NULL END, $3, $4)
         ON CONFLICT ("clubId") DO UPDATE SET delegated = $2,
            "delegatedAt" = CASE WHEN $2 THEN NOW() ELSE NULL END,
            "delegatedById" = $3, "delegatedNote" = $4, "updatedAt" = NOW()`,
        [clubId, !!enabled, actor?.id || null, String(note || '').slice(0, 300) || null]
    );
    await audit(clubId, enabled ? 'delegation_granted' : 'delegation_revoked', actor, { note: String(note || '').slice(0, 300) });
    return getProviderRow(clubId);
}

export async function listAudit(clubId, limit = 30) {
    await ensureEmailProviderSchema();
    const r = await db.query(
        `SELECT a.id, a.action, a."actorRole", a.detail, a."createdAt", u.email AS "actorEmail"
         FROM "EmailSiteProviderAudit" a LEFT JOIN "User" u ON u.id = a."actorId"
         WHERE a."clubId" = $1 ORDER BY a."createdAt" DESC LIMIT $2`,
        [clubId, Math.min(Math.max(Number(limit) || 30, 1), 100)]
    );
    return r.rows;
}

// ── Sitio central ─────────────────────────────────────────────────────
// El «sitio» desde el que opera el administrador central es el mismo que ya
// resolvía el módulo para él. Se conserva tal cual: sus campañas y su
// configuración no cambian.
let _central = null;
let _centralAt = 0;
export async function centralClubId() {
    if (_central && Date.now() - _centralAt < 5 * 60_000) return _central;
    const fromEnv = (process.env.EMAIL_MARKETING_CENTRAL_CLUB_ID || '').trim();
    if (fromEnv) { _central = fromEnv; _centralAt = Date.now(); return _central; }
    const { resolveClubId } = await import('../controllers/crmController.js');
    _central = await resolveClubId({ user: { role: 'administrator' }, query: {}, body: {}, headers: {} }).catch(() => null);
    _centralAt = Date.now();
    return _central;
}
export const isCentralClub = async (clubId) => !!clubId && clubId === await centralClubId();

/** Estado completo de un sitio: cómo envía y si puede hacerlo ahora. */
export async function getSendState(clubId) {
    if (!clubId) return { mode: 'none', canSend: false, code: 'NO_SITE', reason: 'No hay un sitio asociado.', row: null, isCentral: false };
    const [row, central] = await Promise.all([getProviderRow(clubId), isCentralClub(clubId)]);
    return { ...resolveSendMode({ isCentral: central, row }), row, isCentral: central };
}

export const publicState = (state, { baseUrl = '' } = {}) => ({
    mode: state.mode,
    canSend: state.canSend,
    code: state.code || null,
    reason: state.reason || null,
    isCentral: !!state.isCentral,
    provider: publicProviderView(state.row, { baseUrl }),
});

// ── Entregas (tabla lateral del destinatario) ─────────────────────────

export async function markClaimed(rows, { clubId, campaignId }) {
    if (!rows.length) return;
    await db.query(
        `INSERT INTO "EmailSendDelivery" (rid, "clubId", "campaignId", "claimedAt", attempts)
         SELECT x, $2::text, $3::text, NOW(), 0 FROM unnest($1::text[]) AS x
         ON CONFLICT (rid) DO UPDATE SET "claimedAt" = NOW()`,
        [rows, clubId, campaignId]
    );
}

export async function recordSendResult({ rid, clubId, campaignId, provider, mode, messageId = null, ok, error = null }) {
    try {
        await db.query(
            `INSERT INTO "EmailSendDelivery" (rid, "clubId", "campaignId", provider, mode, "providerMessageId", "acceptedAt", "failedAt", error, attempts)
             VALUES ($1,$2,$3,$4,$5,$6, CASE WHEN $7 THEN NOW() END, CASE WHEN $7 THEN NULL ELSE NOW() END, $8, 1)
             ON CONFLICT (rid) DO UPDATE SET provider = $4, mode = $5, "providerMessageId" = $6,
                "acceptedAt" = CASE WHEN $7 THEN NOW() ELSE "EmailSendDelivery"."acceptedAt" END,
                "failedAt" = CASE WHEN $7 THEN NULL ELSE NOW() END,
                error = $8, attempts = "EmailSendDelivery".attempts + 1`,
            [rid, clubId, campaignId, provider || null, mode || null, messageId, !!ok, error ? String(error).slice(0, 500) : null]
        );
    } catch (e) {
        console.warn('[emailProvider] no se pudo registrar la entrega:', e?.message);
    }
}

/** Correos aceptados hoy (UTC) por el proveedor del sitio: para el tope diario. */
export async function acceptedToday(clubId) {
    const r = await db.query(
        `SELECT COUNT(*)::int AS n FROM "EmailSendDelivery" WHERE "clubId" = $1 AND "acceptedAt" >= date_trunc('day', NOW())
           AND COALESCE("campaignId", '') NOT LIKE 'docrem-%'`, // v4.1469: esos salen por la plataforma, no gastan el cupo del sitio
        [clubId]
    ).catch(() => ({ rows: [{ n: 0 }] }));
    return r.rows[0]?.n || 0;
}

/** Lo que informó el proveedor, sólo del sitio pedido. */
export async function deliveryTotals(clubId, { campaignId = null, from = null } = {}) {
    await ensureEmailProviderSchema();
    const params = [clubId];
    let extra = '';
    if (campaignId) { params.push(campaignId); extra += ` AND "campaignId" = $${params.length}`; }
    if (from) { params.push(from); extra += ` AND COALESCE("acceptedAt", "failedAt", "claimedAt") >= $${params.length}`; }
    const r = await db.query(
        `SELECT COUNT(*) FILTER (WHERE "acceptedAt" IS NOT NULL)::int AS accepted,
                COUNT(*) FILTER (WHERE "deliveredAt" IS NOT NULL)::int AS delivered,
                COUNT(*) FILTER (WHERE "bouncedAt" IS NOT NULL AND "bounceType" = 'permanent')::int AS "bouncedPermanent",
                COUNT(*) FILTER (WHERE "bouncedAt" IS NOT NULL AND "bounceType" IS DISTINCT FROM 'permanent')::int AS "bouncedTemporary",
                COUNT(*) FILTER (WHERE "complainedAt" IS NOT NULL)::int AS complained
         FROM "EmailSendDelivery" WHERE "clubId" = $1 ${extra}`,
        params
    ).catch(() => ({ rows: [{}] }));
    const t = r.rows[0] || {};
    return {
        accepted: t.accepted || 0, delivered: t.delivered || 0,
        bounced: (t.bouncedPermanent || 0) + (t.bouncedTemporary || 0),
        bouncedPermanent: t.bouncedPermanent || 0, bouncedTemporary: t.bouncedTemporary || 0,
        complained: t.complained || 0,
        // Sin webhook no hay confirmación de entrega: se dice, no se inventa.
        deliveryTracked: (t.delivered || 0) + (t.bouncedPermanent || 0) + (t.bouncedTemporary || 0) > 0,
    };
}

export default {
    ensureEmailProviderSchema, getProviderRow, loadSecrets, saveProvider, setProviderStatus, disconnectProvider,
    setDelegation, listAudit, audit, getSendState, publicState, centralClubId, isCentralClub,
    getProviderByWebhookToken, markClaimed, recordSendResult, acceptedToday, deliveryTotals,
};
