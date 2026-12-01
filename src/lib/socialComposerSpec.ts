// ════════════════════════════════════════════════════════════════════════════
// Compositor Integral de Redes Sociales — Especificación Frontend (v4.1419.0)
//
// Espejo tipado de `server/lib/socialComposerSpec.js` para validación
// instantánea en vivo, indicadores editoriales vs técnicos y compatibilidad
// dinámica por formato y cuenta.
// ════════════════════════════════════════════════════════════════════════════

export type SocialFormat = 'image' | 'carousel' | 'video' | 'reel' | 'story' | 'text' | 'link';
export type SocialPlatform = 'facebook' | 'instagram';

export interface FormatCapability {
    supported: boolean;
    reason?: string;
    alternative?: string;
    minMedia: number;
    maxMedia: number;
    acceptedMediaTypes: ('image' | 'video')[];
    maxFileSizeMb?: number;
    minDurationSec?: number;
    maxDurationSec?: number;
    recommendedRatios?: string[];
    recommendedResolution?: string;
    supportsCover?: boolean;
    supportsCaption?: boolean;
    supportsLinkInCopy?: boolean;
    supportsNativeSchedule?: boolean;
    requiresLink?: boolean;
    apiMechanism?: string;
    notes?: string;
}

export interface PlatformCapability {
    platform: SocialPlatform;
    label: string;
    technicalCharLimit: number;
    technicalMaxHashtags?: number;
    recommendedMaxHashtags: number;
    supportsHashtags: boolean;
    supportsMentions: boolean;
    supportsClickableLink: boolean;
    compatibleAccountTypes: string[];
    requiredPermissions: string[];
    formats: Record<SocialFormat, FormatCapability>;
}

export const FORMAT_META: Record<SocialFormat, {
    id: SocialFormat;
    label: string;
    subtitle: string;
    description: string;
    recommendedRatios: { id: string; label: string }[];
}> = {
    image: {
        id: 'image',
        label: 'Imagen',
        subtitle: 'Publicación individual',
        description: 'Fotografía, pieza gráfica o infografía individual.',
        recommendedRatios: [
            { id: '1:1', label: '1:1 (1080 × 1080)' },
            { id: '4:5', label: '4:5 (1080 × 1350)' },
            { id: '1.91:1', label: 'Horizontal (1200 × 630)' },
        ],
    },
    carousel: {
        id: 'carousel',
        label: 'Carrusel',
        subtitle: 'Múltiples archivos',
        description: 'Secuencia deslizable en Instagram o multifoto en Facebook.',
        recommendedRatios: [
            { id: '1:1', label: '1:1 (1080 × 1080)' },
            { id: '4:5', label: '4:5 (1080 × 1350)' },
        ],
    },
    video: {
        id: 'video',
        label: 'Video',
        subtitle: 'Contenido audiovisual',
        description: 'Video horizontal, cuadrado o vertical para el feed.',
        recommendedRatios: [
            { id: '16:9', label: '16:9 (1920 × 1080)' },
            { id: '1:1', label: '1:1 (1080 × 1080)' },
            { id: '4:5', label: '4:5 (1080 × 1350)' },
        ],
    },
    reel: {
        id: 'reel',
        label: 'Reel',
        subtitle: 'Vertical 9:16',
        description: 'Video vertical inmersivo (1080 × 1920) para Reels.',
        recommendedRatios: [{ id: '9:16', label: '9:16 (1080 × 1920)' }],
    },
    story: {
        id: 'story',
        label: 'Historia',
        subtitle: 'Contenido temporal',
        description: 'Vertical 9:16 de 24 horas en plataformas compatibles.',
        recommendedRatios: [{ id: '9:16', label: '9:16 (1080 × 1920)' }],
    },
    text: {
        id: 'text',
        label: 'Texto',
        subtitle: 'Solo Facebook',
        description: 'Comunicado de texto sin archivos multimedia.',
        recommendedRatios: [],
    },
    link: {
        id: 'link',
        label: 'Enlace',
        subtitle: 'Noticia o evento',
        description: 'Tarjeta clicable a noticias, eventos, proyectos o campañas.',
        recommendedRatios: [],
    },
};

export const FORMAT_ORDER: SocialFormat[] = ['image', 'carousel', 'video', 'reel', 'story', 'text', 'link'];

export const EDITORIAL_COPY_RANGES: Record<string, { min: number; max: number; label: string }> = {
    story:            { min: 30,  max: 120, label: '30–120 caracteres (texto superpuesto)' },
    reel:             { min: 80,  max: 250, label: '80–250 caracteres' },
    video:            { min: 100, max: 400, label: '100–400 caracteres' },
    image:            { min: 150, max: 500, label: '150–500 caracteres' },
    carousel:         { min: 200, max: 600, label: '200–600 caracteres' },
    text:             { min: 120, max: 600, label: '120–600 caracteres' },
    link:             { min: 150, max: 500, label: '150–500 caracteres' },
    event_invitation: { min: 200, max: 500, label: '200–500 caracteres' },
    fundraising:      { min: 250, max: 700, label: '250–700 caracteres' },
    institutional:    { min: 250, max: 800, label: '250–800 caracteres' },
};

