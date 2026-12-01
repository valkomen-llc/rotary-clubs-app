/**
 * Social Publishing — Phase 2 service.
 *
 * Helpers that post an image + caption to a connected social account via the
 * platform's official API. Each helper returns
 *   { ok: true, externalId, externalUrl?, raw }   on success, or
 *   { ok: false, error }                          on failure.
 *
 * Currently supported:
 *   - Facebook Page (single photo)         → POST /{page-id}/photos
 *   - Instagram Business (single image)    → 2-step container + publish
 *
 * Both Meta surfaces share the same Graph API host and use the same Page
 * Access Token (Instagram inherits the linked Page's token).
 */

import crypto from 'crypto';

const GRAPH_VERSION = 'v18.0';
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;
// v4.405: chain de endpoints (cada uno con o sin /me en vez de user-id) a
// intentar para IG-direct publishing. Meta cambió cosas y los docs no son
// definitivos. Cada intento incluye appsecret_proof.
//
//   useMePath=true → endpoint /me/media (autenticado por token, sin user-id)
//   useMePath=false → endpoint /{user-id}/media (clásico)
const IG_PUBLISH_ATTEMPTS_DIRECT = [
    { base: 'https://graph.instagram.com/v23.0', useMePath: false },
    { base: 'https://graph.instagram.com/v23.0', useMePath: true },
    { base: 'https://graph.instagram.com',       useMePath: false }, // sin versión
    { base: 'https://graph.facebook.com/v23.0',  useMePath: false },
    { base: 'https://graph.facebook.com/v18.0',  useMePath: false }
];

// HMAC-SHA256 del access_token con el app_secret. Algunos endpoints Meta
// lo requieren para autenticar la app además del usuario. Sin este param,
// puede devolver "Invalid OAuth access token - Cannot parse access token"
// como error genérico.
const buildAppsecretProof = (accessToken, appSecret) => {
    if (!accessToken || !appSecret) return null;
    return crypto.createHmac('sha256', appSecret).update(accessToken).digest('hex');
};

// v4.864 — El error de Meta se lee ENTERO, no sólo su mensaje. `code` y
// `error_subcode` son lo que permite distinguir un límite de un permiso y de un
// bloqueo por política, y de esa distinción depende si la cola reintenta, pausa
// la campaña o se detiene. Convertirlo en "no se pudo publicar" deja a quien
// corrige sin saber cuál de las tres cosas pasó — la regla que el CRM ya
// aprendió con metaCode / metaDetails.
const readMetaError = (resp, data) => ({
    ok: false,
    error: data?.error?.message || `HTTP ${resp?.status ?? '???'}`,
    code: data?.error?.code ?? null,
    subcode: data?.error?.error_subcode ?? null,
    httpStatus: resp?.status ?? null,
    fbtrace: data?.error?.fbtrace_id || null,
    raw: data,
});

// Compose the final caption from the AI-generated breakdown. Same shape we get
// from gpt-4o: { copy, hashtags, cta }. Empty pieces are skipped so we don't
// emit stray blank lines.
const composeCaption = (block) => {
    if (!block) return '';
    return [block.copy, block.hashtags, block.cta]
        .map(s => (s || '').trim())
        .filter(Boolean)
        .join('\n\n');
};

// Facebook: single-photo post to a Page. Caption goes in the `caption` field.
const publishToFacebookPage = async ({ pageId, pageAccessToken, imageUrl, caption }) => {
    const url = `${GRAPH_BASE}/${pageId}/photos`;
    const params = new URLSearchParams({
        url: imageUrl,
        caption: caption || '',
        access_token: pageAccessToken
    });
    const resp = await fetch(url, { method: 'POST', body: params });
    const data = await resp.json();
    if (!resp.ok || data.error) return readMetaError(resp, data);
    return {
        ok: true,
        externalId: data.id || data.post_id || null,
        externalUrl: data.id ? `https://www.facebook.com/${data.id}` : null,
        raw: data
    };
};

// Helper: intenta crear el container con una config específica. Devuelve
// { ok, creationId, error, base, useMePath }.
const tryCreateIgContainer = async ({ base, useMePath, igUserId, accessToken, imageUrl, caption, appsecretProof }) => {
    const params = new URLSearchParams({
        image_url: imageUrl,
        caption: caption || '',
        access_token: accessToken
    });
    if (appsecretProof) params.set('appsecret_proof', appsecretProof);
    const pathId = useMePath ? 'me' : igUserId;
    const resp = await fetch(`${base}/${pathId}/media`, {
        method: 'POST',
        body: params
    });
    const data = await resp.json();
    if (!resp.ok || data.error || !data.id) {
        return { ok: false, error: data.error?.message || `HTTP ${resp.status}`, base, useMePath };
    }
    return { ok: true, creationId: data.id, base, useMePath };
};

