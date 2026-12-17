import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import db from '../lib/db.js';
import multer from 'multer';
import multerS3 from 'multer-s3';
import { s3 } from '../lib/storage.js';
import { ingestMemorySafe } from '../services/brainService.js';
import { assertEventCapability, allowedEventIdsFor, canCreateEventsFor, holdsCapability } from '../lib/eventAccess.js';
import { attachGrant } from '../middleware/institutionalGuard.js';
import { resourceCapabilitiesFor, isResourceRestricted, canCreateResource } from '../lib/rbacSpec.js';
import { describeLifecycle, LIFECYCLE_METADATA_KEYS } from '../lib/eventLifecycle.js';
import { resolveSiteEventTimezone } from '../lib/siteEventTimezone.js';
import { stampHotelsUpdate } from '../lib/eventHotels.js';
import {
    presignHotelUpload, confirmHotelSlide, confirmHotelDocument, listHotelOrphans, deleteHotelOrphans,
} from '../controllers/eventHotelsController.js';
import { downloadHotelsGuide, hotelsGuideSummary, hotelsGuideStats } from '../controllers/eventDocumentController.js';

const router = express.Router();

// ── S3 Upload for event cover image ──────────────────────────────────────────
const uploadEventImage = multer({
    storage: multerS3({
        s3,
        bucket: process.env.AWS_BUCKET_NAME || 'rotary-platform-assets',
        contentType: multerS3.AUTO_CONTENT_TYPE,
        key: (req, file, cb) => {
            const safe = file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '');
            cb(null, `events/${Date.now()}-${safe}`);
        },
    }),
    fileFilter: (req, file, cb) => {
        if (/image\/(jpeg|jpg|png|webp|gif)/.test(file.mimetype)) return cb(null, true);
        cb(new Error('Solo se permiten imágenes JPG, PNG, WEBP o GIF'));
    },
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
});

// POST /api/calendar/events/upload-image — sube portada o imagen a galería
router.post('/events/upload-image', authMiddleware, (req, res, next) => {
    uploadEventImage.single('image')(req, res, (err) => {
        if (err) return res.status(400).json({ error: err.message });
        next();
    });
}, (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No se recibió imagen' });
    res.json({ url: req.file.location });
});

// v4.1275.0 — «Hoteles de la conferencia»: diapositivas y guía en PDF de UN
// evento. El navegador sube directo a S3 con una URL prefirmada; el servidor
// valida los bytes, optimiza y publica (ver eventHotelsController.js).
router.post('/events/:id/hotels/presign', authMiddleware, presignHotelUpload);
router.post('/events/:id/hotels/slides', authMiddleware, confirmHotelSlide);
router.post('/events/:id/hotels/document', authMiddleware, confirmHotelDocument);
router.get('/events/:id/hotels/orphans', authMiddleware, listHotelOrphans);
router.delete('/events/:id/hotels/orphans', authMiddleware, deleteHotelOrphans);

// v4.1279.0 — Estadísticas de descarga de la guía de hoteles. La descarga es
// PÚBLICA (el botón de la ficha apunta acá y el servidor redirige a S3 tras
// registrar la solicitud); el resumen y las estadísticas son del panel.
router.get('/events/:id/hotels/document/download', downloadHotelsGuide);
router.get('/events/:id/hotels/document/summary', authMiddleware, hotelsGuideSummary);
router.get('/events/:id/hotels/document/stats', authMiddleware, hotelsGuideStats);

// S3 Upload para video del evento (MP4, WEBM, OGV, MOV hasta 100MB)
const uploadEventVideo = multer({
    storage: multerS3({
        s3,
        bucket: process.env.AWS_BUCKET_NAME || 'rotary-platform-assets',
        contentType: multerS3.AUTO_CONTENT_TYPE,
        key: (req, file, cb) => {
            const safe = file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '');
            cb(null, `events/videos/${Date.now()}-${safe}`);
        },
    }),
    fileFilter: (req, file, cb) => {
        if (/video\/(mp4|webm|ogg|quicktime|x-msvideo)/.test(file.mimetype) || /\.(mp4|webm|ogv|mov|m4v)$/i.test(file.originalname)) return cb(null, true);
        cb(new Error('Solo se permiten archivos de video MP4, WEBM, OGV o MOV'));
    },
    limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB
});