export const PLATFORM_CAPABILITIES: Record<SocialPlatform, PlatformCapability> = {
    facebook: {
        platform: 'facebook',
        label: 'Facebook',
        technicalCharLimit: 63206,
        recommendedMaxHashtags: 5,
        supportsHashtags: true,
        supportsMentions: true,
        supportsClickableLink: true,
        compatibleAccountTypes: ['Página de Facebook'],
        requiredPermissions: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
        formats: {
            image: {
                supported: true, minMedia: 1, maxMedia: 1, acceptedMediaTypes: ['image'],
                maxFileSizeMb: 10, recommendedRatios: ['1:1', '4:5', '1.91:1'],
                supportsCover: false, supportsCaption: true, supportsLinkInCopy: true, supportsNativeSchedule: true,
            },
            carousel: {
                supported: true, minMedia: 2, maxMedia: 10, acceptedMediaTypes: ['image'],
                maxFileSizeMb: 10, recommendedRatios: ['1:1', '4:5'],
                supportsCover: false, supportsCaption: true, supportsLinkInCopy: true, supportsNativeSchedule: true,
                notes: 'En Facebook se publica como multifoto (attached_media). Sólo admite imágenes.',
            },
            video: {
                supported: true, minMedia: 1, maxMedia: 1, acceptedMediaTypes: ['video'],
                minDurationSec: 1, maxDurationSec: 14400, maxFileSizeMb: 1024,
                recommendedRatios: ['16:9', '1:1', '4:5'],
                supportsCover: true, supportsCaption: true, supportsLinkInCopy: true, supportsNativeSchedule: true,
            },
            reel: {
                supported: true, minMedia: 1, maxMedia: 1, acceptedMediaTypes: ['video'],
                minDurationSec: 3, maxDurationSec: 90, maxFileSizeMb: 1024,
                recommendedResolution: '1080 × 1920 (9:16)', recommendedRatios: ['9:16'],
                supportsCover: false, supportsCaption: true, supportsLinkInCopy: true, supportsNativeSchedule: false,
            },
            story: {
                supported: true, minMedia: 1, maxMedia: 1, acceptedMediaTypes: ['image', 'video'],
                minDurationSec: 3, maxDurationSec: 60, maxFileSizeMb: 100,
                recommendedResolution: '1080 × 1920 (9:16)', recommendedRatios: ['9:16'],
                supportsCover: false, supportsCaption: false, supportsLinkInCopy: false, supportsNativeSchedule: false,
                notes: 'Meta Stories API no acepta campo de texto separado: el texto debe ir integrado en la pieza visual.',
            },
            text: {
                supported: true, minMedia: 0, maxMedia: 0, acceptedMediaTypes: [],
                supportsCover: false, supportsCaption: true, supportsLinkInCopy: true, supportsNativeSchedule: true,
            },
            link: {
                supported: true, minMedia: 0, maxMedia: 0, acceptedMediaTypes: [],
                requiresLink: true, supportsCover: false, supportsCaption: true, supportsLinkInCopy: true, supportsNativeSchedule: true,
            },
        },
    },
    instagram: {
        platform: 'instagram',
        label: 'Instagram',
        technicalCharLimit: 2200,
        technicalMaxHashtags: 30,
        recommendedMaxHashtags: 8,
        supportsHashtags: true,
        supportsMentions: true,
        supportsClickableLink: false,
        compatibleAccountTypes: ['Instagram Business', 'Instagram Creator'],
        requiredPermissions: ['instagram_basic', 'instagram_content_publish'],
        formats: {
            image: {
                supported: true, minMedia: 1, maxMedia: 1, acceptedMediaTypes: ['image'],
                maxFileSizeMb: 8, recommendedRatios: ['1:1', '4:5', '1.91:1'],
                supportsCover: false, supportsCaption: true, supportsLinkInCopy: false, supportsNativeSchedule: false,
            },
            carousel: {
                supported: true, minMedia: 2, maxMedia: 10, acceptedMediaTypes: ['image', 'video'],
                minDurationSec: 3, maxDurationSec: 60, maxFileSizeMb: 100, recommendedRatios: ['1:1', '4:5'],
                supportsCover: false, supportsCaption: true, supportsLinkInCopy: false, supportsNativeSchedule: false,
                notes: 'Todos los elementos se adaptan a la proporción del primer archivo (4:5 a 1.91:1).',
            },
            video: {
                supported: true, minMedia: 1, maxMedia: 1, acceptedMediaTypes: ['video'],
                minDurationSec: 3, maxDurationSec: 900, maxFileSizeMb: 1024,
                recommendedRatios: ['9:16', '4:5', '1:1'],
                supportsCover: true, supportsCaption: true, supportsLinkInCopy: false, supportsNativeSchedule: false,
            },
            reel: {
                supported: true, minMedia: 1, maxMedia: 1, acceptedMediaTypes: ['video'],
                minDurationSec: 3, maxDurationSec: 900, maxFileSizeMb: 1024,
                recommendedResolution: '1080 × 1920 (9:16)', recommendedRatios: ['9:16'],
                supportsCover: true, supportsCaption: true, supportsLinkInCopy: false, supportsNativeSchedule: false,
            },
            story: {
                supported: true, minMedia: 1, maxMedia: 1, acceptedMediaTypes: ['image', 'video'],
                minDurationSec: 3, maxDurationSec: 60, maxFileSizeMb: 100,
                recommendedResolution: '1080 × 1920 (9:16)', recommendedRatios: ['9:16'],
                supportsCover: false, supportsCaption: false, supportsLinkInCopy: false, supportsNativeSchedule: false,
                notes: 'Requiere cuenta Profesional (Empresa o Creador). No admite pie de texto ni stickers clicables por API.',
            },
            text: {
                supported: false,
                reason: 'Instagram no permite publicaciones únicamente de texto mediante la API de Meta.',
                alternative: 'Usa «Imagen» o «Carrusel», o publica este texto únicamente en Facebook.',
                minMedia: 1, maxMedia: 0, acceptedMediaTypes: [],
            },
            link: {
                supported: false,
                reason: 'Instagram no admite tarjetas ni enlaces clicables en el feed mediante Graph API.',
                alternative: 'Publica el enlace en Facebook y personaliza Instagram con una Imagen o Reel.',
                minMedia: 1, maxMedia: 0, acceptedMediaTypes: [],
            },
        },
    },
};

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