// Instagram: 2-step container creation then publish, with a short polling loop
// in between because the container may need a moment for Meta to fetch the URL.
// v4.404: chain de endpoints + appsecret_proof. Para IG-direct probamos varios
// hosts/versiones porque Meta cambió cosas y los docs están desactualizados.
const publishToInstagramBusiness = async ({ igUserId, pageAccessToken, imageUrl, caption, useInstagramGraph = false }) => {
    const appSecret = process.env.INSTAGRAM_APP_SECRET || process.env.META_APP_SECRET || process.env.FB_APP_SECRET;
    const proof = useInstagramGraph ? buildAppsecretProof(pageAccessToken, appSecret) : null;
    if (useInstagramGraph && !proof) {
        console.warn('[publish] IG → no se generó appsecret_proof (faltan env vars de app secret)');
    }

    // Step 1: create container. Para IG-direct, probamos múltiples configs en orden.
    const attemptsToTry = useInstagramGraph
        ? IG_PUBLISH_ATTEMPTS_DIRECT
        : [{ base: GRAPH_BASE, useMePath: false }];
    let lastError = null;
    let successResult = null;
    for (const attempt of attemptsToTry) {
        const pathId = attempt.useMePath ? 'me' : igUserId;
        console.log(`[publish] IG → intento ${attempt.base}/${pathId}/media (proof=${!!proof})`);
        const r = await tryCreateIgContainer({ ...attempt, igUserId, accessToken: pageAccessToken, imageUrl, caption, appsecretProof: proof });
        if (r.ok) {
            console.log(`[publish] IG → container creado OK @ ${r.base}/${r.useMePath ? 'me' : igUserId}, creationId=${r.creationId}`);
            successResult = r;
            break;
        }
        console.warn(`[publish] IG → falló @ ${attempt.base}/${pathId}: ${r.error}`);
        lastError = r.error;
    }
    if (!successResult) {
        return { ok: false, error: `Container falló en todos los hosts (${attemptsToTry.length} intentos). Último: ${lastError}` };
    }
    const { base, creationId, useMePath: successUseMePath } = successResult;
    const successPathId = successUseMePath ? 'me' : igUserId;

    // Step 2: poll for FINISHED state. Most single-image containers settle in
    // 1-5s; cap at 25s to keep within Vercel's function limits.
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
        const statusUrl = `${base}/${creationId}?fields=status_code,status&access_token=${encodeURIComponent(pageAccessToken)}` +
            (proof ? `&appsecret_proof=${proof}` : '');
        const statusResp = await fetch(statusUrl);
        const statusData = await statusResp.json();
        const code = statusData.status_code;
        if (code === 'FINISHED') break;
        if (code === 'ERROR' || code === 'EXPIRED') {
            return { ok: false, error: `Container status ${code}: ${statusData.status || ''}` };
        }
        // IN_PROGRESS / PUBLISHED — keep waiting
        await new Promise(r => setTimeout(r, 2000));
    }

    // Step 3: publish.
    const publishParams = new URLSearchParams({
        creation_id: creationId,
        access_token: pageAccessToken
    });
    if (proof) publishParams.set('appsecret_proof', proof);
    const publishResp = await fetch(`${base}/${successPathId}/media_publish`, {
        method: 'POST',
        body: publishParams
    });
    const publishData = await publishResp.json();
    if (!publishResp.ok || publishData.error || !publishData.id) {
        return { ok: false, error: publishData.error?.message || `Publish falló: HTTP ${publishResp.status}` };
    }
    return {
        ok: true,
        externalId: publishData.id,
        externalUrl: null, // IG doesn't expose a canonical URL via API; permalink requires extra call
        raw: publishData
    };
};

// Dispatcher: route to the right helper based on account platform. Returns the
// uniform shape so the controller can record the outcome regardless of provider.
export const publishToAccount = async ({ account, decryptedToken, imageUrl, copies }) => {
    const block = copies?.[account.platform] || {};
    const caption = composeCaption(block);

    if (account.platform === 'facebook') {
        return publishToFacebookPage({
            pageId: account.platformId,
            pageAccessToken: decryptedToken,
            imageUrl,
            caption
        });
    }
    if (account.platform === 'instagram') {
        // v4.401: para cuentas IG conectadas por Instagram Login directo (sin
        // Fanpage vinculada), el endpoint de publish está en graph.instagram.com
        // y acepta el IG user token. Para IG vinculado a FB Page, el endpoint
        // sigue siendo graph.facebook.com con el Page Access Token. Se decide
        // mirando account.metadata.directConnect (true = flujo IG directo).
        const isDirectConnect = !!(account.metadata && account.metadata.directConnect);
        return publishToInstagramBusiness({
            igUserId: account.platformId,
            pageAccessToken: decryptedToken,
            imageUrl,
            caption,
            useInstagramGraph: isDirectConnect
        });
    }
    return { ok: false, error: `Plataforma '${account.platform}' aún no soportada por el publisher` };
};

// ═══════════════════════════════════════════════════════════════════════════
// v4.864 — Distribución multi-destino: texto, enlace y video.
//
// Hasta v4.863 este servicio publicaba UNA sola cosa: una foto con pie. Alcanza
// para el Generador de Publicaciones y no para distribuir, donde el contenido
// puede ser un enlace a la publicación original (carril «compartir»), un texto
// suelto o un Reel ya montado.
//
// ⚠️ NO HAY NADA PARA GRUPOS ACÁ, y no es un pendiente. Meta retiró la Groups
// API el 22 de abril de 2024 de todas las versiones: no existe endpoint al que
// llamar. Un destino de tipo grupo nunca llega a este módulo — lo frena
// `publishesViaApi` en distributionSpec.js.
// ═══════════════════════════════════════════════════════════════════════════

const postToGraph = async (url, params) => {
    const resp = await fetch(url, { method: 'POST', body: new URLSearchParams(params) });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.error) return readMetaError(resp, data);
    return { ok: true, data };
};

/**
 * Pide a Facebook que vuelva a leer el Open Graph de un enlace (v4.1244).
 *
 * Un artículo viaja como ENLACE y la imagen de la tarjeta la pone Facebook
 * leyendo `og:image`. Facebook guarda esa lectura en caché: si se cambia la
 * imagen de la noticia desde el modal de Compartir y se publica en seguida,
 * la tarjeta saldría con la imagen VIEJA. Esto fuerza la relectura antes de
 * publicar. Nunca lanza: si falla, se publica igual y se dice.
 */
