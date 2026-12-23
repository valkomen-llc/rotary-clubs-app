import { DEFAULT_TIPOS } from './rotaryEnAccionSpec.ts';

export type Align = 'left' | 'center' | 'right';

// Espaciado vertical por bloque (v4.1170, opcional: ausente = 0).
export interface BlockPad { padTop?: number; padBottom?: number; }
export type BlockWeight = '300' | '400' | '500' | '600' | '700' | '800' | 'normal' | 'bold';

export type SocialNetwork = 'facebook' | 'instagram' | 'x' | 'linkedin' | 'youtube' | 'whatsapp' | 'web';

export interface BaseBlock extends BlockPad {
    id: string;
    isProtected?: boolean; // Componente institucional protegido (no deformable ni alterable por IA)
    isLocked?: boolean;
    label?: string; // Etiqueta legible (ej: "Encabezado Institucional", "Cuerpo de Campaña")
    globalKey?: string; // Clave de bloque global ('rotary_header' | 'rotary_footer' | 'rotary_signature' | 'rotary_areas_focus')
}

export interface HeadingBlock extends BaseBlock {
    type: 'heading';
    text: string;
    level: 1 | 2 | 3;
    align: Align;
    color: string;
    weight?: BlockWeight;
    fontFamily?: string;
    fontWeight?: BlockWeight;
    fontSize?: number;
    lineHeight?: number;
    letterSpacing?: number | string;
}

export interface TextBlock extends BaseBlock {
    type: 'text';
    text: string;
    align: Align;
    color: string;
    size: number;
    weight?: BlockWeight;
    fontFamily?: string;
    fontWeight?: BlockWeight;
    lineHeight?: number;
    letterSpacing?: number | string;
}

export interface ImageBlock extends BaseBlock { type: 'image'; url: string; alt: string; href: string; align: Align; width: number; radius: number; }

export interface ButtonBlock extends BaseBlock {
    type: 'button';
    text: string;
    href: string;
    bg: string;
    color: string;
    align: Align;
    radius: number;
    fontFamily?: string;
    fontWeight?: BlockWeight;
    fontSize?: number;
    lineHeight?: number;
    letterSpacing?: number | string;
}

export interface DividerBlock extends BaseBlock { type: 'divider'; color: string; thickness: number; }
export interface SpacerBlock extends BaseBlock { type: 'spacer'; height: number; }
export interface SocialLink { network: SocialNetwork; url: string; }
export interface SocialBlock extends BaseBlock { type: 'social'; align: Align; links: SocialLink[]; color: string; }
export interface VideoBlock extends BaseBlock { type: 'video'; url: string; thumbnail: string; title: string; align: Align; }
export interface HtmlBlock extends BaseBlock { type: 'html'; html: string; }
export interface ColumnCell { kind: 'text' | 'image'; text?: string; url?: string; href?: string; alt?: string; color?: string; }
export interface ColumnsBlock extends BaseBlock { type: 'columns'; left: ColumnCell; right: ColumnCell; }
export interface MenuItem { label: string; url: string; }
export interface MenuBlock extends BaseBlock { type: 'menu'; items: MenuItem[]; align: Align; color: string; size: number; }
export interface TableRow { cells: string[]; }
export interface TableBlock extends BaseBlock {
    type: 'table';
    headers?: string[];
    rows: TableRow[];
    borderColor?: string;
    headerBg?: string;
    headerColor?: string;
    textColor?: string;
    align?: Align;
}

export type SocialIconStyle = 'white' | 'black' | 'color';

export interface FooterSocialLink {
    network: string; // 'instagram' | 'facebook' | 'youtube' | 'linkedin' | 'tiktok' | 'x' | 'whatsapp' | 'web' | string;
    url: string;
    label?: string;
    customIconUrl?: string;
}

export const DEFAULT_FOOTER_SOCIAL_LINKS: FooterSocialLink[] = [
    { network: 'instagram', url: 'https://instagram.com', label: 'Instagram' },
    { network: 'facebook', url: 'https://facebook.com', label: 'Facebook' },
    { network: 'youtube', url: 'https://youtube.com', label: 'YouTube' },
    { network: 'linkedin', url: 'https://linkedin.com', label: 'LinkedIn' },
    { network: 'x', url: 'https://x.com', label: 'X (Twitter)' },
    { network: 'web', url: 'https://app.clubplatform.org/rotary-en-accion', label: 'Rotary en Acción' },
];

export interface GlobalBlockItem extends BaseBlock {
    type: 'global';
    globalKey: string;
    title?: string;
    subtitle?: string;
    badge?: string;
    logoUrl?: string;
    logoMaxWidth?: number;
    logoMaxHeight?: number;
    /** Alto EXACTO del logo en px (v4.1448.0). Los máximos sólo limitaban y
     *  no agrandaban un logo pequeño; con este valor el logo crece o se
     *  achica de verdad, conservando la proporción (ancho automático). */
    logoHeight?: number;
    bgGradient?: string;
    bgColor?: string;
    textColor?: string;
    whatsappUrl?: string;
    whatsappText?: string;
    showWhatsapp?: boolean;
    showWhatsappIcon?: boolean;
    whatsappColor?: string;
    whatsappFontSize?: number;
    whatsappFontWeight?: '400' | '600' | '700';
    whatsappAlign?: Align;
    motto?: string;
    footerText?: string;
    showAreas?: boolean;
    showSocial?: boolean;
    socialLinks?: FooterSocialLink[];
    socialIconStyle?: SocialIconStyle;
    socialIconSize?: number;
    socialIconGap?: number;
    socialAlign?: Align;
    customHtml?: string;
    padding?: string;
    borderColor?: string;
    align?: Align;
    // Fondo y Degradados (Sólido / Degradado)
    bgType?: 'solid' | 'gradient';
    bgGradientStart?: string;
    bgGradientEnd?: string;
    bgGradientAngle?: number;
    bgGradientType?: 'linear' | 'radial';
    titleColor?: string;
    subtitleColor?: string;
    linkColor?: string;
    // CTA Promocional Club Platform (Shopify-style)
    buttonText?: string;
    buttonHref?: string;
    buttonBg?: string;
    buttonColor?: string;
    buttonRadius?: number;
    enabled?: boolean;
}

export type Block =
    | HeadingBlock | TextBlock | ImageBlock | ButtonBlock | DividerBlock
    | SpacerBlock | SocialBlock | VideoBlock | HtmlBlock | ColumnsBlock
    | MenuBlock | TableBlock | GlobalBlockItem;

export type BlockType = Block['type'];

export interface EmailSettings {
    bg: string;          // fondo exterior
    contentBg: string;   // fondo del contenedor
    font: string;        // familia tipográfica
    textColor: string;   // color de texto base
    linkColor: string;   // color de enlaces
    width: number;       // ancho del contenido (px)
}

export interface EmailDesign {
    version: 1;
    settings: EmailSettings;
    blocks: Block[];
}

export const DEFAULT_SETTINGS: EmailSettings = {
    bg: '#0d233a',
    contentBg: '#ffffff',
    font: "'Open Sans', Helvetica, Arial, sans-serif",
    textColor: '#334155',
    linkColor: '#013388',
    width: 600,
};

export const FONT_OPTIONS = [
    { value: "'Open Sans', Helvetica, Arial, sans-serif", label: 'Open Sans (Institucional Rotary & Club Platform)' },
    { value: "Arial, Helvetica, sans-serif", label: 'Arial' },
    { value: "Helvetica, Arial, sans-serif", label: 'Helvetica' },
    { value: "Georgia, 'Times New Roman', serif", label: 'Georgia' },
    { value: "Verdana, Geneva, sans-serif", label: 'Verdana' },
    { value: "'Trebuchet MS', Tahoma, sans-serif", label: 'Trebuchet MS' },
    { value: "Tahoma, Verdana, sans-serif", label: 'Tahoma' },
];

export const FONT_WEIGHT_OPTIONS = [
    { value: '300', label: 'Light (300)' },
    { value: '400', label: 'Regular (400)' },
    { value: '500', label: 'Medium (500)' },
    { value: '600', label: 'SemiBold (600)' },
    { value: '700', label: 'Bold (700)' },
    { value: '800', label: 'ExtraBold (800)' },
];

export const LINE_HEIGHT_OPTIONS = [
    { value: 1.15, label: '1.15 (Muy Compacto)' },
    { value: 1.25, label: '1.25 (Encabezados)' },
    { value: 1.4, label: '1.4 (Compacto)' },
    { value: 1.5, label: '1.5 (Estándar)' },
    { value: 1.6, label: '1.6 (Lectura Óptima)' },
    { value: 1.8, label: '1.8 (Aireado)' },
];

let _idc = 0;
export const newId = (): string => {
    try {
        if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return (crypto as Crypto).randomUUID();
    } catch { /* noop */ }
    _idc += 1;
    return `b_${Date.now().toString(36)}_${_idc}`;
};

// Fábrica de bloques nuevos con valores por defecto sensatos.
export const makeBlock = (type: BlockType): Block => {
    const id = newId();
    switch (type) {
        case 'heading': return { id, type, text: 'Título de la sección', level: 2, align: 'left', color: '#111827' };
        case 'text': return { id, type, text: 'Escribe aquí tu mensaje. Puedes usar varios párrafos separándolos con una línea en blanco.', align: 'left', color: '#333333', size: 15 };
        case 'image': return { id, type, url: '', alt: '', href: '', align: 'center', width: 100, radius: 8 };
        case 'button': return { id, type, text: 'Ver más', href: 'https://', bg: '#013388', color: '#ffffff', align: 'center', radius: 8 };
        case 'divider': return { id, type, color: '#e5e7eb', thickness: 1 };
        case 'spacer': return { id, type, height: 24 };
        case 'social': return { id, type, align: 'center', color: '#013388', links: [{ network: 'facebook', url: 'https://' }, { network: 'instagram', url: 'https://' }, { network: 'web', url: 'https://' }] };
        case 'video': return { id, type, url: 'https://', thumbnail: '', title: 'Ver el video', align: 'center' };
        case 'html': return { id, type, html: '<p>Bloque HTML libre…</p>' };
        case 'columns': return { id, type, left: { kind: 'text', text: 'Columna izquierda', color: '#333333' }, right: { kind: 'text', text: 'Columna derecha', color: '#333333' } };
        case 'table': return {
            id, type,
            headers: ['Área de Enfoque', 'Proyectos'],
            rows: [
                { cells: ['Agua y Saneamiento', '3 iniciativas'] },
                { cells: ['Salud Materno-Infantil', '2 jornadas'] },
                { cells: ['Educación Básica', '4 becas'] }
            ],
            borderColor: '#e2e8f0',
            headerBg: '#013388',
            headerColor: '#ffffff',
            textColor: '#334155',
            align: 'left'
        };
        case 'menu': return {
            id, type,
            items: [
                { label: 'Rotary en Acción', url: 'https://app.clubplatform.org/rotary-en-accion' },
                { label: 'Distrito 4271', url: 'https://app.clubplatform.org' },
                { label: 'Distrito 4281', url: 'https://app.clubplatform.org' },
                { label: 'Contacto', url: 'https://app.clubplatform.org' }
            ],
            align: 'center',
            color: '#013388',
            size: 13
        };
        case 'global': return {
            id, type,
            globalKey: 'rotary_header',
            label: 'Cabecera Institucional Adaptable',
            isProtected: true,
            logoUrl: '',
            logoMaxWidth: 240,
            logoMaxHeight: 60,
            align: 'center',
            bgColor: '#ffffff',
            padding: '24px 20px',
        };
        default: return { id, type: 'text', text: '', align: 'left', color: '#333333', size: 15 } as TextBlock;
    }
};

export const BLOCK_LABELS: Record<BlockType, string> = {
    heading: 'Encabezado',
    text: 'Párrafo',
    image: 'Imagen',
    button: 'Botón',
    columns: 'Columnas',
    divider: 'Separador',
    spacer: 'Espaciado',
    social: 'Redes sociales',
    video: 'Video',
    html: 'HTML propio',
    table: 'Tabla',
    menu: 'Menú enlaces',
    global: 'Bloque Global',
};

export const DEFAULT_DESIGN: EmailDesign = {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    blocks: [
        { id: newId(), type: 'heading', text: '¡Hola! 👋', level: 2, align: 'left', color: '#111827' },
        { id: newId(), type: 'text', text: 'Escribe aquí el contenido de tu campaña. Usa la barra de bloques para agregar imágenes, botones, columnas y más.', align: 'left', color: '#333333', size: 15 },
        { id: newId(), type: 'button', text: 'Ver más', href: 'https://', bg: '#0c3c7c', color: '#ffffff', align: 'center', radius: 8 },
    ],
};

// ---------- Renderizado a HTML email-safe ----------

const esc = (s: string): string =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Alto exacto del logo de la cabecera o del pie (v4.1448.0): 16–240 px, o
 *  null si no se fijó (entonces rigen los máximos de siempre). */
export const logoHeightOf = (b: { logoHeight?: unknown }): number | null => {
    const n = Number(b?.logoHeight);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.round(Math.min(240, Math.max(16, n)));
};

