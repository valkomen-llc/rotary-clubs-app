// ════════════════════════════════════════════════════════════════════════════
// Compositor Social — Worker Persistente y Planificador Backend (v4.1419.0)
//
// Ejecuta publicaciones inmediatas y programadas de forma completamente
// independiente del navegador:
//   - Bloqueo atómico por destino (`lockedAt`, `lockedBy`)
//   - Recuperación tras reinicios o caídas (locks > 10 min)
//   - Idempotencia y verificación en Meta ante fallos de red ambiguos
//   - Clasificación de errores: temporales (backoff exponencial) vs intervención
//   - Política de publicaciones atrasadas (`overduePolicy`: pause | publish)
//   - Aislamiento por destino: si Facebook publica e Instagram falla, Facebook
//     queda `published` intacto y sólo Instagram reintenta o pide intervención
//   - Bitácora en `SocialPostAttempt`, `SocialPostEvent` y `SocialNotification`
// ════════════════════════════════════════════════════════════════════════════

import crypto from 'crypto';
import db from './db.js';
import prisma from './prisma.js';
import { decryptToken } from './tokenCrypto.js';
import { ensureSocialComposerSchema } from './ensureSocialComposerSchema.js';
import {
    classifyPublishError,
    computeNextRetryAt,
    evaluateOverduePolicy,
    foldPostStatus,
    validateTargetAgainstCapability,
    canUseNativeMetaSchedule,
    DEFAULT_MAX_ATTEMPTS,
} from './socialComposerSpec.js';
import {
    publishRichContentToTarget,
    verifyRecentMetaPublication,
} from '../services/socialPublishService.js';

const uid = () => crypto.randomUUID();
const WORKER_INSTANCE_ID = `worker-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
const LOCK_STALE_MINUTES = 10;

export const recordPostEvent = async ({ postId, targetId = null, clubId, userId = null, kind, message = '', detail = null }) => {
    try {
        await db.query(
            `INSERT INTO "SocialPostEvent" (id, "postId", "targetId", "clubId", "userId", kind, message, detail)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [uid(), postId, targetId, clubId, userId, kind, message, detail ? JSON.stringify(detail) : null]
        );
    } catch (e) {
        console.warn('[socialComposerWorker] recordPostEvent:', e.message);
    }
};

