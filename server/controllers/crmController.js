/**
 * crmController.js
 * Controlador completo del CRM WhatsApp — Meta Cloud API
 * NOTA: Club.id es TEXT en esta BD (no UUID puro), todas las FKs son TEXT
 */

import { refreshSmartLists } from '../lib/crmSmartLists.js';
import db from '../lib/db.js';
import crypto from 'crypto';
import { s3 } from '../lib/storage.js';
import { normalizeForMeta, validateForMeta, validatePhoneNumber, sanitizeRawPhone } from '../lib/phone.js';
import { openWebhookEvent, closeWebhookEvent, verifySignature, logOutbound } from '../lib/crmWebhookAudit.js';
import { ensureAutomationSchema } from '../lib/ensureAutomationSchema.js';
import pkg from '@aws-sdk/client-s3';
const { PutObjectCommand } = pkg;

const WA_API_BASE = `https://graph.facebook.com/${process.env.WA_API_VERSION || 'v21.0'}`;

// Queda en el arranque en frío para poder confirmar QUÉ versión está atendiendo
// los webhooks. Es lo primero que hace falta saber cuando el módulo se comporta
// distinto de lo que dice el código que uno está leyendo.
console.log('[WA-CRM] Controlador v4.1363 — cada fallo de campaña con su motivo (131049: marketing a EE. UU. +1 / límite de Meta), sin «Corregir número» ni reintento cuando Meta volvería a rechazarlo; aviso previo de los +1.');
console.log('[WA-CRM] Controlador v4.1285 — traza por mensaje entrante, idempotencia real y lotes completos del webhook.');

// ── Helpers ──────────────────────────────────────────────────────────────────

// ── Helpers ──────────────────────────────────────────────────────────────────

async function syncMetaMediaToS3(mediaId, token, clubId, fileExtension = 'jpg', folder = 'wa-media-in', customMime = 'image/jpeg') {
    try {
        const metaRes = await fetch(`${WA_API_BASE}/${mediaId}`, { headers: { 'Authorization': `Bearer ${token}` } });
        const metaData = await metaRes.json();
        if (!metaData.url) return null;
        
        const binRes = await fetch(metaData.url, { headers: { 'Authorization': `Bearer ${token}` } });
        const buffer = await binRes.arrayBuffer();
        
        const fileName = `${Date.now()}-${crypto.randomUUID().substring(0,8)}.${fileExtension}`;
        const key = `clubs/${clubId}/${folder}/${fileName}`;
        const bucket = process.env.AWS_BUCKET_NAME || 'rotary-platform-assets';
        const contentType = binRes.headers.get('content-type') || customMime;
        
        await s3.send(new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: Buffer.from(buffer),
            ContentType: contentType,
            ACL: 'public-read'
        }));
        
        return `https://${bucket}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${key}`;
    } catch(e) {
        console.error('Error in syncMetaMediaToS3:', e);
        return null;
    }
}

/** Resolve clubId — super admins may not have clubId in JWT, fallback to first club with config */
export async function resolveClubId(req, fromBody = false) {
    if (!req) {
        const platformClubId = '3c648ce7-3c47-41e2-9461-6e40a8615ae6';
        const hasPlatformConfig = await db.query(`SELECT 1 FROM "WhatsAppConfig" WHERE "clubId"=$1`, [platformClubId]).catch(() => ({ rows: [] }));
        if (hasPlatformConfig.rows?.length) return platformClubId;
        const first = await db.query(`SELECT id FROM "Club" LIMIT 1`).catch(() => ({ rows: [] }));
        return first.rows?.[0]?.id || null;
    }
    if (typeof req === 'string') return req;

    const src = fromBody ? req.body : req.query;
    const isAdmin = req.user?.role === 'administrator' || req.user?.role === 'superadmin';

    if (isAdmin && (src?.clubId || req.headers['x-club-id'])) {
        return src?.clubId || req.headers['x-club-id'];
    }
    
    if (req.user?.clubId) return req.user.clubId;
    
    // Super admin without explicit clubId → Prioritize Platform Club (Origen)
    const platformClubId = '3c648ce7-3c47-41e2-9461-6e40a8615ae6';
    const hasPlatformConfig = await db.query(`SELECT 1 FROM "WhatsAppConfig" WHERE "clubId"=$1`, [platformClubId]);
    if (hasPlatformConfig.rows.length) return platformClubId;

    // Fallback: use most recent club that HAS a config
    const r = await db.query(`
        SELECT "clubId" FROM "WhatsAppConfig" 
        ORDER BY "lastVerifiedAt" DESC NULLS LAST 
        LIMIT 1
    `);
    
    if (r.rows.length) return r.rows[0].clubId;

    // Last resort: first club in system
    const first = await db.query(`SELECT id FROM "Club" LIMIT 1`);
    return first.rows[0]?.id || null;
}

async function getClubConfig(clubId) {
    const r = await db.query(`SELECT * FROM "WhatsAppConfig" WHERE "clubId"=$1`, [clubId]);
    return r.rows[0] || null;
}

/**
 * Sincroniza la foto de perfil del contacto.
 * NOTA: la WhatsApp Cloud API de Meta NO expone la foto de perfil de los
 * usuarios que escriben (por privacidad); el webhook sólo entrega el nombre.
 * Por eso es un no-op seguro: existe para no romper las llamadas del webhook
 * (antes lanzaba ReferenceError y abortaba el procesamiento del mensaje para
 * contactos existentes sin foto, impidiendo guardar el mensaje y responder).
 * En el chat se muestran avatares con iniciales como alternativa.
 */
async function trySyncContactPhoto(/* contactId, phone, name, clubId */) {
    return; // Cloud API no provee fotos de perfil de los contactos
}

/**
 * Única puerta de salida hacia Meta. TODA llamada queda registrada en
 * `CrmOutboundLog` con su petición, su respuesta y su código HTTP (v4.702).
 *
 * Se instrumenta acá y no en cada sitio que envía porque es el punto por el que
 * pasan todos: envío de campaña, respuesta de la bandeja, alta de plantilla y
 * comprobación de la conexión. Hasta v4.701 el error de Meta se convertía en un
 * `Error` con el mensaje y se perdía todo lo demás —el `code`, el `error_data`
 * con el detalle, el estado HTTP—, que es exactamente lo que hace falta para
 * distinguir «el número está limitado» de «la plantilla no existe».
 *
 * `audit` es el contexto que el registro no puede deducir (campaña, contacto,
 * plantilla). Sin él la llamada se registra igual: perder la traza por no saber
 * a qué campaña pertenece sería el peor de los dos males.
 */
async function metaApiCall({ method = 'GET', path, body, token, clubId = null, audit = {} }) {
    const url = `${WA_API_BASE}${path}`;
    const opts = {
        method,
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    };
    if (body) opts.body = JSON.stringify(body);

    const startedAt = Date.now();
    let httpStatus = null;
    let data = null;
    let thrown = null;
    try {
        // Con tope de tiempo (regla del proyecto: ningún fetch a un tercero sin
        // él). Sin tope, una Cloud API lenta colgaba el webhook entero hasta los
        // 120 s de Vercel y la respuesta al usuario no salía nunca (v4.1285).
        const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) });
        httpStatus = res.status;
        // Nunca un `.json()` a ciegas: una página de error de un proxy no es
        // JSON y la excepción escondería el HTTP real.
        if (typeof res.text === 'function') {
            const raw = await res.text();
            try { data = raw ? JSON.parse(raw) : null; }
            catch { data = null; thrown = Object.assign(new Error(`Meta respondió algo que no es JSON (HTTP ${httpStatus}): ${raw.slice(0, 200)}`), { httpStatus }); }
        } else {
            data = await res.json();
        }
    } catch (err) {
        // Fallo de red o tiempo agotado. También se registra: un tiempo agotado
        // contra Meta es indistinguible de un envío perdido si no queda anotado.
        thrown = err;
        // Se distinguen para el reintento: un error de red ANTES de conectar
        // no salió; un tiempo agotado pudo haber salido (reintentarlo podría
        // duplicar la respuesta).
        if (err?.name === 'TimeoutError' || err?.name === 'AbortError') err.metaTimeout = true;
        else err.metaNetwork = true;
    }

    const metaError = data?.error || null;
    await logOutbound({
        clubId,
        operation: audit.operation || `${method} ${path.replace(/^\/\d+/, '/:id')}`,
        endpoint: url,
        requestBody: body || null,
        httpStatus,
        responseBody: data,
        messageId: data?.messages?.[0]?.id || null,
        errorCode: metaError?.code ?? (thrown ? 'network' : null),
        errorMessage: metaError?.message || thrown?.message || null,
        durationMs: Date.now() - startedAt,
        ok: !thrown && !metaError,
        campaignId: audit.campaignId || null,
        journeyId: audit.journeyId || null,
        contactId: audit.contactId || null,
        phone: audit.phone || null,
        templateName: audit.templateName || null,
        userId: audit.userId || null,
    });

    if (thrown) throw thrown;
    if (metaError) {
        // El detalle de Meta viaja en el Error para que llegue a la UI: sus
        // rechazos son específicos y convertirlos en «no se pudo enviar» deja a
        // quien corrige sin saber qué corregir.
        const err = new Error(`Meta API Error: ${metaError.message}`);
        err.metaCode = metaError.code;
        err.metaSubcode = metaError.error_subcode;
        err.metaDetails = metaError.error_data?.details || null;
        err.httpStatus = httpStatus;
        throw err;
    }
    return data;
}

/**
 * Envía un mensaje de texto libre por WhatsApp y lo registra en el log.
 * Reutilizable desde la automatización (agente IA / respuestas automáticas).
 * NO marca pausa humana (eso sólo ocurre en envíos manuales del panel).
 *
 * @param {object} p
 * @param {string} p.clubId
 * @param {{id:string, phone:string}} p.contact
 * @param {string} p.text
 * @returns {Promise<{messageId: string|null}>}
 */
export async function sendWhatsAppTextMessage({
    clubId, contact, text,
    // ⚠️ LA LÍNEA POR LA QUE SE ENVÍA (v4.992, multi-WABA).
    //
    // Es el parámetro que cierra el riesgo más caro del módulo. Hasta v4.991 la
    // credencial se DEDUCÍA del sitio (`getClubConfig(clubId)`), así que con dos
    // líneas un mensaje de la Feria de Proyectos podía salir por el número del
    // Distrito — para quien lo recibe, es otra organización escribiéndole.
    //
    // Los tres caminos que llaman a esto son RESPUESTAS a un entrante —la
    // bandeja, el agente y el chatbot—, así que la conexión SIEMPRE se conoce:
    // la resolvió el router. Pasarla es obligatorio en la práctica y el
    // respaldo de abajo existe sólo para no romper un camino que se agregue sin
    // enterarse.
    connection = null,
    connectionId = null,
}) {
    const { getConnection, getDefaultConnection, openToken, markOutbound, markError } =
        await import('../lib/whatsappConnectionStore.js');
    const { sendGuard } = await import('../lib/whatsappConnections.js');

    let conn = connection;
    if (!conn && connectionId) conn = await getConnection(connectionId).catch(() => null);
    if (!conn) {
        // Camino heredado. No se calla: es lo único que permite encontrar a un
        // emisor que todavía no pasa su línea, y con varias cuentas configuradas
        // esto es un envío por el número equivocado esperando a ocurrir.
        conn = await getDefaultConnection(clubId).catch(() => null);
        if (conn) {
            console.warn(
                `[WA-Send] Se envió sin indicar la línea y se usó la principal del sitio ` +
                `(«${conn.displayName}»). Con varias cuentas configuradas esto puede salir ` +
                `por el número equivocado: quien llame a sendWhatsAppTextMessage debe pasar ` +
                `la conexión de la conversación.`
            );
        }
    }

    let phoneNumberId = null;
    let token = null;

    if (conn) {
        // Los tres caminos que llegan acá —agente, chatbot y bandeja— son
        // RESPUESTAS a un entrante: es lo único que una línea QR puede enviar.
        const guard = sendGuard(conn, { purpose: 'reply' });
        if (!guard.ok) {
            // Marcado para que quien llama no lo reintente ni lo confunda con un
            // rechazo de Meta: la línea NO PUEDE enviar y el motivo es nuestro.
            const e = new Error(guard.message);
            e.sendGuard = guard.code;
            throw e;
        }
        // v4.1410 — Línea vinculada por QR (WhatsApp Inteligente): la respuesta
        // sale por SU sesión de Evolution, nunca por la Cloud API ni por otra
        // línea. Mismo registro, misma traza, mismo contador.
        const { isReplyOnly } = await import('../lib/whatsappConnections.js');
        if (isReplyOnly(conn)) {
            const { sendSmartQrReply } = await import('../lib/whatsappSmartStore.js');
            return sendSmartQrReply({ clubId, contact, text, connection: conn });
        }
        const opened = openToken(conn.accessTokenEnc);
        if (!opened.token) throw new Error(opened.detail || 'La conexión no tiene un token utilizable.');
        phoneNumberId = conn.phoneNumberId;
        token = opened.token;
    } else {
        // Último respaldo: la tabla single-account de siempre. Es lo que hace que
        // desplegar multi-WABA no pueda dejar sin responder a la línea que ya
        // estaba configurada, ni siquiera si las tablas nuevas fallaran.
        const config = await getClubConfig(clubId);
        if (!config) throw new Error('WhatsApp no está configurado para este club');
        if (config.enabled === false) throw new Error('La integración de WhatsApp está deshabilitada');
        phoneNumberId = config.phoneNumberId;
        token = config.accessToken;
    }

    const apiBody = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        // Sólo dígitos, como el resto de los envíos del módulo (campañas y chat
        // pasan por `normalizeForMeta`). La ficha guarda «+57…».
        to: String(contact.phone || '').replace(/[^\d]/g, ''),
        type: 'text',
        text: { preview_url: false, body: text },
    };

    let apiRes;
    try {
        apiRes = await metaApiCall({
            method: 'POST',
            path: `/${phoneNumberId}/messages`,
            body: apiBody,
            token,
            clubId,
            audit: { operation: 'text_reply', contactId: contact.id, phone: contact.phone },
        });
    } catch (err) {
        // El error queda en la CONEXIÓN, no sólo en la consola: es lo que hace
        // que el diagnóstico de esa línea diga qué le pasa sin reproducir nada.
        //
        // ⚠️ PERO SÓLO DEGRADA LA LÍNEA SI EL ERROR ES DE LA LÍNEA (v4.1285).
        // Hasta v4.1284 cualquier fallo la pasaba a `error`, y en `error`
        // `sendGuard` bloquea TODO lo que sale por ella hasta que alguien pulse
        // «Verificar». Un destinatario fuera de la ventana de 24 h (131047) o
        // sin WhatsApp (131026) dejaba sin respuesta a todos los demás.
        if (conn) {
            const { classifyMetaSendError } = await import('../lib/whatsappInbound.js');
            const k = classifyMetaSendError({
                metaCode: err.metaCode, httpStatus: err.httpStatus,
                network: !!(err.metaNetwork || err.metaTimeout),
            });
            await markError(conn.id, err.message, { degrade: k.lineLevel });
        }
        throw err;
    }

    const messageId = apiRes.messages?.[0]?.id || null;
    const msgLogId = crypto.randomUUID();
    await db.query(
        `INSERT INTO "WhatsAppMessageLog" (id, "clubId","contactId",phone,"messageId","bodyText",status,direction,"connectionId","sentAt","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,'sent','outgoing',$7,NOW(),NOW(),NOW())`,
        [msgLogId, clubId, contact.id, contact.phone, messageId, text, conn?.id || null]
    );
    await db.query(`UPDATE "WhatsAppContact" SET "totalSent"="totalSent"+1,"updatedAt"=NOW() WHERE id=$1`, [contact.id]);
    if (conn) await markOutbound(conn.id);

    return { messageId, connectionId: conn?.id || null };
}

/**
 * Upload media to Meta via the Media API using native FormData.
 * Downloads the file from the URL, then uploads to Meta.
 * Returns the media_id.
 */
async function uploadMediaToMeta({ url, type, phoneNumberId, token }) {
    console.log(`[WA] Downloading media from: ${url.substring(0, 80)}...`);
    const fileRes = await fetch(url);
    if (!fileRes.ok) throw new Error(`Failed to download media: ${fileRes.status}`);
    
    const arrayBuf = await fileRes.arrayBuffer();
    const blob = new Blob([arrayBuf], { 
        type: fileRes.headers.get('content-type') || (
            type === 'image' ? 'image/jpeg' : type === 'video' ? 'video/mp4' : 'application/pdf'
        )
    });
    
    const filename = url.split('/').pop()?.split('?')[0] || `media.${type === 'image' ? 'jpg' : type === 'video' ? 'mp4' : 'pdf'}`;
    console.log(`[WA] Uploading ${filename} (${(arrayBuf.byteLength / 1024 / 1024).toFixed(1)}MB) to Meta...`);

    const formData = new FormData();
    formData.append('messaging_product', 'whatsapp');
    formData.append('type', blob.type);
    formData.append('file', blob, filename);

    const uploadRes = await fetch(`${WA_API_BASE}/${phoneNumberId}/media`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData,
    });
    const uploadData = await uploadRes.json();
    if (uploadData.error) throw new Error(`Media upload: ${uploadData.error.message}`);
    console.log(`[WA] Media uploaded successfully -> ID: ${uploadData.id}`);
    return uploadData.id;
}

/**
 * Build the header component for a media template.
 * Estrategia: SUBIR la imagen a Meta y enviarla por `id` (máxima calidad y
 * fiabilidad — evita que WhatsApp muestre el preview del enlace recortado y
 * pixelado cuando la descarga del `link` falla). Fallback a `link` si la
 * subida falla. El header se arma una sola vez por campaña, así que el costo
 * de subir es mínimo.
 * Prioridad de la fuente: mediaUrl del usuario > headerContent guardado > ejemplo de Meta.
 */
