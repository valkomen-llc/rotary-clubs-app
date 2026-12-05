// ════════════════════════════════════════════════════════════════════════════
// Canales de capacitación — LECTURAS compartidas (v4.1423.0)
//
// Lo que necesitan a la vez el controlador del canal (v4.954) y el de cursos y
// fuentes externas (v4.1423): qué canal es, quién lo administra, qué cursos y
// materiales se pueden mostrar y con qué identidad institucional. El criterio
// sigue en `trainingChannelSpec.js`; acá sólo hay consultas.
//
// EL AISLAMIENTO VA EN EL WHERE: todo canal se lee con su "clubId" (el sitio),
// todo curso y material con su "channelId". Un id ajeno no devuelve nada.
// ════════════════════════════════════════════════════════════════════════════
import db from './db.js';
import { parseExternal, shouldEmbed } from './externalContentSpec.js';
import {
    PRIMARY_CHANNEL_SLUG, compareByOrder, driveThumbFor, isCoursePublic,
} from './trainingChannelSpec.js';

export const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);

/** El sitio sobre el que actúa el administrador: el de su sesión; sólo el operador de la plataforma puede pararse en otro. */
export const adminScopeOf = (req) => {
    const asked = req.query.clubId || req.body?.clubId || null;
    if (req.user.role === 'administrator') return asked || req.user.clubId || null;
    return req.user.clubId || null;
};

/** El slug de canal que acompaña a una petición pública (`channel`), si lo trae. */
export const channelSlugOf = (req) => clean(req.query?.channel || req.body?.channel || '', 120) || null;

const PUBLIC_SQL = `AND active = true AND COALESCE(status, 'publicado') = 'publicado'`;

/**
 * UN canal del sitio. Sin `slug` es el PRINCIPAL (el de /capacitaciones): el
 * del slug reservado y, si no existe, el más antiguo. Con `slug`, ése.
 */
export const channelForClub = async (clubId, { activeOnly = true, slug = null } = {}) => {
    if (!clubId) return null;
    const s = clean(slug, 120);
    const { rows } = await db.query(
        `SELECT * FROM "MediaChannel"
          WHERE "clubId" = $1 ${activeOnly ? PUBLIC_SQL : ''} ${s ? 'AND slug = $2' : ''}
          ORDER BY (slug = '${PRIMARY_CHANNEL_SLUG}') DESC, "createdAt" ASC LIMIT 1`,
        s ? [clubId, s] : [clubId]
    );
    return rows[0] || null;
};

/** Todos los canales PUBLICADOS del sitio. */
export const publishedChannels = async (clubId) => {
    if (!clubId) return [];
    const { rows } = await db.query(
        `SELECT * FROM "MediaChannel" WHERE "clubId" = $1 ${PUBLIC_SQL}
          ORDER BY (slug = '${PRIMARY_CHANNEL_SLUG}') DESC, "sortOrder" ASC NULLS LAST, "createdAt" ASC`,
        [clubId]
    );
    return rows;
};

/** Un canal del sitio por id, para la administración (cualquier estado). */
export const adminChannel = async (clubId, channelId) => {
    if (!clubId || !channelId) return null;
    const { rows } = await db.query(
        'SELECT * FROM "MediaChannel" WHERE id = $1 AND "clubId" = $2 LIMIT 1', [clean(channelId, 60), clubId]);
    return rows[0] || null;
};

/**
 * El prefijo público lo decide el TIPO del canal (v4.1426): un canal de
 * cursos vive en `/cursos/<slug>` y uno de capacitaciones en
 * `/capacitaciones[/<slug>]`. Sólo el canal principal de capacitaciones
 * ocupa `/capacitaciones` a secas: `/cursos` es la biblioteca de Cursos y
 * capacitaciones (LMS) y no se le quita.
 */
export const channelBaseOf = (channel) =>
    channel?.mode === 'cursos' ? `/cursos/${channel.slug}` : `/capacitaciones/${channel.slug}`;
export const channelUrlOf = (channel) =>
    channel?.mode !== 'cursos' && channel.slug === PRIMARY_CHANNEL_SLUG ? '/capacitaciones' : channelBaseOf(channel);

