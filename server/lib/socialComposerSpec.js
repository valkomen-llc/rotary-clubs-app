// ════════════════════════════════════════════════════════════════════════════
// Compositor Integral de Redes Sociales — Criterio y Matriz de Compatibilidad
// v4.1419.0
//
// PURO: sin base de datos, sin red, sin Meta, sin DOM.
// Centraliza:
//   - Versión de Meta Graph API configurable (`META_PUBLISH_GRAPH_VERSION`)
//   - Matriz dinámica de capacidades por plataforma y formato
//   - Validación previa a publicación / programación (sin truncar texto)
//   - Recomendaciones editoriales separadas de límites técnicos reales
//   - Catálogo de objetivos, tonos, extensiones y Política Maestra del Agente IA
//   - Clasificación de errores de Meta (temporales vs requieren intervención)
//   - Backoff exponencial, política de publicaciones atrasadas e idempotencia
// ════════════════════════════════════════════════════════════════════════════

import crypto from 'crypto';

const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Versión de Meta Graph API para publicación del Compositor.
// Configurable por entorno para actualizar sin redesplegar.
export const PUBLISH_GRAPH_VERSION = str(process.env.META_PUBLISH_GRAPH_VERSION) || 'v23.0';
export const PUBLISH_GRAPH_BASE = `https://graph.facebook.com/${PUBLISH_GRAPH_VERSION}`;

export const FORMAT_IDS = ['image', 'carousel', 'video', 'reel', 'story', 'text', 'link'];
export const PLATFORM_IDS = ['facebook', 'instagram'];

export const FORMAT_META = {
    image: {
        id: 'image',
        label: 'Imagen',
        subtitle: 'Publicación individual',
        description: 'Fotografía, pieza gráfica o infografía individual.',
        recommendedRatios: [
            { id: '1:1', label: '1:1 Cuadrada (1080 × 1080)', ratio: 1 },
            { id: '4:5', label: '4:5 Vertical (1080 × 1350)', ratio: 0.8 },
            { id: '1.91:1', label: 'Horizontal (1200 × 630)', ratio: 1.91 },
        ],
    },
    carousel: {
        id: 'carousel',
        label: 'Carrusel',
        subtitle: 'Múltiples archivos',
        description: 'Secuencia deslizable en Instagram o álbum multifoto en Facebook.',
        recommendedRatios: [
            { id: '1:1', label: '1:1 Cuadrada (1080 × 1080)', ratio: 1 },
            { id: '4:5', label: '4:5 Vertical (1080 × 1350)', ratio: 0.8 },
        ],
    },
    video: {
        id: 'video',
        label: 'Video',
        subtitle: 'Contenido audiovisual',
        description: 'Video horizontal, cuadrado o vertical para el feed.',
        recommendedRatios: [
            { id: '16:9', label: '16:9 Horizontal (1920 × 1080)', ratio: 16 / 9 },
            { id: '1:1', label: '1:1 Cuadrado (1080 × 1080)', ratio: 1 },
            { id: '4:5', label: '4:5 Vertical (1080 × 1350)', ratio: 0.8 },
        ],
    },
    reel: {
        id: 'reel',
        label: 'Reel',
        subtitle: 'Vertical 9:16',
        description: 'Video vertical inmersivo (1080 × 1920) para Reels.',
        recommendedRatios: [
            { id: '9:16', label: '9:16 Vertical (1080 × 1920)', ratio: 9 / 16 },
        ],
    },
    story: {
        id: 'story',
        label: 'Historia',
        subtitle: 'Contenido temporal',
        description: 'Publicación vertical 9:16 de 24 horas en plataformas compatibles.',
        recommendedRatios: [
            { id: '9:16', label: '9:16 Vertical (1080 × 1920)', ratio: 9 / 16 },
        ],
    },
    text: {
        id: 'text',
        label: 'Texto',
        subtitle: 'Solo Facebook',
        description: 'Comunicado o actualización de texto sin archivos multimedia.',
        recommendedRatios: [],
    },
    link: {
        id: 'link',
        label: 'Enlace',
        subtitle: 'Artículo o campaña',
        description: 'Publicación con tarjeta de enlace clicable a noticias, eventos o proyectos.',
        recommendedRatios: [],
    },
};

// ── Recomendaciones editoriales configurables (NO límites técnicos) ─────────
export const EDITORIAL_COPY_RANGES = {
    story:              { min: 30,  max: 120, label: '30–120 caracteres (texto superpuesto)' },
    reel:               { min: 80,  max: 250, label: '80–250 caracteres' },
    video:              { min: 100, max: 400, label: '100–400 caracteres' },
    image:              { min: 150, max: 500, label: '150–500 caracteres' },
    carousel:           { min: 200, max: 600, label: '200–600 caracteres' },
    text:               { min: 120, max: 600, label: '120–600 caracteres' },
    link:               { min: 150, max: 500, label: '150–500 caracteres' },
    event_invitation:   { min: 200, max: 500, label: '200–500 caracteres' },
    fundraising:        { min: 250, max: 700, label: '250–700 caracteres' },
    institutional:      { min: 250, max: 800, label: '250–800 caracteres' },
};

