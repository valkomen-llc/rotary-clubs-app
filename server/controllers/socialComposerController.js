// ════════════════════════════════════════════════════════════════════════════
// Compositor Integral de Redes Sociales — Controlador API (v4.1419.0)
//
// Expone la gestión completa de publicaciones, programación, calendario
// editorial, cuentas enriquecidas, fuentes multimedia unificadas, entidades
// institucionales, asistente de copies con IA, notificaciones y métricas reales.
//
// Seguridad multi-tenant: TODA lectura y escritura valida pertenencia al
// `clubId` resuelto por `resolveTenantScope` + permisos RBAC diferenciados.
// Ninguna respuesta expone tokens ni secretos.
// ════════════════════════════════════════════════════════════════════════════

import crypto from 'crypto';
import db from '../lib/db.js';
import prisma from '../lib/prisma.js';
import { decryptToken } from '../lib/tokenCrypto.js';
import { resolveTenantScope } from '../lib/contentStudioFeatures.js';
import { ensureSocialComposerSchema } from '../lib/ensureSocialComposerSchema.js';
import {
    PUBLISH_GRAPH_VERSION,
    FORMAT_IDS,
    FORMAT_META,
    PLATFORM_CAPABILITIES,
    EDITORIAL_COPY_RANGES,
    COPY_OBJECTIVES,
    COPY_TONES,
    COPY_LENGTHS,
    TARGET_STATUS_META,
    validatePublicationForTargets,
    buildTargetIdempotencyKey,
    canUseNativeMetaSchedule,
    foldPostStatus,
} from '../lib/socialComposerSpec.js';
import {
    executeSocialPostTarget,
    syncParentPostStatus,
    recordPostEvent,
    createStudioNotification,
} from '../lib/socialComposerWorker.js';
import {
    generateSocialCopiesWithAI,
    transformSocialCopyWithAI,
} from '../lib/socialCopyAgent.js';
import { fetchPublicationMetricsFromMeta } from '../services/socialPublishService.js';

console.log('[socialComposer] Controlador cargado — v4.1419.0');

const uid = () => crypto.randomUUID();
const str = (v) => (typeof v === 'string' ? v.trim() : '');

// ── Permisos diferenciados por rol ──────────────────────────────────────────
// Superadministrador, Administrador del club, Responsable de comunicaciones,
// Editor de contenido, Usuario autorizado para publicar.
export const resolveComposerPermissions = (user) => {
    const role = str(user?.role).toLowerCase();
    const perms = new Set(Array.isArray(user?.permissions) ? user.permissions.map(p => String(p).toLowerCase()) : []);
    const isAdmin = ['administrator', 'super_admin', 'superadmin', 'club_admin', 'district_admin', 'president'].includes(role);
    const isComms = ['communications', 'public_image', 'imagen_publica', 'social_manager'].includes(role);
    const isEditor = ['editor', 'content_editor', 'secretary'].includes(role);

    const canView = isAdmin || isComms || isEditor || perms.has('content_studio') || perms.has('content_studio.view') || perms.has('social.view');
    const canEdit = isAdmin || isComms || isEditor || perms.has('content_studio') || perms.has('content_studio.create') || perms.has('content_studio.edit') || perms.has('social.create');
    const canPublish = isAdmin || isComms || perms.has('content_studio') || perms.has('content_studio.publish') || perms.has('social.publish') || perms.has('social.manage');
    const canManageAccounts = isAdmin || perms.has('social.manage');

    return { canView, canEdit, canPublish, canManageAccounts, role };
};

const requireAction = (req, res, action) => {
    const p = resolveComposerPermissions(req.user);
    if (action === 'view' && !p.canView) {
        res.status(403).json({ error: 'No tienes permiso para ver el Compositor de Publicaciones.' });
        return false;
    }
    if (action === 'edit' && !p.canEdit) {
        res.status(403).json({ error: 'Tu perfil no tiene permiso para crear o editar publicaciones.' });
        return false;
    }
    if (action === 'publish' && !p.canPublish) {
        res.status(403).json({ error: 'Tu perfil puede guardar borradores, pero no está autorizado para publicar o programar en redes sociales.' });
        return false;
    }
    return true;
};

const resolveClubForWrite = async (req) => {
    const scope = await resolveTenantScope(req);
    const clubId = scope.primaryClubId || req.body?.clubId || req.query?.clubId || req.user?.clubId || null;
    return { scope, clubId };
};

const tenantWhereClause = (scope, col = '"clubId"', paramIndex = 1) => {
    if (scope.isGlobal) return { sql: '1=1', params: [] };
    return { sql: `${col} = ANY($${paramIndex}::text[])`, params: [scope.clubIds] };
};

// ── GET /api/social-composer/capabilities ───────────────────────────────────
export const getCapabilities = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    res.json({
        graphVersion: PUBLISH_GRAPH_VERSION,
        formats: FORMAT_META,
        formatOrder: FORMAT_IDS,
        platforms: PLATFORM_CAPABILITIES,
        editorialRanges: EDITORIAL_COPY_RANGES,
        objectives: COPY_OBJECTIVES,
        tones: COPY_TONES,
        lengths: COPY_LENGTHS,
        statusMeta: TARGET_STATUS_META,
        permissions: resolveComposerPermissions(req.user),
        defaultTimezone: 'America/Bogota',
    });
};