// POST /api/calendar/events/upload-video — sube video directo a S3
router.post('/events/upload-video', authMiddleware, (req, res, next) => {
    uploadEventVideo.single('video')(req, res, (err) => {
        if (err) return res.status(400).json({ error: err.message });
        next();
    });
}, (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No se recibió video' });
    res.json({ url: req.file.location });
});

// GET /api/calendar/events/image-proxy — proxy same-origin para canvas (evita CORS de S3)
router.get('/events/image-proxy', authMiddleware, async (req, res) => {
    const { url } = req.query;
    if (!url || typeof url !== 'string') return res.status(400).json({ error: 'URL requerida' });
    try {
        const response = await fetch(url);
        if (!response.ok) return res.status(502).json({ error: 'No se pudo obtener la imagen' });
        const buffer = Buffer.from(await response.arrayBuffer());
        const contentType = response.headers.get('content-type') || 'image/jpeg';
        res.set('Content-Type', contentType);
        res.set('Cache-Control', 'public, max-age=3600');
        res.set('Access-Control-Allow-Origin', '*');
        res.send(buffer);
    } catch (err) {
        console.error('Image proxy error:', err);
        res.status(500).json({ error: 'Error al obtener la imagen' });
    }
});

// ── Publications ──────────────────────────────────────────────────────────────
router.get('/', authMiddleware, async (req, res) => {
    try {
        const clubId = req.user.role === 'administrator' ? req.query.clubId : req.user.clubId;
        if (!clubId && req.user.role !== 'administrator') {
            return res.status(400).json({ error: 'Club ID is required' });
        }
        const whereClause = clubId ? `WHERE "clubId" = $1` : '';
        const params = clubId ? [clubId] : [];
        const [publications, events, siteTz] = await Promise.all([
            db.query(`SELECT * FROM "Publication" ${whereClause} ORDER BY "publishDate" ASC`, params),
            db.query(`SELECT * FROM "CalendarEvent" ${whereClause} ORDER BY "startDate" ASC`, params),
            resolveSiteEventTimezone(clubId),
        ]);
        // v4.1090 — Tercer nivel (rol → módulo → recurso): un alcance acotado
        // a eventos concretos recibe SÓLO ésos. El filtro va acá, en el
        // servidor: «no debe siquiera poder obtener mediante API los datos de
        // eventos para los cuales no tenga autorización». Y las capacidades
        // por evento viajan RESUELTAS (`access`) para que la pantalla pinte y
        // no decida — es aditivo: un cliente anterior sigue leyendo `events`.
        const permitidos = await allowedEventIdsFor(req);
        // v4.1247 — Cada evento viaja con su ciclo de vida (Próximo, En curso,
        // Finalizado, Por confirmar; Borrador, Cancelado) calculado con la hora
        // del servidor: el panel muestra el MISMO estado que ve el público.
        const nowMs = Date.now();
        const filas = (permitidos === null
            ? events.rows
            : events.rows.filter(e => permitidos.includes(String(e.id))))
            .map(e => ({ ...e, lifecycle: describeLifecycle(e, { nowMs, fallbackTz: siteTz }) }));
        const grant = await attachGrant(req);
        const decide = Boolean(grant) && grant.source !== 'none';
        const access = {
            restricted: decide ? isResourceRestricted(grant, 'events') : false,
            canCreate: decide ? canCreateResource(grant, 'events') : true,
            capabilities: Object.fromEntries(filas.map(e => [
                e.id, decide ? resourceCapabilitiesFor(grant, 'events', e.id) : null,
            ])),
        };
        // `eventDefaults.timezone`: la zona con que el panel escribe y lee las
        // horas de un evento que no eligió la suya.
        res.json({ publications: publications.rows, events: filas, access, eventDefaults: { timezone: siteTz } });
    } catch (error) {
        console.error('Calendar Fetch Error:', error);
        res.status(500).json({ error: 'Error al cargar el calendario' });
    }
});

