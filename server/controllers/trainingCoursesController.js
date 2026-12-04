// ════════════════════════════════════════════════════════════════════════════
// Canales de capacitación — CURSOS, MATERIALES y FUENTES EXTERNAS (v4.1423.0)
// ════════════════════════════════════════════════════════════════════════════
//
// El canal deja de ser «una carpeta de la Biblioteca»: es una capa de
// organización y presentación sobre contenidos que viven donde viven.
//
//  • NADA SE COPIA. Un material es una REFERENCIA: a un archivo de la
//    Biblioteca (`mediaId`), a un archivo de Google Drive, a un video de
//    YouTube o Vimeo, o a un enlace educativo. Se ve desde el proveedor
//    original; nuestro almacenamiento no recibe un byte.
//
//  • LOS PERMISOS DE DRIVE NO SE TOCAN. Sólo se leen metadatos. Si un archivo
//    no deja verse sin sesión, se dice («Requiere permisos») y se ofrece
//    abrirlo en Drive; nunca se cambia el uso compartido del original.
//
//  • NADA SE INVENTA. Lo sincronizado entra en BORRADOR con el nombre real
//    del archivo o la carpeta; títulos, descripciones y portadas definitivas
//    las completa una persona. Un material sin título no se publica.
//
//  • LA CARPETA «Licencias» ES REFERENCIA ADMINISTRATIVA: `classifyFolderName`
//    la clasifica aparte, no se puede publicar y las lecturas públicas no la
//    devuelven aunque alguien cambie su estado.
//
//  • SINCRONIZAR NO BORRA NI DUPLICA: la clave es el id del proveedor
//    (`planSync`). Lo que ya no aparece queda «inaccesible» y lo decide una
//    persona.
// ════════════════════════════════════════════════════════════════════════════
import crypto from 'crypto';
import db from '../lib/db.js';
import { ensureTrainingChannelSchema } from '../lib/ensureTrainingChannelSchema.js';
import { parseExternal, externalRecordFor } from '../lib/externalContentSpec.js';
import { probeMany } from '../lib/externalContentCheck.js';
import {
    CHANNEL_STATES, DRIVE_FOLDER_MIME, classifyFolderName, itemKindFromMime, driveUrlFor,
    planSync, sanitizeCoursePatch, sanitizeItemPatch, publishBlocker, safeHttpUrl,
    trainingSlug, freeChannelSlug, VERIFIED_METRIC_TYPES,
} from '../lib/trainingChannelSpec.js';
import {
    clean, adminScopeOf, adminChannel, adminContents, clubProfilesByIds, channelUrlOf,
} from '../lib/trainingChannelStore.js';
import {
    DriveError, driveOAuthConfigured, driveApiKeyConfigured, driveConnectionOf, removeDriveConnection,
    driveConsentUrl, completeDriveOAuth, driveCredentialFor, driveGet, driveList,
} from '../lib/driveSource.js';

console.log('[trainingCoursesController] v4.1423.0 cargado — cursos, materiales por referencia (Biblioteca, Google Drive, YouTube, Vimeo, enlaces) y fuentes externas con sincronización que no borra ni duplica.');