/** Fichas del directorio (DistrictClubProfile) por id: sólo lo PUBLICADO y sólo lo verificable. Degrada a vacío. */
export const clubProfilesByIds = async (ids = []) => {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return new Map();
    try {
        const { rows } = await db.query(
            `SELECT id, "officialName", "shortName", slug, "organizationType", "logoUrl", "websiteUrl", city
               FROM "DistrictClubProfile" WHERE id = ANY($1) AND status = 'published'`,
            [list]
        );
        return new Map(rows.map(r => [r.id, {
            id: r.id, name: r.officialName || r.shortName, city: r.city || null,
            logoUrl: r.logoUrl || null, websiteUrl: r.websiteUrl || null,
            directoryUrl: r.slug ? `/clubes/${r.organizationType || 'rotary'}/${r.slug}` : null,
        }]));
    } catch (e) {
        console.warn('[trainings] clubProfilesByIds:', e?.message);
        return new Map();
    }
};

/** La identidad institucional que se muestra: club responsable, participantes y aliados. Nada se inventa: lo que no está, no viaja. */
export const institutionOf = async (channel) => {
    const ids = [channel.ownerClubProfileId, ...(channel.participantClubIds || [])];
    const profiles = await clubProfilesByIds(ids);
    const partners = Array.isArray(channel.partners) ? channel.partners : [];
    return {
        owner: profiles.get(channel.ownerClubProfileId) || null,
        participants: (channel.participantClubIds || []).map(id => profiles.get(id)).filter(Boolean),
        partners: partners.map(p => ({ name: p.name, url: p.url || null, logoUrl: p.logoUrl || null })).filter(p => p.name),
        logoUrl: channel.logoUrl || null,
        credits: channel.credits || '',
    };
};

/** Lo que el visitante recibe de un canal: nada interno. */
export const channelCard = (channel) => ({
    slug: channel.slug, name: channel.name, description: channel.description,
    bannerUrl: channel.bannerUrl || null, logoUrl: channel.logoUrl || null,
    categories: channel.categories || [], tags: channel.tags || [],
    commentsEnabled: channel.commentsEnabled !== false,
    url: channelUrlOf(channel), base: channelBaseOf(channel),
    mode: channel.mode === 'cursos' ? 'cursos' : 'videos',
    primary: channel.slug === PRIMARY_CHANNEL_SLUG,
});

/**
 * Lo que el visitante recibe de un material. La URL del visor la CONSTRUYE
 * `parseExternal` con el id saneado y el host del proveedor: nunca se embebe
 * una dirección que escribió alguien. Un enlace común no se embebe: se abre.
 */
export const itemView = (row) => {
    const base = {
        id: row.id, kind: row.kind, provider: row.provider, title: row.title,
        description: row.description || '', thumbUrl: row.thumbUrl || null,
        complementary: row.complementary === true, courseId: row.courseId || null,
        moduleId: row.moduleId || null,
    };
    if (row.provider === 'library') {
        return { ...base, mediaUrl: row.mediaUrl || null, thumbUrl: base.thumbUrl || row.mediaThumbUrl || null, embedUrl: null, openUrl: row.mediaUrl || null, status: row.mediaUrl ? 'available' : 'not_found' };
    }
    const p = parseExternal(row.url);
    const status = row.external?.status || (p ? 'pending' : null);
    if (p && p.valid) {
        return { ...base, embedUrl: p.embeddable && shouldEmbed(row.external) ? p.embedUrl : null, openUrl: p.openUrl, status, statusDetail: row.external?.detail || '' };
    }
    return { ...base, embedUrl: null, openUrl: row.url || null, status };
};

const ITEM_SELECT = `SELECT i.*, m.url AS "mediaUrl", m."thumbUrl" AS "mediaThumbUrl"
                       FROM "MediaChannelItem" i LEFT JOIN "Media" m ON m.id = i."mediaId"`;

/** Cursos PUBLICADOS de un canal con la cuenta de sus materiales publicados. */
export const publicCourses = async (channelId) => {
    const { rows } = await db.query(
        `SELECT c.*, (SELECT COUNT(*)::int FROM "MediaChannelItem" i
                       WHERE i."courseId" = c.id AND i.status = 'publicado' AND i.kind <> 'imagen') AS "itemsCount",
                    (SELECT COUNT(*)::int FROM "MediaChannelItem" i
                       WHERE i."courseId" = c.id AND i.status = 'publicado' AND i.kind = 'video') AS "videosCount"
           FROM "MediaChannelCourse" c
          WHERE c."channelId" = $1 AND c.kind = 'curso' AND c.status = 'publicado'`,
        [channelId]
    );
    return rows.sort(compareByOrder);
};