router.post('/publications', authMiddleware, async (req, res) => {
    try {
        const { title, content, platform, publishDate, mediaUrl, aiGenerated } = req.body;
        const result = await db.query(
            `INSERT INTO "Publication" (id, title, content, platform, status, "publishDate", "mediaUrl", "aiGenerated", "clubId", "createdAt", "updatedAt")
             VALUES (gen_random_uuid(), $1, $2, $3, 'draft', $4, $5, $6, $7, NOW(), NOW()) RETURNING *`,
            [title, content, platform, new Date(publishDate), mediaUrl, aiGenerated || false, req.user.clubId]
        );
        res.json(result.rows[0]);
    } catch (error) {
        res.status(500).json({ error: 'Error al crear la publicación' });
    }
});

// ── Events ────────────────────────────────────────────────────────────────────

/**
 * v4.605 — Normaliza el slug público de un evento: minúsculas, sin tildes y
 * con guiones en lugar de espacios o signos. Devuelve null si queda vacío, que
 * es como se representa "sin slug" (el evento se abre por su id).
 */
const normalizeSlug = (value) => {
    const slug = String(value ?? '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')   // quita tildes
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 120);
    return slug || null;
};

/** El slug ya está tomado por otro evento del mismo sitio (índice único). */
const isDuplicateSlug = (error) => error?.code === '23505';
const DUPLICATE_SLUG_MESSAGE = 'Ya hay otro evento de este sitio con esa dirección. Elige otra.';

/**
 * v4.1247 — «Fecha por confirmar». `startDate` es obligatorio en la tabla, así
 * que un evento sin fecha guarda un valor de relleno que el ciclo de vida
 * IGNORA (nunca se muestra ni lo clasifica). Se conserva el que ya tenía; si
 * no hay ninguno, el instante de creación. Sin la marca, una fecha inválida
 * devuelve null y la ruta responde 400 en vez de un 500 de la base.
 */
const isValidDate = (d) => d instanceof Date && Number.isFinite(d.getTime());
const startDateFor = (value, metadata, actual) => {
    const d = value ? new Date(value) : null;
    if (isValidDate(d)) return d;
    if (metadata?.dateTbd === true) return actual ? new Date(actual) : new Date();
    return null;
};
/** Sin fecha confirmada tampoco hay fin. */
const endDateFor = (value, metadata) => {
    if (metadata?.dateTbd === true || !value) return null;
    const d = new Date(value);
    return isValidDate(d) ? d : null;
};

router.post('/events', authMiddleware, async (req, res) => {
    try {
        // v4.1090 — Crear exige `events.create` Y un alcance sin acotar: quien
        // tiene «sólo estos eventos» no puede fabricarse otro.
        if (!(await canCreateEventsFor(req))) {
            return res.status(403).json({ error: 'No tienes permiso para crear eventos en este sitio.' });
        }
        const { title, description, htmlContent, startDate, endDate, location, type, image, images, metadata, slug } = req.body;
        const inicio = startDateFor(startDate, metadata, null);
        if (!inicio) return res.status(400).json({ error: 'Falta la fecha de inicio (o marca «Fecha por confirmar»).' });
        const result = await db.query(
            `INSERT INTO "CalendarEvent" (id, title, description, "htmlContent", "startDate", "endDate", location, type, image, images, "clubId", "createdAt", metadata, slug)
             VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), $11, $12) RETURNING *`,
            [title, description, htmlContent || null, inicio, endDateFor(endDate, metadata), location, type, image || null, images || [], req.user.clubId, metadata || {}, normalizeSlug(slug)]
        );
        const event = result.rows[0];
        if (event?.clubId) {
            ingestMemorySafe({
                clubId: event.clubId,
                kind: 'EVENT',
                sourceType: 'CalendarEvent',
                sourceId: event.id,
                title: event.title,
                content: [event.description, (event.htmlContent || '').replace(/<[^>]+>/g, ' ')].filter(Boolean).join('\n\n'),
                metadata: { type: event.type, startDate: event.startDate, endDate: event.endDate, location: event.location },
            });
        }
        res.json(event);
    } catch (error) {
        if (isDuplicateSlug(error)) return res.status(409).json({ error: DUPLICATE_SLUG_MESSAGE });
        console.error(error);
        res.status(500).json({ error: 'Error al crear el evento' });
    }
});

