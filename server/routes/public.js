import express from 'express';
import { autoRegisterClub } from '../controllers/saasController.js';
import multer from 'multer';
import multerS3 from 'multer-s3';
import { s3 } from '../lib/storage.js';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';

const router = express.Router();

// This endpoint is used by the generic SaaS landing page (RegisterClub.tsx wizard)
router.post('/register-club', autoRegisterClub);

import { getRobotsTxt, getSitemap } from '../controllers/seoController.js';
router.get('/seo/robots.txt', getRobotsTxt);
router.get('/seo/sitemap.xml', getSitemap);

import db from '../lib/db.js';
import prisma from '../lib/prisma.js';

// Tracking de Email Marketing (sin autenticación): pixel de apertura y redirección de clics.
import { trackOpen, trackClick, handleResendWebhook } from '../controllers/emailMarketingController.js';
import { handleSiteWebhook } from '../controllers/emailProviderController.js';
router.get('/em/o/:rid', trackOpen);
router.get('/em/c/:rid', trackClick);
// v4.1442 — webhook del proveedor de correo de CADA sitio (firma Svix propia).
router.post('/em/webhook/:token', handleSiteWebhook);

// Centro público de preferencias + doble opt-in (v4.570).
import { getPreferencesPage, updatePreferences, subscribe, confirmSubscription } from '../controllers/emailPreferencesController.js';
router.get('/preferences', getPreferencesPage);
router.post('/preferences', express.json(), updatePreferences);
router.post('/subscribe', express.json(), subscribe);
router.get('/confirm', confirmSubscription);
// Webhook de Resend: rebotes y quejas → baja automática del contacto.
router.post('/resend-webhook', handleResendWebhook);

// Webhook de Resend Inbound: correos entrantes → bandeja del club.
// Capturamos el cuerpo crudo (rawBody) para poder verificar la firma Svix de Resend.
import { handleInboundEmail } from '../controllers/EmailAccountController.js';
router.post(
    '/inbound-email',
    express.json({ limit: '10mb', verify: (req, _res, buf) => { req.rawBody = buf; } }),
    handleInboundEmail
);

// Baja de suscripción de Email Marketing (sin autenticación; enlace en el pie del correo).
router.get('/unsubscribe', async (req, res) => {
    const { cid } = req.query;
    const page = (title, message) => `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
        <body style="font-family:Arial,sans-serif;background:#f3f4f6;margin:0;padding:48px 16px;text-align:center;color:#374151">
            <div style="max-width:480px;margin:0 auto;background:#fff;border-radius:16px;padding:40px 24px;box-shadow:0 1px 3px rgba(0,0,0,0.1)">
                <h1 style="font-size:20px;color:#111827">${title}</h1>
                <p style="font-size:14px;color:#6b7280">${message}</p>
            </div>
        </body></html>`;
    try {
        if (!cid) return res.status(400).send(page('Enlace inválido', 'No pudimos identificar tu suscripción.'));
        await prisma.crmContact.update({
            where: { id: cid },
            data: { optedOutAt: new Date() },
        });
        res.send(page('Suscripción cancelada', 'Ya no recibirás más correos de esta lista. Gracias.'));
    } catch (error) {
        console.error('[public] unsubscribe:', error);
        res.send(page('Suscripción cancelada', 'Tu solicitud ha sido registrada.'));
    }
});

router.get('/documents/:clubIdOrSubdomain', async (req, res) => {
    try {
        const { clubIdOrSubdomain } = req.params;
        // Search first by ID (UUID)
        let result = await db.query(
            'SELECT id, "fileName", "fileUrl", "fileSize", category, "createdAt" FROM "ClubDocument" WHERE "clubId" = $1 ORDER BY "createdAt" DESC',
            [clubIdOrSubdomain]
        );

        // If no results, search by subdomain in 'Club' table
        if (result.rows.length === 0) {
            const clubRes = await db.query('SELECT id FROM "Club" WHERE subdomain = $1 OR domain = $1 LIMIT 1', [clubIdOrSubdomain]);
            if (clubRes.rows.length > 0) {
                const realId = clubRes.rows[0].id;
                result = await db.query(
                    'SELECT id, "fileName", "fileUrl", "fileSize", category, "createdAt" FROM "ClubDocument" WHERE "clubId" = $1 ORDER BY "createdAt" DESC',
                    [realId]
                );
            }
        }

        res.json(result.rows);
    } catch (error) {
        console.error('[Public Documents] Error:', error);
        res.status(500).json({ error: 'Error al obtener recursos' });
    }
});