const safeUrl = (u: string): string => {
    const v = String(u || '').trim();
    if (/^(https?:|mailto:|tel:)/i.test(v)) return v.replace(/"/g, '%22');
    if (v.startsWith('#') || v === '') return v;
    return `https://${v.replace(/"/g, '%22')}`;
};

/**
 * Comprueba si una cadena contiene marcas HTML enriquecidas (p, strong, b, em, span, etc.)
 */
export const isRichTextHtml = (str?: string | null): boolean => {
    if (!str || typeof str !== 'string') return false;
    return /<\/?(p|div|span|strong|b|em|i|u|s|strike|del|sup|sub|a|ul|ol|li|br|h[1-6]|blockquote)\b[^>]*>/i.test(str);
};

/**
 * Sanitiza y normaliza HTML enriquecido para garantizar compatibilidad estricta con clientes
 * de correo (Gmail, Outlook, Apple Mail) y proteger contra scripts maliciosos.
 */
export const sanitizeRichTextHtml = (html?: string | null): string => {
    if (!html || typeof html !== 'string') return '';
    let clean = html;

    // 1. Eliminar etiquetas no permitidas o peligrosas (scripts, styles, iframes, formularios, inputs, etc.)
    clean = clean.replace(/<script[\s\S]*?<\/script>/gi, '');
    clean = clean.replace(/<style[\s\S]*?<\/style>/gi, '');
    clean = clean.replace(/<iframe[\s\S]*?<\/iframe>/gi, '');
    clean = clean.replace(/<object[\s\S]*?<\/object>/gi, '');
    clean = clean.replace(/<embed[\s\S]*?<\/embed>/gi, '');
    clean = clean.replace(/<form[\s\S]*?<\/form>/gi, '');
    clean = clean.replace(/<input[\s\S]*?>/gi, '');
    clean = clean.replace(/<button[\s\S]*?<\/button>/gi, '');

    // 2. Eliminar eventos JS inline (onclick, onerror, onload, etc.)
    clean = clean.replace(/\son[a-z]+\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gi, '');

    // 3. Eliminar protocolos peligrosos en enlaces (javascript:, data:text/html, etc.)
    clean = clean.replace(/\shref\s*=\s*["']?\s*(?:javascript|vbscript|data):[^"'>\s]*/gi, ' href="#"');

    // 4. Normalizar enlaces <a> para que tengan target="_blank" y rel="noopener noreferrer"
    clean = clean.replace(/<a(\s+[^>]*)?>/gi, (match, attrs = '') => {
        let cleanAttrs = attrs;
        if (!/target\s*=/i.test(cleanAttrs)) {
            cleanAttrs += ' target="_blank"';
        }
        if (!/rel\s*=/i.test(cleanAttrs)) {
            cleanAttrs += ' rel="noopener noreferrer"';
        }
        return `<a${cleanAttrs}>`;
    });

    // 5. Garantizar márgenes e interlineado compatibles con Outlook y Gmail en párrafos <p>
    clean = clean.replace(/<p(\s+[^>]*)?>/gi, (match, attrs = '') => {
        if (!attrs || !attrs.trim()) {
            return `<p style="margin:0 0 12px 0;line-height:inherit">`;
        }
        if (/style\s*=\s*["']([^"']*)["']/i.test(attrs)) {
            return match.replace(/style\s*=\s*["']([^"']*)["']/i, (_m, s) => {
                let mergedStyle = s.trim();
                if (!/margin/i.test(mergedStyle)) {
                    mergedStyle = `margin:0 0 12px 0;` + (mergedStyle ? `${mergedStyle}` : '');
                }
                if (!/line-height/i.test(mergedStyle)) {
                    mergedStyle = (mergedStyle ? `${mergedStyle};` : '') + `line-height:inherit`;
                }
                return `style="${mergedStyle}"`;
            });
        }
        return `<p style="margin:0 0 12px 0;line-height:inherit"${attrs}>`;
    });

    // 6. Asegurar estilos compatibles para listas <ul>, <ol> y <li>
    clean = clean.replace(/<ul(\s+[^>]*)?>/gi, (match, attrs = '') => {
        if (/style\s*=/i.test(attrs)) return match;
        return `<ul style="margin:0 0 12px 0;padding-left:24px;list-style-type:disc"${attrs}>`;
    });
    clean = clean.replace(/<ol(\s+[^>]*)?>/gi, (match, attrs = '') => {
        if (/style\s*=/i.test(attrs)) return match;
        return `<ol style="margin:0 0 12px 0;padding-left:24px;list-style-type:decimal"${attrs}>`;
    });
    clean = clean.replace(/<li(\s+[^>]*)?>/gi, (match, attrs = '') => {
        if (/style\s*=/i.test(attrs)) return match;
        return `<li style="margin-bottom:4px"${attrs}>`;
    });

    // 7. Asegurar estilo para blockquotes si existen
    clean = clean.replace(/<blockquote(\s+[^>]*)?>/gi, (match, attrs = '') => {
        if (/style\s*=/i.test(attrs)) return match;
        return `<blockquote style="border-left:3px solid #005a9c;margin:12px 0;padding-left:12px;color:#475569;font-style:italic"${attrs}>`;
    });

    return clean;
};

// Convierte texto (plano o enriquecido con HTML) a HTML seguro para emails.
export const textToHtml = (text: string): string => {
    if (!text || typeof text !== 'string') return '';
    if (isRichTextHtml(text)) {
        return sanitizeRichTextHtml(text);
    }
    return esc(text)
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `<p style="margin:0 0 12px 0;line-height:inherit">${p.replace(/\n/g, '<br>')}</p>`)
        .join('');
};

const SOCIAL_LABEL: Record<SocialNetwork, string> = {
    facebook: 'f', instagram: 'IG', x: 'X', linkedin: 'in', youtube: '▶', whatsapp: 'WA', web: '🌐',
};
const SOCIAL_NAME: Record<SocialNetwork, string> = {
    facebook: 'Facebook', instagram: 'Instagram', x: 'X', linkedin: 'LinkedIn', youtube: 'YouTube', whatsapp: 'WhatsApp', web: 'Sitio web',
};

const num = (v: unknown, fb: number): number => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 120 ? n : fb;
};

export interface SiteBrandingContext {
    siteLogo?: string | null;
    siteName?: string | null;
    siteType?: string | null;
    isMainPlatform?: boolean;
    platformLogo?: string | null;
    domain?: string | null;
    publicUrl?: string | null;
    rotaryEnAccionUrl?: string | null;
}

export interface ResolvedLogoResult {
    url?: string;
    logoUrl?: string | null;
    text?: string;
    siteName?: string | null;
    alt?: string;
    source: 'custom' | 'template_custom' | 'site_settings' | 'platform_default' | 'typography' | 'site_name';
}

/**
 * Resuelve dinámicamente la URL pública del formulario de Rotary en Acción
 * según la configuración institucional del sitio activo donde se ejecuta la campaña.
 *
 * Prioridades:
 * 1. Sobrescritura manual explícita (rotaryEnAccionUrl), descartando subdominios técnicos internos si hay dominio propio.
 * 2. Distrito 4281: mapea cualquier alias o entidad distrital 4281 al dominio verificado oficial https://rotary4281.org/rotary-en-accion.
 * 3. Dominio público personalizado verificado del sitio (excluyendo subdominios internos *.clubplatform.org).
 * 4. publicUrl del sitio activo si tiene dominio personalizado.
 * 5. Subdominio técnico específico de club si no tiene dominio propio aún.
 * 6. Fallback universal al entorno oficial de Club Platform.
 */
export const resolveSiteRotaryEnAccionUrl = (siteContext?: SiteBrandingContext): string => {
    // 1. Si se configuró manualmente una URL explícita (sobrescritura por usuario)
    if (siteContext?.rotaryEnAccionUrl && typeof siteContext.rotaryEnAccionUrl === 'string' && siteContext.rotaryEnAccionUrl.trim()) {
        const customUrl = siteContext.rotaryEnAccionUrl.trim();
        // Si no es un subdominio técnico interno obsoleto de distrito-4281, respetar la sobrescritura
        if (!customUrl.includes('distrito-4281-de-rotary-international.clubplatform.org')) {
            return customUrl;
        }
    }

    const rawDomain = (siteContext?.domain || '').toLowerCase().trim();
    const rawPublicUrl = (siteContext?.publicUrl || '').toLowerCase().trim();
    const siteName = (siteContext?.siteName || '').toLowerCase().trim();

    // 2. Detección unívoca de Distrito 4281 (dominio verificado oficial: rotary4281.org)
    const isD4281 = rawDomain.includes('4281') ||
        rawPublicUrl.includes('4281') ||
        siteName.includes('4281') ||
        rawDomain.includes('distrito-4281');

    if (isD4281) {
        return 'https://rotary4281.org/rotary-en-accion';
    }

    // 3. Dominio público personalizado del sitio (excluyendo subdominios técnicos *.clubplatform.org)
    const cleanDomain = rawDomain.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    const isTechnicalSubdomain = cleanDomain.endsWith('.clubplatform.org') || cleanDomain === 'clubplatform.org';

    if (cleanDomain && !isTechnicalSubdomain) {
        return `https://${cleanDomain}/rotary-en-accion`;
    }

    // 4. publicUrl personalizada que no sea subdominio técnico interno
    if (rawPublicUrl) {
        const cleanPublic = rawPublicUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/^www\./, '');
        if (cleanPublic && !cleanPublic.endsWith('.clubplatform.org') && cleanPublic !== 'clubplatform.org') {
            return `https://${cleanPublic}/rotary-en-accion`;
        }
    }

    // 5. Subdominio técnico individual de un club (no central)
    if (cleanDomain && cleanDomain.endsWith('.clubplatform.org') && cleanDomain !== 'app.clubplatform.org' && cleanDomain !== 'clubplatform.org') {
        return `https://${cleanDomain}/rotary-en-accion`;
    }

    // 6. Entorno central / Fallback universal
    return 'https://app.clubplatform.org/rotary-en-accion';
};

/**
 * Resuelve la URL pública de la landing de activación de club (/activar-mi-club) según el sitio activo.
 * Respeta prioritariamente el dominio público personalizado verificado del sitio y evita subdominios técnicos.
 */
export const resolveSiteActivarClubUrl = (siteContext?: SiteBrandingContext, queryParams?: Record<string, string>): string => {
    let baseUrl = '';

    const rawDomain = (siteContext?.domain || '').toLowerCase().trim();
    const rawPublicUrl = (siteContext?.publicUrl || '').toLowerCase().trim();
    const siteName = (siteContext?.siteName || '').toLowerCase().trim();

    // 1. Detección unívoca de Distrito 4281 (dominio verificado oficial: rotary4281.org)
    const isD4281 = rawDomain.includes('4281') ||
        rawPublicUrl.includes('4281') ||
        siteName.includes('4281') ||
        rawDomain.includes('distrito-4281');

    if (isD4281) {
        baseUrl = 'https://rotary4281.org/activar-mi-club';
    } else {
        // 2. Dominio público personalizado del sitio (excluyendo subdominios técnicos *.clubplatform.org)
        const cleanDomain = rawDomain.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
        const isTechnicalSubdomain = cleanDomain.endsWith('.clubplatform.org') || cleanDomain === 'clubplatform.org';

        if (cleanDomain && !isTechnicalSubdomain) {
            baseUrl = `https://${cleanDomain}/activar-mi-club`;
        } else if (rawPublicUrl) {
            const cleanPublic = rawPublicUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/^www\./, '');
            if (cleanPublic && !cleanPublic.endsWith('.clubplatform.org') && cleanPublic !== 'clubplatform.org') {
                baseUrl = `https://${cleanPublic}/activar-mi-club`;
            }
        } else if (cleanDomain && cleanDomain.endsWith('.clubplatform.org') && cleanDomain !== 'app.clubplatform.org' && cleanDomain !== 'clubplatform.org') {
            baseUrl = `https://${cleanDomain}/activar-mi-club`;
        }
    }

    if (!baseUrl) {
        const win = typeof globalThis !== 'undefined' && 'window' in globalThis ? (globalThis as any).window : null;
        if (win && win.location?.origin && !win.location.origin.includes('localhost')) {
            baseUrl = `${win.location.origin}/activar-mi-club`;
        } else {
            baseUrl = 'https://rotary4281.org/activar-mi-club';
        }
    }

    if (queryParams && Object.keys(queryParams).length > 0) {
        const sp = new URLSearchParams();
        for (const [k, v] of Object.entries(queryParams)) {
            if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
        }
        const qs = sp.toString();
        if (qs) baseUrl += (baseUrl.includes('?') ? '&' : '?') + qs;
    }

    return baseUrl;
};

/**
 * Obtiene el contexto institucional activo del sitio actual desde el entorno / almacenamiento local
 * cuando no se pasa un siteContext explícito. Reutiliza la arquitectura multitenant del sistema.
 */