export const refreshLinkPreview = async ({ link, accessToken, timeoutMs = 8000 }) => {
    if (!link || !accessToken) return { ok: false, error: 'Falta el enlace o el token.' };
    try {
        const resp = await fetch(`${GRAPH_BASE}/`, {
            method: 'POST',
            body: new URLSearchParams({ id: link, scrape: 'true', access_token: accessToken }),
            signal: AbortSignal.timeout(timeoutMs),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.error) return { ok: false, error: data?.error?.message || `HTTP ${resp.status}` };
        const img = Array.isArray(data.image) ? data.image[0] : data.image;
        return { ok: true, image: (img && (img.url || img)) || null };
    } catch (e) {
        return { ok: false, error: e?.name === 'TimeoutError' ? 'Facebook no contestó a tiempo.' : (e?.message || 'error desconocido') };
    }
};

/** Texto suelto o texto + enlace en una Página. Los dos van por /feed. */
const publishFeedToPage = async ({ pageId, pageAccessToken, message, link }) => {
    const params = { access_token: pageAccessToken };
    if (message) params.message = message;
    if (link) params.link = link;
    // Meta rechaza un /feed sin nada que publicar, y el mensaje que devuelve no
    // lo explica. Se dice acá, que es donde se puede corregir.
    if (!params.message && !params.link) {
        return { ok: false, error: 'Una publicación de solo texto necesita texto.', code: null, subcode: null, httpStatus: null };
    }
    const r = await postToGraph(`${GRAPH_BASE}/${pageId}/feed`, params);
    if (!r.ok) return r;
    const id = r.data.id || null;
    return {
        ok: true,
        externalId: id,
        externalUrl: id ? `https://www.facebook.com/${id}` : null,
        raw: r.data,
    };
};

/**
 * Video en una Página, por URL.
 *
 * Se manda `file_url` y lo descarga Meta: el archivo ya vive en S3 —todo el
 * sitio sube por `uploadMediaFiles`— y subirlo por partes desde una función que
 * corta a los 300 s sería pagar dos veces el mismo tránsito. La contrapartida
 * es que la URL tiene que ser pública, que es la misma condición que ya cumple
 * Instagram.
 */
const publishVideoToPage = async ({ pageId, pageAccessToken, videoUrl, message }) => {
    const r = await postToGraph(`${GRAPH_BASE}/${pageId}/videos`, {
        file_url: videoUrl,
        description: message || '',
        access_token: pageAccessToken,
    });
    if (!r.ok) return r;
    const id = r.data.id || null;
    return {
        ok: true,
        externalId: id,
        // Un video devuelve el id del VIDEO, no el del post. El permalink real
        // exige otra llamada; no se inventa una URL que puede no resolver.
        externalUrl: id ? `https://www.facebook.com/${pageId}/videos/${id}` : null,
        raw: r.data,
    };
};

/** Video en Instagram: contenedor REELS y publicación, con la misma espera. */
const publishVideoToInstagram = async ({ igUserId, pageAccessToken, videoUrl, caption }) => {
    const create = await postToGraph(`${GRAPH_BASE}/${igUserId}/media`, {
        media_type: 'REELS',
        video_url: videoUrl,
        caption: caption || '',
        access_token: pageAccessToken,
    });
    if (!create.ok) return create;
    const creationId = create.data.id;
    if (!creationId) return { ok: false, error: 'Instagram no devolvió el contenedor del video.' };

    // Un video tarda bastante más que una foto en quedar listo. El tope lo fija
    // el presupuesto de la función, no el optimismo: agotado, se dice que sigue
    // procesando en vez de afirmar que falló.
    const deadline = Date.now() + 90_000;
    let last = 'IN_PROGRESS';
    while (Date.now() < deadline) {
        const st = await fetch(`${GRAPH_BASE}/${creationId}?fields=status_code,status&access_token=${encodeURIComponent(pageAccessToken)}`);
        const sd = await st.json().catch(() => ({}));
        last = sd.status_code || last;
        if (last === 'FINISHED') break;
        if (last === 'ERROR' || last === 'EXPIRED') {
            return { ok: false, error: `Instagram no pudo preparar el video (${last}): ${sd.status || ''}` };
        }
        await new Promise(r => setTimeout(r, 3000));
    }
    if (last !== 'FINISHED') {
        return { ok: false, error: 'Instagram sigue procesando el video. Se reintenta más tarde.', retryHint: true };
    }

    const pub = await postToGraph(`${GRAPH_BASE}/${igUserId}/media_publish`, {
        creation_id: creationId,
        access_token: pageAccessToken,
    });
    if (!pub.ok) return pub;
    return { ok: true, externalId: pub.data.id || null, externalUrl: null, raw: pub.data };
};

/**
 * El despacho de la Distribución.
 *
 * `content` = { kind, message, link, mediaUrl }. Devuelve la misma forma
 * uniforme que `publishToAccount` para que la cola registre el resultado sin
 * saber por qué proveedor pasó.
 */
export const publishContentToTarget = async ({ account, decryptedToken, content = {} }) => {
    const kind = content.kind;
    const message = (content.message || '').trim();

    if (account?.platform === 'facebook') {
        const pageId = account.platformId;
        if (kind === 'image') {
            return publishToFacebookPage({ pageId, pageAccessToken: decryptedToken, imageUrl: content.mediaUrl, caption: message });
        }
        if (kind === 'video') {
            return publishVideoToPage({ pageId, pageAccessToken: decryptedToken, videoUrl: content.mediaUrl, message });
        }
        // texto y enlace comparten endpoint
        return publishFeedToPage({ pageId, pageAccessToken: decryptedToken, message, link: kind === 'link' ? content.link : null });
    }

    if (account?.platform === 'instagram') {
        // Instagram no admite enlaces en el pie, así que un contenido de tipo
        // enlace nunca debería llegar acá: `targetSupports` lo deja fuera al
        // armar la campaña. Si llega, se dice el motivo en vez de publicar un
        // pie con una URL que nadie va a poder pulsar.
        if (kind === 'link' || kind === 'text') {
            return { ok: false, error: 'Instagram necesita una imagen o un video: no publica texto ni enlaces sueltos.' };
        }
        if (!content.mediaUrl) return { ok: false, error: 'Falta el archivo para Instagram.' };
        const isDirectConnect = !!(account.metadata && account.metadata.directConnect);
        if (kind === 'video') {
            return publishVideoToInstagram({ igUserId: account.platformId, pageAccessToken: decryptedToken, videoUrl: content.mediaUrl, caption: message });
        }
        return publishToInstagramBusiness({
            igUserId: account.platformId,
            pageAccessToken: decryptedToken,
            imageUrl: content.mediaUrl,
            caption: message,
            useInstagramGraph: isDirectConnect,
        });
    }

    return { ok: false, error: `Plataforma '${account?.platform}' no soportada por la distribución` };
};

/**
 * Publicaciones recientes de una Página — el carril «compartir».
 *
 * Meta no expone un share de API: la vía soportada es crear una publicación
 * nueva con el enlace al original, que es lo que hace la cola con el permalink
 * que devuelve esta consulta.
 */
export const listPagePosts = async ({ pageId, pageAccessToken, limit = 15 }) => {
    const url = `${GRAPH_BASE}/${pageId}/posts?fields=id,message,created_time,permalink_url,full_picture,status_type&limit=${encodeURIComponent(limit)}&access_token=${encodeURIComponent(pageAccessToken)}`;
    const resp = await fetch(url);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.error) return readMetaError(resp, data);
    return {
        ok: true,
        posts: (data.data || []).map(p => ({
            id: p.id,
            message: p.message || '',
            createdTime: p.created_time || null,
            permalink: p.permalink_url || null,
            picture: p.full_picture || null,
            statusType: p.status_type || null,
        })),
    };
};