// --- DISTRICT MULTIMEDIA UPLOAD LOGIC ("Rotary En Acción") ---

// 1. Endpoint para pre-firmar la carga directa a S3 desde el cliente usando la ruta compliant 'clubs/...'
router.get('/district-media/presign', async (req, res) => {
    try {
        let { fileName, fileType, clubId } = req.query;
        if (!fileName) return res.status(400).json({ error: 'Falta el nombre del archivo' });

        // Fallback de MIME type si el navegador no lo envió
        if (!fileType || fileType === 'application/octet-stream') {
            const ext = fileName.split('.').pop()?.toLowerCase();
            if (['mp4', 'm4v'].includes(ext)) fileType = 'video/mp4';
            else if (ext === 'mov') fileType = 'video/quicktime';
            else if (ext === 'webm') fileType = 'video/webm';
            else if (['jpg', 'jpeg'].includes(ext)) fileType = 'image/jpeg';
            else if (ext === 'png') fileType = 'image/png';
            else if (ext === 'webp') fileType = 'image/webp';
            else if (ext === 'svg') fileType = 'image/svg+xml';
            else fileType = 'application/octet-stream';
        }

        // Buscar ID del club o distrito 4271 si no se proveyó
        let targetClubId = clubId || null;
        if (!targetClubId) {
            try {
                const districtRes = await db.query(
                    'SELECT id FROM "Club" WHERE name ILIKE $1 OR domain ILIKE $1 OR subdomain ILIKE $1 LIMIT 1', 
                    ['%4271%']
                );
                targetClubId = districtRes.rows[0]?.id || null;
            } catch { }
        }

        const isVideo = fileType.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(fileName);
        const folderStr = isVideo ? 'videos' : 'images';
        const safeName = fileName.replace(/[^a-zA-Z0-9.\-_]/g, '');
        // CRÍTICO: La política IAM/S3 restringe las cargas a la ruta 'clubs/*'.
        // Usar 'clubs/' garantiza permisos S3 válidos en producción.
        const key = `clubs/${targetClubId || '4271'}/${folderStr}/${Date.now()}-${safeName}`;
        
        const bucket = process.env.AWS_BUCKET_NAME || 'rotary-platform-assets';
        const command = new PutObjectCommand({ 
            Bucket: bucket, 
            Key: key, 
            ContentType: fileType 
        });
        const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 3600 });
        
        const encodedKey = key.split('/').map(seg => encodeURIComponent(seg)).join('/');
        const url = `https://${bucket}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${encodedKey}`;
        
        res.json({ uploadUrl, url, s3Key: key, fileType });
    } catch (e) {
        console.error('Error presigning S3 URL for district media:', e);
        res.status(500).json({ error: 'Error presigning S3 URL' });
    }
});

// 2. Endpoint GET para cargar un registro existente por ID (para editar / recargar)
router.get('/district-media/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const result = await db.query(
            `SELECT id, name, email, phone, message, "clubId", metadata, "createdAt", "updatedAt"
             FROM "Lead"
             WHERE id = $1 OR metadata->>'submissionId' = $1
             LIMIT 1`,
            [id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Registro no encontrado' });
        }
        const row = result.rows[0];
        const meta = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : (row.metadata || {});
        
        const nameParts = (row.name || '').split(' ');
        const firstName = meta.firstName || nameParts[0] || '';
        const lastName = meta.lastName || nameParts.slice(1).join(' ') || '';

        res.json({
            id: row.id,
            submissionId: meta.submissionId || row.id,
            firstName,
            lastName,
            email: row.email || meta.email || '',
            phone: row.phone || meta.phone || '',
            clubName: meta.clubName || '',
            role: meta.role || '',
            message: row.message || meta.message || '',
            files: meta.files || [],
            createdAt: row.createdAt
        });
    } catch (error) {
        console.error('Error fetching district media record:', error);
        res.status(500).json({ error: 'Error al recuperar registro' });
    }
});

