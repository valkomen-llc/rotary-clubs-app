// ════════════════════════════════════════════════════════════════════════════
// Compositor Integral de Redes Sociales — Esquema en tiempo de ejecución
// v4.1419.0
//
// SEIS tablas fuera de Prisma, sin FK hacia SocialAccount ni Club, siguiendo
// la regla durable del proyecto (v4.624 / v4.1053): el build no corre db push
// y SocialAccount se consulta con findMany sin select en rutas de publicación.
//
//   SocialPost          — Publicación compuesta (formato, copy general, entidad, programación)
//   SocialPostMedia     — Archivos multimedia asociados (referencia sin duplicar + derivados)
//   SocialPostTarget    — Destino independiente por cuenta social (cola, estado, lock, resultado)
//   SocialPostAttempt   — Bitácora inmutable de intentos contra Meta Graph API
//   SocialPostEvent     — Historial de auditoría y modificaciones
//   SocialNotification  — Notificaciones internas accionables del Estudio de Contenido
//
// ⚠️ NI UNA COMILLA INVERTIDA DENTRO DE LOS LITERALES SQL (regla CLAUDE.md).
// ⚠️ TODO ADD COLUMN VA ENUMERADO EN OWNED_COLUMNS (trampa v4.908).
// ════════════════════════════════════════════════════════════════════════════

import db from './db.js';

let _ready = false;

export const OWNED_COLUMNS = {
    SocialPost: [],
    SocialPostMedia: [],
    SocialPostTarget: [],
    SocialPostAttempt: [],
    SocialPostEvent: [],
    SocialNotification: [],
};