async function buildMediaHeader({ template, mediaUrl, config }) {
    const mediaType = template.headerType === 'IMAGE' ? 'image'
        : template.headerType === 'VIDEO' ? 'video' : 'document';

    // Elegir la URL fuente (priorizada)
    let chosenUrl = null;
    if (mediaUrl && mediaUrl.startsWith('http')) chosenUrl = mediaUrl;
    else if (template.headerContent && template.headerContent.startsWith('http')) chosenUrl = template.headerContent;

    // Fallback: obtener header_url de ejemplo desde la API de plantillas de Meta
    if (!chosenUrl) {
        try {
            const metaTmpl = await metaApiCall({
                path: `/${config.wabaId}/message_templates?name=${template.name}&fields=components`,
                token: config.accessToken,
                clubId: config.clubId || null,
                audit: { operation: 'template_header_lookup', templateName: template.name },
            });
            const headerComp = metaTmpl?.data?.[0]?.components?.find(c => c.type === 'HEADER');
            const headerUrl = headerComp?.example?.header_url?.[0];
            if (headerUrl && headerUrl.startsWith('http')) chosenUrl = headerUrl;
        } catch (err) {
            console.error('[WA] Fetch template header failed:', err.message);
        }
    }

    if (!chosenUrl) {
        throw new Error(`Se requiere una URL pública para el encabezado de este template (${mediaType}). Por favor incluye un enlace a tu archivo multimedia antes de enviar.`);
    }

    // Preferir subir a Meta y enviar por id (mejor calidad y fiabilidad)
    try {
        const mediaId = await uploadMediaToMeta({ url: chosenUrl, type: mediaType, phoneNumberId: config.phoneNumberId, token: config.accessToken });
        return [{ type: 'header', parameters: [{ type: mediaType, [mediaType]: { id: mediaId } }] }];
    } catch (err) {
        console.error('[WA] Header media upload failed, fallback a link:', err.message);
        return [{ type: 'header', parameters: [{ type: mediaType, [mediaType]: { link: chosenUrl } }] }];
    }
}

function buildTemplateComponents(vars = {}) {
    const params = Object.values(vars).map(v => ({ type: 'text', text: String(v) }));
    if (!params.length) return [];
    return [{ type: 'body', parameters: params }];
}

// ── CONFIG ───────────────────────────────────────────────────────────────────

export const getConfig = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el club' });
        const config = await getClubConfig(clubId);
        if (!config) return res.json({ configured: false });
        res.json({
            configured: true,
            id: config.id,
            clubId: clubId, // Diagnostic
            phoneNumberId: config.phoneNumberId,
            wabaId: config.wabaId,
            appId: config.appId,
            enabled: config.enabled,
            lastVerifiedAt: config.lastVerifiedAt,
            // ⚠️ EL TOKEN NO VUELVE AL NAVEGADOR, NI RECORTADO (v4.1060).
            //
            // Devolvía los 8 primeros y los 4 últimos caracteres: son 12
            // caracteres de una credencial que cobra mensajes, y no ayudan a
            // diagnosticar nada —para eso está `lastVerifiedAt` y el
            // diagnóstico de la conexión—. `publicConnection` ya lo hacía bien
            // desde v4.992; esta ruta heredada se había quedado atrás.
            //
            // `hasToken` es lo único que la pantalla necesita saber, y es lo
            // mismo que expone la ruta de conexiones: dos formas de contestar
            // la misma pregunta se separan, y acá lo que se separaría es cuánta
            // credencial sale.
            hasToken: !!config.accessToken,
            _debug: { role: req.user?.role, clubId: req.user?.clubId }
        });
    } catch (err) {
        console.error('WA getConfig:', err);
        res.status(500).json({ error: err.message });
    }
};

export const upsertConfig = async (req, res) => {
    try {
        const clubId = await resolveClubId(req, true);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el club' });
        const { phoneNumberId, wabaId, accessToken, verifyToken, appId, enabled } = req.body;
        const existing = await getClubConfig(clubId);
        if (!phoneNumberId || !wabaId || !accessToken)
            return res.status(400).json({ error: 'phoneNumberId, wabaId y accessToken son requeridos' });
        if (!existing && !verifyToken)
            return res.status(400).json({ error: 'verifyToken es requerido para la configuración inicial' });

        // ⚠️ EL CENTINELA DE «NO CAMBIES EL TOKEN» YA NO ES UN TROZO DEL TOKEN.
        //
        // Era `accessToken.includes('...')`, y funcionaba porque la pantalla
        // rellenaba el campo con los 12 caracteres que `getConfig` devolvía. Al
        // dejar de mandar esos caracteres (v4.1060) hacía falta un centinela que
        // no lleve credencial: el punto de relleno `•`, que ningún token de Meta
        // contiene. Se sigue aceptando `...` para que un navegador con el bundle
        // anterior en caché pueda guardar sin volver a teclear el token.
        const conservaToken = existing && (accessToken.includes('•') || accessToken.includes('...'));
        const newAccessToken = conservaToken ? existing.accessToken : accessToken;
        const newVerifyToken = verifyToken || (existing?.verifyToken || '');
        const isEnabled = enabled !== undefined ? enabled : true;

        let config;
        if (existing) {
            const r = await db.query(
                `UPDATE "WhatsAppConfig"
                 SET "phoneNumberId"=$1,"wabaId"=$2,"accessToken"=$3,"verifyToken"=$4,"appId"=$5,enabled=$6,"updatedAt"=NOW()
                 WHERE "clubId"=$7 RETURNING id,"phoneNumberId","wabaId",enabled,"lastVerifiedAt"`,
                [phoneNumberId, wabaId, newAccessToken, newVerifyToken, appId || null, isEnabled, clubId]
            );
            config = r.rows[0];
        } else {
            const configId = crypto.randomUUID();
            const r = await db.query(
                `INSERT INTO "WhatsAppConfig" (id,"clubId","phoneNumberId","wabaId","accessToken","verifyToken","appId",enabled,"createdAt","updatedAt")
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW(),NOW())
                 RETURNING id,"phoneNumberId","wabaId",enabled,"lastVerifiedAt"`,
                [configId, clubId, phoneNumberId, wabaId, newAccessToken, newVerifyToken, appId || null, isEnabled]
            );
            config = r.rows[0];
        }
        res.json({ success: true, config });
    } catch (err) {
        console.error('WA upsertConfig:', err);
        res.status(500).json({ error: err.message });
    }
};

export const verifyConfig = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el club' });
        const config = await getClubConfig(clubId);
        if (!config) return res.status(404).json({ error: 'No hay configuración guardada' });

        const data = await metaApiCall({
            path: `/${config.phoneNumberId}?fields=verified_name,display_phone_number,quality_rating`,
            token: config.accessToken,
            clubId,
            audit: { operation: 'verify_config' },
        });
        await db.query(`UPDATE "WhatsAppConfig" SET "lastVerifiedAt"=NOW() WHERE "clubId"=$1`, [clubId]);
        res.json({ success: true, account: { verifiedName: data.verified_name, phoneNumber: data.display_phone_number, qualityRating: data.quality_rating } });
    } catch (err) {
        console.error('WA verifyConfig:', err);
        res.status(500).json({ error: `Error al verificar con Meta: ${err.message}` });
    }
};

// ── CONTACTOS ────────────────────────────────────────────────────────────────

export const getContacts = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const { search, status, listId, filter, limit = 200, offset = 0 } = req.query;

        let where = [`c."clubId"=$1`], params = [clubId], idx = 2;
        if (status && status !== 'all') { where.push(`c.status=$${idx++}`); params.push(status); }
        if (search) {
            where.push(`(c.name ILIKE $${idx} OR c.phone ILIKE $${idx} OR c.email ILIKE $${idx})`);
            params.push(`%${search}%`); idx++;
        }
        // Chat filters
        if (filter === 'archived') {
            where.push(`c."archivedAt" IS NOT NULL`);
        } else if (filter === 'unread') {
            where.push(`c."archivedAt" IS NULL`);
            where.push(`EXISTS (SELECT 1 FROM "WhatsAppMessageLog" ml WHERE ml."contactId"=c.id AND ml.direction='incoming' AND ml."readAt" IS NULL)`);
        } else if (filter !== 'all') {
            // Default: non-archived
            where.push(`(c."archivedAt" IS NULL)`);
        }

        let joinClause = '';
        if (listId) {
            if (listId.startsWith('tag:')) {
                const tagName = listId.replace('tag:', '');
                where.push(`$${idx++} = ANY(c.tags)`);
                params.push(tagName);
            } else {
                await refreshSmartLists({ listIds: [listId], maxAgeMs: 60_000 });
                joinClause = `JOIN "WhatsAppListMember" m ON m."contactId"=c.id AND m."listId"=$${idx++}`;
                params.push(listId);
            }
        }

        const countR = await db.query(
            `SELECT COUNT(*) FROM "WhatsAppContact" c ${joinClause} WHERE ${where.join(' AND ')}`, params
        );
        const result = await db.query(
            `SELECT c.*,
                COALESCE((SELECT json_agg(json_build_object('id',l.id,'name',l.name,'color',l.color))
                          FROM "WhatsAppListMember" m2 JOIN "WhatsAppContactList" l ON l.id=m2."listId"
                          WHERE m2."contactId"=c.id),'[]') as lists,
                (SELECT json_build_object(
                    'bodyText', lm."bodyText",
                    'templateName', lm."templateName",
                    'direction', lm.direction,
                    'status', lm.status,
                    'createdAt', lm."createdAt"
                ) FROM "WhatsAppMessageLog" lm 
                WHERE lm."contactId"=c.id 
                ORDER BY lm."createdAt" DESC LIMIT 1) as "lastMessage",
                (SELECT COUNT(*)::int FROM "WhatsAppMessageLog" ml 
                WHERE ml."contactId"=c.id AND ml.direction='incoming' AND ml."readAt" IS NULL) as "unreadCount"
             FROM "WhatsAppContact" c ${joinClause}
             WHERE ${where.join(' AND ')}
             ORDER BY 
                COALESCE((SELECT MAX(lm2."createdAt") FROM "WhatsAppMessageLog" lm2 WHERE lm2."contactId"=c.id), c."createdAt") DESC
             LIMIT $${idx++} OFFSET $${idx++}`,
            [...params, parseInt(limit), parseInt(offset)]
        );
        res.json({ contacts: result.rows, total: parseInt(countR.rows[0].count) });
    } catch (err) {
        console.error('WA getContacts:', err);
        res.status(500).json({ error: err.message });
    }
};

export const createContact = async (req, res) => {
    try {
        const clubId = await resolveClubId(req, true);
        const { name, phone, email, tags = [], source = 'manual', metadata = {}, profilePictureUrl = null } = req.body;
        if (!name || !phone) return res.status(400).json({ error: 'name y phone son requeridos' });
        const normalizedPhone = phone.startsWith('+') ? phone : `+${phone}`;
        const contactId = crypto.randomUUID();
        const r = await db.query(
            `INSERT INTO "WhatsAppContact" (id,"clubId",name,phone,email,tags,source,metadata,"profilePictureUrl","createdAt","updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),NOW()) RETURNING *`,
            [contactId, clubId, name, normalizedPhone, email || null, tags, source, JSON.stringify(metadata), profilePictureUrl]
        );
        res.status(201).json(r.rows[0]);
    } catch (err) {
        if (err.code === '23505') return res.status(409).json({ error: 'Este número ya existe en el CRM de tu club' });
        console.error('WA createContact:', err);
        res.status(500).json({ error: err.message });
    }
};

export const updateContact = async (req, res) => {
    try {
        const { id } = req.params;
        const clubId = await resolveClubId(req);
        const { name, phone, email, tags, status, metadata, profilePictureUrl } = req.body;
        const fields = [], params = []; let idx = 1;
        if (name !== undefined) { fields.push(`name=$${idx++}`); params.push(name); }
        if (phone !== undefined) { fields.push(`phone=$${idx++}`); params.push(phone); }
        if (email !== undefined) { fields.push(`email=$${idx++}`); params.push(email); }
        if (tags !== undefined) { fields.push(`tags=$${idx++}`); params.push(tags); }
        if (profilePictureUrl !== undefined) { fields.push(`"profilePictureUrl"=$${idx++}`); params.push(profilePictureUrl); }
        if (status !== undefined) {
            fields.push(`status=$${idx++}`); params.push(status);
            if (status === 'opted_out') fields.push(`"optedOutAt"=NOW()`);
        }
        if (metadata !== undefined) { fields.push(`metadata=$${idx++}`); params.push(JSON.stringify(metadata)); }
        fields.push(`"updatedAt"=NOW()`);
        params.push(id, clubId);
        const r = await db.query(
            `UPDATE "WhatsAppContact" SET ${fields.join(',')} WHERE id=$${idx++} AND "clubId"=$${idx++} RETURNING *`,
            params
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Contacto no encontrado' });
        res.json(r.rows[0]);
    } catch (err) {
        console.error('WA updateContact:', err);
        res.status(500).json({ error: err.message });
    }
};

export const archiveContact = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const { id } = req.params;
        const { archived } = req.body;
        const archivedAt = archived ? 'NOW()' : 'NULL';
        const r = await db.query(
            `UPDATE "WhatsAppContact" SET "archivedAt"=${archivedAt},"updatedAt"=NOW() WHERE id=$1 AND "clubId"=$2 RETURNING *`,
            [id, clubId]
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Contacto no encontrado' });
        res.json(r.rows[0]);
    } catch (err) {
        console.error('WA archiveContact:', err);
        res.status(500).json({ error: err.message });
    }
};

export const deleteConversation = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const { id } = req.params;
        const c = await db.query(`SELECT id FROM "WhatsAppContact" WHERE id=$1 AND "clubId"=$2`, [id, clubId]);
        if (!c.rows.length) return res.status(404).json({ error: 'Conversación no encontrada' });
        // Borrar el historial de mensajes y luego el contacto (las relaciones con
        // cascade —listas, valores de campos— se limpian a nivel de BD).
        await db.query(`DELETE FROM "WhatsAppMessageLog" WHERE "contactId"=$1 AND "clubId"=$2`, [id, clubId]);
        await db.query(`DELETE FROM "WhatsAppContact" WHERE id=$1 AND "clubId"=$2`, [id, clubId]);
        res.json({ success: true });
    } catch (err) {
        console.error('WA deleteConversation:', err);
        res.status(500).json({ error: err.message });
    }
};

export const markMessagesRead = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const { id } = req.params;
        await db.query(
            `UPDATE "WhatsAppMessageLog" SET "readAt"=NOW() WHERE "contactId"=$1 AND "clubId"=$2 AND direction='incoming' AND "readAt" IS NULL`,
            [id, clubId]
        );
        res.json({ success: true });
    } catch (err) {
        console.error('WA markMessagesRead:', err);
        res.status(500).json({ error: err.message });
    }
};

export const deleteContact = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        await db.query(`DELETE FROM "WhatsAppContact" WHERE id=$1 AND "clubId"=$2`, [req.params.id, clubId]);
        res.json({ success: true });
    } catch (err) {
        console.error('WA deleteContact:', err);
        res.status(500).json({ error: err.message });
    }
};

export const getContactMessages = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const contactId = req.params.id;
        // Get the contact phone
        const contactR = await db.query(`SELECT phone FROM "WhatsAppContact" WHERE id=$1 AND "clubId"=$2`, [contactId, clubId]);
        if (!contactR.rows.length) return res.status(404).json({ error: 'Contacto no encontrado' });
        const phone = contactR.rows[0].phone;
        // Try to get messages from WhatsAppMessageLog
        try {
            const r = await db.query(
                `SELECT id, "templateName", "bodyText", "campaignId", status, direction, "sentAt", "deliveredAt", "readAt", "failedAt", "createdAt"
                 FROM "WhatsAppMessageLog"
                 WHERE "clubId"=$1 AND phone=$2
                 ORDER BY "createdAt" ASC
                 LIMIT 200`,
                [clubId, phone]
            );
            res.json({ messages: r.rows.map(m => ({ ...m, direction: m.direction || 'outgoing' })) });
        } catch {
            // Table might not exist
            res.json({ messages: [] });
        }
    } catch (err) {
        console.error('WA getContactMessages:', err);
        res.status(500).json({ error: err.message });
    }
};

/**
 * Responde a un contacto desde el chat del panel.
 *
 * ⚠️ SALE POR LA LÍNEA QUE RECIBIÓ, NO POR LA QUE ESTÉ ELEGIDA EN LA PANTALLA.
 * Es el punto 6 del encargo y el defecto que este manejador tenía: leía
 * `getClubConfig(clubId)` —la fila única de `WhatsAppConfig`— así que TODA
 * respuesta manual salía por la línea heredada. Con dos cuentas conectadas, a
 * quien le escribió a la Feria de Proyectos le contestaba el Distrito: para
 * quien lo recibe es otra organización, y no se deshace desde la plataforma.
 *
 * El orden no es negociable: la conversación abierta del contacto manda sobre
 * la cuenta pedida. Al revés, elegir una cuenta en el selector cambiaría por
 * dónde sale una respuesta a un hilo que llegó por otro número. La cuenta
 * pedida sólo decide cuando NO hay hilo — o sea, cuando se está iniciando la
 * conversación, que es el único caso en que hay algo que elegir.
 */