export const getActiveSiteBrandingContext = (): SiteBrandingContext => {
    const win = typeof globalThis !== 'undefined' && 'window' in globalThis ? (globalThis as any).window : null;
    if (!win) {
        return { isMainPlatform: false, siteName: 'Rotary', rotaryEnAccionUrl: 'https://app.clubplatform.org/rotary-en-accion' };
    }
    try {
        const host = win.location?.hostname || '';
        const isMainPlatform = host === 'clubplatform.org' || host === 'www.clubplatform.org' || host === 'app.clubplatform.org' || (host === 'localhost' && win.location?.port !== '5173');

        let siteLogo: string | null = null;
        let siteName: string | null = null;
        let siteType: string | null = null;
        let domain: string | null = null;
        let publicUrl: string | null = null;

        const storage = typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? (globalThis as any).localStorage : null;

        // 1. Datos del club / sitio en almacenamiento local (persistencia de sesión multitenant)
        try {
            const rawClub = storage?.getItem('rotary_club');
            if (rawClub) {
                const c = JSON.parse(rawClub);
                if (c && typeof c === 'object') {
                    if (typeof c.logo === 'string' && c.logo.trim()) siteLogo = c.logo.trim();
                    if (typeof c.name === 'string' && c.name.trim()) siteName = c.name.trim();
                    if (typeof c.type === 'string') siteType = c.type;
                    if (typeof c.domain === 'string' && c.domain.trim()) domain = c.domain.trim();
                    else if (typeof c.customDomain === 'string' && c.customDomain.trim()) domain = c.customDomain.trim();
                    if (typeof c.publicUrl === 'string' && c.publicUrl.trim()) publicUrl = c.publicUrl.trim();

                    // Si corresponde a Distrito 4281, el dominio verificado oficial es rotary4281.org
                    const is4281 = c.district === 4281 || c.district === '4281' || String(c.subdomain || '').includes('4281') || String(c.name || '').includes('4281');
                    if (is4281 && (!domain || domain.includes('.clubplatform.org'))) {
                        domain = 'rotary4281.org';
                        publicUrl = 'https://rotary4281.org';
                    }
                }
            }
        } catch {}

        // 2. Si no hay logo del club en rotary_club, consultar sesión del usuario logueado
        if (!siteLogo || !domain) {
            try {
                const rawUser = storage?.getItem('rotary_user');
                if (rawUser) {
                    const u = JSON.parse(rawUser);
                    if (!siteLogo && u?.club?.logo && typeof u.club.logo === 'string') siteLogo = u.club.logo.trim();
                    if (!siteName && u?.club?.name) siteName = u.club.name.trim();
                    if (!domain && u?.club?.domain && typeof u.club.domain === 'string') domain = u.club.domain.trim();

                    const is4281 = u?.club?.district === 4281 || u?.club?.district === '4281' || String(u?.club?.subdomain || '').includes('4281') || String(u?.club?.name || '').includes('4281');
                    if (is4281 && (!domain || domain.includes('.clubplatform.org'))) {
                        domain = 'rotary4281.org';
                        publicUrl = 'https://rotary4281.org';
                    }
                }
            } catch {}
        }

        // 3. Fallback de dominio desde el hostname activo si no es entorno genérico
        if (!domain && host && host !== 'localhost' && !isMainPlatform) {
            domain = host.replace(/^www\./, '');
        }

        // 4. Logo de plataforma central
        let platformLogo: string | null = null;
        try {
            const cpLogo = storage?.getItem('cp_platform_logo');
            if (cpLogo) {
                const cp = JSON.parse(cpLogo);
                if (cp?.url) platformLogo = cp.url;
            }
        } catch {}

        const ctx: SiteBrandingContext = {
            siteLogo,
            siteName: siteName || (isMainPlatform ? 'Club Platform' : 'Organización'),
            siteType,
            isMainPlatform,
            platformLogo: platformLogo || '/images/platform_logo_premium.png',
            domain,
            publicUrl: publicUrl || (domain ? `https://${domain}` : null),
        };
        ctx.rotaryEnAccionUrl = resolveSiteRotaryEnAccionUrl(ctx);
        return ctx;
    } catch {
        return { isMainPlatform: false, siteName: 'Club Platform', rotaryEnAccionUrl: 'https://app.clubplatform.org/rotary-en-accion' };
    }
};

/**
 * Resuelve la identidad visual institucional con la prioridad estricta del sistema:
 * 1. Logo personalizado asignado a la plantilla del sitio (block.logoUrl).
 * 2. Logo institucional configurado en los ajustes del sitio activo (siteContext.siteLogo).
 * 3. Logo predeterminado de Club Platform, únicamente cuando corresponda al entorno central o como fallback explícitamente autorizado.
 * 4. Tipografía institucional limpia del nombre de la organización si el sitio no ha configurado imagen aún (evita suplantación de marca entre organizaciones).
 */
export const resolveInstitutionalLogo = (
    block: GlobalBlockItem,
    siteContext?: SiteBrandingContext
): ResolvedLogoResult => {
    // 1. Logo personalizado asignado a la plantilla del sitio
    if (block.logoUrl && typeof block.logoUrl === 'string' && block.logoUrl.trim().length > 0) {
        const u = block.logoUrl.trim();
        return {
            url: u,
            logoUrl: u,
            source: 'custom',
            alt: siteContext?.siteName ? `Logo de ${siteContext.siteName}` : 'Logo de la Plantilla'
        };
    }

    // 2. Logo institucional configurado en los ajustes del sitio activo
    if (siteContext?.siteLogo && typeof siteContext.siteLogo === 'string' && siteContext.siteLogo.trim().length > 0) {
        const u = siteContext.siteLogo.trim();
        return {
            url: u,
            logoUrl: u,
            source: 'site_settings',
            alt: siteContext.siteName ? `Logo Institucional de ${siteContext.siteName}` : 'Logo Institucional del Sitio'
        };
    }

    const rawDom = (siteContext?.domain || '').toLowerCase();
    const rawPub = (siteContext?.publicUrl || '').toLowerCase();
    const rawNm = (siteContext?.siteName || '').toLowerCase();

    // D4281 verificado oficial
    if (rawDom.includes('4281') || rawPub.includes('4281') || rawNm.includes('4281')) {
        const d4281Logo = 'https://rotaryd4281.s3.amazonaws.com/media/Rotary-4281-Genera-un-Impacto-Duradero.png';
        return {
            url: d4281Logo,
            logoUrl: d4281Logo,
            source: 'site_settings',
            alt: 'Rotary Distrito 4281'
        };
    }

    // Feria de Proyectos Rotary Colombia oficial
    if (rawDom.includes('rotaryprojectfair') || rawPub.includes('rotaryprojectfair') || rawNm.includes('feria')) {
        const feriaLogo = 'https://rotary-platform-assets.s3.us-east-1.amazonaws.com/clubs/322c2f88-ad33-484d-bb54-272de9262d72/images/1785773906008-FeriadeProyectosRotary-Logo_(1).png';
        return {
            url: feriaLogo,
            logoUrl: feriaLogo,
            source: 'site_settings',
            alt: 'Feria de Proyectos Rotary Colombia'
        };
    }

    // 3. Logo predeterminado de Club Platform, ÚNICAMENTE cuando corresponda al entorno central o como fallback explícitamente autorizado
    if (siteContext?.isMainPlatform) {
        const platLogo = siteContext.platformLogo || 'https://assets.cdn.clubplatform.org/logos/rotary-international-logo-blue.png';
        return {
            url: platLogo,
            logoUrl: platLogo,
            source: 'platform_default',
            alt: 'Club Platform Oficial'
        };
    }

    // 4. Si es un sitio particular (Distrito, Club, etc.) que no tiene logo cargado aún:
    // Nunca usurpar identidad ajena ni mezclar logos de otras organizaciones.
    if (siteContext?.siteName && siteContext.siteName.trim().length > 0) {
        const name = siteContext.siteName.trim();
        return {
            url: undefined,
            logoUrl: null,
            text: name,
            siteName: name,
            source: 'typography',
            alt: name
        };
    }

    return {
        url: undefined,
        logoUrl: null,
        text: 'Club Platform',
        siteName: 'Club Platform',
        source: 'typography',
        alt: 'Club Platform'
    };
};

// Celda con padding vertical por bloque (padTop/padBottom, 0-120px) y
// `data-bid` SOLO en vista previa interactiva (el HTML guardado/enviado
// nunca lo lleva: renderDesignToHtml sin `interactive` no lo emite).
const cell = (inner: string, b?: Block, vPad = '8px 24px', interactive = false): string => {
    let pad = vPad;
    if (b && (b.type !== 'spacer')) {
        const t = num((b as BlockPad).padTop, -1);
        const f = num((b as BlockPad).padBottom, -1);
        if (t >= 0 || f >= 0) {
            const m = vPad.match(/^(\d+)px (\S+)( (\d+)px)?$/);
            const top = t >= 0 ? t : Number(m?.[1] ?? 8);
            const sides = m?.[2] ?? '24px';
            const bot = f >= 0 ? f : Number(m?.[4] ?? 8);
            pad = `${top}px ${sides} ${bot}px`;
        }
    }
    const bid = interactive && b ? ` data-bid="${esc(b.id)}"` : '';
    const isZeroPad = pad === '0px 0px' || pad === '0px' || pad === '0';
    const tdExtraStyle = isZeroPad ? ';margin:0;font-size:0px;line-height:0px;border-collapse:collapse' : '';
    return `<tr${bid} style="margin:0;padding:0"><td style="padding:${pad}${tdExtraStyle}">${inner}</td></tr>`;
};

export interface RenderBlockContext {
    isCtaActive?: boolean;
}

export const renderFooterSocialIcons = (
    links: FooterSocialLink[],
    style: SocialIconStyle = 'white',
    size = 28,
    gap = 12
): string => {
    const activeLinks = (links || []).filter(l => l && l.url && l.url.trim().length > 0);
    if (!activeLinks.length) return '';

    const baseUrl = 'https://app.clubplatform.org';
    const halfGap = Math.round(gap / 2);

    const iconsHtml = activeLinks.map(l => {
        const net = (l.network || 'web').toLowerCase();
        const iconSrc = l.customIconUrl && l.customIconUrl.trim().length > 0
            ? safeUrl(l.customIconUrl)
            : `${baseUrl}/icons/social/${encodeURIComponent(net)}-${style}.png`;
        const label = l.label || net.toUpperCase();

        return `<a href="${safeUrl(l.url)}" target="_blank" style="display:inline-block;margin:0 ${halfGap}px 6px ${halfGap}px;text-decoration:none;border:0;line-height:1">` +
            `<img src="${iconSrc}" alt="${esc(label)}" width="${size}" height="${size}" style="display:inline-block;width:${size}px;height:${size}px;border:0;outline:none;text-decoration:none;vertical-align:middle" />` +
            `</a>`;
    }).join('');

    return `<div style="text-align:center;margin-bottom:16px;line-height:1">${iconsHtml}</div>`;
};