// ═══════════════════════════════════════════════════════════════════════════
// v4.1419.0 — Motor Integral de Publicación Multi-Formato (Compositor Social)
//
// Soporta todos los formatos oficiales de Meta Graph API (v23.0 configurable):
//   Facebook:  image, carousel (multi-photo attached_media), video, reel
//              (3-phase video_reels), story (photo_stories / video_stories),
//              text, link, más programación nativa cuando corresponde.
//   Instagram: image, carousel (child items + CAROUSEL), video (REELS),
//              reel (REELS + cover_url), story (STORIES), con recuperación
//              por containerId y lectura de permalink real.
//
// Todas las llamadas externas llevan tope de tiempo (`AbortSignal.timeout`).
// ═══════════════════════════════════════════════════════════════════════════

const RICH_GRAPH_VERSION = (process.env.META_PUBLISH_GRAPH_VERSION || 'v23.0').trim();
const RICH_GRAPH_BASE = `https://graph.facebook.com/${RICH_GRAPH_VERSION}`;
const META_FETCH_TIMEOUT_MS = Number(process.env.META_PUBLISH_TIMEOUT_MS || 25_000);

const richGraphRequest = async (url, { method = 'GET', params = null, headers = {}, timeoutMs = META_FETCH_TIMEOUT_MS } = {}) => {
    try {
        const opts = {
            method,
            headers: { ...headers },
            signal: AbortSignal.timeout(timeoutMs),
        };
        if (params && method === 'POST') {
            opts.body = params instanceof URLSearchParams ? params : new URLSearchParams(params);
        }
        const resp = await fetch(url, opts);
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data?.error) {
            return { ...readMetaError(resp, data), endpoint: url.split('?')[0] };
        }
        return { ok: true, status: resp.status, data, endpoint: url.split('?')[0] };
    } catch (e) {
        const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
        return {
            ok: false,
            error: timedOut ? `Meta no respondió en ${Math.round(timeoutMs / 1000)} s` : (e?.message || 'Error de red con Meta'),
            code: null,
            subcode: null,
            httpStatus: 0,
            ambiguousNetworkError: true,
            endpoint: url.split('?')[0],
        };
    }
};

const resolveIgPublishTarget = ({ igUserId, accessToken, useInstagramGraph }) => {
    if (!useInstagramGraph) {
        return { base: RICH_GRAPH_BASE, pathId: igUserId, proof: null };
    }
    const appSecret = process.env.INSTAGRAM_APP_SECRET || process.env.META_APP_SECRET || process.env.FB_APP_SECRET;
    const proof = buildAppsecretProof(accessToken, appSecret);
    return { base: `https://graph.instagram.com/${RICH_GRAPH_VERSION}`, pathId: igUserId, proof };
};

const pollIgContainerStatus = async ({ base, creationId, accessToken, proof, maxWaitMs = 45_000, intervalMs = 2500 }) => {
    const deadline = Date.now() + maxWaitMs;
    let lastCode = 'IN_PROGRESS';
    while (Date.now() < deadline) {
        const url = `${base}/${creationId}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`
            + (proof ? `&appsecret_proof=${proof}` : '');
        const r = await richGraphRequest(url, { timeoutMs: 12_000 });
        if (!r.ok) return { ok: false, ...r, containerId: creationId };
        lastCode = r.data?.status_code || lastCode;
        if (lastCode === 'FINISHED' || lastCode === 'PUBLISHED') {
            return { ok: true, statusCode: lastCode, containerId: creationId };
        }
        if (lastCode === 'ERROR' || lastCode === 'EXPIRED') {
            return {
                ok: false,
                error: `Instagram rechazó el archivo (${lastCode}): ${r.data?.status || ''}`.trim(),
                code: 36000,
                httpStatus: 400,
                containerId: creationId,
            };
        }
        await new Promise(res => setTimeout(res, intervalMs));
    }
    return {
        ok: false,
        error: 'Instagram continúa procesando el contenido multimedia. Se verificará automáticamente.',
        retryHint: true,
        containerId: creationId,
        httpStatus: 202,
    };
};

const fetchIgPermalink = async ({ base, mediaId, accessToken, proof }) => {
    if (!mediaId) return null;
    const url = `${base}/${mediaId}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`
        + (proof ? `&appsecret_proof=${proof}` : '');
    const r = await richGraphRequest(url, { timeoutMs: 8000 });
    return r.ok ? (r.data?.permalink || null) : null;
};

// ── Facebook multi-format helpers ───────────────────────────────────────────