export async function ensureSocialComposerSchema() {
    if (_ready) return true;

    try {
        const { rows } = await db.query(`
            SELECT to_regclass('public."SocialPost"')         IS NOT NULL AS a,
                   to_regclass('public."SocialPostMedia"')    IS NOT NULL AS b,
                   to_regclass('public."SocialPostTarget"')   IS NOT NULL AS c,
                   to_regclass('public."SocialPostAttempt"')  IS NOT NULL AS d,
                   to_regclass('public."SocialPostEvent"')    IS NOT NULL AS e,
                   to_regclass('public."SocialNotification"') IS NOT NULL AS f
        `);
        if (rows[0]?.a && rows[0]?.b && rows[0]?.c && rows[0]?.d && rows[0]?.e && rows[0]?.f) {
            _ready = true;
            return true;
        }

        await db.query(`
            CREATE TABLE IF NOT EXISTS "SocialPost" (
                id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
                "clubId" TEXT NOT NULL,
                "userId" TEXT,
                title TEXT,
                format TEXT NOT NULL DEFAULT 'image',
                status TEXT NOT NULL DEFAULT 'draft',
                "generalCopy" TEXT NOT NULL DEFAULT '',
                "linkUrl" TEXT,
                "customizeByPlatform" BOOLEAN NOT NULL DEFAULT FALSE,
                "entityType" TEXT,
                "entityId" TEXT,
                "entityLabel" TEXT,
                "scheduledFor" TIMESTAMPTZ,
                timezone TEXT NOT NULL DEFAULT 'America/Bogota',
                "schedulingMode" TEXT NOT NULL DEFAULT 'immediate',
                "overduePolicy" TEXT NOT NULL DEFAULT 'pause',
                "sourceOrigin" JSONB,
                "aiMeta" JSONB,
                "copyHistory" JSONB NOT NULL DEFAULT '[]'::jsonb,
                "duplicatedFromId" TEXT,
                "publishedAt" TIMESTAMPTZ,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            CREATE INDEX IF NOT EXISTS "idx_social_post_club_status"
                ON "SocialPost" ("clubId", status, "createdAt" DESC);
            CREATE INDEX IF NOT EXISTS "idx_social_post_club_sched"
                ON "SocialPost" ("clubId", "scheduledFor");
            CREATE INDEX IF NOT EXISTS "idx_social_post_entity"
                ON "SocialPost" ("clubId", "entityType", "entityId");

            CREATE TABLE IF NOT EXISTS "SocialPostMedia" (
                id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
                "postId" TEXT NOT NULL,
                "clubId" TEXT NOT NULL,
                "targetPlatform" TEXT NOT NULL DEFAULT 'all',
                "mediaId" TEXT,
                url TEXT NOT NULL,
                "originalUrl" TEXT,
                "derivedUrl" TEXT,
                "thumbUrl" TEXT,
                "coverUrl" TEXT,
                "mediaType" TEXT NOT NULL DEFAULT 'image',
                filename TEXT,
                "mimeType" TEXT,
                width INT,
                height INT,
                "aspectRatio" DOUBLE PRECISION,
                "sizeBytes" BIGINT,
                "durationSec" DOUBLE PRECISION,
                "sortOrder" INT NOT NULL DEFAULT 0,
                "altText" TEXT,
                "sourceType" TEXT,
                compatibility JSONB,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            CREATE INDEX IF NOT EXISTS "idx_social_post_media_post"
                ON "SocialPostMedia" ("postId", "sortOrder" ASC);

            CREATE TABLE IF NOT EXISTS "SocialPostTarget" (
                id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
                "postId" TEXT NOT NULL,
                "clubId" TEXT NOT NULL,
                "accountId" TEXT NOT NULL,
                platform TEXT NOT NULL,
                "accountName" TEXT,
                "accountAvatar" TEXT,
                "formatOverride" TEXT,
                copy TEXT NOT NULL DEFAULT '',
                hashtags TEXT,
                "linkUrl" TEXT,
                "coverUrl" TEXT,
                "mediaOverride" JSONB,
                status TEXT NOT NULL DEFAULT 'draft',
                "scheduledFor" TIMESTAMPTZ,
                timezone TEXT NOT NULL DEFAULT 'America/Bogota',
                "useNativeSchedule" BOOLEAN NOT NULL DEFAULT FALSE,
                "idempotencyKey" TEXT,
                "lockedAt" TIMESTAMPTZ,
                "lockedBy" TEXT,
                "attemptCount" INT NOT NULL DEFAULT 0,
                "maxAttempts" INT NOT NULL DEFAULT 4,
                "nextRetryAt" TIMESTAMPTZ,
                "externalId" TEXT,
                "externalUrl" TEXT,
                "containerId" TEXT,
                "metaScheduledId" TEXT,
                "errorCategory" TEXT,
                "errorCode" TEXT,
                "errorSubcode" TEXT,
                "errorMessage" TEXT,
                "publishedAt" TIMESTAMPTZ,
                "metricsSnapshot" JSONB,
                "metricsSyncedAt" TIMESTAMPTZ,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            CREATE INDEX IF NOT EXISTS "idx_social_target_post"
                ON "SocialPostTarget" ("postId");
            CREATE INDEX IF NOT EXISTS "idx_social_target_due"
                ON "SocialPostTarget" (status, "scheduledFor", "nextRetryAt");
            CREATE INDEX IF NOT EXISTS "idx_social_target_club"
                ON "SocialPostTarget" ("clubId", status, "scheduledFor");
            CREATE UNIQUE INDEX IF NOT EXISTS "idx_social_target_post_account"
                ON "SocialPostTarget" ("postId", "accountId");

            CREATE TABLE IF NOT EXISTS "SocialPostAttempt" (
                id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
                "postId" TEXT NOT NULL,
                "targetId" TEXT NOT NULL,
                "clubId" TEXT NOT NULL,
                "attemptNumber" INT NOT NULL DEFAULT 1,
                stage TEXT NOT NULL DEFAULT 'publish',
                status TEXT NOT NULL DEFAULT 'started',
                provider TEXT NOT NULL DEFAULT 'meta',
                endpoint TEXT,
                "httpStatus" INT,
                "metaCode" TEXT,
                "metaSubcode" TEXT,
                "metaMessage" TEXT,
                "externalId" TEXT,
                "containerId" TEXT,
                "durationMs" INT,
                detail JSONB,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            CREATE INDEX IF NOT EXISTS "idx_social_attempt_target"
                ON "SocialPostAttempt" ("targetId", "createdAt" DESC);
            CREATE INDEX IF NOT EXISTS "idx_social_attempt_post"
                ON "SocialPostAttempt" ("postId", "createdAt" DESC);

            CREATE TABLE IF NOT EXISTS "SocialPostEvent" (
                id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
                "postId" TEXT NOT NULL,
                "targetId" TEXT,
                "clubId" TEXT NOT NULL,
                "userId" TEXT,
                kind TEXT NOT NULL,
                message TEXT,
                detail JSONB,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            CREATE INDEX IF NOT EXISTS "idx_social_event_post"
                ON "SocialPostEvent" ("postId", "createdAt" DESC);

            CREATE TABLE IF NOT EXISTS "SocialNotification" (
                id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
                "clubId" TEXT NOT NULL,
                "userId" TEXT,
                "postId" TEXT,
                "targetId" TEXT,
                "accountId" TEXT,
                kind TEXT NOT NULL,
                severity TEXT NOT NULL DEFAULT 'info',
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                "isRead" BOOLEAN NOT NULL DEFAULT FALSE,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            CREATE INDEX IF NOT EXISTS "idx_social_notif_club"
                ON "SocialNotification" ("clubId", "isRead", "createdAt" DESC);
        `);

        _ready = true;
        return true;
    } catch (err) {
        console.error('[socialComposerSchema] Error asegurando tablas:', err.message);
        return false;
    }
}

export function resetSocialComposerSchemaCache() {
    _ready = false;
}

export default { ensureSocialComposerSchema, OWNED_COLUMNS, resetSocialComposerSchemaCache };