export const renderBlock = (
    b: Block,
    s: EmailSettings,
    interactive = false,
    siteContext?: SiteBrandingContext,
    renderCtx?: RenderBlockContext
): string => {
    const C = (inner: string, vPad = '8px 24px'): string => cell(inner, b, vPad, interactive);
    switch (b.type) {
        case 'heading': {
            const sizes = { 1: 28, 2: 22, 3: 18 } as const;
            const fontFam = b.fontFamily || s.font;
            const fontW = b.fontWeight || (b.weight === 'normal' ? '400' : b.weight === 'bold' ? '700' : '800');
            const fontSz = b.fontSize || sizes[b.level];
            const lineH = b.lineHeight || 1.25;
            const letterSp = b.letterSpacing !== undefined && b.letterSpacing !== null && b.letterSpacing !== ''
                ? (typeof b.letterSpacing === 'number' || /^-?\d+(\.\d+)?$/.test(String(b.letterSpacing).trim()) ? `${b.letterSpacing}px` : String(b.letterSpacing))
                : '-0.02em';
            return C(`<h${b.level} style="margin: 0; font-family: ${fontFam}; font-size: ${fontSz}px; line-height: ${lineH}; letter-spacing: ${letterSp}; color: ${esc(b.color)}; text-align: ${b.align}; font-weight: ${fontW}">${esc(b.text)}</h${b.level}>`);
        }
        case 'text': {
            const fontFam = b.fontFamily || s.font;
            const fontW = b.fontWeight || (b.weight === 'bold' || b.weight === '800' ? '700' : '400');
            const fontSz = b.size || 15;
            const lineH = b.lineHeight || 1.6;
            const letterSp = b.letterSpacing !== undefined && b.letterSpacing !== null && b.letterSpacing !== ''
                ? (typeof b.letterSpacing === 'number' || /^-?\d+(\.\d+)?$/.test(String(b.letterSpacing).trim()) ? `${b.letterSpacing}px` : String(b.letterSpacing))
                : 'normal';
            return C(`<div style="font-family: ${fontFam}; font-size: ${fontSz}px; line-height: ${lineH}; letter-spacing: ${letterSp}; color: ${esc(b.color)}; text-align: ${b.align}; font-weight: ${fontW}">${textToHtml(b.text)}</div>`);
        }
        case 'image': {
            if (!b.url) return C(`<div style="padding: 24px; text-align: center; color: #9ca3af; border: 1px dashed #d1d5db; border-radius: 8px">Sin imagen</div>`);
            const img = `<img src="${safeUrl(b.url)}" alt="${esc(b.alt)}" style="width: ${b.width}%; max-width: 100%; height: auto; border-radius: ${b.radius}px; display: inline-block" />`;
            const wrapped = b.href ? `<a href="${safeUrl(b.href)}" target="_blank" style="text-decoration: none">${img}</a>` : img;
            return C(`<div style="text-align: ${b.align}">${wrapped}</div>`);
        }
        case 'button': {
            const fontFam = b.fontFamily || s.font;
            const fontW = b.fontWeight || '700';
            const fontSz = b.fontSize || 15;
            const lineH = b.lineHeight || 1.2;
            const letterSp = b.letterSpacing !== undefined && b.letterSpacing !== null && b.letterSpacing !== ''
                ? (typeof b.letterSpacing === 'number' || /^-?\d+(\.\d+)?$/.test(String(b.letterSpacing).trim()) ? `${b.letterSpacing}px` : String(b.letterSpacing))
                : '0.02em';

            // Resolución dinámica de URL inteligente si contiene {{form_url}} o es enlace de formulario oficial
            let targetHref = b.href || '';
            if (targetHref === '{{form_url}}' || targetHref.includes('{{form_url}}')) {
                const smartUrl = resolveSiteRotaryEnAccionUrl(siteContext);
                targetHref = targetHref.replace(/\{\{form_url\}\}/g, smartUrl);
            }

            const btn = `<a href="${safeUrl(targetHref)}" target="_blank" style="display: inline-block; background: ${esc(b.bg)}; color: ${esc(b.color)}; text-decoration: none; padding: 12px 28px; border-radius: ${b.radius}px; font-family: ${fontFam}; font-weight: ${fontW}; font-size: ${fontSz}px; line-height: ${lineH}; letter-spacing: ${letterSp}; mso-padding-alt: 0; text-align: center">${esc(b.text)}</a>`;
            return C(`<div style="text-align:${b.align}">${btn}</div>`, '12px 24px');
        }
        case 'divider':
            return C(`<div style="border-top:${b.thickness}px solid ${esc(b.color)};font-size:0;line-height:0">&nbsp;</div>`, '4px 24px');
        case 'spacer':
            return `<tr${interactive ? ` data-bid="${esc(b.id)}"` : ''}><td style="height:${b.height}px;line-height:${b.height}px;font-size:0">&nbsp;</td></tr>`;
        case 'social': {
            const items = (b.links || []).filter((l) => l.url).map((l) =>
                `<a href="${safeUrl(l.url)}" target="_blank" title="${esc(SOCIAL_NAME[l.network] || '')}" style="display:inline-block;width:34px;height:34px;line-height:34px;text-align:center;background:${esc(b.color)};color:#ffffff;border-radius:50%;text-decoration:none;font-weight:700;font-size:13px;margin:0 4px">${esc(SOCIAL_LABEL[l.network] || '•')}</a>`
            ).join('');
            return C(`<div style="text-align:${b.align}">${items}</div>`);
        }
        case 'video': {
            const thumb = b.thumbnail
                ? `<img src="${safeUrl(b.thumbnail)}" alt="${esc(b.title)}" style="width:100%;max-width:100%;height:auto;border-radius:8px;display:block" />`
                : `<div style="background:#111827;color:#fff;padding:48px 0;border-radius:8px;text-align:center;font-size:28px">▶</div>`;
            return C(`<div style="text-align:${b.align}"><a href="${safeUrl(b.url)}" target="_blank" style="text-decoration:none;color:${esc(s.linkColor)}">${thumb}<div style="margin-top:8px;font-weight:700;font-size:14px">▶ ${esc(b.title)}</div></a></div>`);
        }
        case 'columns': {
            const renderCell = (c: ColumnCell): string => {
                if (c.kind === 'image') {
                    if (!c.url) return `<div style="padding:16px;text-align:center;color:#9ca3af;border:1px dashed #d1d5db;border-radius:8px;font-size:12px">Sin imagen</div>`;
                    const img = `<img src="${safeUrl(c.url)}" alt="${esc(c.alt || '')}" style="width:100%;max-width:100%;height:auto;border-radius:8px;display:block" />`;
                    return c.href ? `<a href="${safeUrl(c.href)}" target="_blank">${img}</a>` : img;
                }
                return `<div style="font-size:14px;line-height:1.6;color:${esc(c.color || '#333333')}">${textToHtml(c.text || '')}</div>`;
            };
            return C(
                `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
                    <td width="50%" valign="top" style="padding:0 8px 0 0;vertical-align:top">${renderCell(b.left)}</td>
                    <td width="50%" valign="top" style="padding:0 0 0 8px;vertical-align:top">${renderCell(b.right)}</td>
                </tr></table>`
            );
        }
        case 'html':
            return C(b.html || '');
        case 'table': {
            const headers = Array.isArray(b.headers) ? b.headers : [];
            const rows = Array.isArray(b.rows) ? b.rows : [];
            const thHtml = headers.map((h) => `<th style="padding:10px 14px;background-color:${esc(b.headerBg || '#013388')};color:${esc(b.headerColor || '#ffffff')};font-size:13px;font-weight:700;text-align:${b.align || 'left'};border:1px solid ${esc(b.borderColor || '#e2e8f0')}">${esc(h)}</th>`).join('');
            const trHtml = rows.map((r, ri) => {
                const cells = Array.isArray(r.cells) ? r.cells : [];
                const bg = ri % 2 === 0 ? '#ffffff' : '#f8fafc';
                const tdHtml = cells.map((c) => `<td style="padding:10px 14px;background-color:${bg};color:${esc(b.textColor || '#334155')};font-size:13px;border:1px solid ${esc(b.borderColor || '#e2e8f0')}">${esc(c)}</td>`).join('');
                return `<tr>${tdHtml}</tr>`;
            }).join('');
            return C(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;border:1px solid ${esc(b.borderColor || '#e2e8f0')};border-radius:8px;overflow:hidden">${headers.length ? `<thead><tr>${thHtml}</tr></thead>` : ''}<tbody>${trHtml}</tbody></table>`);
        }
        case 'menu': {
            const items = (b.items || []).filter((it) => it.label).map((it) =>
                `<a href="${safeUrl(it.url)}" target="_blank" style="display:inline-block;padding:6px 12px;color:${esc(b.color || '#013388')};font-size:${b.size || 13}px;font-weight:700;text-decoration:none">${esc(it.label)}</a>`
            ).join('<span style="color:#cbd5e1;font-size:12px;vertical-align:middle">&bull;</span>');
            return C(`<div style="text-align:${b.align || 'center'};padding:4px 0">${items}</div>`);
        }
        case 'global': {
            if (b.globalKey === 'rotary_header') {
                const ctx = siteContext || getActiveSiteBrandingContext();
                const branding = resolveInstitutionalLogo(b, ctx);
                const align = b.align || 'center';
                const headerBg = b.bgGradient || b.bgColor || '#ffffff';
                const headerPadding = b.padding || '24px 20px';
                const maxW = typeof b.logoMaxWidth === 'number' && b.logoMaxWidth > 0 ? b.logoMaxWidth : 240;
                const maxH = typeof b.logoMaxHeight === 'number' && b.logoMaxHeight > 0 ? b.logoMaxHeight : 60;

                const resolvedUrl = branding.url || branding.logoUrl;
                const resolvedText = branding.text || branding.siteName;
                let logoHtml = '';
                const exactH = logoHeightOf(b);
                if (resolvedUrl && exactH) {
                    logoHtml = `<img src="${safeUrl(resolvedUrl)}" alt="${esc(branding.alt || ctx.siteName || 'Identidad Institucional')}" height="${exactH}" style="height: ${exactH}px; width: auto; max-width: 100%; display: inline-block; vertical-align: middle; object-fit: contain; border: 0; outline: none; text-decoration: none;" />`;
                } else if (resolvedUrl) {
                    logoHtml = `<img src="${safeUrl(resolvedUrl)}" alt="${esc(branding.alt || ctx.siteName || 'Identidad Institucional')}" style="max-height: ${maxH}px; max-width: ${maxW}px; width: auto; height: auto; display: inline-block; vertical-align: middle; object-fit: contain; border: 0; outline: none; text-decoration: none;" />`;
                } else if (resolvedText) {
                    logoHtml = `<span style="font-size:20px;font-weight:800;letter-spacing:-0.02em;color:${esc(b.textColor || '#013388')};display:inline-block;text-transform:uppercase">${esc(resolvedText)}</span>`;
                }

                return C(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">
                    <tr>
                        <td data-rotary-header="true" align="${align}" style="background:${esc(headerBg)};padding:${esc(headerPadding)};text-align:${align};vertical-align:middle">
                            <table role="presentation" align="${align}" cellpadding="0" cellspacing="0" style="${align === 'center' ? 'margin:0 auto;' : align === 'right' ? 'margin-left:auto;margin-right:0;' : 'margin-right:auto;margin-left:0;'}border-collapse:collapse">
                                <tr>
                                    <td align="${align}" style="text-align:${align};vertical-align:middle;line-height:1">
                                        ${logoHtml}
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>
                </table>`, '0px 0px');
            }
            if (b.globalKey === 'rotary_footer') {
                const footerBg = b.bgColor || '#0c2340';
                const footerBgType = b.bgType || 'solid';
                const footerGradientStart = b.bgGradientStart || footerBg;
                const footerGradientEnd = b.bgGradientEnd || footerBg;
                const footerGradientAngle = typeof b.bgGradientAngle === 'number' ? b.bgGradientAngle : 180;
                let footerBgCss = footerBg;
                if (footerBgType === 'gradient') {
                    footerBgCss = b.bgGradient || `linear-gradient(${footerGradientAngle}deg, ${footerGradientStart} 0%, ${footerGradientEnd} 100%)`;
                }

                const footerTitle = b.title !== undefined ? b.title : '¡Síguenos y comparte el orgullo rotario!';
                const footerTitleColor = b.titleColor || '#ffffff';
                const footerTextColor = b.textColor || '#94a3b8';
                const footerLinkColor = b.linkColor || '#cbd5e1';
                const showAreas = b.showAreas !== false;
                const showSocial = b.showSocial !== false;
                const showWhatsapp = b.showWhatsapp !== false;
                const whatsappUrl = b.whatsappUrl !== undefined ? b.whatsappUrl : 'https://wa.me/573108520231';
                const whatsappText = b.whatsappText || 'Asistencia directa a través de WhatsApp';
                const showWhatsappIcon = b.showWhatsappIcon !== false;
                const whatsappColor = b.whatsappColor || '#ffffff';
                const whatsappFontSize = typeof b.whatsappFontSize === 'number' ? b.whatsappFontSize : 13;
                const whatsappFontWeight = b.whatsappFontWeight || '600';
                const whatsappAlign = b.whatsappAlign || 'center';
                const footerText = b.footerText !== undefined ? b.footerText : 'Rotary en Acción · Distritos 4271 y 4281 Colombia.<br/>&copy; 2026 Rotary International. Todos los derechos reservados.<br/><a href="{{unsubscribe_url}}" target="_blank" style="color:#cbd5e1;text-decoration:underline">Preferencias de comunicación y cancelar suscripción</a>';

                const footerH = logoHeightOf(b);
                const footerLogo = b.logoUrl
                    ? (footerH
                        ? `<div style="margin-bottom:14px"><img src="${safeUrl(b.logoUrl)}" alt="Footer Logo" height="${footerH}" style="height:${footerH}px;width:auto;max-width:100%;display:inline-block;vertical-align:middle;object-fit:contain;border:0" /></div>`
                        : `<div style="margin-bottom:14px"><img src="${safeUrl(b.logoUrl)}" alt="Footer Logo" style="max-height:48px;max-width:220px;display:inline-block;vertical-align:middle;border:0" /></div>`)
                    : '';

                const areasHtml = showAreas ? `<div style="margin-bottom:18px">
                    <span style="display:inline-block;background-color:rgba(255,255,255,0.12);padding:4px 10px;border-radius:20px;font-size:11px;margin:2px 3px;color:#e2e8f0">&#128167; Agua</span>
                    <span style="display:inline-block;background-color:rgba(255,255,255,0.12);padding:4px 10px;border-radius:20px;font-size:11px;margin:2px 3px;color:#e2e8f0">&#128737;&#65039; Salud</span>
                    <span style="display:inline-block;background-color:rgba(255,255,255,0.12);padding:4px 10px;border-radius:20px;font-size:11px;margin:2px 3px;color:#e2e8f0">&#128118; Madres y Ni&ntilde;os</span>
                    <span style="display:inline-block;background-color:rgba(255,255,255,0.12);padding:4px 10px;border-radius:20px;font-size:11px;margin:2px 3px;color:#e2e8f0">&#128218; Educaci&oacute;n</span>
                    <span style="display:inline-block;background-color:rgba(255,255,255,0.12);padding:4px 10px;border-radius:20px;font-size:11px;margin:2px 3px;color:#e2e8f0">&#128104;&#8205;&#127806; Econom&iacute;a</span>
                    <span style="display:inline-block;background-color:rgba(255,255,255,0.12);padding:4px 10px;border-radius:20px;font-size:11px;margin:2px 3px;color:#e2e8f0">&#127807; Ambiente</span>
                    <span style="display:inline-block;background-color:rgba(255,255,255,0.12);padding:4px 10px;border-radius:20px;font-size:11px;margin:2px 3px;color:#e2e8f0">&#128330;&#65039; Paz</span>
                </div>` : '';

                const socialIconStyle: SocialIconStyle = b.socialIconStyle || 'white';
                const socialIconSize = typeof b.socialIconSize === 'number' && b.socialIconSize >= 16 ? b.socialIconSize : 28;
                const socialIconGap = typeof b.socialIconGap === 'number' && b.socialIconGap >= 0 ? b.socialIconGap : 12;
                const socialLinks = Array.isArray(b.socialLinks) && b.socialLinks.length > 0
                    ? b.socialLinks
                    : DEFAULT_FOOTER_SOCIAL_LINKS;

                const socialHtml = showSocial ? renderFooterSocialIcons(socialLinks, socialIconStyle, socialIconSize, socialIconGap) : '';

                let whatsappHtml = '';
                if (showWhatsapp && whatsappUrl && whatsappText) {
                    const iconHtml = showWhatsappIcon
                        ? `<img src="https://app.clubplatform.org/icons/social/whatsapp-color.png" alt="WhatsApp" width="16" height="16" style="display:inline-block;width:16px;height:16px;vertical-align:middle;margin-right:6px;border:0;outline:none;text-decoration:none" />`
                        : '';
                    whatsappHtml = `<div style="text-align:${esc(whatsappAlign)};font-size:${whatsappFontSize}px;margin-bottom:14px;line-height:1.4">
                        <a href="${safeUrl(whatsappUrl)}" target="_blank" style="color:${esc(whatsappColor)};text-decoration:none;font-weight:${esc(whatsappFontWeight)};font-size:${whatsappFontSize}px;display:inline-block;vertical-align:middle">
                            ${iconHtml}<span style="vertical-align:middle;text-decoration:underline">${esc(whatsappText)}</span>
                        </a>
                    </div>`;
                }

                const isCtaActive = renderCtx?.isCtaActive;
                const tableMargin = isCtaActive ? 'margin:0;' : 'margin:24px 0 0 0;';
                const tableRadius = 'border-radius:0;'; // 0 border-radius!

                const formattedFooterText = footerText.replace(/color:#cbd5e1/g, `color:${esc(footerLinkColor)}`);

                return C(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${esc(footerBg)}" style="border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;${tableMargin}background-color:${esc(footerBg)};${footerBgType === 'gradient' ? `background:${footerBgCss};` : ''}${tableRadius}overflow:hidden;border:none">
                    <tr>
                        <td style="padding:28px 24px;text-align:center;color:${esc(footerTextColor)};background-color:${esc(footerBg)};${footerBgType === 'gradient' ? `background:${footerBgCss};` : ''}">
                            ${footerLogo}
                            ${footerTitle ? `<div style="font-family:'Open Sans',Helvetica,Arial,sans-serif;font-size:14px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:14px;color:${esc(footerTitleColor)}">${esc(footerTitle)}</div>` : ''}
                            ${areasHtml}
                            ${socialHtml}
                            ${whatsappHtml}
                            <div style="font-size:11px;color:${esc(footerTextColor)};line-height:1.5;margin-top:12px;border-top:1px solid rgba(255,255,255,0.1);padding-top:12px">
                                ${formattedFooterText}
                            </div>
                        </td>
                    </tr>
                </table>`, '0px 0px');
            }
            if (b.globalKey === 'rotary_signature') {
                const title = b.title || 'Comité Distrital de Imagen Pública y Comunicaciones';
                const subtitle = b.subtitle || 'Rotary en Acción · Distritos 4271 y 4281';
                const motto = b.motto || '«Dar de sí antes de pensar en sí»';
                const sigBg = b.bgColor || '#f8fafc';
                const sigBorder = b.borderColor || '#013388';

                return C(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;border-left:4px solid ${esc(sigBorder)};background-color:${esc(sigBg)};border-radius:0 12px 12px 0">
                    <tr>
                        <td style="padding:16px 20px;color:#334155;font-size:14px;line-height:1.6">
                            <div style="font-weight:700;color:#0f172a;font-size:15px">${esc(title)}</div>
                            <div style="color:#64748b;font-size:13px">${esc(subtitle)}</div>
                            <div style="margin-top:8px;font-weight:600;color:${esc(sigBorder)}">${esc(motto)}</div>
                        </td>
                    </tr>
                </table>`);
            }
            if (b.globalKey === 'rotary_areas_focus' || b.globalKey === 'rotary_categories') {
                const title = b.title || '¿Qué puede compartir tu club en Rotary en Acción?';
                const subtitle = b.subtitle !== undefined ? b.subtitle : 'El formulario unificado se adapta a lo que elijas para visibilizar el impacto de tu club:';
                const areasBg = b.bgColor || '#f8fafc';
                const textColor = b.textColor || '#013388';

                // Generar las 15 categorías oficiales en 5 filas x 3 columnas compactas
                // Garantiza que cada etiqueta se visualice estrictamente en una sola línea (nowrap)
                const tipos = DEFAULT_TIPOS || [];
                const rows: (typeof DEFAULT_TIPOS)[] = [];
                for (let i = 0; i < tipos.length; i += 3) {
                    rows.push(tipos.slice(i, i + 3));
                }

                const gridRowsHtml = rows.map((row) => {
                    const cells = row.map((t: any) => {
                        const labelText = t.shortName || t.name;
                        return `<td width="33.3%" valign="middle" style="width:33.3%;padding:3px 3px;vertical-align:middle">
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px">
                                <tr>
                                    <td style="padding:6px 6px;font-size:11px;font-weight:600;color:#1e293b;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                                        <span style="font-size:12px;margin-right:3px;vertical-align:middle;display:inline-block">${t.icon}</span><span style="vertical-align:middle;white-space:nowrap;display:inline-block">${esc(labelText)}</span>
                                    </td>
                                </tr>
                            </table>
                        </td>`;
                    }).join('');
                    return `<tr>${cells}</tr>`;
                }).join('');

                return C(`<div style="background-color:${esc(areasBg)};border:1px solid #e2e8f0;border-radius:12px;padding:18px 14px;margin:16px 0">
                    <div style="font-size:14px;font-weight:800;color:${esc(textColor)};margin-bottom:6px;text-transform:uppercase;letter-spacing:0.04em">&#127775; ${esc(title)}</div>
                    ${subtitle ? `<div style="font-size:12px;color:#64748b;margin-bottom:12px;line-height:1.4">${esc(subtitle)}</div>` : ''}
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;table-layout:fixed">
                        ${gridRowsHtml}
                    </table>
                </div>`);
            }
            if (b.globalKey === 'club_platform_cta') {
                // Si el bloque está desactivado
                if (b.enabled === false) {
                    if (interactive) {
                        return C(`<div style="border:2px dashed #cbd5e1;border-radius:0;padding:14px 16px;text-align:center;background:#f8fafc;color:#94a3b8;font-size:12px;font-weight:600;cursor:pointer">
                            &#128276; <strong>CTA Club Platform (Opcional)</strong>: Desactivado para esta campaña &bull; Clic para configurar o reactivar
                        </div>`, '6px 24px');
                    }
                    return ''; // En correo enviado / preview final no se imprime
                }

                const title = b.title || '¡Activa el ecosistema digital de tu club!';
                const subtitle = b.subtitle !== undefined ? b.subtitle : 'Conecta, comunica y potencia el impacto de tu club con Club Platform.';
                const btnText = b.buttonText || 'ACTIVAR MI CLUB';
                let btnHref = b.buttonHref || '{{activar_club_url}}';
                if (btnHref === '{{activar_club_url}}') {
                    btnHref = resolveSiteActivarClubUrl(siteContext, {
                        utm_source: 'email_marketing',
                        utm_medium: 'campaign',
                        utm_campaign: 'cta_club_platform'
                    });
                } else if (siteContext && (siteContext.domain || siteContext.publicUrl || siteContext.siteName) && btnHref.includes('clubplatform.org')) {
                    btnHref = resolveSiteActivarClubUrl(siteContext, {
                        utm_source: 'email_marketing',
                        utm_medium: 'campaign',
                        utm_campaign: 'cta_club_platform'
                    });
                } else if (btnHref.includes('{{activar_club_url}}')) {
                    const smartActivarUrl = resolveSiteActivarClubUrl(siteContext);
                    btnHref = btnHref.replace(/\{\{activar_club_url\}\}/g, smartActivarUrl);
                }


                const textColor = b.textColor || '#ffffff';
                const titleColor = b.titleColor || textColor;

                const subtitleColor = b.subtitleColor || textColor;
                const btnBg = b.buttonBg || '#f7a81b';
                const btnColor = b.buttonColor || '#0c2340';
                const btnRadius = typeof b.buttonRadius === 'number' ? b.buttonRadius : 24;
                const pad = b.padding || '28px 24px';

                // Soporte integral de fondos sólidos y degradados con fallback seguro para Outlook/clientes clásicos
                const bgType = b.bgType || (b.bgGradient ? 'gradient' : 'gradient'); // default institucional: degradado
                const gradientStart = b.bgGradientStart || '#013388';
                const gradientEnd = b.bgGradientEnd || '#0c2340';
                const gradientAngle = typeof b.bgGradientAngle === 'number' ? b.bgGradientAngle : 180;
                const gradientType = b.bgGradientType || 'linear';
                const fallbackBg = b.bgColor || gradientEnd || '#0c2340';

                let bgCss = fallbackBg;
                if (bgType === 'gradient') {
                    if (b.bgGradient) {
                        bgCss = b.bgGradient;
                    } else if (gradientType === 'radial') {
                        bgCss = `radial-gradient(circle at center, ${gradientStart} 0%, ${gradientEnd} 100%)`;
                    } else {
                        bgCss = `linear-gradient(${gradientAngle}deg, ${gradientStart} 0%, ${gradientEnd} 100%)`;
                    }
                }

                return C(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${esc(fallbackBg)}" style="border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;margin:24px 0 0 0;background-color:${esc(fallbackBg)};background:${bgCss};border-radius:0;overflow:hidden;border:none">
                    <!--[if mso]>
                    <v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:600px;">
                    <v:fill type="${bgType === 'gradient' ? 'gradient' : 'solid'}" color="${esc(gradientStart)}" color2="${esc(gradientEnd)}" angle="${gradientAngle}" />
                    <v:textbox style="mso-fit-shape-to-text:true" inset="0,0,0,0">
                    <![endif]-->
                    <tr>
                        <td align="center" style="padding:${esc(pad)};text-align:center;color:${esc(textColor)};background-color:${esc(fallbackBg)};background:${bgCss}">
                            <div style="font-family:'Open Sans',Helvetica,Arial,sans-serif;font-size:18px;font-weight:800;letter-spacing:-0.01em;line-height:1.3;margin-bottom:8px;color:${esc(titleColor)}">
                                ${esc(title)}
                            </div>
                            ${subtitle ? `<div style="font-family:'Open Sans',Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;margin-bottom:18px;opacity:0.92;color:${esc(subtitleColor)}">${esc(subtitle)}</div>` : ''}
                            <table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto;border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt">
                                <tr>
                                    <td align="center" style="border-radius:${btnRadius}px;background-color:${esc(btnBg)}">
                                        <a href="${safeUrl(btnHref)}" target="_blank" style="display:inline-block;padding:12px 28px;font-family:'Open Sans',Helvetica,Arial,sans-serif;font-size:13px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:${esc(btnColor)};text-decoration:none;border-radius:${btnRadius}px;mso-padding-alt:0;text-align:center">
                                            ${esc(btnText)}
                                        </a>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>
                    <!--[if mso]>
                    </v:textbox>
                    </v:rect>
                    <![endif]-->
                </table>`, '0px 0px');
            }
            return C(b.customHtml || '<div style="padding:12px;background:#f3f4f6;border-radius:8px">Bloque Global Institucional</div>');
        }
        default:
            return '';
    }
};

// Renderiza el diseño completo a un fragmento HTML listo para EmailCampaign.content.
// No incluye <html>/<body> ni el pie de baja (eso lo añade buildEmailHtml al enviar).
export const renderDesignToHtml = (
    design: EmailDesign,
    opts: { interactive?: boolean; siteContext?: SiteBrandingContext; isCtaActive?: boolean } & Partial<SiteBrandingContext> = {}
): string => {
    const s = { ...DEFAULT_SETTINGS, ...(design?.settings || {}) };
    const blocks = Array.isArray(design?.blocks) ? design.blocks : [];
    const siteContext: SiteBrandingContext | undefined = opts.siteContext || (('domain' in opts || 'siteLogo' in opts || 'isMainPlatform' in opts || 'siteName' in opts || 'rotaryEnAccionUrl' in opts) ? (opts as SiteBrandingContext) : undefined);
    const ctaItem = blocks.find(b => b.type === 'global' && (b as GlobalBlockItem).globalKey === 'club_platform_cta') as GlobalBlockItem | undefined;
    const isCtaActive = opts.isCtaActive !== undefined
        ? opts.isCtaActive
        : (!!ctaItem && ctaItem.enabled !== false);
    const rows = blocks.map((b) => renderBlock(b, s, !!opts.interactive, siteContext, { isCtaActive })).join('');
    const script = opts.interactive
        ? `<script>document.addEventListener('click',function(e){var el=e.target&&e.target.closest?e.target.closest('[data-bid]'):null;if(el&&window.parent){window.parent.postMessage({type:'ca-select-block',id:el.getAttribute('data-bid')},'*');}});<\/script>`
        : '';
    const fontsHead = `<style type="text/css">
@import url('https://fonts.googleapis.com/css2?family=Open+Sans:ital,wght@0,300..800;1,300..800&display=swap');
/* Fallback para Outlook (mso) y clientes antiguos */
<!--[if mso]>
<style type="text/css">
body, table, td, p, a, span, h1, h2, h3 { font-family: Helvetica, Arial, sans-serif !important; }
</style>
<![endif]-->
</style>`;

    return `<div style="background:${esc(s.bg)};font-family:${s.font};color:${esc(s.textColor)}">
${fontsHead}
<table role="presentation" align="center" width="${s.width}" cellpadding="0" cellspacing="0" style="width:100%;max-width:${s.width}px;margin:0 auto;background:${esc(s.contentBg)};border-collapse:collapse">
${rows}
</table>
</div>${script}`;
};

/**
 * Renderiza un bloque individual dentro del contexto del lienzo interactivo
 * garantizando que herede el ancho 100% y el fondo de contenido continuo,
 * sin generar divs externos ni tablas anidadas con anchos fijos que causen recortes.
 */
export const renderSingleBlockHtml = (
    block: Block,
    settings: EmailSettings,
    siteContext?: SiteBrandingContext,
    opts: { isCtaActive?: boolean; interactive?: boolean } = {}
): string => {
    const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    const row = renderBlock(block, s, !!opts.interactive, siteContext, { isCtaActive: opts.isCtaActive });
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0;padding:0;background:${esc(s.contentBg || '#ffffff')}">
${row}
</table>`;
};

// Parsea el JSON de diseño guardado; retorna null si no es válido.
export const parseDesign = (raw?: string | null): EmailDesign | null => {
    if (!raw) return null;
    try {
        const d = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!d || !Array.isArray(d.blocks)) return null;
        return { version: 1, settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}) }, blocks: d.blocks };
    } catch {
        return null;
    }
};

/** El diseño guardado es el de fábrica sin tocar, pero el contenido es otro
 *  (campañas creadas al cargar una plantilla antes de v4.1473). */
export const isStaleDefaultDesign = (design: EmailDesign, content: string): boolean => {
    const texts = (d: EmailDesign) => d.blocks.map((b) => `${b.type}:${(b as { text?: string }).text || ''}`).join('|');
    if (texts(design) !== texts(DEFAULT_DESIGN)) return false;
    return !String(content || '').includes((DEFAULT_DESIGN.blocks[1] as TextBlock).text);
};

/**
 * Normaliza y desacopla cualquier diseño recibido:
 * 1. Garantiza que la cabecera contenga EXCLUSIVAMENTE la identidad institucional del sitio.
 * 2. Si el diseño previo contenía títulos promocionales en la cabecera, los traslada a un encabezado de cuerpo.
 * 3. Actualiza el bloque de categorías de Rotary en Acción con el título y formato institucional oficial.
 * 4. Actualiza el botón CTA a la redacción universal "COMPARTIR EN ROTARY EN ACCIÓN".
 * 5. Establece Open Sans como tipografía predeterminada si no había una configurada explícitamente.
 */
export const normalizeInstitutionalDesign = (rawDesign?: EmailDesign | null): EmailDesign => {
    const base = rawDesign || createRotaryMasterDesign();
    if (!base || !Array.isArray(base.blocks)) return createRotaryMasterDesign();

    const normalizedSettings: EmailSettings = {
        ...DEFAULT_SETTINGS,
        ...(base.settings || {}),
        font: base.settings?.font && !base.settings.font.includes('-apple-system')
            ? base.settings.font
            : "'Open Sans', Helvetica, Arial, sans-serif",
    };

    let newBlocks = [...base.blocks];

    // 1. Garantizar Cabecera Institucional en el índice 0
    const headerIdx = newBlocks.findIndex((b) => b.type === 'global' && (b as GlobalBlockItem).globalKey === 'rotary_header');
    if (headerIdx === -1) {
        newBlocks.unshift({
            id: newId(),
            type: 'global',
            globalKey: 'rotary_header',
            label: 'Cabecera Institucional Adaptable',
            isProtected: true,
            isLocked: false,
            logoUrl: '',
            logoMaxWidth: 400,
            logoMaxHeight: 92,
            align: 'center',
            bgColor: '#ffffff',
            padding: '24px 20px',
        });
    } else {
        const hdr = newBlocks[headerIdx] as GlobalBlockItem;
        const oldTitle = hdr.title ? String(hdr.title).replace(/<br\s*\/?>/gi, '\n').trim() : '';

        const cleanedHeader: GlobalBlockItem = {
            ...hdr,
            label: 'Cabecera Institucional Adaptable',
            align: hdr.align || 'center',
            bgColor: hdr.bgColor || hdr.bgGradient || '#ffffff',
            bgGradient: hdr.bgGradient || undefined,
            padding: hdr.padding || '24px 20px',
            logoMaxWidth: typeof hdr.logoMaxWidth === 'number' && hdr.logoMaxWidth > 0 ? hdr.logoMaxWidth : 400,
            logoMaxHeight: typeof hdr.logoMaxHeight === 'number' && hdr.logoMaxHeight > 0 ? hdr.logoMaxHeight : 92,
            title: undefined,
            subtitle: undefined,
            badge: undefined,
        };

        newBlocks[headerIdx] = cleanedHeader;

        if (oldTitle && !newBlocks.some((b) => b.type === 'heading' && b.text?.includes(oldTitle.split('\n')[0]))) {
            newBlocks.splice(headerIdx + 1, 0, {
                id: newId(),
                type: 'heading',
                text: oldTitle,
                level: 1,
                align: 'center',
                color: '#013388',
                weight: '800',
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '800',
                label: 'Título de Campaña (Editable)',
                isProtected: false,
            });
        }
    }

    // 2. Normalizar bloques de contenido (categorías, botones, tipografías, cta y footer)
    newBlocks = newBlocks.map((b) => {
        if (b.globalKey === 'rotary_areas_focus' || b.globalKey === 'rotary_categories') {
            const gb = b as GlobalBlockItem;
            return {
                ...gb,
                label: '¿Qué puede compartir tu club en Rotary en Acción?',
                title: gb.title && !gb.title.includes('7 Áreas') ? gb.title : '¿Qué puede compartir tu club en Rotary en Acción?',
                subtitle: gb.subtitle !== undefined ? gb.subtitle : 'El formulario unificado se adapta a lo que elijas para visibilizar el impacto de tu club:',
            };
        }
        if (b.type === 'button') {
            const currentBtn = b as ButtonBlock;
            return {
                ...currentBtn,
                text: currentBtn.text === 'COMPARTIR ACTIVIDAD EN ROTARY EN ACCIÓN'
                    ? 'COMPARTIR EN ROTARY EN ACCIÓN'
                    : currentBtn.text,
                fontFamily: currentBtn.fontFamily || "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: currentBtn.fontWeight || '700',
            };
        }
        if (b.type === 'heading') {
            const h = b as HeadingBlock;
            return {
                ...h,
                fontFamily: h.fontFamily || "'Open Sans', Helvetica, Arial, sans-serif",
            };
        }
        if (b.type === 'text') {
            const t = b as TextBlock;
            return {
                ...t,
                fontFamily: t.fontFamily || "'Open Sans', Helvetica, Arial, sans-serif",
            };
        }
        if (b.globalKey === 'club_platform_cta') {
            const cp = b as GlobalBlockItem;
            return {
                ...cp,
                label: 'CTA Promocional Club Platform',
                enabled: cp.enabled !== false,
                title: cp.title || '¡Activa el ecosistema digital de tu club!',
                subtitle: cp.subtitle !== undefined ? cp.subtitle : 'Conecta, comunica y potencia el impacto de tu club con Club Platform.',
                buttonText: cp.buttonText || 'ACTIVAR MI CLUB',
                buttonHref: cp.buttonHref || 'https://rotary4281.org/activar-mi-club',
                buttonBg: cp.buttonBg || '#f7a81b',
                buttonColor: cp.buttonColor || '#0c2340',
                buttonRadius: cp.buttonRadius ?? 20,
                bgType: cp.bgType || 'solid',
                bgColor: cp.bgColor || '#0C3C7C',
                textColor: cp.textColor || '#ffffff',
                titleColor: cp.titleColor || cp.textColor || '#ffffff',
                subtitleColor: cp.subtitleColor || cp.textColor || '#ffffff',
            };
        }
        if (b.globalKey === 'rotary_footer') {
            const rf = b as GlobalBlockItem;
            return {
                ...rf,
                label: 'Pie de Página Institucional Protegido',
                bgType: rf.bgType || 'solid',
                bgColor: rf.bgColor || '#28354B',
                bgGradientStart: rf.bgGradientStart || rf.bgColor || '#28354B',
                bgGradientEnd: rf.bgGradientEnd || rf.bgColor || '#28354B',
                bgGradientAngle: typeof rf.bgGradientAngle === 'number' ? rf.bgGradientAngle : 180,
                textColor: rf.textColor || '#94a3b8',
                titleColor: rf.titleColor || '#ffffff',
                linkColor: rf.linkColor || '#cbd5e1',
                socialIconStyle: rf.socialIconStyle || 'white',
                socialIconSize: rf.socialIconSize || 30,
                socialIconGap: rf.socialIconGap || 12,
                socialLinks: Array.isArray(rf.socialLinks) && rf.socialLinks.length > 0 ? rf.socialLinks : DEFAULT_FOOTER_SOCIAL_LINKS,
                showWhatsapp: rf.showWhatsapp !== false,
                showWhatsappIcon: rf.showWhatsappIcon !== false,
                whatsappColor: rf.whatsappColor || '#ffffff',
                whatsappText: rf.whatsappText || 'Asistencia directa a través de WhatsApp',
                whatsappUrl: rf.whatsappUrl !== undefined ? rf.whatsappUrl : 'https://wa.me/573114308882',
                whatsappFontSize: rf.whatsappFontSize || 12,
                whatsappFontWeight: rf.whatsappFontWeight || '400',
                logoUrl: rf.logoUrl || 'https://rotaryd4281.s3.amazonaws.com/media/poa_horizontallockup_rev_es-1.png',
                footerText: rf.footerText || 'Copyright © 2026 Rotary Distrito 4281. Todos los derechos reservados.<br/><a href="{{unsubscribe_url}}" target="_blank" style="color:#cbd5e1;text-decoration:underline">Preferencias de comunicación y cancelar suscripción</a>',
            };
        }
        return b;
    });

    // 3. Garantizar Botón CTA Oficial si la plantilla carece de él
    if (!newBlocks.some((b) => b.type === 'button')) {
        const insertIdx = newBlocks.findIndex((b) =>
            b.type === 'global' && ['rotary_signature', 'club_platform_cta', 'rotary_footer'].includes((b as GlobalBlockItem).globalKey || '')
        );
        const defaultBtn: ButtonBlock = {
            id: newId(),
            type: 'button',
            text: 'ACTUALIZAR EL PERFIL DE MI CLUB',
            href: '{{club.update_form_url|https://app.clubplatform.org/clubes/registro}}',
            bg: '#0C3C7C',
            color: '#ffffff',
            align: 'center',
            radius: 12,
            fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
            fontWeight: '700',
            fontSize: 15,
            label: 'Botón CTA Oficial',
            isProtected: false,
        };
        if (insertIdx !== -1) {
            newBlocks.splice(insertIdx, 0, defaultBtn);
        } else {
            newBlocks.push(defaultBtn);
        }
    }

    // 4. Garantizar Firma Oficial Distrital si la plantilla carece de ella
    if (!newBlocks.some((b) => b.type === 'global' && (b as GlobalBlockItem).globalKey === 'rotary_signature')) {
        const footerOrCtaIdx = newBlocks.findIndex((b) =>
            b.type === 'global' && ['club_platform_cta', 'rotary_footer'].includes((b as GlobalBlockItem).globalKey || '')
        );
        const defaultSig: GlobalBlockItem = {
            id: newId(),
            type: 'global',
            globalKey: 'rotary_signature',
            label: 'Firma Oficial Distrital',
            isProtected: true,
            isLocked: false,
            title: 'Comité Distrital de Imagen Pública y Comunicaciones',
            subtitle: 'Distrito 4281 de Rotary International',
            motto: '«Dar de sí antes de pensar en sí»',
            bgColor: '#f8fafc',
            borderColor: '#013388',
        };
        if (footerOrCtaIdx !== -1) {
            newBlocks.splice(footerOrCtaIdx, 0, defaultSig);
        } else {
            newBlocks.push(defaultSig);
        }
    }

    // 5. Garantizar CTA Promocional Club Platform si la plantilla carece de él
    if (!newBlocks.some((b) => b.type === 'global' && (b as GlobalBlockItem).globalKey === 'club_platform_cta')) {
        const footerIdx = newBlocks.findIndex((b) =>
            b.type === 'global' && (b as GlobalBlockItem).globalKey === 'rotary_footer'
        );
        const defaultCta: GlobalBlockItem = {
            id: newId(),
            type: 'global',
            globalKey: 'club_platform_cta',
            label: 'CTA Promocional Club Platform',
            isProtected: true,
            isLocked: true,
            enabled: true,
            title: '¡Activa el ecosistema digital de tu club!',
            subtitle: 'Conecta, comunica y potencia el impacto de tu club con Club Platform.',
            buttonText: 'ACTIVAR MI CLUB',
            buttonHref: 'https://rotary4281.org/activar-mi-club',
            buttonBg: '#f7a81b',
            buttonColor: '#0c2340',
            buttonRadius: 20,
            bgType: 'solid',
            bgColor: '#0C3C7C',
            textColor: '#ffffff',
            titleColor: '#ffffff',
            subtitleColor: '#ffffff',
            padTop: 0,
            padBottom: 0,
        };
        if (footerIdx !== -1) {
            newBlocks.splice(footerIdx, 0, defaultCta);
        } else {
            newBlocks.push(defaultCta);
        }
    }

    // 6. Garantizar Pie de Página Institucional Protegido si la plantilla carece de él
    if (!newBlocks.some((b) => b.type === 'global' && (b as GlobalBlockItem).globalKey === 'rotary_footer')) {
        newBlocks.push({
            id: newId(),
            type: 'global',
            globalKey: 'rotary_footer',
            label: 'Pie de Página Institucional Protegido',
            isProtected: true,
            isLocked: false,
            title: '¡SÍGUENOS Y COMPARTE EL ORGULLO ROTARIO!',
            bgType: 'solid',
            bgColor: '#28354B',
            titleColor: '#ffffff',
            textColor: '#94a3b8',
            linkColor: '#cbd5e1',
            showAreas: false,
            showSocial: true,
            socialIconStyle: 'white',
            socialIconSize: 30,
            socialIconGap: 12,
            socialLinks: DEFAULT_FOOTER_SOCIAL_LINKS,
            showWhatsapp: true,
            showWhatsappIcon: true,
            whatsappColor: '#ffffff',
            whatsappText: 'Asistencia directa a través de WhatsApp',
            whatsappUrl: 'https://wa.me/573114308882',
            whatsappFontSize: 12,
            whatsappFontWeight: '400',
            logoUrl: 'https://rotaryd4281.s3.amazonaws.com/media/poa_horizontallockup_rev_es-1.png',
            footerText: 'Copyright © 2026 Rotary Distrito 4281. Todos los derechos reservados.<br/><a href="{{unsubscribe_url}}" target="_blank" style="color:#cbd5e1;text-decoration:underline">Preferencias de comunicación y cancelar suscripción</a>',
            padTop: 0,
            padBottom: 0,
        });
    }

    return {
        ...base,
        settings: normalizedSettings,
        blocks: newBlocks,
    };
};

// ─── Plantilla Maestra Institucional: Rotary en Acción ──────────────────────
export const createRotaryMasterDesign = (campaign?: {
    name?: string;
    messageCentral?: string;
    subject?: string;
    formUrl?: string;
    utmCampaign?: string;
    week?: number;
}): EmailDesign => {
    const title = campaign?.name || 'Tu club transforma comunidades.\n¡Hagámoslo visible!';
    const introText = campaign?.messageCentral
        ? `Estimadas rotarias y estimados rotarios:\n\n${campaign.messageCentral}\n\nRotary en Acción es la plataforma oficial para visibilizar, registrar y difundir ese impacto ante el mundo.`
        : 'Estimadas rotarias y estimados rotarios:\n\nCada semana, los clubes realizan un esfuerzo incansable por sus comunidades: jornadas de salud, agua potable, becas educativas y proyectos sostenibles. Rotary en Acción es la plataforma oficial para visibilizar, registrar y difundir ese impacto ante el mundo.';

    const ctaUrl = campaign?.formUrl || `https://rotary4281.org/rotary-en-accion?utm_source=email_marketing&utm_medium=campaign&utm_campaign=${campaign?.utmCampaign || 'sem01_captacion'}`;

    return {
        version: 1,
        settings: {
            bg: '#e6e6e6',
            contentBg: '#ffffff',
            font: "'Open Sans', Helvetica, Arial, sans-serif",
            textColor: '#334155',
            linkColor: '#013388',
            width: 600,
        },
        blocks: [
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_header',
                label: 'Cabecera Institucional Adaptable',
                isProtected: true,
                isLocked: false,
                logoUrl: '',
                logoMaxWidth: 400,
                logoMaxHeight: 92,
                align: 'center',
                bgColor: '#ffffff',
                padding: '24px 20px',
            },
            {
                id: newId(),
                type: 'heading',
                text: title,
                level: 1,
                align: 'center',
                color: '#013388',
                weight: '300',
                fontSize: 17,
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '300',
                letterSpacing: 0,
                padTop: 8,
                label: 'Título de Campaña (Editable)',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'heading',
                text: 'Hola {{contact.first_name|Líder Rotario(a)}},',
                level: 2,
                align: 'left',
                color: '#0f172a',
                weight: '800',
                fontSize: 18,
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                lineHeight: 1.25,
                padTop: 24,
                letterSpacing: 0,
                label: 'Saludo Personalizado',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'text',
                text: introText,
                align: 'left',
                color: '#334155',
                size: 14,
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '400',
                lineHeight: 1.6,
                padBottom: 0,
                label: 'Cuerpo de Campaña (Editable / Asistido por IA)',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_areas_focus',
                label: '¿Qué puede compartir tu club en Rotary en Acción?',
                isProtected: true,
                isLocked: false,
                title: '¿Qué puede compartir tu club en Rotary en Acción?',
                subtitle: 'El formulario unificado se adapta a lo que elijas para visibilizar el impacto de tu club:',
                bgColor: '#f8fafc',
                padTop: 0,
            },
            {
                id: newId(),
                type: 'text',
                text: '¡Tu club tiene mucho que contar! Ingresa al formulario de Rotary en Acción y comparte las fotos y detalles de tu iniciativa en menos de 3 minutos.',
                align: 'left',
                color: '#334155',
                size: 14,
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '400',
                lineHeight: 1.6,
                label: 'Llamado al Registro (Editable)',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'button',
                text: 'COMPARTIR EN ROTARY EN ACCIÓN',
                href: ctaUrl,
                bg: '#0C3C7C',
                color: '#ffffff',
                align: 'center',
                radius: 12,
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '700',
                fontSize: 15,
                label: 'Botón de Acción Principal (Estilo Protegido / Enlace Dinámico)',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_signature',
                label: 'Firma Oficial Distrital',
                isProtected: true,
                isLocked: false,
                title: 'Comité Distrital de Imagen Pública y Comunicaciones',
                subtitle: 'Distrito 4281 de Rotary International',
                motto: '«Dar de sí antes de pensar en sí»',
                bgColor: '#f8fafc',
                borderColor: '#013388',
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'club_platform_cta',
                label: 'CTA Promocional Club Platform',
                isProtected: true,
                isLocked: true,
                enabled: true,
                title: '¡Activa el ecosistema digital de tu club!',
                subtitle: 'Conecta, comunica y potencia el impacto de tu club con Club Platform.',
                buttonText: 'ACTIVAR MI CLUB',
                buttonHref: 'https://app.clubplatform.org',
                buttonBg: '#f7a81b',
                buttonColor: '#0c2340',
                buttonRadius: 20,
                bgType: 'gradient',
                bgColor: '#0C3C7C',
                bgGradientStart: '#013388',
                bgGradientEnd: '#0c2340',
                bgGradientAngle: 180,
                textColor: '#ffffff',
                titleColor: '#ffffff',
                subtitleColor: '#ffffff',
                padTop: 0,
                padBottom: 0,
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_footer',
                label: 'Pie de Página Institucional Protegido',
                isProtected: true,
                isLocked: false,
                title: '¡SÍGUENOS Y COMPARTE EL ORGULLO ROTARIO!',
                bgType: 'solid',
                bgColor: '#0c2340',
                titleColor: '#ffffff',
                textColor: '#94a3b8',
                linkColor: '#cbd5e1',
                logoUrl: 'https://rotaryd4281.s3.amazonaws.com/media/poa_horizontallockup_rev_es-1.png',
                showAreas: false,
                showSocial: true,
                socialIconStyle: 'white',
                socialIconSize: 30,
                socialIconGap: 12,
                socialLinks: [
                    { network: 'instagram', url: 'https://www.instagram.com/rotary4281', label: 'Instagram' },
                    { network: 'facebook', url: 'https://www.facebook.com/profile.php?id=61576368985137', label: 'Facebook' },
                    { network: 'youtube', url: 'https://youtube.com', label: 'YouTube' },
                    { network: 'web', url: 'https://www.youtube.com/@RotaryDistrito4281', label: 'Rotary en Acción' },
                ],
                showWhatsapp: true,
                showWhatsappIcon: true,
                whatsappColor: '#ffffff',
                whatsappText: 'Asistencia directa a través de WhatsApp',
                whatsappUrl: 'https://wa.me/573114308882',
                whatsappFontSize: 12,
                whatsappFontWeight: '400',
                footerText: 'Copyright © 2026 Rotary Distrito 4281. Todos los derechos reservados.<br/><a href="{{unsubscribe_url}}" target="_blank" style="color:#cbd5e1;text-decoration:underline">Preferencias de comunicación y cancelar suscripción</a>',
                padTop: 0,
                padBottom: 0,
            },
        ],
    };
};