const publishFbRich = async ({
    pageId, accessToken, format, copy, linkUrl, media = [], coverUrl = null,
    scheduledTimestamp = null, onStage = () => {},
}) => {
    const isNativeSched = Number.isFinite(scheduledTimestamp) && scheduledTimestamp > Math.floor(Date.now() / 1000) + 600;

    if (format === 'text' || format === 'link') {
        if (format === 'link' && linkUrl) {
            await onStage('preparing');
            await refreshLinkPreview({ link: linkUrl, accessToken }).catch(() => {});
        }
        await onStage('publishing');
        const params = { access_token: accessToken };
        if (copy) params.message = copy;
        if (format === 'link' && linkUrl) params.link = linkUrl;
        if (isNativeSched) {
            params.published = 'false';
            params.scheduled_publish_time = String(scheduledTimestamp);
        }
        const r = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/feed`, { method: 'POST', params });
        if (!r.ok) return r;
        const id = r.data?.id || null;
        return {
            ok: true,
            externalId: id,
            externalUrl: id ? `https://www.facebook.com/${id}` : null,
            metaScheduledId: isNativeSched ? id : null,
            nativeScheduled: isNativeSched,
            endpoint: r.endpoint,
            raw: r.data,
        };
    }

    if (format === 'image') {
        const first = media[0];
        if (!first?.url) return { ok: false, error: 'Falta la imagen para publicar en Facebook.' };
        await onStage('uploading');
        const params = {
            url: first.url,
            caption: copy || '',
            access_token: accessToken,
        };
        if (isNativeSched) {
            params.published = 'false';
            params.scheduled_publish_time = String(scheduledTimestamp);
        }
        await onStage('publishing');
        const r = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/photos`, { method: 'POST', params });
        if (!r.ok) return r;
        const id = r.data?.post_id || r.data?.id || null;
        return {
            ok: true,
            externalId: id,
            externalUrl: id ? `https://www.facebook.com/${id}` : null,
            metaScheduledId: isNativeSched ? id : null,
            nativeScheduled: isNativeSched,
            endpoint: r.endpoint,
            raw: r.data,
        };
    }

    if (format === 'carousel') {
        const photos = media.filter(m => m?.url && (m.mediaType || m.type || 'image') === 'image');
        if (photos.length < 2) {
            return { ok: false, error: 'Una publicación multifoto de Facebook requiere al menos 2 imágenes.', code: 100 };
        }
        await onStage('uploading');
        const mediaFbids = [];
        for (const item of photos) {
            const up = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/photos`, {
                method: 'POST',
                params: {
                    url: item.url,
                    published: 'false',
                    temporary: isNativeSched ? 'false' : 'true',
                    access_token: accessToken,
                },
            });
            if (!up.ok || !up.data?.id) return up.ok ? { ok: false, error: 'Facebook no devolvió el id de la foto adjunta.' } : up;
            mediaFbids.push(up.data.id);
        }
        await onStage('publishing');
        const feedParams = new URLSearchParams({ access_token: accessToken });
        if (copy) feedParams.set('message', copy);
        mediaFbids.forEach((fbid, idx) => {
            feedParams.set(`attached_media[${idx}]`, JSON.stringify({ media_fbid: fbid }));
        });
        if (isNativeSched) {
            feedParams.set('published', 'false');
            feedParams.set('scheduled_publish_time', String(scheduledTimestamp));
        }
        const r = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/feed`, { method: 'POST', params: feedParams });
        if (!r.ok) return r;
        const id = r.data?.id || null;
        return {
            ok: true,
            externalId: id,
            externalUrl: id ? `https://www.facebook.com/${id}` : null,
            metaScheduledId: isNativeSched ? id : null,
            nativeScheduled: isNativeSched,
            endpoint: r.endpoint,
            raw: r.data,
        };
    }

    if (format === 'video') {
        const first = media[0];
        if (!first?.url) return { ok: false, error: 'Falta el archivo de video para Facebook.' };
        await onStage('uploading');
        const params = {
            file_url: first.url,
            description: copy || '',
            access_token: accessToken,
        };
        if (coverUrl) params.thumb = coverUrl;
        if (isNativeSched) {
            params.published = 'false';
            params.scheduled_publish_time = String(scheduledTimestamp);
        }
        await onStage('publishing');
        const r = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/videos`, {
            method: 'POST', params, timeoutMs: 60_000,
        });
        if (!r.ok) return r;
        const id = r.data?.id || null;
        return {
            ok: true,
            externalId: id,
            externalUrl: id ? `https://www.facebook.com/${pageId}/videos/${id}` : null,
            metaScheduledId: isNativeSched ? id : null,
            nativeScheduled: isNativeSched,
            endpoint: r.endpoint,
            raw: r.data,
        };
    }

    if (format === 'reel') {
        const first = media[0];
        if (!first?.url) return { ok: false, error: 'Falta el video vertical 9:16 para Facebook Reels.' };
        await onStage('preparing');
        // Fase 1: inicializar sesión de Reel
        const start = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/video_reels`, {
            method: 'POST',
            params: { upload_phase: 'start', access_token: accessToken },
        });
        if (!start.ok || !start.data?.video_id) {
            return start.ok ? { ok: false, error: 'Facebook Reels no devolvió video_id al iniciar la subida.' } : start;
        }
        const videoId = start.data.video_id;
        const uploadUrl = start.data.upload_url || `https://rupload.facebook.com/video-upload/${RICH_GRAPH_VERSION}/${videoId}`;

        // Fase 2: subir mediante file_url en cabecera
        await onStage('uploading');
        const upload = await richGraphRequest(uploadUrl, {
            method: 'POST',
            headers: {
                Authorization: `OAuth ${accessToken}`,
                file_url: first.url,
            },
            timeoutMs: 60_000,
        });
        if (!upload.ok) return { ...upload, containerId: videoId };

        // Fase 3: finalizar y publicar Reel
        await onStage('publishing');
        const finish = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/video_reels`, {
            method: 'POST',
            params: {
                upload_phase: 'finish',
                video_id: videoId,
                video_state: 'PUBLISHED',
                description: copy || '',
                access_token: accessToken,
            },
        });
        if (!finish.ok) return { ...finish, containerId: videoId };
        return {
            ok: true,
            externalId: finish.data?.post_id || videoId,
            externalUrl: `https://www.facebook.com/reel/${videoId}`,
            containerId: videoId,
            endpoint: finish.endpoint,
            raw: finish.data,
        };
    }

    if (format === 'story') {
        const first = media[0];
        if (!first?.url) return { ok: false, error: 'Falta la imagen o video vertical para Historia de Facebook.' };
        const isVideo = (first.mediaType || first.type) === 'video' || /\.(mp4|mov|m4v)(\?|$)/i.test(first.url);
        if (!isVideo) {
            await onStage('uploading');
            const up = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/photos`, {
                method: 'POST',
                params: { url: first.url, published: 'false', access_token: accessToken },
            });
            if (!up.ok || !up.data?.id) return up.ok ? { ok: false, error: 'No se pudo cargar la foto de la Historia.' } : up;
            await onStage('publishing');
            const pub = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/photo_stories`, {
                method: 'POST',
                params: { photo_id: up.data.id, access_token: accessToken },
            });
            if (!pub.ok) return pub;
            return {
                ok: true,
                externalId: pub.data?.post_id || pub.data?.id || up.data.id,
                externalUrl: null,
                endpoint: pub.endpoint,
                raw: pub.data,
            };
        }
        // Video Story (3-phase)
        await onStage('preparing');
        const start = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/video_stories`, {
            method: 'POST',
            params: { upload_phase: 'start', access_token: accessToken },
        });
        if (!start.ok || !start.data?.video_id) return start;
        const videoId = start.data.video_id;
        const uploadUrl = start.data.upload_url || `https://rupload.facebook.com/video-upload/${RICH_GRAPH_VERSION}/${videoId}`;
        await onStage('uploading');
        const up = await richGraphRequest(uploadUrl, {
            method: 'POST',
            headers: { Authorization: `OAuth ${accessToken}`, file_url: first.url },
            timeoutMs: 60_000,
        });
        if (!up.ok) return { ...up, containerId: videoId };
        await onStage('publishing');
        const fin = await richGraphRequest(`${RICH_GRAPH_BASE}/${pageId}/video_stories`, {
            method: 'POST',
            params: { upload_phase: 'finish', video_id: videoId, access_token: accessToken },
        });
        if (!fin.ok) return { ...fin, containerId: videoId };
        return {
            ok: true,
            externalId: fin.data?.post_id || videoId,
            externalUrl: null,
            containerId: videoId,
            endpoint: fin.endpoint,
            raw: fin.data,
        };
    }

    return { ok: false, error: `Formato '${format}' no soportado para Facebook.` };
};