// ── Matriz dinámica centralizada de capacidades por plataforma ──────────────
// Basada en la documentación vigente de Meta Graph API (v23.0).
// Cada regla distingue explícitamente capacidades reales de Facebook e Instagram.
export const PLATFORM_CAPABILITIES = {
    facebook: {
        platform: 'facebook',
        label: 'Facebook',
        graphVersion: PUBLISH_GRAPH_VERSION,
        compatibleAccountTypes: ['Página de Facebook (Facebook Page)'],
        requiredPermissions: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
        technicalCharLimit: 63206,
        recommendedMaxHashtags: 5,
        supportsHashtags: true,
        supportsMentions: true,
        supportsClickableLink: true,
        nativeScheduleMinMinutes: 10,
        nativeScheduleMaxDays: 30,
        formats: {
            image: {
                supported: true,
                minMedia: 1,
                maxMedia: 1,
                acceptedMediaTypes: ['image'],
                acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
                maxFileSizeMb: 10,
                aspectRange: { min: 0.4, max: 2.5 },
                recommendedRatios: ['1:1', '4:5', '1.91:1'],
                supportsCover: false,
                supportsCaption: true,
                supportsLinkInCopy: true,
                supportsNativeSchedule: true,
                apiMechanism: 'POST /{page-id}/photos',
            },
            carousel: {
                supported: true,
                minMedia: 2,
                maxMedia: 10,
                // Facebook /feed attached_media sólo admite fotos publicadas con published=false;
                // no mezcla videos en un mismo álbum via attached_media.
                acceptedMediaTypes: ['image'],
                acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
                maxFileSizeMb: 10,
                aspectRange: { min: 0.4, max: 2.5 },
                recommendedRatios: ['1:1', '4:5'],
                supportsCover: false,
                supportsCaption: true,
                supportsLinkInCopy: true,
                supportsNativeSchedule: true,
                apiMechanism: 'POST /{page-id}/photos (published=false) + POST /{page-id}/feed (attached_media)',
                notes: 'En Facebook se publica como publicación multifoto (attached_media). Sólo admite imágenes; no admite videos mezclados en el mismo álbum por API.',
            },
            video: {
                supported: true,
                minMedia: 1,
                maxMedia: 1,
                acceptedMediaTypes: ['video'],
                acceptedMimeTypes: ['video/mp4', 'video/quicktime'],
                minDurationSec: 1,
                maxDurationSec: 14400, // 240 min
                maxFileSizeMb: 1024,
                recommendedCodecs: ['H.264 / AAC (MP4)'],
                aspectRange: { min: 0.5, max: 2.0 },
                recommendedRatios: ['16:9', '1:1', '4:5'],
                supportsCover: true,
                supportsCaption: true,
                supportsLinkInCopy: true,
                supportsNativeSchedule: true,
                apiMechanism: 'POST /{page-id}/videos (file_url)',
            },
            reel: {
                supported: true,
                minMedia: 1,
                maxMedia: 1,
                acceptedMediaTypes: ['video'],
                acceptedMimeTypes: ['video/mp4', 'video/quicktime'],
                minDurationSec: 3,
                maxDurationSec: 90,
                maxFileSizeMb: 1024,
                recommendedResolution: '1080 × 1920 (9:16)',
                recommendedCodecs: ['H.264 / AAC (MP4)'],
                aspectRange: { min: 0.5, max: 0.65 },
                recommendedRatios: ['9:16'],
                supportsCover: false,
                supportsCaption: true,
                supportsLinkInCopy: true,
                supportsNativeSchedule: false,
                apiMechanism: 'POST /{page-id}/video_reels (start → rupload → finish)',
                notes: 'Facebook Reels requiere formato vertical 9:16 (3 a 90 s). Si la Página no tiene habilitada la API de Reels, puede publicarse como Video estándar.',
            },
            story: {
                supported: true,
                minMedia: 1,
                maxMedia: 1,
                acceptedMediaTypes: ['image', 'video'],
                acceptedMimeTypes: ['image/jpeg', 'image/png', 'video/mp4'],
                minDurationSec: 3,
                maxDurationSec: 60,
                maxFileSizeMb: 100,
                recommendedResolution: '1080 × 1920 (9:16)',
                aspectRange: { min: 0.5, max: 0.65 },
                recommendedRatios: ['9:16'],
                supportsCover: false,
                supportsCaption: false,
                supportsLinkInCopy: false,
                supportsNativeSchedule: false,
                apiMechanism: 'POST /{page-id}/photo_stories | /{page-id}/video_stories',
                notes: 'Las Historias de Facebook por API no aceptan campo de texto/copy separado: el texto debe ir incorporado visualmente en la pieza.',
            },
            text: {
                supported: true,
                minMedia: 0,
                maxMedia: 0,
                acceptedMediaTypes: [],
                supportsCover: false,
                supportsCaption: true,
                supportsLinkInCopy: true,
                supportsNativeSchedule: true,
                apiMechanism: 'POST /{page-id}/feed (message)',
            },
            link: {
                supported: true,
                minMedia: 0,
                maxMedia: 0,
                acceptedMediaTypes: [],
                requiresLink: true,
                supportsCover: false,
                supportsCaption: true,
                supportsLinkInCopy: true,
                supportsNativeSchedule: true,
                apiMechanism: 'POST /{page-id}/feed (message + link)',
                notes: 'Facebook genera automáticamente la tarjeta clicable leyendo las etiquetas Open Graph del enlace.',
            },
        },
    },
    instagram: {
        platform: 'instagram',
        label: 'Instagram',
        graphVersion: PUBLISH_GRAPH_VERSION,
        compatibleAccountTypes: ['Instagram Business', 'Instagram Creator (vinculada a Página o Login directo)'],
        requiredPermissions: ['instagram_basic', 'instagram_content_publish'],
        technicalCharLimit: 2200,
        technicalMaxHashtags: 30,
        recommendedMaxHashtags: 8,
        supportsHashtags: true,
        supportsMentions: true,
        supportsClickableLink: false,
        nativeScheduleMinMinutes: null,
        nativeScheduleMaxDays: null, // Instagram Graph API no ofrece scheduling nativo: se ejecuta por planificador backend
        formats: {
            image: {
                supported: true,
                minMedia: 1,
                maxMedia: 1,
                acceptedMediaTypes: ['image'],
                acceptedMimeTypes: ['image/jpeg', 'image/png'],
                maxFileSizeMb: 8,
                aspectRange: { min: 0.8, max: 1.91 },
                recommendedRatios: ['1:1', '4:5', '1.91:1'],
                supportsCover: false,
                supportsCaption: true,
                supportsLinkInCopy: false,
                supportsNativeSchedule: false,
                apiMechanism: 'POST /{ig-user-id}/media → media_publish',
            },
            carousel: {
                supported: true,
                minMedia: 2,
                maxMedia: 10,
                acceptedMediaTypes: ['image', 'video'],
                acceptedMimeTypes: ['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'],
                minDurationSec: 3,
                maxDurationSec: 60,
                maxFileSizeMb: 100,
                aspectRange: { min: 0.8, max: 1.91 },
                recommendedRatios: ['1:1', '4:5'],
                supportsCover: false,
                supportsCaption: true,
                supportsLinkInCopy: false,
                supportsNativeSchedule: false,
                apiMechanism: 'POST /{ig-user-id}/media (is_carousel_item=true) → CAROUSEL → media_publish',
                notes: 'Instagram recorta todos los elementos del carrusel a la proporción del primer archivo (entre 4:5 y 1.91:1).',
            },
            video: {
                supported: true,
                minMedia: 1,
                maxMedia: 1,
                acceptedMediaTypes: ['video'],
                acceptedMimeTypes: ['video/mp4', 'video/quicktime'],
                minDurationSec: 3,
                maxDurationSec: 900, // 15 min (Meta unificó video feed bajo REELS)
                maxFileSizeMb: 1024,
                recommendedCodecs: ['H.264 / AAC (MP4)'],
                aspectRange: { min: 0.5, max: 1.91 },
                recommendedRatios: ['9:16', '4:5', '1:1'],
                supportsCover: true,
                supportsCaption: true,
                supportsLinkInCopy: false,
                supportsNativeSchedule: false,
                apiMechanism: 'POST /{ig-user-id}/media (media_type=REELS, share_to_feed=true) → media_publish',
                notes: 'Meta unificó los videos de Instagram bajo el contenedor REELS con publicación en el feed.',
            },
            reel: {
                supported: true,
                minMedia: 1,
                maxMedia: 1,
                acceptedMediaTypes: ['video'],
                acceptedMimeTypes: ['video/mp4', 'video/quicktime'],
                minDurationSec: 3,
                maxDurationSec: 900,
                maxFileSizeMb: 1024,
                recommendedResolution: '1080 × 1920 (9:16)',
                recommendedCodecs: ['H.264 / AAC (MP4)'],
                aspectRange: { min: 0.5, max: 0.65 },
                recommendedRatios: ['9:16'],
                supportsCover: true,
                supportsCaption: true,
                supportsLinkInCopy: false,
                supportsNativeSchedule: false,
                apiMechanism: 'POST /{ig-user-id}/media (media_type=REELS) → media_publish',
            },
            story: {
                supported: true,
                minMedia: 1,
                maxMedia: 1,
                acceptedMediaTypes: ['image', 'video'],
                acceptedMimeTypes: ['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'],
                minDurationSec: 3,
                maxDurationSec: 60,
                maxFileSizeMb: 100,
                recommendedResolution: '1080 × 1920 (9:16)',
                aspectRange: { min: 0.5, max: 0.65 },
                recommendedRatios: ['9:16'],
                supportsCover: false,
                supportsCaption: false,
                supportsLinkInCopy: false,
                supportsNativeSchedule: false,
                apiMechanism: 'POST /{ig-user-id}/media (media_type=STORIES) → media_publish',
                notes: 'Instagram Stories por API requiere cuenta Profesional (Empresa o Creador) y no acepta texto de pie ni stickers clicables por API.',
            },
            text: {
                supported: false,
                reason: 'Instagram no permite publicaciones únicamente de texto mediante la API de Meta.',
                alternative: 'Usa el formato «Imagen» o «Carrusel» con una pieza gráfica o infografía, o publica este texto únicamente en Facebook.',
                minMedia: 1,
                maxMedia: 0,
                acceptedMediaTypes: [],
            },
            link: {
                supported: false,
                reason: 'Instagram no admite tarjetas ni enlaces clicables en publicaciones del feed mediante Graph API.',
                alternative: 'Publica el enlace en Facebook y personaliza Instagram con una «Imagen» o «Reel» indicando el enlace en la biografía.',
                minMedia: 1,
                maxMedia: 0,
                acceptedMediaTypes: [],
            },
        },
    },
};