/**
 * v4.1090 — Qué campos del evento escribe cada CAPACIDAD. Un alcance acotado
 * sólo puede tocar lo que su capacidad cubre; lo demás se conserva tal cual
 * estaba, aunque el cuerpo lo traiga. Con `metadata` se mezcla por clave:
 * `venue` es de la sede, `latir` del panel de inscripción, y el resto de las
 * claves —las de la propia ficha— van con «información».
 */
const EVENT_FIELDS_BY_CAPABILITY = {
    info: ['title', 'description', 'startDate', 'endDate', 'location', 'type', 'slug'],
    media: ['image', 'images'],
    html: ['htmlContent'],
};
// v4.1247 — El estado editorial, la zona horaria, «fecha por confirmar» y
// «todo el día» son parte de la información del evento.
// v4.1275.0 — `hotels` (Hoteles de la conferencia) es de Multimedia.
// v4.1276.0 — `heroMotion` (movimiento de la portada) también.
// v4.1457.0 — `schedule` (Programación del evento, el segundo carrusel) también.
const METADATA_KEYS_BY_CAPABILITY = { venue: ['venue'], registration_panel: ['latir'], media: ['video', 'hotels', 'heroMotion', 'schedule'], info: LIFECYCLE_METADATA_KEYS };

const mergeEventUpdate = (actual, cuerpo, caps) => {
    const puede = (c) => caps === null || caps.includes(c);
    const next = {};
    for (const [cap, campos] of Object.entries(EVENT_FIELDS_BY_CAPABILITY)) {
        for (const campo of campos) next[campo] = puede(cap) ? cuerpo[campo] : actual[campo];
    }
    if (caps === null) {
        next.metadata = cuerpo.metadata || {};
    } else {
        const base = { ...(actual.metadata || {}) };
        const entrante = cuerpo.metadata && typeof cuerpo.metadata === 'object' ? cuerpo.metadata : {};
        const clavesPropias = new Set(Object.values(METADATA_KEYS_BY_CAPABILITY).flat());
        for (const [cap, claves] of Object.entries(METADATA_KEYS_BY_CAPABILITY)) {
            if (!puede(cap)) continue;
            for (const k of claves) { if (k in entrante) base[k] = entrante[k]; else delete base[k]; }
        }
        if (puede('info') || puede('media')) {
            for (const k of Object.keys(entrante)) { if (!clavesPropias.has(k)) base[k] = entrante[k]; }
        }
        next.metadata = base;
    }
    return next;
};