// ── Instagram multi-format helpers ──────────────────────────────────────────

const publishIgRich = async ({
    igUserId, accessToken, useInstagramGraph = false, format, copy, media = [],
    coverUrl = null, existingContainerId = null, onStage = () => {},
}) => {
    if (format === 'text' || format === 'link') {
        return { ok: false, error: 'Instagram no admite publicaciones de solo texto o enlace sin multimedia.', code: 100 };
    }
    const { base, pathId, proof } = resolveIgPublishTarget({ igUserId, accessToken, useInstagramGraph });
    const withProof = (obj) => (proof ? { ...obj, appsecret_proof: proof } : obj);

    let creationId = existingContainerId || null;

    if (!creationId) {
        if (format === 'image') {
            const first = media[0];
            if (!first?.url) return { ok: false, error: 'Falta la imagen para Instagram.' };
            await onStage('uploading');
            const c = await richGraphRequest(`${base}/${pathId}/media`, {
                method: 'POST',
                params: withProof({
                    image_url: first.url,
                    caption: copy || '',
                    access_token: accessToken,
                }),
            });
            if (!c.ok || !c.data?.id) return c.ok ? { ok: false, error: 'Instagram no devolvió container_id.' } : c;
            creationId = c.data.id;
        } else if (format === 'reel' || format === 'video') {
            const first = media[0];
            if (!first?.url) return { ok: false, error: 'Falta el video para Instagram.' };
            await onStage('uploading');
            const params = {
                media_type: 'REELS',
                video_url: first.url,
                caption: copy || '',
                share_to_feed: 'true',
                access_token: accessToken,
            };
            if (coverUrl) params.cover_url = coverUrl;
            const c = await richGraphRequest(`${base}/${pathId}/media`, {
                method: 'POST',
                params: withProof(params),
            });
            if (!c.ok || !c.data?.id) return c.ok ? { ok: false, error: 'Instagram no devolvió container_id para el video.' } : c;
            creationId = c.data.id;
        } else if (format === 'story') {
            const first = media[0];
            if (!first?.url) return { ok: false, error: 'Falta el archivo vertical 9:16 para Historia de Instagram.' };
            const isVideo = (first.mediaType || first.type) === 'video' || /\.(mp4|mov|m4v)(\?|$)/i.test(first.url);
            await onStage('uploading');
            const params = {
                media_type: 'STORIES',
                access_token: accessToken,
                ...(isVideo ? { video_url: first.url } : { image_url: first.url }),
            };
            const c = await richGraphRequest(`${base}/${pathId}/media`, {
                method: 'POST',
                params: withProof(params),
            });
            if (!c.ok || !c.data?.id) return c.ok ? { ok: false, error: 'Instagram no devolvió container_id para la Historia.' } : c;
            creationId = c.data.id;
        } else if (format === 'carousel') {
            if (media.length < 2 || media.length > 10) {
                return { ok: false, error: 'Un carrusel de Instagram requiere entre 2 y 10 archivos.', code: 100 };
            }
            await onStage('uploading');
            const childIds = [];
            for (const item of media) {
                const isVideo = (item.mediaType || item.type) === 'video' || /\.(mp4|mov|m4v)(\?|$)/i.test(item.url);
                const childParams = {
                    is_carousel_item: 'true',
                    access_token: accessToken,
                    ...(isVideo ? { media_type: 'VIDEO', video_url: item.url } : { image_url: item.url }),
                };
                const ch = await richGraphRequest(`${base}/${pathId}/media`, {
                    method: 'POST',
                    params: withProof(childParams),
                });
                if (!ch.ok || !ch.data?.id) return ch.ok ? { ok: false, error: 'Error creando elemento hijo del carrusel.' } : ch;
                if (isVideo) {
                    const polled = await pollIgContainerStatus({ base, creationId: ch.data.id, accessToken, proof, maxWaitMs: 35_000 });
                    if (!polled.ok) return polled;
                }
                childIds.push(ch.data.id);
            }
            await onStage('processing');
            const parent = await richGraphRequest(`${base}/${pathId}/media`, {
                method: 'POST',
                params: withProof({
                    media_type: 'CAROUSEL',
                    children: childIds.join(','),
                    caption: copy || '',
                    access_token: accessToken,
                }),
            });
            if (!parent.ok || !parent.data?.id) return parent.ok ? { ok: false, error: 'Instagram no devolvió container_id del carrusel.' } : parent;
            creationId = parent.data.id;
        } else {
            return { ok: false, error: `Formato '${format}' no soportado en Instagram.` };
        }
    }

    await onStage('processing');
    const maxWait = (format === 'reel' || format === 'video' || format === 'carousel') ? 55_000 : 25_000;
    const poll = await pollIgContainerStatus({ base, creationId, accessToken, proof, maxWaitMs: maxWait });
    if (!poll.ok) return { ...poll, containerId: creationId };

    if (poll.statusCode === 'PUBLISHED') {
        const permalink = await fetchIgPermalink({ base, mediaId: creationId, accessToken, proof });
        return { ok: true, externalId: creationId, externalUrl: permalink, containerId: creationId };
    }

    await onStage('publishing');
    const pub = await richGraphRequest(`${base}/${pathId}/media_publish`, {
        method: 'POST',
        params: withProof({ creation_id: creationId, access_token: accessToken }),
    });
    if (!pub.ok || !pub.data?.id) return { ...(pub.ok ? { ok: false, error: 'Instagram no confirmó media_publish.' } : pub), containerId: creationId };

    const permalink = await fetchIgPermalink({ base, mediaId: pub.data.id, accessToken, proof });
    return {
        ok: true,
        externalId: pub.data.id,
        externalUrl: permalink,
        containerId: creationId,
        endpoint: pub.endpoint,
        raw: pub.data,
    };
};