const fail = (res, e, fallback) => {
    if (e instanceof DriveError) return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[trainings] ${fallback}:`, e?.code || '', e?.message);
    return res.status(500).json({ error: fallback, detail: clean(e?.message, 200) });
};

/** El canal de la ruta, del sitio de quien pide. `null` ya respondió 404. */
const scopedChannel = async (req, res, channelId) => {
    await ensureTrainingChannelSchema();
    const clubId = adminScopeOf(req);
    const channel = await adminChannel(clubId, channelId);
    if (!channel) { res.status(404).json({ error: 'Canal no encontrado.' }); return null; }
    return { clubId, channel };
};

/** El canal al que pertenece una fila hija (curso, material o fuente), verificado contra el sitio. */
const scopedChild = async (req, res, table, id) => {
    await ensureTrainingChannelSchema();
    const clubId = adminScopeOf(req);
    const { rows } = await db.query(
        `SELECT x.*, c."clubId" AS "_clubId" FROM "${table}" x JOIN "MediaChannel" c ON c.id = x."channelId"
          WHERE x.id = $1 AND c."clubId" = $2 LIMIT 1`,
        [clean(id, 60), clubId]
    );
    if (!rows[0]) { res.status(404).json({ error: 'No encontrado.' }); return null; }
    const channel = await adminChannel(clubId, rows[0].channelId);
    return { clubId, row: rows[0], channel };
};

const stripExt = (name) => clean(name, 200).replace(/\.[a-z0-9]{2,5}$/i, '');
const sha = (v) => crypto.createHash('sha1').update(String(v)).digest('hex');

const freeCourseSlug = async (channelId, wanted, excludeId = null) => {
    const { rows } = await db.query('SELECT id, slug FROM "MediaChannelCourse" WHERE "channelId" = $1', [channelId]);
    return freeChannelSlug(wanted || 'curso', rows.filter(r => r.id !== excludeId).map(r => r.slug));
};

// ── Listado y detalle ────────────────────────────────────────────────────────

export const listChannels = async (req, res) => {
    try {
        await ensureTrainingChannelSchema();
        const clubId = adminScopeOf(req);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el sitio.' });
        const { rows } = await db.query(
            `SELECT c.*, f.name AS "folderName",
                    (SELECT COUNT(*)::int FROM "MediaChannelCourse" k WHERE k."channelId" = c.id AND k.kind = 'curso') AS "coursesCount",
                    (SELECT COUNT(*)::int FROM "MediaChannelItem" i WHERE i."channelId" = c.id) AS "itemsCount",
                    (SELECT COUNT(*)::int FROM "MediaChannelVideo" v WHERE v."channelId" = c.id) AS "videosCount",
                    (SELECT COUNT(*)::int FROM "MediaChannelSource" s WHERE s."channelId" = c.id) AS "sourcesCount"
               FROM "MediaChannel" c LEFT JOIN "MediaFolder" f ON f.id = c."folderId"
              WHERE c."clubId" = $1
              ORDER BY c."sortOrder" ASC NULLS LAST, c."createdAt" ASC`,
            [clubId]
        );
        const profiles = await clubProfilesByIds(rows.map(r => r.ownerClubProfileId));
        return res.json({
            channels: rows.map(r => ({ ...r, publicUrl: channelUrlOf(r), owner: profiles.get(r.ownerClubProfileId) || null })),
        });
    } catch (e) { return fail(res, e, 'No se pudieron cargar los canales.'); }
};

export const getChannelFull = async (req, res) => {
    try {
        const scope = await scopedChannel(req, res, req.params.id);
        if (!scope) return;
        const { channel, clubId } = scope;
        const [contents, profiles, connection] = await Promise.all([
            adminContents(channel.id),
            clubProfilesByIds([channel.ownerClubProfileId, ...(channel.participantClubIds || [])]),
            driveConnectionOf(clubId).catch(() => null),
        ]);
        return res.json({
            channel: { ...channel, publicUrl: channelUrlOf(channel) },
            ...contents,
            clubs: {
                owner: profiles.get(channel.ownerClubProfileId) || null,
                participants: (channel.participantClubIds || []).map(id => profiles.get(id)).filter(Boolean),
            },
            drive: {
                oauthConfigured: driveOAuthConfigured(),
                apiKeyConfigured: driveApiKeyConfigured(),
                connection: connection ? { email: connection.email, since: connection.updatedAt } : null,
            },
        });
    } catch (e) { return fail(res, e, 'No se pudo cargar el canal.'); }
};

/** Buscador del directorio de clubes: devuelve identificadores REALES, no texto libre. */
export const searchClubs = async (req, res) => {
    try {
        const q = clean(req.query.q, 80);
        if (q.length < 2) return res.json({ clubs: [] });
        const { rows } = await db.query(
            `SELECT id FROM "DistrictClubProfile"
              WHERE status = 'published' AND ("officialName" ILIKE $1 OR "shortName" ILIKE $1)
              ORDER BY "officialName" ASC LIMIT 20`,
            [`%${q.replace(/[%_\\]/g, m => `\\${m}`)}%`]
        );
        const profiles = await clubProfilesByIds(rows.map(r => r.id));
        return res.json({ clubs: rows.map(r => profiles.get(r.id)).filter(Boolean) });
    } catch (e) {
        console.warn('[trainings] searchClubs:', e?.message);
        return res.json({ clubs: [] });
    }
};

// ── Cursos ───────────────────────────────────────────────────────────────────

export const createCourse = async (req, res) => {
    try {
        const scope = await scopedChannel(req, res, req.params.id);
        if (!scope) return;
        const { fields, errors } = sanitizeCoursePatch({ title: req.body?.title, description: req.body?.description ?? '', kind: req.body?.kind || 'curso' });
        if (errors.length) return res.status(400).json({ error: errors.join(' ') });
        const slug = await freeCourseSlug(scope.channel.id, trainingSlug(fields.title));
        const { rows } = await db.query(
            `INSERT INTO "MediaChannelCourse" ("channelId", slug, title, description, kind)
             VALUES ($1,$2,$3,$4,$5) RETURNING *`,
            [scope.channel.id, slug, fields.title, fields.description || '', fields.kind]
        );
        return res.json({ ok: true, course: rows[0] });
    } catch (e) { return fail(res, e, 'No se pudo crear el curso.'); }
};

export const patchCourse = async (req, res) => {
    try {
        const scope = await scopedChild(req, res, 'MediaChannelCourse', req.params.id);
        if (!scope) return;
        const { fields, errors } = sanitizeCoursePatch(req.body || {});
        if (errors.length) return res.status(400).json({ error: errors.join(' ') });
        const kind = fields.kind || scope.row.kind;
        const status = fields.status || scope.row.status;
        // La referencia administrativa (licencias) y las portadas no se
        // publican: se dice aquí, y las lecturas públicas tampoco las entregan.
        if (kind !== 'curso' && status === 'publicado') {
            return res.status(400).json({ error: 'Sólo un curso se puede publicar: el material de referencia administrativa y las portadas no salen al público.' });
        }
        if (fields.slug) fields.slug = await freeCourseSlug(scope.row.channelId, fields.slug, scope.row.id);
        const keys = Object.keys(fields);
        if (!keys.length) return res.status(400).json({ error: 'Nada que guardar.' });
        const sets = keys.map((k, i) => `"${k}" = $${i + 1}`).join(', ');
        const { rows } = await db.query(
            `UPDATE "MediaChannelCourse" SET ${sets}, "syncState" = NULL, "updatedAt" = NOW() WHERE id = $${keys.length + 1} RETURNING *`,
            [...keys.map(k => fields[k]), scope.row.id]
        );
        return res.json({ ok: true, course: rows[0] });
    } catch (e) { return fail(res, e, 'No se pudo guardar el curso.'); }
};

/** Orden manual de cursos (`courses`) o de materiales (`items`): ids en el orden deseado. */
export const reorderContents = async (req, res) => {
    try {
        const scope = await scopedChannel(req, res, req.params.id);
        if (!scope) return;
        const apply = async (table, ids) => {
            const list = (Array.isArray(ids) ? ids : []).map(i => clean(i, 60)).filter(Boolean).slice(0, 500);
            for (let i = 0; i < list.length; i++) {
                await db.query(`UPDATE "${table}" SET "sortOrder" = $1 WHERE id = $2 AND "channelId" = $3`, [i + 1, list[i], scope.channel.id]);
            }
        };
        await apply('MediaChannelCourse', req.body?.courses);
        await apply('MediaChannelItem', req.body?.items);
        return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'No se pudo guardar el orden.'); }
};

// ── Materiales ───────────────────────────────────────────────────────────────

/** De un enlace pegado a la fila que se guarda. Devuelve `{ error }` si no se puede aceptar. */
const itemFromUrl = (entry) => {
    const url = safeHttpUrl(entry?.url);
    if (!url) return { error: 'Sólo se aceptan enlaces http(s) completos.' };
    const p = parseExternal(url);
    const title = clean(entry?.title, 200);
    if (p && !p.valid) return { error: 'El enlace es de un proveedor conocido pero no apunta a un archivo.' };
    if (p && p.kind === 'folder') return { error: 'Ese enlace es una CARPETA de Google Drive: agrégala como fuente externa para sincronizar sus archivos.' };
    if (p) {
        const isVideo = p.provider === 'youtube' || p.provider === 'vimeo' || entry?.kind === 'video';
        return {
            kind: isVideo ? 'video' : 'documento', provider: p.provider, externalKey: `${p.provider}:${p.externalId}`,
            externalId: p.externalId, url, title, external: externalRecordFor(url),
        };
    }
    // Un enlace educativo común: no se embebe, se abre en otra pestaña.
    return { kind: 'enlace', provider: 'link', externalKey: `url:${sha(url)}`, externalId: null, url, title, external: null };
};

export const addItems = async (req, res) => {
    try {
        const scope = await scopedChannel(req, res, req.params.id);
        if (!scope) return;
        const { channel, clubId } = scope;
        let courseId = clean(req.body?.courseId, 60) || null;
        if (courseId) {
            const { rows } = await db.query('SELECT id FROM "MediaChannelCourse" WHERE id = $1 AND "channelId" = $2', [courseId, channel.id]);
            if (!rows[0]) return res.status(404).json({ error: 'Curso no encontrado.' });
        }
        const prepared = [];
        const rejected = [];

        for (const entry of (Array.isArray(req.body?.entries) ? req.body.entries : []).slice(0, 100)) {
            const it = itemFromUrl(entry);
            if (it.error) rejected.push({ url: clean(entry?.url, 200), reason: it.error });
            else prepared.push(it);
        }
        // Archivos de la Biblioteca: tienen que ser DEL SITIO. Se referencian, no se copian ni se mueven.
        const mediaIds = (Array.isArray(req.body?.mediaIds) ? req.body.mediaIds : []).map(i => clean(i, 60)).filter(Boolean).slice(0, 100);
        if (mediaIds.length) {
            const { rows } = await db.query(
                'SELECT id, filename, type, "thumbUrl" FROM "Media" WHERE id = ANY($1) AND "clubId" IS NOT DISTINCT FROM $2', [mediaIds, clubId]);
            const found = new Map(rows.map(r => [r.id, r]));
            for (const id of mediaIds) {
                const m = found.get(id);
                if (!m) { rejected.push({ url: id, reason: 'El archivo no está en la Biblioteca de este sitio.' }); continue; }
                prepared.push({
                    kind: m.type === 'video' ? 'video' : (m.type === 'image' ? 'imagen' : 'documento'),
                    provider: 'library', externalKey: `media:${m.id}`, externalId: null, mediaId: m.id,
                    url: null, title: stripExt(m.filename), external: null,
                });
            }
        }
        if (!prepared.length && !rejected.length) return res.status(400).json({ error: 'No hay nada que agregar.' });

        const created = [];
        let duplicates = 0;
        for (const it of prepared) {
            const { rows } = await db.query(
                `INSERT INTO "MediaChannelItem" ("channelId", "courseId", kind, provider, "externalKey", "externalId", "mediaId", url, title, external)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
                 ON CONFLICT ("channelId", "externalKey") DO NOTHING
                 RETURNING *`,
                [channel.id, courseId, it.kind, it.provider, it.externalKey, it.externalId, it.mediaId || null, it.url, it.title, it.external ? JSON.stringify(it.external) : null]
            );
            if (rows[0]) created.push(rows[0]); else duplicates++;
        }
        return res.json({ ok: true, created, duplicates, rejected });
    } catch (e) { return fail(res, e, 'No se pudo agregar el material.'); }
};

export const patchItem = async (req, res) => {
    try {
        const scope = await scopedChild(req, res, 'MediaChannelItem', req.params.id);
        if (!scope) return;
        const { fields, errors } = sanitizeItemPatch(req.body || {});
        if (errors.length) return res.status(400).json({ error: errors.join(' ') });
        if (fields.courseId) {
            const { rows } = await db.query('SELECT id FROM "MediaChannelCourse" WHERE id = $1 AND "channelId" = $2', [fields.courseId, scope.row.channelId]);
            if (!rows[0]) return res.status(404).json({ error: 'Curso no encontrado.' });
        }
        if (fields.status === 'publicado') {
            const why = publishBlocker({ ...scope.row, ...fields });
            if (why) return res.status(400).json({ error: why });
        }
        const keys = Object.keys(fields);
        if (!keys.length) return res.status(400).json({ error: 'Nada que guardar.' });
        const sets = keys.map((k, i) => `"${k}" = $${i + 1}`).join(', ');
        const { rows } = await db.query(
            `UPDATE "MediaChannelItem" SET ${sets}, "updatedAt" = NOW() WHERE id = $${keys.length + 1} RETURNING *`,
            [...keys.map(k => fields[k]), scope.row.id]
        );
        return res.json({ ok: true, item: rows[0] });
    } catch (e) { return fail(res, e, 'No se pudo guardar el material.'); }
};

/** Quita la REFERENCIA. El archivo original (Biblioteca o proveedor) no se toca. */
export const removeItem = async (req, res) => {
    try {
        const scope = await scopedChild(req, res, 'MediaChannelItem', req.params.id);
        if (!scope) return;
        await db.query('DELETE FROM "MediaChannelItem" WHERE id = $1', [scope.row.id]);
        return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'No se pudo quitar el material.'); }
};

/** Pregunta al proveedor si cada archivo se puede ver SIN sesión, y guarda la respuesta. */
const verifyItems = async (rows) => {
    const probeable = rows.filter(r => r.url && r.provider !== 'library' && r.provider !== 'link');
    const { results, skipped } = await probeMany(probeable.map(r => ({ key: r.id, url: r.url })), { budgetMs: 25000 });
    const counts = {};
    for (const r of probeable) {
        const out = results.get(r.id);
        if (!out) continue;
        const record = { ...(externalRecordFor(r.url) || {}), status: out.status, detail: out.detail, checkedAt: out.checkedAt };
        counts[out.status] = (counts[out.status] || 0) + 1;
        await db.query('UPDATE "MediaChannelItem" SET external = $1, "updatedAt" = NOW() WHERE id = $2', [JSON.stringify(record), r.id]);
    }
    return { checked: results.size, skipped, counts };
};

export const verifyChannelItems = async (req, res) => {
    try {
        const scope = await scopedChannel(req, res, req.params.id);
        if (!scope) return;
        const { rows } = await db.query('SELECT id, url, provider FROM "MediaChannelItem" WHERE "channelId" = $1 ORDER BY "updatedAt" ASC', [scope.channel.id]);
        return res.json({ ok: true, ...(await verifyItems(rows)) });
    } catch (e) { return fail(res, e, 'No se pudo verificar la disponibilidad.'); }
};

// ── Fuentes externas ─────────────────────────────────────────────────────────

export const addSource = async (req, res) => {
    try {
        const scope = await scopedChannel(req, res, req.params.id);
        if (!scope) return;
        const url = safeHttpUrl(req.body?.url);
        const p = url ? parseExternal(url) : null;
        if (!p || p.provider !== 'google_drive' || !p.valid) {
            return res.status(400).json({ error: 'Pega el enlace de una carpeta o de un archivo de Google Drive (Compartir → Copiar enlace).' });
        }
        const kind = p.kind === 'folder' ? 'folder' : 'file';
        const mode = req.body?.mode === 'api' ? 'api' : 'manual';
        const { rows } = await db.query(
            `INSERT INTO "MediaChannelSource" ("channelId", provider, kind, "externalId", "resourceKey", url, label, mode, "autoSync", "createdBy")
             VALUES ($1,'google_drive',$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT ("channelId", provider, "externalId") DO UPDATE SET mode = EXCLUDED.mode, "autoSync" = EXCLUDED."autoSync", "updatedAt" = NOW()
             RETURNING *`,
            [scope.channel.id, kind, p.externalId, p.resourceKey || '', p.openUrl, clean(req.body?.label, 160), mode,
                mode === 'api' && req.body?.autoSync === true, req.user.id || req.user.email || null]
        );
        return res.json({ ok: true, source: rows[0] });
    } catch (e) { return fail(res, e, 'No se pudo agregar la fuente.'); }
};

export const patchSource = async (req, res) => {
    try {
        const scope = await scopedChild(req, res, 'MediaChannelSource', req.params.id);
        if (!scope) return;
        const mode = req.body?.mode === 'api' ? 'api' : (req.body?.mode === 'manual' ? 'manual' : scope.row.mode);
        const autoSync = mode === 'api' && (req.body?.autoSync ?? scope.row.autoSync) === true;
        const label = Object.prototype.hasOwnProperty.call(req.body || {}, 'label') ? clean(req.body.label, 160) : scope.row.label;
        const { rows } = await db.query(
            'UPDATE "MediaChannelSource" SET mode = $1, "autoSync" = $2, label = $3, "updatedAt" = NOW() WHERE id = $4 RETURNING *',
            [mode, autoSync, label, scope.row.id]);
        return res.json({ ok: true, source: rows[0] });
    } catch (e) { return fail(res, e, 'No se pudo guardar la fuente.'); }
};

/** Desvincula la fuente. Los cursos y materiales ya importados SE CONSERVAN (dejan de sincronizarse). */
export const removeSource = async (req, res) => {
    try {
        const scope = await scopedChild(req, res, 'MediaChannelSource', req.params.id);
        if (!scope) return;
        await db.query('UPDATE "MediaChannelItem" SET "sourceId" = NULL WHERE "sourceId" = $1', [scope.row.id]);
        await db.query('UPDATE "MediaChannelCourse" SET "sourceId" = NULL WHERE "sourceId" = $1', [scope.row.id]);
        await db.query('DELETE FROM "MediaChannelSource" WHERE id = $1', [scope.row.id]);
        return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'No se pudo quitar la fuente.'); }
};

/**
 * Sincroniza UNA fuente. Sólo metadatos; nada se descarga. Devuelve las
 * cuentas de lo nuevo, lo modificado y lo que ya no está. `fetchImpl` existe
 * para las pruebas (un Drive de mentira), no para producción.
 */
export const syncSource = async ({ source, channel, clubId, fetchImpl = null, budgetMs = 70000 }) => {
    const cred = await driveCredentialFor(clubId, { fetchImpl });
    if (!cred) {
        throw new DriveError('manual_only', 'Para explorar y sincronizar la carpeta hace falta una conexión autorizada de Google Drive (o la clave de API de la plataforma). Mientras tanto la fuente queda en modo manual: agrega los enlaces de cada archivo a mano.', 409);
    }
    const deadline = Date.now() + budgetMs;
    const stats = { courses: { nuevo: 0, inaccesible: 0, total: 0 }, items: { nuevo: 0, modificado: 0, inaccesible: 0, sinCambios: 0 }, skippedFolders: 0, partial: false, credential: cred.mode };

    // 1) Qué hay hoy en el proveedor: [{ file, parentExternalId|null }]
    const folders = [];
    const files = [];
    if (source.kind === 'file') {
        files.push({ file: await driveGet(cred, source.externalId, source.resourceKey), parent: null });
    } else {
        const root = await driveList(cred, source.externalId, { resourceKey: source.resourceKey });
        for (const f of root) (f.mimeType === DRIVE_FOLDER_MIME ? folders : files).push(f.mimeType === DRIVE_FOLDER_MIME ? f : { file: f, parent: null });
        for (const folder of folders) {
            if (Date.now() > deadline) { stats.partial = true; break; }
            const children = await driveList(cred, folder.id, { resourceKey: folder.resourceKey || '' });
            for (const child of children) {
                if (child.mimeType !== DRIVE_FOLDER_MIME) { files.push({ file: child, parent: folder.id }); continue; }
                // Un nivel más (p. ej. «Curso 3 / Videos»): sus archivos cuentan para el mismo curso.
                if (Date.now() > deadline) { stats.partial = true; stats.skippedFolders++; continue; }
                const deep = await driveList(cred, child.id, { resourceKey: child.resourceKey || '' });
                for (const d of deep) {
                    if (d.mimeType === DRIVE_FOLDER_MIME) stats.skippedFolders++;
                    else files.push({ file: d, parent: folder.id });
                }
            }
        }
    }

    // 2) Cursos: una carpeta = un curso, por el id de la carpeta.
    const { rows: knownCourses } = await db.query(
        `SELECT id, "externalId", "syncState", kind, NULL::timestamptz AS "externalModifiedAt"
           FROM "MediaChannelCourse" WHERE "channelId" = $1 AND "externalId" <> ''`, [channel.id]);
    const coursePlan = planSync(knownCourses, folders);
    const courseByExt = new Map(knownCourses.map(c => [c.externalId, c]));
    let order = knownCourses.length;
    for (const f of coursePlan.create) {
        const title = clean(f.name, 160) || 'Carpeta sin nombre';
        const slug = await freeCourseSlug(channel.id, trainingSlug(title));
        const { rows } = await db.query(
            `INSERT INTO "MediaChannelCourse" ("channelId", "sourceId", "externalId", slug, title, kind, "sortOrder", "syncState")
             VALUES ($1,$2,$3,$4,$5,$6,$7,'nuevo') RETURNING id, "externalId", kind`,
            [channel.id, source.id, f.id, slug, title, classifyFolderName(title), ++order]
        );
        courseByExt.set(f.id, rows[0]);
        stats.courses.nuevo++;
    }
    if (!stats.partial && source.kind === 'folder') {
        for (const c of coursePlan.missing.filter(c => c.syncState !== 'inaccesible')) {
            await db.query(`UPDATE "MediaChannelCourse" SET "syncState" = 'inaccesible', "updatedAt" = NOW() WHERE id = $1 AND "sourceId" = $2`, [c.id, source.id]);
            stats.courses.inaccesible++;
        }
    }
    for (const { row } of [...coursePlan.unchanged, ...coursePlan.update]) {
        if (row.syncState === 'inaccesible') await db.query('UPDATE "MediaChannelCourse" SET "syncState" = NULL WHERE id = $1', [row.id]);
    }
    stats.courses.total = folders.length;

    // 3) Materiales: un archivo = una referencia, por el id del archivo.
    const { rows: knownItems } = await db.query(
        `SELECT id, "externalId", "externalModifiedAt", "syncState", "sourceId"
           FROM "MediaChannelItem" WHERE "channelId" = $1 AND provider = 'google_drive'`, [channel.id]);
    const parentOf = new Map(files.map(x => [x.file.id, x.parent]));
    const itemPlan = planSync(knownItems, files.map(x => x.file));
    const fresh = [];
    for (const f of itemPlan.create) {
        const url = driveUrlFor(f);
        if (!url) continue;
        const course = parentOf.get(f.id) ? courseByExt.get(parentOf.get(f.id)) : null;
        const { rows } = await db.query(
            `INSERT INTO "MediaChannelItem" ("channelId", "courseId", "sourceId", kind, provider, "externalKey", "externalId", url, "mimeType", title, external, "externalModifiedAt", "syncState")
             VALUES ($1,$2,$3,$4,'google_drive',$5,$6,$7,$8,$9,$10,$11,'nuevo')
             ON CONFLICT ("channelId", "externalKey") DO NOTHING
             RETURNING id, url, provider`,
            [channel.id, course?.id || null, source.id, itemKindFromMime(f.mimeType), `google_drive:${f.id}`, f.id, url,
                clean(f.mimeType, 120), stripExt(f.name), JSON.stringify(externalRecordFor(url)), f.modifiedTime || null]
        );
        if (rows[0]) { fresh.push(rows[0]); stats.items.nuevo++; }
    }
    for (const { row, file } of itemPlan.update) {
        await db.query(
            `UPDATE "MediaChannelItem" SET "externalModifiedAt" = $1, "mimeType" = $2, "syncState" = 'modificado', "updatedAt" = NOW() WHERE id = $3`,
            [file.modifiedTime || null, clean(file.mimeType, 120), row.id]);
        stats.items.modificado++;
    }
    for (const { row, file } of itemPlan.unchanged) {
        stats.items.sinCambios++;
        if (row.syncState === 'inaccesible' || !row.externalModifiedAt) {
            await db.query('UPDATE "MediaChannelItem" SET "syncState" = CASE WHEN "syncState" = \'inaccesible\' THEN NULL ELSE "syncState" END, "externalModifiedAt" = COALESCE("externalModifiedAt", $1) WHERE id = $2', [file.modifiedTime || null, row.id]);
        }
    }
    // Lo que ESTA fuente trajo y ya no aparece: se marca, no se borra. Con un
    // listado parcial no se marca nada (no se sabe si falta o no se alcanzó).
    if (!stats.partial) {
        for (const row of itemPlan.missing.filter(r => r.sourceId === source.id && r.syncState !== 'inaccesible')) {
            await db.query(`UPDATE "MediaChannelItem" SET "syncState" = 'inaccesible', "updatedAt" = NOW() WHERE id = $1`, [row.id]);
            stats.items.inaccesible++;
        }
    }

    // 4) ¿Lo nuevo se puede ver sin sesión? Se pregunta al proveedor (fuera de las pruebas).
    if (!fetchImpl && fresh.length) {
        try { stats.availability = (await verifyItems(fresh.slice(0, 60))).counts; } catch (e) { console.warn('[trainings] verificación tras sincronizar:', e?.message); }
    }
    return stats;
};

const recordSync = (sourceId, status, detail, stats) => db.query(
    `UPDATE "MediaChannelSource" SET "lastSyncAt" = NOW(), "lastSyncStatus" = $1, "lastSyncDetail" = $2, "lastSyncStats" = $3, "updatedAt" = NOW() WHERE id = $4`,
    [status, clean(detail, 400), stats ? JSON.stringify(stats) : null, sourceId]);

export const syncSourceNow = async (req, res) => {
    let scope = null;
    try {
        scope = await scopedChild(req, res, 'MediaChannelSource', req.params.id);
        if (!scope) return;
        const stats = await syncSource({ source: scope.row, channel: scope.channel, clubId: scope.clubId });
        await recordSync(scope.row.id, stats.partial ? 'parcial' : 'ok', stats.partial ? 'La carpeta es grande: se importó una parte. Vuelve a sincronizar para continuar.' : '', stats);
        return res.json({ ok: true, stats });
    } catch (e) {
        // El fallo queda REGISTRADO en la fuente: no se simula una sincronización.
        if (scope?.row?.id) await recordSync(scope.row.id, 'error', e?.message || 'Error', null).catch(() => {});
        return fail(res, e, 'No se pudo sincronizar la fuente.');
    }
};

/** Sincronización PROGRAMADA (cron diario): sólo las fuentes en modo API con «automática» encendida. */
export const runScheduledSourceSync = async ({ limit = 20, budgetMs = 90000 } = {}) => {
    await ensureTrainingChannelSchema();
    const deadline = Date.now() + budgetMs;
    const { rows } = await db.query(
        `SELECT s.*, c."clubId" AS "_clubId" FROM "MediaChannelSource" s JOIN "MediaChannel" c ON c.id = s."channelId"
          WHERE s."autoSync" = true AND s.mode = 'api' AND COALESCE(c.status, '') <> 'archivado'
          ORDER BY s."lastSyncAt" ASC NULLS FIRST LIMIT $1`, [limit]);
    const out = { processed: 0, failed: 0 };
    for (const source of rows) {
        if (Date.now() > deadline) break;
        try {
            const channel = await adminChannel(source._clubId, source.channelId);
            const stats = await syncSource({ source, channel, clubId: source._clubId, budgetMs: 30000 });
            await recordSync(source.id, stats.partial ? 'parcial' : 'ok', '', stats);
            out.processed++;
        } catch (e) {
            await recordSync(source.id, 'error', e?.message || 'Error', null).catch(() => {});
            out.failed++;
        }
    }
    return out;
};

// ── Conexión autorizada de Google Drive (OAuth) ──────────────────────────────

const redirectUri = () => process.env.GOOGLE_DRIVE_REDIRECT_URI || 'https://app.clubplatform.org/api/trainings/drive/oauth/callback';
const PANEL_PATH = '/admin/canales-capacitacion';

export const driveStatus = async (req, res) => {
    try {
        await ensureTrainingChannelSchema();
        const clubId = adminScopeOf(req);
        const connection = await driveConnectionOf(clubId);
        return res.json({
            oauthConfigured: driveOAuthConfigured(), apiKeyConfigured: driveApiKeyConfigured(),
            connection: connection ? { email: connection.email, since: connection.updatedAt } : null,
        });
    } catch (e) { return fail(res, e, 'No se pudo consultar la conexión de Google Drive.'); }
};

export const driveOAuthStart = async (req, res) => {
    try {
        await ensureTrainingChannelSchema();
        const clubId = adminScopeOf(req);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el sitio.' });
        // Adónde volver: SÓLO al panel de canales, sobre el origen desde el que se pidió.
        let returnTo = '';
        try { const o = new URL(String(req.headers.origin || req.headers.referer || '')); if (o.protocol === 'https:') returnTo = `${o.origin}${PANEL_PATH}`; } catch { /* sin origen legible */ }
        return res.json({ url: driveConsentUrl({ clubId, userId: req.user.id || null, redirectUri: redirectUri(), returnTo }) });
    } catch (e) { return fail(res, e, 'No se pudo iniciar la conexión con Google Drive.'); }
};

/** Retorno de Google. Sin sesión (es una redirección del navegador): lo que autoriza es el `state` firmado. */
export const driveOAuthCallback = async (req, res) => {
    const back = (base, result) => res.redirect(`${base || PANEL_PATH}${(base || PANEL_PATH).includes('?') ? '&' : '?'}drive=${result}`);
    try {
        await ensureTrainingChannelSchema();
        if (req.query.error) return back('', 'denegado');
        const done = await completeDriveOAuth({ code: req.query.code, state: req.query.state, redirectUri: redirectUri() });
        return back(done.returnTo, 'conectado');
    } catch (e) {
        console.error('[trainings] driveOAuthCallback:', e?.code || '', e?.message);
        return back('', 'error');
    }
};

export const driveDisconnect = async (req, res) => {
    try {
        await ensureTrainingChannelSchema();
        await removeDriveConnection(adminScopeOf(req));
        return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'No se pudo desconectar Google Drive.'); }
};

// ── Analítica del canal ──────────────────────────────────────────────────────
//
// Contadores diarios REALES (`MediaChannelMetric`). Se separa lo verificado
// (reproducciones y segundos del reproductor propio) de las APERTURAS de un
// reproductor ajeno: de Drive, YouTube o Vimeo sólo sabemos que el visor se
// abrió. No hay métrica de finalización de contenidos externos y no se inventa.
export const channelAnalytics = async (req, res) => {
    try {
        const scope = await scopedChannel(req, res, req.params.id);
        if (!scope) return;
        const days = Math.min(365, Math.max(1, Math.round(Number(req.query.days) || 30)));
        const [byType, byTarget, byDay, courses, items, videos] = await Promise.all([
            db.query(`SELECT type, SUM(count)::int AS n FROM "MediaChannelMetric" WHERE "channelId" = $1 AND date >= CURRENT_DATE - $2::int GROUP BY type`, [scope.channel.id, days]),
            db.query(`SELECT "videoId" AS id, type, SUM(count)::int AS n FROM "MediaChannelMetric" WHERE "channelId" = $1 AND "videoId" <> '' AND date >= CURRENT_DATE - $2::int GROUP BY "videoId", type`, [scope.channel.id, days]),
            db.query(`SELECT date, type, SUM(count)::int AS n FROM "MediaChannelMetric" WHERE "channelId" = $1 AND date >= CURRENT_DATE - $2::int GROUP BY date, type ORDER BY date ASC`, [scope.channel.id, days]),
            db.query('SELECT id, title FROM "MediaChannelCourse" WHERE "channelId" = $1', [scope.channel.id]),
            db.query('SELECT id, title, provider, kind FROM "MediaChannelItem" WHERE "channelId" = $1', [scope.channel.id]),
            db.query('SELECT id, title FROM "MediaChannelVideo" WHERE "channelId" = $1', [scope.channel.id]),
        ]);
        const names = new Map([
            ...courses.rows.map(r => [r.id, { title: r.title, what: 'curso' }]),
            ...items.rows.map(r => [r.id, { title: r.title || '(sin título)', what: r.kind, provider: r.provider }]),
            ...videos.rows.map(r => [r.id, { title: r.title, what: 'video', provider: 'library' }]),
        ]);
        const targets = new Map();
        for (const r of byTarget.rows) {
            const t = targets.get(r.id) || { id: r.id, ...(names.get(r.id) || { title: '(eliminado)', what: '' }), counts: {} };
            t.counts[r.type] = r.n;
            targets.set(r.id, t);
        }
        return res.json({
            days,
            totals: Object.fromEntries(byType.rows.map(r => [r.type, r.n])),
            verifiedTypes: VERIFIED_METRIC_TYPES,
            targets: [...targets.values()],
            daily: byDay.rows,
        });
    } catch (e) { return fail(res, e, 'No se pudo cargar la analítica.'); }
};

export default {
    listChannels, getChannelFull, searchClubs, createCourse, patchCourse, reorderContents, addItems, patchItem,
    removeItem, verifyChannelItems, addSource, patchSource, removeSource, syncSource, syncSourceNow,
    runScheduledSourceSync, driveStatus, driveOAuthStart, driveOAuthCallback, driveDisconnect, channelAnalytics,
    CHANNEL_STATES,
};