export const courseCard = (c) => ({
    slug: c.slug, title: c.title, description: c.description || '', coverUrl: c.coverUrl || null,
    category: c.category || null, tags: c.tags || [], itemsCount: c.itemsCount ?? null,
    videosCount: c.videosCount ?? null,
});

/** Los MÓDULOS de un curso (subcarpetas de segundo nivel), en su orden: sólo agrupan, no publican nada por sí solos. */
export const courseModules = async (channelId, courseId) => {
    const { rows } = await db.query(
        `SELECT id, title, "coverUrl", "sortOrder" FROM "MediaChannelCourse" WHERE "channelId" = $1 AND "parentId" = $2 AND kind = 'modulo'`,
        [channelId, courseId]);
    // v4.1427: la portada del módulo viaja con él (se elige en «Cursos y contenidos»).
    return rows.sort(compareByOrder).map(m => ({ id: m.id, title: m.title, coverUrl: m.coverUrl || null }));
};

/** Un curso PUBLICADO por slug. La referencia administrativa y las portadas no existen para el público. */
export const publicCourse = async (channelId, slug) => {
    const { rows } = await db.query(
        'SELECT * FROM "MediaChannelCourse" WHERE "channelId" = $1 AND slug = $2 LIMIT 1', [channelId, clean(slug, 120)]);
    return isCoursePublic(rows[0]) ? rows[0] : null;
};

/** Materiales PUBLICADOS de un curso (`courseId`) o sueltos del canal (`null`). */
export const publicItems = async (channelId, courseId) => {
    const { rows } = await db.query(
        `${ITEM_SELECT} WHERE i."channelId" = $1 AND i.status = 'publicado' AND i.kind <> 'imagen'
            AND ${courseId ? 'i."courseId" = $2' : 'i."courseId" IS NULL'}`,
        courseId ? [channelId, courseId] : [channelId]
    );
    return rows.sort(compareByOrder);
};

/** Un material PUBLICADO del canal por id, sólo si su curso (cuando tiene) también es público. */
export const publicItemById = async (channelId, itemId) => {
    const { rows } = await db.query(
        `SELECT i.id, i."courseId", c.kind AS "courseKind", c.status AS "courseStatus"
           FROM "MediaChannelItem" i LEFT JOIN "MediaChannelCourse" c ON c.id = i."courseId"
          WHERE i.id = $1 AND i."channelId" = $2 AND i.status = 'publicado' LIMIT 1`,
        [clean(itemId, 60), channelId]
    );
    const r = rows[0];
    if (!r) return null;
    if (r.courseId && !(r.courseKind === 'curso' && r.courseStatus === 'publicado')) return null;
    return r;
};

/** Todo lo del canal para su administrador. */
export const adminContents = async (channelId) => {
    const [courses, items, sources] = await Promise.all([
        db.query('SELECT * FROM "MediaChannelCourse" WHERE "channelId" = $1', [channelId]),
        db.query(`${ITEM_SELECT} WHERE i."channelId" = $1`, [channelId]),
        db.query('SELECT * FROM "MediaChannelSource" WHERE "channelId" = $1 ORDER BY "createdAt" ASC', [channelId]),
    ]);
    const cs = courses.rows.sort(compareByOrder);
    const portadas = new Set(cs.filter(c => c.kind === 'portadas').map(c => c.id));
    const its = items.rows.sort(compareByOrder);
    return {
        courses: cs,
        items: its.map(r => ({ ...r, view: itemView(r) })),
        sources: sources.rows,
        // Las imágenes de la carpeta de portadas, ofrecidas como portada de un curso.
        covers: its.filter(r => portadas.has(r.courseId) && r.kind === 'imagen')
            .map(r => ({ id: r.id, title: r.title, url: r.provider === 'google_drive' ? driveThumbFor(r.externalId) : (r.mediaUrl || r.url) }))
            .filter(c => c.url),
    };
};

export default {
    clean, adminScopeOf, channelSlugOf, channelForClub, publishedChannels, adminChannel, channelUrlOf, channelBaseOf,
    clubProfilesByIds, institutionOf, channelCard, itemView, publicCourses, courseCard, publicCourse,
    publicItems, publicItemById, adminContents, courseModules,
};