export const getPlatformFormatCapability = (platform, format) => {
    const p = PLATFORM_CAPABILITIES[str(platform).toLowerCase()];
    if (!p) return null;
    return p.formats[str(format).toLowerCase()] || null;
};

export const getEditorialRangeFor = (format, objective = null) => {
    if (objective && EDITORIAL_COPY_RANGES[objective]) return EDITORIAL_COPY_RANGES[objective];
    if (objective === 'crowdfunding' || objective === 'fundraising_campaign') return EDITORIAL_COPY_RANGES.fundraising;
    if (objective === 'institutional_campaigns' || objective === 'public_image') return EDITORIAL_COPY_RANGES.institutional;
    return EDITORIAL_COPY_RANGES[format] || EDITORIAL_COPY_RANGES.image;
};

// ── Objetivos, tonos y extensiones del Asistente IA ─────────────────────────
export const COPY_OBJECTIVES = [
    { id: 'public_image',            label: 'Imagen pública' },
    { id: 'event_invitation',        label: 'Invitación a eventos' },
    { id: 'project_promotion',       label: 'Promoción de proyectos' },
    { id: 'fundraising',             label: 'Recaudación de fondos' },
    { id: 'crowdfunding',            label: 'Crowdfunding' },
    { id: 'fundraising_campaign',    label: 'Fundraising' },
    { id: 'membership',              label: 'Membresía' },
    { id: 'storytelling',            label: 'Narración de historias' },
    { id: 'service_activities',      label: 'Actividades de servicio' },
    { id: 'social_impact',           label: 'Impacto social' },
    { id: 'recognitions',            label: 'Reconocimientos' },
    { id: 'institutional_campaigns', label: 'Campañas institucionales' },
    { id: 'end_polio_now',           label: 'End Polio Now' },
    { id: 'remarketing',             label: 'Remarketing' },
    { id: 'awareness',               label: 'Sensibilización' },
    { id: 'calls_to_action',         label: 'Convocatorias' },
    { id: 'education_training',      label: 'Educación y capacitación' },
];