// 3. Endpoint PUT para actualizar un registro existente (conservar archivos previos, agregar o reemplazar)
router.put('/district-media/:id', express.json(), async (req, res) => {
    try {
        const { id } = req.params;
        const { firstName, lastName, email, phone, clubName, role, message, uploadedFiles } = req.body;
        
        const existing = await db.query(
            `SELECT id, "clubId", metadata FROM "Lead" WHERE id = $1 OR metadata->>'submissionId' = $1 LIMIT 1`,
            [id]
        );
        if (existing.rows.length === 0) {
            return res.status(404).json({ error: 'Registro no encontrado' });
        }
        const lead = existing.rows[0];
        const oldMeta = typeof lead.metadata === 'string' ? JSON.parse(lead.metadata) : (lead.metadata || {});
        const fileData = uploadedFiles || oldMeta.files || [];

        const updatedMeta = {
            ...oldMeta,
            firstName,
            lastName,
            email,
            phone,
            clubName,
            role,
            files: fileData,
            updatedAt: new Date().toISOString()
        };

        const fullName = `${firstName || ''} ${lastName || ''}`.trim() || 'Sin Nombre';

        await db.query(
            `UPDATE "Lead"
             SET name = $1, email = $2, phone = $3, subject = $4, message = $5, metadata = $6, "updatedAt" = NOW()
             WHERE id = $7`,
            [
                fullName,
                email || lead.email,
                phone || lead.phone,
                `Multimedia: ${clubName || 'N/A'}`,
                message || null,
                JSON.stringify(updatedMeta),
                lead.id
            ]
        );

        // Registro centralizado en MediaLibrary (best-effort)
        const bucket = process.env.AWS_BUCKET_NAME || 'rotary-platform-assets';
        for (const file of fileData) {
            const isVid = file.mimetype?.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.originalName || '');
            await db.query(`
                INSERT INTO "Media" (id, filename, url, type, size, bucket, region, "clubId", "s3Key", "sourceType", "sourceId", "sourceLabel", "createdAt")
                VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, 'district_submission', $9, $10, NOW())
            `, [
                file.originalName, 
                file.url, 
                isVid ? 'video' : 'image', 
                file.size || 0, 
                bucket, 
                process.env.AWS_REGION || 'us-east-1', 
                lead.clubId, 
                file.s3Key || null, 
                lead.id, 
                clubName || 'Rotary En Acción'
            ]).catch(() => {});
        }

        res.json({ success: true, id: lead.id, submissionId: oldMeta.submissionId || lead.id, filesCount: fileData.length });
    } catch (error) {
        console.error('Error updating district media record:', error);
        res.status(500).json({ error: error.message || 'Error al actualizar multimedia.' });
    }
});