export const createStudioNotification = async ({
    clubId, userId = null, postId = null, targetId = null, accountId = null,
    kind, severity = 'info', title, message,
}) => {
    try {
        await db.query(
            `INSERT INTO "SocialNotification" (id, "clubId", "userId", "postId", "targetId", "accountId", kind, severity, title, message)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [uid(), clubId, userId, postId, targetId, accountId, kind, severity, title, message]
        );
    } catch (e) {
        console.warn('[socialComposerWorker] createStudioNotification:', e.message);
    }
};

const recordAttempt = async ({
    postId, targetId, clubId, attemptNumber, stage, status, endpoint = null,
    httpStatus = null, metaCode = null, metaSubcode = null, metaMessage = null,
    externalId = null, containerId = null, durationMs = 0, detail = null,
}) => {
    try {
        await db.query(
            `INSERT INTO "SocialPostAttempt"
             (id, "postId", "targetId", "clubId", "attemptNumber", stage, status, provider, endpoint, "httpStatus", "metaCode", "metaSubcode", "metaMessage", "externalId", "containerId", "durationMs", detail)
             VALUES ($1,$2,$3,$4,$5,$6,$7,'meta',$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
            [
                uid(), postId, targetId, clubId, attemptNumber, stage, status, endpoint,
                httpStatus, metaCode != null ? String(metaCode) : null, metaSubcode != null ? String(metaSubcode) : null,
                metaMessage, externalId, containerId, durationMs, detail ? JSON.stringify(detail) : null,
            ]
        );
    } catch (e) {
        console.warn('[socialComposerWorker] recordAttempt:', e.message);
    }
};

/** Recomputa y guarda el estado consolidado del SocialPost padre a partir de sus destinos. */
export const syncParentPostStatus = async (postId) => {
    const { rows: targets } = await db.query(
        `SELECT status, "publishedAt" FROM "SocialPostTarget" WHERE "postId" = $1`,
        [postId]
    );
    const nextStatus = foldPostStatus(targets);
    const firstPub = targets.map(t => t.publishedAt).filter(Boolean).sort()[0] || null;
    await db.query(
        `UPDATE "SocialPost"
            SET status = $2,
                "publishedAt" = COALESCE("publishedAt", $3),
                "updatedAt" = NOW()
          WHERE id = $1`,
        [postId, nextStatus, firstPub]
    );
    return nextStatus;
};

/**
 * Ejecuta UN destino individual (`SocialPostTarget`) con:
 *   - lock atómico anti-concurrencia
 *   - verificación anti-duplicado en Meta si ya hubo intentos previos o containerId
 *   - actualización de etapas reales (`preparing` → `uploading` → `processing` → `publishing` → `published`)
 *   - clasificación de error + backoff exponencial o notificación de intervención
 */
export const executeSocialPostTarget = async (targetId, {
    workerId = WORKER_INSTANCE_ID,
    now = new Date(),
    forceOverdue = false,
    useNativeScheduling = false,
    publishFn = publishRichContentToTarget,
    verifyFn = verifyRecentMetaPublication,
} = {}) => {
    await ensureSocialComposerSchema();
    const t0 = Date.now();

    // 1) Bloqueo atómico optimista (también recupera locks huérfanos > 10 min)
    const { rows: lockedRows } = await db.query(
        `UPDATE "SocialPostTarget"
            SET status = 'preparing',
                "lockedAt" = NOW(),
                "lockedBy" = $2,
                "attemptCount" = "attemptCount" + 1,
                "updatedAt" = NOW()
          WHERE id = $1
            AND status IN ('pending', 'scheduled', 'preparing', 'uploading', 'processing', 'publishing')
            AND (
                status IN ('pending', 'scheduled')
                OR "lockedAt" IS NULL
                OR "lockedAt" < NOW() - INTERVAL '${LOCK_STALE_MINUTES} minutes'
            )
          RETURNING *`,
        [targetId, workerId]
    );

    if (!lockedRows.length) {
        return { skipped: true, reason: 'already_locked_or_terminal', targetId };
    }

    const target = lockedRows[0];
    const attemptNumber = Number(target.attemptCount || 1);

    // 2) Cargar publicación padre + archivos multimedia
    const { rows: postRows } = await db.query(`SELECT * FROM "SocialPost" WHERE id = $1`, [target.postId]);
    const post = postRows[0];
    if (!post) {
        await db.query(
            `UPDATE "SocialPostTarget" SET status = 'error', "lockedAt" = NULL, "errorMessage" = 'Publicación padre no encontrada', "updatedAt" = NOW() WHERE id = $1`,
            [targetId]
        );
        return { ok: false, targetId, error: 'Publicación padre no encontrada' };
    }

    // 3) Evaluar política de publicaciones atrasadas (salvo reintento forzado o inmediato)
    if (!forceOverdue && !useNativeScheduling && target.scheduledFor && attemptNumber === 1) {
        const overdueEval = evaluateOverduePolicy({
            scheduledFor: target.scheduledFor,
            now,
            overduePolicy: post.overduePolicy || 'pause',
        });
        if (overdueEval.action === 'pause') {
            await db.query(
                `UPDATE "SocialPostTarget"
                    SET status = 'overdue_paused',
                        "lockedAt" = NULL,
                        "lockedBy" = NULL,
                        "errorCategory" = 'intervention',
                        "errorMessage" = $2,
                        "updatedAt" = NOW()
                  WHERE id = $1`,
                [targetId, overdueEval.reason]
            );
            await recordPostEvent({
                postId: post.id, targetId, clubId: post.clubId,
                kind: 'overdue_paused', message: overdueEval.reason,
                detail: { delayMinutes: overdueEval.delayMinutes },
            });
            await createStudioNotification({
                clubId: post.clubId, userId: post.userId, postId: post.id, targetId, accountId: target.accountId,
                kind: 'overdue_paused', severity: 'warning',
                title: 'Publicación programada atrasada en pausa',
                message: `${target.accountName || target.platform}: ${overdueEval.reason}`,
            });
            await syncParentPostStatus(post.id);
            return { ok: false, targetId, status: 'overdue_paused', error: overdueEval.reason };
        }
    }

    const { rows: mediaRows } = await db.query(
        `SELECT * FROM "SocialPostMedia" WHERE "postId" = $1 ORDER BY "sortOrder" ASC`,
        [post.id]
    );

    const effectiveFormat = target.formatOverride || post.format || 'image';
    const effectiveCopy = (target.copy && target.copy.trim().length > 0) ? target.copy : (post.generalCopy || '');
    const effectiveLink = target.linkUrl || post.linkUrl || null;
    const effectiveMedia = Array.isArray(target.mediaOverride) && target.mediaOverride.length > 0
        ? target.mediaOverride
        : mediaRows.filter(m => !m.targetPlatform || m.targetPlatform === 'all' || m.targetPlatform === target.platform);
    const effectiveCover = target.coverUrl || effectiveMedia[0]?.coverUrl || null;

    // 4) Cargar cuenta social real y verificar aislamiento multi-tenant
    const account = await prisma.socialAccount.findUnique({ where: { id: target.accountId } });
    if (!account || (account.clubId && post.clubId && account.clubId !== post.clubId)) {
        const msg = !account ? 'La cuenta social ya no existe o fue desconectada.' : 'Cuenta fuera del alcance de la organización.';
        await db.query(
            `UPDATE "SocialPostTarget"
                SET status = 'needs_intervention', "lockedAt" = NULL, "lockedBy" = NULL,
                    "errorCategory" = 'intervention', "errorMessage" = $2, "updatedAt" = NOW()
              WHERE id = $1`,
            [targetId, msg]
        );
        await recordAttempt({ postId: post.id, targetId, clubId: post.clubId, attemptNumber, stage: 'validate', status: 'failed', metaMessage: msg, durationMs: Date.now() - t0 });
        await createStudioNotification({
            clubId: post.clubId, userId: post.userId, postId: post.id, targetId, accountId: target.accountId,
            kind: 'account_disconnected', severity: 'error',
            title: 'Cuenta social requiere atención', message: msg,
        });
        await syncParentPostStatus(post.id);
        return { ok: false, targetId, status: 'needs_intervention', error: msg };
    }

    // 5) Validación previa con la matriz dinámica
    const validation = validateTargetAgainstCapability({
        platform: account.platform,
        format: effectiveFormat,
        copy: effectiveCopy,
        linkUrl: effectiveLink || '',
        media: effectiveMedia,
        account: {
            tokenVersion: account.tokenVersion,
            status: account.status,
            permissions: account.permissions,
            metadata: account.metadata,
            needsReconnect: account.tokenVersion === 0 || account.status !== 'active',
        },
    });
    if (!validation.ok) {
        const msg = validation.blockers.join(' ');
        await db.query(
            `UPDATE "SocialPostTarget"
                SET status = 'needs_intervention', "lockedAt" = NULL, "lockedBy" = NULL,
                    "errorCategory" = 'intervention', "errorMessage" = $2, "updatedAt" = NOW()
              WHERE id = $1`,
            [targetId, msg]
        );
        await recordAttempt({ postId: post.id, targetId, clubId: post.clubId, attemptNumber, stage: 'validate', status: 'failed', metaMessage: msg, durationMs: Date.now() - t0 });
        await createStudioNotification({
            clubId: post.clubId, userId: post.userId, postId: post.id, targetId, accountId: account.id,
            kind: 'validation_failed', severity: 'error',
            title: `Publicación bloqueada en ${account.accountName || account.platform}`,
            message: msg,
        });
        await syncParentPostStatus(post.id);
        return { ok: false, targetId, status: 'needs_intervention', error: msg };
    }

    let decryptedToken = null;
    try {
        decryptedToken = decryptToken(account.accessToken);
    } catch {
        const msg = 'No se pudo descifrar el token de la cuenta. Reconecta la cuenta en Cuentas Sociales.';
        await db.query(
            `UPDATE "SocialPostTarget"
                SET status = 'needs_intervention', "lockedAt" = NULL, "lockedBy" = NULL,
                    "errorCategory" = 'intervention', "errorCode" = '190', "errorMessage" = $2, "updatedAt" = NOW()
              WHERE id = $1`,
            [targetId, msg]
        );
        await createStudioNotification({
            clubId: post.clubId, userId: post.userId, postId: post.id, targetId, accountId: account.id,
            kind: 'reconnect_needed', severity: 'error',
            title: `Reconectar ${account.accountName || account.platform}`,
            message: msg,
        });
        await syncParentPostStatus(post.id);
        return { ok: false, targetId, status: 'needs_intervention', error: msg };
    }

    // 6) Protección anti-duplicados antes de reintentar (si ya hubo intento previo o containerId)
    let resumeContainerId = target.containerId || null;
    if (attemptNumber > 1 || resumeContainerId) {
        const check = await verifyFn({
            account,
            decryptedToken,
            copy: effectiveCopy,
            containerId: resumeContainerId,
            sinceIso: target.updatedAt,
        });
        if (check?.alreadyPublished) {
            await db.query(
                `UPDATE "SocialPostTarget"
                    SET status = 'published',
                        "externalId" = COALESCE($2, "externalId"),
                        "externalUrl" = COALESCE($3, "externalUrl"),
                        "publishedAt" = COALESCE("publishedAt", NOW()),
                        "lockedAt" = NULL, "lockedBy" = NULL,
                        "errorCategory" = NULL, "errorMessage" = NULL,
                        "updatedAt" = NOW()
                  WHERE id = $1`,
                [targetId, check.externalId || null, check.externalUrl || null]
            );
            await recordAttempt({
                postId: post.id, targetId, clubId: post.clubId, attemptNumber,
                stage: 'verify_idempotent', status: 'succeeded',
                externalId: check.externalId, durationMs: Date.now() - t0,
                detail: { deduplicated: true },
            });
            await recordPostEvent({
                postId: post.id, targetId, clubId: post.clubId,
                kind: 'published', message: `Publicación confirmada en Meta sin duplicar (${account.accountName || account.platform}).`,
                detail: { externalId: check.externalId, deduplicated: true },
            });
            await syncParentPostStatus(post.id);
            return { ok: true, targetId, status: 'published', externalId: check.externalId, externalUrl: check.externalUrl, deduplicated: true };
        }
        if (check?.resumeContainerId) {
            resumeContainerId = check.resumeContainerId;
        }
    }

    // 7) Actualizar etapas reales durante la llamada a Meta
    const onStage = async (stage) => {
        if (!['preparing', 'uploading', 'processing', 'publishing'].includes(stage)) return;
        await db.query(
            `UPDATE "SocialPostTarget" SET status = $2, "updatedAt" = NOW() WHERE id = $1`,
            [targetId, stage]
        ).catch(() => {});
    };

    const scheduledTimestamp = (useNativeScheduling && target.scheduledFor && canUseNativeMetaSchedule({
        platform: account.platform, format: effectiveFormat, scheduledFor: target.scheduledFor, now,
    }))
        ? Math.floor(new Date(target.scheduledFor).getTime() / 1000)
        : null;

    // 8) Ejecutar publicación real en Meta
    const result = await publishFn({
        account,
        decryptedToken,
        format: effectiveFormat,
        copy: effectiveCopy,
        linkUrl: effectiveLink,
        media: effectiveMedia,
        coverUrl: effectiveCover,
        scheduledTimestamp,
        existingContainerId: resumeContainerId,
        onStage,
    });

    const durationMs = Date.now() - t0;

    if (result?.ok) {
        const finalStatus = result.nativeScheduled ? 'scheduled' : 'published';
        await db.query(
            `UPDATE "SocialPostTarget"
                SET status = $2,
                    "externalId" = COALESCE($3, "externalId"),
                    "externalUrl" = COALESCE($4, "externalUrl"),
                    "containerId" = COALESCE($5, "containerId"),
                    "metaScheduledId" = COALESCE($6, "metaScheduledId"),
                    "useNativeSchedule" = $7,
                    "publishedAt" = CASE WHEN $2 = 'published' THEN NOW() ELSE "publishedAt" END,
                    "lockedAt" = NULL, "lockedBy" = NULL,
                    "nextRetryAt" = NULL,
                    "errorCategory" = NULL, "errorCode" = NULL, "errorSubcode" = NULL, "errorMessage" = NULL,
                    "updatedAt" = NOW()
              WHERE id = $1`,
            [
                targetId,
                finalStatus,
                result.externalId || null,
                result.externalUrl || null,
                result.containerId || null,
                result.metaScheduledId || null,
                !!result.nativeScheduled,
            ]
        );
        await prisma.socialAccount.update({
            where: { id: account.id },
            data: { lastVerifiedAt: new Date(), status: 'active' },
        }).catch(() => {});

        await recordAttempt({
            postId: post.id, targetId, clubId: post.clubId, attemptNumber,
            stage: result.nativeScheduled ? 'native_schedule' : 'publish',
            status: 'succeeded', endpoint: result.endpoint || null, httpStatus: 200,
            externalId: result.externalId || null, containerId: result.containerId || null, durationMs,
        });
        await recordPostEvent({
            postId: post.id, targetId, clubId: post.clubId,
            kind: result.nativeScheduled ? 'scheduled' : 'published',
            message: result.nativeScheduled
                ? `Programada nativamente en ${account.accountName || account.platform}`
                : `Publicada correctamente en ${account.accountName || account.platform}`,
            detail: { externalId: result.externalId, externalUrl: result.externalUrl },
        });
        await createStudioNotification({
            clubId: post.clubId, userId: post.userId, postId: post.id, targetId, accountId: account.id,
            kind: result.nativeScheduled ? 'post_scheduled' : 'post_published',
            severity: 'success',
            title: result.nativeScheduled ? 'Publicación programada en Meta' : 'Publicación completada',
            message: `${account.accountName || account.platform}: ${post.title || effectiveCopy.slice(0, 80) || 'Publicación'}`,
        });
        await syncParentPostStatus(post.id);
        return {
            ok: true,
            targetId,
            status: finalStatus,
            externalId: result.externalId || null,
            externalUrl: result.externalUrl || null,
            nativeScheduled: !!result.nativeScheduled,
        };
    }

    // 9) Manejo clasificado de fallos (temporal con backoff vs requiere intervención)
    const classified = classifyPublishError({
        code: result?.code ?? null,
        subcode: result?.subcode ?? null,
        httpStatus: result?.httpStatus ?? null,
        message: result?.error || 'Error desconocido al publicar en Meta',
        retryHint: !!result?.retryHint,
    });
    const maxAttempts = Number(target.maxAttempts || DEFAULT_MAX_ATTEMPTS);
    const canRetry = classified.canRetryAutomatically && attemptNumber < maxAttempts;
    const nextRetryAt = canRetry ? computeNextRetryAt(attemptNumber, now) : null;
    const nextStatus = canRetry
        ? 'scheduled'
        : (classified.category === 'intervention' ? 'needs_intervention' : 'error');

    await db.query(
        `UPDATE "SocialPostTarget"
            SET status = $2,
                "containerId" = COALESCE($3, "containerId"),
                "lockedAt" = NULL, "lockedBy" = NULL,
                "nextRetryAt" = $4,
                "errorCategory" = $5,
                "errorCode" = $6,
                "errorSubcode" = $7,
                "errorMessage" = $8,
                "updatedAt" = NOW()
          WHERE id = $1`,
        [
            targetId,
            nextStatus,
            result?.containerId || null,
            nextRetryAt,
            classified.category,
            result?.code != null ? String(result.code) : null,
            result?.subcode != null ? String(result.subcode) : null,
            result?.error || classified.reason,
        ]
    );

    // Si Meta reportó token expirado (190), actualizar estado de la cuenta para alertar
    if (Number(result?.code) === 190) {
        await prisma.socialAccount.update({
            where: { id: account.id },
            data: { status: 'expired' },
        }).catch(() => {});
    }

    await recordAttempt({
        postId: post.id, targetId, clubId: post.clubId, attemptNumber,
        stage: 'publish', status: canRetry ? 'retrying' : 'failed',
        endpoint: result?.endpoint || null, httpStatus: result?.httpStatus ?? null,
        metaCode: result?.code ?? null, metaSubcode: result?.subcode ?? null,
        metaMessage: result?.error || classified.reason,
        containerId: result?.containerId || null, durationMs,
        detail: { category: classified.category, nextRetryAt: nextRetryAt?.toISOString() || null },
    });
    await recordPostEvent({
        postId: post.id, targetId, clubId: post.clubId,
        kind: canRetry ? 'retry_scheduled' : 'failed',
        message: `${account.accountName || account.platform}: ${result?.error || classified.reason}`,
        detail: { category: classified.category, actionHint: classified.actionHint, nextRetryAt },
    });

    if (!canRetry) {
        await createStudioNotification({
            clubId: post.clubId, userId: post.userId, postId: post.id, targetId, accountId: account.id,
            kind: Number(result?.code) === 190 ? 'reconnect_needed' : (classified.category === 'intervention' ? 'needs_intervention' : 'post_failed'),
            severity: 'error',
            title: classified.category === 'intervention'
                ? `Requiere intervención: ${account.accountName || account.platform}`
                : `Error al publicar en ${account.accountName || account.platform}`,
            message: `${result?.error || classified.reason} ${classified.actionHint}`,
        });
    }

    await syncParentPostStatus(post.id);
    return {
        ok: false,
        targetId,
        status: nextStatus,
        errorCategory: classified.category,
        error: result?.error || classified.reason,
        actionHint: classified.actionHint,
        nextRetryAt: nextRetryAt?.toISOString() || null,
    };
};

/**
 * Tick del planificador backend (invocado por `/api/cron/publish-scheduled` cada minuto).
 * Busca destinos programados vencidos o con reintento vencido, y locks huérfanos tras reinicios.
 */
export const runComposerScheduledTargetsDue = async ({ now = new Date(), limit = 25, timeBudgetMs = 45_000 } = {}) => {
    const ready = await ensureSocialComposerSchema();
    if (!ready) return { processed: 0, results: [], error: 'schema_not_ready' };

    const deadline = Date.now() + timeBudgetMs;

    // 1) Destinos nativos de Meta cuya hora ya pasó: pasarlos a publicados si Meta los tenía agendados
    const { rows: nativeDue } = await db.query(
        `SELECT id, "postId", "metaScheduledId"
           FROM "SocialPostTarget"
          WHERE status = 'scheduled'
            AND "useNativeSchedule" = TRUE
            AND "metaScheduledId" IS NOT NULL
            AND "scheduledFor" <= $1
          LIMIT 25`,
        [now]
    );
    for (const row of nativeDue) {
        await db.query(
            `UPDATE "SocialPostTarget"
                SET status = 'published',
                    "publishedAt" = COALESCE("publishedAt", "scheduledFor", NOW()),
                    "updatedAt" = NOW()
              WHERE id = $1`,
            [row.id]
        );
        await syncParentPostStatus(row.postId);
    }

    // 2) Destinos gestionados por nuestro planificador backend (due + retries + locks huérfanos)
    const { rows: due } = await db.query(
        `SELECT id
           FROM "SocialPostTarget"
          WHERE "useNativeSchedule" = FALSE
            AND (
                (
                    status IN ('scheduled', 'pending')
                    AND (
                        ("nextRetryAt" IS NOT NULL AND "nextRetryAt" <= $1)
                        OR ("nextRetryAt" IS NULL AND ("scheduledFor" IS NULL OR "scheduledFor" <= $1))
                    )
                )
                OR (
                    status IN ('preparing', 'uploading', 'processing', 'publishing')
                    AND "lockedAt" < NOW() - INTERVAL '${LOCK_STALE_MINUTES} minutes'
                )
            )
          ORDER BY COALESCE("nextRetryAt", "scheduledFor", "createdAt") ASC
          LIMIT $2`,
        [now, limit]
    );

    const results = [];
    for (const row of due) {
        if (Date.now() > deadline) break;
        const outcome = await executeSocialPostTarget(row.id, { now });
        results.push(outcome);
    }

    return {
        processed: results.length,
        nativeConfirmed: nativeDue.length,
        results,
    };
};

export default {
    executeSocialPostTarget,
    runComposerScheduledTargetsDue,
    syncParentPostStatus,
    recordPostEvent,
    createStudioNotification,
};