export const sendMessageToContact = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const contactId = req.params.id;
        const { templateId, text, mediaUrl, mediaType, fileName, vars = {} } = req.body;

        if (!templateId && !text && !mediaUrl) {
            return res.status(400).json({ error: 'Se requiere templateId, texto o contenido multimedia' });
        }

        // Get contact
        const contactR = await db.query(`SELECT * FROM "WhatsAppContact" WHERE id=$1 AND "clubId"=$2`, [contactId, clubId]);
        if (!contactR.rows.length) return res.status(404).json({ error: 'Contacto no encontrado' });
        const contact = contactR.rows[0];
        // Validar/normalizar SIN adivinar: si el número no es confiable, rechazar el
        // envío en vez de mandarlo a un número equivocado.
        const phoneCheck = validateForMeta(contact.phone);
        if (!phoneCheck.ok) {
            return res.status(400).json({ error: `Número del contacto inválido: ${phoneCheck.reason}` });
        }
        const toPhone = phoneCheck.e164;

        // ── Por qué línea sale ───────────────────────────────────────────
        const { resolveScope } = await import('../lib/whatsappScopeStore.js');
        const { getConnection, openToken, markOutbound } =
            await import('../lib/whatsappConnectionStore.js');
        const { sendGuard } = await import('../lib/whatsappConnections.js');
        const { describeConnection, belongsToConnection, describeBlocker } =
            await import('../lib/whatsappScope.js');

        // La línea del hilo abierto de este contacto, si lo hay. `closedAt IS
        // NULL` es el mismo criterio con el que la bandeja decide qué hilo está
        // vivo: un hilo cerrado ya no obliga a nada.
        let hiloConnectionId = null;
        try {
            const hilo = await db.query(
                `SELECT "connectionId" FROM "CrmConversation"
                 WHERE "clubId"=$1 AND "contactId"=$2 AND "closedAt" IS NULL
                 ORDER BY "lastInboundAt" DESC NULLS LAST LIMIT 1`,
                [clubId, contactId]
            );
            hiloConnectionId = hilo.rows[0]?.connectionId || null;
        } catch { /* la tabla puede no existir en un despliegue anterior */ }

        const scope = await resolveScope(clubId, {
            entityConnectionId: hiloConnectionId,
            requested: req.body?.connectionId || req.query?.connectionId || null,
        });
        if (scope.requestedMissing && !hiloConnectionId) {
            return res.status(404).json({ error: 'Esa cuenta de WhatsApp no existe en este sitio.' });
        }

        // La línea con la que se abrió el hilo se desconectó: NO se responde por
        // otra. Decirlo es la única salida honesta — contestar por la principal
        // sería exactamente el defecto que esto corrige.
        if (hiloConnectionId && (!scope.connection || scope.connection.id !== hiloConnectionId)) {
            const existe = await getConnection(hiloConnectionId, { clubId }).catch(() => null);
            if (!existe) {
                const b = describeBlocker('connection_missing');
                return res.status(409).json({ error: b.label, fix: b.fix, code: b.code });
            }
        }

        const conn = scope.connection;
        let phoneNumberId = null;
        let token = null;
        let config = null;

        if (conn) {
            const guard = sendGuard(conn);
            if (!guard.ok) {
                return res.status(409).json({ error: guard.message, connection: describeConnection(conn) });
            }
            const opened = openToken(conn.accessTokenEnc);
            if (!opened.token) {
                const b = describeBlocker('no_token', opened.detail);
                return res.status(409).json({ error: b.label, fix: b.fix, code: b.code, connection: describeConnection(conn) });
            }
            phoneNumberId = conn.phoneNumberId;
            token = opened.token;
            // `config` lo consume `buildMediaHeader` para resolver la cabecera
            // multimedia: se le arma con las credenciales de ESTA línea.
            config = { phoneNumberId, accessToken: token, wabaId: conn.wabaId, enabled: true };
        } else {
            // Camino heredado: ninguna conexión configurada todavía. Sin esto,
            // desplegar multi-cuenta dejaría sin responder a quien no migró.
            config = await getClubConfig(clubId);
            if (!config || !config.enabled) return res.status(400).json({ error: 'WhatsApp no está configurado o habilitado' });
            phoneNumberId = config.phoneNumberId;
            token = config.accessToken;
        }

        let apiBody = {};
        let logTemplateName = null;
        let logBodyText = '';

        if (templateId) {
            // Send Template
            const tmplR = await db.query(`SELECT * FROM "WhatsAppTemplate" WHERE id=$1 AND "clubId"=$2`, [templateId, clubId]);
            if (!tmplR.rows.length) return res.status(404).json({ error: 'Template no encontrado' });
            const template = tmplR.rows[0];
            if (template.status !== 'approved') {
                return res.status(400).json({ error: 'Solo se pueden enviar templates aprobados por Meta' });
            }
            // ⚠️ Y TIENE QUE SER DE ESTA WABA. Meta la rechaza con «template name
            // does not exist», un error que no dice de qué cuenta habla y manda
            // a revisar una plantilla que está perfectamente aprobada — en la
            // otra. `includeUnassigned` deja pasar lo heredado, que puede ser de
            // esta línea y todavía no lo declara.
            if (conn && !belongsToConnection(template, conn, { includeUnassigned: true })) {
                const b = describeBlocker('template_foreign');
                return res.status(409).json({
                    error: b.label, fix: b.fix, code: b.code,
                    connection: describeConnection(conn),
                });
            }

            const components = [];
            if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(template.headerType)) {
                const headerComps = await buildMediaHeader({ template, mediaUrl: vars.mediaUrl, config });
                components.push(...headerComps);
            }
            const bodyVars = { ...vars };
            delete bodyVars.mediaUrl;
            const bodyComponents = buildTemplateComponents(bodyVars);
            if (bodyComponents.length > 0) components.push(...bodyComponents);

            const templatePayload = { name: template.name, language: { code: template.language } };
            if (components.length > 0) templatePayload.components = components;

            apiBody = {
                messaging_product: 'whatsapp',
                to: toPhone,
                type: 'template',
                template: templatePayload,
            };
            logTemplateName = template.name;
            logBodyText = template.bodyText || `[Template: ${template.name}]`;
        } else if (mediaUrl && mediaType) {
            // Send Media (Image, Video, Document, Audio)
            const allowedMedia = ['image', 'video', 'document', 'audio'];
            const type = allowedMedia.includes(mediaType) ? mediaType : 'document';
            
            apiBody = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: toPhone,
                type: type,
                [type]: { link: mediaUrl }
            };
            
            // Add captions and filename where appropriate
            if (text && type !== 'audio') {
                apiBody[type].caption = text;
            }
            if (fileName && type === 'document') {
                apiBody[type].filename = fileName;
            }
            
            // Encode the media URL in the body text so the UI knows how to render it
            logBodyText = `[MEDIA|${type}|${mediaUrl}] ${text || ''}`.trim();
        } else if (text) {
            // Send Free Text
            apiBody = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: toPhone,
                type: 'text',
                text: { preview_url: false, body: text }
            };
            logBodyText = text;
        }

        const apiRes = await metaApiCall({
            method: 'POST',
            path: `/${phoneNumberId}/messages`,
            body: apiBody,
            token,
            clubId,
            audit: {
                operation: 'manual_send',
                contactId: contact?.id || null,
                phone: toPhone,
                templateName: logTemplateName,
            },
        });

        const messageId = apiRes.messages?.[0]?.id;
        const msgLogId = crypto.randomUUID();

        // Log the message
        await db.query(
            `INSERT INTO "WhatsAppMessageLog" (id, "clubId","contactId",phone,"messageId","templateName","bodyText",status,direction,"connectionId","sentAt","createdAt","updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,$7,'sent','outgoing',$8,NOW(),NOW(),NOW())`,
            [msgLogId, clubId, contact.id, toPhone, messageId || null, logTemplateName, logBodyText, conn?.id || null]
        );
        if (conn) await markOutbound(conn.id).catch(() => {});
        await db.query(`UPDATE "WhatsAppContact" SET "totalSent"="totalSent"+1,"updatedAt"=NOW() WHERE id=$1`, [contact.id]);

        // Intervención humana: pausar el agente automático para esta conversación.
        //
        // ⚠️ SÓLO SI UNA PERSONA ESCRIBIÓ (v4.1285). Hasta v4.1284 también
        // pausaba al enviar una PLANTILLA desde el Chat: mandarle a alguien la
        // invitación de la Feria (una plantilla de marketing) silenciaba al
        // agente 120 minutos, y el «Hola» o el «Estoy interesado» con que esa
        // persona contestaba —justo lo que la plantilla buscaba— quedaba sin
        // respuesta. Una plantilla no es una persona tomando la conversación.
        //
        // Y los minutos son los del agente que ATIENDE ESTA LÍNEA (propio o
        // heredado), no siempre los del agente del sitio.
        try {
            if (logTemplateName) throw new Error('plantilla: no pausa');
            let mins = null;
            if (conn) {
                const { resolveAgentForConnection } = await import('../lib/whatsappConnectionStore.js');
                const r = await resolveAgentForConnection(conn).catch(() => null);
                if (r?.agent && r.agent.humanPauseMinutes !== undefined && r.agent.humanPauseMinutes !== null) {
                    mins = Number(r.agent.humanPauseMinutes);
                }
            }
            if (mins === null) {
                const pauseR = await db.query(`SELECT "humanPauseMinutes" FROM "WhatsAppAgentConfig" WHERE "clubId"=$1`, [clubId]);
                mins = pauseR.rows[0]?.humanPauseMinutes ?? 120;
            }
            if (mins > 0) {
                await db.query(
                    `UPDATE "WhatsAppContact" SET "autoReplyPausedUntil"=NOW() + make_interval(mins => $1::int),"updatedAt"=NOW() WHERE id=$2`,
                    [mins, contact.id]
                );
            }
        } catch (_) { /* La tabla puede no existir aún en despliegues previos */ }

        res.json({
            success: true,
            // Por qué número salió, RESUELTO. Sin esto la pantalla tendría que
            // deducirlo, y deducirlo es lo que produjo el defecto.
            connection: describeConnection(conn),
            message: {
                id: msgLogId,
                templateName: logTemplateName,
                bodyText: logBodyText,
                status: 'sent',
                sentAt: new Date().toISOString(),
                createdAt: new Date().toISOString(),
                direction: 'outgoing',
            },
        });
    } catch (err) {
        console.error('WA sendMessageToContact:', err);
        const errorMsg = err.message || 'Error desconocido';
        // Log failed attempt
        try {
            const clubId = await resolveClubId(req);
            const contactR = await db.query(`SELECT phone FROM "WhatsAppContact" WHERE id=$1`, [req.params.id]);
            if (contactR.rows.length) {
                const cfLogId = crypto.randomUUID();
                await db.query(
                    `INSERT INTO "WhatsAppMessageLog" (id, "clubId","contactId",phone,"templateName",status,direction,"errorMessage","failedAt","createdAt","updatedAt")
                     VALUES ($1,$2,$3,$4,$5,'failed','outgoing',$6,NOW(),NOW(),NOW())`,
                    [cfLogId, clubId, req.params.id, contactR.rows[0].phone, req.body.templateId || 'unknown', errorMsg]
                );
            }
        } catch { /* ignore logging error */ }
        res.status(500).json({ error: `Error al enviar: ${errorMsg}` });
    }
};