/**
 * Verificación anti-duplicados ante fallos de red ambiguos:
 * Antes de reintentar una publicación cuyo intento previo perdió la conexión,
 * consulta Meta (contenedor IG o publicaciones recientes de los últimos 15 min)
 * para comprobar si ya fue publicada.
 */
export const verifyRecentMetaPublication = async ({
    account, decryptedToken, copy = '', containerId = null, sinceIso = null,
}) => {
    try {
        const normCopy = String(copy || '').trim().slice(0, 120).toLowerCase();
        const sinceMs = sinceIso ? new Date(sinceIso).getTime() : (Date.now() - 15 * 60_000);

        if (account?.platform === 'instagram') {
            const isDirect = !!(account.metadata && account.metadata.directConnect);
            const { base, pathId, proof } = resolveIgPublishTarget({
                igUserId: account.platformId,
                accessToken: decryptedToken,
                useInstagramGraph: isDirect,
            });
            if (containerId) {
                const stUrl = `${base}/${containerId}?fields=status_code,status&access_token=${encodeURIComponent(decryptedToken)}`
                    + (proof ? `&appsecret_proof=${proof}` : '');
                const st = await richGraphRequest(stUrl, { timeoutMs: 8000 });
                if (st.ok && st.data?.status_code === 'PUBLISHED') {
                    return { alreadyPublished: true, externalId: containerId, externalUrl: null, containerStatus: 'PUBLISHED' };
                }
                if (st.ok && ['IN_PROGRESS', 'FINISHED'].includes(st.data?.status_code)) {
                    return { alreadyPublished: false, resumeContainerId: containerId, containerStatus: st.data.status_code };
                }
            }
            if (normCopy.length >= 20) {
                const recentUrl = `${base}/${pathId}/media?fields=id,caption,timestamp,permalink&limit=5&access_token=${encodeURIComponent(decryptedToken)}`
                    + (proof ? `&appsecret_proof=${proof}` : '');
                const r = await richGraphRequest(recentUrl, { timeoutMs: 8000 });
                if (r.ok && Array.isArray(r.data?.data)) {
                    const hit = r.data.data.find(m => {
                        const t = m.timestamp ? new Date(m.timestamp).getTime() : 0;
                        const cap = String(m.caption || '').trim().slice(0, 120).toLowerCase();
                        return t >= sinceMs - 60_000 && cap === normCopy;
                    });
                    if (hit) return { alreadyPublished: true, externalId: hit.id, externalUrl: hit.permalink || null };
                }
            }
            return { alreadyPublished: false };
        }

        if (account?.platform === 'facebook' && normCopy.length >= 20) {
            const r = await listPagePosts({ pageId: account.platformId, pageAccessToken: decryptedToken, limit: 8 });
            if (r.ok && Array.isArray(r.posts)) {
                const hit = r.posts.find(p => {
                    const t = p.createdTime ? new Date(p.createdTime).getTime() : 0;
                    const msg = String(p.message || '').trim().slice(0, 120).toLowerCase();
                    return t >= sinceMs - 60_000 && msg === normCopy;
                });
                if (hit) return { alreadyPublished: true, externalId: hit.id, externalUrl: hit.permalink || null };
            }
        }
        return { alreadyPublished: false };
    } catch {
        return { alreadyPublished: false };
    }
};

/**
 * Despachador unificado multi-formato del Compositor Social.
 */