export const STATUS_BADGES: Record<string, { label: string; className: string }> = {
    draft:              { label: 'Borrador',              className: 'bg-slate-100 text-slate-700 border-slate-200' },
    pending:            { label: 'Pendiente',             className: 'bg-amber-50 text-amber-700 border-amber-200' },
    scheduled:          { label: 'Programada',            className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
    preparing:          { label: 'Preparando archivos',   className: 'bg-blue-50 text-blue-700 border-blue-200' },
    uploading:          { label: 'Subiendo contenido',    className: 'bg-blue-50 text-blue-700 border-blue-200' },
    processing:         { label: 'Procesando en Meta',    className: 'bg-sky-50 text-sky-700 border-sky-200' },
    publishing:         { label: 'Publicando',            className: 'bg-blue-50 text-blue-700 border-blue-200' },
    published:          { label: 'Publicado',             className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    partial:            { label: 'Parcialmente publicado', className: 'bg-amber-50 text-amber-800 border-amber-200' },
    error:              { label: 'Error de publicación',  className: 'bg-red-50 text-red-700 border-red-200' },
    needs_intervention: { label: 'Requiere intervención', className: 'bg-rose-50 text-rose-700 border-rose-200' },
    overdue_paused:     { label: 'Atrasada (en pausa)',   className: 'bg-orange-50 text-orange-700 border-orange-200' },
    cancelled:          { label: 'Cancelada',             className: 'bg-gray-100 text-gray-500 border-gray-200' },
};

export const COMMON_TIMEZONES = [
    { id: 'America/Bogota',                label: 'Colombia (America/Bogota, UTC-5)' },
    { id: 'America/Mexico_City',           label: 'México (America/Mexico_City)' },
    { id: 'America/Lima',                  label: 'Perú (America/Lima)' },
    { id: 'America/Santiago',              label: 'Chile (America/Santiago)' },
    { id: 'America/Argentina/Buenos_Aires', label: 'Argentina (Buenos Aires)' },
    { id: 'America/New_York',              label: 'EE. UU. Este (New York)' },
    { id: 'Europe/Madrid',                 label: 'España (Europe/Madrid)' },
    { id: 'UTC',                           label: 'UTC' },
];

export function countHashtags(text: string): number {
    if (!text) return 0;
    const m = text.match(/#[\p{L}\p{N}_]+/gu);
    return m ? m.length : 0;
}

export function formatBytes(bytes?: number | null): string {
    if (!bytes || bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(sec?: number | null): string {
    if (sec == null || !Number.isFinite(sec)) return '—';
    const total = Math.round(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatRatioLabel(w?: number | null, h?: number | null): string {
    if (!w || !h || h <= 0) return '—';
    const r = w / h;
    if (Math.abs(r - 1) < 0.05) return '1:1';
    if (Math.abs(r - 0.8) < 0.05) return '4:5';
    if (Math.abs(r - 9 / 16) < 0.05) return '9:16';
    if (Math.abs(r - 16 / 9) < 0.08) return '16:9';
    if (Math.abs(r - 1.91) < 0.1) return '1.91:1';
    return `${r.toFixed(2)}:1`;
}