export const importContacts = async (req, res) => {
    try {
        const clubId = await resolveClubId(req, true);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el club' });
        const { contacts, source = 'csv_import', countryCode = '+57', listId = null } = req.body;
        if (!Array.isArray(contacts) || !contacts.length)
            return res.status(400).json({ error: 'Se requiere un array de contactos' });

        // Si se importa a una lista, validar que exista y sea del club
        let targetListId = null;
        if (listId) {
            const lr = await db.query(`SELECT id FROM "WhatsAppContactList" WHERE id=$1 AND "clubId"=$2`, [listId, clubId]);
            if (!lr.rows.length) return res.status(404).json({ error: 'Lista no encontrada' });
            targetListId = lr.rows[0].id;
        }

        // Phone normalization helper
        const normalizePhone = (raw) => {
            // Strip spaces, dashes, parentheses, dots
            let p = raw.replace(/[\s\-().]/g, '');
            // If already has +, keep it
            if (p.startsWith('+')) return p;
            // If starts with 00, replace with +
            if (p.startsWith('00')) return '+' + p.slice(2);
            // If starts with country code digits (e.g. 57), add +
            const cc = countryCode.replace('+', '');
            if (p.startsWith(cc) && p.length > cc.length + 7) return '+' + p;
            // Otherwise prepend full country code
            return countryCode + p;
        };

        // created = contactos nuevos; matched = ya existían (se reconocen, no se reemplazan);
        // linked = se enlazaron a la lista destino en esta importación.
        let created = 0, matched = 0, skipped = 0, linked = 0;
        for (const c of contacts) {
            // El teléfono es el ÚNICO campo obligatorio (prioridad WhatsApp). El correo
            // NO se valida ni se exige: se importa tal cual esté. Si falta el nombre, se
            // usa el número como nombre para no descartar el contacto.
            if (!c.phone || !String(c.phone).trim()) { skipped++; continue; }
            const phone = normalizePhone(String(c.phone).trim());
            const name = (c.name && String(c.name).trim()) || phone;
            const metadata = c.metadata || {};
            const contactId = crypto.randomUUID();
            // Upsert por (phone, clubId). Devuelve el id SIEMPRE (nuevo o existente) y si fue
            // inserción (xmax=0) o coincidencia con uno ya existente. No se sobreescriben
            // name/email de un contacto existente: solo se fusiona metadata.
            let row;
            try {
                row = await db.query(
                    `INSERT INTO "WhatsAppContact" (id,"clubId",name,phone,email,tags,source,metadata,"createdAt","updatedAt")
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW(),NOW()) ON CONFLICT (phone,"clubId") DO UPDATE SET
                     metadata = (COALESCE(NULLIF("WhatsAppContact".metadata, ''), '{}')::jsonb || $8::jsonb)::text, "updatedAt" = NOW()
                     RETURNING id, (xmax = 0) AS inserted`,
                    [contactId, clubId, name, phone, c.email || null, Array.isArray(c.tags) ? c.tags : [], source, JSON.stringify(metadata)]
                );
            } catch (err) { console.error(err); skipped++; continue; }
            if (!row.rows.length) { skipped++; continue; }
            const id = row.rows[0].id;
            if (row.rows[0].inserted) created++; else matched++;

            // Enlazar a la lista destino (tanto nuevos como ya existentes)
            if (targetListId) {
                const memberId = crypto.randomUUID();
                const m = await db.query(
                    `INSERT INTO "WhatsAppListMember" (id,"listId","contactId") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
                    [memberId, targetListId, id]
                ).catch(() => ({ rowCount: 0 }));
                if (m.rowCount) linked++;
            }
        }
        // `imported` se mantiene por compatibilidad = nuevos + ya existentes procesados
        res.json({ success: true, imported: created + matched, created, matched, skipped, linked });
    } catch (err) {
        console.error('WA importContacts:', err);
        res.status(500).json({ error: err.message });
    }
};

// Auditoría preventiva de números de teléfono en la base de contactos
export const auditContactPhones = async (req, res) => {
    try {
        const clubId = await resolveClubId(req, true);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el club' });

        const { listId, tag } = req.query;
        let query = `SELECT c.id, c.name, c."lastName", c.email, c.phone, c.country, c.metadata, c.status
                     FROM "WhatsAppContact" c`;
        const params = [clubId];

        if (listId) {
            query += ` JOIN "WhatsAppListMember" m ON m."contactId" = c.id WHERE c."clubId" = $1 AND m."listId"::text = $2`;
            params.push(listId);
        } else if (tag) {
            query += ` WHERE c."clubId" = $1 AND $2 = ANY(c.tags)`;
            params.push(tag);
        } else {
            query += ` WHERE c."clubId" = $1`;
        }
        query += ` ORDER BY c.name ASC`;

        const r = await db.query(query, params);
        const contacts = r.rows;

        const summary = {
            total: contacts.length,
            valid: 0,
            recoverable: 0,
            pending_review: 0,
            invalid: 0,
            byCountry: {},
        };

        const audited = contacts.map(c => {
            const v = validatePhoneNumber(c.phone, c.country);
            let category = 'invalid';
            if (v.ok) {
                category = 'valid';
                summary.valid++;
            } else if (v.status === 'pending_review') {
                if (v.isAmbiguous && v.callingCode === '1') {
                    category = 'recoverable';
                    summary.recoverable++;
                } else {
                    category = 'pending_review';
                    summary.pending_review++;
                }
            } else {
                category = 'invalid';
                summary.invalid++;
            }

            const cCode = v.country || c.country || 'UNKNOWN';
            summary.byCountry[cCode] = (summary.byCountry[cCode] || 0) + 1;

            return {
                id: c.id,
                name: c.name,
                lastName: c.lastName,
                email: c.email,
                phone: c.phone,
                country: c.country,
                status: c.status,
                category,
                validation: v,
            };
        });

        const qualityScore = summary.total > 0
            ? Math.round((summary.valid / summary.total) * 100)
            : 100;

        res.json({
            success: true,
            summary: {
                ...summary,
                qualityScore,
            },
            contacts: audited,
        });
    } catch (err) {
        console.error('WA auditContactPhones:', err);
        res.status(500).json({ error: err.message });
    }
};

// Normalización controlada individual o por lote con registro de historial en metadata
export const batchNormalizePhones = async (req, res) => {
    try {
        const clubId = await resolveClubId(req, true);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el club' });

        const { contactIds, defaultCountry, singleContact } = req.body;

        // Caso individual: edición rápida desde tracker o lista de contactos
        if (singleContact && singleContact.id) {
            const { id, phone, country } = singleContact;
            const existingR = await db.query(`SELECT * FROM "WhatsAppContact" WHERE id=$1 AND "clubId"=$2`, [id, clubId]);
            if (!existingR.rows.length) return res.status(404).json({ error: 'Contacto no encontrado' });
            const existing = existingR.rows[0];

            const v = validatePhoneNumber(phone, country || existing.country);
            if (!v.ok && v.status !== 'pending_review') {
                return res.status(400).json({ error: `Número no válido: ${v.reason}` });
            }

            let metaObj = {};
            try { metaObj = JSON.parse(existing.metadata || '{}'); } catch {}
            if (!metaObj.phoneHistory) metaObj.phoneHistory = [];
            metaObj.phoneHistory.push({
                previousPhone: existing.phone,
                previousCountry: existing.country,
                updatedAt: new Date().toISOString(),
                method: 'manual_correction',
            });

            const newPhone = v.e164Formatted || phone;
            const newCountry = v.country || country || existing.country;

            await db.query(
                `UPDATE "WhatsAppContact"
                 SET phone=$1, country=$2, metadata=$3, "updatedAt"=NOW()
                 WHERE id=$4 AND "clubId"=$5`,
                [newPhone, newCountry, JSON.stringify(metaObj), id, clubId]
            );

            return res.json({
                success: true,
                contact: { id, phone: newPhone, country: newCountry, validation: v }
            });
        }

        // Caso lote: normaliza de forma segura contactos recuperables sin alterar irreversibles
        let query = `SELECT id, name, phone, country, metadata FROM "WhatsAppContact" WHERE "clubId"=$1`;
        const params = [clubId];
        if (Array.isArray(contactIds) && contactIds.length > 0) {
            query += ` AND id = ANY($2::text[])`;
            params.push(contactIds);
        }

        const r = await db.query(query, params);
        let updatedCount = 0;
        const updated = [];

        for (const row of r.rows) {
            const v = validatePhoneNumber(row.phone, defaultCountry || row.country);
            if (v.ok && v.e164Formatted && v.e164Formatted !== row.phone) {
                let metaObj = {};
                try { metaObj = JSON.parse(row.metadata || '{}'); } catch {}
                if (!metaObj.phoneHistory) metaObj.phoneHistory = [];
                metaObj.phoneHistory.push({
                    previousPhone: row.phone,
                    previousCountry: row.country,
                    normalizedTo: v.e164Formatted,
                    updatedAt: new Date().toISOString(),
                    method: 'batch_normalization',
                });

                await db.query(
                    `UPDATE "WhatsAppContact"
                     SET phone=$1, country=$2, metadata=$3, "updatedAt"=NOW()
                     WHERE id=$4 AND "clubId"=$5`,
                    [v.e164Formatted, v.country || row.country, JSON.stringify(metaObj), row.id, clubId]
                );
                updatedCount++;
                updated.push({ id: row.id, name: row.name, oldPhone: row.phone, newPhone: v.e164Formatted, country: v.country });
            }
        }

        res.json({
            success: true,
            totalExamined: r.rows.length,
            updatedCount,
            updated,
        });
    } catch (err) {
        console.error('WA batchNormalizePhones:', err);
        res.status(500).json({ error: err.message });
    }
};

// Retrocompatibilidad con fixPhoneNumbers llamando a normalización segura
export const fixPhoneNumbers = async (req, res) => {
    return batchNormalizePhones(req, res);
};

export const importFromLeads = async (req, res) => {
    try {
        const clubId = await resolveClubId(req, true);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el club' });
        const { leadIds } = req.body;
        let q, p = [clubId];
        if (leadIds === 'all') {
            q = `SELECT id,name,email,phone FROM "Lead" WHERE "clubId"=$1 AND phone IS NOT NULL`;
        } else if (Array.isArray(leadIds) && leadIds.length) {
            q = `SELECT id,name,email,phone FROM "Lead" WHERE "clubId"=$1 AND id=ANY($2::text[]) AND phone IS NOT NULL`;
            p.push(leadIds);
        } else return res.status(400).json({ error: 'Provee leadIds (array o "all")' });
        const leads = await db.query(q, p);
        let imported = 0, skipped = 0;
        for (const lead of leads.rows) {
            const phone = lead.phone.startsWith('+') ? lead.phone : `+${lead.phone}`;
            const contactId = crypto.randomUUID();
            await db.query(
                `INSERT INTO "WhatsAppContact" (id,"clubId",name,phone,email,source,"leadId","createdAt","updatedAt")
                 VALUES ($1,$2,$3,$4,$5,'lead_sync',$6,NOW(),NOW()) ON CONFLICT (phone,"clubId") DO NOTHING`,
                [contactId, clubId, lead.name, phone, lead.email || null, lead.id]
            ).then(r => r.rowCount ? imported++ : skipped++);
        }
        res.json({ success: true, imported, skipped, total: leads.rows.length });
    } catch (err) {
        console.error('WA importFromLeads:', err);
        res.status(500).json({ error: err.message });
    }
};

// ── LISTAS ───────────────────────────────────────────────────────────────────

export const getLists = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        let r;
        try {
            r = await db.query(
                `SELECT l.*, COUNT(m."contactId")::int as "memberCount"
                 FROM "WhatsAppContactList" l
                 LEFT JOIN "WhatsAppListMember" m ON m."listId"=l.id
                 WHERE l."clubId"=$1 GROUP BY l.id ORDER BY l."createdAt" DESC`,
                [clubId]
            );
        } catch (joinErr) {
            // Fallback: ContactListMember table may not exist yet
            console.warn('getLists JOIN fallback:', joinErr.message);
            r = await db.query(
                `SELECT *, 0 as "memberCount" FROM "WhatsAppContactList" WHERE "clubId"=$1 ORDER BY "createdAt" DESC`,
                [clubId]
            );
        }

        // Fetch tags from contacts
        let tags = [];
        try {
            const tagsR = await db.query(
                `SELECT DISTINCT unnest(tags) as tag FROM "WhatsAppContact" WHERE "clubId"=$1`,
                [clubId]
            );
            tags = tagsR.rows.map(row => row.tag).filter(Boolean);
        } catch (tagErr) {
            console.warn('getLists tag fetching failed:', tagErr.message);
        }

        // Fetch explicit tags from settings
        let explicitTags = [];
        try {
            const settingsR = await db.query(
                `SELECT value FROM "Setting" WHERE "clubId"=$1 AND key='crm_tags' LIMIT 1`,
                [clubId]
            );
            if (settingsR.rows.length && settingsR.rows[0].value) {
                const parsed = JSON.parse(settingsR.rows[0].value);
                if (Array.isArray(parsed)) {
                    explicitTags = parsed.map(t => typeof t === 'string' ? t : (t.name || t.label || String(t))).filter(Boolean);
                }
            }
        } catch (settingsErr) {
            console.warn('getLists explicit tag fetching failed:', settingsErr.message);
        }

        const allTagNames = Array.from(new Set([...explicitTags, ...tags]));

        // Generate virtual lists for tags
        const virtualLists = [];
        for (const tagName of allTagNames) {
            let count = 0;
            try {
                const countR = await db.query(
                    `SELECT COUNT(*)::int as cnt FROM "WhatsAppContact" WHERE "clubId"=$1 AND status IN ('active', 'subscribed') AND $2 = ANY(tags)`,
                    [clubId, tagName]
                );
                count = countR.rows[0]?.cnt || 0;
            } catch (cntErr) {
                console.warn(`Count failed for tag ${tagName}:`, cntErr.message);
            }

            virtualLists.push({
                id: `tag:${tagName}`,
                clubId,
                name: `Etiqueta: ${tagName}`,
                description: `Contactos etiquetados con "${tagName}"`,
                color: '#10B981', // green badge style
                memberCount: count,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                isTag: true
            });
        }

        res.json({ lists: [...r.rows, ...virtualLists] });
    } catch (err) {
        console.error('WA getLists:', err);
        res.status(500).json({ error: err.message });
    }
};

export const createList = async (req, res) => {
    try {
        const { name, description, color = '#3B82F6', tags } = req.body;
        if (!name) return res.status(400).json({ error: 'name es requerido' });
        const clubId = await resolveClubId(req, true);
        const listId = crypto.randomUUID();
        
        let tagsArr = [];
        if (typeof tags === 'string' && tags.trim()) {
            tagsArr = tags.split(',').map(t => t.trim()).filter(Boolean);
        } else if (Array.isArray(tags)) {
            tagsArr = tags;
        }

        const r = await db.query(
            `INSERT INTO "WhatsAppContactList" (id,"clubId",name,description,color,tags,"createdAt","updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW()) RETURNING *`,
            [listId, clubId, name, description || null, color, tagsArr]
        );
        res.status(201).json(r.rows[0]);
    } catch (err) {
        console.error('WA createList:', err);
        res.status(500).json({ error: err.message });
    }
};

export const updateList = async (req, res) => {
    try {
        const { name, description, color, tags } = req.body;
        
        let tagsArr;
        if (typeof tags === 'string') {
            tagsArr = tags.split(',').map(t => t.trim()).filter(Boolean);
        } else if (Array.isArray(tags)) {
            tagsArr = tags;
        }

        const r = await db.query(
            `UPDATE "WhatsAppContactList"
             SET name=COALESCE($1,name),description=COALESCE($2,description),color=COALESCE($3,color),tags=COALESCE($4,tags),"updatedAt"=NOW()
             WHERE id=$5 AND "clubId"=$6 RETURNING *`,
            [name, description, color, tagsArr, req.params.id, await resolveClubId(req)]
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Lista no encontrada' });
        res.json(r.rows[0]);
    } catch (err) {
        console.error('WA updateList:', err);
        res.status(500).json({ error: err.message });
    }
};

export const deleteList = async (req, res) => {
    try {
        await db.query(`DELETE FROM "WhatsAppContactList" WHERE id=$1 AND "clubId"=$2`, [req.params.id, await resolveClubId(req)]);
        res.json({ success: true });
    } catch (err) {
        console.error('WA deleteList:', err);
        res.status(500).json({ error: err.message });
    }
};

export const addListMembers = async (req, res) => {
    try {
        const { contactIds } = req.body;
        if (!Array.isArray(contactIds) || !contactIds.length)
            return res.status(400).json({ error: 'contactIds debe ser un array no vacío' });
        let added = 0;
        for (const contactId of contactIds) {
            const memberId = crypto.randomUUID();
            const r = await db.query(
                `INSERT INTO "WhatsAppListMember" (id,"listId","contactId") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
                [memberId, req.params.id, contactId]
            );
            if (r.rowCount) added++;
        }
        res.json({ success: true, added });
    } catch (err) {
        console.error('WA addListMembers:', err);
        res.status(500).json({ error: err.message });
    }
};

export const removeListMembers = async (req, res) => {
    try {
        const { contactIds } = req.body;
        if (!Array.isArray(contactIds) || !contactIds.length)
            return res.status(400).json({ error: 'contactIds debe ser un array no vacío' });
        await db.query(
            `DELETE FROM "WhatsAppListMember" WHERE "listId"=$1 AND "contactId"=ANY($2::text[])`,
            [req.params.id, contactIds]
        );
        res.json({ success: true });
    } catch (err) {
        console.error('WA removeListMembers:', err);
        res.status(500).json({ error: err.message });
    }
};

// ── TEMPLATES ────────────────────────────────────────────────────────────────

/**
 * Las plantillas de la CUENTA seleccionada (v4.1060, multi-WABA).
 *
 * ⚠️ EL AISLAMIENTO VA EN EL `WHERE`, NO EN LA PANTALLA. Filtrar visualmente
 * dejaría las plantillas del Distrito viajando al navegador de quien está
 * mirando la Feria de Proyectos, y bastaría abrir la consola para verlas — es la
 * regla de v4.868 aplicada al catálogo de plantillas.
 *
 * `sinAsignar` es el tercer estado y hace falta: una fila heredada no declara
 * WABA, y tratarla como «de la principal» AFIRMARÍA que vive en esa WABA. Se
 * le muestra a la principal marcada, y a las demás no.
 */
export const getTemplates = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const { resolveScope, adoptLegacyForClub } = await import('../lib/whatsappScopeStore.js');
        const { rowScope } = await import('../lib/whatsappScope.js');

        const scope = await resolveScope(clubId, { requested: req.query.connectionId || null });
        if (scope.requestedMissing) {
            return res.status(404).json({ error: 'Esa cuenta de WhatsApp no existe en este sitio.' });
        }

        // Migración perezosa: ata lo heredado a su línea cuando hay señal. No
        // escribe nada de lo que no esté seguro (punto 11 del encargo).
        const migracion = await adoptLegacyForClub(clubId, scope.connections);

        const r = await db.query(
            `SELECT * FROM "WhatsAppTemplate" WHERE "clubId"=$1 ORDER BY "createdAt" DESC`,
            [clubId]
        );

        const conn = scope.connection;
        const filas = r.rows.map((t) => ({ ...t, scope: rowScope(t, conn) }));
        const visibles = conn
            ? filas.filter((t) => t.scope === 'propia' || t.scope === 'misma_waba'
                || (t.scope === 'sin_asignar' && conn.isDefault))
            : filas;

        // Un cliente con el bundle anterior espera un ARRAY y sigue recibiéndolo:
        // lo nuevo viaja en cabeceras, así que esta respuesta es aditiva y no
        // rompe ninguna pantalla que todavía no sepa de cuentas.
        res.set('X-WA-Connection', conn?.id || '');
        res.set('X-WA-Unassigned', String(filas.filter((t) => t.scope === 'sin_asignar').length));
        if (migracion?.note) res.set('X-WA-Migration-Note', encodeURIComponent(migracion.note));
        res.json(visibles);
    } catch (err) {
        console.error('WA getTemplates:', err);
        res.status(500).json({ error: err.message });
    }
};

export const createTemplate = async (req, res) => {
    try {
        const clubId = await resolveClubId(req, true);
        const { name, displayName, category = 'MARKETING', language = 'es',
            headerType, headerContent, bodyText, footerText, buttons = [] } = req.body;
        if (!name || !displayName || !bodyText)
            return res.status(400).json({ error: 'name, displayName y bodyText son requeridos' });
        // La plantilla nace SELLADA con la cuenta en la que se trabaja: sin
        // eso aparecería en las dos líneas y la primera que la mandara a Meta
        // la crearía en la WABA equivocada (punto 2 del encargo).
        const { resolveScope } = await import('../lib/whatsappScopeStore.js');
        const scope = await resolveScope(clubId, {
            requested: req.body?.connectionId || req.query.connectionId || null,
        });
        const templateId = crypto.randomUUID();
        const r = await db.query(
            `INSERT INTO "WhatsAppTemplate" (id,"clubId",name,"displayName",category,language,"headerType","headerContent","bodyText","footerText",buttons,status,"connectionId","wabaId","createdAt","updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending',$12,$13,NOW(),NOW()) RETURNING *`,
            [templateId, clubId, name, displayName, category, language, headerType || null, headerContent || null, bodyText, footerText || null, JSON.stringify(buttons),
                scope.connection?.id || null, scope.connection?.wabaId || null]
        );
        res.status(201).json({ ...r.rows[0], connection: scope.describe });
    } catch (err) {
        console.error('WA createTemplate:', err);
        res.status(500).json({ error: err.message });
    }
};

export const updateTemplate = async (req, res) => {
    try {
        const { displayName, category, language, headerType, headerContent, bodyText, footerText, buttons, status } = req.body;
        const r = await db.query(
            `UPDATE "WhatsAppTemplate"
             SET "displayName"=COALESCE($1,"displayName"),category=COALESCE($2,category),
                 language=COALESCE($3,language),"headerType"=COALESCE($4,"headerType"),
                 "headerContent"=COALESCE($5,"headerContent"),"bodyText"=COALESCE($6,"bodyText"),
                 "footerText"=COALESCE($7,"footerText"),buttons=COALESCE($8,buttons),
                 status=COALESCE($9,status),"updatedAt"=NOW()
             WHERE id=$10 AND "clubId"=$11 RETURNING *`,
            [displayName, category, language, headerType, headerContent, bodyText, footerText,
                buttons ? JSON.stringify(buttons) : null, status, req.params.id, await resolveClubId(req)]
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Template no encontrado' });
        res.json(r.rows[0]);
    } catch (err) {
        console.error('WA updateTemplate:', err);
        res.status(500).json({ error: err.message });
    }
};

export const deleteTemplate = async (req, res) => {
    try {
        await db.query(`DELETE FROM "WhatsAppTemplate" WHERE id=$1 AND "clubId"=$2`, [req.params.id, await resolveClubId(req)]);
        res.json({ success: true });
    } catch (err) {
        console.error('WA deleteTemplate:', err);
        res.status(500).json({ error: err.message });
    }
};

/**
 * Importa las plantillas de la WABA de la CUENTA seleccionada (v4.1060).
 *
 * ⚠️ HASTA v4.1059 ESTO TRAÍA SIEMPRE LAS DE LA LÍNEA HEREDADA. Leía
 * `getClubConfig(clubId)` —la fila única de `WhatsAppConfig`— así que con dos
 * cuentas conectadas las plantillas de la segunda WABA no entraban NUNCA, y las
 * que entraban quedaban sin decir de dónde salieron. No fallaba ruidosamente:
 * el botón contestaba «36 sincronizadas» y eran las de siempre.
 *
 * ⚠️ Y LA DEDUPLICACIÓN NO PUEDE SER POR NOMBRE. Meta admite el mismo `name` en
 * dos WABAs distintas y son plantillas DISTINTAS —otro id, otro estado de
 * revisión, otro cuerpo—: con la llave por nombre, sincronizar la Feria de
 * Proyectos pisaría la plantilla homónima del Distrito y la campaña del
 * Distrito pasaría a mandar el texto de la Feria, sin ningún error. La llave
 * fuerte es `metaTemplateId` ACOTADO A LA WABA; la natural, (waba, nombre,
 * idioma).
 */
export const syncTemplatesFromMeta = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        if (!clubId) return res.status(400).json({ error: 'No se pudo determinar el club' });

        const { resolveScope } = await import('../lib/whatsappScopeStore.js');
        const { openToken } = await import('../lib/whatsappConnectionStore.js');

        const scope = await resolveScope(clubId, {
            requested: req.body?.connectionId || req.query?.connectionId || null,
        });
        if (scope.requestedMissing) {
            return res.status(404).json({ error: 'Esa cuenta de WhatsApp no existe en este sitio.' });
        }

        // La credencial sale de la CONEXIÓN, no del sitio. Es la regla #1 de
        // v4.992 llevada a la sincronización: que no se pueda deducir es la
        // garantía; que la pantalla diga cuál está usando es la comodidad.
        let wabaId = null;
        let token = null;
        let connectionId = null;

        if (scope.connection) {
            const opened = openToken(scope.connection.accessTokenEnc);
            if (!opened.token) {
                return res.status(400).json({
                    error: `La cuenta «${scope.connection.displayName}» no tiene un token utilizable. `
                        + 'Vuelve a guardarlo en Configuración → Cuentas de WhatsApp conectadas.',
                });
            }
            wabaId = scope.connection.wabaId;
            token = opened.token;
            connectionId = scope.connection.id;
        } else {
            // Camino heredado: ninguna conexión configurada todavía. Sin esto,
            // desplegar multi-cuenta dejaría sin sincronizar a quien todavía no
            // migró su línea — y eso sí sería romper lo que hoy funciona.
            const config = await getClubConfig(clubId);
            if (!config) return res.status(400).json({ error: 'WhatsApp no está configurado. Guarda tus credenciales de API primero.' });
            if (!config.accessToken || !config.wabaId) return res.status(400).json({ error: 'Faltan accessToken o wabaId en la configuración' });
            wabaId = config.wabaId;
            token = config.accessToken;
        }

        const data = await metaApiCall({
            path: `/${wabaId}/message_templates?fields=id,name,category,language,status,components`,
            token,
            clubId,
            audit: { operation: 'template_sync' },
        });

        if (!data?.data) return res.status(400).json({ error: 'No se obtuvieron templates de Meta. Verifica tus credenciales.' });

        let synced = 0;
        for (const t of data.data) {
            const bodyComp = t.components?.find(c => c.type === 'BODY');
            const headerComp = t.components?.find(c => c.type === 'HEADER');
            const footerComp = t.components?.find(c => c.type === 'FOOTER');
            const buttonComp = t.components?.find(c => c.type === 'BUTTONS');
            const displayName = t.name.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());

            // Save media URL from header example (header_url or header_handle)
            let headerContent = headerComp?.text || null;
            if (headerComp?.format && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(headerComp.format)) {
                const hUrl = headerComp.example?.header_url?.[0];
                const hHandle = headerComp.example?.header_handle?.[0];
                // Save the URL or handle for later use when sending
                headerContent = hUrl || hHandle || null;
                console.log(`[WA Sync] Template ${t.name}: header ${headerComp.format} -> ${(headerContent || 'none').substring(0, 60)}`);
            }

            try {
                // ⚠️ La llave lleva la WABA. Sin ella, dos plantillas homónimas
                // de dos WABAs se funden en una y la segunda sincronización
                // pisa a la primera. El id de Meta se busca acotado a la WABA
                // por lo mismo; la terna (waba, nombre, idioma) rescata la fila
                // heredada que todavía no tiene id de Meta.
                const existing = await db.query(
                    `SELECT id FROM "WhatsAppTemplate"
                     WHERE "clubId"=$1
                       AND ( ("metaTemplateId"=$2 AND ("wabaId"=$3 OR "wabaId" IS NULL))
                          OR (LOWER(name)=LOWER($4) AND LOWER(language)=LOWER($5)
                              AND ("wabaId"=$3 OR "wabaId" IS NULL)) )
                     ORDER BY ("wabaId" IS NOT NULL) DESC, ("metaTemplateId"=$2) DESC
                     LIMIT 1`,
                    [clubId, t.id, wabaId, t.name, t.language]
                );
                if (existing.rows.length) {
                    await db.query(
                        `UPDATE "WhatsAppTemplate" SET status=$1,"bodyText"=$2,"headerType"=$3,"headerContent"=$4,
                         "footerText"=$5,buttons=$6,category=$7,language=$8,"displayName"=$9,
                         "metaTemplateId"=$10,"wabaId"=$11,"connectionId"=COALESCE($12,"connectionId"),
                         "updatedAt"=NOW()
                         WHERE id=$13 AND "clubId"=$14`,
                        [t.status?.toLowerCase() || 'pending', bodyComp?.text || '', headerComp?.format || null,
                         headerContent, footerComp?.text || null, JSON.stringify(buttonComp?.buttons || []),
                         t.category, t.language, displayName, t.id, wabaId, connectionId,
                         existing.rows[0].id, clubId]
                    );
                } else {
                    const templateId = crypto.randomUUID();
                    await db.query(
                        `INSERT INTO "WhatsAppTemplate" (id,"clubId","connectionId","wabaId",name,"displayName",category,language,status,"headerType","headerContent","bodyText","footerText",buttons,"metaTemplateId","createdAt","updatedAt")
                         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW(),NOW())`,
                        [templateId, clubId, connectionId, wabaId, t.name, displayName, t.category, t.language,
                         t.status?.toLowerCase() || 'pending',
                         headerComp?.format || null, headerContent, bodyComp?.text || '',
                         footerComp?.text || null, JSON.stringify(buttonComp?.buttons || []), t.id]
                    );
                }
                synced++;
            } catch (insertErr) {
                console.error(`WA syncTemplate error for ${t.name}:`, insertErr.message);
            }
        }
        res.json({
            success: true, synced, total: data.data.length,
            // Qué cuenta se sincronizó, dicho con nombre: «36 plantillas» sin
            // decir de dónde es lo que hacía indistinguible el defecto anterior.
            connectionId, wabaId,
            connection: scope.describe || null,
        });
    } catch (err) {
        console.error('WA syncTemplates:', err);
        res.status(500).json({ error: err.message });
    }
};

// ── CAMPAÑAS ─────────────────────────────────────────────────────────────────

// Varias listas por campaña (v4.921), con el MISMO patrón que EmailCampaign
// (v4.575): "listIds" es la verdad y "listId" se conserva como el primero, por
// compatibilidad con bundles viejos y con consultas que sólo miran esa columna.
// Cada valor es el id de una lista o una etiqueta con prefijo 'tag:'.
const cleanListRefs = (listId, listIds) =>
    [...new Set([...(Array.isArray(listIds) ? listIds : []), ...(listId ? [listId] : [])].filter(Boolean))];

// Los destinos EFECTIVOS de una campaña guardada. La unión con listId cubre las
// filas anteriores a la columna (listIds vacío) y las creadas por otras vías
// (agente IA), que sólo escriben listId. Exportado: lo consume también el
// Centro de campañas de la analítica.
export const campaignListRefs = (campaign) => cleanListRefs(campaign?.listId, campaign?.listIds);

// Mapa destino → rótulo, en UNA consulta para todo el conjunto (no una por
// campaña): 'tag:x' → 'Etiqueta: x'; una lista → su nombre. Una lista borrada
// no se rotula (paridad con el LEFT JOIN de siempre, que daba null).
export const labelMapForRefs = async (refs) => {
    const uniq = [...new Set(refs.map(String))];
    const plainIds = uniq.filter(r => !r.startsWith('tag:'));
    const nameById = new Map();
    if (plainIds.length) {
        // El cast a text en la COLUMNA tolera que el id sea uuid o text según cómo
        // se creó la tabla en cada entorno.
        const nr = await db.query(
            `SELECT id::text as id,name FROM "WhatsAppContactList" WHERE id::text = ANY($1::text[])`,
            [plainIds]
        );
        for (const row of nr.rows) nameById.set(row.id, row.name);
    }
    const map = new Map();
    for (const ref of uniq) {
        const label = ref.startsWith('tag:') ? `Etiqueta: ${ref.slice(4)}` : nameById.get(ref);
        if (label) map.set(ref, label);
    }
    return map;
};

const labelListRefs = async (refs) => {
    const map = await labelMapForRefs(refs);
    return refs.map(r => map.get(String(r))).filter(Boolean);
};

export const getCampaigns = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const r = await db.query(
            `SELECT c.*,t.name as "templateName",t."displayName" as "templateDisplayName"
             FROM "WhatsAppCampaign" c
             LEFT JOIN "WhatsAppTemplate" t ON t.id=c."templateId"
             WHERE c."clubId"=$1 ORDER BY c."createdAt" DESC`,
            [clubId]
        );
        const labelByRef = await labelMapForRefs(r.rows.flatMap(c => campaignListRefs(c)));

        // De qué cuenta es cada campaña, RESUELTO (v4.1060). La pantalla pinta
        // «Enviar desde: …» con esto en vez de deducirlo: con dos criterios, la
        // ficha diría un número y el envío usaría otro.
        const { resolveScope, adoptLegacyForClub } = await import('../lib/whatsappScopeStore.js');
        const { describeConnection } = await import('../lib/whatsappScope.js');
        const scope = await resolveScope(clubId, { requested: req.query.connectionId || null });
        if (scope.requestedMissing) {
            return res.status(404).json({ error: 'Esa cuenta de WhatsApp no existe en este sitio.' });
        }
        await adoptLegacyForClub(clubId, scope.connections);
        const porId = new Map(scope.connections.map(c => [c.id, c]));

        const mapped = r.rows.map(c => {
            const refs = campaignListRefs(c);
            const labels = refs.map(x => labelByRef.get(String(x))).filter(Boolean);
            const conn = c.connectionId ? porId.get(c.connectionId) || null : null;
            return {
                ...c, listIds: refs, listNames: labels,
                listName: labels.length ? labels.join(' · ') : null,
                connection: describeConnection(conn),
                // Declarada y ausente: la línea se desconectó. Se DICE en vez de
                // pintar la principal, que afirmaría que sale por un número que
                // nadie eligió.
                connectionMissing: !!c.connectionId && !conn,
            };
        });

        // El filtro por cuenta es OPCIONAL y aditivo: sin `connectionId` en la
        // query se devuelve todo, que es como se comportaba hasta ahora.
        //
        // ⚠️ LO SIN ATRIBUIR NO DESAPARECE: se muestra con la cuenta PRINCIPAL y
        // se cuenta aparte. Filtrarlo sin más haría que campañas que existen se
        // volvieran invisibles al elegir una cuenta, y eso se lee como que se
        // borraron — el punto 11 del encargo dice expresamente que no se
        // inventa la asociación, no que se esconda la fila.
        const sinAtribuir = mapped.filter(c => !c.connectionId).length;
        const visibles = req.query.connectionId
            ? mapped.filter(c => c.connectionId === scope.connectionId
                || (!c.connectionId && scope.connection?.isDefault))
            : mapped;
        res.set('X-WA-Connection', scope.connectionId || '');
        res.set('X-WA-Unassigned', String(sinAtribuir));
        res.json(visibles);
    } catch (err) {
        console.error('WA getCampaigns:', err);
        res.status(500).json({ error: err.message });
    }
};

/**
 * Crea una campaña y CONGELA desde qué cuenta sale (v4.1060, multi-WABA).
 *
 * ⚠️ LA EMISORA SE PERSISTE Y NO SE VUELVE A DEDUCIR. Es el punto 3 del encargo
 * y la única forma de cumplirlo: si el envío leyera la cuenta «activa» del
 * panel, la misma campaña saldría por un número distinto según quién pulse
 * enviar y cuándo. Es el patrón del precio congelado de una inscripción
 * (v4.648) — lo que se le prometió a alguien no lo mueve la pantalla después.
 */
export const createCampaign = async (req, res) => {
    try {
        const { name, description, listId, listIds, templateId, templateVars = {}, scheduledAt } = req.body;
        if (!name) return res.status(400).json({ error: 'name es requerido' });
        const clubId = await resolveClubId(req, true);
        // La columna "listIds" la crea el ensure en runtime; sin esta llamada, el
        // primer INSERT tras un despliegue fallaría con "column does not exist".
        await ensureAutomationSchema();

        const { resolveScope } = await import('../lib/whatsappScopeStore.js');
        const scope = await resolveScope(clubId, { requested: req.body?.connectionId || null });
        if (scope.requestedMissing) {
            return res.status(404).json({ error: 'Esa cuenta de WhatsApp no existe en este sitio.' });
        }

        const refs = cleanListRefs(listId, listIds);
        const campId = crypto.randomUUID();
        const r = await db.query(
            `INSERT INTO "WhatsAppCampaign" (id,"clubId","connectionId",name,description,"listId","listIds","templateId","templateVars","scheduledAt","createdAt","updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),NOW()) RETURNING *`,
            [campId, clubId, scope.connectionId, name, description || null, refs[0] || null, refs,
                templateId || null, JSON.stringify(templateVars), scheduledAt || null]
        );
        res.status(201).json({ ...r.rows[0], connection: scope.describe || null });
    } catch (err) {
        console.error('WA createCampaign:', err);
        res.status(500).json({ error: err.message });
    }
};

export const updateCampaign = async (req, res) => {
    try {
        const { name, description, listId, listIds, templateId, templateVars, scheduledAt, status } = req.body;
        await ensureAutomationSchema();
        // Las dos columnas de destino se escriben JUNTAS o no se toca ninguna:
        // actualizar sólo listId dejaría listIds con listas que el usuario quitó
        // (dos verdades que se contradicen). Un bundle viejo que mande sólo
        // listId queda con listIds=[listId], que es lo mismo que decía.
        const touchesLists = listIds !== undefined || listId !== undefined;
        const refs = touchesLists ? cleanListRefs(listId, listIds) : null;
        const r = await db.query(
            `UPDATE "WhatsAppCampaign"
             SET name=COALESCE($1,name),description=COALESCE($2,description),
                 "listId"=CASE WHEN $3::boolean THEN $4 ELSE "listId" END,
                 "listIds"=CASE WHEN $3::boolean THEN COALESCE($5::text[],ARRAY[]::text[]) ELSE "listIds" END,
                 "templateId"=COALESCE($6,"templateId"),"templateVars"=COALESCE($7,"templateVars"),
                 "scheduledAt"=COALESCE($8,"scheduledAt"),status=COALESCE($9,status),
                 -- ⚠️ La emisora sólo se cambia MIENTRAS la campaña no haya
                 -- salido. Con envíos hechos, moverla partiría el historial
                 -- entre dos números y ninguna mitad podría explicarse.
                 "connectionId"=CASE WHEN $12::text IS NOT NULL AND status='draft'
                                     THEN $12 ELSE "connectionId" END,
                 "updatedAt"=NOW()
             WHERE id=$10 AND "clubId"=$11 RETURNING *`,
            [name, description, touchesLists, refs ? (refs[0] || null) : null, refs,
                templateId, templateVars ? JSON.stringify(templateVars) : null,
                scheduledAt, status, req.params.id, await resolveClubId(req),
                req.body?.connectionId || null]
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Campaña no encontrada' });
        // If resetting to draft, clean up failed logs so campaign can be re-sent
        if (status === 'draft') {
            await db.query(`DELETE FROM "WhatsAppMessageLog" WHERE "campaignId"=$1 AND status='failed'`, [req.params.id]).catch(() => {});
            await db.query(`UPDATE "WhatsAppCampaign" SET sent=0,failed=0,"totalContacts"=0,"sentAt"=NULL,"updatedAt"=NOW() WHERE id=$1`, [req.params.id]).catch(() => {});
        }
        res.json(r.rows[0]);
    } catch (err) {
        console.error('WA updateCampaign:', err);
        res.status(500).json({ error: err.message });
    }
};

export const deleteCampaign = async (req, res) => {
    try {
        await db.query(`DELETE FROM "WhatsAppCampaign" WHERE id=$1 AND "clubId"=$2`, [req.params.id, await resolveClubId(req)]);
        res.json({ success: true });
    } catch (err) {
        console.error('WA deleteCampaign:', err);
        res.status(500).json({ error: err.message });
    }
};

// Diagnóstico preventivo pre-vuelo (preflight) antes de ejecutar el envío
export const getCampaignPreflight = async (req, res) => {
    try {
        const { id } = req.params;
        const clubId = await resolveClubId(req);

        const campR = await db.query(`SELECT * FROM "WhatsAppCampaign" WHERE id=$1 AND "clubId"=$2`, [id, clubId]);
        if (!campR.rows.length) return res.status(404).json({ error: 'Campaña no encontrada' });
        const campaign = campR.rows[0];

        const listRefs = campaignListRefs(campaign);
        if (!listRefs.length) {
            return res.json({
                ready: false,
                error: 'La campaña no tiene listas o etiquetas asignadas',
                stats: { total: 0, readyToSend: 0, alreadySent: 0, needsReview: 0, invalid: 0, qualityScore: 0 }
            });
        }

        const tagNames = listRefs.filter(x => String(x).startsWith('tag:')).map(x => String(x).slice(4));
        const plainListIds = listRefs.filter(x => !String(x).startsWith('tag:'));
        const contactsById = new Map();

        await refreshSmartLists({ listIds: plainListIds, maxAgeMs: 60_000 });
        if (plainListIds.length) {
            const contactsR = await db.query(
                `SELECT c.* FROM "WhatsAppContact" c JOIN "WhatsAppListMember" m ON m."contactId"=c.id
                 WHERE m."listId"::text = ANY($1::text[]) AND c."clubId"=$2 AND c.status IN ('active', 'subscribed')`,
                [plainListIds, clubId]
            );
            for (const row of contactsR.rows) contactsById.set(row.id, row);
        }
        if (tagNames.length) {
            const contactsR = await db.query(
                `SELECT * FROM "WhatsAppContact"
                 WHERE "clubId"=$1 AND status IN ('active', 'subscribed') AND tags && $2::text[]`,
                [clubId, tagNames]
            );
            for (const row of contactsR.rows) contactsById.set(row.id, row);
        }
        const contacts = [...contactsById.values()];

        // Obtener logs previos para distinguir ya enviados vs fallidos
        const sentLogsR = await db.query(
            `SELECT "contactId", status FROM "WhatsAppMessageLog" WHERE "campaignId"=$1`,
            [id]
        );
        const sentStatusByContact = new Map();
        for (const log of sentLogsR.rows) {
            sentStatusByContact.set(log.contactId, log.status);
        }

        const breakdown = {
            total: contacts.length,
            readyToSend: 0,
            alreadySent: 0,
            needsReview: 0,
            invalid: 0,
            countries: {},
        };

        const contactDetails = contacts.map(c => {
            const logStatus = sentStatusByContact.get(c.id);
            const isAlreadyDelivered = ['sent', 'delivered', 'read'].includes(logStatus);
            const v = validatePhoneNumber(c.phone, c.country);

            const countryKey = v.country || c.country || 'UNKNOWN';
            breakdown.countries[countryKey] = (breakdown.countries[countryKey] || 0) + 1;

            let deliveryStatus = 'ready';
            if (isAlreadyDelivered) {
                deliveryStatus = 'already_sent';
                breakdown.alreadySent++;
            } else if (v.ok) {
                deliveryStatus = 'ready';
                breakdown.readyToSend++;
            } else if (v.status === 'pending_review') {
                deliveryStatus = 'needs_review';
                breakdown.needsReview++;
            } else {
                deliveryStatus = 'invalid';
                breakdown.invalid++;
            }

            return {
                id: c.id,
                name: c.name,
                lastName: c.lastName,
                phone: c.phone,
                country: c.country,
                deliveryStatus,
                validation: v,
                previousLogStatus: logStatus || null,
            };
        });

        // v4.1363 — Meta no entrega plantillas de MARKETING a números de EE. UU.
        // (+1): se avisa ANTES de enviar, con cuántos son.
        const { isUsNumber, isMarketingTemplate } = await import('../lib/whatsappCampaignFailure.js');
        const tplR = campaign.templateId
            ? await db.query(`SELECT category FROM "WhatsAppTemplate" WHERE id=$1 LIMIT 1`, [campaign.templateId]).catch(() => ({ rows: [] }))
            : { rows: [] };
        const templateCategory = tplR.rows[0]?.category || 'MARKETING';
        breakdown.usMarketingBlocked = isMarketingTemplate(templateCategory)
            ? contactDetails.filter(c => c.deliveryStatus !== 'already_sent' && isUsNumber(c.validation?.e164 || c.phone, c.country)).length
            : 0;
        for (const c of contactDetails) {
            if (isMarketingTemplate(templateCategory) && c.deliveryStatus !== 'already_sent' && isUsNumber(c.validation?.e164 || c.phone, c.country)) c.metaUsMarketing = true;
        }
        const warnings = breakdown.usMarketingBlocked
            ? [`${breakdown.usMarketingBlocked} destinatario(s) tienen número de Estados Unidos (+1) y la plantilla es de MARKETING: Meta no les entregará el mensaje (código 131049). No es un error del número. Para llegarles: una plantilla de UTILIDAD (si el contenido lo es) o responderles dentro de las 24 horas después de que escriban.`]
            : [];

        const qualityScore = breakdown.total > 0
            ? Math.round(((breakdown.readyToSend + breakdown.alreadySent) / breakdown.total) * 100)
            : 0;

        res.json({
            success: true,
            campaignId: id,
            campaignName: campaign.name,
            campaignStatus: campaign.status,
            stats: {
                ...breakdown,
                qualityScore,
            },
            templateCategory,
            warnings,
            contacts: contactDetails,
        });
    } catch (err) {
        console.error('WA getCampaignPreflight:', err);
        res.status(500).json({ error: err.message });
    }
};

export const sendCampaign = async (req, res) => {
    const { id } = req.params;
    const { retryFailed = false } = req.body || {};
    const clubId = await resolveClubId(req);
    try {
        const campR = await db.query(`SELECT * FROM "WhatsAppCampaign" WHERE id=$1 AND "clubId"=$2`, [id, clubId]);
        if (!campR.rows.length) return res.status(404).json({ error: 'Campaña no encontrada' });
        const campaign = campR.rows[0];

        // Una campaña puede quedar atascada en 'sending' si la función serverless se
        // corta por timeout (Vercel: 120s) antes de terminar. Detectamos ese caso por
        // antigüedad del heartbeat (updatedAt) y permitimos REANUDAR: la deduplicación
        // por log de mensajes evita reenviar a quien ya recibió.
        const STALE_SENDING_MS = 90 * 1000;
        const updatedMs = campaign.updatedAt ? new Date(campaign.updatedAt).getTime() : 0;
        const isStaleSending = campaign.status === 'sending' && (Date.now() - updatedMs) > STALE_SENDING_MS;
        
        // Si es reintento de fallidos o reanudación de envío parcial:
        if (!['draft', 'paused', 'failed'].includes(campaign.status) && !isStaleSending) {
            if (!retryFailed || campaign.status === 'sending') {
                return res.status(400).json({
                    error: campaign.status === 'sending'
                        ? 'La campaña se está enviando en este momento. Espera ~1 minuto y, si sigue detenida, reintenta para reanudar.'
                        : `No se puede enviar una campaña en estado "${campaign.status}"`,
                });
            }
        }
        const listRefs = campaignListRefs(campaign);
        if (!listRefs.length) return res.status(400).json({ error: 'La campaña debe tener al menos una lista asignada' });
        if (!campaign.templateId) return res.status(400).json({ error: 'La campaña debe tener un template asignado' });

        const tmplR = await db.query(`SELECT * FROM "WhatsAppTemplate" WHERE id=$1 AND "clubId"=$2`, [campaign.templateId, clubId]);
        if (!tmplR.rows.length) return res.status(404).json({ error: 'Template no encontrado' });
        const template = tmplR.rows[0];
        if (template.status !== 'approved')
            return res.status(400).json({ error: 'Solo se pueden enviar templates aprobados por Meta' });

        // ═══════════════════════════════════════════════════════════════════
        // POR QUÉ LÍNEA SALE ESTA CAMPAÑA (v4.1060, multi-WABA)
        // ═══════════════════════════════════════════════════════════════════
        const { connectionForEntity, resolveScope } = await import('../lib/whatsappScopeStore.js');
        const { openToken } = await import('../lib/whatsappConnectionStore.js');
        const { sendGuard } = await import('../lib/whatsappConnections.js');
        const { canCampaignSend } = await import('../lib/whatsappScope.js');

        let config = null;      // sólo se usa en el camino heredado
        let sendPhoneNumberId = null;
        let sendToken = null;
        let sendConnection = await connectionForEntity(clubId, campaign.connectionId);

        if (!sendConnection && !campaign.connectionId) {
            const scope = await resolveScope(clubId);
            sendConnection = scope.connection;
        }

        if (sendConnection) {
            const guard = sendGuard(sendConnection);
            const opened = openToken(sendConnection.accessTokenEnc);
            const puerta = canCampaignSend({
                connection: sendConnection,
                canSend: guard.ok,
                canSendReason: guard.message || null,
                hasToken: !!opened.token,
                template,
            });
            if (!puerta.ok) {
                return res.status(400).json({
                    error: puerta.label,
                    fix: puerta.fix,
                    code: puerta.code,
                    connection: { id: sendConnection.id, name: sendConnection.displayName },
                });
            }
            sendPhoneNumberId = sendConnection.phoneNumberId;
            sendToken = opened.token;
        } else if (campaign.connectionId) {
            return res.status(400).json({
                error: 'La cuenta de WhatsApp de esta campaña ya no existe.',
                fix: 'Edita la campaña y elige desde qué cuenta se envía.',
                code: 'connection_missing',
            });
        } else {
            config = await getClubConfig(clubId);
            if (!config || !config.enabled) return res.status(400).json({ error: 'WhatsApp no está configurado o habilitado' });
            sendPhoneNumberId = config.phoneNumberId;
            sendToken = config.accessToken;
        }

        // Audiencia de la campaña
        const tagNames = listRefs.filter(x => String(x).startsWith('tag:')).map(x => String(x).slice(4));
        const plainListIds = listRefs.filter(x => !String(x).startsWith('tag:'));
        const contactsById = new Map();
        // v4.1485 — Lista inteligente: se pone al día justo antes de enviar, o no se envía.
        // Va antes de marcar la campaña como «enviando»: si falla, queda igual.
        try {
            await refreshSmartLists({ listIds: plainListIds, strict: true });
        } catch (e) {
            return res.status(503).json({ error: e.message, code: 'SMART_LIST_STALE' });
        }
        if (plainListIds.length) {
            const contactsR = await db.query(
                `SELECT c.* FROM "WhatsAppContact" c JOIN "WhatsAppListMember" m ON m."contactId"=c.id
                 WHERE m."listId"::text = ANY($1::text[]) AND c."clubId"=$2 AND c.status IN ('active', 'subscribed')`,
                [plainListIds, clubId]
            );
            for (const row of contactsR.rows) contactsById.set(row.id, row);
        }
        if (tagNames.length) {
            const contactsR = await db.query(
                `SELECT * FROM "WhatsAppContact"
                 WHERE "clubId"=$1 AND status IN ('active', 'subscribed') AND tags && $2::text[]`,
                [clubId, tagNames]
            );
            for (const row of contactsR.rows) contactsById.set(row.id, row);
        }
        const contacts = [...contactsById.values()];
        if (!contacts.length) return res.status(400).json({ error: 'Las listas/etiquetas seleccionadas no tienen contactos activos' });

        await db.query(
            `UPDATE "WhatsAppCampaign" SET status='sending',"totalContacts"=$1,"sentAt"=COALESCE("sentAt", NOW()),"updatedAt"=NOW() WHERE id=$2`,
            [contacts.length, id]
        );

        const vars = (() => { try { return JSON.parse(campaign.templateVars || '{}'); } catch { return {}; } })();
        let sent = 0, failed = 0;

        const headerComponents = [];
        if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(template.headerType)) {
            const hc = await buildMediaHeader({ template, mediaUrl: vars.mediaUrl, config });
            headerComponents.push(...hc);
        }
        const bodyVars = { ...vars };
        delete bodyVars.mediaUrl;
        const bodyComponents = buildTemplateComponents(bodyVars);
        const allComponents = [...headerComponents, ...bodyComponents];
        const templatePayload = { name: template.name, language: { code: template.language } };
        if (allComponents.length > 0) templatePayload.components = allComponents;

        const logBodyText = template.bodyText || `[Template: ${template.name}]`;

        // Contactos ya enviados exitosamente (evita duplicar)
        const alreadySentR = await db.query(
            `SELECT "contactId" FROM "WhatsAppMessageLog" WHERE "campaignId"=$1 AND status IN ('sent','delivered','read')`,
            [id]
        );
        const alreadySentIds = new Set(alreadySentR.rows.map(r => r.contactId));
        // v4.1363 — No se vuelve a mandar lo que Meta va a rechazar igual: una
        // plantilla de marketing a un número de EE. UU. (+1), un grupo de
        // control de Meta, o un límite de marketing de hace menos de 24 h.
        // Reintentarlos no llega a nadie y empeora la calidad de la línea.
        const { classifyCampaignFailure } = await import('../lib/whatsappCampaignFailure.js');
        const failedLogsR = await db.query(
            `SELECT DISTINCT ON ("contactId") "contactId", phone, "errorCode", "errorMessage", "failedAt"
               FROM "WhatsAppMessageLog" WHERE "campaignId"=$1 AND status='failed'
              ORDER BY "contactId", "createdAt" DESC`,
            [id]
        ).catch(() => ({ rows: [] }));
        const contactCountryById = new Map(contacts.map(c => [c.id, c.country]));
        const blockedIds = new Set(failedLogsR.rows
            .filter(r => !classifyCampaignFailure({
                errorMessage: [r.errorCode, r.errorMessage].filter(Boolean).join(' '), phone: r.phone, country: contactCountryById.get(r.contactId),
                templateCategory: template.category, failedAt: r.failedAt,
            }).retryable)
            .map(r => r.contactId));
        const pendingContacts = contacts.filter(c => !alreadySentIds.has(c.id) && !blockedIds.has(c.id));
        const skippedNote = blockedIds.size
            ? ` ${blockedIds.size} no se reintentaron: Meta los rechazó por su política de mensajes de marketing (números de EE. UU. +1, grupo de control o límite de las últimas 24 h) y volvería a rechazarlos.`
            : '';

        const BATCH_SIZE = 10;
        const sendOne = async (contact) => {
            // Normalización internacional E.164 considerando país registrado del contacto
            const v = validatePhoneNumber(contact.phone, contact.country);
            const toPhone = v.e164;
            if (!v.ok) {
                const invLogId = crypto.randomUUID();
                // Limpiar log previo si existía para evitar inflar conteos
                await db.query(`DELETE FROM "WhatsAppMessageLog" WHERE "campaignId"=$1 AND "contactId"=$2 AND status='failed'`, [id, contact.id]).catch(() => {});
                await db.query(
                    `INSERT INTO "WhatsAppMessageLog" (id,"clubId","connectionId","campaignId","contactId",phone,"templateName","bodyText",status,direction,"errorMessage","failedAt","createdAt","updatedAt")
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'failed','outgoing',$9,NOW(),NOW(),NOW())`,
                    [invLogId, clubId, sendConnection?.id || null, id, contact.id, toPhone || (contact.phone || ''), template.name, logBodyText, `Número inválido: ${v.reason}`]
                ).catch(() => {});
                await db.query(`UPDATE "WhatsAppContact" SET "totalFailed"="totalFailed"+1,"updatedAt"=NOW() WHERE id=$1`, [contact.id]).catch(() => {});
                return { ok: false };
            }
            try {
                const apiRes = await metaApiCall({
                    method: 'POST',
                    path: `/${sendPhoneNumberId}/messages`,
                    body: {
                        messaging_product: 'whatsapp',
                        to: toPhone,
                        type: 'template',
                        template: templatePayload,
                    },
                    clubId,
                    audit: {
                        operation: 'campaign_send',
                        campaignId: id,
                        contactId: contact.id,
                        phone: toPhone,
                        templateName: template.name,
                    },
                    token: sendToken,
                });
                const messageId = apiRes.messages?.[0]?.id;
                const cMsgId = crypto.randomUUID();

                // Si se reintentó con éxito, remover el registro 'failed' anterior
                await db.query(`DELETE FROM "WhatsAppMessageLog" WHERE "campaignId"=$1 AND "contactId"=$2 AND status='failed'`, [id, contact.id]).catch(() => {});

                await db.query(
                    `INSERT INTO "WhatsAppMessageLog" (id,"clubId","connectionId","campaignId","contactId",phone,"messageId","templateName","bodyText",status,direction,"sentAt","createdAt","updatedAt")
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'sent','outgoing',NOW(),NOW(),NOW())`,
                    [cMsgId, clubId, sendConnection?.id || null, id, contact.id, toPhone, messageId || null, template.name, logBodyText]
                );
                await db.query(`UPDATE "WhatsAppContact" SET "totalSent"="totalSent"+1,"updatedAt"=NOW() WHERE id=$1`, [contact.id]);
                return { ok: true };
            } catch (err) {
                const cfLogId = crypto.randomUUID();
                await db.query(`DELETE FROM "WhatsAppMessageLog" WHERE "campaignId"=$1 AND "contactId"=$2 AND status='failed'`, [id, contact.id]).catch(() => {});
                await db.query(
                    `INSERT INTO "WhatsAppMessageLog" (id,"clubId","connectionId","campaignId","contactId",phone,"templateName","bodyText",status,direction,"errorMessage","failedAt","createdAt","updatedAt")
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'failed','outgoing',$9,NOW(),NOW(),NOW())`,
                    [cfLogId, clubId, sendConnection?.id || null, id, contact.id, toPhone, template.name, logBodyText, err.message]
                ).catch(() => {});
                await db.query(`UPDATE "WhatsAppContact" SET "totalFailed"="totalFailed"+1,"updatedAt"=NOW() WHERE id=$1`, [contact.id]).catch(() => {});
                return { ok: false };
            }
        };

        const loopStart = Date.now();
        const TIME_BUDGET_MS = 90 * 1000;
        for (let i = 0; i < pendingContacts.length; i += BATCH_SIZE) {
            if (Date.now() - loopStart > TIME_BUDGET_MS) {
                await db.query(
                    `UPDATE "WhatsAppCampaign" SET status='paused',sent=$1,failed=$2,"updatedAt"=NOW() WHERE id=$3`,
                    [sent + alreadySentIds.size, failed, id]
                ).catch(() => {});
                return res.json({
                    success: true,
                    partial: true,
                    message: `Envío parcial: ${sent + alreadySentIds.size} enviados hasta ahora. La campaña quedó en pausa — pulsa "Enviar" de nuevo para continuar con los restantes.`,
                    campaignId: id, sent: sent + alreadySentIds.size, failed, total: contacts.length,
                });
            }
            const batch = pendingContacts.slice(i, i + BATCH_SIZE);
            const results = await Promise.allSettled(batch.map(c => sendOne(c)));
            for (const r of results) {
                if (r.status === 'fulfilled' && r.value.ok) sent++;
                else failed++;
            }
            await db.query(
                `UPDATE "WhatsAppCampaign" SET sent=$1,failed=$2,"updatedAt"=NOW() WHERE id=$3`,
                [sent + alreadySentIds.size, failed, id]
            ).catch(() => {});
        }

        // Recalcular estadísticas fácticas consolidadas de la base de datos
        const finalLogsR = await db.query(
            `SELECT status, count(*)::int as count FROM "WhatsAppMessageLog" WHERE "campaignId"=$1 GROUP BY status`,
            [id]
        );
        let finalSent = 0, finalFailed = 0;
        for (const row of finalLogsR.rows) {
            if (['sent', 'delivered', 'read'].includes(row.status)) finalSent += row.count;
            if (row.status === 'failed') finalFailed += row.count;
        }

        const finalStatus = (finalFailed > 0 && finalSent === 0) ? 'failed' : 'sent';
        await db.query(
            `UPDATE "WhatsAppCampaign" SET status=$1,sent=$2,failed=$3,"updatedAt"=NOW() WHERE id=$4`,
            [finalStatus, finalSent, finalFailed, id]
        );

        res.json({
            success: true,
            message: `Campaña procesada: ${finalSent} enviados, ${finalFailed} fallidos de ${contacts.length} destinatarios.${skippedNote}`,
            campaignId: id, sent: finalSent, failed: finalFailed, total: contacts.length, skippedPolicy: blockedIds.size,
        });
    } catch (err) {
        console.error('WA sendCampaign:', err);
        await db.query(`UPDATE "WhatsAppCampaign" SET status='failed',"updatedAt"=NOW() WHERE id=$1`, [id]).catch(() => {});
        if (!res.headersSent) res.status(500).json({ error: err.message });
    }
};

export const getCampaignLogs = async (req, res) => {
    try {
        const r = await db.query(
            `SELECT l.*, c.name as "contactName", c."lastName" as "contactLastName", c.country as "contactCountry"
             FROM "WhatsAppMessageLog" l
             LEFT JOIN "WhatsAppContact" c ON c.id=l."contactId"
             WHERE l."campaignId"=$1 ORDER BY l."createdAt" DESC LIMIT 500`,
            [req.params.id]
        );
        // v4.1363 — Cada fallo con su motivo en español y lo que se puede hacer:
        // un 131049 de Meta no es un número mal escrito ni se arregla
        // reintentando (`whatsappCampaignFailure.js`).
        const { classifyCampaignFailure } = await import('../lib/whatsappCampaignFailure.js');
        const tcat = await db.query(
            `SELECT t.category FROM "WhatsAppCampaign" c LEFT JOIN "WhatsAppTemplate" t ON t.id = c."templateId" WHERE c.id = $1 LIMIT 1`,
            [req.params.id]).catch(() => ({ rows: [] }));
        const templateCategory = tcat.rows[0]?.category || 'MARKETING';
        res.json(r.rows.map((row) => (row.status === 'failed'
            ? { ...row, failure: classifyCampaignFailure({ errorMessage: [row.errorCode, row.errorMessage].filter(Boolean).join(' '), phone: row.phone, country: row.contactCountry, templateCategory, failedAt: row.failedAt }) }
            : row)));
    } catch (err) {
        console.error('WA getCampaignLogs:', err);
        res.status(500).json({ error: err.message });
    }
};

// Traduce el mensaje de error crudo de la Meta Cloud API a una explicación
// entendible en español de por qué no se entregó el mensaje.
const explainWhatsAppError = (rawMsg) => {
    const msg = (rawMsg || '').toString();
    if (!msg) return 'No se registró el motivo del fallo (error genérico de la API de Meta).';
    const lower = msg.toLowerCase();
    const rules = [
        { re: /número inválido|numero invalido|no reconocido como colombiano|longitud inválida/, txt: 'El número del contacto no pudo validarse, así que NO se envió (se evitó mandarlo a un destinatario equivocado). Revisa el número: móvil colombiano de 10 dígitos (3XXXXXXXXX), fijo (60XXXXXXXX), o internacional con prefijo "+" y código de país.' },
        { re: /131030|not in allowed list|allowed list/, txt: 'El número no está en la lista de destinatarios permitidos (la cuenta de WhatsApp está en modo de prueba o el número no fue aprobado).' },
        { re: /131026|undeliverable|message undeliverable/, txt: 'Mensaje no entregable: el número no tiene WhatsApp, está inactivo o no puede recibir mensajes de esta cuenta.' },
        { re: /131047|re-engagement|reengagement|outside.*24|24.?hour|24h window/, txt: 'Fuera de la ventana de 24 horas: se requiere una plantilla aprobada para volver a contactar a este destinatario.' },
        { re: /131049|healthy ecosystem|ecosystem engagement|health.*notification|per-user marketing|frequency cap/, txt: 'Meta no entregó este mensaje para cuidar la experiencia del usuario ("healthy ecosystem engagement", código 131049). Si el número es de Estados Unidos (+1), Meta no entrega plantillas de MARKETING a esos números; en otros países, el destinatario recibió demasiados mensajes de marketing recientemente. No es un error del número ni de la campaña, y reintentar enseguida vuelve a fallar.' },
        { re: /part of an experiment|experiment/, txt: 'El número fue seleccionado por Meta dentro de un grupo de experimento/control (holdout) para medir la efectividad de los mensajes de marketing. Por eso Meta no entregó este mensaje; no es un fallo de la campaña ni del número.' },
        { re: /131051|unsupported message type/, txt: 'Tipo de mensaje no soportado por el destinatario.' },
        { re: /131056|pair rate limit/, txt: 'Se alcanzó el límite de mensajes entre tu cuenta y este destinatario en poco tiempo.' },
        { re: /130429|rate limit|too many/, txt: 'Límite de velocidad alcanzado: se enviaron demasiados mensajes en poco tiempo. Reintentar más tarde.' },
        { re: /132000|132001|132005|132007|132012|132015|template/, txt: 'Problema con la plantilla: puede estar pausada, no aprobada, o los parámetros no coinciden con lo aprobado por Meta.' },
        { re: /133010|133004|account.*restricted|account locked|disabled/, txt: 'La cuenta de WhatsApp Business está restringida o deshabilitada por Meta.' },
        { re: /100|invalid parameter|invalid phone|wrong number/, txt: 'Número o parámetro inválido: el formato del teléfono es incorrecto o falta un dato requerido.' },
        { re: /1013|phone number.*not.*registered|not a whatsapp/, txt: 'El número no está registrado en WhatsApp.' },
        { re: /470|message failed to send.*re-?engagement/, txt: 'No se pudo reenviar: requiere una plantilla por estar fuera de la ventana de 24 horas.' },
        { re: /80007|throughput/, txt: 'Se superó la capacidad de envío permitida para la cuenta.' },
        { re: /auth|token|oauth|190|expired/, txt: 'Problema de autenticación con Meta (token expirado o inválido). Revisar la configuración de WhatsApp.' },
    ];
    for (const r of rules) if (r.re.test(lower)) return r.txt;
    return `Error reportado por Meta: ${msg}`;
};

// ── REPORTE IA (Agente Data Analyst) ─────────────────────────────────────────
export const getCampaignReport = async (req, res) => {
    try {
        const { id } = req.params;
        const clubId = await resolveClubId(req);

        // 1. Campaña + metadata
        const campR = await db.query(
            `SELECT c.*,t.name as "templateName",t."displayName" as "templateDisplayName"
             FROM "WhatsAppCampaign" c
             LEFT JOIN "WhatsAppTemplate" t ON t.id=c."templateId"
             WHERE c.id=$1 AND c."clubId"=$2 LIMIT 1`,
            [id, clubId]
        );
        if (!campR.rows.length) return res.status(404).json({ error: 'Campaña no encontrada' });
        const camp = campR.rows[0];
        const listLabels = await labelListRefs(campaignListRefs(camp));
        camp.listName = listLabels.length ? listLabels.join(' · ') : null;

        // 2. Logs → embudo (misma lógica que el tracker del frontend)
        const logsR = await db.query(
            `SELECT l.status,l.phone,l."sentAt",l."deliveredAt",l."readAt",l."errorMessage",
                    c.id as "contactId", c.name as "contactName", c."lastName" as "contactLastName", c.country as "contactCountry"
             FROM "WhatsAppMessageLog" l
             LEFT JOIN "WhatsAppContact" c ON c.id=l."contactId"
             WHERE l."campaignId"=$1 ORDER BY l."createdAt" DESC`,
            [id]
        );
        const logs = logsR.rows;
        const total = logs.length;
        const failed = logs.filter(l => l.status === 'failed').length;
        const read = logs.filter(l => l.status === 'read').length;
        const delivered = logs.filter(l => ['delivered', 'read'].includes(l.status)).length;
        const sent = logs.filter(l => ['sent', 'delivered', 'read'].includes(l.status)).length;
        const pct = (n) => total ? Math.round((n / total) * 100) : 0;

        // Tiempo medio de lectura
        const readTimes = logs
            .filter(l => l.status === 'read' && l.sentAt && l.readAt)
            .map(l => (new Date(l.readAt) - new Date(l.sentAt)) / 60000)
            .filter(m => m >= 0 && m < 60 * 24 * 7);
        const avgReadMin = readTimes.length
            ? Math.round(readTimes.reduce((a, b) => a + b, 0) / readTimes.length)
            : null;

        // Errores agrupados y clasificación por país y causa
        const errorCounts = {};
        const errorsByCountry = {};
        const causeCounts = {
            invalid_phone: 0,
            meta_undeliverable: 0,
            meta_policy: 0,
            other: 0,
        };

        for (const l of logs.filter(l => l.status === 'failed')) {
            const key = (l.errorMessage || 'Error de envío (Meta API)').slice(0, 120);
            errorCounts[key] = (errorCounts[key] || 0) + 1;

            const cCode = l.contactCountry || 'UNKNOWN';
            errorsByCountry[cCode] = (errorsByCountry[cCode] || 0) + 1;

            const errLow = (l.errorMessage || '').toLowerCase();
            if (errLow.includes('número inválido') || errLow.includes('no reconocido') || errLow.includes('longitud')) {
                causeCounts.invalid_phone++;
            } else if (errLow.includes('131026') || errLow.includes('undeliverable') || errLow.includes('not a whatsapp')) {
                causeCounts.meta_undeliverable++;
            } else if (errLow.includes('ecosystem') || errLow.includes('experiment') || errLow.includes('24h') || errLow.includes('131049')) {
                causeCounts.meta_policy++;
            } else {
                causeCounts.other++;
            }
        }

        const topErrors = Object.entries(errorCounts)
            .sort((a, b) => b[1] - a[1]).slice(0, 5)
            .map(([msg, count]) => ({ msg, count }));

        const stats = {
            total,
            sent, sentPct: pct(sent),
            delivered, deliveredPct: pct(delivered),
            read, readPct: pct(read),
            failed, failedPct: pct(failed),
            avgReadMin,
            topErrors,
            errorsByCountry,
            causeCounts,
        };

        const statusRank = { read: 0, delivered: 1, sent: 2, received: 3, pending: 4, failed: 9 };
        const recipients = logs
            .map(l => ({
                contactId: l.contactId || null,
                name: l.contactName || null,
                lastName: l.contactLastName || null,
                country: l.contactCountry || null,
                phone: l.phone,
                status: l.status,
                sentAt: l.sentAt,
                deliveredAt: l.deliveredAt,
                readAt: l.readAt,
                errorMessage: l.errorMessage || null,
                errorReason: l.status === 'failed' ? explainWhatsAppError(l.errorMessage) : null,
            }))
            .sort((a, b) => (statusRank[a.status] ?? 5) - (statusRank[b.status] ?? 5));

        // 3. Agente Data Analyst — análisis, conclusiones y recomendaciones
        let analysis = null;
        let analysisError = null;
        try {
            const { routeToModel, getDefaultModel } = await import('../lib/ai-router.js');
            const slug = await getDefaultModel();

            const systemPrompt = `Eres un Agente Data Analyst especializado en marketing conversacional por WhatsApp para clubes Rotarios.
Analizas métricas de campañas (embudo enviados → entregados → leídos → fallidos) y produces un reporte ejecutivo claro, en español, accionable y honesto.
Compara contra benchmarks típicos de WhatsApp Business: entrega ~95-99%, lectura ~45-75%, fallo <5%.
Responde ÚNICAMENTE con un objeto JSON válido (sin markdown, sin texto extra) con esta forma exacta:
{
  "resumen": "2-4 frases con el desempeño general de la campaña",
  "analisis": ["punto de análisis 1", "punto 2", "punto 3"],
  "conclusiones": ["conclusión 1", "conclusión 2"],
  "recomendaciones": ["recomendación accionable 1", "recomendación 2", "recomendación 3", "recomendación 4"]
}
Las RECOMENDACIONES deben estar enfocadas en REFORZAR Y POTENCIAR LA DIFUSIÓN de esta campaña. Prioriza tácticas concretas como:
- Reenviar la campaña a quienes NO leyeron el mensaje (entregados sin leer) y a los pendientes, idealmente cambiando el horario de envío y el copy/asunto.
- Reintentar o depurar los números fallidos (corregir formato, confirmar que tienen WhatsApp, mover a la ventana de plantilla cuando aplique).
- Estrategias de difusión multicanal complementarias: correo electrónico, llamadas/recordatorios personales, redes sociales del club, grupos/comunidades de WhatsApp, mensaje de seguimiento ("¿pudiste ver la información?").
- Segmentar y personalizar (por club, ciudad, rol) y probar variantes A/B del mensaje o de la imagen.
- Definir cadencia de recordatorios (ej. 2do y 3er toque) con tiempos sugeridos según el tiempo medio de lectura.
Cada recomendación debe ser una acción específica y ejecutable (no genérica), apoyada en los números reales de esta campaña.
Sé concreto, usa los números reales, no inventes datos que no estén en el contexto.
Escribe TEXTO PLANO: no uses markdown ni asteriscos (*, **), ni guiones bajos, ni viñetas dentro de los textos.`;

            const userPrompt = `Analiza esta campaña de WhatsApp:
- Nombre: ${camp.name}
- Lista/segmento: ${camp.listName || 'N/D'}
- Plantilla: ${camp.templateDisplayName || camp.templateName || 'N/D'}
- Fecha de envío: ${camp.sentAt ? new Date(camp.sentAt).toLocaleString('es-CO') : 'N/D'}

Métricas (embudo):
- Total destinatarios: ${total}
- Enviados: ${sent} (${pct(sent)}%)
- Entregados: ${delivered} (${pct(delivered)}%)
- Leídos: ${read} (${pct(read)}%)
- Entregados SIN leer (candidatos a reenvío/recordatorio): ${Math.max(delivered - read, 0)}
- No enviados / pendientes: ${Math.max(total - sent, 0)}
- Fallidos (candidatos a depurar y reintentar): ${failed} (${pct(failed)}%)
- Tiempo medio de lectura: ${avgReadMin != null ? avgReadMin + ' min' : 'N/D'}
${topErrors.length ? '- Principales errores:\n' + topErrors.map(e => `  · ${e.msg} (${e.count})`).join('\n') : '- Sin errores registrados'}

Devuelve el JSON del reporte.`;

            const raw = await routeToModel(slug, systemPrompt, userPrompt);
            const cleaned = String(raw).replace(/```json/gi, '').replace(/```/g, '').trim();
            const start = cleaned.indexOf('{');
            const end = cleaned.lastIndexOf('}');
            if (start !== -1 && end !== -1) {
                analysis = JSON.parse(cleaned.slice(start, end + 1));
                // Limpiar markdown que a veces devuelve el modelo (**negrita**, *cursiva*, etc.)
                const stripMd = (t) => (t || '').toString()
                    .replace(/\*\*(.*?)\*\*/g, '$1')   // **negrita**
                    .replace(/__(.*?)__/g, '$1')        // __negrita__
                    .replace(/(^|\s)\*(\S.*?\S)\*/g, '$1$2') // *cursiva*
                    .replace(/`([^`]*)`/g, '$1')        // `code`
                    .replace(/^\s*[-*•]\s+/, '')        // viñetas iniciales
                    .trim();
                const cleanArr = (a) => Array.isArray(a) ? a.map(stripMd).filter(Boolean) : a;
                if (analysis && typeof analysis === 'object') {
                    if (analysis.resumen) analysis.resumen = stripMd(analysis.resumen);
                    analysis.analisis = cleanArr(analysis.analisis);
                    analysis.conclusiones = cleanArr(analysis.conclusiones);
                    analysis.recomendaciones = cleanArr(analysis.recomendaciones);
                }
            } else {
                throw new Error('Respuesta del modelo sin JSON');
            }
        } catch (e) {
            console.error('WA getCampaignReport AI:', e.message);
            analysisError = e.message;
        }

        res.json({
            campaign: {
                id: camp.id,
                name: camp.name,
                description: camp.description,
                listName: camp.listName,
                templateName: camp.templateDisplayName || camp.templateName,
                sentAt: camp.sentAt,
                status: camp.status,
            },
            stats,
            recipients,
            analysis,
            analysisError,
            generatedAt: new Date().toISOString(),
        });
    } catch (err) {
        console.error('WA getCampaignReport:', err);
        res.status(500).json({ error: err.message });
    }
};

// ── ANALYTICS ────────────────────────────────────────────────────────────────

export const getAnalytics = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const [contacts, campaigns, messages] = await Promise.all([
            db.query(`SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE status IN ('active', 'subscribed')) as active, COUNT(*) FILTER (WHERE status='opted_out') as "optedOut" FROM "WhatsAppContact" WHERE "clubId"=$1`, [clubId]),
            db.query(`SELECT COUNT(*) as total, SUM(sent)::int as sent, SUM(delivered)::int as delivered, SUM(read)::int as "readCount", SUM(failed)::int as failed FROM "WhatsAppCampaign" WHERE "clubId"=$1 AND status='sent'`, [clubId]),
            db.query(`SELECT COUNT(*) FILTER (WHERE status='sent') as sent, COUNT(*) FILTER (WHERE status='delivered') as delivered, COUNT(*) FILTER (WHERE status='read') as "readCount", COUNT(*) FILTER (WHERE status='failed') as failed FROM "WhatsAppMessageLog" WHERE "clubId"=$1`, [clubId]),
        ]);
        res.json({ contacts: contacts.rows[0], campaigns: campaigns.rows[0], messages: messages.rows[0] });
    } catch (err) {
        console.error('WA getAnalytics:', err);
        res.status(500).json({ error: err.message });
    }
};

// ── WEBHOOK ──────────────────────────────────────────────────────────────────

export const verifyWebhook = async (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode !== 'subscribe' || !token) return res.sendStatus(403);

    // 1. Check env var
    if (process.env.WA_VERIFY_TOKEN && token === process.env.WA_VERIFY_TOKEN)
        return res.status(200).send(challenge);

    // 2. Check stored configs in DB
    try {
        const r = await db.query(`SELECT id FROM "WhatsAppConfig" WHERE "verifyToken"=$1 LIMIT 1`, [token]);
        if (r.rows.length) return res.status(200).send(challenge);
        // Y el de cada línea conectada (v4.1285): «Dirigir el webhook a esta
        // plataforma» suscribe una cuenta con su propio `verify_token`, y Meta
        // lo comprueba con este GET antes de aceptar el override.
        const c = await db.query(`SELECT id FROM "WhatsAppConnection" WHERE "verifyToken"=$1 LIMIT 1`, [token]).catch(() => ({ rows: [] }));
        if (c.rows.length) return res.status(200).send(challenge);
    } catch (err) {
        // Table may not exist yet — try fallback
        console.error('Webhook verify DB check:', err.message);
    }

    // 3. Fallback: accept any non-empty token if no config exists yet (first setup)
    try {
        const r = await db.query(`SELECT COUNT(*) as cnt FROM "WhatsAppConfig"`);
        if (parseInt(r.rows[0]?.cnt || '0') === 0) {
            // No configs yet — accept the token so Meta can verify during initial setup
            console.log('[WA-CRM] No configs yet, accepting webhook verify token for initial setup');
            return res.status(200).send(challenge);
        }
    } catch (err) {
        // Table doesn't exist — also accept for initial setup
        console.log('[WA-CRM] WhatsAppConfig table not ready, accepting webhook verify');
        return res.status(200).send(challenge);
    }

    res.sendStatus(403);
};

export const handleWebhook = async (req, res) => {
    // Procesamos ANTES de responder 200 para que la automatización (LLM + envío)
    // se complete de forma fiable en serverless. Meta reintenta si tardamos, y
    // la idempotencia por `messageId` (índice ÚNICO de la traza, v4.1285) hace
    // que un reintento no procese ni responda dos veces. Lo que una invocación
    // no llegue a terminar lo retoma el cron (`retryStuckInbound`).
    //
    // Todo lo que entra se PERSISTE antes de procesarlo (v4.702). Hasta v4.701
    // el único rastro eran `console.warn`/`console.error`, efímeros en Vercel:
    // cuando el módulo dejó de reflejar entregas no había forma de saber si Meta
    // había mandado los eventos, si habían llegado o si los habíamos descartado.
    // Sin ese registro la pregunta no tiene respuesta, y por eso se guarda ANTES
    // —no después— de intentar nada.
    const startedAt = Date.now();
    const body = req.body || {};
    let auditId = null;
    const resolutions = [];
    let outcome = 'ok';
    let failure = null;
    let clubId = null;

    try {
        const signatureValid = verifySignature(req.rawBody, req.headers['x-hub-signature-256']);
        const signature = signatureValid === true ? 'valida' : signatureValid === false ? 'invalida' : 'sin_comprobar';
        auditId = await openWebhookEvent({ body, headers: req.headers, signatureValid });

        if (body.object !== 'whatsapp_business_account') { resolutions.push('objeto_ajeno'); outcome = 'skipped'; return; }

        // ⚠️ TODAS las entradas y TODOS los cambios (v4.1285). Hasta v4.1284 se
        // leía `entry[0].changes[0]` y nada más: Meta puede agrupar varias
        // cuentas y varios cambios en una sola entrega, y con dos líneas en la
        // misma App un mensaje de la Feria que viniera detrás de los estados
        // del Distrito se perdía sin rastro.
        const { flattenWebhook } = await import('../lib/whatsappInbound.js');
        const items = flattenWebhook(body);
        if (!items.length) { resolutions.push('sin_cambios'); outcome = 'skipped'; return; }

        const { resolveForInbound, openToken, markInbound } =
            await import('../lib/whatsappConnectionStore.js');
        const routeCache = new Map();

        for (const item of items) {
            const changes = item.value;
            const phoneNumberId = item.phoneNumberId;
            const wabaId = item.wabaId;

            // Cambios de la CUENTA (plantillas aprobadas, calidad, etc.) no
            // traen número: no son mensajes ni estados y no se encaminan.
            if (!changes.messages && !changes.statuses) {
                resolutions.push(`campo ${item.field} sin mensajes ni estados`);
                continue;
            }

            // ═══════════════════════════════════════════════════════════════
            // EL ROUTER (v4.992, multi-WABA).
            // ═══════════════════════════════════════════════════════════════
            //
            // La resolución termina en una CONEXIÓN —con su credencial y su
            // agente— en vez de terminar en un `clubId`. Sale del número
            // empresarial RECEPTOR (`phone_number_id`), con respaldo por la
            // cuenta (`waba_id`) cuando alguien migra el número en el panel de
            // Meta. **Nunca del número de quien escribe**: eso pondría los
            // mensajes de una persona en la organización de la que resultara
            // ser cliente.
            //
            // `resolveForInbound` incluye la MIGRACIÓN PEREZOSA desde
            // `WhatsAppConfig`, así que no hay ninguna ventana en la que la
            // línea no exista en ninguna de las dos tablas.
            const key = `${phoneNumberId || ''}|${wabaId || ''}`;
            let route = routeCache.get(key);
            if (!route) {
                const resolved = await resolveForInbound({ phoneNumberId, wabaId });
                route = { connection: resolved.connection || null, resolution: null };
                if (route.connection) {
                    let r = resolved.resolvedBy;
                    if (resolved.migrated) r += '; conexión creada desde WhatsAppConfig (migración perezosa)';
                    if (resolved.resolvedBy === 'waba_id') {
                        // Se anota en la bitácora, no sólo en la consola: es la
                        // señal de que hay un `phoneNumberId` guardado que ya no
                        // corresponde, y es lo único que lo destapa.
                        r += `; ${resolved.reason}`;
                        console.warn(`[WA-CRM] ${resolved.reason}`);
                    }
                    if (resolved.ambiguous > 1) {
                        r += `; ${resolved.ambiguous} conexiones coincidían y se eligió «${route.connection.displayName}»`;
                    }
                    route.resolution = r;
                    // El token de la LÍNEA, para descargar el multimedia entrante.
                    route.token = openToken(route.connection.accessTokenEnc).token;
                    await markInbound(route.connection.id);
                }
                routeCache.set(key, route);
            }

            const connection = route.connection;
            if (!connection) {
                await reportUnrouted({ phoneNumberId, wabaId, changes, signature, auditId });
                resolutions.push('unknown_phone_number_id');
                outcome = 'skipped';
                continue;
            }
            const lineClubId = connection.clubId;
            clubId = clubId || lineClubId;
            if (route.resolution && !resolutions.includes(route.resolution)) resolutions.push(route.resolution);

            if (changes.messages) {
                await handleInboundMessages({
                    changes, connection, clubId: lineClubId, clubToken: route.token,
                    phoneNumberId, wabaId, signature, auditId,
                });
            }

            if (changes.statuses) {
                const unmatched = await handleStatuses({ changes, connectionId: connection.id });
                if (unmatched) {
                    outcome = 'partial';
                    resolutions.push(`${unmatched} de ${changes.statuses.length} estados sin envío registrado`);
                }
            }
        }
    } catch (err) {
        outcome = 'error';
        failure = err;
        console.error('WA webhook error:', err);
    } finally {
        // Responder 200 exactamente una vez (Meta sólo necesita el ACK).
        if (!res.headersSent) res.sendStatus(200);
        // Cerrar la bitácora va DESPUÉS del 200: es registro nuestro, no puede
        // sumar latencia al acuse que Meta espera.
        await closeWebhookEvent(auditId, {
            clubId, resolution: resolutions.join('; ') || null, outcome, error: failure,
            durationMs: Date.now() - startedAt,
        });
    }
};

/**
 * Un cambio cuyo número no corresponde a ninguna línea.
 *
 * Un webhook que no se puede encaminar es la avería que deja el módulo mudo
 * sin dar la cara: los envíos salen, Meta confirma la entrega y acá no se
 * anota nada. Se avisa, queda la fila con el payload y —desde v4.1285— cada
 * mensaje queda además con su traza `failed`, para que aparezca en el reporte.
 */
async function reportUnrouted({ phoneNumberId, wabaId, changes, signature, auditId }) {
    console.warn(`[WA-CRM] Webhook received for unknown phoneNumberId: ${phoneNumberId} (waba=${wabaId})`);
    if (changes.messages) {
        try {
            const { claimInbound, finishTrace } = await import('../lib/whatsappInboundStore.js');
            for (const msg of changes.messages) {
                const { trace } = await claimInbound({
                    messageId: msg.id, wabaId, phoneNumberId, waId: msg.from,
                    phone: msg.from ? `+${String(msg.from).replace(/^\+/, '')}` : null,
                    messageType: msg.type || 'text', text: msg.text?.body || '', signature,
                    webhookEventId: auditId,
                });
                await finishTrace(trace, {
                    outcome: 'failed', reason: 'error_interno',
                    detail: `Ninguna línea conectada tiene el número ${phoneNumberId || 'sin identificar'} (cuenta ${wabaId || 'sin identificar'}). El mensaje no se pudo atribuir a ninguna organización.`,
                });
            }
        } catch (_) { /* la traza no puede tumbar el webhook */ }
    }
    try {
        const [{ raiseAlert }, { resolvePlatformClubId }] = await Promise.all([
            import('../lib/crmAlerts.js'),
            import('../lib/crmTenant.js'),
        ]);
        const platformClubId = await resolvePlatformClubId();
        if (platformClubId) {
            await raiseAlert({
                clubId: platformClubId,
                type: 'webhook_unrouted',
                title: 'Llegó un webhook de WhatsApp que no corresponde a ningún sitio',
                detail: `Meta mandó un evento desde el número ${phoneNumberId || 'sin identificar'} (cuenta ${wabaId || 'sin identificar'}) y ninguna cuenta de WhatsApp conectada coincide. Mientras siga así, ni los mensajes entrantes ni los estados de entrega de esa línea se registran. Revisar el ID del número en Configuración → WhatsApp → Cuentas conectadas, o agregar la cuenta que falta: el identificador exacto está en la bitácora del webhook.`,
                dedupeKey: `webhook_unrouted:${phoneNumberId || wabaId || 'na'}:${new Date().toISOString().slice(0, 10)}`,
            });
        }
    } catch (alertErr) {
        console.error('[WA-CRM] No se pudo levantar la alerta de webhook sin encaminar:', alertErr.message);
    }
}

/** Los mensajes entrantes de un cambio ya encaminado a su línea. */
export async function handleInboundMessages({ changes, connection, clubId, clubToken, phoneNumberId, wabaId, signature, auditId }) {
    const connectionId = connection.id;
    const { claimInbound, updateTrace, finishTrace } = await import('../lib/whatsappInboundStore.js');

    for (const msg of changes.messages) {
        const from = String(msg.from || ''); // sender phone number (wa_id) o JID @lid
        const normalizedPhone = from.includes('@') ? from : (from.startsWith('+') ? from : `+${from}`);
        const messageId = msg.id;
        const timestamp = msg.timestamp ? new Date(parseInt(msg.timestamp) * 1000) : new Date();
        const msgType = msg.type || 'text';
        const profileName = (changes.contacts || []).find((c) => c.wa_id === msg.from)?.profile?.name
            || changes.contacts?.[0]?.profile?.name || null;

        // ── IDEMPOTENCIA (v4.1285) ───────────────────────────────────────
        //
        // Se RECLAMA el mensaje con un INSERT contra el índice único de
        // `messageId`. Antes era un SELECT y después un INSERT con
        // `ON CONFLICT DO NOTHING` sobre una tabla SIN índice único en
        // `messageId`: dos entregas simultáneas del mismo mensaje pasaban las
        // dos el SELECT y las dos respondían.
        const { trace, duplicate } = await claimInbound({
            messageId, wabaId, phoneNumberId, phone: normalizedPhone, waId: from,
            contactName: profileName, messageType: msgType,
            text: msg.text?.body || msg.button?.text || msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || '',
            signature, webhookEventId: auditId, receivedAt: timestamp,
        });
        if (duplicate) {
            console.log(`[WA-Auto] Mensaje ${messageId} ya reclamado (reintento de Meta), se omite.`);
            continue;
        }
        await updateTrace(trace, { stage: 'validated' });
        await updateTrace(trace, { stage: 'line_identified', clubId, connectionId });

        // Respaldo de la deduplicación de siempre, por si la traza no está
        // disponible (su tabla no se pudo crear): no se responde dos veces.
        if (!trace && messageId) {
            const dup = await db.query(
                `SELECT 1 FROM "WhatsAppMessageLog" WHERE "messageId"=$1 AND direction='incoming' LIMIT 1`,
                [messageId]
            );
            if (dup.rows.length) {
                console.log(`[WA-Auto] Mensaje ${messageId} ya procesado, se omite.`);
                continue;
            }
        }

        // Find or create contact
        let contactId = null;
        let contactName = profileName || normalizedPhone;

        const contactR = await db.query(
            `SELECT id, "profilePictureUrl", "name" FROM "WhatsAppContact" WHERE "clubId"=$1 AND phone=$2 LIMIT 1`,
            [clubId, normalizedPhone]
        );

        if (contactR.rows.length) {
            contactId = contactR.rows[0].id;
            contactName = contactR.rows[0].name;
            // If no picture, try sync
            if (!contactR.rows[0].profilePictureUrl) {
                await trySyncContactPhoto(contactId, normalizedPhone, contactName, clubId);
            }
        } else {
            // Auto-create
            try {
                const newContactId = crypto.randomUUID();
                const r = await db.query(
                    `INSERT INTO "WhatsAppContact" (id, "clubId", name, phone, source, "createdAt", "updatedAt")
                     VALUES ($1, $2, $3, $4, 'whatsapp', NOW(), NOW()) RETURNING id`,
                    [newContactId, clubId, contactName, normalizedPhone]
                );
                contactId = r.rows[0].id;
                await trySyncContactPhoto(contactId, normalizedPhone, contactName, clubId);
            } catch (e) {
                // Race condition or other error
                const retryR = await db.query(`SELECT id FROM "WhatsAppContact" WHERE "clubId"=$1 AND phone=$2 LIMIT 1`, [clubId, normalizedPhone]);
                contactId = retryR.rows[0]?.id;
            }
        }

        if (!contactId) {
            // Era un `continue` mudo: el mensaje se perdía sin rastro.
            await finishTrace(trace, { outcome: 'failed', reason: 'error_interno', detail: 'No se pudo crear ni encontrar la ficha del contacto.' });
            continue;
        }
        await updateTrace(trace, { contactId, contactName });

        // Extract message text based on type
        let bodyText = '';

        if (msgType === 'text') {
            bodyText = msg.text?.body || '';
        } else if (['image', 'video', 'audio', 'document'].includes(msgType)) {
            let mediaObj = msg[msgType];
            let mediaUrl = null;
            if (mediaObj && mediaObj.id && clubToken) {
                let ext = msgType === 'image' ? 'jpg' : msgType === 'video' ? 'mp4' : msgType === 'audio' ? 'ogg' : 'pdf';
                let mime = mediaObj.mime_type || (msgType === 'image' ? 'image/jpeg' : msgType === 'video' ? 'video/mp4' : 'application/pdf');
                if (msgType === 'document' && mediaObj.filename) {
                    const parsedExt = mediaObj.filename.split('.').pop();
                    if (parsedExt) ext = parsedExt;
                }
                mediaUrl = await syncMetaMediaToS3(mediaObj.id, clubToken, clubId, ext, 'wa-media-in', mime);
            }
            const caption = mediaObj?.caption || (msgType === 'document' ? mediaObj?.filename : '');
            if (mediaUrl) {
                bodyText = `[MEDIA|${msgType}|${mediaUrl}] ${caption}`.trim();
            } else {
                bodyText = caption ? `[${msgType.toUpperCase()}] ${caption}` : `[${msgType.toUpperCase()} adjunto]`;
            }
        } else if (msgType === 'sticker') {
            bodyText = '[Sticker]';
        } else if (msgType === 'location') {
            bodyText = `[Ubicación: ${msg.location?.latitude}, ${msg.location?.longitude}]`;
        } else if (msgType === 'contacts') {
            bodyText = '[Contacto compartido]';
        } else if (msgType === 'reaction') {
            bodyText = `[Reacción: ${msg.reaction?.emoji || ''}]`;
        } else if (msgType === 'button') {
            bodyText = msg.button?.text || '[Botón]';
        } else if (msgType === 'interactive') {
            bodyText = msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || '[Interactivo]';
        } else {
            bodyText = `[${msgType}]`;
        }

        // Save incoming message
        const incLogId = crypto.randomUUID();
        const incRes = await db.query(
            `INSERT INTO "WhatsAppMessageLog" (id, "clubId","contactId",phone,"messageId","bodyText",direction,status,"connectionId","sentAt","createdAt","updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,'incoming','received',$8,$7,$7,NOW())
             ON CONFLICT DO NOTHING
             RETURNING id`,
            [incLogId, clubId, contactId, normalizedPhone, messageId, bodyText, timestamp, connectionId]
        );
        await updateTrace(trace, { stage: 'stored', messageText: bodyText });

        // El CANAL: por qué línea alcanzamos a esta persona, sin duplicar su
        // ficha. `WhatsAppContact` tiene `@@unique([phone, clubId])`, así que
        // la ficha es una y lo que se guarda por línea es esto.
        if (connectionId && contactId) {
            const { touchContactChannel } = await import('../lib/whatsappConnectionStore.js');
            await touchContactChannel({
                contactId, clubId, connectionId,
                address: normalizedPhone, inboundAt: timestamp,
            });
        }

        const isNewMessage = incRes.rows.length > 0;

        // Última interacción del contacto (v4.695). Se guarda en columna porque
        // la segmentación del motor la pregunta en cada evaluación. También es
        // la señal de "respondió" que usan las condiciones de los recorridos.
        if (isNewMessage && contactId) {
            await db.query(
                `UPDATE "WhatsAppContact" SET "lastInboundAt"=$1,"updatedAt"=NOW() WHERE id=$2`,
                [timestamp, contactId]
            ).catch(() => {});
        }

        if (!isNewMessage) {
            await finishTrace(trace, { outcome: 'skipped', reason: 'error_interno', detail: 'El mensaje ya estaba guardado (reintento de Meta): no se responde dos veces.' });
            continue;
        }

        // Bandeja → agente → Meta, con la traza de cada etapa (v4.1285).
        const { processInbound } = await import('../services/whatsappInboundProcessor.js');
        await processInbound({
            trace, clubId, contactId, connection,
            phone: normalizedPhone, contactName,
            bodyText, msgType, timestamp, signature,
        });
    }
}

/** Los estados de entrega de un cambio ya encaminado. Devuelve los que no casaron. */
async function handleStatuses({ changes, connectionId }) {
    let unmatched = 0;
    const { recordReplyStatus } = await import('../lib/whatsappInboundStore.js');
    for (const s of changes.statuses) {
        const ts = s.timestamp ? new Date(parseInt(s.timestamp) * 1000) : new Date();
        const status = { sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed' }[s.status] || s.status;
        // ⚠️ ACOTADO POR LÍNEA. Hasta v4.991 era `WHERE "messageId"=$1 LIMIT 1`
        // sin acotar por cuenta, y ese índice NO es único: una colisión de
        // `messageId` entre dos WABAs es improbable, pero el LIMIT 1 la
        // resolvería EN SILENCIO y hacia el lado equivocado. El OR conserva las
        // filas anteriores a multi-cuenta, que tienen la columna nula.
        const logR = await db.query(
            `SELECT id,"campaignId","contactId" FROM "WhatsAppMessageLog"
             WHERE "messageId"=$1 AND ("connectionId"=$2 OR "connectionId" IS NULL)
             ORDER BY ("connectionId" IS NOT NULL) DESC LIMIT 1`,
            [s.id, connectionId]
        );

        const errorCode = s.errors?.[0]?.code || null;
        const errorMsg = s.errors?.[0]?.error_data?.details || s.errors?.[0]?.title || s.errors?.[0]?.message || null;

        // ¿Es el estado de una RESPUESTA AUTOMÁTICA? Cierra su traza: «Meta
        // aceptó» no es «el usuario lo recibió» (v4.1285).
        await recordReplyStatus({ messageId: s.id, status, at: ts, errorCode, errorMessage: errorMsg });

        if (!logR.rows.length) {
            // El estado llegó pero no tenemos el envío. Antes era un `continue`
            // mudo, y es justo el caso en que la campaña queda en «0
            // entregados» pareciendo un fallo de entrega.
            unmatched++;
            console.warn(`[WA Webhook] Estado '${s.status}' de ${s.id} sin envío registrado.`);
            continue;
        }
        const log = logR.rows[0];
        const tsField = `"${status}At"`;

        if (status === 'failed' && (errorCode || errorMsg)) {
            await db.query(
                `UPDATE "WhatsAppMessageLog" SET status='failed',"failedAt"=$1,"errorCode"=$2,"errorMessage"=$3,"updatedAt"=NOW() WHERE id=$4`,
                [ts, String(errorCode), errorMsg, log.id]
            );
            console.error(`[WA Webhook] Message failed: ${s.id} - Code: ${errorCode} - ${errorMsg}`);
        } else if (['sent', 'delivered', 'read', 'failed'].includes(status)) {
            // Por `id` y no por `messageId`: la fila ya se resolvió arriba
            // acotada por línea. Y sólo los cuatro estados que tienen columna
            // de fecha: interpolar uno desconocido rompía la sentencia.
            await db.query(`UPDATE "WhatsAppMessageLog" SET status=$1,${tsField}=$2,"updatedAt"=NOW() WHERE id=$3`, [status, ts, log.id]);
        }

        if (log.campaignId && ['delivered', 'read', 'failed'].includes(status)) {
            const cf = status === 'read' ? '"read"' : status;
            await db.query(`UPDATE "WhatsAppCampaign" SET ${cf}=${cf}+1,"updatedAt"=NOW() WHERE id=$1`, [log.campaignId]).catch(() => {});
        }
        if (log.contactId && ['delivered', 'read', 'failed'].includes(status)) {
            const fm = { delivered: '"totalDelivered"', read: '"totalRead"', failed: '"totalFailed"' };
            await db.query(`UPDATE "WhatsAppContact" SET ${fm[status]}=${fm[status]}+1,"updatedAt"=NOW() WHERE id=$1`, [log.contactId]).catch(() => {});
        }
    }
    return unmatched;
}

// ── Custom Fields CRUD ──────────────────────────────────────────────────────

let _cfTableReady = false;
async function ensureCustomFieldTable() {
    if (_cfTableReady) return;
    try {
        await db.query(`
            CREATE TABLE IF NOT EXISTS "WhatsAppCustomField" (
                id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
                "clubId" TEXT NOT NULL REFERENCES "Club"(id) ON DELETE CASCADE,
                label VARCHAR(100) NOT NULL,
                key VARCHAR(100) NOT NULL,
                type VARCHAR(30) NOT NULL DEFAULT 'text',
                required BOOLEAN NOT NULL DEFAULT FALSE,
                "sortOrder" INT NOT NULL DEFAULT 0,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                UNIQUE("clubId", key)
            );
        `);
        _cfTableReady = true;
    } catch (e) {
        console.error('ensureCustomFieldTable:', e.message);
    }
}

export const getCustomFields = async (req, res) => {
    try {
        await ensureCustomFieldTable();
        const clubId = await resolveClubId(req);
        const r = await db.query(
            `SELECT * FROM "WhatsAppCustomField" WHERE "clubId"=$1 ORDER BY "sortOrder" ASC, "createdAt" ASC`,
            [clubId]
        );
        res.json({ fields: r.rows });
    } catch (err) {
        console.error('WA getCustomFields:', err);
        res.status(500).json({ error: err.message });
    }
};

export const createCustomField = async (req, res) => {
    try {
        await ensureCustomFieldTable();
        const clubId = await resolveClubId(req, true);
        const { label, type = 'text', required = false } = req.body;
        if (!label) return res.status(400).json({ error: 'label es requerido' });
        // Generate key from label
        const key = label.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
        if (!key) return res.status(400).json({ error: 'El nombre del campo no es válido' });
        // Get max sortOrder
        const maxR = await db.query(`SELECT COALESCE(MAX("sortOrder"),0)+1 as next FROM "WhatsAppCustomField" WHERE "clubId"=$1`, [clubId]);
        const fieldId = crypto.randomUUID();
        const r = await db.query(
            `INSERT INTO "WhatsAppCustomField" (id,"clubId", label, key, type, required, "sortOrder","createdAt","updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW()) RETURNING *`,
            [fieldId, clubId, label, key, type, required, maxR.rows[0].next]
        );
        res.status(201).json(r.rows[0]);
    } catch (err) {
        if (err.code === '23505') return res.status(409).json({ error: 'Ya existe un campo con ese nombre' });
        console.error('WA createCustomField:', err);
        res.status(500).json({ error: err.message });
    }
};

export const deleteCustomField = async (req, res) => {
    try {
        await ensureCustomFieldTable();
        const clubId = await resolveClubId(req);
        await db.query(`DELETE FROM "WhatsAppCustomField" WHERE id=$1 AND "clubId"=$2`, [req.params.id, clubId]);
        res.json({ success: true });
    } catch (err) {
        console.error('WA deleteCustomField:', err);
        res.status(500).json({ error: err.message });
    }
};