// ─── Plantilla Maestra Institucional: Directorio de Clubes ─────────────────
export const createDirectorioMasterDesign = (campaign?: {
    name?: string;
    messageCentral?: string;
    subject?: string;
    formUrl?: string;
    utmCampaign?: string;
    week?: number;
}): EmailDesign => {
    const title = campaign?.name || 'Tu club merece estar presente.\n¡Actualiza su perfil institucional!';
    const introText = campaign?.messageCentral
        ? `Estimadas rotarias y estimados rotarios:\n\n${campaign.messageCentral}\n\nCada club Rotary, Rotaract e Interact de nuestro Distrito 4281 tiene una identidad, liderazgo y labor comunitaria que merece ser visible ante la sociedad en el Directorio Oficial.`
        : 'Estimadas rotarias y estimados rotarios:\n\nCada club Rotary, Rotaract e Interact de nuestro Distrito 4281 tiene una historia, un liderazgo y un compromiso comunitario que merece ser reconocido y visibilizado en el Directorio Oficial.';

    const ctaUrl = campaign?.formUrl || '{{club.update_form_url|https://app.clubplatform.org/clubes/registro}}';
    const ctaText = campaign?.week === 4
        ? 'REVISAR EL PERFIL DE MI CLUB'
        : 'ACTUALIZAR EL PERFIL DE MI CLUB';

    const directorioInfoHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;background-color:#f8fafc;border-left:4px solid #013388;border-radius:0 12px 12px 0">
  <tr>
    <td style="padding:16px 20px;font-family:'Open Sans',Helvetica,Arial,sans-serif;color:#334155;font-size:14px;line-height:1.6">
      <div style="font-weight:700;color:#0f172a;font-size:15px;margin-bottom:6px">Directorio Oficial de Clubes Distrito 4281:</div>
      <div style="font-size:13.5px;color:#64748b;line-height:1.5">Centraliza la ficha pública de <strong>{{club.name|su Club}}</strong> en <strong>{{club.city|su localidad}}</strong>, facilitando que nuevos miembros, aliados estratégicos y la comunidad general puedan contactarlos y conocer sus programas de servicio.</div>
    </td>
  </tr>
</table>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;background-color:#f1f5f9;border:1px solid #e2e8f0;border-radius:12px">
  <tr>
    <td style="padding:18px 20px;font-family:'Open Sans',Helvetica,Arial,sans-serif">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:8px">
        <tr>
          <td align="left" style="font-size:13px;font-weight:700;color:#0f172a">Estado del perfil institucional</td>
          <td align="right" style="font-size:13px;font-weight:800;color:#013388">{{club.completion_percentage|0%}}</td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background-color:#e2e8f0;border-radius:9999px;height:8px;line-height:8px;font-size:0;width:100%">
        <tr>
          <td width="{{club.completion_percentage|15%}}" style="background-color:#013388;border-radius:9999px;height:8px">&nbsp;</td>
          <td>&nbsp;</td>
        </tr>
      </table>
      <div style="margin-top:10px;font-size:12px;color:#64748b;line-height:1.4">Iniciar la ficha toma menos de 5 minutos y no requiere contraseñas complejas.</div>
    </td>
  </tr>
</table>`;

    return {
        version: 1,
        settings: {
            bg: '#e6e6e6',
            contentBg: '#ffffff',
            font: "'Open Sans', Helvetica, Arial, sans-serif",
            textColor: '#334155',
            linkColor: '#013388',
            width: 600,
        },
        blocks: [
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_header',
                label: 'Cabecera Institucional Adaptable',
                isProtected: true,
                isLocked: false,
                logoUrl: '',
                logoMaxWidth: 400,
                logoMaxHeight: 92,
                align: 'center',
                bgColor: '#ffffff',
                padding: '24px 20px',
            },
            {
                id: newId(),
                type: 'heading',
                text: title,
                level: 1,
                align: 'center',
                color: '#013388',
                weight: '300',
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '300',
                fontSize: 17,
                padTop: 8,
                letterSpacing: 0,
                label: 'Título de Campaña Directorio',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'heading',
                text: 'Hola {{contact.first_name|Líder Rotario(a)}},',
                level: 2,
                align: 'left',
                color: '#0f172a',
                weight: '800',
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '800',
                fontSize: 18,
                padTop: 24,
                lineHeight: 1.25,
                letterSpacing: 0,
                label: 'Saludo Personalizado',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'text',
                text: introText,
                align: 'left',
                color: '#334155',
                size: 14,
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '400',
                lineHeight: 1.6,
                padBottom: 0,
                label: 'Cuerpo de Campaña (Editable / IA)',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'html',
                html: directorioInfoHtml,
                label: 'Tarjeta de Estado del Perfil Institucional',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'button',
                text: ctaText,
                href: ctaUrl,
                bg: '#0C3C7C',
                color: '#ffffff',
                align: 'center',
                radius: 12,
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '700',
                fontSize: 15,
                label: 'Botón CTA Oficial Directorio',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_signature',
                label: 'Firma Oficial Distrital',
                isProtected: true,
                isLocked: false,
                title: 'Gobernación del Distrito 4281 · Comité de Directorio e Imagen Pública',
                subtitle: 'Distrito 4281 de Rotary International',
                motto: '«Dar de sí antes de pensar en sí»',
                bgColor: '#f8fafc',
                borderColor: '#013388',
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'club_platform_cta',
                label: 'CTA Promocional Club Platform',
                isProtected: true,
                isLocked: true,
                enabled: true,
                title: '¡Activa el ecosistema digital de tu club!',
                subtitle: 'Conecta, comunica y potencia el impacto de tu club con Club Platform.',
                buttonText: 'ACTIVAR MI CLUB',
                buttonHref: 'https://rotary4281.org/activar-mi-club',
                buttonBg: '#f7a81b',
                buttonColor: '#0c2340',
                buttonRadius: 20,
                bgType: 'solid',
                bgColor: '#0C3C7C',
                textColor: '#ffffff',
                titleColor: '#ffffff',
                subtitleColor: '#ffffff',
                padTop: 0,
                padBottom: 0,
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_footer',
                label: 'Pie de Página Institucional Protegido',
                isProtected: true,
                isLocked: false,
                title: '¡SÍGUENOS Y COMPARTE EL ORGULLO ROTARIO!',
                bgType: 'solid',
                bgColor: '#28354B',
                titleColor: '#ffffff',
                textColor: '#94a3b8',
                linkColor: '#cbd5e1',
                logoUrl: 'https://rotaryd4281.s3.amazonaws.com/media/poa_horizontallockup_rev_es-1.png',
                showAreas: false,
                showSocial: true,
                socialIconStyle: 'white',
                socialIconSize: 30,
                socialIconGap: 12,
                socialLinks: [
                    { network: 'instagram', url: 'https://www.instagram.com/rotary4281', label: 'Instagram' },
                    { network: 'facebook', url: 'https://www.facebook.com/profile.php?id=61576368985137', label: 'Facebook' },
                    { network: 'youtube', url: 'https://youtube.com', label: 'YouTube' },
                    { network: 'web', url: 'https://rotary4281.org', label: 'Distrito 4281' },
                ],
                showWhatsapp: true,
                showWhatsappIcon: true,
                whatsappColor: '#ffffff',
                whatsappText: 'Asistencia directa a través de WhatsApp',
                whatsappUrl: 'https://wa.me/573114308882',
                whatsappFontSize: 12,
                whatsappFontWeight: '400',
                footerText: 'Copyright © 2026 Rotary Distrito 4281. Todos los derechos reservados.<br/><a href="{{unsubscribe_url}}" target="_blank" style="color:#cbd5e1;text-decoration:underline">Preferencias de comunicación y cancelar suscripción</a>',
                padTop: 0,
                padBottom: 0,
            },
        ],
    };
};

// ─── Plantilla Maestra Institucional: Feria de Proyectos Colombia ──────────
export const createFeriaMasterDesign = (campaign?: {
    name?: string;
    messageCentral?: string;
    subject?: string;
    formUrl?: string;
    utmCampaign?: string;
    week?: number;
}): EmailDesign => {
    const title = campaign?.name || 'Convocatoria Oficial: Postula tu proyecto\na la Feria de Proyectos Rotary Colombia';
    const introText = campaign?.messageCentral
        ? `Estimadas rotarias y estimados rotarios:\n\n${campaign.messageCentral}\n\nLa Feria de Proyectos es la vitrina internacional más importante de Colombia para conectar proyectos con clubes aliados, subvenciones globales de La Fundación Rotaria y financiamiento sostenible.`
        : 'Estimadas rotarias y estimados rotarios:\n\nLa Feria de Proyectos Rotary Colombia abre su convocatoria oficial para que clubes de todo el país y de la red internacional postulen, actualicen y visibilicen sus proyectos de servicio transformador.';

    const ctaUrl = campaign?.formUrl || `https://rotaryprojectfaircolombia.org/rotary-en-accion?canal=feria&utm_source=email_marketing&utm_medium=campaign&utm_campaign=${campaign?.utmCampaign || 'feria_proyectos'}`;
    const ctaText = campaign?.week === 2
        ? 'ACTUALIZAR AVANCES DEL PROYECTO'
        : 'POSTULAR PROYECTO EN LA FERIA';

    const feriaFocusAreasHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px">
  <tr>
    <td style="padding:18px 20px;font-family:'Open Sans',Helvetica,Arial,sans-serif">
      <div style="font-size:13px;font-weight:800;color:#013388;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:8px">
        &#127775; Propósitos de Postulación y Evolución en la Feria:
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
        <tr>
          <td width="50%" valign="top" style="padding:4px 6px 4px 0;font-size:12px;color:#334155;line-height:1.5">
            <strong>&#128161; Proyecto Nuevo:</strong> Inicia tu postulación formal para conectar con clubes patrocinadores.<br/>
            <strong>&#128200; Avances de Obra:</strong> Registra evidencias, porcentaje de avance e hitos alcanzados.
          </td>
          <td width="50%" valign="top" style="padding:4px 0 4px 6px;font-size:12px;color:#334155;line-height:1.5">
            <strong>&#128176; Financiación / Aliados:</strong> Busca clubes internacionales y subvenciones globales.<br/>
            <strong>&#127942; Historia de Éxito:</strong> Visibiliza resultados e impacto medible en tu comunidad.
          </td>
        </tr>
      </table>
      <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #cbd5e1;font-size:11.5px;color:#64748b;line-height:1.4">
        Abarca las 7 áreas de interés oficiales de Rotary: Paz, Salud, Agua, Madres y Niños, Educación, Desarrollo Económico y Medio Ambiente.
      </div>
    </td>
  </tr>
</table>`;

    return {
        version: 1,
        settings: {
            bg: '#e6e6e6',
            contentBg: '#ffffff',
            font: "'Open Sans', Helvetica, Arial, sans-serif",
            textColor: '#334155',
            linkColor: '#013388',
            width: 600,
        },
        blocks: [
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_header',
                label: 'Cabecera Institucional Feria de Proyectos',
                isProtected: true,
                isLocked: false,
                logoUrl: 'https://rotary-platform-assets.s3.us-east-1.amazonaws.com/clubs/322c2f88-ad33-484d-bb54-272de9262d72/images/1785773906008-FeriadeProyectosRotary-Logo_(1).png',
                logoMaxWidth: 340,
                logoMaxHeight: 80,
                align: 'center',
                bgColor: '#ffffff',
                padding: '24px 20px',
            },
            {
                id: newId(),
                type: 'heading',
                text: title,
                level: 1,
                align: 'center',
                color: '#013388',
                weight: '300',
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '300',
                fontSize: 17,
                padTop: 8,
                letterSpacing: 0,
                label: 'Título de Campaña Feria',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'heading',
                text: 'Hola {{contact.first_name|Líder Rotario(a)}},',
                level: 2,
                align: 'left',
                color: '#0f172a',
                weight: '800',
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '800',
                fontSize: 18,
                padTop: 24,
                lineHeight: 1.25,
                letterSpacing: 0,
                label: 'Saludo Personalizado',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'text',
                text: introText,
                align: 'left',
                color: '#334155',
                size: 14,
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '400',
                lineHeight: 1.6,
                padBottom: 0,
                label: 'Cuerpo de Campaña (Editable / IA)',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'html',
                html: feriaFocusAreasHtml,
                label: 'Áreas de Interés y Propósitos de la Feria',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'button',
                text: ctaText,
                href: ctaUrl,
                bg: '#0C3C7C',
                color: '#ffffff',
                align: 'center',
                radius: 12,
                fontFamily: "'Open Sans', Helvetica, Arial, sans-serif",
                fontWeight: '700',
                fontSize: 15,
                label: 'Botón CTA Oficial Feria',
                isProtected: false,
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_signature',
                label: 'Firma Oficial Feria de Proyectos',
                isProtected: true,
                isLocked: false,
                title: 'Comité Organizador · Feria de Proyectos Rotary Colombia',
                subtitle: 'Distritos 4271 y 4281 · Rotary International',
                motto: '«Dar de sí antes de pensar en sí»',
                bgColor: '#f8fafc',
                borderColor: '#013388',
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'club_platform_cta',
                label: 'CTA Promocional Club Platform',
                isProtected: true,
                isLocked: true,
                enabled: true,
                title: '¡Activa el ecosistema digital de tu club!',
                subtitle: 'Conecta, comunica y potencia el impacto de tu club con Club Platform.',
                buttonText: 'ACTIVAR MI CLUB',
                buttonHref: 'https://app.clubplatform.org/activar-mi-club',
                buttonBg: '#f7a81b',
                buttonColor: '#0c2340',
                buttonRadius: 20,
                bgType: 'solid',
                bgColor: '#0C3C7C',
                textColor: '#ffffff',
                titleColor: '#ffffff',
                subtitleColor: '#ffffff',
                padTop: 0,
                padBottom: 0,
            },
            {
                id: newId(),
                type: 'global',
                globalKey: 'rotary_footer',
                label: 'Pie de Página Institucional Protegido',
                isProtected: true,
                isLocked: false,
                title: '¡SÍGUENOS Y COMPARTE EL ORGULLO ROTARIO!',
                bgType: 'solid',
                bgColor: '#28354B',
                titleColor: '#ffffff',
                textColor: '#94a3b8',
                linkColor: '#cbd5e1',
                logoUrl: 'https://rotaryd4281.s3.amazonaws.com/media/poa_horizontallockup_rev_es-1.png',
                showAreas: false,
                showSocial: true,
                socialIconStyle: 'white',
                socialIconSize: 30,
                socialIconGap: 12,
                socialLinks: [
                    { network: 'instagram', url: 'https://www.instagram.com/rotary4281', label: 'Instagram' },
                    { network: 'facebook', url: 'https://www.facebook.com/profile.php?id=61576368985137', label: 'Facebook' },
                    { network: 'youtube', url: 'https://youtube.com', label: 'YouTube' },
                    { network: 'web', url: 'https://rotaryprojectfaircolombia.org', label: 'Feria de Proyectos' },
                ],
                showWhatsapp: true,
                showWhatsappIcon: true,
                whatsappColor: '#ffffff',
                whatsappText: 'Asistencia directa a través de WhatsApp',
                whatsappUrl: 'https://wa.me/573114308882',
                whatsappFontSize: 12,
                whatsappFontWeight: '400',
                footerText: 'Feria de Proyectos Rotary Colombia · Distritos 4271 y 4281.<br/>&copy; 2026 Rotary International. Todos los derechos reservados.<br/><a href="{{unsubscribe_url}}" target="_blank" style="color:#cbd5e1;text-decoration:underline">Preferencias de comunicación y cancelar suscripción</a>',
                padTop: 0,
                padBottom: 0,
            },
        ],
    };
};

/**
 * Resuelve el diseño institucional completo para una campaña según su canal.
 */
export const createChannelCampaignDesign = (
    channel: 'rotary_en_accion' | 'directorio_clubes' | 'feria_proyectos',
    campaign?: {
        code?: string;
        name?: string;
        messageCentral?: string;
        subject?: string;
        formUrl?: string;
        utmCampaign?: string;
        week?: number;
    }
): EmailDesign => {
    if (channel === 'directorio_clubes') {
        return createDirectorioMasterDesign(campaign);
    }
    if (channel === 'feria_proyectos') {
        return createFeriaMasterDesign(campaign);
    }
    return createRotaryMasterDesign(campaign);
};

/**
 * Garantiza que nunca se envíe ni previsualice una variable sin resolver (ej. {{contact.first_name}}).
 * Sustituye variables con valores suministrados o recurre a fallbacks institucionales legibles y elegantes.
 */
export const cleanUnresolvedVariables = (
    content: string,
    sampleValues: Record<string, string> = {}
): string => {
    if (!content || typeof content !== 'string') return content || '';
    let res = content;
    // 1. Reemplazar variables conocidas provistas explícitamente
    for (const [k, v] of Object.entries(sampleValues)) {
        const regex = new RegExp(`\\{\\{\\s*${k.replace(/\./g, '\\.')}(\\s*\\|\\s*[^}]+)?\\}\\}`, 'gi');
        res = res.replace(regex, v);
    }
    // 2. Si la expresión tiene fallback explícito {{variable|Fallback}}, extraer dicho fallback
    res = res.replace(/\{\{\s*[\w\.\-_]+(?:\s*\|\s*([^}]+))\s*\}\}/g, (_match, fallback) => fallback.trim());
    // 3. Fallbacks universales de contingencia para cualquier variable residual
    const commonFallbacks: Record<string, string> = {
        'contact.first_name': 'Líder Rotario(a)',
        'contact.name': 'Líder Rotario(a)',
        'contact.role': 'Líder Rotario',
        'club.name': 'su Club',
        'club.type': 'Club Rotario',
        'club.city': 'su localidad',
        'club.completion_percentage': '0%',
        'club.missing_fields': 'Información institucional y fotografías',
        'club.profile_url': 'https://app.clubplatform.org/clubes/directorio',
        'club.update_form_url': 'https://app.clubplatform.org/clubes/registro',
        'form_url': 'https://rotary4281.org/rotary-en-accion',
        'feria_form_url': 'https://rotaryprojectfaircolombia.org/rotary-en-accion?canal=feria',
        'activar_club_url': 'https://rotary4281.org/activar-mi-club',
        'unsubscribe_url': '#'
    };
    res = res.replace(/\{\{\s*([\w\.\-_]+)\s*\}\}/g, (_match, varName) => {
        const lower = varName.toLowerCase();
        return commonFallbacks[lower] !== undefined ? commonFallbacks[lower] : '';
    });
    return res;
};

// Catálogo de bloques globales institucionales reutilizables
export const getRotaryGlobalBlocksCatalog = () => [
    {
        key: 'rotary_header',
        name: 'Cabecera Institucional Adaptable',
        category: 'Cabecera',
        description: 'Logo oficial adaptado automáticamente a la identidad institucional del sitio activo.',
        isProtected: true,
    },
    {
        key: 'rotary_areas_focus',
        name: '¿Qué puede compartir tu club en Rotary en Acción?',
        category: 'Contenido',
        description: 'Las 15 categorías oficiales del formulario público de Rotary en Acción en formato compacto y adaptable.',
        isProtected: true,
    },
    {
        key: 'rotary_signature',
        name: 'Firma Oficial Distrital',
        category: 'Firmas',
        description: 'Firma del Comité Distrital de Imagen Pública y Comunicaciones.',
        isProtected: true,
    },
    {
        key: 'club_platform_cta',
        name: 'CTA Promocional Club Platform',
        category: 'Promoción',
        description: 'Bloque inspirado en Shopify para activar nuevos clubes en Club Platform (global y opcional).',
        isProtected: true,
    },
    {
        key: 'rotary_footer',
        name: 'Footer Institucional Protegido',
        category: 'Pie de página',
        description: 'Insignias de áreas de interés, redes sociales, asistencia WhatsApp y enlace de baja legal.',
        isProtected: true,
    },
];

// Inyección no destructiva de contenido de campaña en una plantilla maestra
export const injectCampaignIntoDesign = (
    masterDesign: EmailDesign,
    campaign: {
        subject?: string;
        name?: string;
        messageCentral?: string;
        contentHtml?: string;
        formUrl?: string;
        utmCampaign?: string;
    }
): EmailDesign => {
    const base = normalizeInstitutionalDesign(masterDesign || createRotaryMasterDesign());
    const blocks = base.blocks.map((b) => {
        // Bloques protegidos quedan 100% intactos
        if (b.isProtected) return { ...b };

        // Actualizar el título de campaña en el bloque editable de cabecera de contenido
        if (b.type === 'heading' && (b.label?.includes('Título') || b.level === 1)) {
            return {
                ...b,
                text: campaign.name || b.text,
            };
        }

        // Si es el texto de campaña editable
        if (b.type === 'text' && (b.label?.includes('Cuerpo') || b.label?.includes('Editable'))) {
            return {
                ...b,
                text: campaign.messageCentral
                    ? `Estimadas rotarias y estimados rotarios:\n\n${campaign.messageCentral}\n\nLos invitamos a ingresar al formulario unificado y postular las evidencias de su club.`
                    : b.text,
            };
        }

        // Si es el botón CTA
        if (b.type === 'button') {
            const url = campaign.formUrl || `https://app.clubplatform.org/rotary-en-accion?utm_source=email_marketing&utm_medium=campaign&utm_campaign=${campaign.utmCampaign || 'rotary_campana'}`;
            return {
                ...b,
                href: url,
            };
        }

        return { ...b };
    });

    return {
        ...base,
        blocks,
    };
};