// ── GET /api/social-composer/accounts ───────────────────────────────────────
// Reutiliza SocialAccount existente, devolviendo estado real, capacidades por
// formato, permisos concedidos y necesidad de reconexión (NUNCA tokens).
export const getComposerAccounts = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        const scope = await resolveTenantScope(req);
        const where = {};
        if (!scope.isGlobal) {
            where.clubId = { in: scope.clubIds };
        } else if (req.query.clubId) {
            where.clubId = String(req.query.clubId).trim();
        }
        const accounts = await prisma.socialAccount.findMany({
            where,
            orderBy: [{ platform: 'asc' }, { accountName: 'asc' }],
            include: { club: { select: { id: true, name: true } } },
        });

        const enriched = accounts
            .filter(a => ['facebook', 'instagram'].includes(a.platform))
            .map(a => {
                const tasks = Array.isArray(a.metadata?.tasks) ? a.metadata.tasks : [];
                const missingTask = a.platform === 'facebook' && tasks.length > 0
                    && !tasks.some(t => ['CREATE_CONTENT', 'MANAGE'].includes(String(t).toUpperCase()));
                const needsReconnect = a.tokenVersion === 0 || a.status !== 'active' || a.metadata?.cannotPublish === true || missingTask;
                const platCap = PLATFORM_CAPABILITIES[a.platform];
                const perms = Array.isArray(a.permissions) ? a.permissions : [];
                const formatSupport = {};
                for (const fmt of FORMAT_IDS) {
                    const fc = platCap?.formats?.[fmt];
                    formatSupport[fmt] = {
                        supported: !!fc?.supported,
                        reason: fc?.reason || null,
                        alternative: fc?.alternative || null,
                    };
                }
                const username = a.metadata?.igUsername || a.metadata?.username || null;
                return {
                    id: a.id,
                    clubId: a.clubId,
                    club: a.club || null,
                    platform: a.platform,
                    accountName: a.accountName || username || a.platform,
                    username,
                    avatar: a.avatar || null,
                    status: a.status,
                    needsReconnect,
                    reconnectReason: missingTask
                        ? 'Falta permiso CREATE_CONTENT / MANAGE en la Página.'
                        : (a.tokenVersion === 0 ? 'Token legado sin cifrar; requiere reconexión.' : (a.status !== 'active' ? `Estado actual: ${a.status}` : null)),
                    permissions: perms,
                    lastVerifiedAt: a.lastVerifiedAt,
                    expiresAt: a.expiresAt,
                    accountType: a.platform === 'instagram'
                        ? (a.metadata?.directConnect ? 'Instagram Profesional (Login directo)' : 'Instagram Business / Creator')
                        : (a.metadata?.category || 'Página de Facebook'),
                    capabilities: formatSupport,
                };
            });

        res.json({ accounts: enriched, graphVersion: PUBLISH_GRAPH_VERSION });
    } catch (e) {
        console.error('[socialComposer] getComposerAccounts:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── GET /api/social-composer/entities ───────────────────────────────────────
// Lista proyectos, eventos, programas, campañas, noticias y Rotary en Acción
// del tenant actual para asociar a una publicación.
export const getAssociableEntities = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        const scope = await resolveTenantScope(req);
        const q = str(req.query.q).toLowerCase();
        const clubFilterPrisma = scope.isGlobal ? {} : { clubId: { in: scope.clubIds } };

        const [projects, events, posts] = await Promise.all([
            prisma.project.findMany({
                where: clubFilterPrisma,
                orderBy: { createdAt: 'desc' },
                take: 40,
                select: { id: true, title: true, status: true, category: true },
            }).catch(() => []),
            prisma.calendarEvent.findMany({
                where: clubFilterPrisma,
                orderBy: { startDate: 'desc' },
                take: 40,
                select: { id: true, title: true, startDate: true, location: true, type: true },
            }).catch(() => []),
            prisma.post.findMany({
                where: clubFilterPrisma,
                orderBy: { createdAt: 'desc' },
                take: 30,
                select: { id: true, title: true, slug: true, category: true, publishedAt: true },
            }).catch(() => []),
        ]);

        // Tablas runtime (degradan suavemente si no existen aún en entornos nuevos)
        const { sql: clubWhereSql, params: clubWhereParams } = tenantWhereClause(scope, '"clubId"', 1);

        const [eventEditions, campaigns, programs, rotaryActions] = await Promise.all([
            db.query(
                `SELECT id, name, slug, "startDate", city FROM "EventEdition" WHERE ${clubWhereSql} ORDER BY "createdAt" DESC LIMIT 30`,
                clubWhereParams
            ).then(r => r.rows).catch(() => []),
            db.query(
                `SELECT id, title, slug, status FROM "ContributionCampaign" WHERE ${clubWhereSql} ORDER BY "createdAt" DESC LIMIT 30`,
                clubWhereParams
            ).then(r => r.rows).catch(() => []),
            db.query(
                `SELECT id, name, slug FROM "Program" ORDER BY "createdAt" DESC LIMIT 20`
            ).then(r => r.rows).catch(() => []),
            db.query(
                `SELECT id, title, category, "createdAt" FROM "ContributionSubmission" WHERE ${clubWhereSql} ORDER BY "createdAt" DESC LIMIT 30`,
                clubWhereParams
            ).then(r => r.rows).catch(() => []),
        ]);

        const items = [
            ...eventEditions.map(e => ({
                entityType: 'event',
                entityId: e.id,
                label: e.name,
                meta: [e.city, e.startDate ? new Date(e.startDate).toLocaleDateString('es-CO') : null].filter(Boolean).join(' · '),
            })),
            ...events.map(e => ({
                entityType: 'event',
                entityId: e.id,
                label: e.title,
                meta: [e.location, e.startDate ? new Date(e.startDate).toLocaleDateString('es-CO') : null].filter(Boolean).join(' · '),
            })),
            ...projects.map(p => ({
                entityType: 'project',
                entityId: p.id,
                label: p.title,
                meta: p.category || p.status || 'Proyecto',
            })),
            ...campaigns.map(c => ({
                entityType: 'campaign',
                entityId: c.id,
                label: c.title,
                meta: c.status || 'Campaña de contribución',
            })),
            ...programs.map(p => ({
                entityType: 'program',
                entityId: p.id,
                label: p.name,
                meta: 'Programa institucional',
            })),
            ...posts.map(p => ({
                entityType: 'news',
                entityId: p.id,
                label: p.title,
                meta: p.category || 'Noticia',
            })),
            ...rotaryActions.map(a => ({
                entityType: 'rotary_in_action',
                entityId: a.id,
                label: a.title || 'Historia Rotary en Acción',
                meta: a.category || 'Rotary en Acción',
            })),
        ];

        const filtered = q ? items.filter(it => `${it.label} ${it.meta}`.toLowerCase().includes(q)) : items;
        res.json({ entities: filtered });
    } catch (e) {
        console.error('[socialComposer] getAssociableEntities:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── GET /api/social-composer/media-sources ──────────────────────────────────
// Selector unificado de archivos: Biblioteca Multimedia, Generador IA, Reels IA,
// Video Informes, Fotos de Proyectos, Galerías de Eventos, Noticias e Infografías.
export const getMediaSources = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        const scope = await resolveTenantScope(req);
        const source = str(req.query.source) || 'all';
        const q = str(req.query.q).toLowerCase();
        const mediaTypeFilter = str(req.query.type); // image | video | ''
        const clubFilterPrisma = scope.isGlobal ? {} : { clubId: { in: scope.clubIds } };
        const { sql: clubWhereSql, params: clubWhereParams } = tenantWhereClause(scope, '"clubId"', 1);

        const items = [];

        if (source === 'all' || source === 'library') {
            const media = await prisma.media.findMany({
                where: {
                    ...clubFilterPrisma,
                    type: { in: ['image', 'video'] },
                },
                orderBy: { createdAt: 'desc' },
                take: 80,
                select: { id: true, filename: true, url: true, type: true, size: true, createdAt: true },
            }).catch(() => []);
            for (const m of media) {
                items.push({
                    id: `media:${m.id}`,
                    mediaId: m.id,
                    url: m.url,
                    thumbUrl: m.url,
                    filename: m.filename || 'archivo',
                    mediaType: m.type === 'video' ? 'video' : 'image',
                    sizeBytes: m.size || null,
                    sourceType: 'library',
                    sourceLabel: 'Biblioteca Multimedia',
                    createdAt: m.createdAt,
                });
            }
        }

        if (source === 'all' || source === 'reels') {
            const { rows: reels } = await db.query(
                `SELECT id, title, "videoUrl", "thumbnailUrl", "durationSec", status, "createdAt"
                   FROM "ReelProject"
                  WHERE ${clubWhereSql} AND "videoUrl" IS NOT NULL
                  ORDER BY "createdAt" DESC
                  LIMIT 40`,
                clubWhereParams
            ).catch(() => ({ rows: [] }));
            for (const r of reels) {
                items.push({
                    id: `reel:${r.id}`,
                    mediaId: null,
                    url: r.videoUrl,
                    thumbUrl: r.thumbnailUrl || null,
                    coverUrl: r.thumbnailUrl || null,
                    filename: `${r.title || 'Reel IA'}.mp4`,
                    mediaType: 'video',
                    durationSec: r.durationSec || null,
                    width: 1080,
                    height: 1920,
                    aspectRatio: 9 / 16,
                    sourceType: 'reels',
                    sourceLabel: 'Reel IA',
                    createdAt: r.createdAt,
                });
            }
        }

        if (source === 'all' || source === 'ai_posts' || source === 'infographics') {
            const aiPubs = await prisma.socialPublication.findMany({
                where: { ...clubFilterPrisma, imageUrl: { not: null } },
                orderBy: { createdAt: 'desc' },
                take: 40,
                select: { id: true, imageUrl: true, imageUrlInstagram: true, generatedBy: true, caption: true, platformCopies: true, createdAt: true },
            }).catch(() => []);
            for (const p of aiPubs) {
                const isInfo = /campaign|infograf/i.test(str(p.generatedBy));
                if (source === 'infographics' && !isInfo) continue;
                items.push({
                    id: `aipost:${p.id}`,
                    mediaId: null,
                    url: p.imageUrl,
                    thumbUrl: p.imageUrl,
                    filename: isInfo ? `Infografía ${p.id.slice(0, 6)}.png` : `Pieza IA ${p.id.slice(0, 6)}.png`,
                    mediaType: 'image',
                    sourceType: isInfo ? 'infographics' : 'ai_posts',
                    sourceLabel: isInfo ? 'Infografías' : 'Generador IA',
                    suggestedCopy: p.caption || p.platformCopies?.facebook?.copy || p.platformCopies?.instagram?.copy || '',
                    createdAt: p.createdAt,
                });
            }
        }

        if (source === 'all' || source === 'projects') {
            const projects = await prisma.project.findMany({
                where: { ...clubFilterPrisma, image: { not: null } },
                orderBy: { createdAt: 'desc' },
                take: 30,
                select: { id: true, title: true, image: true, images: true, createdAt: true },
            }).catch(() => []);
            for (const p of projects) {
                const urls = [p.image, ...(Array.isArray(p.images) ? p.images : [])].filter(Boolean);
                const seen = new Set();
                for (const u of urls) {
                    if (seen.has(u)) continue;
                    seen.add(u);
                    items.push({
                        id: `project:${p.id}:${seen.size}`,
                        mediaId: null,
                        url: u,
                        thumbUrl: u,
                        filename: `${p.title || 'Proyecto'}.jpg`,
                        mediaType: 'image',
                        sourceType: 'projects',
                        sourceLabel: `Proyecto · ${p.title}`,
                        createdAt: p.createdAt,
                    });
                }
            }
        }

        if (source === 'all' || source === 'news') {
            const posts = await prisma.post.findMany({
                where: { ...clubFilterPrisma, image: { not: null } },
                orderBy: { createdAt: 'desc' },
                take: 30,
                select: { id: true, title: true, image: true, createdAt: true },
            }).catch(() => []);
            for (const p of posts) {
                if (!p.image) continue;
                items.push({
                    id: `news:${p.id}`,
                    mediaId: null,
                    url: p.image,
                    thumbUrl: p.image,
                    filename: `${p.title || 'Noticia'}.jpg`,
                    mediaType: 'image',
                    sourceType: 'news',
                    sourceLabel: `Noticia · ${p.title}`,
                    createdAt: p.createdAt,
                });
            }
        }

        if (source === 'all' || source === 'events') {
            const events = await prisma.calendarEvent.findMany({
                where: { ...clubFilterPrisma, image: { not: null } },
                orderBy: { startDate: 'desc' },
                take: 30,
                select: { id: true, title: true, image: true, createdAt: true },
            }).catch(() => []);
            for (const ev of events) {
                if (!ev.image) continue;
                items.push({
                    id: `event:${ev.id}`,
                    mediaId: null,
                    url: ev.image,
                    thumbUrl: ev.image,
                    filename: `${ev.title || 'Evento'}.jpg`,
                    mediaType: 'image',
                    sourceType: 'events',
                    sourceLabel: `Evento · ${ev.title}`,
                    createdAt: ev.createdAt,
                });
            }
        }

        let filtered = items;
        if (mediaTypeFilter) filtered = filtered.filter(i => i.mediaType === mediaTypeFilter);
        if (q) filtered = filtered.filter(i => `${i.filename} ${i.sourceLabel}`.toLowerCase().includes(q));
        filtered.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

        res.json({ items: filtered.slice(0, 150) });
    } catch (e) {
        console.error('[socialComposer] getMediaSources:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── POST /api/social-composer/ai/generate-copy ──────────────────────────────
export const aiGenerateCopy = async (req, res) => {
    if (!requireAction(req, res, 'edit')) return;
    try {
        const { clubId } = await resolveClubForWrite(req);
        const result = await generateSocialCopiesWithAI({
            ...req.body,
            clubId,
            userId: req.user?.id || null,
        });
        res.json({ ok: true, ...result });
    } catch (e) {
        console.error('[socialComposer] aiGenerateCopy:', e);
        res.status(500).json({ error: e.message || 'No se pudo generar el copy con IA.' });
    }
};

// ── POST /api/social-composer/ai/transform-copy ─────────────────────────────
export const aiTransformCopy = async (req, res) => {
    if (!requireAction(req, res, 'edit')) return;
    try {
        const { clubId } = await resolveClubForWrite(req);
        const result = await transformSocialCopyWithAI({
            ...req.body,
            clubId,
            userId: req.user?.id || null,
        });
        res.json({ ok: true, ...result });
    } catch (e) {
        console.error('[socialComposer] aiTransformCopy:', e);
        res.status(500).json({ error: e.message || 'No se pudo procesar el texto con IA.' });
    }
};

// ── Helper: cargar post completo con media, targets, attempts y events ──────
const hydratePosts = async (posts, { includeAudit = false } = {}) => {
    if (!posts.length) return [];
    const ids = posts.map(p => p.id);
    const [mediaRes, targetsRes, attemptsRes, eventsRes] = await Promise.all([
        db.query(`SELECT * FROM "SocialPostMedia" WHERE "postId" = ANY($1::text[]) ORDER BY "sortOrder" ASC`, [ids]),
        db.query(`SELECT * FROM "SocialPostTarget" WHERE "postId" = ANY($1::text[]) ORDER BY platform ASC, "createdAt" ASC`, [ids]),
        includeAudit
            ? db.query(`SELECT * FROM "SocialPostAttempt" WHERE "postId" = ANY($1::text[]) ORDER BY "createdAt" DESC LIMIT 100`, [ids])
            : Promise.resolve({ rows: [] }),
        includeAudit
            ? db.query(`SELECT * FROM "SocialPostEvent" WHERE "postId" = ANY($1::text[]) ORDER BY "createdAt" DESC LIMIT 100`, [ids])
            : Promise.resolve({ rows: [] }),
    ]);

    const mediaByPost = new Map();
    for (const m of mediaRes.rows) {
        const arr = mediaByPost.get(m.postId) || [];
        arr.push(m);
        mediaByPost.set(m.postId, arr);
    }
    const targetsByPost = new Map();
    for (const t of targetsRes.rows) {
        const arr = targetsByPost.get(t.postId) || [];
        arr.push(t);
        targetsByPost.set(t.postId, arr);
    }
    const attemptsByPost = new Map();
    for (const a of attemptsRes.rows) {
        const arr = attemptsByPost.get(a.postId) || [];
        arr.push(a);
        attemptsByPost.set(a.postId, arr);
    }
    const eventsByPost = new Map();
    for (const ev of eventsRes.rows) {
        const arr = eventsByPost.get(ev.postId) || [];
        arr.push(ev);
        eventsByPost.set(ev.postId, arr);
    }

    return posts.map(p => ({
        ...p,
        media: mediaByPost.get(p.id) || [],
        targets: targetsByPost.get(p.id) || [],
        ...(includeAudit ? {
            attempts: attemptsByPost.get(p.id) || [],
            events: eventsByPost.get(p.id) || [],
        } : {}),
    }));
};

// ── GET /api/social-composer/posts ──────────────────────────────────────────
export const listPosts = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const clauses = [];
        const params = [];
        const pushParam = (v) => { params.push(v); return `$${params.length}`; };

        if (!scope.isGlobal) {
            clauses.push(`"clubId" = ANY(${pushParam(scope.clubIds)}::text[])`);
        } else if (req.query.clubId) {
            clauses.push(`"clubId" = ${pushParam(String(req.query.clubId).trim())}`);
        }

        const view = str(req.query.view);
        if (view === 'drafts') {
            clauses.push(`status = 'draft'`);
        } else if (view === 'scheduled') {
            clauses.push(`status IN ('scheduled', 'overdue_paused', 'publishing')`);
        } else if (view === 'published') {
            clauses.push(`status IN ('published', 'partial')`);
        } else if (req.query.status) {
            const st = str(req.query.status).split(',').map(s => s.trim()).filter(Boolean);
            if (st.length) clauses.push(`status = ANY(${pushParam(st)}::text[])`);
        }

        if (req.query.format && FORMAT_IDS.includes(str(req.query.format))) {
            clauses.push(`format = ${pushParam(str(req.query.format))}`);
        }
        if (req.query.entityType) {
            clauses.push(`"entityType" = ${pushParam(str(req.query.entityType))}`);
        }
        if (req.query.entityId) {
            clauses.push(`"entityId" = ${pushParam(str(req.query.entityId))}`);
        }
        if (req.query.search) {
            const like = `%${str(req.query.search)}%`;
            const pRef = pushParam(like);
            clauses.push(`(COALESCE(title, '') ILIKE ${pRef} OR COALESCE("generalCopy", '') ILIKE ${pRef} OR COALESCE("entityLabel", '') ILIKE ${pRef})`);
        }
        if (req.query.from) {
            clauses.push(`COALESCE("scheduledFor", "publishedAt", "createdAt") >= ${pushParam(new Date(String(req.query.from)))}`);
        }
        if (req.query.to) {
            clauses.push(`COALESCE("scheduledFor", "publishedAt", "createdAt") <= ${pushParam(new Date(String(req.query.to)))}`);
        }

        const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
        const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '100'), 10)));
        const { rows } = await db.query(
            `SELECT * FROM "SocialPost" ${whereSql} ORDER BY COALESCE("scheduledFor", "publishedAt", "updatedAt", "createdAt") DESC LIMIT ${pushParam(limit)}`,
            params
        );

        let hydrated = await hydratePosts(rows, { includeAudit: view === 'history' });
        if (req.query.platform) {
            const plat = str(req.query.platform).toLowerCase();
            hydrated = hydrated.filter(p => p.targets.some(t => t.platform === plat));
        }

        // Contadores rápidos por vista para pestañas
        const countWhere = scope.isGlobal ? (req.query.clubId ? `WHERE "clubId" = $1` : '') : `WHERE "clubId" = ANY($1::text[])`;
        const countParams = scope.isGlobal ? (req.query.clubId ? [String(req.query.clubId).trim()] : []) : [scope.clubIds];
        const { rows: cntRows } = await db.query(
            `SELECT status, COUNT(*)::int AS c FROM "SocialPost" ${countWhere} GROUP BY status`,
            countParams
        );
        const byStatus = Object.fromEntries(cntRows.map(r => [r.status, r.c]));
        const counts = {
            drafts: byStatus.draft || 0,
            scheduled: (byStatus.scheduled || 0) + (byStatus.overdue_paused || 0) + (byStatus.publishing || 0),
            published: (byStatus.published || 0) + (byStatus.partial || 0),
            errors: (byStatus.error || 0) + (byStatus.needs_intervention || 0),
            total: Object.values(byStatus).reduce((a, b) => a + b, 0),
        };

        res.json({ posts: hydrated, counts });
    } catch (e) {
        console.error('[socialComposer] listPosts:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── GET /api/social-composer/calendar ───────────────────────────────────────
export const getCalendarFeed = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 35 * 86400_000);
        const to = req.query.to ? new Date(String(req.query.to)) : new Date(Date.now() + 65 * 86400_000);
        const params = [from, to];
        let clubClause = '';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clubClause = `AND "clubId" = ANY($${params.length}::text[])`;
        } else if (req.query.clubId) {
            params.push(String(req.query.clubId).trim());
            clubClause = `AND "clubId" = $${params.length}`;
        }

        const { rows } = await db.query(
            `SELECT * FROM "SocialPost"
              WHERE status <> 'cancelled'
                AND COALESCE("scheduledFor", "publishedAt", "createdAt") BETWEEN $1 AND $2
                ${clubClause}
              ORDER BY COALESCE("scheduledFor", "publishedAt", "createdAt") ASC
              LIMIT 400`,
            params
        );
        let posts = await hydratePosts(rows);
        if (req.query.platform) {
            const plat = str(req.query.platform).toLowerCase();
            posts = posts.filter(p => p.targets.some(t => t.platform === plat));
        }
        if (req.query.entityType) {
            posts = posts.filter(p => p.entityType === str(req.query.entityType));
        }
        if (req.query.entityId) {
            posts = posts.filter(p => p.entityId === str(req.query.entityId));
        }
        res.json({ posts, from: from.toISOString(), to: to.toISOString() });
    } catch (e) {
        console.error('[socialComposer] getCalendarFeed:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── GET /api/social-composer/posts/:id ──────────────────────────────────────
export const getPostDetail = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const [post] = await hydratePosts(rows, { includeAudit: true });
        res.json({ post });
    } catch (e) {
        console.error('[socialComposer] getPostDetail:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── Helper: persistir media y targets de un post ────────────────────────────
const upsertPostChildren = async ({ postId, clubId, format, generalCopy, linkUrl, timezone, media = [], targets = [], preservePublishedTargets = false }) => {
    await db.query(`DELETE FROM "SocialPostMedia" WHERE "postId" = $1`, [postId]);
    const cleanMedia = Array.isArray(media) ? media.filter(m => m?.url) : [];
    for (let i = 0; i < cleanMedia.length; i += 1) {
        const m = cleanMedia[i];
        await db.query(
            `INSERT INTO "SocialPostMedia"
             (id, "postId", "clubId", "targetPlatform", "mediaId", url, "originalUrl", "derivedUrl", "thumbUrl", "coverUrl", "mediaType", filename, "mimeType", width, height, "aspectRatio", "sizeBytes", "durationSec", "sortOrder", "altText", "sourceType", compatibility)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
            [
                uid(), postId, clubId, m.targetPlatform || 'all', m.mediaId || null,
                m.url, m.originalUrl || m.url, m.derivedUrl || null, m.thumbUrl || null, m.coverUrl || null,
                m.mediaType || m.type || 'image', m.filename || null, m.mimeType || null,
                m.width ? Number(m.width) : null, m.height ? Number(m.height) : null,
                m.aspectRatio ? Number(m.aspectRatio) : null,
                m.sizeBytes ? Number(m.sizeBytes) : null,
                m.durationSec != null ? Number(m.durationSec) : null,
                i, m.altText || null, m.sourceType || null,
                m.compatibility ? JSON.stringify(m.compatibility) : null,
            ]
        );
    }

    // Cargar cuentas reales del tenant para validar pertenencia y metadatos
    const reqTargets = Array.isArray(targets) ? targets : [];
    const accountIds = [...new Set(reqTargets.map(t => t.accountId).filter(Boolean))];
    const accounts = accountIds.length
        ? await prisma.socialAccount.findMany({ where: { id: { in: accountIds }, clubId } })
        : [];
    const accById = new Map(accounts.map(a => [a.id, a]));

    const { rows: existingTargets } = await db.query(
        `SELECT * FROM "SocialPostTarget" WHERE "postId" = $1`,
        [postId]
    );
    const existingByAcc = new Map(existingTargets.map(t => [t.accountId, t]));

    // Eliminar destinos no seleccionados (salvo los ya publicados si se preserva historial)
    const keepIds = new Set(accountIds);
    for (const ex of existingTargets) {
        if (!keepIds.has(ex.accountId) && !(preservePublishedTargets && ex.status === 'published')) {
            await db.query(`DELETE FROM "SocialPostTarget" WHERE id = $1`, [ex.id]);
        }
    }

    for (const t of reqTargets) {
        const acc = accById.get(t.accountId);
        if (!acc) continue; // aislamiento multi-tenant estricto
        const ex = existingByAcc.get(acc.id);
        if (ex && preservePublishedTargets && ex.status === 'published') continue;

        const targetCopy = t.copy != null ? String(t.copy) : generalCopy;
        const targetFormat = t.formatOverride || format;
        const targetSched = t.scheduledFor ? new Date(t.scheduledFor) : null;
        const mediaUrls = (Array.isArray(t.mediaOverride) && t.mediaOverride.length ? t.mediaOverride : cleanMedia).map(m => m.url);
        const idemKey = buildTargetIdempotencyKey({
            postId, accountId: acc.id, format: targetFormat, copy: targetCopy, mediaUrls, scheduledFor: targetSched,
        });

        if (ex) {
            await db.query(
                `UPDATE "SocialPostTarget"
                    SET "formatOverride" = $2, copy = $3, hashtags = $4, "linkUrl" = $5, "coverUrl" = $6,
                        "mediaOverride" = $7, "scheduledFor" = $8, timezone = $9, "idempotencyKey" = $10,
                        "accountName" = $11, "accountAvatar" = $12, "updatedAt" = NOW()
                  WHERE id = $1`,
                [
                    ex.id, t.formatOverride || null, targetCopy, t.hashtags || null,
                    t.linkUrl !== undefined ? t.linkUrl : (linkUrl || null),
                    t.coverUrl || null,
                    t.mediaOverride ? JSON.stringify(t.mediaOverride) : null,
                    targetSched, t.timezone || timezone || 'America/Bogota', idemKey,
                    acc.accountName || acc.platform, acc.avatar || null,
                ]
            );
        } else {
            await db.query(
                `INSERT INTO "SocialPostTarget"
                 (id, "postId", "clubId", "accountId", platform, "accountName", "accountAvatar", "formatOverride", copy, hashtags, "linkUrl", "coverUrl", "mediaOverride", status, "scheduledFor", timezone, "idempotencyKey")
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'draft',$14,$15,$16)`,
                [
                    uid(), postId, clubId, acc.id, acc.platform, acc.accountName || acc.platform, acc.avatar || null,
                    t.formatOverride || null, targetCopy, t.hashtags || null,
                    t.linkUrl !== undefined ? t.linkUrl : (linkUrl || null),
                    t.coverUrl || null,
                    t.mediaOverride ? JSON.stringify(t.mediaOverride) : null,
                    targetSched, t.timezone || timezone || 'America/Bogota', idemKey,
                ]
            );
        }
    }
};

// ── POST /api/social-composer/posts ─────────────────────────────────────────
export const createPost = async (req, res) => {
    if (!requireAction(req, res, 'edit')) return;
    try {
        await ensureSocialComposerSchema();
        const { clubId } = await resolveClubForWrite(req);
        if (!clubId) return res.status(400).json({ error: 'Se requiere un sitio o club para guardar la publicación.' });

        const b = req.body || {};
        const format = FORMAT_IDS.includes(b.format) ? b.format : 'image';
        const postId = uid();
        const generalCopy = String(b.generalCopy || '');
        const timezone = str(b.timezone) || 'America/Bogota';
        const scheduledFor = b.scheduledFor ? new Date(b.scheduledFor) : null;
        const copyHistory = generalCopy
            ? [{ text: generalCopy, savedAt: new Date().toISOString(), source: b.aiMeta ? 'ai' : 'manual' }]
            : [];

        await db.query(
            `INSERT INTO "SocialPost"
             (id, "clubId", "userId", title, format, status, "generalCopy", "linkUrl", "customizeByPlatform", "entityType", "entityId", "entityLabel", "scheduledFor", timezone, "schedulingMode", "overduePolicy", "sourceOrigin", "aiMeta", "copyHistory")
             VALUES ($1,$2,$3,$4,$5,'draft',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
            [
                postId, clubId, req.user?.id || null,
                str(b.title) || generalCopy.slice(0, 80) || `Publicación (${FORMAT_META[format]?.label || format})`,
                format, generalCopy, str(b.linkUrl) || null, !!b.customizeByPlatform,
                str(b.entityType) || null, str(b.entityId) || null, str(b.entityLabel) || null,
                scheduledFor, timezone, str(b.schedulingMode) || 'immediate',
                str(b.overduePolicy) || 'pause',
                b.sourceOrigin ? JSON.stringify(b.sourceOrigin) : null,
                b.aiMeta ? JSON.stringify(b.aiMeta) : null,
                JSON.stringify(copyHistory),
            ]
        );

        await upsertPostChildren({
            postId, clubId, format, generalCopy, linkUrl: str(b.linkUrl) || null, timezone,
            media: b.media, targets: b.targets,
        });

        await recordPostEvent({
            postId, clubId, userId: req.user?.id || null,
            kind: 'created', message: 'Borrador de publicación creado.',
            detail: { format, targetsCount: (b.targets || []).length },
        });

        const { rows } = await db.query(`SELECT * FROM "SocialPost" WHERE id = $1`, [postId]);
        const [post] = await hydratePosts(rows, { includeAudit: true });
        res.status(201).json({ ok: true, post });
    } catch (e) {
        console.error('[socialComposer] createPost:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── PUT /api/social-composer/posts/:id ──────────────────────────────────────
export const updatePost = async (req, res) => {
    if (!requireAction(req, res, 'edit')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows: found } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!found.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const existing = found[0];
        if (existing.status === 'published') {
            return res.status(400).json({ error: 'Una publicación ya publicada es inmutable en el historial. Usa «Duplicar como borrador».' });
        }

        const b = req.body || {};
        const format = FORMAT_IDS.includes(b.format) ? b.format : existing.format;
        const generalCopy = b.generalCopy !== undefined ? String(b.generalCopy) : existing.generalCopy;
        const timezone = str(b.timezone) || existing.timezone || 'America/Bogota';
        const scheduledFor = b.scheduledFor !== undefined ? (b.scheduledFor ? new Date(b.scheduledFor) : null) : existing.scheduledFor;

        const history = Array.isArray(existing.copyHistory) ? [...existing.copyHistory] : [];
        if (generalCopy && generalCopy !== existing.generalCopy) {
            history.unshift({ text: generalCopy, savedAt: new Date().toISOString(), source: b.aiMeta ? 'ai' : 'manual' });
        }

        await db.query(
            `UPDATE "SocialPost"
                SET title = $2, format = $3, "generalCopy" = $4, "linkUrl" = $5,
                    "customizeByPlatform" = $6, "entityType" = $7, "entityId" = $8, "entityLabel" = $9,
                    "scheduledFor" = $10, timezone = $11, "schedulingMode" = $12, "overduePolicy" = $13,
                    "aiMeta" = COALESCE($14, "aiMeta"), "copyHistory" = $15, "updatedAt" = NOW()
              WHERE id = $1`,
            [
                existing.id,
                b.title !== undefined ? str(b.title) : existing.title,
                format,
                generalCopy,
                b.linkUrl !== undefined ? (str(b.linkUrl) || null) : existing.linkUrl,
                b.customizeByPlatform !== undefined ? !!b.customizeByPlatform : existing.customizeByPlatform,
                b.entityType !== undefined ? (str(b.entityType) || null) : existing.entityType,
                b.entityId !== undefined ? (str(b.entityId) || null) : existing.entityId,
                b.entityLabel !== undefined ? (str(b.entityLabel) || null) : existing.entityLabel,
                scheduledFor,
                timezone,
                b.schedulingMode || existing.schedulingMode,
                b.overduePolicy || existing.overduePolicy,
                b.aiMeta ? JSON.stringify(b.aiMeta) : null,
                JSON.stringify(history.slice(0, 20)),
            ]
        );

        await upsertPostChildren({
            postId: existing.id,
            clubId: existing.clubId,
            format,
            generalCopy,
            linkUrl: b.linkUrl !== undefined ? (str(b.linkUrl) || null) : existing.linkUrl,
            timezone,
            media: b.media !== undefined ? b.media : [],
            targets: b.targets !== undefined ? b.targets : [],
            preservePublishedTargets: true,
        });

        await recordPostEvent({
            postId: existing.id, clubId: existing.clubId, userId: req.user?.id || null,
            kind: 'updated', message: 'Publicación actualizada.',
        });

        const { rows } = await db.query(`SELECT * FROM "SocialPost" WHERE id = $1`, [existing.id]);
        const [post] = await hydratePosts(rows, { includeAudit: true });
        res.json({ ok: true, post });
    } catch (e) {
        console.error('[socialComposer] updatePost:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── POST /api/social-composer/posts/:id/validate ────────────────────────────
export const validatePost = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const [post] = await hydratePosts(rows);

        const accIds = post.targets.map(t => t.accountId);
        const accounts = accIds.length
            ? await prisma.socialAccount.findMany({ where: { id: { in: accIds } } })
            : [];
        const accountsById = Object.fromEntries(accounts.map(a => [a.id, {
            ...a,
            needsReconnect: a.tokenVersion === 0 || a.status !== 'active',
        }]));

        const validation = validatePublicationForTargets({
            format: post.format,
            generalCopy: post.generalCopy,
            linkUrl: post.linkUrl || '',
            media: post.media,
            targets: post.targets,
            accountsById,
        });
        res.json({ ok: validation.ok, validation });
    } catch (e) {
        console.error('[socialComposer] validatePost:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── POST /api/social-composer/posts/:id/publish ─────────────────────────────
export const publishNow = async (req, res) => {
    if (!requireAction(req, res, 'publish')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const [post] = await hydratePosts(rows);

        const pendingTargets = post.targets.filter(t => t.status !== 'published' && t.status !== 'cancelled');
        if (!pendingTargets.length) {
            return res.status(400).json({ error: 'Selecciona al menos una cuenta social pendiente de publicar.' });
        }

        const accounts = await prisma.socialAccount.findMany({
            where: { id: { in: pendingTargets.map(t => t.accountId) }, clubId: post.clubId },
        });
        const accountsById = Object.fromEntries(accounts.map(a => [a.id, {
            ...a,
            needsReconnect: a.tokenVersion === 0 || a.status !== 'active',
        }]));

        const validation = validatePublicationForTargets({
            format: post.format,
            generalCopy: post.generalCopy,
            linkUrl: post.linkUrl || '',
            media: post.media,
            targets: pendingTargets,
            accountsById,
        });
        if (!validation.ok) {
            return res.status(400).json({ error: validation.blockers[0], validation });
        }

        // Pasar los destinos elegidos a pending y ejecutar cada uno independientemente
        await db.query(
            `UPDATE "SocialPostTarget"
                SET status = 'pending', "scheduledFor" = NULL, "nextRetryAt" = NULL, "updatedAt" = NOW()
              WHERE id = ANY($1::text[]) AND status <> 'published'`,
            [pendingTargets.map(t => t.id)]
        );
        await db.query(`UPDATE "SocialPost" SET status = 'publishing', "schedulingMode" = 'immediate', "updatedAt" = NOW() WHERE id = $1`, [post.id]);

        const outcomes = await Promise.all(
            pendingTargets.map(t => executeSocialPostTarget(t.id, { forceOverdue: true }))
        );

        await syncParentPostStatus(post.id);
        const { rows: updatedRows } = await db.query(`SELECT * FROM "SocialPost" WHERE id = $1`, [post.id]);
        const [updatedPost] = await hydratePosts(updatedRows, { includeAudit: true });

        res.json({
            ok: outcomes.some(o => o.ok),
            status: updatedPost.status,
            outcomes,
            post: updatedPost,
        });
    } catch (e) {
        console.error('[socialComposer] publishNow:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── POST /api/social-composer/posts/:id/schedule ────────────────────────────
export const schedulePost = async (req, res) => {
    if (!requireAction(req, res, 'publish')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const [post] = await hydratePosts(rows);

        const { scheduledFor, timezone = 'America/Bogota', perAccountSchedules = {}, useNativeMeta = false, overduePolicy = 'pause' } = req.body || {};
        const targetsToSched = post.targets.filter(t => t.status !== 'published' && t.status !== 'cancelled');
        if (!targetsToSched.length) {
            return res.status(400).json({ error: 'No hay cuentas seleccionadas para programar.' });
        }

        const now = new Date();
        const targetDates = new Map();
        for (const t of targetsToSched) {
            const rawDt = perAccountSchedules[t.accountId] || t.scheduledFor || scheduledFor;
            const dt = rawDt ? new Date(rawDt) : null;
            if (!dt || !Number.isFinite(dt.getTime()) || dt.getTime() < now.getTime() - 60_000) {
                return res.status(400).json({ error: `La fecha programada para ${t.accountName || t.platform} debe ser futura.` });
            }
            targetDates.set(t.id, dt);
        }

        const accounts = await prisma.socialAccount.findMany({
            where: { id: { in: targetsToSched.map(t => t.accountId) }, clubId: post.clubId },
        });
        const accountsById = Object.fromEntries(accounts.map(a => [a.id, {
            ...a,
            needsReconnect: a.tokenVersion === 0 || a.status !== 'active',
        }]));

        const validation = validatePublicationForTargets({
            format: post.format,
            generalCopy: post.generalCopy,
            linkUrl: post.linkUrl || '',
            media: post.media,
            targets: targetsToSched.map(t => ({ ...t, scheduledFor: targetDates.get(t.id)?.toISOString() })),
            accountsById,
        });
        if (!validation.ok) {
            return res.status(400).json({ error: validation.blockers[0], validation });
        }

        const earliest = [...targetDates.values()].sort((a, b) => a.getTime() - b.getTime())[0];
        const mode = Object.keys(perAccountSchedules || {}).length > 0 ? 'per_account' : 'scheduled';

        await db.query(
            `UPDATE "SocialPost"
                SET status = 'scheduled', "scheduledFor" = $2, timezone = $3,
                    "schedulingMode" = $4, "overduePolicy" = $5, "updatedAt" = NOW()
              WHERE id = $1`,
            [post.id, earliest, timezone, mode, overduePolicy]
        );

        const nativeOutcomes = [];
        for (const t of targetsToSched) {
            const dt = targetDates.get(t.id);
            const effectiveFmt = t.formatOverride || post.format;
            const allowNative = !!useNativeMeta && canUseNativeMetaSchedule({ platform: t.platform, format: effectiveFmt, scheduledFor: dt, now });
            await db.query(
                `UPDATE "SocialPostTarget"
                    SET status = 'scheduled', "scheduledFor" = $2, timezone = $3,
                        "useNativeSchedule" = FALSE, "nextRetryAt" = NULL,
                        "errorCategory" = NULL, "errorMessage" = NULL, "updatedAt" = NOW()
                  WHERE id = $1`,
                [t.id, dt, timezone]
            );
            if (allowNative) {
                const nat = await executeSocialPostTarget(t.id, { now, useNativeScheduling: true, forceOverdue: true });
                nativeOutcomes.push(nat);
            }
        }

        await recordPostEvent({
            postId: post.id, clubId: post.clubId, userId: req.user?.id || null,
            kind: 'scheduled',
            message: `Programada para ${earliest.toISOString()} (${timezone}).`,
            detail: { timezone, targets: targetsToSched.length, mode },
        });
        await createStudioNotification({
            clubId: post.clubId, userId: req.user?.id || null, postId: post.id,
            kind: 'post_scheduled', severity: 'info',
            title: 'Publicación programada',
            message: `«${post.title || post.generalCopy.slice(0, 60)}» quedó programada en el planificador backend (${timezone}).`,
        });

        await syncParentPostStatus(post.id);
        const { rows: updatedRows } = await db.query(`SELECT * FROM "SocialPost" WHERE id = $1`, [post.id]);
        const [updatedPost] = await hydratePosts(updatedRows, { includeAudit: true });
        res.json({ ok: true, post: updatedPost, nativeOutcomes });
    } catch (e) {
        console.error('[socialComposer] schedulePost:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── PATCH /api/social-composer/posts/:id/reschedule ─────────────────────────
export const reschedulePost = async (req, res) => {
    if (!requireAction(req, res, 'publish')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const post = rows[0];
        if (post.status === 'published') {
            return res.status(400).json({ error: 'No se puede reprogramar una publicación ya publicada.' });
        }

        const dt = req.body?.scheduledFor ? new Date(req.body.scheduledFor) : null;
        if (!dt || !Number.isFinite(dt.getTime()) || dt.getTime() < Date.now() - 60_000) {
            return res.status(400).json({ error: 'La nueva fecha de programación debe ser futura.' });
        }
        const tz = str(req.body?.timezone) || post.timezone || 'America/Bogota';

        await db.query(
            `UPDATE "SocialPost" SET "scheduledFor" = $2, timezone = $3, status = 'scheduled', "updatedAt" = NOW() WHERE id = $1`,
            [post.id, dt, tz]
        );
        await db.query(
            `UPDATE "SocialPostTarget"
                SET "scheduledFor" = $2, timezone = $3, status = 'scheduled',
                    "nextRetryAt" = NULL, "errorCategory" = NULL, "errorMessage" = NULL, "updatedAt" = NOW()
              WHERE "postId" = $1 AND status IN ('scheduled', 'pending', 'overdue_paused', 'error', 'needs_intervention', 'draft')`,
            [post.id, dt, tz]
        );
        await recordPostEvent({
            postId: post.id, clubId: post.clubId, userId: req.user?.id || null,
            kind: 'rescheduled', message: `Reprogramada a ${dt.toISOString()} (${tz}).`,
        });

        const { rows: updated } = await db.query(`SELECT * FROM "SocialPost" WHERE id = $1`, [post.id]);
        const [hydrated] = await hydratePosts(updated, { includeAudit: true });
        res.json({ ok: true, post: hydrated });
    } catch (e) {
        console.error('[socialComposer] reschedulePost:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── POST /api/social-composer/posts/:id/cancel ──────────────────────────────
export const cancelPost = async (req, res) => {
    if (!requireAction(req, res, 'publish')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const post = rows[0];

        await db.query(
            `UPDATE "SocialPostTarget"
                SET status = 'cancelled', "lockedAt" = NULL, "nextRetryAt" = NULL, "updatedAt" = NOW()
              WHERE "postId" = $1 AND status IN ('scheduled', 'pending', 'overdue_paused', 'error', 'needs_intervention', 'draft')`,
            [post.id]
        );
        const finalStatus = await syncParentPostStatus(post.id);
        await recordPostEvent({
            postId: post.id, clubId: post.clubId, userId: req.user?.id || null,
            kind: 'cancelled', message: 'Programación cancelada por el usuario.',
        });
        res.json({ ok: true, status: finalStatus });
    } catch (e) {
        console.error('[socialComposer] cancelPost:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── POST /api/social-composer/posts/:id/duplicate ───────────────────────────
export const duplicatePost = async (req, res) => {
    if (!requireAction(req, res, 'edit')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const [orig] = await hydratePosts(rows);

        const newId = uid();
        await db.query(
            `INSERT INTO "SocialPost"
             (id, "clubId", "userId", title, format, status, "generalCopy", "linkUrl", "customizeByPlatform", "entityType", "entityId", "entityLabel", timezone, "schedulingMode", "overduePolicy", "sourceOrigin", "duplicatedFromId", "copyHistory")
             VALUES ($1,$2,$3,$4,$5,'draft',$6,$7,$8,$9,$10,$11,$12,'immediate',$13,$14,$15,$16)`,
            [
                newId, orig.clubId, req.user?.id || null,
                `${orig.title || 'Publicación'} (copia)`,
                orig.format, orig.generalCopy, orig.linkUrl, orig.customizeByPlatform,
                orig.entityType, orig.entityId, orig.entityLabel,
                orig.timezone || 'America/Bogota', orig.overduePolicy || 'pause',
                orig.sourceOrigin ? JSON.stringify(orig.sourceOrigin) : null,
                orig.id,
                JSON.stringify(orig.generalCopy ? [{ text: orig.generalCopy, savedAt: new Date().toISOString(), source: 'duplicated' }] : []),
            ]
        );

        await upsertPostChildren({
            postId: newId,
            clubId: orig.clubId,
            format: orig.format,
            generalCopy: orig.generalCopy,
            linkUrl: orig.linkUrl,
            timezone: orig.timezone || 'America/Bogota',
            media: orig.media,
            targets: orig.targets.map(t => ({
                accountId: t.accountId,
                formatOverride: t.formatOverride,
                copy: t.copy,
                hashtags: t.hashtags,
                linkUrl: t.linkUrl,
                coverUrl: t.coverUrl,
                mediaOverride: t.mediaOverride,
            })),
        });

        await recordPostEvent({
            postId: newId, clubId: orig.clubId, userId: req.user?.id || null,
            kind: 'duplicated', message: `Duplicado como borrador desde ${orig.id}.`,
            detail: { duplicatedFromId: orig.id },
        });

        const { rows: createdRows } = await db.query(`SELECT * FROM "SocialPost" WHERE id = $1`, [newId]);
        const [newPost] = await hydratePosts(createdRows, { includeAudit: true });
        res.status(201).json({ ok: true, post: newPost });
    } catch (e) {
        console.error('[socialComposer] duplicatePost:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── POST /api/social-composer/posts/:id/targets/:targetId/retry ─────────────
// Reintenta ÚNICAMENTE el destino fallido/pausado sin volver a publicar en
// cuentas donde ya fue exitoso.
export const retrySingleTarget = async (req, res) => {
    if (!requireAction(req, res, 'publish')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.targetId, req.params.id];
        let clause = 'WHERE id = $1 AND "postId" = $2';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($3::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPostTarget" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Destino no encontrado.' });
        const target = rows[0];
        if (target.status === 'published') {
            return res.status(400).json({ error: 'Este destino ya fue publicado exitosamente y no debe duplicarse.' });
        }

        await db.query(
            `UPDATE "SocialPostTarget"
                SET status = 'pending', "lockedAt" = NULL, "nextRetryAt" = NULL,
                    "errorCategory" = NULL, "errorMessage" = NULL, "updatedAt" = NOW()
              WHERE id = $1`,
            [target.id]
        );
        await recordPostEvent({
            postId: target.postId, targetId: target.id, clubId: target.clubId, userId: req.user?.id || null,
            kind: 'retried', message: `Reintento manual lanzado únicamente para ${target.accountName || target.platform}.`,
        });

        const outcome = await executeSocialPostTarget(target.id, { forceOverdue: true });
        const { rows: updatedRows } = await db.query(`SELECT * FROM "SocialPost" WHERE id = $1`, [target.postId]);
        const [post] = await hydratePosts(updatedRows, { includeAudit: true });
        res.json({ ok: !!outcome.ok, outcome, post });
    } catch (e) {
        console.error('[socialComposer] retrySingleTarget:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── DELETE /api/social-composer/posts/:id ───────────────────────────────────
export const deletePost = async (req, res) => {
    if (!requireAction(req, res, 'edit')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const post = rows[0];
        if (['published', 'partial', 'publishing'].includes(post.status)) {
            return res.status(400).json({ error: 'No se pueden eliminar publicaciones ya publicadas para preservar la trazabilidad histórica.' });
        }
        await db.query(`DELETE FROM "SocialPostMedia" WHERE "postId" = $1`, [post.id]);
        await db.query(`DELETE FROM "SocialPostTarget" WHERE "postId" = $1`, [post.id]);
        await db.query(`DELETE FROM "SocialPostAttempt" WHERE "postId" = $1`, [post.id]);
        await db.query(`DELETE FROM "SocialPostEvent" WHERE "postId" = $1`, [post.id]);
        await db.query(`DELETE FROM "SocialPost" WHERE id = $1`, [post.id]);
        res.json({ ok: true });
    } catch (e) {
        console.error('[socialComposer] deletePost:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── POST /api/social-composer/posts/:id/sync-metrics ────────────────────────
export const syncPostMetrics = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [req.params.id];
        let clause = 'WHERE id = $1';
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            clause += ' AND "clubId" = ANY($2::text[])';
        }
        const { rows } = await db.query(`SELECT * FROM "SocialPost" ${clause}`, params);
        if (!rows.length) return res.status(404).json({ error: 'Publicación no encontrada.' });
        const [post] = await hydratePosts(rows);

        const publishedTargets = post.targets.filter(t => t.status === 'published' && t.externalId);
        const synced = [];

        for (const t of publishedTargets) {
            const acc = await prisma.socialAccount.findUnique({ where: { id: t.accountId } });
            if (!acc) continue;
            let token;
            try { token = decryptToken(acc.accessToken); } catch { continue; }
            const r = await fetchPublicationMetricsFromMeta({
                account: acc,
                decryptedToken: token,
                externalId: t.externalId,
                format: t.formatOverride || post.format,
            });
            await db.query(
                `UPDATE "SocialPostTarget"
                    SET "metricsSnapshot" = $2,
                        "metricsSyncedAt" = NOW(),
                        "externalUrl" = COALESCE("externalUrl", $3),
                        "updatedAt" = NOW()
                  WHERE id = $1`,
                [t.id, JSON.stringify(r), r.permalink || null]
            );
            synced.push({ targetId: t.id, platform: t.platform, ...r });
        }

        res.json({ ok: true, synced });
    } catch (e) {
        console.error('[socialComposer] syncPostMetrics:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── GET /api/social-composer/analytics ──────────────────────────────────────
// Métricas reales consolidadas por publicación, cuenta y entidad asociada.
export const getComposerAnalytics = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const params = [];
        let where = `WHERE t.status = 'published'`;
        if (!scope.isGlobal) {
            params.push(scope.clubIds);
            where += ` AND t."clubId" = ANY($${params.length}::text[])`;
        } else if (req.query.clubId) {
            params.push(String(req.query.clubId).trim());
            where += ` AND t."clubId" = $${params.length}`;
        }
        if (req.query.entityType) {
            params.push(str(req.query.entityType));
            where += ` AND p."entityType" = $${params.length}`;
        }
        if (req.query.entityId) {
            params.push(str(req.query.entityId));
            where += ` AND p."entityId" = $${params.length}`;
        }

        const { rows } = await db.query(
            `SELECT t.id AS "targetId", t."postId", t.platform, t."accountId", t."accountName",
                    t."externalId", t."externalUrl", t."publishedAt", t."metricsSnapshot", t."metricsSyncedAt",
                    p.title, p.format, p."entityType", p."entityId", p."entityLabel"
               FROM "SocialPostTarget" t
               JOIN "SocialPost" p ON p.id = t."postId"
              ${where}
              ORDER BY t."publishedAt" DESC NULLS LAST
              LIMIT 150`,
            params
        );

        let syncedCount = 0;
        let pendingCount = 0;
        const totals = { reach: 0, views: 0, interactions: 0, reactions: 0, comments: 0, shares: 0, saves: 0 };
        const items = rows.map(r => {
            const snap = r.metricsSnapshot;
            const hasMetrics = !!(snap && snap.status === 'available' && snap.metrics);
            if (hasMetrics) {
                syncedCount += 1;
                for (const k of Object.keys(totals)) {
                    if (typeof snap.metrics[k] === 'number') totals[k] += snap.metrics[k];
                }
            } else {
                pendingCount += 1;
            }
            return {
                ...r,
                metricsStatus: hasMetrics ? 'available' : 'pending_sync',
                metrics: hasMetrics ? snap.metrics : null,
                unavailableFields: snap?.unavailableFields || [],
            };
        });

        res.json({
            summary: {
                publishedTargets: rows.length,
                syncedCount,
                pendingCount,
                totals: syncedCount > 0 ? totals : null,
            },
            items,
        });
    } catch (e) {
        console.error('[socialComposer] getComposerAnalytics:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── GET /api/social-composer/notifications ──────────────────────────────────
export const listNotifications = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        const { sql, params } = tenantWhereClause(scope, '"clubId"', 1);
        const { rows } = await db.query(
            `SELECT * FROM "SocialNotification"
              WHERE ${sql}
              ORDER BY "createdAt" DESC
              LIMIT 50`,
            params
        );
        const unreadCount = rows.filter(r => !r.isRead).length;
        res.json({ notifications: rows, unreadCount });
    } catch (e) {
        console.error('[socialComposer] listNotifications:', e);
        res.status(500).json({ error: e.message });
    }
};

export const markNotificationRead = async (req, res) => {
    if (!requireAction(req, res, 'view')) return;
    try {
        await ensureSocialComposerSchema();
        const scope = await resolveTenantScope(req);
        if (req.params.id === 'all') {
            const { sql, params } = tenantWhereClause(scope, '"clubId"', 1);
            await db.query(`UPDATE "SocialNotification" SET "isRead" = TRUE WHERE ${sql}`, params);
        } else {
            const params = [req.params.id];
            let clause = 'WHERE id = $1';
            if (!scope.isGlobal) {
                params.push(scope.clubIds);
                clause += ' AND "clubId" = ANY($2::text[])';
            }
            await db.query(`UPDATE "SocialNotification" SET "isRead" = TRUE ${clause}`, params);
        }
        res.json({ ok: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
};

export default {
    resolveComposerPermissions,
    getCapabilities,
    getComposerAccounts,
    getAssociableEntities,
    getMediaSources,
    aiGenerateCopy,
    aiTransformCopy,
    listPosts,
    getCalendarFeed,
    getPostDetail,
    createPost,
    updatePost,
    validatePost,
    publishNow,
    schedulePost,
    reschedulePost,
    cancelPost,
    duplicatePost,
    retrySingleTarget,
    deletePost,
    syncPostMetrics,
    getComposerAnalytics,
    listNotifications,
    markNotificationRead,
};