// 4. Endpoint final POST para guardar nuevo registro de Metadata en BD y S3 (payload liviano JSON)
router.post('/district-media', express.json(), async (req, res) => {
    try {
        const { firstName, lastName, email, phone, clubName, role, message, uploadedFiles } = req.body;
        
        const fileData = uploadedFiles || [];
        const submissionId = randomUUID();

        const metadataPayload = {
            submissionId: submissionId,
            timestamp: new Date().toISOString(),
            user: {
                firstName,
                lastName,
                email,
                phone,
                clubName,
                role
            },
            message,
            files: fileData
        };

        // Buscamos el ID del distrito 4271 para asociarlo
        const districtRes = await db.query(
            'SELECT id FROM "Club" WHERE name ILIKE $1 OR domain ILIKE $1 OR subdomain ILIKE $1 LIMIT 1', 
            ['%4271%']
        );
        const clubId = districtRes.rows[0]?.id || null;

        // 1. Guardar metadata en S3 usando la ruta permitida 'clubs/...' (Respaldo best-effort)
        const bucket = process.env.AWS_BUCKET_NAME || 'rotary-platform-assets';
        const s3Key = `clubs/${clubId || '4271'}/metadata/${Date.now()}-${submissionId}.json`;

        try {
            await s3.send(new PutObjectCommand({
                Bucket: bucket,
                Key: s3Key,
                Body: JSON.stringify(metadataPayload, null, 2),
                ContentType: 'application/json'
            }));
        } catch (s3MetaErr) {
            console.warn('[DistrictMedia] S3 metadata backup non-blocking warning:', s3MetaErr.message);
        }

        await db.query(`
        CREATE TABLE IF NOT EXISTS "Lead" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "clubId" TEXT REFERENCES "Club"(id),
            name VARCHAR(255) NOT NULL,
            email VARCHAR(255) NOT NULL,
            phone VARCHAR(50),
            subject VARCHAR(255),
            message TEXT,
            source VARCHAR(50) DEFAULT 'contact_form',
            status VARCHAR(30) DEFAULT 'new',
            notes TEXT,
            metadata JSONB DEFAULT '{}',
            "createdAt" TIMESTAMPTZ DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ DEFAULT NOW()
        );`);
        await db.query(`ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'`).catch(() => { });

        const leadInsert = await db.query(
            `INSERT INTO "Lead" (name, email, phone, subject, message, "clubId", source, metadata)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
            [
                `${firstName || ''} ${lastName || ''}`.trim() || 'Sin Nombre',
                email || 'sin-correo@example.com',
                phone || null,
                `Multimedia: ${clubName || 'N/A'}`,
                message || null,
                clubId || null,
                'district_multimedia_form',
                JSON.stringify({ 
                    ...(metadataPayload.user || {}),
                    submissionId: submissionId,
                    files: fileData || [],
                    s3MetadataKey: s3Key || null
                })
            ]
        );

        const newLeadId = leadInsert.rows[0]?.id || submissionId;

        // 2. Registrar en la Biblioteca Multimedia centralizada de Club Platform
        for (const file of fileData) {
            const isVid = file.mimetype?.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.originalName || '');
            await db.query(`
                INSERT INTO "Media" (id, filename, url, type, size, bucket, region, "clubId", "s3Key", "sourceType", "sourceId", "sourceLabel", "createdAt")
                VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, 'district_submission', $9, $10, NOW())
            `, [
                file.originalName, 
                file.url, 
                isVid ? 'video' : 'image', 
                file.size || 0, 
                bucket, 
                process.env.AWS_REGION || 'us-east-1', 
                clubId, 
                file.s3Key || null, 
                newLeadId, 
                clubName || 'Rotary En Acción'
            ]).catch(() => {});
        }

        if (clubId) {
            await db.query(`UPDATE "Lead" SET "clubId" = $1 WHERE "clubId" IS NULL AND source = 'district_multimedia_form'`, [clubId]).catch(() => {});
        }

        res.json({ success: true, id: newLeadId, submissionId: submissionId, filesCount: fileData.length });
    } catch (error) {
        console.error('Error procesando metadata del distrito:', error);
        res.status(500).json({ error: error.message || 'Error finalizando el envío de multimedia.' });
    }
});

// v4.595 — País del visitante a partir de los encabezados que agrega la CDN
// (Vercel / Cloudflare). No se consulta ningún servicio externo, no se guarda
// la IP y no se escribe nada en base de datos: sólo se lee el encabezado y se
// devuelve el código ISO-3166 alpha-2. Lo usa el botón "Postular Proyecto"
// para mostrarse únicamente a visitantes desde Colombia (o en Español).
router.get('/geo', (req, res) => {
    const header = (...names) => {
        for (const name of names) {
            const value = req.headers[name];
            if (value) return String(value).trim().toUpperCase();
        }
        return null;
    };
    // 'XX' es lo que devuelve Vercel cuando no puede geolocalizar la petición.
    const raw = header('x-vercel-ip-country', 'cf-ipcountry', 'x-country-code', 'x-geo-country');
    const country = raw && /^[A-Z]{2}$/.test(raw) && raw !== 'XX' ? raw : null;

    res.set('Cache-Control', 'no-store');
    res.json({ country });
});

import { getFooterSkinPublic } from '../controllers/systemController.js';
router.get('/footer-skin', getFooterSkinPublic);

// Generador público de pendones (mesa de trabajo 80×180 cm).
// Devuelve la plantilla por defecto y sirve la imagen de fondo con CORS
// abierto para que el cliente pueda exportar a PDF sin "tainted canvas".
import { getPublicTemplate, proxyBannerImage } from '../controllers/bannerTemplateController.js';
import { servePublicMedia, headPublicMedia } from '../controllers/publicMediaController.js';
router.get('/banner-template', getPublicTemplate);
router.get('/banner-image', proxyBannerImage);

// ── Archivos públicos de la Biblioteca de Medios ─────────────────────────
//
// La dirección ESTABLE de un documento publicado: `/api/public/media/:id`.
// Sin sesión, sin Unicode que ningún cliente pueda normalizar y sin firma
// guardada en ninguna parte — la firma se genera al vuelo y dura cinco
// minutos, así que el enlace repartido por WhatsApp sigue sirviendo dentro de
// un mes. Un archivo bajo un prefijo privado responde 404, no 403.
//
// Las dos formas van declaradas de la MÁS específica a la más general: con
// `/:id` primero, `/:id/:nombre` sería inalcanzable (`check:routes`).
router.get('/media/:id/:nombre', servePublicMedia);
router.get('/media/:id', servePublicMedia);
router.head('/media/:id/:nombre', headPublicMedia);
router.head('/media/:id', headPublicMedia);

// Subida pública del logo del club: auto-recorta los espacios vacíos (sharp
// .trim) y devuelve un data URL (no se guarda en S3; es efímero por sesión).
const bannerLogoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
let _sharpBannerLogo = null;
const getBannerLogoSharp = async () => _sharpBannerLogo || (_sharpBannerLogo = (await import('sharp')).default);
router.post('/banner-logo', bannerLogoUpload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo' });
        const sharp = await getBannerLogoSharp();
        let buf;
        try {
            buf = await sharp(req.file.buffer).trim(10).resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        } catch {
            buf = await sharp(req.file.buffer).resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        }
        res.json({ dataUrl: `data:image/png;base64,${buf.toString('base64')}` });
    } catch (error) {
        console.error('[public banner-logo]', error);
        res.status(500).json({ error: 'No se pudo procesar el logo' });
    }
});

// ── Plantillas IA — portal PÚBLICO (sin login) ────────────────────────
//
// Mismo patrón que el generador de pendones: cualquiera con el enlace genera su
// pieza. La diferencia importante es que acá el público SÓLO manda valores de
// variables declaradas; el diseño viene de la publicación guardada y no se
// puede tocar desde la petición. Ver la cabecera de `designPublicController.js`.
import { clubCatalogFresh } from '../lib/clubCatalog.js';
import { getPublicTemplate as getPublicDesign, publicClubs, renderPublic, publicMessage, publicPhoto, publicBackdrop, publicBackdropSync, publicVerify, markUsed }
    from '../controllers/designPublicController.js';
// 12 MB: una foto de móvil moderna entra holgada y un archivo mayor es casi
// siempre un error (o alguien probando el límite). Se procesa en memoria y no
// se guarda: la respuesta es un data URL.
const designPhotoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: 1 } });
// El buscador va ANTES de `/design/:slug`, o Express toma «clubs» por un slug.
// v4.1269 — la lista sale del Catálogo Maestro vivo.
router.get('/design/clubs', clubCatalogFresh, publicClubs);
router.get('/design/:slug', getPublicDesign);
router.post('/design/:slug/render', renderPublic);
router.post('/design/:slug/message', publicMessage);
router.post('/design/:slug/photo', designPhotoUpload.single('file'), publicPhoto);
// Un data URL de una foto adaptada ronda los 1-3 MB: el límite por defecto de
// express.json lo rechazaría con un 413 sin explicación.
const renderPublicJson = express.json({ limit: '12mb' });
router.post('/design/:slug/backdrop', renderPublicJson, publicBackdrop);
router.get('/design/:slug/backdrop/:taskId', publicBackdropSync);
// La preservación se MIDE: qué pasó con las personas de la fotografía.
router.post('/design/:slug/verify', renderPublicJson, publicVerify);
router.post('/design/:slug/used', markUsed);

// ── Calendario de Capacitaciones y Soporte — herramienta PÚBLICA (sin login) ──
// El usuario busca su sitio, valida suscripción, reserva y gestiona su cita con
// un enlace mágico (publicToken). Mismo patrón público que el generador de pendones.
import * as trainingPublic from '../controllers/trainingPublicController.js';
import { ensureTrainingSchema as ensureTrainingSchemaPublic } from '../lib/ensureTrainingSchema.js';
// Asegura las tablas del módulo también en las rutas públicas (el build no corre db push).
router.use('/training', async (req, res, next) => {
    try { await ensureTrainingSchemaPublic(); next(); } catch (e) { console.error('[public training] ensureSchema:', e); res.status(500).json({ error: 'No se pudo preparar el módulo' }); }
});
router.get('/training/sites', trainingPublic.searchSites);
router.get('/training/config', trainingPublic.publicConfigAndTypes);
router.get('/training/site-status', trainingPublic.publicSiteStatus);
router.get('/training/slots', trainingPublic.publicSlots);
router.post('/training/appointments', trainingPublic.createPublicAppointment);
router.post('/training/activation-checkout', trainingPublic.publicActivationCheckout);
router.get('/training/appointments/:token', trainingPublic.getPublicAppointment);
router.get('/training/appointments/:token/ics', trainingPublic.publicIcs);
router.get('/training/appointments/:token/calendar-links', trainingPublic.publicCalendarLinks);
router.post('/training/appointments/:token/cancel', trainingPublic.cancelPublicAppointment);
router.post('/training/appointments/:token/reschedule', trainingPublic.reschedulePublicAppointment);

export default router;