export const COPY_TONES = [
    { id: 'institutional', label: 'Institucional' },
    { id: 'friendly',      label: 'Cercano' },
    { id: 'inspiring',     label: 'Inspirador' },
    { id: 'informative',   label: 'Informativo' },
    { id: 'emotional',     label: 'Emocional' },
    { id: 'dynamic',       label: 'Dinámico' },
    { id: 'sporty',        label: 'Deportivo' },
    { id: 'persuasive',    label: 'Persuasivo' },
    { id: 'professional',  label: 'Profesional' },
    { id: 'solidary',      label: 'Solidario' },
];

export const COPY_LENGTHS = [
    { id: 'auto',       label: 'Automático según formato y plataforma' },
    { id: 'very_short', label: 'Muy corto (50–120 caracteres)' },
    { id: 'short',      label: 'Corto (120–260 caracteres)' },
    { id: 'standard',   label: 'Estándar (250–500 caracteres)' },
    { id: 'extended',   label: 'Extendido (500–900 caracteres)' },
];

export const MASTER_COPY_SYSTEM_PROMPT = `Eres un especialista en comunicaciones, imagen pública, marketing digital y generación de contenido para Rotary.

Tu objetivo es crear publicaciones profesionales, atractivas, naturales y efectivas, adaptadas a la identidad institucional de la organización y a las características de cada red social.

Analiza el contenido multimedia, el formato de publicación, el objetivo de comunicación, las instrucciones del usuario y la información disponible en la base de conocimiento.

Genera mensajes con una estructura clara, un gancho inicial cuando corresponda, un contexto relevante y una llamada a la acción coherente con el objetivo.

Adapta automáticamente la extensión del mensaje al formato seleccionado. Los reels deben tener copies breves y dinámicos. Las publicaciones institucionales podrán incluir mayor contexto cuando sea necesario.

Respeta la identidad, los valores y los lineamientos de comunicación de Rotary International.

Evita textos genéricos, frases repetitivas, exceso de emojis, hashtags innecesarios y expresiones que hagan que el mensaje parezca artificial.

No inventes información. Utiliza exclusivamente los datos suministrados por el usuario o disponibles en las fuentes institucionales autorizadas.

Genera contenido listo para publicar, sin explicaciones adicionales ni comentarios sobre el proceso de generación.`;