router.put('/events/:id', authMiddleware, async (req, res) => {
    try {
        const { id } = req.params;
        // v4.1090 — Un evento fuera del alcance «no existe» (404), y lo que se
        // escribe se acota a las capacidades sobre ESE evento.
        const alcance = await assertEventCapability(req, id, 'view');
        if (!alcance) return res.status(404).json({ error: 'Evento no encontrado' });
        const event = await db.query('SELECT * FROM "CalendarEvent" WHERE id = $1', [id]);
        if (!event.rows[0]) return res.status(404).json({ error: 'Evento no encontrado' });
        if (req.user.role !== 'administrator' && event.rows[0].clubId !== req.user.clubId) {
            return res.status(403).json({ error: 'No autorizado' });
        }
        const grant = await attachGrant(req);
        const caps = grant && grant.source !== 'none' ? resourceCapabilitiesFor(grant, 'events', id) : null;
        const editables = ['info', 'media', 'html', 'venue', 'registration_panel'];
        if (caps !== null && !editables.some(c => caps.includes(c))) {
            return res.status(403).json({ error: 'No tienes permiso para editar este evento.' });
        }
        const actual = event.rows[0];
        const { title, description, htmlContent, startDate, endDate, location, type, image, images, metadata, slug } = mergeEventUpdate(actual, req.body || {}, caps);
        // v4.1275.0 — «Hoteles de la conferencia»: se normaliza y se sella con
        // quién y cuándo, a partir de lo YA guardado (el historial que mande el
        // navegador se ignora). Sin cambios, conserva su fecha y su historial.
        if (metadata && typeof metadata === 'object' && metadata.hotels !== undefined) {
            const hotels = stampHotelsUpdate(actual.metadata?.hotels, metadata.hotels, req.user);
            if (hotels === undefined) delete metadata.hotels; else metadata.hotels = hotels;
        }
        // `slug` ausente en el cuerpo = no se toca; presente (aunque vacío) sí.
        const nextSlug = slug === undefined ? actual.slug : normalizeSlug(slug);
        const inicio = startDateFor(startDate, metadata, actual.startDate);
        if (!inicio) return res.status(400).json({ error: 'Falta la fecha de inicio (o marca «Fecha por confirmar»).' });
        const result = await db.query(
            `UPDATE "CalendarEvent"
             SET title=$1, description=$2, "htmlContent"=$3, "startDate"=$4, "endDate"=$5,
                 location=$6, type=$7, image=$8, images=$9, metadata=$10, slug=$12
             WHERE id=$11 RETURNING *`,
            [title, description, htmlContent || null, inicio, endDateFor(endDate, metadata), location, type, image || null, images || [], metadata || {}, id, nextSlug]
        );
        const updated = result.rows[0];
        if (updated?.clubId) {
            ingestMemorySafe({
                clubId: updated.clubId,
                kind: 'EVENT',
                sourceType: 'CalendarEvent',
                sourceId: updated.id,
                title: updated.title,
                content: [updated.description, (updated.htmlContent || '').replace(/<[^>]+>/g, ' ')].filter(Boolean).join('\n\n'),
                metadata: { type: updated.type, startDate: updated.startDate, endDate: updated.endDate, location: updated.location },
            });
        }
        res.json(updated);
    } catch (error) {
        if (isDuplicateSlug(error)) return res.status(409).json({ error: DUPLICATE_SLUG_MESSAGE });
        console.error(error);
        res.status(500).json({ error: 'Error al actualizar el evento' });
    }
});

router.delete('/events/:id', authMiddleware, async (req, res) => {
    try {
        const { id } = req.params;
        // v4.1090 — Eliminar es una capacidad SENSIBLE e independiente
        // (`delete`, que exige `events.delete`). Un evento fuera del alcance
        // «no existe»; uno alcanzable sin la capacidad se rechaza.
        const visible = await assertEventCapability(req, id, 'view');
        if (!visible) return res.status(404).json({ error: 'Evento no encontrado' });
        const grant = await attachGrant(req);
        if (grant && grant.source !== 'none' && !holdsCapability(grant, id, 'delete')) {
            return res.status(403).json({ error: 'No tienes permiso para eliminar este evento.' });
        }
        const event = await db.query('SELECT * FROM "CalendarEvent" WHERE id = $1', [id]);
        if (!event.rows[0]) return res.status(404).json({ error: 'Evento no encontrado' });
        if (req.user.role !== 'administrator' && event.rows[0].clubId !== req.user.clubId) {
            return res.status(403).json({ error: 'No autorizado' });
        }
        await db.query('DELETE FROM "CalendarEvent" WHERE id = $1', [id]);
        res.json({ message: 'Evento eliminado' });
    } catch (error) {
        res.status(500).json({ error: 'Error al eliminar el evento' });
    }
});

router.delete('/publications/:id', authMiddleware, async (req, res) => {
    try {
        const { id } = req.params;
        const pub = await db.query('SELECT * FROM "Publication" WHERE id = $1', [id]);
        if (!pub.rows[0]) return res.status(404).json({ error: 'No encontrada' });
        if (req.user.role !== 'administrator' && pub.rows[0].clubId !== req.user.clubId) {
            return res.status(403).json({ error: 'No autorizado' });
        }
        await db.query('DELETE FROM "Publication" WHERE id = $1', [id]);
        res.json({ message: 'Eliminada' });
    } catch (error) {
        res.status(500).json({ error: 'Error al eliminar' });
    }
});

export default router;