export const publishRichContentToTarget = async ({
    account, decryptedToken, format = 'image', copy = '', linkUrl = null,
    media = [], coverUrl = null, scheduledTimestamp = null,
    existingContainerId = null, onStage = () => {},
}) => {
    if (!account || !decryptedToken) {
        return { ok: false, error: 'Cuenta social o credencial ausente.', code: 190 };
    }
    if (account.platform === 'facebook') {
        return publishFbRich({
            pageId: account.platformId,
            accessToken: decryptedToken,
            format,
            copy,
            linkUrl,
            media,
            coverUrl,
            scheduledTimestamp,
            onStage,
        });
    }
    if (account.platform === 'instagram') {
        const isDirectConnect = !!(account.metadata && account.metadata.directConnect);
        return publishIgRich({
            igUserId: account.platformId,
            accessToken: decryptedToken,
            useInstagramGraph: isDirectConnect,
            format,
            copy,
            media,
            coverUrl,
            existingContainerId,
            onStage,
        });
    }
    return { ok: false, error: `Plataforma '${account.platform}' no soportada.` };
};

/**
 * Recupera métricas REALES de una publicación ya publicada en Meta.
 * Nunca inventa datos: distingue explícitamente `available`, `pending_sync` y `unavailable`.
 */
export const fetchPublicationMetricsFromMeta = async ({ account, decryptedToken, externalId, format = 'image' }) => {
    if (!externalId || !decryptedToken) {
        return { ok: false, status: 'unavailable', reason: 'Sin identificador externo o credencial.' };
    }
    const syncedAt = new Date().toISOString();
    const metrics = {
        reach: null,
        views: null,
        plays: null,
        interactions: null,
        reactions: null,
        comments: null,
        shares: null,
        saves: null,
    };
    const unavailableFields = [];

    if (account.platform === 'facebook') {
        const nodeUrl = `${RICH_GRAPH_BASE}/${encodeURIComponent(externalId)}?fields=permalink_url,shares,comments.summary(true),reactions.summary(true)&access_token=${encodeURIComponent(decryptedToken)}`;
        const node = await richGraphRequest(nodeUrl, { timeoutMs: 10_000 });
        if (node.ok && node.data) {
            if (node.data.reactions?.summary?.total_count != null) metrics.reactions = Number(node.data.reactions.summary.total_count);
            if (node.data.comments?.summary?.total_count != null) metrics.comments = Number(node.data.comments.summary.total_count);
            if (node.data.shares?.count != null) metrics.shares = Number(node.data.shares.count);
        }
        const insUrl = `${RICH_GRAPH_BASE}/${encodeURIComponent(externalId)}/insights?metric=post_impressions_unique,post_media_view&access_token=${encodeURIComponent(decryptedToken)}`;
        const ins = await richGraphRequest(insUrl, { timeoutMs: 10_000 });
        if (ins.ok && Array.isArray(ins.data?.data)) {
            for (const row of ins.data.data) {
                const v = row.values?.[0]?.value;
                if (typeof v === 'number') {
                    if (row.name === 'post_impressions_unique') metrics.reach = v;
                    if (row.name === 'post_media_view') metrics.views = v;
                }
            }
        } else {
            unavailableFields.push({ field: 'reach/views', reason: ins.error || 'Requiere permiso read_insights en Meta' });
        }
        if (metrics.reactions != null || metrics.comments != null || metrics.shares != null) {
            metrics.interactions = (metrics.reactions || 0) + (metrics.comments || 0) + (metrics.shares || 0);
        }
        unavailableFields.push({ field: 'saves', reason: 'Facebook Graph API no expone guardados de publicaciones.' });
        return {
            ok: true,
            status: 'available',
            syncedAt,
            permalink: node.data?.permalink_url || null,
            metrics,
            unavailableFields,
        };
    }

    if (account.platform === 'instagram') {
        const isDirect = !!(account.metadata && account.metadata.directConnect);
        const { base, proof } = resolveIgPublishTarget({ igUserId: account.platformId, accessToken: decryptedToken, useInstagramGraph: isDirect });
        const nodeUrl = `${base}/${encodeURIComponent(externalId)}?fields=like_count,comments_count,permalink,media_type&access_token=${encodeURIComponent(decryptedToken)}`
            + (proof ? `&appsecret_proof=${proof}` : '');
        const node = await richGraphRequest(nodeUrl, { timeoutMs: 10_000 });
        if (node.ok && node.data) {
            if (node.data.like_count != null) metrics.reactions = Number(node.data.like_count);
            if (node.data.comments_count != null) metrics.comments = Number(node.data.comments_count);
        }
        const metricList = format === 'story'
            ? 'reach,views,replies,shares'
            : 'reach,views,saved,shares,total_interactions';
        const insUrl = `${base}/${encodeURIComponent(externalId)}/insights?metric=${metricList}&access_token=${encodeURIComponent(decryptedToken)}`
            + (proof ? `&appsecret_proof=${proof}` : '');
        const ins = await richGraphRequest(insUrl, { timeoutMs: 10_000 });
        if (ins.ok && Array.isArray(ins.data?.data)) {
            for (const row of ins.data.data) {
                const v = row.values?.[0]?.value;
                if (typeof v === 'number') {
                    if (row.name === 'reach') metrics.reach = v;
                    if (row.name === 'views') { metrics.views = v; if (format === 'reel' || format === 'video') metrics.plays = v; }
                    if (row.name === 'saved') metrics.saves = v;
                    if (row.name === 'shares') metrics.shares = v;
                    if (row.name === 'total_interactions') metrics.interactions = v;
                    if (row.name === 'replies' && metrics.comments == null) metrics.comments = v;
                }
            }
        } else {
            unavailableFields.push({ field: 'insights', reason: ins.error || 'Requiere permiso instagram_manage_insights en Meta' });
        }
        if (metrics.interactions == null && (metrics.reactions != null || metrics.comments != null)) {
            metrics.interactions = (metrics.reactions || 0) + (metrics.comments || 0) + (metrics.saves || 0) + (metrics.shares || 0);
        }
        return {
            ok: true,
            status: 'available',
            syncedAt,
            permalink: node.data?.permalink || null,
            metrics,
            unavailableFields,
        };
    }

    return { ok: false, status: 'unavailable', reason: 'Plataforma sin adaptador de métricas.' };
};