// ── Conteo de hashtags y helpers ────────────────────────────────────────────
export const countHashtags = (text) => {
    const s = str(text);
    if (!s) return 0;
    const matches = s.match(/#[\p{L}\p{N}_]+/gu);
    return matches ? matches.length : 0;
};

export const isValidHttpUrl = (value) => {
    const s = str(value);
    if (!s) return false;
    try {
        const u = new URL(s);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
        return false;
    }
};

// ── Validación completa previa a publicación / programación ─────────────────
export const validateTargetAgainstCapability = ({
    platform,
    format,
    copy = '',
    linkUrl = '',
    media = [],
    account = null,
    scheduledFor = null,
}) => {
    const blockers = [];
    const warnings = [];
    const plat = PLATFORM_CAPABILITIES[str(platform).toLowerCase()];
    if (!plat) {
        return { ok: false, blockers: [`Plataforma no soportada: ${platform}`], warnings: [], alternative: null };
    }
    const cap = plat.formats[str(format).toLowerCase()];
    if (!cap) {
        return { ok: false, blockers: [`Formato desconocido: ${format}`], warnings: [], alternative: null };
    }
    if (!cap.supported) {
        return {
            ok: false,
            blockers: [cap.reason || `${plat.label} no admite el formato ${format}.`],
            warnings: [],
            alternative: cap.alternative || null,
        };
    }

    // 1) Estado de la cuenta
    if (account) {
        if (account.tokenVersion === 0) {
            blockers.push('La cuenta tiene un token legado y requiere reconexión con Meta.');
        }
        if (account.status && !['active', 'connected'].includes(account.status)) {
            blockers.push(`La cuenta está en estado «${account.status}» y requiere reconexión.`);
        }
        if (account.needsReconnect) {
            blockers.push('La cuenta requiere reconexión o renovación de permisos en Meta.');
        }
        const perms = Array.isArray(account.permissions) ? account.permissions : [];
        if (perms.length > 0 && Array.isArray(plat.requiredPermissions)) {
            const missing = plat.requiredPermissions.filter(p => !perms.includes(p));
            if (missing.length) {
                warnings.push(`Faltan permisos verificados en el token: ${missing.join(', ')}.`);
            }
        }
        const tasks = Array.isArray(account.metadata?.tasks) ? account.metadata.tasks : [];
        if (platform === 'facebook' && tasks.length > 0 && !tasks.some(t => ['CREATE_CONTENT', 'MANAGE'].includes(String(t).toUpperCase()))) {
            blockers.push('El usuario que conectó esta Página no tiene rol de creación de contenido (CREATE_CONTENT / MANAGE).');
        }
    }

    // 2) Archivos multimedia
    const files = Array.isArray(media) ? media : [];
    if (cap.minMedia > 0 && files.length < cap.minMedia) {
        blockers.push(`${plat.label} (${FORMAT_META[format]?.label || format}) requiere al menos ${cap.minMedia} archivo(s).`);
    }
    if (cap.maxMedia > 0 && files.length > cap.maxMedia) {
        blockers.push(`${plat.label} (${FORMAT_META[format]?.label || format}) admite máximo ${cap.maxMedia} archivo(s).`);
    }
    for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        if (!f?.url) {
            blockers.push(`El archivo #${i + 1} no tiene una URL válida.`);
            continue;
        }
        const fType = str(f.mediaType || f.type).toLowerCase() || (/\.(mp4|mov|webm|m4v)(\?|$)/i.test(f.url) ? 'video' : 'image');
        if (Array.isArray(cap.acceptedMediaTypes) && cap.acceptedMediaTypes.length > 0 && !cap.acceptedMediaTypes.includes(fType)) {
            blockers.push(`El archivo «${f.filename || `#${i + 1}`}» (${fType}) no es compatible con ${FORMAT_META[format]?.label || format} en ${plat.label}.`);
        }
        if (cap.maxFileSizeMb && f.sizeBytes && Number(f.sizeBytes) > cap.maxFileSizeMb * 1024 * 1024) {
            blockers.push(`El archivo «${f.filename || `#${i + 1}`}» supera el máximo de ${cap.maxFileSizeMb} MB en ${plat.label}.`);
        }
        if (fType === 'video' && f.durationSec != null && Number.isFinite(Number(f.durationSec))) {
            const dur = Number(f.durationSec);
            if (cap.minDurationSec && dur < cap.minDurationSec) {
                blockers.push(`El video dura ${dur}s y el mínimo en ${plat.label} es ${cap.minDurationSec}s.`);
            }
            if (cap.maxDurationSec && dur > cap.maxDurationSec) {
                blockers.push(`El video dura ${dur}s y el máximo en ${plat.label} es ${cap.maxDurationSec}s.`);
            }
        }
        if (cap.aspectRange && f.width && f.height && Number(f.height) > 0) {
            const ratio = Number(f.width) / Number(f.height);
            if (ratio < cap.aspectRange.min * 0.92 || ratio > cap.aspectRange.max * 1.08) {
                warnings.push(`La proporción de «${f.filename || `#${i + 1}`}» (${ratio.toFixed(2)}) está fuera del rango óptimo de ${plat.label} (${cap.recommendedRatios?.join(', ') || 'estándar'}).`);
            }
        }
    }

    // 3) Copy y límites técnicos vs editoriales (NUNCA truncar automáticamente)
    const text = str(copy);
    if (format === 'text' && !text) {
        blockers.push('Una publicación de solo texto requiere un mensaje.');
    }
    if (text.length > plat.technicalCharLimit) {
        blockers.push(`El copy (${text.length} caracteres) supera el límite técnico de ${plat.label} (${plat.technicalCharLimit.toLocaleString('es-CO')} caracteres).`);
    }
    const hashtagsCount = countHashtags(text);
    if (plat.technicalMaxHashtags && hashtagsCount > plat.technicalMaxHashtags) {
        blockers.push(`El copy tiene ${hashtagsCount} hashtags y el máximo técnico de ${plat.label} es ${plat.technicalMaxHashtags}.`);
    } else if (plat.recommendedMaxHashtags && hashtagsCount > plat.recommendedMaxHashtags) {
        warnings.push(`Se recomiendan hasta ${plat.recommendedMaxHashtags} hashtags en ${plat.label} (tienes ${hashtagsCount}).`);
    }
    if (format === 'story' && text.length > 0 && cap.supportsCaption === false) {
        warnings.push(`Las Historias de ${plat.label} por API no publican un campo de pie separado; usa este texto como guía visual superpuesta en la pieza.`);
    }

    // 4) Enlaces
    if (cap.requiresLink && !isValidHttpUrl(linkUrl)) {
        blockers.push('El formato «Enlace» requiere una URL válida (https://…).');
    }
    if (linkUrl && !isValidHttpUrl(linkUrl)) {
        blockers.push('La URL del enlace no tiene un formato http/https válido.');
    }
    if (linkUrl && !plat.supportsClickableLink) {
        warnings.push(`${plat.label} no convierte enlaces en clicables en el pie; considera invitar al enlace en la biografía.`);
    }

    // 5) Fecha programada
    if (scheduledFor) {
        const dt = new Date(scheduledFor);
        if (!Number.isFinite(dt.getTime())) {
            blockers.push('La fecha y hora de programación no es válida.');
        } else if (dt.getTime() < Date.now() - 60_000) {
            blockers.push('La fecha de programación debe ser futura.');
        }
    }

    return { ok: blockers.length === 0, blockers, warnings, alternative: null };
};

export const validatePublicationForTargets = ({
    format,
    generalCopy = '',
    linkUrl = '',
    media = [],
    targets = [],
    accountsById = {},
}) => {
    const blockers = [];
    const warnings = [];
    const perAccount = {};

    if (!FORMAT_IDS.includes(format)) {
        blockers.push(`Formato no válido: ${format}`);
    }
    if (!Array.isArray(targets) || targets.length === 0) {
        blockers.push('Selecciona al menos una cuenta social de destino.');
    }

    for (const t of (targets || [])) {
        const acc = accountsById[t.accountId] || t.account || null;
        const platform = t.platform || acc?.platform;
        const effectiveFormat = t.formatOverride || format;
        const effectiveCopy = t.copy != null && t.copy !== '' ? t.copy : generalCopy;
        const effectiveLink = t.linkUrl != null ? t.linkUrl : linkUrl;
        const effectiveMedia = Array.isArray(t.mediaOverride) && t.mediaOverride.length > 0
            ? t.mediaOverride
            : media.filter(m => !m.targetPlatform || m.targetPlatform === 'all' || m.targetPlatform === platform);

        const res = validateTargetAgainstCapability({
            platform,
            format: effectiveFormat,
            copy: effectiveCopy,
            linkUrl: effectiveLink,
            media: effectiveMedia,
            account: acc,
            scheduledFor: t.scheduledFor || null,
        });
        perAccount[t.accountId || t.id || platform] = res;
        if (!res.ok) {
            for (const b of res.blockers) blockers.push(`${acc?.accountName || platform}: ${b}`);
        }
        for (const w of res.warnings) warnings.push(`${acc?.accountName || platform}: ${w}`);
    }

    return { ok: blockers.length === 0, blockers, warnings, perAccount };
};

// ── Clasificación de errores de Meta y política de reintentos ───────────────
// Códigos oficiales de Meta Graph API:
//   Temporales: 1 (unknown), 2 (service temp), 4 (app limit), 17 (user limit),
//     32 (page limit), 341 (app limit), 368 (temp policy/rate), 613 (rate),
//     HTTP 429, 5xx, timeouts/network, container IN_PROGRESS
//   Intervención: 190 (token expired/revoked), 10/200/294 (permissions),
//     100 (invalid param/media), 324 (missing image), 351/352 (video error),
//     36000/36003 (IG media/aspect error), 2207026/2207050/2207051 (IG account/policy)
const TRANSIENT_META_CODES = new Set([1, 2, 4, 17, 32, 341, 613, 80001, 80004]);
const INTERVENTION_META_CODES = new Set([10, 100, 102, 190, 200, 294, 324, 351, 352, 36000, 36001, 36003, 2207001, 2207026, 2207050, 2207051]);

export const classifyPublishError = ({ code = null, subcode = null, httpStatus = null, message = '', retryHint = false } = {}) => {
    const numCode = code != null ? Number(code) : null;
    const numStatus = httpStatus != null ? Number(httpStatus) : null;
    const msg = str(message).toLowerCase();

    if (retryHint || /in_progress|sigue procesando|processing/i.test(msg)) {
        return {
            category: 'transient',
            reason: 'Procesamiento multimedia en curso en Meta.',
            canRetryAutomatically: true,
            actionHint: 'El planificador reintentará automáticamente en unos minutos.',
        };
    }
    if (numCode === 190 || /token.*expir|session has expired|oauth|invalid oauth|error validating access token/i.test(msg)) {
        return {
            category: 'intervention',
            reason: 'Token expirado o revocado.',
            canRetryAutomatically: false,
            actionHint: 'Reconecta la cuenta en «Cuentas Sociales» y reintenta únicamente este destino.',
        };
    }
    if (numCode === 10 || numCode === 200 || numCode === 294 || /permission|permiso|not authorized|missing.*scope/i.test(msg)) {
        return {
            category: 'intervention',
            reason: 'Permisos insuficientes en Meta.',
            canRetryAutomatically: false,
            actionHint: 'Verifica los permisos de publicación en «Cuentas Sociales» y reautoriza la cuenta.',
        };
    }
    if (INTERVENTION_META_CODES.has(numCode) || /aspect ratio|unsupported.*format|archivo inválido|invalid media|account.*restricted/i.test(msg)) {
        return {
            category: 'intervention',
            reason: 'Archivo, formato o restricción de cuenta rechazada por Meta.',
            canRetryAutomatically: false,
            actionHint: 'Revisa el archivo, formato o restricciones de la cuenta y vuelve a intentar.',
        };
    }
    if (
        TRANSIENT_META_CODES.has(numCode)
        || numStatus === 429
        || (numStatus != null && numStatus >= 500)
        || numStatus === 0
        || /timeout|econnreset|enotfound|etimedout|fetch failed|rate limit|temporarily unavailable/i.test(msg)
    ) {
        return {
            category: 'transient',
            reason: 'Error temporal de conectividad o límite de solicitudes de Meta.',
            canRetryAutomatically: true,
            actionHint: 'Se aplicará reintento automático con espera progresiva.',
        };
    }
    return {
        category: 'intervention',
        reason: message || 'Error de publicación que requiere revisión.',
        canRetryAutomatically: false,
        actionHint: 'Revisa el detalle del error y reintenta cuando esté resuelto.',
    };
};

// Backoff exponencial controlado (minutos): intento 1 → 2m, 2 → 5m, 3 → 15m, 4 → 45m
export const RETRY_BACKOFF_MINUTES = [2, 5, 15, 45];
export const DEFAULT_MAX_ATTEMPTS = 4;

export const computeNextRetryAt = (attemptCount, now = new Date()) => {
    const idx = Math.max(0, Math.min(Number(attemptCount || 1) - 1, RETRY_BACKOFF_MINUTES.length - 1));
    const mins = RETRY_BACKOFF_MINUTES[idx];
    return new Date(now.getTime() + mins * 60_000);
};

// Política para publicaciones atrasadas tras una interrupción prolongada.
// Por defecto: si tiene más de 120 minutos de atraso, se pausa para revisión
// en lugar de publicar contenido desactualizado automáticamente.
export const DEFAULT_OVERDUE_GRACE_MINUTES = 120;

export const evaluateOverduePolicy = ({
    scheduledFor,
    now = new Date(),
    overduePolicy = 'pause',
    graceMinutes = DEFAULT_OVERDUE_GRACE_MINUTES,
}) => {
    if (!scheduledFor) return { overdue: false, action: 'execute', delayMinutes: 0 };
    const sched = new Date(scheduledFor);
    if (!Number.isFinite(sched.getTime())) return { overdue: false, action: 'execute', delayMinutes: 0 };
    const delayMinutes = Math.floor((now.getTime() - sched.getTime()) / 60_000);
    if (delayMinutes > graceMinutes && overduePolicy !== 'publish') {
        return {
            overdue: true,
            action: 'pause',
            delayMinutes,
            reason: `Publicación atrasada ${delayMinutes} min (supera el margen de ${graceMinutes} min). Pausada para evitar publicar contenido desactualizado sin confirmación.`,
        };
    }
    return { overdue: delayMinutes > graceMinutes, action: 'execute', delayMinutes };
};

// ¿Conviene usar programación nativa de Meta para este destino?
export const canUseNativeMetaSchedule = ({ platform, format, scheduledFor, now = new Date() }) => {
    const cap = getPlatformFormatCapability(platform, format);
    if (!cap?.supportsNativeSchedule || !scheduledFor) return false;
    const plat = PLATFORM_CAPABILITIES[platform];
    const diffMin = (new Date(scheduledFor).getTime() - now.getTime()) / 60_000;
    const minM = plat.nativeScheduleMinMinutes || 10;
    const maxM = (plat.nativeScheduleMaxDays || 30) * 24 * 60;
    // Dejamos margen de 15 min mínimo para evitar rechazos por reloj en Meta
    return diffMin >= Math.max(minM + 5, 15) && diffMin <= maxM - 60;
};

// Clave de idempotencia determinista por destino y contenido
export const buildTargetIdempotencyKey = ({ postId, accountId, format, copy, mediaUrls = [], scheduledFor = null }) => {
    const bucket = scheduledFor ? new Date(scheduledFor).toISOString().slice(0, 16) : 'immediate';
    const raw = JSON.stringify({
        postId: str(postId),
        accountId: str(accountId),
        format: str(format),
        copy: str(copy),
        media: (mediaUrls || []).map(str),
        bucket,
    });
    return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 40);
};

// Estado consolidado del SocialPost a partir de los estados de sus destinos
export const foldPostStatus = (targets = []) => {
    if (!Array.isArray(targets) || targets.length === 0) return 'draft';
    const states = targets.map(t => str(t.status));
    if (states.every(s => s === 'draft')) return 'draft';
    if (states.every(s => s === 'cancelled')) return 'cancelled';
    if (states.every(s => s === 'published')) return 'published';
    if (states.some(s => ['preparing', 'uploading', 'processing', 'publishing'].includes(s))) return 'publishing';
    if (states.some(s => s === 'published') && states.some(s => ['error', 'needs_intervention', 'overdue_paused', 'scheduled', 'pending'].includes(s))) {
        return 'partial';
    }
    if (states.some(s => s === 'scheduled' || s === 'pending')) return 'scheduled';
    if (states.some(s => s === 'overdue_paused')) return 'overdue_paused';
    if (states.some(s => s === 'needs_intervention')) return 'needs_intervention';
    if (states.some(s => s === 'error')) return 'error';
    return 'draft';
};

export const TARGET_STATUS_META = {
    draft:              { label: 'Borrador',              tone: 'slate' },
    pending:            { label: 'Pendiente',             tone: 'amber' },
    scheduled:          { label: 'Programada',            tone: 'indigo' },
    preparing:          { label: 'Preparando archivos',   tone: 'blue' },
    uploading:          { label: 'Subiendo contenido',    tone: 'blue' },
    processing:         { label: 'Procesando en Meta',    tone: 'blue' },
    publishing:         { label: 'Publicando',            tone: 'blue' },
    published:          { label: 'Publicado',             tone: 'emerald' },
    partial:            { label: 'Parcialmente publicado', tone: 'amber' },
    error:              { label: 'Error de publicación',  tone: 'red' },
    needs_intervention: { label: 'Requiere intervención', tone: 'rose' },
    overdue_paused:     { label: 'Atrasada (en pausa)',   tone: 'amber' },
    cancelled:          { label: 'Cancelada',             tone: 'slate' },
};

export default {
    PUBLISH_GRAPH_VERSION,
    PUBLISH_GRAPH_BASE,
    FORMAT_IDS,
    PLATFORM_IDS,
    FORMAT_META,
    EDITORIAL_COPY_RANGES,
    PLATFORM_CAPABILITIES,
    COPY_OBJECTIVES,
    COPY_TONES,
    COPY_LENGTHS,
    MASTER_COPY_SYSTEM_PROMPT,
    TARGET_STATUS_META,
    getPlatformFormatCapability,
    getEditorialRangeFor,
    countHashtags,
    isValidHttpUrl,
    validateTargetAgainstCapability,
    validatePublicationForTargets,
    classifyPublishError,
    computeNextRetryAt,
    evaluateOverduePolicy,
    canUseNativeMetaSchedule,
    buildTargetIdempotencyKey,
    foldPostStatus,
};
