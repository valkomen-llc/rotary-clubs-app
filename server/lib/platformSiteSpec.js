// ════════════════════════════════════════════════════════════════════
// Sitio web de Club Platform — el criterio — v4.1348.0
//
// Puro: sin base, sin red. Lo usan el controlador, las pruebas y (por espejo)
// `src/lib/platformSiteSpec.ts`. Al tocar uno, tocar el otro: lo fija
// `scripts/test-platform-site.mjs`.
//
// El sitio institucional de la PLATAFORMA se arma con el mismo motor que la
// página por contenedores de Programas (v4.1281): una LISTA CERRADA de
// contenedores con contenido editable, estilo acotado y botones de acción
// controlada. Nunca HTML, CSS ni JavaScript: el administrador elige entre
// opciones y el servidor las sanea. Lo que cambia frente a Programas:
//
//   · es un sitio, no una página: varias PÁGINAS con su dirección y su SEO;
//   · no pertenece a un club: su dueño es la administración central y sus
//     datos viven en tablas `PlatformSite*`, fuera de todo tenant;
//   · una capacidad (tarjeta de «Ecosistema de soluciones») sólo llega al
//     público si está marcada como VERIFICADA: lo que está en desarrollo se
//     puede redactar, pero no se anuncia;
//   · los sitios del ecosistema se REFERENCIAN por id y se resuelven contra
//     datos públicos (nombre, logotipo, dominio): nada interno de un club.
// ════════════════════════════════════════════════════════════════════

// v4.1437: el contenido de fábrica de la página «Soluciones → Distritos» (datos puros).
import { DISTRICT_PAGE, DISTRICT_PAGE_SLUG, DISTRICT_NAV_PARENT, DISTRICT_NAV_CHILD } from './platformDistrictPage.js';

const str = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const multi = (v, max) => String(v ?? '').trim().replace(/\r\n/g, '\n').slice(0, max);
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const bool = (v, d = false) => (typeof v === 'boolean' ? v : d);
const clampInt = (v, min, max, d) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
const oneOf = (v, list, d) => (list.includes(v) ? v : d);


export const SITE_SCHEMA_VERSION = 14;
/** La fila única del sitio institucional. */
export const PLATFORM_SITE_ID = 'main';
/** El tipo de sitio: NO es un club ni un tenant ordinario. */
export const PLATFORM_SITE_TYPE = 'platform';
export const PLATFORM_SITE_TYPE_LABEL = 'Sitio institucional de plataforma';
export const ADMIN_HOST = 'app.clubplatform.org';
export const DEFAULT_PUBLIC_HOST = 'clubplatform.org';

export const normalizeLink = (raw) => {
    const value = str(raw, 800);
    if (!value) return null;
    let url;
    try { url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`); } catch { return null; }
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (!url.hostname || !url.hostname.includes('.')) return null;
    if (url.username || url.password) return null;
    return url.toString();
};

/** Un nombre de host público: minúsculas, sin esquema, sin ruta, sin puerto. */
export const normalizeHost = (raw) => {
    const v = String(raw ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    return /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(v) ? v : '';
};

// ─── Catálogos cerrados ────────────────────────────────────────────────

export const BACKGROUNDS = [
    { id: 'white', label: 'Blanco' },
    { id: 'light', label: 'Azul claro' },
    { id: 'gray', label: 'Gris con textura (como las cifras del inicio de un sitio)' },
    { id: 'geo', label: 'Azul institucional con textura (como «Somos gente de acción»)' },
    { id: 'blue', label: 'Azul institucional' },
    { id: 'navy', label: 'Azul marino' },
    { id: 'slate', label: 'Azul pizarra #212C3F (como el pie de rotary.org)' },
];
export const BACKGROUND_IDS = BACKGROUNDS.map(b => b.id);

export const ICONS = [
    { id: 'globe', label: 'Mundo / sitio web' }, { id: 'monitor', label: 'Pantalla' }, { id: 'layout', label: 'Panel' }, { id: 'chart', label: 'Analítica' },
    { id: 'megaphone', label: 'Comunicación' }, { id: 'mail', label: 'Correo' }, { id: 'message', label: 'Mensajería' }, { id: 'users', label: 'Personas' },
    { id: 'shield', label: 'Seguridad y permisos' }, { id: 'zap', label: 'Automatización' }, { id: 'plug', label: 'Integraciones' }, { id: 'bot', label: 'Inteligencia artificial' },
    { id: 'search', label: 'Buscadores (SEO)' }, { id: 'languages', label: 'Idiomas' }, { id: 'calendar', label: 'Eventos' }, { id: 'folder', label: 'Proyectos' },
    { id: 'image', label: 'Multimedia' }, { id: 'file', label: 'Contenidos' }, { id: 'card', label: 'Pagos' }, { id: 'layers', label: 'Módulos' },
    { id: 'settings', label: 'Configuración' }, { id: 'palette', label: 'Identidad visual' }, { id: 'rocket', label: 'Publicación' }, { id: 'refresh', label: 'Evolución' },
    { id: 'heart', label: 'Corazón' }, { id: 'star', label: 'Estrella' }, { id: 'check', label: 'Verificado' }, { id: 'sparkles', label: 'Destellos' },
    { id: 'help', label: 'Pregunta' }, { id: 'arrow', label: 'Flecha' },
    // v4.1377: para los menús y submenús (tipos de organización y soluciones).
    { id: 'district', label: 'Distrito' }, { id: 'club', label: 'Club' }, { id: 'rotaract', label: 'Rotaract / jóvenes profesionales' },
    { id: 'interact', label: 'Interact / escuela' }, { id: 'exchange', label: 'Programa de intercambio' }, { id: 'association', label: 'Asociación' },
    { id: 'fair', label: 'Feria de proyectos' }, { id: 'convention', label: 'Evento o convención' }, { id: 'zone', label: 'Zona / región' },
    { id: 'coordination', label: 'Coordinación' }, { id: 'finance', label: 'Tecnología financiera' }, { id: 'crowdfunding', label: 'Crowdfunding' },
    { id: 'fundraising', label: 'Recaudación de fondos' }, { id: 'donation', label: 'Donación' }, { id: 'award', label: 'Reconocimiento' },
    { id: 'training', label: 'Capacitación' }, { id: 'idea', label: 'Idea / innovación' }, { id: 'target', label: 'Objetivo' },
    // v4.1431: los beneficios de «Tecnología al servicio del talento rotario».
    { id: 'handshake', label: 'Alianzas / colaboración' }, { id: 'clock', label: 'Tiempo' }, { id: 'archive', label: 'Archivo / legado' }, { id: 'brain', label: 'Capacidades / innovación' },
];
export const ICON_IDS = ICONS.map(i => i.id);
export const isIcon = (v) => ICON_IDS.includes(String(v || ''));

export const SPACINGS = [{ id: 'compact', label: 'Compacto' }, { id: 'normal', label: 'Normal' }, { id: 'wide', label: 'Amplio' }];
export const ANIMATIONS = [{ id: 'none', label: 'Sin animación' }, { id: 'fade', label: 'Aparecer' }, { id: 'rise', label: 'Aparecer subiendo' }];

/** Qué hace un botón. */
export const BUTTON_ACTIONS = [
    { id: 'section', label: 'Ir a un contenedor de esta página' },
    { id: 'page', label: 'Ir a otra página del sitio' },
    { id: 'contact', label: 'Ir al formulario de contacto' },
    { id: 'app', label: 'Entrar al panel (app.clubplatform.org)' },
    { id: 'training', label: 'Agendar capacitación (/agendar-capacitacion)' },
    { id: 'external', label: 'Enlace externo' },
    { id: 'none', label: 'Sin acción (oculto)' },
];
const ACTION_IDS = BUTTON_ACTIONS.map(a => a.id);

/**
 * Direcciones que una página del sitio NO puede tomar: son rutas de la
 * aplicación. El sitio y la aplicación comparten el mismo despliegue, así que
 * una página llamada «admin» o «login» taparía (o sería tapada por) la ruta
 * real. `api` y `admin` además no deben quedar nunca detrás de contenido
 * editable.
 */
/**
 * Herramientas de la plataforma que viven DENTRO del sitio institucional, con
 * su cabecera y su pie (v4.1368). No son páginas del editor: son rutas de la
 * aplicación. Su dirección queda reservada para que ninguna página la tape.
 */
export const PLATFORM_TOOLS = [
    { id: 'training', path: '/agendar-capacitacion', title: 'Agendar capacitación', description: 'Agenda una capacitación o una sesión de soporte de Club Platform para tu club, distrito u organización: elige el tema, la fecha y la hora.' },
    // v4.1374: la página de contacto, como la de los sitios de clubes y distritos.
    { id: 'contact', path: '/contacto', title: 'Contacto', description: 'Escríbele al equipo de Club Platform: solicita información, una presentación de la plataforma o soporte para tu club, distrito u organización.' },
];
/** Un enlace «externo» a una herramienta propia (p. ej. app.clubplatform.org/agendar-capacitacion) se sirve en el sitio. */
export const toolForUrl = (url) => {
    try {
        const u = new URL(String(url || ''));
        if (!/^(www\.|app\.)?clubplatform\.org$/i.test(u.hostname)) return null;
        const path = u.pathname.replace(/\/+$/, '') || '/';
        const t = PLATFORM_TOOLS.find(x => x.path === path);
        return t ? { ...t, search: u.search } : null;
    } catch { return null; }
};

export const RESERVED_SLUGS = [
    'admin', 'api', 'login', 'registro', 'restablecer', 'verify-email', 'assets', 'static', 'sitemap.xml', 'robots.txt', 'favicon.ico',
    'blog', 'proyectos', 'eventos', 'contacto', 'programas', 'cursos', 'mis-cursos', 'aportes', 'checkout', 'tienda', 'shop', 'cart', 'order',
    'quienes-somos', 'nuestras-causas', 'mi-proyecto', 'mi-inscripcion', 'capacitaciones', 'descargas', 'donacion', 'r', 'l', 'vista-previa',
    'agendar-capacitacion', 'mi-capacitacion',
];

export const slugify = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
/**
 * La dirección de una página (v4.1437): hasta tres tramos separados por «/»,
 * cada uno saneado como un slug (`soluciones/distritos`). Sin «/» es lo mismo
 * que `slugify`, así que las direcciones guardadas no cambian.
 */
export const PAGE_PATH_SEGMENTS = 3;
export const slugifyPath = (v) => String(v ?? '').split('/').map(slugify).filter(Boolean).slice(0, PAGE_PATH_SEGMENTS).join('/').slice(0, 80).replace(/[-/]+$/, '');

const makeId = (prefix, rand = Math.random) => `${prefix}-${Math.floor(rand() * 0xffffff).toString(16).padStart(6, '0')}`;
const idOr = (v, prefix) => (/^[a-z0-9-]{3,40}$/.test(String(v || '')) ? String(v) : makeId(prefix));

export const shapeButton = (raw, fallback = {}) => {
    const b = obj(raw);
    const a = obj(b.action);
    const type = ACTION_IDS.includes(a.type) ? a.type : (fallback.action?.type || 'none');
    let target = str(a.target, 300);
    if (type === 'external') target = normalizeLink(target) || '';
    else if (type === 'page') target = slugifyPath(target);
    else if (type === 'section') target = /^[a-z0-9-]{3,40}$/.test(target) ? target : '';
    else target = '';
    return {
        label: str(b.label, 60) || fallback.label || '',
        icon: isIcon(b.icon) ? b.icon : (fallback.icon || ''),
        variant: oneOf(b.variant, ['primary', 'secondary', 'gold'], fallback.variant || 'primary'),
        action: { type, target },
    };
};

export const shapeImage = (raw) => {
    const i = obj(raw);
    return {
        url: normalizeLink(i.url) || '',
        alt: str(i.alt, 200),
        focalX: clampInt(i.focalX, 0, 100, 50),
        focalY: clampInt(i.focalY, 0, 100, 50),
    };
};

// ─── Tipos de contenedor ───────────────────────────────────────────────

/** `single`: una sola instancia por página. `source`: de dónde toma datos reales. */
export const BLOCK_TYPES = {
    hero: { id: 'hero', label: 'Portada', single: true, source: null, help: 'Antetítulo, título, descripción, dos botones y el recurso multimedia: la ventana ilustrativa original, una imagen o un video.' },
    about: { id: 'about', label: 'Qué es Club Platform', single: false, source: null, help: 'Texto y, a su lado, un video institucional, una imagen o tres tarjetas (plataforma central → sitios → herramientas).' },
    solutions: { id: 'solutions', label: 'Ecosistema de soluciones', single: false, source: null, help: 'Tarjetas de capacidades. Sólo las marcadas como verificadas llegan al público.' },
    steps: { id: 'steps', label: 'Cómo funciona', single: false, source: null, help: 'Pasos numerados del proceso de adopción.' },
    architecture: { id: 'architecture', label: 'Tecnología y arquitectura', single: true, source: null, help: 'Diagrama: el sistema central conectado con sus servicios.' },
    benefits: { id: 'benefits', label: 'Beneficios', single: false, source: null, help: 'Lista de beneficios concretos con ícono.' },
    sites: { id: 'sites', label: 'Sitios del ecosistema', single: true, source: 'sites', help: 'Sitios reales y publicados que tú eliges. Sólo nombre, logotipo y enlace público.' },
    logos: { id: 'logos', label: 'Franja de logos', single: true, source: 'sites', help: 'Los logotipos de los sitios que ya funcionan con Club Platform, desplazándose en una franja. Automático: todos los sitios activos con su dominio conectado.' },
    feature: { id: 'feature', label: 'Texto e imagen', single: false, source: null, help: 'Dos columnas: texto y botón a un lado, imagen al otro.' },
    text: { id: 'text', label: 'Texto', single: false, source: null, help: 'Título y párrafos. Para páginas como condiciones o privacidad.' },
    faq: { id: 'faq', label: 'Preguntas frecuentes', single: false, source: null, help: 'Preguntas y respuestas desplegables.' },
    contact: { id: 'contact', label: 'Llamado final y contacto', single: true, source: 'leads', help: 'Texto de cierre y el formulario real de solicitud de información.' },
    process: { id: 'process', label: 'Cómo trabajamos (animado)', single: true, source: null, help: 'Cuatro etapas numeradas, cada una con su animación: diagnóstico, ecosistema, conexión y medición. El bloque «Cómo trabajamos» de Valkomerce, con los conceptos de Club Platform.' },
    // v4.1431 — Bloque 04 de la portada.
    talent: { id: 'talent', label: 'Tecnología al servicio del talento rotario', single: true, source: null, help: 'Sobre azul institucional: antetítulo, titular con un fragmento destacado, descripción y cierre; dos fotografías circulares (la de personas, más grande) y una cuadrícula de beneficios con ícono, sin tarjetas.' },
    // v4.1437 — la plantilla de las páginas de SOLUCIONES (la primera: «Soluciones → Distritos»).
    purpose: { id: 'purpose', label: 'Propósito de la solución', single: true, source: null, help: 'Relato institucional con fotografía real y, debajo, dos columnas comparables (p. ej. comunicación interna y externa) con públicos, contenidos y propósito.' },
    capabilities: { id: 'capabilities', label: 'Soluciones y capacidades', single: true, source: null, help: 'Cuadrícula de categorías con ícono y detalle desplegable, y el esquema «equipo → inteligencia institucional → asistentes». Sólo las categorías verificadas se publican.' },
    ecosystem: { id: 'ecosystem', label: 'Rotary en Acción (ecosistema animado)', single: true, source: null, help: 'Animación vectorial: los clubes publican, el distrito revisa, integra y amplifica. Con los pasos del recorrido y un botón.' },
    cases: { id: 'cases', label: 'Experiencias reales', single: true, source: null, help: 'Casos de implementación con captura real, organización, capacidades y enlace. Sólo los autorizados se publican.' },
    support: { id: 'support', label: 'Acompañamiento y continuidad', single: true, source: null, help: 'Acompañamiento con fotografía y cuatro dimensiones, el esquema de continuidad entre periodos y el llamado final con dos botones.' },
};
export const BLOCK_TYPE_IDS = Object.keys(BLOCK_TYPES);

const STYLE_DEFAULTS = {
    // v4.1370: la portada lleva el fondo de «Somos gente de acción» de los sitios de distritos y clubes.
    hero: { background: 'geo', align: 'left', imageSide: 'right' },
    // v4.1402 — «Qué es» con la textura gris de «Preguntas frecuentes».
    about: { background: 'gray', align: 'left', imageSide: 'right' },
    solutions: { background: 'gray', align: 'center', imageSide: 'right' },
    steps: { background: 'white', align: 'center', imageSide: 'right' },
    architecture: { background: 'geo', align: 'center', imageSide: 'right' },
    benefits: { background: 'slate', align: 'center', imageSide: 'right' },
    sites: { background: 'light', align: 'center', imageSide: 'right' },
    logos: { background: 'white', align: 'center', imageSide: 'right' },
    feature: { background: 'white', align: 'left', imageSide: 'right' },
    text: { background: 'white', align: 'left', imageSide: 'right' },
    faq: { background: 'gray', align: 'center', imageSide: 'right' },
    contact: { background: 'blue', align: 'left', imageSide: 'right' },
    // v4.1378: el fondo de «Cómo trabajamos» lo pone su TONO (content.tone), no este estilo.
    process: { background: 'navy', align: 'left', imageSide: 'right' },
    // v4.1431: el fondo azul institucional de «Rotary en cifras».
    talent: { background: 'blue', align: 'left', imageSide: 'right' },
    // v4.1437 — páginas de soluciones: alternan claro y azul institucional.
    purpose: { background: 'white', align: 'left', imageSide: 'right' },
    capabilities: { background: 'gray', align: 'center', imageSide: 'right' },
    ecosystem: { background: 'geo', align: 'center', imageSide: 'right' },
    cases: { background: 'white', align: 'center', imageSide: 'right' },
    support: { background: 'light', align: 'left', imageSide: 'right' },
};

const shapeStyle = (type, raw) => {
    const s = obj(raw); const d = STYLE_DEFAULTS[type] || STYLE_DEFAULTS.text;
    return {
        background: oneOf(s.background, BACKGROUND_IDS, d.background),
        align: oneOf(s.align, ['left', 'center'], d.align),
        imageSide: oneOf(s.imageSide, ['left', 'right'], d.imageSide),
        spacing: oneOf(s.spacing, SPACINGS.map(x => x.id), 'normal'),
        animation: oneOf(s.animation, ANIMATIONS.map(x => x.id), 'rise'),
    };
};

const items = (v, max, fn) => arr(v).slice(0, max).map(x => fn(obj(x)));

// ─── Video institucional del bloque «Qué es» (v4.1384) ─────────────────

/** Tipo de contenido visual de la columna derecha de «Qué es Club Platform». */
export const ABOUT_VISUAL_TYPES = [
    { id: 'cards', label: 'Tarjetas informativas' },
    { id: 'image', label: 'Imagen institucional' },
    { id: 'video', label: 'Video institucional' },
];
/**
 * Cómo se reproduce (v4.1385). `ambient`: siempre en reproducción, en bucle, sin
 * sonido y SIN línea de tiempo ni duración; al pasar el cursor (o con el foco)
 * aparece sólo el botón de sonido. `player`: portada y botón «Reproducir», con
 * los controles del reproductor.
 */
export const VIDEO_MODES = [
    { id: 'ambient', label: 'Ambiente: siempre en reproducción, en bucle y sin sonido' },
    { id: 'player', label: 'Reproductor: portada y botón «Reproducir»' },
];
export const VIDEO_ASPECTS = [{ id: '16:9', label: 'Panorámico 16:9' }, { id: '4:3', label: 'Clásico 4:3' }, { id: '1:1', label: 'Cuadrado 1:1' }];

/**
 * Qué video acepta el servidor (el navegador lo resuelve con `resolveEventVideo`
 * de `src/lib/eventVideo.ts`, el mismo de los eventos): YouTube o Vimeo por su
 * enlace, o un archivo de video servido por https (la Biblioteca de medios).
 * Cualquier otra cosa se descarta al guardar: nunca un iframe de un host libre.
 */
export const videoKind = (raw) => {
    const url = normalizeLink(raw);
    if (!url || !/^https:\/\//i.test(url)) return null;
    let u; try { u = new URL(url); } catch { return null; }
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    if (['youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'youtu.be'].includes(h)) return 'youtube';
    if (h === 'vimeo.com' || h === 'player.vimeo.com') return 'vimeo';
    if (/\.(mp4|webm|ogv|ogg|mov|m4v)$/i.test(u.pathname) || h.endsWith('amazonaws.com') || u.pathname.includes('/videos/') || u.pathname.includes('/media/')) return 'direct';
    return null;
};

const shapeVideo = (raw) => {
    const v = obj(raw);
    const url = videoKind(v.url) ? normalizeLink(v.url) : '';
    const captions = normalizeLink(v.captionsUrl) || '';
    return {
        url,
        // Sin valor guardado, «ambiente» (v4.1385): el video institucional se ve vivo.
        mode: oneOf(v.mode, VIDEO_MODES.map(m => m.id), 'ambient'),
        poster: shapeImage(v.poster),
        title: str(v.title, 120),
        aspect: oneOf(v.aspect, VIDEO_ASPECTS.map(a => a.id), '16:9'),
        controls: bool(v.controls, true),
        autoplay: bool(v.autoplay, false),
        loop: bool(v.loop, false),
        // «Sonido inicial»: apagado por defecto; la reproducción automática siempre empieza sin sonido.
        startMuted: bool(v.startMuted, true),
        fullscreen: bool(v.fullscreen, true),
        // v4.1430: en «ambiente», el botón de sonido sólo si se habilita (de fábrica, ninguno).
        soundButton: bool(v.soundButton, false),
        // Subtítulos WebVTT para un archivo propio (los de YouTube y Vimeo los pone su reproductor).
        captionsUrl: /^https:\/\/.+\.vtt(\?.*)?$/i.test(captions) ? captions : '',
    };
};

// ─── Recurso multimedia de la portada (v4.1429) ─────────────────────────
//
// La columna derecha del Hero: la ventana ilustrativa original (`product`, de
// fábrica y para todo lo ya guardado), una imagen personalizada o un video
// personalizado, dentro de uno de tres contenedores. Lo no elegido se CONSERVA
// (cambiar de tipo no borra la imagen ni el video). Un video o una imagen que
// faltan nunca dejan un hueco: en público se ve la ventana original.

/** Qué muestra la columna derecha de la portada. */
export const HERO_VISUALS = [
    { id: 'product', label: 'Ventana ilustrativa original' },
    { id: 'image', label: 'Imagen personalizada' },
    { id: 'video', label: 'Video personalizado' },
    { id: 'none', label: 'Sin recurso (sólo texto)' },
];
/** El contenedor del recurso. `browser` es el MISMO marco de la ventana original (`BrowserFrame`). */
export const HERO_FRAMES = [
    { id: 'browser', label: 'Ventana de navegador' },
    { id: 'clean', label: 'Contenedor limpio' },
    { id: 'none', label: 'Multimedia sin marco' },
];
/** Proporción del recurso: las del video institucional y, para una imagen, la del propio archivo. */
export const HERO_ASPECTS = [...VIDEO_ASPECTS, { id: 'auto', label: 'Proporción original de la imagen' }];
export const HERO_FITS = [{ id: 'cover', label: 'Cubrir (llena el espacio, puede recortar)' }, { id: 'contain', label: 'Contener (se ve completo)' }];
/** En el móvil: el mismo recurso, sólo la portada (sin reproducir) o una imagen propia. */
export const HERO_MOBILE = [
    { id: 'same', label: 'El mismo recurso' },
    { id: 'poster', label: 'Sólo la imagen de portada (sin reproducir el video)' },
    { id: 'image', label: 'Una imagen alternativa para móviles' },
];
const MEDIA_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** El video de la portada: archivo, portada y comportamiento. De fábrica, el recomendado. */
const shapeHeroVideo = (raw) => {
    const v = obj(raw);
    const url = videoKind(v.url) ? normalizeLink(v.url) : '';
    const captions = normalizeLink(v.captionsUrl) || '';
    const n = (x, max) => { const k = Number(x); return Number.isFinite(k) && k > 0 ? Math.min(max, Math.round(k)) : 0; };
    return {
        url,
        // El archivo de la Biblioteca de medios (si vino de ella): sólo su id y lo
        // que se mostró al elegirlo. El archivo NUNCA se guarda en la base.
        mediaId: url && MEDIA_ID.test(String(v.mediaId || '')) ? String(v.mediaId) : '',
        fileName: url ? str(v.fileName, 160) : '',
        size: url ? n(v.size, 2 ** 40) : 0,
        poster: shapeImage(v.poster),
        title: str(v.title, 120),
        autoplay: bool(v.autoplay, true),
        loop: bool(v.loop, true),
        // La reproducción automática de los navegadores sólo funciona sin sonido.
        startMuted: bool(v.startMuted, true),
        // v4.1430 (pedido del cliente): sin ningún mando visible de fábrica —ni
        // pausa, ni sonido, ni controles—. Se pueden habilitar desde el panel.
        controls: bool(v.controls, false),
        playButton: bool(v.playButton, false),
        allowUnmute: bool(v.allowUnmute, false),
        pauseOffscreen: bool(v.pauseOffscreen, true),
        // Siempre en reproducción: también con «Reducir movimiento» o ahorro de datos.
        alwaysPlay: bool(v.alwaysPlay, true),
        captionsUrl: /^https:\/\/.+\.vtt(\?.*)?$/i.test(captions) ? captions : '',
    };
};

/** Cómo se presenta el recurso (imagen o video) de la portada. */
const shapeHeroMedia = (raw, visual) => {
    const m = obj(raw);
    // Una portada con imagen guardada ANTES de v4.1429 se veía sin barra de
    // navegador y con la proporción del archivo: así se sigue viendo.
    const legacyImage = visual === 'image' && !(raw && typeof raw === 'object');
    return {
        frame: oneOf(m.frame, HERO_FRAMES.map(x => x.id), legacyImage ? 'clean' : 'browser'),
        aspect: oneOf(m.aspect, HERO_ASPECTS.map(a => a.id), legacyImage ? 'auto' : '16:9'),
        fit: oneOf(m.fit, HERO_FITS.map(x => x.id), 'cover'),
        focalX: clampInt(m.focalX, 0, 100, 50),
        focalY: clampInt(m.focalY, 0, 100, 50),
        mobile: oneOf(m.mobile, HERO_MOBILE.map(x => x.id), 'same'),
        mobileImage: shapeImage(m.mobileImage),
    };
};

// ─── «Cómo trabajamos» (v4.1378): el bloque animado clonado de Valkomerce ───

/** Los cuatro dibujos, en el orden del proceso (Valkomerce: `PROCESS_VISUALS`). */
export const PROCESS_VISUALS = ['diagnosis', 'infrastructure', 'team', 'improvement', 'support'];
/** El dibujo de cada lugar cuando un paso no trae el suyo (v4.1383: el 03 es la red de apoyo). */
const DEFAULT_VISUAL_AT = ['diagnosis', 'infrastructure', 'support', 'improvement'];
/** Límites del movimiento, en % del ritmo recomendado. LOS MISMOS de Valkomerce. */
export const PROCESS_MOTION_LIMITS = { speed: [25, 300], pause: [25, 300], finalPause: [0, 300], depth: [0, 200], rows: [2, 4] };
export const DEFAULT_PROCESS_MOTION = { enabled: true, speed: 100, pause: 100, finalPause: 100, depth: 100, rows: 3, reducedMotion: 'gentle' };
/** El fondo del bloque: la dirección artística del original es oscura; «claro» la lleva al blanco del sitio. */
export const PROCESS_TONES = [
    // v4.1379: los tres primeros llevan la identidad del sitio (tipografía, tarjetas, azul y dorado de Rotary).
    { id: 'light', label: 'Blanco institucional (Club Platform)' },
    { id: 'concrete', label: 'Gris con textura (Club Platform)' },
    { id: 'geo', label: 'Azul institucional con textura (Club Platform)' },
    { id: 'night', label: 'Noche (dirección oscura del original)' },
    { id: 'black', label: 'Negro (exactamente como Valkomerce)' },
];
/** Los tonos que se pintan con la identidad visual de Club Platform. */
export const PROCESS_IDENTITY_TONES = ['light', 'concrete', 'geo'];
/** El acento, de la identidad de Rotary; un tono por fondo para que se lea igual en los dos. */
export const PROCESS_ACCENTS = [
    { id: 'azure', label: 'Azul Rotary', dark: '#4fb8f0', light: '#004080' },
    { id: 'sky', label: 'Celeste Rotary', dark: '#4fb8f0', light: '#0067c8' },
    { id: 'gold', label: 'Dorado Rotary', dark: '#f7a81b', light: '#a86b00' },
];
/**
 * Las palabras de cada dibujo, en orden (Valkomerce: `PROCESS_VISUAL_LABELS`),
 * con los conceptos de Club Platform. Un paso puede cambiar cualquiera por
 * lugar; vacía, vale la de aquí. Sólo capacidades que la plataforma tiene hoy.
 */
export const PROCESS_VISUAL_LABELS = {
    // 01: el encabezado con el plan definido, diez aspectos de la organización y el encabezado mientras se recorren.
    diagnosis: ['Memoria institucional', 'Distrito y club', 'Identidad e historia', 'Contactos', 'Socios y directiva', 'Responsables', 'Documentos', 'Trayectoria', 'Proyectos y actividades', 'Eventos y obras', 'Objetivos del período', 'Organizando la memoria'],
    // 02: un dominio ILUSTRATIVO (no es de ninguna organización) y nueve servicios del ecosistema.
    infrastructure: ['tuclubrotario.org', 'Sitio institucional', 'Portal administrativo', 'Accesos por roles', 'Seguridad y permisos', 'Correos del club', 'Archivos en la nube', 'Infraestructura en la nube', 'Aportes en línea', 'Biblioteca de medios'],
    // 03: cuatro áreas alrededor del núcleo y tres actividades de cada una, en el mismo orden.
    team: ['Gestión', 'Comunicación', 'Proyectos', 'Eventos', 'Socios', 'Administración', 'Informes', 'Noticias', 'Redes sociales', 'Correo', 'Formulación', 'Seguimiento', 'Aportes', 'Inscripciones', 'Agenda', 'Pagos'],
    // v4.1383: el proyecto del club y su red de apoyo: cuatro nodos, tres actividades de cada uno y el rótulo del centro.
    support: ['Donantes', 'Aliados', 'Voluntarios', 'Aportes', 'Campañas', 'Donaciones', 'Agradecimientos', 'Patrocinios', 'Alianzas', 'Difusión', 'Inscripciones', 'Jornadas', 'Eventos', 'Meta de campaña', 'Aporte en línea', 'Aporte confirmado', 'Proyecto del club'],
    // 04: diez indicadores en la banda y la etiqueta debajo.
    improvement: ['Datos del club', 'Alcance', 'Participación', 'Aportes', 'Consultas e inscripciones', 'Audiencias', 'Tendencias y hallazgos', 'Reportes', 'Recomendación de IA', 'Próximas acciones', 'Revisión del equipo'],
};
/** Una cifra, un porcentaje o un monto: lo que la palabra de un dibujo NO puede llevar (Valkomerce: `isFigureLabel`). */
export const isFigureLabel = (label) => /[\d%$€£]/.test(label);

const shapeProcessMotion = (raw) => {
    const m = obj(raw); const L = PROCESS_MOTION_LIMITS; const d = DEFAULT_PROCESS_MOTION;
    return {
        enabled: bool(m.enabled, d.enabled),
        speed: clampInt(m.speed, L.speed[0], L.speed[1], d.speed),
        pause: clampInt(m.pause, L.pause[0], L.pause[1], d.pause),
        finalPause: clampInt(m.finalPause, L.finalPause[0], L.finalPause[1], d.finalPause),
        depth: clampInt(m.depth, L.depth[0], L.depth[1], d.depth),
        rows: clampInt(m.rows, L.rows[0], L.rows[1], d.rows),
        reducedMotion: oneOf(m.reducedMotion, ['gentle', 'still'], d.reducedMotion),
    };
};

/** Los textos de fábrica del bloque: la propuesta del encargo, validada contra lo que la plataforma hace hoy. */
/**
 * Los textos de fábrica (v4.1383): el recorrido de un club —su memoria, su
 * casa rotaria virtual, la movilización de apoyo y la mejora con IA—. Validados
 * contra los módulos: no hay portal de socios (el club crea accesos para su
 * equipo), los correos y el dominio dependen de los servicios habilitados, y un
 * aporte confirmado no es una meta ni un clic. Ver la documentación del módulo.
 */
export const DEFAULT_PROCESS_CONTENT = {
    head: 'statement',
    eyebrow: 'Cómo funciona',
    title: 'Convertimos el conocimiento de tu club en un ecosistema digital para gestionar, comunicar y movilizar apoyo a sus iniciativas, con inteligencia artificial que ayuda a mejorar cada paso.',
    description: '',
    tone: 'light', accent: 'azure', tablet: 'two',
    items: [
        { id: 'proc-entendemos', visual: 'diagnosis', title: 'Conocemos tu club y organizamos su memoria', text: 'Reunimos la identidad, historia, socios, junta directiva, proyectos, obras y eventos de tu club. Organizamos esta información en una memoria institucional que permite a la inteligencia artificial trabajar con el contexto real de tu organización.' },
        { id: 'proc-construimos', visual: 'infrastructure', title: 'Activamos tu casa rotaria virtual', text: 'Configuramos tu sitio institucional y las herramientas para gestionar tu club desde un mismo entorno: dominio propio, correos institucionales, accesos para tu equipo, contenidos y almacenamiento en la nube, según los servicios habilitados.' },
        { id: 'proc-conectamos', visual: 'support', title: 'Conectamos tus proyectos con el mundo', text: 'Publica tus proyectos, obras y eventos desde tu propia página y moviliza a socios, aliados y donantes. Integra campañas de crowdfunding y fundraising para ampliar las oportunidades de financiación colectiva y apoyo internacional.' },
        { id: 'proc-medimos', visual: 'improvement', title: 'Medimos el impacto y evolucionamos con IA', text: 'Analizamos el alcance de tus contenidos, la participación y los resultados de tus campañas. Con estos datos, la inteligencia artificial ayuda a mejorar mensajes, orientar acciones y fortalecer la gestión del club.' },
    ],
    button: { label: '', icon: '', variant: 'primary', action: { type: 'none', target: '' } },
};

/**
 * Los textos de fábrica de v4.1378–v4.1382. La migración 6 → 7 cambia un campo
 * SÓLO si todavía dice exactamente esto: lo que alguien editó se respeta.
 */
export const PROCESS_CONTENT_V1378 = {
    head: 'statement',
    eyebrow: 'Cómo trabajamos',
    title: 'Conectamos tecnología, gestión institucional e inteligencia artificial para fortalecer el funcionamiento de los clubes y distritos rotarios.',
    description: '',
    items: [
        { id: 'proc-entendemos', visual: 'diagnosis', title: 'Entendemos tu organización', text: 'Conocemos la estructura, las necesidades y los objetivos de tu club o distrito para definir una estrategia de transformación digital adaptada a su realidad.' },
        { id: 'proc-construimos', visual: 'infrastructure', title: 'Construimos tu ecosistema digital', text: 'Implementamos una infraestructura tecnológica que integra la presencia digital, la administración institucional y las herramientas necesarias para conectar a tu organización.' },
        { id: 'proc-conectamos', visual: 'team', title: 'Conectamos tu organización', text: 'Integramos herramientas, procesos y capacidades de inteligencia artificial para facilitar la gestión, la comunicación y la colaboración institucional.' },
        { id: 'proc-medimos', visual: 'improvement', title: 'Medimos y evolucionamos', text: 'Analizamos la actividad institucional, identificamos oportunidades de mejora y acompañamos la evolución digital de tu organización.' },
    ],
    button: { label: '', icon: '', variant: 'primary', action: { type: 'none', target: '' } },
};

// ─── «Tecnología al servicio del talento rotario» (v4.1431) ───────────

/** Colores de lista cerrada: los de la identidad (blanco, dorado y celeste Rotary), nunca un selector libre. */
export const TALENT_COLORS = {
    title: [{ id: 'white', label: 'Blanco' }, { id: 'gold', label: 'Dorado Rotary' }, { id: 'sky', label: 'Celeste Rotary' }],
    highlight: [{ id: 'gold', label: 'Dorado Rotary' }, { id: 'sky', label: 'Celeste Rotary' }, { id: 'white', label: 'Blanco' }],
    text: [{ id: 'soft', label: 'Blanco suave' }, { id: 'white', label: 'Blanco' }],
    icon: [{ id: 'sky', label: 'Celeste Rotary' }, { id: 'gold', label: 'Dorado Rotary' }, { id: 'white', label: 'Blanco' }],
    decor: [{ id: 'gold', label: 'Dorado Rotary' }, { id: 'sky', label: 'Celeste Rotary' }, { id: 'white', label: 'Blanco' }],
};
export const TALENT_SHAPES = [{ id: 'circle', label: 'Circular' }, { id: 'rounded', label: 'Rectangular con esquinas redondeadas' }];
export const TALENT_MOTION = [{ id: 'none', label: 'Sin animación' }, { id: 'subtle', label: 'Sutil' }, { id: 'normal', label: 'Normal' }];
export const TALENT_WIDTHS = [{ id: 'standard', label: 'Estándar (como el resto del sitio)' }, { id: 'narrow', label: 'Angosto' }, { id: 'wide', label: 'Amplio' }];
const ids = (l) => l.map(x => x.id);

/** Los textos y beneficios de fábrica (el encargo del cliente). Sin fotografías: nunca se publica una de relleno. */
export const DEFAULT_TALENT_CONTENT = {
    eyebrow: 'POTENCIAMOS EL TALENTO ROTARIO',
    title: 'El talento es humano. La tecnología lo potencia.',
    highlight: 'La tecnología lo potencia',
    description: 'Detrás de cada iniciativa rotaria hay personas comprometidas con transformar su comunidad. Club Platform pone a su alcance herramientas especializadas que facilitan el trabajo de los equipos de Imagen Pública, Comunicaciones y Tecnología, fortaleciendo sus capacidades sin necesidad de conocimientos técnicos avanzados.',
    closing: 'Tu equipo aporta el liderazgo, la creatividad y el propósito. La tecnología le ayuda a llegar más lejos.',
    imagePrimary: { url: '', alt: '', focalX: 50, focalY: 50, enabled: true },
    imageSecondary: { url: '', alt: '', focalX: 50, focalY: 50, enabled: true },
    items: [
        { id: 'tal-imagen', icon: 'shield', title: 'Fortalece tu imagen pública', description: 'Proyecta una identidad profesional y coherente con los lineamientos de Rotary.' },
        { id: 'tal-historias', icon: 'megaphone', title: 'Amplifica tus historias', description: 'Haz que más personas conozcan las obras, actividades y causas que lideras.' },
        { id: 'tal-oportunidades', icon: 'handshake', title: 'Genera nuevas oportunidades', description: 'Conecta con aliados, donantes y comunidades que puedan apoyar tus iniciativas.' },
        { id: 'tal-tiempo', icon: 'clock', title: 'Dedica más tiempo a servir', description: 'Simplifica las tareas cotidianas con herramientas de asistencia y automatización.' },
        { id: 'tal-legado', icon: 'archive', title: 'Preserva tu legado', description: 'Garantiza la continuidad del conocimiento institucional entre generaciones de líderes.' },
        { id: 'tal-capacidades', icon: 'brain', title: 'Potencia tus capacidades', description: 'Incorpora la inteligencia artificial como aliada de la creatividad y la productividad.' },
    ],
};
const shapeTalentImage = (raw) => { const i = obj(raw); return { ...shapeImage(i), enabled: bool(i.enabled, true) }; };

// ─── Páginas de soluciones (v4.1437) ───────────────────────────────────

/** El estado REAL de un asistente de IA: lo que no está disponible hoy se dice. */
export const ASSISTANT_STATUSES = [
    { id: 'available', label: 'Disponible' },
    { id: 'pilot', label: 'En piloto' },
    { id: 'upcoming', label: 'Próximamente' },
];
/** Una lista escrita una por línea → elementos limpios (sin vacíos ni repetidos). */
export const linesOf = (v, max = 12, len = 80) => [...new Set(String(v ?? '').split('\n').map(x => str(x, len)).filter(Boolean))].slice(0, max);
const shapeSolutionImage = (raw) => shapeImage(raw);

const CONTENT_SHAPERS = {
    hero: (c) => ({
        eyebrow: str(c.eyebrow, 80), title: str(c.title, 140), description: multi(c.description, 500),
        buttons: arr(c.buttons).slice(0, 2).map(b => shapeButton(b)),
        // `product`: una composición esquemática del panel (no es una captura ni
        // inventa cifras). `image`: una captura o fotografía REAL.
        // v4.1429: `video` (un video personalizado) y la presentación del recurso.
        visual: oneOf(c.visual, HERO_VISUALS.map(x => x.id), 'product'),
        image: shapeImage(c.image),
        video: shapeHeroVideo(c.video),
        media: shapeHeroMedia(c.media, c.visual),
    }),
    about: (c) => ({
        title: str(c.title, 120), description: multi(c.description, 1200),
        flow: items(c.flow, 4, x => ({ id: idOr(x.id, 'flow'), icon: isIcon(x.icon) ? x.icon : 'layers', label: str(x.label, 60), description: multi(x.description, 200) })),
        image: shapeImage(c.image), button: shapeButton(c.button),
        // v4.1384: qué muestra la columna derecha. Sin valor guardado, lo que mostraba
        // antes: la imagen si la había, si no las tarjetas. Las tarjetas y la imagen
        // se CONSERVAN aunque se elija el video, para poder volver a ellas.
        visualType: oneOf(c.visualType, ABOUT_VISUAL_TYPES.map(x => x.id), obj(c.image).url ? 'image' : 'cards'),
        video: shapeVideo(c.video),
    }),
    solutions: (c) => ({
        title: str(c.title, 120), description: multi(c.description, 500),
        items: items(c.items, 12, x => ({
            id: idOr(x.id, 'sol'), icon: isIcon(x.icon) ? x.icon : 'layers', title: str(x.title, 80), description: multi(x.description, 320),
            image: shapeImage(x.image), link: shapeButton(x.link),
            // La regla del módulo: lo que no está verificado no se anuncia.
            verified: bool(x.verified, false),
        })),
    }),
    steps: (c) => ({
        title: str(c.title, 120), description: multi(c.description, 500),
        steps: items(c.steps, 8, x => ({ id: idOr(x.id, 'step'), title: str(x.title, 80), description: multi(x.description, 300) })),
    }),
    architecture: (c) => ({
        title: str(c.title, 120), description: multi(c.description, 600),
        hub: { label: str(obj(c.hub).label, 60) || 'Club Platform', caption: str(obj(c.hub).caption, 80) },
        nodes: items(c.nodes, 8, x => ({ id: idOr(x.id, 'node'), icon: isIcon(x.icon) ? x.icon : 'layers', label: str(x.label, 50), description: multi(x.description, 200) })),
    }),
    benefits: (c) => ({
        title: str(c.title, 120), description: multi(c.description, 500),
        items: items(c.items, 9, x => ({ id: idOr(x.id, 'ben'), icon: isIcon(x.icon) ? x.icon : 'check', title: str(x.title, 80), description: multi(x.description, 300) })),
    }),
    sites: (c) => ({
        title: str(c.title, 120), description: multi(c.description, 500),
        siteIds: arr(c.siteIds).map(x => str(x, 80)).filter(Boolean).slice(0, 24),
        showLogo: bool(c.showLogo, true), showLink: bool(c.showLink, true),
    }),
    // v4.1371: `auto` = todos los sitios activos con dominio conectado y logotipo; `selected` = los elegidos.
    logos: (c) => ({
        title: str(c.title, 120),
        mode: oneOf(c.mode, ['auto', 'selected'], 'auto'),
        siteIds: arr(c.siteIds).map(x => str(x, 80)).filter(Boolean).slice(0, 60),
        speed: oneOf(c.speed, ['slow', 'normal', 'fast'], 'normal'),
        // v4.1373: velocidad y tamaño finos, y los sitios que NO salen en modo automático.
        secondsPerLogo: clampInt(c.secondsPerLogo, LOGO_STRIP.seconds.min, LOGO_STRIP.seconds.max, LOGO_STRIP.seconds.default),
        height: clampInt(c.height, LOGO_STRIP.height.min, LOGO_STRIP.height.max, LOGO_STRIP.height.default),
        excludeIds: arr(c.excludeIds).map(x => str(x, 80)).filter(Boolean).slice(0, 500),
        // v4.1375: incluidos a mano aunque no cumplan el criterio, y el orden manual.
        includeIds: arr(c.includeIds).map(x => str(x, 80)).filter(Boolean).slice(0, 200),
        order: [...new Set(arr(c.order).map(x => str(x, 80)).filter(Boolean))].slice(0, 500),
        link: bool(c.link, true),
        grayscale: bool(c.grayscale, false),
        moreLabel: str(c.moreLabel, 40),
    }),
    feature: (c) => ({ title: str(c.title, 120), description: multi(c.description, 1200), image: shapeImage(c.image), button: shapeButton(c.button) }),
    text: (c) => ({ title: str(c.title, 120), body: multi(c.body, 8000) }),
    faq: (c) => ({
        // v4.1437: antetítulo opcional y datos estructurados FAQPage por bloque (de fábrica, apagados: la portada no cambia).
        eyebrow: str(c.eyebrow, 80), structuredData: bool(c.structuredData, false),
        title: str(c.title, 120), description: multi(c.description, 500),
        items: items(c.items, 20, x => ({ id: idOr(x.id, 'faq'), question: str(x.question, 200), answer: multi(x.answer, 1200) })),
    }),
    // v4.1378: «Cómo trabajamos». Hasta cuatro pasos; el dibujo de cada uno, por lugar si no trae el suyo.
    process: (c) => ({
        head: oneOf(c.head, ['statement', 'title'], 'statement'),
        eyebrow: str(c.eyebrow, 60),
        title: str(c.title, 240),
        description: multi(c.description, 400),
        tone: oneOf(c.tone, PROCESS_TONES.map(x => x.id), 'light'),
        accent: oneOf(c.accent, PROCESS_ACCENTS.map(x => x.id), 'azure'),
        tablet: oneOf(c.tablet, ['two', 'one'], 'two'),
        motion: shapeProcessMotion(c.motion),
        items: arr(c.items).slice(0, 4).map((raw, i) => {
            const x = obj(raw);
            const visual = oneOf(x.visual, PROCESS_VISUALS, DEFAULT_VISUAL_AT[i % DEFAULT_VISUAL_AT.length]);
            const max = PROCESS_VISUAL_LABELS[visual].length;
            return {
                id: idOr(x.id, 'proc'), title: str(x.title, 80), text: multi(x.text, 320), visual,
                // Por lugar; una palabra con cifras no entra (el dibujo no muestra resultados).
                labels: arr(x.labels).slice(0, max).map(w => { const v = str(w, 40); return isFigureLabel(v) ? '' : v; }),
            };
        }),
        button: shapeButton(c.button),
    }),
    talent: (c) => ({
        eyebrow: str(c.eyebrow, 80), title: str(c.title, 160),
        // El fragmento del titular que va en el color de acento. Si ya no está en el titular, no se destaca nada.
        highlight: str(c.highlight, 120),
        description: multi(c.description, 900), closing: multi(c.closing, 300),
        // La principal es la fotografía de personas (más grande); la secundaria, la de tecnología.
        imagePrimary: shapeTalentImage(c.imagePrimary), imageSecondary: shapeTalentImage(c.imageSecondary),
        shape: oneOf(c.shape, ids(TALENT_SHAPES), 'circle'),
        outlines: bool(c.outlines, true),
        items: items(c.items, 9, x => ({ id: idOr(x.id, 'tal'), icon: isIcon(x.icon) ? x.icon : 'check', title: str(x.title, 80), description: multi(x.description, 300), enabled: bool(x.enabled, true) })),
        columns: [2, 3].includes(Number(c.columns)) ? Number(c.columns) : 3,
        maxWidth: oneOf(c.maxWidth, ids(TALENT_WIDTHS), 'standard'),
        decor: bool(c.decor, true),
        motion: oneOf(c.motion, ids(TALENT_MOTION), 'subtle'),
        titleColor: oneOf(c.titleColor, ids(TALENT_COLORS.title), 'white'),
        highlightColor: oneOf(c.highlightColor, ids(TALENT_COLORS.highlight), 'gold'),
        textColor: oneOf(c.textColor, ids(TALENT_COLORS.text), 'soft'),
        iconColor: oneOf(c.iconColor, ids(TALENT_COLORS.icon), 'sky'),
        decorColor: oneOf(c.decorColor, ids(TALENT_COLORS.decor), 'gold'),
        // Los contenedores que este bloque reemplazó en la propuesta (se ocultaron, no se borraron): para restaurarlos.
        replaced: [...new Set(arr(c.replaced).map(x => str(x, 40)).filter(x => /^[a-z0-9-]{3,40}$/.test(x)))].slice(0, 6),
    }),
    // ── v4.1437: la plantilla de las páginas de soluciones ──
    purpose: (c) => ({
        eyebrow: str(c.eyebrow, 80), title: str(c.title, 160), description: multi(c.description, 1500),
        highlight: multi(c.highlight, 400), image: shapeSolutionImage(c.image),
        channelsEnabled: bool(c.channelsEnabled, true),
        channelsTitle: str(c.channelsTitle, 160), channelsIntro: multi(c.channelsIntro, 500),
        channels: items(c.channels, 2, x => ({
            id: idOr(x.id, 'canal'), icon: isIcon(x.icon) ? x.icon : 'users', title: str(x.title, 80), subtitle: str(x.subtitle, 140),
            audiences: multi(x.audiences, 400), contents: multi(x.contents, 400), purpose: multi(x.purpose, 400),
        })),
        closingTitle: str(c.closingTitle, 160), closingText: multi(c.closingText, 500),
    }),
    capabilities: (c) => {
        const ai = obj(c.ai);
        return {
            eyebrow: str(c.eyebrow, 80), title: str(c.title, 160), description: multi(c.description, 600),
            moreLabel: str(c.moreLabel, 40) || 'Ver capacidades',
            items: items(c.items, 12, x => ({
                id: idOr(x.id, 'cap'), icon: isIcon(x.icon) ? x.icon : 'layers', title: str(x.title, 80), summary: multi(x.summary, 240),
                // Una por línea: el detalle que se despliega.
                details: multi(x.details, 1200), link: shapeButton(x.link),
                // La regla del módulo: lo que no está verificado no se anuncia.
                verified: bool(x.verified, false),
            })),
            ai: {
                enabled: bool(ai.enabled, true),
                itemId: /^[a-z0-9-]{3,40}$/.test(String(ai.itemId || '')) ? String(ai.itemId) : '',
                title: str(ai.title, 160), intro: multi(ai.intro, 400),
                teamTitle: str(ai.teamTitle, 60), teamText: str(ai.teamText, 160),
                coreTitle: str(ai.coreTitle, 60), coreText: multi(ai.coreText, 300),
                assistants: items(ai.assistants, 8, x => ({ id: idOr(x.id, 'ia'), icon: isIcon(x.icon) ? x.icon : 'bot', title: str(x.title, 60), text: str(x.text, 140), status: oneOf(x.status, ASSISTANT_STATUSES.map(s => s.id), 'upcoming') })),
                closing: str(ai.closing, 160),
            },
        };
    },
    ecosystem: (c) => ({
        eyebrow: str(c.eyebrow, 80), title: str(c.title, 160), description: multi(c.description, 1500), message: str(c.message, 200),
        centerTitle: str(c.centerTitle, 40), centerSubtitle: str(c.centerSubtitle, 40), centerLabel: str(c.centerLabel, 40), centerCaption: str(c.centerCaption, 40),
        nodeLabel: str(c.nodeLabel, 30) || 'Club rotario',
        leftLabel: str(c.leftLabel, 40), rightLabel: str(c.rightLabel, 40),
        steps: items(c.steps, 5, x => ({ id: idOr(x.id, 'flujo'), title: str(x.title, 60), text: str(x.text, 160) })),
        contentTypes: multi(c.contentTypes, 400),
        note: str(c.note, 240),
        motion: bool(c.motion, true),
        button: shapeButton(c.button),
    }),
    cases: (c) => ({
        eyebrow: str(c.eyebrow, 80), title: str(c.title, 160), description: multi(c.description, 800),
        items: items(c.items, 6, x => ({
            id: idOr(x.id, 'caso'), image: shapeSolutionImage(x.image), title: str(x.title, 100), organization: str(x.organization, 100),
            description: multi(x.description, 500), capabilities: multi(x.capabilities, 400), link: shapeButton(x.link),
            // Una experiencia sólo se publica si el equipo confirma que es real y está autorizada.
            authorized: bool(x.authorized, false),
        })),
    }),
    support: (c) => {
        const k = obj(c.continuity);
        return {
            eyebrow: str(c.eyebrow, 80), title: str(c.title, 160), description: multi(c.description, 1500),
            image: shapeSolutionImage(c.image),
            pillars: items(c.pillars, 4, x => ({ id: idOr(x.id, 'pilar'), icon: isIcon(x.icon) ? x.icon : 'check', title: str(x.title, 60), text: multi(x.text, 260) })),
            continuity: {
                enabled: bool(k.enabled, true),
                title: str(k.title, 160), description: multi(k.description, 900),
                periodLabel: str(k.periodLabel, 30) || 'Periodo', periodCaption: str(k.periodCaption, 40),
                baseTitle: str(k.baseTitle, 80), baseItems: multi(k.baseItems, 300), caption: str(k.caption, 200),
            },
            ctaTitle: str(c.ctaTitle, 160),
            buttons: arr(c.buttons).slice(0, 2).map(b => shapeButton(b)),
        };
    },
    contact: (c) => ({
        title: str(c.title, 120), description: multi(c.description, 600),
        formEnabled: bool(c.formEnabled, true),
        formTitle: str(c.formTitle, 80) || 'Solicitar información',
        submitLabel: str(c.submitLabel, 40) || 'Enviar solicitud',
        successMessage: multi(c.successMessage, 300) || 'Recibimos tu solicitud. El equipo de Club Platform te responderá por correo.',
        consentText: multi(c.consentText, 400) || 'Autorizo el uso de estos datos para responder mi solicitud.',
        button: shapeButton(c.button),
    }),
};

export const shapeBlock = (raw) => {
    const b = obj(raw);
    const type = BLOCK_TYPE_IDS.includes(b.type) ? b.type : null;
    if (!type) return null;
    return {
        id: idOr(b.id, type),
        type,
        name: str(b.name, 60) || BLOCK_TYPES[type].label,
        enabled: b.enabled !== false,
        content: CONTENT_SHAPERS[type](obj(b.content)),
        style: shapeStyle(type, b.style),
    };
};

const shapeSeo = (raw) => {
    const s = obj(raw);
    // v4.1437: el metatítulo de una página admite 80 y la descripción 200 (el de «Soluciones → Distritos» tiene 72).
    return { title: str(s.title, 80), description: str(s.description, 200), image: normalizeLink(s.image) || '', noindex: bool(s.noindex, false) };
};

export const shapePage = (raw, { home = false } = {}) => {
    const p = obj(raw);
    const seen = new Set(); const blocks = [];
    for (const b of arr(p.blocks).slice(0, 30)) {
        const s = shapeBlock(b);
        if (!s) continue;
        while (seen.has(s.id)) s.id = makeId(s.type);
        seen.add(s.id); blocks.push(s);
    }
    const title = str(p.title, 80) || (home ? 'Inicio' : 'Página');
    return {
        id: idOr(p.id, 'page'),
        // La portada no tiene dirección propia: es «/». v4.1437: una dirección puede tener tramos (`soluciones/distritos`).
        slug: home ? '' : (slugifyPath(p.slug) || slugify(title)),
        title,
        navLabel: str(p.navLabel, 30) || title,
        showInNav: bool(p.showInNav, !home),
        enabled: home ? true : p.enabled !== false,
        seo: shapeSeo(p.seo),
        blocks,
    };
};

/** Acentos de la identidad de Club Platform (lista cerrada, no un selector libre). */
export const ACCENTS = [{ id: 'gold', label: 'Dorado', hex: '#E29C00' }, { id: 'sky', label: 'Celeste', hex: '#38bdf8' }, { id: 'white', label: 'Blanco', hex: '#ffffff' }];

/**
 * Estilos de los botones de la cabecera (v4.1366). `solid` es el azul de los
 * sitios institucionales (`CTA_SOLID`), `soft` el celeste (`CTA_SOFT`), `accent`
 * el color de acento del sitio y `outline` el contorno de «Iniciar sesión».
 */
export const HEADER_BUTTON_STYLES = [
    { id: 'solid', label: 'Azul institucional' },
    { id: 'soft', label: 'Celeste' },
    { id: 'accent', label: 'Color de acento' },
    { id: 'outline', label: 'Contorno (blanco)' },
];
const HEADER_STYLE_IDS = HEADER_BUTTON_STYLES.map(x => x.id);
/** Tamaño del logotipo, en % del tamaño base de la cabecera institucional. */
export const LOGO_SIZE = { min: 60, max: 200, step: 10, default: 100 };
/** Franja de logos (v4.1373): segundos que tarda en pasar cada logotipo y alto en píxeles. */
export const LOGO_STRIP = { seconds: { min: 2, max: 15, default: 6 }, height: { min: 28, max: 96, default: 44 } };

/**
 * El pie institucional (v4.1386): el patrón del pie de My Rotary
 * (my.rotary.org, `rwc-footer-v2`), con los valores LEÍDOS de su hoja de estilos:
 * banda #0C3C7C (rgb 12,60,124 —el mismo azul de «Somos gente de acción»—),
 * franja de copyright #323C44 (rgb 50,60,68), texto blanco, contenido de 1200 px
 * con 40 px a los lados y arriba, enlaces de 14 px en negrita separados 32 px e
 * íconos de 24 px. Sólo el sitio institucional lo usa: es `PlatformSite`, no una
 * plantilla de los sitios de clubes y distritos.
 */
export const FOOTER_STYLES = [
    { id: 'myrotary', label: 'Institucional (patrón de My Rotary)' },
    { id: 'classic', label: 'Anterior (texto, enlaces y nota)' },
];
export const FOOTER_SOCIAL = ['x', 'youtube', 'facebook', 'instagram', 'linkedin'];
export const FOOTER_DEFAULTS = { bg: '#0C3C7C', utilityBg: '#323C44', text: '#FFFFFF', maxWidth: 1200, padY: 40, padX: 40, gap: 32, iconSize: 24, logoHeight: 36 };
export const FOOTER_LIMITS = { maxWidth: [960, 1600], padY: [16, 96], padX: [16, 80], gap: [12, 64], iconSize: [16, 32], logoHeight: [20, 72] };
/**
 * Color del logotipo del pie (v4.1435): el MISMO archivo subido, recoloreado al
 * pintar con un filtro CSS —nada se sube ni se procesa—. «Blanco» como el pie de
 * My Rotary es el de fábrica; «original» deja el archivo como está.
 */
export const FOOTER_LOGO_TONES = [
    { id: 'white', label: 'Blanco (como My Rotary)' },
    { id: 'gray', label: 'Gris claro' },
    { id: 'grayscale', label: 'Escala de grises' },
    { id: 'original', label: 'Colores originales' },
];
const hexOr = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim().toUpperCase() : d);
const httpsOr = (v) => { const u = normalizeLink(v); return u && /^https:\/\//i.test(u) ? u : ''; };

/** Un enlace de menú o de pie sirve si tiene texto y un destino real (un `javascript:` queda sin destino). */
export const NAV_CHILDREN_MAX = 16;
const usableLink = (l) => Boolean(l.label) && l.action.type !== 'none' && (l.action.type !== 'external' || Boolean(l.action.target));

const shapeSettings = (raw) => {
    const s = obj(raw); const nav = obj(s.nav); const footer = obj(s.footer); const seo = obj(s.seo); const contact = obj(s.contact);
    const email = str(contact.email, 160).toLowerCase();
    return {
        name: str(s.name, 80) || 'Club Platform for Rotary',
        tagline: str(s.tagline, 140),
        language: oneOf(s.language, ['es', 'en', 'pt'], 'es'),
        logoUrl: normalizeLink(s.logoUrl) || '',
        logoSize: clampInt(s.logoSize, LOGO_SIZE.min, LOGO_SIZE.max, LOGO_SIZE.default),
        accent: oneOf(s.accent, ACCENTS.map(a => a.id), 'gold'),
        header: oneOf(s.header, ['dark', 'light'], 'dark'),
        nav: {
            // Enlaces a contenedores de la portada; las páginas con «Mostrar en el menú» se suman solas.
            // v4.1376: cada enlace puede tener un SUBMENÚ (un nivel, como en los sitios). Un
            // padre con submenú no necesita destino propio: abre la lista.
            links: items(nav.links, 8, x => ({
                id: idOr(x.id, 'nav'), label: str(x.label, 30), action: shapeButton({ label: 'x', action: x.action }).action,
                // v4.1377: ícono opcional, de la lista cerrada, en el enlace y en cada opción del submenú.
                icon: isIcon(x.icon) ? x.icon : '',
                children: items(x.children, NAV_CHILDREN_MAX, y => ({ id: idOr(y.id, 'sub'), label: str(y.label, 60), icon: isIcon(y.icon) ? y.icon : '', action: shapeButton({ label: 'x', action: y.action }).action })).filter(usableLink),
            })).filter(l => usableLink(l) || (Boolean(l.label) && l.children.length > 0)),
            cta: shapeButton(nav.cta, { label: 'Solicitar información', variant: 'gold', action: { type: 'contact', target: '' } }),
            // Los dos botones de la cabecera (v4.1366): mostrar, estilo, texto y orden.
            showCta: bool(nav.showCta, true),
            ctaStyle: oneOf(nav.ctaStyle, HEADER_STYLE_IDS, 'solid'),
            showLogin: bool(nav.showLogin, true),
            loginLabel: str(nav.loginLabel, 30) || 'Iniciar sesión',
            loginStyle: oneOf(nav.loginStyle, HEADER_STYLE_IDS, 'outline'),
            buttonsOrder: oneOf(nav.buttonsOrder, ['cta-first', 'login-first'], 'cta-first'),
        },
        footer: (() => {
            const F = FOOTER_DEFAULTS; const L = FOOTER_LIMITS; const lay = obj(footer.layout); const col = obj(footer.colors);
            // Redes: en el orden guardado, cada una una sola vez; las que falten, al final y vacías.
            const seen = new Set(); const social = [];
            for (const x of arr(footer.social).map(obj)) if (FOOTER_SOCIAL.includes(x.id) && !seen.has(x.id)) { seen.add(x.id); social.push({ id: x.id, url: httpsOr(x.url), enabled: bool(x.enabled, true) }); }
            for (const id of FOOTER_SOCIAL) if (!seen.has(id)) social.push({ id, url: '', enabled: true });
            return {
                // v4.1386: «myrotary» es el de fábrica; «classic» conserva el pie anterior.
                style: oneOf(footer.style, FOOTER_STYLES.map(x => x.id), 'myrotary'),
                text: multi(footer.text, 400),
                note: str(footer.note, 200),
                // El menú del pie es PROPIO: no sale del menú principal ni de los contenedores de la portada.
                links: items(footer.links, 8, x => {
                    const action = shapeButton({ label: 'x', action: x.action }).action; const ext = action.type === 'external';
                    return { id: idOr(x.id, 'foot'), label: str(x.label, 40), action, enabled: bool(x.enabled, true), newTab: bool(x.newTab, ext), externalIcon: bool(x.externalIcon, ext) };
                }).filter(usableLink),
                logoUrl: httpsOr(footer.logoUrl),
                logoHeight: clampInt(footer.logoHeight, L.logoHeight[0], L.logoHeight[1], F.logoHeight),
                logoTone: oneOf(footer.logoTone, FOOTER_LOGO_TONES.map(x => x.id), 'white'),
                label: str(footer.label, 40),
                social,
                holder: str(footer.holder, 80) || 'Club Platform',
                // Texto propio del copyright; «{año}» y «{titular}» se reemplazan al pintar. Vacío: el de fábrica.
                copyright: str(footer.copyright, 160),
                privacy: shapeButton({ label: 'x', action: obj(footer.privacy) }).action,
                terms: shapeButton({ label: 'x', action: obj(footer.terms) }).action,
                colors: { bg: hexOr(col.bg, F.bg), utilityBg: hexOr(col.utilityBg, F.utilityBg), text: hexOr(col.text, F.text) },
                layout: {
                    maxWidth: clampInt(lay.maxWidth, L.maxWidth[0], L.maxWidth[1], F.maxWidth),
                    padY: clampInt(lay.padY, L.padY[0], L.padY[1], F.padY),
                    padX: clampInt(lay.padX, L.padX[0], L.padX[1], F.padX),
                    gap: clampInt(lay.gap, L.gap[0], L.gap[1], F.gap),
                    iconSize: clampInt(lay.iconSize, L.iconSize[0], L.iconSize[1], F.iconSize),
                },
            };
        })(),
        contact: { email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : '' },
        seo: {
            title: str(seo.title, 70), description: str(seo.description, 170), image: normalizeLink(seo.image) || '',
            organization: bool(seo.organization, true),
        },
    };
};

/** El menú de fábrica del pie (v4.1386): contacto, la portada y Rotary.org. */
export const DEFAULT_FOOTER_LINKS = [
    { id: 'foot-contacto', label: 'Comunícate con nosotros', action: { type: 'contact', target: '' }, enabled: true, newTab: false, externalIcon: false },
    { id: 'foot-inicio', label: 'Club Platform', action: { type: 'page', target: '' }, enabled: true, newTab: false, externalIcon: false },
    { id: 'foot-rotary', label: 'Rotary.org', action: { type: 'external', target: 'https://www.rotary.org/es' }, enabled: true, newTab: true, externalIcon: true },
];

/**
 * `draft`: se está saneando el BORRADOR (lo llama `hydrate`). Sólo cambia una
 * migración: la que estrena un bloque visible en la vista previa y oculto en lo
 * publicado (esquema 11 → 12).
 */
export const shapeSite = (raw, { draft = false } = {}) => {
    const s = obj(raw);
    const input = arr(s.pages).slice(0, 12);
    const pages = []; const slugs = new Set(['']); const ids = new Set();
    input.forEach((p, i) => {
        const page = shapePage(p, { home: i === 0 });
        while (ids.has(page.id)) page.id = makeId('page');
        ids.add(page.id);
        if (i > 0) {
            if (!page.slug) page.slug = `pagina-${i + 1}`;
            let base = page.slug; let n = 2;
            while (slugs.has(page.slug)) page.slug = `${base}-${n++}`.slice(0, 60);
            slugs.add(page.slug);
        }
        pages.push(page);
    });
    if (!pages.length) pages.push(shapePage({ title: 'Inicio', blocks: [] }, { home: true }));
    // Migración única (esquema 1 → 2, v4.1370): la portada que conservaba el
    // azul marino de fábrica pasa al fondo con textura de «Somos gente de
    // acción». Un sitio ya en esquema 2 no se toca: si alguien elige otra vez
    // azul marino, se respeta.
    if ((Number(s.schemaVersion) || 1) < 2) {
        for (const p of pages) for (const b of p.blocks) if (b.type === 'hero' && b.style.background === 'navy') b.style = { ...b.style, background: 'geo' };
    }
    // Esquema 2 → 3 (v4.1371): la franja de logos entra justo debajo de la portada,
    // una sola vez. Si luego se oculta, se mueve o se borra, se respeta.
    if ((Number(s.schemaVersion) || 1) < 3 && Array.isArray(s.pages) && s.pages.length && pages[0] && !pages.some(p => p.blocks.some(b => b.type === 'logos'))) {
        const home = pages[0]; const at = home.blocks.findIndex(b => b.type === 'hero');
        const logos = shapeBlock({ id: 'logos', type: 'logos', name: 'Franja de logos', content: { title: 'Clubes, distritos y organizaciones que ya usan Club Platform', mode: 'auto', moreLabel: 'Ver todos los sitios' } });
        while (home.blocks.some(b => b.id === logos.id)) logos.id = `${logos.id}-x`;
        home.blocks.splice(at >= 0 ? at + 1 : 0, 0, logos);
    }
    // Esquema 3 → 4 (v4.1374): el contacto sale de la portada y pasa a
    // /contacto. El contenedor se OCULTA, no se borra: sus textos (título,
    // formulario, autorización) son los que usa la página de contacto.
    if ((Number(s.schemaVersion) || 1) < 4 && pages[0]) {
        for (const b of pages[0].blocks) if (b.type === 'contact') b.enabled = false;
    }
    // Esquema 4 → 5 (v4.1378): «Cómo trabajamos» entra en la portada OCULTO, una
    // sola vez, después de «Cómo funciona» (o de «Qué es»). Lo publicado no cambia
    // hasta que alguien lo muestra, lo revisa en la vista previa y publica.
    if ((Number(s.schemaVersion) || 1) < 5 && Array.isArray(s.pages) && s.pages.length && pages[0] && !pages.some(p => p.blocks.some(b => b.type === 'process'))) {
        const home = pages[0];
        const after = ['steps', 'about', 'logos', 'hero'].map(t => home.blocks.findIndex(b => b.type === t)).find(i => i >= 0);
        const proc = shapeBlock({ id: 'como-trabajamos', type: 'process', name: 'Cómo trabajamos', enabled: false, content: DEFAULT_PROCESS_CONTENT });
        while (home.blocks.some(b => b.id === proc.id)) proc.id = `${proc.id}-x`;
        if (home.blocks.length < 30) home.blocks.splice(after !== undefined ? after + 1 : home.blocks.length, 0, proc);
    }
    // Esquema 5 → 6 (v4.1379): «Cómo trabajamos» con la identidad de Club Platform.
    // Sólo cambia el que conserva el tono y el acento de fábrica de v4.1378
    // (noche + celeste); uno ya elegido a mano se respeta.
    if ((Number(s.schemaVersion) || 1) < 6) {
        for (const p of pages) for (const b of p.blocks) if (b.type === 'process' && b.content.tone === 'night' && b.content.accent === 'sky') b.content = { ...b.content, tone: 'light', accent: 'azure' };
    }
    // Esquema 6 → 7 (v4.1383): «Cómo trabajamos» cuenta el recorrido de un club.
    // Campo por campo, sólo lo que conserva el texto de fábrica de v4.1378; la
    // etapa 03 de fábrica pasa al dibujo de la red de apoyo. Lo editado se respeta.
    if ((Number(s.schemaVersion) || 1) < 7) {
        const O = PROCESS_CONTENT_V1378; const N = DEFAULT_PROCESS_CONTENT;
        for (const p of pages) for (const b of p.blocks) {
            if (b.type !== 'process') continue;
            const c = { ...b.content };
            for (const k of ['eyebrow', 'title']) if (c[k] === O[k]) c[k] = N[k];
            c.items = c.items.map((it, i) => {
                const o = O.items[i]; const n = N.items[i];
                if (!o || !n) return it;
                const x = { ...it };
                const untouchedTitle = x.title === o.title;
                if (untouchedTitle) x.title = n.title;
                if (x.text === o.text) x.text = n.text;
                if (untouchedTitle && x.visual === o.visual && n.visual !== o.visual && !x.labels.some(Boolean)) x.visual = n.visual;
                return x;
            });
            b.content = c;
        }
    }
    // Esquema 7 → 8 (v4.1384): «Qué es» pasa a «Video institucional», una vez,
    // salvo que mostrara una imagen (se respeta). Sin video configurado, lo
    // público sigue mostrando las tarjetas: no cambia nada hasta cargar el video.
    if ((Number(s.schemaVersion) || 1) < 8) {
        for (const p of pages) for (const b of p.blocks) if (b.type === 'about' && b.content.visualType === 'cards') b.content = { ...b.content, visualType: 'video' };
    }
    const settings = shapeSettings(s.settings);
    // Esquema 8 → 9 (v4.1386): el pie institucional estrena su menú propio si no tenía
    // enlaces. Sólo destinos que EXISTEN (nada de «Centro de ayuda» sin página).
    if ((Number(s.schemaVersion) || 1) < 9 && !settings.footer.links.length) {
        settings.footer.links = DEFAULT_FOOTER_LINKS.map(l => ({ ...l, action: { ...l.action } }));
    }
    // Esquema 9 → 10 (v4.1402): «Qué es Club Platform» pasa al fondo gris con
    // textura de «Preguntas frecuentes», una vez. Sólo el que seguía en el blanco
    // de fábrica: si alguien eligió otro fondo, se respeta.
    if ((Number(s.schemaVersion) || 1) < 10) {
        for (const p of pages) for (const b of p.blocks) if (b.type === 'about' && b.style.background === 'white') b.style = { ...b.style, background: 'gray' };
    }
    // Esquema 10 → 11 (v4.1430, pedido del cliente): los videos de la portada y de
    // «Qué es» SIEMPRE en reproducción, en bucle, sin sonido y sin ningún mando
    // visible. Una vez, sobre lo ya guardado (borrador y publicado, sin
    // republicar); después, lo que se habilite desde el panel se respeta.
    if ((Number(s.schemaVersion) || 1) < 11) {
        for (const p of pages) for (const b of p.blocks) {
            if (b.type === 'hero') b.content = { ...b.content, video: { ...b.content.video, autoplay: true, loop: true, startMuted: true, controls: false, playButton: false, allowUnmute: false, alwaysPlay: true } };
            if (b.type === 'about') b.content = { ...b.content, video: { ...b.content.video, mode: 'ambient', soundButton: false } };
        }
    }
    // Esquema 11 → 12 (v4.1431): «Tecnología al servicio del talento rotario» entra
    // en la portada después de «Cómo trabajamos» (o de «Cómo funciona»), una sola
    // vez. En el BORRADOR, visible, y «Beneficios» y «Tecnología y arquitectura»
    // —que dicen lo mismo— quedan OCULTOS como propuesta (se restauran con el ojo o
    // con «Restaurar los bloques reemplazados»). En lo PUBLICADO entra oculto y nada
    // más cambia: el sitio en vivo sigue igual hasta que alguien publica.
    if ((Number(s.schemaVersion) || 1) < 12 && Array.isArray(s.pages) && s.pages.length && pages[0] && !pages.some(p => p.blocks.some(b => b.type === 'talent'))) {
        const home = pages[0];
        const replaced = draft ? home.blocks.filter(b => ['benefits', 'architecture'].includes(b.type) && b.enabled).map(b => b.id) : [];
        for (const b of home.blocks) if (replaced.includes(b.id)) b.enabled = false;
        // Después del «Cómo funciona» que de verdad se ve (el animado o el de pasos); si no hay, la cadena de siempre.
        const visibles = home.blocks.map((b, i) => (['process', 'steps'].includes(b.type) && b.enabled ? i : -1)).filter(i => i >= 0);
        const after = visibles.length ? Math.max(...visibles) : ['process', 'steps', 'about', 'logos', 'hero'].map(t => home.blocks.findIndex(b => b.type === t)).find(i => i >= 0);
        const talent = shapeBlock({ id: 'talento-rotario', type: 'talent', name: 'Bloque 04 — Talento rotario', enabled: draft, content: { ...DEFAULT_TALENT_CONTENT, replaced } });
        while (home.blocks.some(b => b.id === talent.id)) talent.id = `${talent.id}-x`;
        if (home.blocks.length < 30) home.blocks.splice(after !== undefined ? after + 1 : home.blocks.length, 0, talent);
    }
    // Esquema 12 → 13 (v4.1436, pedido del cliente): «Beneficios» pasa al azul
    // pizarra #212C3F del pie de rotary.org con los textos en blanco. Una vez,
    // borrador y publicado; sólo el que seguía en el blanco de fábrica.
    if ((Number(s.schemaVersion) || 1) < 13) {
        for (const p of pages) for (const b of p.blocks) if (b.type === 'benefits' && b.style.background === 'white') b.style = { ...b.style, background: 'slate' };
    }
    // Esquema 13 → 14 (v4.1437): la página «Soluciones → Distritos». SÓLO en el
    // BORRADOR, una vez: entra con su contenido de fábrica y el menú gana
    // «Soluciones → Distritos». Lo PUBLICADO no cambia hasta que alguien revisa
    // la vista previa y publica. Si ya hay una página en esa dirección (o en
    // `/distritos`), no se duplica: sólo se enlaza desde el menú.
    if (draft && (Number(s.schemaVersion) || 1) < 14 && Array.isArray(s.pages) && s.pages.length) addDistrictPage(pages, settings);
    return { schemaVersion: SITE_SCHEMA_VERSION, settings, pages };
};

/** El nombre de un enlace, sin tildes ni mayúsculas, para reconocer «Soluciones» o «Distritos». */
const plain = (v) => slugify(v).replace(/-/g, ' ');

/**
 * Inserta la página de distritos y su entrada del menú (v4.1437). Muta `pages`
 * y `settings` ya saneados. Pura e idempotente: con la página ya presente sólo
 * se asegura el enlace.
 */
export const addDistrictPage = (pages, settings) => {
    let page = pages.find(p => p.slug === DISTRICT_PAGE_SLUG || p.slug === 'distritos' || p.id === DISTRICT_PAGE.id);
    if (!page && pages.length < 12) {
        page = shapePage(DISTRICT_PAGE);
        while (pages.some(p => p.id === page.id)) page.id = `${page.id}-x`;
        pages.push(page);
    }
    if (!page) return null;
    const target = page.slug;
    const links = settings.nav.links;
    const pointsHere = (a) => a && a.type === 'page' && a.target === target;
    if (links.some(l => pointsHere(l.action) || (l.children || []).some(c => pointsHere(c.action)))) return page;
    const child = { ...DISTRICT_NAV_CHILD, action: { type: 'page', target } };
    let parent = links.find(l => plain(l.label) === 'soluciones');
    if (parent) {
        parent.children = parent.children || [];
        const same = parent.children.find(c => plain(c.label).startsWith('distrito'));
        if (same) { same.action = { type: 'page', target }; if (!same.icon) same.icon = child.icon; return page; }
        // Un «Soluciones» que llevaba a algún lado se vuelve desplegable: su destino
        // queda como primera opción, para no perderlo (el padre no se repite, v4.1377).
        if (!parent.children.length && parent.action.type !== 'none') parent.children.push({ id: 'sub-todas-soluciones', label: 'Todas las soluciones', icon: 'layers', action: { ...parent.action } });
        if (parent.children.length < NAV_CHILDREN_MAX) parent.children.push(child);
        return page;
    }
    if (links.length < 8) {
        parent = { ...DISTRICT_NAV_PARENT, action: { type: 'none', target: '' }, children: [child] };
        links.splice(Math.min(1, links.length), 0, parent);
    }
    return page;
};


/** ¿Se puede guardar como borrador? Errores por página y contenedor. */
export const validateSite = (site) => {
    const errors = [];
    const push = (pageId, blockId, field, message) => errors.push({ pageId, blockId, field, message });
    const pageSlugs = site.pages.map(p => p.slug);
    site.pages.forEach((p, i) => {
        if (i > 0 && RESERVED_SLUGS.includes(p.slug.split('/')[0])) push(p.id, null, 'slug', `La dirección «/${p.slug}» está reservada por la aplicación. Elige otra.`);
        if (!p.blocks.length && p.enabled) push(p.id, null, 'blocks', `La página «${p.title}» necesita al menos un contenedor.`);
        const singles = {};
        for (const b of p.blocks) {
            if (BLOCK_TYPES[b.type].single) { singles[b.type] = (singles[b.type] || 0) + 1; if (singles[b.type] > 1) push(p.id, b.id, 'type', `Sólo puede haber un contenedor «${BLOCK_TYPES[b.type].label}» por página.`); }
            const c = b.content;
            const buttons = [...arr(c.buttons), c.button, ...arr(c.items).map(x => x.link)].filter(Boolean);
            for (const btn of buttons) {
                if (!btn.label) continue;
                if (btn.action.type === 'external' && !btn.action.target) push(p.id, b.id, 'button', `El botón «${btn.label}» tiene un enlace externo inválido.`);
                if (btn.action.type === 'section' && btn.action.target && !p.blocks.some(x => x.id === btn.action.target)) push(p.id, b.id, 'button', `El botón «${btn.label}» apunta a un contenedor que no existe en esta página.`);
                if (btn.action.type === 'page' && !pageSlugs.includes(btn.action.target)) push(p.id, b.id, 'button', `El botón «${btn.label}» apunta a una página que no existe.`);
            }
            const images = [c.image, c.imagePrimary, c.imageSecondary, ...arr(c.items).map(x => x.image)].filter(Boolean);
            for (const img of images) if (img.url && !img.alt) push(p.id, b.id, 'image', 'Cada imagen necesita texto alternativo (accesibilidad).');
            if (b.type === 'hero' && !c.title) push(p.id, b.id, 'title', 'La portada necesita un título.');
            if (b.type === 'hero' && c.visual === 'image' && !c.image.url) push(p.id, b.id, 'image', 'La portada está configurada con imagen, pero no tiene ninguna. Sube una o elige otra composición.');
            // v4.1429: el poster y la imagen para móviles también se describen.
            if (b.type === 'hero' && c.visual === 'video' && c.video.poster.url && !c.video.poster.alt) push(p.id, b.id, 'image', 'La imagen de portada del video necesita texto alternativo (accesibilidad).');
            if (b.type === 'hero' && c.media.mobile === 'image' && c.media.mobileImage.url && !c.media.mobileImage.alt) push(p.id, b.id, 'image', 'La imagen para móviles de la portada necesita texto alternativo (accesibilidad).');
        }
    });
    return { ok: errors.length === 0, errors };
};

/**
 * Lo que falta para PUBLICAR (más estricto que guardar). `blocking` impide
 * publicar; `warnings` se muestran y se dejan pasar.
 */
export const publishChecklist = (site) => {
    const blocking = []; const warnings = [];
    const home = site.pages[0];
    const v = validateSite(site);
    for (const e of v.errors) blocking.push(e.message);
    if (!home.blocks.some(b => b.enabled && b.type === 'hero')) blocking.push('La portada del sitio necesita un contenedor «Portada» activo.');
    if (!(site.settings.seo.title || home.seo.title)) warnings.push('Falta el metatítulo del sitio (SEO).');
    if (!(site.settings.seo.description || home.seo.description)) warnings.push('Falta la metadescripción del sitio (SEO).');
    if (!(site.settings.seo.image || home.seo.image)) warnings.push('Falta la imagen para compartir (Open Graph).');
    const all = site.pages.flatMap(p => p.blocks.filter(b => b.enabled));
    for (const b of all.filter(x => x.type === 'solutions')) {
        const pend = b.content.items.filter(i => i.title && !i.verified).length;
        if (pend) warnings.push(`«${b.name}»: ${pend} capacidad(es) sin verificar no se mostrarán en público.`);
        if (!b.content.items.some(i => i.title && i.verified)) warnings.push(`«${b.name}» no tiene ninguna capacidad verificada: el contenedor no se mostrará.`);
    }
    const contact = all.find(x => x.type === 'contact');
    if (!contact) warnings.push('El sitio no tiene un contenedor de contacto: los botones «Solicitar información» no tendrán destino.');
    else if (contact.content.formEnabled && !site.settings.contact.email) warnings.push('No hay correo de contacto configurado: las solicitudes quedarán sólo en el panel.');
    return { ok: blocking.length === 0, blocking, warnings };
};

// ─── Contenido inicial ─────────────────────────────────────────────────

const btn = (label, type, target = '', variant = 'primary', icon = '') => ({ label, icon, variant, action: { type, target } });

/**
 * El sitio inicial, en BORRADOR. Los textos son la propuesta editorial del
 * encargo. Las capacidades listadas corresponden a módulos que existen en el
 * código de la plataforma (ver `docs/claude/sitio-web-de-club-platform.md`);
 * aun así nacen SIN verificar: quien publica las confirma una por una.
 */
export const defaultSite = () => withDistrictPage(shapeSite({
    settings: {
        name: 'Club Platform for Rotary',
        tagline: 'Ecosistema digital para Rotary',
        nav: {
            links: [
                { id: 'nav-que-es', label: 'Qué es', action: { type: 'section', target: 'que-es' } },
                { id: 'nav-soluciones', label: 'Soluciones', action: { type: 'section', target: 'soluciones' } },
                { id: 'nav-como', label: 'Cómo funciona', action: { type: 'section', target: 'como-funciona' } },
                { id: 'nav-tecnologia', label: 'Tecnología', action: { type: 'section', target: 'tecnologia' } },
                { id: 'nav-faq', label: 'Preguntas', action: { type: 'section', target: 'preguntas' } },
            ],
            cta: btn('Solicitar información', 'contact', '', 'gold'),
            showLogin: true,
        },
        footer: { text: 'Club Platform for Rotary es una plataforma tecnológica para clubes, distritos y programas del ecosistema Rotary.', note: 'Club Platform no es un sitio oficial de Rotary International.', links: [] },
        seo: {
            title: 'Club Platform for Rotary — Plataforma digital para clubes Rotary',
            description: 'Presencia web, contenidos, comunicación, herramientas administrativas y analítica en un ecosistema digital para clubes y distritos Rotary.',
            organization: true,
        },
    },
    pages: [{
        id: 'inicio', title: 'Inicio', navLabel: 'Inicio',
        blocks: [
            { id: 'portada', type: 'hero', name: 'Portada', content: {
                eyebrow: 'Plataforma digital para el ecosistema Rotary',
                title: 'La tecnología que conecta y fortalece la gestión de los clubes Rotary.',
                description: 'Club Platform integra presencia web, comunicación, contenidos, herramientas administrativas y analítica en un ecosistema digital diseñado para acompañar la transformación tecnológica de los clubes.',
                buttons: [btn('Conocer la plataforma', 'section', 'que-es', 'gold'), btn('Solicitar información', 'contact', '', 'secondary')],
                visual: 'product',
            } },
            { id: 'logos', type: 'logos', name: 'Franja de logos', content: { title: 'Clubes, distritos y organizaciones que ya usan Club Platform', mode: 'auto', moreLabel: 'Ver todos los sitios' } },
            { id: 'que-es', type: 'about', name: 'Qué es Club Platform', content: {
                title: 'Qué es Club Platform',
                description: 'Club Platform es una plataforma tecnológica pensada para el ecosistema Rotary. Desde un sistema central se crean y administran los sitios web de clubes, distritos, eventos y programas, y cada equipo gestiona sus contenidos y consulta su información desde un mismo panel.',
                flow: [
                    { id: 'flow-central', icon: 'layout', label: 'Plataforma central', description: 'Un solo sistema administra el ecosistema, sus usuarios y sus servicios.' },
                    { id: 'flow-sitios', icon: 'globe', label: 'Sitios del ecosistema', description: 'Cada club, distrito o evento tiene su sitio, con su dominio y su identidad.' },
                    { id: 'flow-herramientas', icon: 'layers', label: 'Herramientas y servicios', description: 'Contenidos, comunicación y analítica compartidos por todos los sitios.' },
                ],
            } },
            { id: 'soluciones', type: 'solutions', name: 'Ecosistema de soluciones', content: {
                title: 'Un ecosistema de soluciones',
                description: 'Capacidades de la plataforma que cada equipo activa según lo que necesita.',
                items: [
                    { id: 'sol-sitios', icon: 'globe', title: 'Sitios web institucionales', description: 'Sitios para clubes, distritos, eventos y ferias de proyectos sobre una misma plantilla institucional, con dominio propio.' },
                    { id: 'sol-contenidos', icon: 'file', title: 'Gestión de contenidos', description: 'Noticias, proyectos, eventos y biblioteca multimedia administrados desde el panel de cada sitio.' },
                    { id: 'sol-analitica', icon: 'chart', title: 'Analíticas', description: 'Métricas de visitas por sitio y consolidadas del ecosistema, y analítica de redes sociales.' },
                    { id: 'sol-comunicacion', icon: 'megaphone', title: 'Herramientas de comunicación', description: 'Correo electrónico con editor visual de plantillas, publicación en redes sociales y mensajería.' },
                    { id: 'sol-usuarios', icon: 'shield', title: 'Administración de usuarios', description: 'Usuarios, roles y permisos por sitio, con accesos diferenciados para cada equipo.' },
                    { id: 'sol-automatizaciones', icon: 'zap', title: 'Automatizaciones', description: 'Envíos programados y flujos automáticos de correo y de seguimiento.' },
                    { id: 'sol-integraciones', icon: 'plug', title: 'Integraciones', description: 'Pasarelas de pago para aportes e inscripciones, redes sociales y analítica web.' },
                    { id: 'sol-ia', icon: 'bot', title: 'Asistentes de inteligencia artificial', description: 'Apoyo para redactar noticias y preparar publicaciones, siempre con revisión de una persona antes de publicar.' },
                ],
            } },
            { id: 'como-funciona', type: 'steps', name: 'Cómo funciona', content: {
                title: 'Cómo funciona',
                description: 'El proceso de adopción, paso a paso.',
                steps: [
                    { id: 'step-1', title: 'Configuración', description: 'Se prepara el entorno digital del club.' },
                    { id: 'step-2', title: 'Personalización', description: 'Se adapta la identidad, el contenido y la estructura.' },
                    { id: 'step-3', title: 'Publicación', description: 'Se habilita la presencia web institucional.' },
                    { id: 'step-4', title: 'Gestión', description: 'El equipo administra contenidos y consulta información desde su panel.' },
                ],
            } },
            // v4.1431: el Bloque 04. «Cómo trabajamos» (migración 4 → 5) entra entre «Cómo funciona» y este.
            { id: 'talento-rotario', type: 'talent', name: 'Bloque 04 — Talento rotario', content: DEFAULT_TALENT_CONTENT },
            { id: 'tecnologia', type: 'architecture', name: 'Tecnología y arquitectura', content: {
                title: 'Tecnología y arquitectura',
                description: 'Un sistema central presta los mismos servicios a todos los sitios. Cada sitio conserva sus datos, sus usuarios y su identidad.',
                hub: { label: 'Club Platform', caption: 'Sistema central' },
                nodes: [
                    { id: 'node-sitios', icon: 'globe', label: 'Sitios institucionales', description: 'Cada sitio se sirve en su propio dominio.' },
                    { id: 'node-contenidos', icon: 'file', label: 'Administración de contenidos', description: 'Un panel por sitio.' },
                    { id: 'node-analitica', icon: 'chart', label: 'Analítica', description: 'Por sitio y consolidada.' },
                    { id: 'node-usuarios', icon: 'shield', label: 'Usuarios y permisos', description: 'Roles por sitio.' },
                    { id: 'node-servicios', icon: 'layers', label: 'Servicios compartidos', description: 'Multimedia, correo, traducción y SEO.' },
                    { id: 'node-integraciones', icon: 'plug', label: 'Integraciones', description: 'Pagos, redes sociales y analítica.' },
                ],
            } },
            { id: 'beneficios', type: 'benefits', name: 'Beneficios', content: {
                title: 'Beneficios',
                items: [
                    { id: 'ben-central', icon: 'layout', title: 'Gestión centralizada', description: 'Los sitios del ecosistema se administran desde un mismo sistema.' },
                    { id: 'ben-identidad', icon: 'palette', title: 'Identidad digital consistente', description: 'Todos los sitios parten de una misma plantilla institucional.' },
                    { id: 'ben-simple', icon: 'settings', title: 'Administración simplificada', description: 'Cada equipo edita su sitio desde el panel, sin conocimientos técnicos.' },
                    { id: 'ben-escala', icon: 'layers', title: 'Escalabilidad', description: 'La misma plataforma sirve a un club, a un distrito o a un evento.' },
                    { id: 'ben-info', icon: 'chart', title: 'Información consolidada', description: 'Las métricas de cada sitio y las del conjunto, en un solo lugar.' },
                    { id: 'ben-evolucion', icon: 'refresh', title: 'Evolución tecnológica progresiva', description: 'Las mejoras de la plataforma llegan a todos los sitios.' },
                ],
            } },
            { id: 'sitios', type: 'sites', name: 'Sitios del ecosistema', content: { title: 'Sitios del ecosistema', description: 'Algunos de los sitios que funcionan sobre Club Platform.', siteIds: [] } },
            { id: 'preguntas', type: 'faq', name: 'Preguntas frecuentes', content: {
                title: 'Preguntas frecuentes',
                items: [
                    { id: 'faq-1', question: '¿Qué necesita un club para tener su sitio en Club Platform?', answer: 'El nombre del club, su identidad visual y una persona responsable de administrar el sitio. La configuración inicial se hace desde el panel.' },
                    { id: 'faq-2', question: '¿Quién administra el contenido del sitio?', answer: 'El equipo del propio club, desde su panel. Cada persona entra con su usuario y ve sólo lo que su rol le permite.' },
                    { id: 'faq-3', question: '¿Se puede personalizar el sitio?', answer: 'Sí. Cada sitio adapta su identidad, sus imágenes, sus textos, su menú y las secciones que muestra.' },
                    { id: 'faq-4', question: '¿El sitio puede usar un dominio propio?', answer: 'Sí. Un sitio puede publicarse en su propio dominio; mientras se configura, funciona en una dirección provisional de la plataforma.' },
                    { id: 'faq-5', question: '¿Qué tipos de sitio admite la plataforma?', answer: 'Clubes, distritos, asociaciones, eventos o convenciones, ferias de proyectos, programas de intercambio y zonas.' },
                    { id: 'faq-6', question: '¿Cómo solicito información o soporte?', answer: 'Con el formulario de esta página. El equipo de Club Platform responde por correo.' },
                ],
            } },
            { id: 'contacto', type: 'contact', name: 'Llamado final y contacto', content: {
                title: 'Conoce Club Platform',
                description: 'Cuéntanos sobre tu club o distrito y te mostramos cómo funcionaría la plataforma en tu caso.',
                formEnabled: true,
            } },
        ],
    }],
}));

/** v4.1437: un sitio nuevo nace también con la página «Soluciones → Distritos» en su borrador. */
function withDistrictPage(site) { addDistrictPage(site.pages, site.settings); return site; }

export const newBlock = (type, rand = Math.random) => {
    if (!BLOCK_TYPE_IDS.includes(type)) return null;
    const seeds = {
        solutions: { items: [{ icon: 'layers', title: 'Nueva capacidad', description: '' }] },
        steps: { steps: [{ title: 'Primer paso', description: '' }] },
        benefits: { items: [{ icon: 'check', title: 'Nuevo beneficio', description: '' }] },
        faq: { items: [{ question: 'Nueva pregunta', answer: '' }] },
        architecture: { hub: { label: 'Club Platform', caption: 'Sistema central' }, nodes: [{ icon: 'globe', label: 'Sitios institucionales' }] },
    };
    if (type === 'process') return shapeBlock({ id: makeId(type, rand), type, name: 'Cómo trabajamos', enabled: true, content: DEFAULT_PROCESS_CONTENT });
    if (type === 'talent') return shapeBlock({ id: makeId(type, rand), type, name: 'Talento rotario', enabled: true, content: DEFAULT_TALENT_CONTENT });
    // v4.1437: los contenedores de las páginas de soluciones nacen con la estructura de la página de distritos.
    const solution = DISTRICT_PAGE.blocks.find(b => b.type === type && type !== 'hero' && type !== 'faq');
    if (solution) return shapeBlock({ id: makeId(type, rand), type, name: BLOCK_TYPES[type].label, enabled: true, content: solution.content, style: solution.style });
    return shapeBlock({ id: makeId(type, rand), type, name: BLOCK_TYPES[type].label, enabled: true, content: { title: BLOCK_TYPES[type].label, ...(seeds[type] || {}) } });
};

export const newPage = (title, rand = Math.random) => shapePage({ id: makeId('page', rand), title: str(title, 80) || 'Nueva página', showInNav: true, blocks: [{ id: makeId('text', rand), type: 'text', content: { title: str(title, 80) || 'Nueva página', body: '' } }] });

// ─── Resolución para pintar ────────────────────────────────────────────

/** Un botón guardado → lo que el navegador pinta. `null` = no se muestra. */
export const resolveButton = (b, { page, site, base = '', shown = (x) => x.enabled }) => {
    if (!b || !b.label) return null;
    const out = { label: b.label, icon: b.icon, variant: b.variant };
    const t = b.action?.type; const target = b.action?.target || '';
    const home = `${base}/` || '/';
    if (t === 'section') {
        if (!target) return null;
        // Un ancla de la portada, pedida desde otra página, vuelve a la portada.
        const here = page.blocks.some(x => x.id === target && shown(x));
        if (here) return { ...out, kind: 'anchor', href: `#${target}` };
        const inHome = site.pages[0].blocks.some(x => x.id === target && shown(x));
        return inHome ? { ...out, kind: 'link', href: `${home}#${target}` } : null;
    }
    if (t === 'page') {
        const p = site.pages.find(x => x.slug === target && x.enabled);
        return p ? { ...out, kind: 'link', href: p.slug ? `${base}/${p.slug}` : home } : null;
    }
    if (t === 'contact') {
        const here = page.blocks.find(x => x.type === 'contact' && shown(x));
        if (here) return { ...out, kind: 'anchor', href: `#${here.id}` };
        const inHome = site.pages[0].blocks.find(x => x.type === 'contact' && shown(x));
        // v4.1374: sin el contenedor en la página, el contacto es su propia página.
        return inHome ? { ...out, kind: 'link', href: `${home}#${inHome.id}` } : { ...out, kind: 'link', href: '/contacto' };
    }
    if (t === 'app') return { ...out, kind: 'external', href: `https://${ADMIN_HOST}/`, sameTab: true };
    // v4.1368: la agenda vive en el sitio institucional, con su cabecera y su pie.
    if (t === 'training') return { ...out, kind: 'link', href: '/agendar-capacitacion' };
    if (t === 'external') {
        if (!target) return null;
        const tool = toolForUrl(target);
        return tool ? { ...out, kind: 'link', href: `${tool.path}${tool.search || ''}` } : { ...out, kind: 'external', href: target };
    }
    return null;
};

/**
 * ¿Este contenedor tiene con qué pintarse en público? Va aparte de la
 * resolución porque un botón o un enlace del menú que apunta a un contenedor
 * que NO se va a pintar tampoco debe pintarse: sería un ancla a ninguna parte.
 */
/** Los sitios de la franja: activos, con dominio conectado y CON logotipo (sin logotipo no hay nada que mostrar). */
/** El contacto de la página /contacto: el contenedor de contacto (visible u oculto) o, si no hay, el de fábrica. */
export const contactContent = (site) => {
    const c = site.pages.flatMap(p => p.blocks).find(x => x.type === 'contact');
    return c ? c.content : CONTENT_SHAPERS.contact({ title: 'Conoce Club Platform', description: 'Cuéntanos sobre tu club o distrito y te mostramos cómo funcionaría la plataforma en tu caso.' });
};
/** Las preguntas frecuentes publicadas, para la página de contacto. */
export const contactFaq = (site) => {
    const f = site.pages.flatMap(p => p.blocks).find(x => x.type === 'faq' && x.enabled);
    return f ? { title: f.content.title || 'Preguntas frecuentes', items: f.content.items.filter(i => i.question && i.answer).map(i => ({ id: i.id, question: i.question, answer: i.answer })) } : null;
};

export const logosFor = (c, sitesById, forcedById = new Map()) => {
    const fuera = new Set(c.excludeIds || []);
    const all = c.mode === 'selected'
        ? c.siteIds.map(id => sitesById.get(id) || forcedById.get(id)).filter(Boolean)
        : [...sitesById.values()].filter(x => !fuera.has(x.id));
    // v4.1375: los incluidos a mano (aunque figuren en construcción o sin dominio).
    for (const id of c.includeIds || []) { const x = forcedById.get(id) || sitesById.get(id); if (x && !fuera.has(id) && !all.some(y => y.id === id)) all.push(x); }
    const conLogo = all.filter(x => x.logo && /^(https?:\/\/|\/[^/])/i.test(x.logo));
    // Orden: el manual primero; lo que no tiene lugar asignado, después, por nombre.
    const pos = new Map((c.order || []).map((id, i) => [id, i]));
    return conLogo.sort((a, b) => {
        const pa = pos.has(a.id) ? pos.get(a.id) : Infinity; const pb = pos.has(b.id) ? pos.get(b.id) : Infinity;
        return pa !== pb ? pa - pb : String(a.name).localeCompare(String(b.name), 'es');
    });
};

export const blockReadiness = (b, sitesById = new Map(), forcedById = new Map()) => {
    const c = b.content; const notes = []; let ready = true;
    if (b.type === 'hero') {
        ready = Boolean(c.title);
        // v4.1429: un recurso elegido pero incompleto no rompe la portada: se ve la ventana original.
        if (c.visual === 'video' && !c.video.url) notes.push('Video personalizado sin video: en público se sigue viendo la ventana ilustrativa original.');
        if (c.visual === 'video' && c.video.url && !c.video.poster.url) notes.push('El video no tiene imagen de portada: mientras carga, o si el navegador no puede reproducirlo, se verá la ventana ilustrativa original.');
        if (c.visual === 'video' && c.media.mobile === 'image' && !c.media.mobileImage.url) notes.push('Elegiste una imagen para móviles, pero no hay ninguna: en el móvil se verá el mismo recurso.');
    }
    else if (b.type === 'about' || b.type === 'feature') {
        ready = Boolean(c.title || c.description);
        if (b.type === 'about' && c.visualType === 'video' && !c.video.url) notes.push('Video institucional sin video: en público se siguen viendo las tarjetas hasta que cargues uno.');
    }
    else if (b.type === 'solutions') {
        const filled = c.items.filter(i => i.title);
        const pend = filled.filter(i => !i.verified).length;
        if (pend) notes.push(`${pend} capacidad(es) sin verificar: no se muestran en público.`);
        ready = filled.some(i => i.verified);
        if (!ready) notes.push('Ninguna capacidad verificada: el contenedor no se mostrará en público.');
    }
    else if (b.type === 'steps') ready = c.steps.some(x => x.title);
    else if (b.type === 'architecture') ready = c.nodes.some(x => x.label);
    else if (b.type === 'benefits') ready = c.items.some(x => x.title);
    else if (b.type === 'logos') {
        ready = logosFor(c, sitesById, forcedById).length > 0;
        if (!ready) notes.push(c.mode === 'auto' ? 'Todavía no hay sitios activos con dominio conectado y logotipo: la franja no se mostrará en público.' : 'Ninguno de los sitios elegidos está activo con logotipo: la franja no se mostrará en público.');
    }
    else if (b.type === 'sites') {
        ready = c.siteIds.some(id => sitesById.has(id));
        if (!ready) notes.push('Sin sitios elegidos (o ya no están publicados): el contenedor no se mostrará en público.');
    }
    else if (b.type === 'text') ready = Boolean(c.title || c.body);
    else if (b.type === 'faq') {
        ready = c.items.some(i => i.question && i.answer);
        if (c.items.some(i => i.question && !i.answer)) notes.push('Hay preguntas sin respuesta: no se muestran.');
    }
    else if (b.type === 'contact') ready = Boolean(c.title || c.formEnabled);
    else if (b.type === 'talent') {
        ready = Boolean(c.title || c.description);
        if (!ready) notes.push('Sin titular ni descripción: el contenedor no se mostrará en público.');
        const photos = [c.imagePrimary, c.imageSecondary].filter(i => i.enabled);
        if (photos.some(i => !i.url)) notes.push(photos.every(i => !i.url) ? 'Faltan las fotografías: los marcadores sólo se ven en la vista previa; en público el bloque se muestra sin la columna de fotos.' : 'Falta una fotografía: su marcador sólo se ve en la vista previa; en público se muestra la que hay.');
        if (c.highlight && !c.title.includes(c.highlight)) notes.push('El fragmento destacado ya no aparece en el titular: no se destaca nada.');
        if (!c.items.some(i => i.enabled && i.title)) notes.push('Ningún beneficio activo con título: el bloque se muestra sin la cuadrícula.');
    }
    // ── v4.1437: páginas de soluciones ──
    else if (b.type === 'purpose') {
        ready = Boolean(c.title || c.description);
        if (!c.image.url) notes.push('Sin fotografía: en público el relato ocupa todo el ancho. Usa una foto real del ecosistema Rotary.');
    }
    else if (b.type === 'capabilities') {
        const filled = c.items.filter(i => i.title);
        const pend = filled.filter(i => !i.verified).length;
        if (pend) notes.push(`${pend} categoría(s) sin verificar: no se muestran en público.`);
        ready = filled.some(i => i.verified);
        if (!ready) notes.push('Ninguna categoría verificada: el contenedor no se mostrará en público.');
        if (c.ai.enabled && c.ai.assistants.some(a => a.title && a.status !== 'available')) notes.push('Hay asistentes de IA en piloto o próximamente: en público se rotulan así.');
    }
    else if (b.type === 'ecosystem') ready = Boolean(c.title || c.centerTitle);
    else if (b.type === 'cases') {
        const filled = c.items.filter(i => i.title);
        ready = filled.some(i => i.authorized);
        if (!ready) notes.push('Ninguna experiencia autorizada: el contenedor no se mostrará en público.');
        else if (filled.some(i => !i.authorized)) notes.push('Hay experiencias sin autorizar: no se muestran en público.');
        if (filled.some(i => i.authorized && !i.image.url)) notes.push('Hay experiencias autorizadas sin captura: se publican sin imagen.');
    }
    else if (b.type === 'support') {
        ready = Boolean(c.title || c.description || c.ctaTitle);
        if (!c.image.url) notes.push('Sin fotografía: en público el bloque se muestra sin ella.');
    }
    else if (b.type === 'process') {
        ready = c.items.some(x => x.title);
        if (!ready) notes.push('Ningún paso tiene título: el contenedor no se mostrará en público.');
        if (!c.motion.enabled) notes.push('Las animaciones están desactivadas: los dibujos se ven quietos.');
    }
    return { ready, notes };
};

const img = (i, preview) => (i?.url ? { ...i, placeholder: false } : (preview ? { url: '', alt: '', focalX: 50, focalY: 50, placeholder: true } : null));

/**
 * Lo que de verdad pinta la columna derecha de la portada (v4.1429). Pura.
 * Un video o una imagen que faltan vuelven a la ventana original en público (y
 * a un aviso en la vista previa): nunca un hueco ni un reproductor vacío.
 */
export const heroVisual = (c, preview = false) => {
    let visual = c.visual;
    if (visual === 'video' && !c.video.url) visual = preview ? 'video-pending' : 'product';
    if (visual === 'image' && !c.image.url) visual = preview ? 'image' : 'product';
    const media = { ...c.media, mobile: c.media.mobile === 'image' && !c.media.mobileImage.url ? 'same' : c.media.mobile };
    return {
        visual,
        image: visual === 'image' ? img(c.image, preview) : null,
        video: visual === 'video' ? { ...c.video, poster: c.video.poster.url ? c.video.poster : null } : null,
        media: { ...media, mobileImage: media.mobile === 'image' ? media.mobileImage : null },
    };
};

/**
 * Dónde usa el sitio un archivo de la Biblioteca (v4.1429). Pura. Antes de
 * borrar un archivo se avisa si la portada (o cualquier otro contenedor) lo
 * muestra. Se compara por la dirección y, si la hay, por el id del archivo.
 */
export const mediaUsageIn = (site, { url = '', id = '' } = {}) => {
    const out = [];
    if (!site || (!url && !id)) return out;
    const same = (u) => Boolean(url) && Boolean(u) && String(u).split('?')[0] === String(url).split('?')[0];
    for (const p of site.pages || []) for (const b of p.blocks || []) {
        const c = b.content || {}; const where = `«${b.name}» de la página «${p.title}»`;
        if (b.type === 'hero') {
            if (same(c.video?.url) || (id && c.video?.mediaId === id)) out.push(`el video de la portada (${where})${c.visual === 'video' ? '' : ', guardado aunque no se muestre'}`);
            if (same(c.video?.poster?.url)) out.push(`la imagen de portada del video (${where})`);
            if (same(c.image?.url)) out.push(`la imagen de la portada (${where})${c.visual === 'image' ? '' : ', guardada aunque no se muestre'}`);
            if (same(c.media?.mobileImage?.url)) out.push(`la imagen para móviles de la portada (${where})`);
            continue;
        }
        if (url && JSON.stringify(c).includes(String(url).split('?')[0])) out.push(where);
    }
    return out;
};

/**
 * La página lista para pintar. En PÚBLICO un contenedor sin datos publicables
 * no se pinta y una capacidad sin verificar no llega; en VISTA PREVIA todo se
 * pinta con su aviso, para que quien edita vea qué falta.
 *
 * `sources.sites`: filas públicas de sitios del ecosistema `{ id, name, logo, url }`.
 * `base`: prefijo de las direcciones (la vista previa privada vive bajo una ruta).
 */
export const resolvePage = (site, pageSlug = '', sources = {}, { preview = false, base = '' } = {}) => {
    const page = site.pages.find(p => p.slug === (pageSlug || '') && (p.enabled || preview));
    if (!page) return null;
    const sitesById = new Map(arr(sources.sites).map(s => [s.id, s]));
    const forcedById = new Map(arr(sources.logoSites).map(s => [s.id, s]));
    const shown = (x) => x.enabled && (preview || blockReadiness(x, sitesById, forcedById).ready);
    const ctx = { page, site, base, shown };
    const rb = (b) => resolveButton(b, ctx);
    const blocks = [];
    for (const b of page.blocks) {
        if (!b.enabled) continue;
        const c = b.content; const { ready, notes } = blockReadiness(b, sitesById, forcedById); let data = c;
        if (!ready && !preview) continue;
        if (b.type === 'hero') data = { ...c, buttons: c.buttons.map(rb).filter(Boolean), ...heroVisual(c, preview) };
        else if (b.type === 'about') {
            // v4.1384: el visual que de verdad se pinta. Un video elegido pero sin
            // configurar NO deja un reproductor vacío en público: se ven las tarjetas
            // (o la imagen); en la vista previa, un aviso en su lugar.
            const flow = c.flow.filter(f => f.label); const image = img(c.image, false);
            let visual = c.visualType;
            if (visual === 'video' && !c.video.url) visual = preview ? 'video-pending' : (image && c.image.url ? 'image' : 'cards');
            if (visual === 'image' && !image) visual = 'cards';
            data = { ...c, flow, image: visual === 'image' ? image : null, video: visual === 'video' ? { ...c.video, poster: c.video.poster.url ? c.video.poster : null } : null, visual, button: rb(c.button) };
        }
        else if (b.type === 'solutions') data = { ...c, items: c.items.filter(i => i.title && (preview || i.verified)).map(i => ({ ...i, image: img(i.image, false), link: rb(i.link) })) };
        else if (b.type === 'steps') data = { ...c, steps: c.steps.filter(x => x.title) };
        else if (b.type === 'architecture') data = { ...c, nodes: c.nodes.filter(x => x.label) };
        else if (b.type === 'benefits') data = { ...c, items: c.items.filter(i => i.title) };
        else if (b.type === 'logos') data = { title: c.title, speed: c.speed, secondsPerLogo: c.secondsPerLogo, height: c.height, grayscale: c.grayscale, moreLabel: c.moreLabel, moreHref: c.moreLabel ? (page.blocks.find(x => x.type === 'sites' && shown(x)) ? `#${page.blocks.find(x => x.type === 'sites' && shown(x)).id}` : '') : '', sites: logosFor(c, sitesById, forcedById).map(x => ({ id: x.id, name: x.name, logo: x.logo, url: c.link ? (x.url || '') : '' })) };
        else if (b.type === 'sites') data = { title: c.title, description: c.description, sites: c.siteIds.map(id => sitesById.get(id)).filter(Boolean).map(x => ({ id: x.id, name: x.name, logo: c.showLogo ? (x.logo || '') : '', url: c.showLink ? (x.url || '') : '', kind: x.kind || '' })) };
        else if (b.type === 'feature') data = { ...c, image: img(c.image, preview), button: rb(c.button) };
        else if (b.type === 'faq') data = { ...c, items: c.items.filter(i => i.question && i.answer) };
        else if (b.type === 'contact') data = { ...c, button: rb(c.button) };
        else if (b.type === 'process') data = { ...c, items: c.items.filter(x => x.title), button: rb(c.button) };
        // v4.1431: una foto sin cargar es un MARCADOR en la vista previa y nada en público (nunca una foto de relleno).
        else if (b.type === 'talent') data = { ...c, items: c.items.filter(x => x.enabled && x.title), imagePrimary: c.imagePrimary.enabled ? img(c.imagePrimary, preview) : null, imageSecondary: c.imageSecondary.enabled ? img(c.imageSecondary, preview) : null, highlight: c.highlight && c.title.includes(c.highlight) ? c.highlight : '' };
        // ── v4.1437: páginas de soluciones ──
        else if (b.type === 'purpose') data = { ...c, image: img(c.image, preview), channels: c.channelsEnabled ? c.channels.filter(x => x.title) : [] };
        else if (b.type === 'capabilities') {
            const visible = c.items.filter(i => i.title && (preview || i.verified)).map(i => ({ ...i, details: linesOf(i.details, 12, 160), link: rb(i.link) }));
            const host = c.ai.itemId ? visible.find(i => i.id === c.ai.itemId) : null;
            // El esquema de IA acompaña a SU categoría: si ella no se publica, él tampoco.
            const aiShown = c.ai.enabled && (!c.ai.itemId || Boolean(host)) && c.ai.assistants.some(a => a.title);
            data = { ...c, items: visible, ai: aiShown ? { ...c.ai, assistants: c.ai.assistants.filter(a => a.title) } : null };
        }
        else if (b.type === 'ecosystem') data = { ...c, steps: c.steps.filter(x => x.title), contentTypes: linesOf(c.contentTypes, 10, 40), button: rb(c.button) };
        else if (b.type === 'cases') data = { ...c, items: c.items.filter(i => i.title && (preview || i.authorized)).map(i => ({ ...i, image: img(i.image, preview), capabilities: linesOf(i.capabilities, 8, 60), link: rb(i.link) })) };
        else if (b.type === 'support') data = { ...c, image: img(c.image, preview), pillars: c.pillars.filter(x => x.title), continuity: c.continuity.enabled ? { ...c.continuity, baseItems: linesOf(c.continuity.baseItems, 6, 40) } : null, buttons: c.buttons.map(rb).filter(Boolean) };
        // Los avisos son para quien edita: al público no le llega ninguno.
        blocks.push({ id: b.id, type: b.type, name: b.name, style: b.style, data, ready, notes: preview ? notes : [] });
    }
    const s = site.settings;
    const nav = [
        // v4.1376: un enlace con submenú se pinta si él o alguno de sus hijos lleva a algún lado.
        ...s.nav.links.map(l => {
            const own = resolveButton({ label: l.label, icon: l.icon, action: l.action }, ctx);
            const children = (l.children || []).map(c => ({ id: c.id, ...resolveButton({ label: c.label, icon: c.icon, action: c.action }, ctx) })).filter(c => c.href);
            if (!own?.href && !children.length) return null;
            return own?.href ? { id: l.id, ...own, ...(children.length ? { children } : {}) } : { id: l.id, label: l.label, icon: l.icon, kind: 'link', href: '', children };
        }).filter(Boolean),
        ...site.pages.slice(1).filter(p => p.enabled && p.showInNav).map(p => ({ id: p.id, label: p.navLabel, kind: 'link', href: `${base}/${p.slug}`, current: p.id === page.id })),
    ];
    const home = site.pages[0];
    return {
        schemaVersion: site.schemaVersion,
        page: { id: page.id, slug: page.slug, title: page.title, isHome: page.id === home.id },
        blocks,
        chrome: {
            name: s.name, tagline: s.tagline, logoUrl: s.logoUrl, logoSize: s.logoSize, accent: s.accent, header: s.header, language: s.language, home: `${base}/` || '/',
            nav, cta: s.nav.showCta ? resolveButton(s.nav.cta, ctx) : null, ctaStyle: s.nav.ctaStyle,
            showLogin: s.nav.showLogin, loginLabel: s.nav.loginLabel, loginStyle: s.nav.loginStyle, loginHref: `https://${ADMIN_HOST}/`,
            buttonsOrder: s.nav.buttonsOrder,
            footer: (() => {
                const f = s.footer;
                const legal = (label, action) => { const r = resolveButton({ label, action }, ctx); return r?.href ? r : null; };
                return {
                    style: f.style, text: f.text, note: f.note,
                    // Sólo los enlaces activos y con destino real: nunca un enlace roto.
                    links: f.links.filter(l => l.enabled !== false).map(l => ({ id: l.id, ...resolveButton({ label: l.label, action: l.action }, ctx), newTab: l.newTab, externalIcon: l.externalIcon })).filter(l => l.href),
                    logoUrl: f.logoUrl, logoHeight: f.logoHeight, logoTone: f.logoTone, label: f.label,
                    // Sólo las redes con un perfil configurado: nunca las de Rotary International por defecto.
                    social: f.social.filter(x => x.enabled && x.url).map(x => ({ id: x.id, url: x.url })),
                    holder: f.holder, copyright: f.copyright,
                    privacy: legal('Política de Privacidad', f.privacy), terms: legal('Condiciones de uso', f.terms),
                    colors: f.colors, layout: f.layout,
                };
            })(),
        },
        seo: seoFor(site, page),
    };
};

/** Título, descripción e imagen de una página, con el sitio como respaldo. */
export const seoFor = (site, page) => {
    const s = site.settings; const home = site.pages[0]; const isHome = page.id === home.id;
    const siteTitle = s.seo.title || s.name;
    return {
        title: page.seo.title || (isHome ? siteTitle : `${page.title} | ${s.name}`),
        description: page.seo.description || s.seo.description || s.tagline || '',
        image: page.seo.image || s.seo.image || '',
        noindex: page.seo.noindex,
        path: isHome ? '/' : `/${page.slug}`,
        siteName: s.name,
    };
};

/** Datos estructurados de la portada: la organización y el sitio. Sin cifras ni valoraciones. */
export const structuredData = (site, host) => {
    const s = site.settings; const url = `https://${host}/`;
    if (!s.seo.organization) return null;
    return {
        '@context': 'https://schema.org',
        '@graph': [
            { '@type': 'Organization', '@id': `${url}#organization`, name: s.name, url, ...(s.logoUrl ? { logo: s.logoUrl } : {}), ...(s.contact.email ? { email: s.contact.email } : {}) },
            { '@type': 'WebSite', '@id': `${url}#website`, url, name: s.name, inLanguage: s.language, publisher: { '@id': `${url}#organization` } },
        ],
    };
};

/**
 * Los datos estructurados de UNA página (v4.1437): la organización en la
 * portada y, en cualquier página, un FAQPage por las preguntas visibles de un
 * bloque de preguntas con «Datos estructurados» activado. Nunca promete
 * resultados enriquecidos: sólo describe lo que la página muestra.
 */
export const pageStructuredData = (site, page, host) => {
    if (!page) return null;
    const graph = [];
    if (page.id === site.pages[0].id) { const org = structuredData(site, host); if (org) graph.push(...org['@graph']); }
    const faq = page.blocks.find(b => b.type === 'faq' && b.enabled && b.content.structuredData);
    const qa = faq ? faq.content.items.filter(i => i.question && i.answer) : [];
    if (qa.length) graph.push({ '@type': 'FAQPage', '@id': `https://${host}${page.slug ? `/${page.slug}` : '/'}#preguntas`, mainEntity: qa.map(i => ({ '@type': 'Question', name: i.question, acceptedAnswer: { '@type': 'Answer', text: i.answer } })) });
    return graph.length ? { '@context': 'https://schema.org', '@graph': graph } : null;
};

/** El `sitemap.xml` del sitio institucional: sólo páginas publicadas e indexables. */
export const sitemapXml = (site, host, lastmod = null) => {
    const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const urls = site.pages.filter(p => p.enabled && !p.seo.noindex).map((p, i) => `  <url><loc>${esc(`https://${host}${i === 0 ? '/' : `/${p.slug}`}`)}</loc>${lastmod ? `<lastmod>${esc(String(lastmod).slice(0, 10))}</lastmod>` : ''}<priority>${i === 0 ? '1.0' : '0.7'}</priority></url>`);
    for (const t of PLATFORM_TOOLS) urls.push(`  <url><loc>${esc(`https://${host}${t.path}`)}</loc><priority>0.6</priority></url>`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
};

/** `robots.txt`: el panel y la API nunca; todo cerrado mientras el sitio no esté en vivo. */
export const robotsTxt = (host, { live = false } = {}) => (live
    ? `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /login\nDisallow: /vista-previa\n\nSitemap: https://${host}/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n');

/** Qué cambió entre dos versiones, en palabras, para el historial. */
export const diffSummary = (prev, next) => {
    const out = [];
    if (!prev) return ['Primera publicación del sitio.'];
    const pp = new Map(prev.pages.map(p => [p.id, p]));
    const np = new Map(next.pages.map(p => [p.id, p]));
    for (const p of next.pages) if (!pp.has(p.id)) out.push(`Página nueva: «${p.title}».`);
    for (const p of prev.pages) if (!np.has(p.id)) out.push(`Página eliminada: «${p.title}».`);
    for (const p of next.pages) {
        const old = pp.get(p.id); if (!old) continue;
        const ob = new Map(old.blocks.map(b => [b.id, b]));
        const nb = new Map(p.blocks.map(b => [b.id, b]));
        for (const b of p.blocks) {
            const o = ob.get(b.id);
            if (!o) out.push(`«${p.title}»: contenedor nuevo «${b.name}».`);
            else if (JSON.stringify(o) !== JSON.stringify(b)) out.push(`«${p.title}»: cambios en «${b.name}»${o.enabled !== b.enabled ? (b.enabled ? ' (ahora visible)' : ' (ahora oculto)') : ''}.`);
        }
        for (const b of old.blocks) if (!nb.has(b.id)) out.push(`«${p.title}»: contenedor eliminado «${b.name}».`);
        if (old.blocks.map(b => b.id).filter(id => nb.has(id)).join() !== p.blocks.map(b => b.id).filter(id => ob.has(id)).join()) out.push(`«${p.title}»: contenedores reordenados.`);
        if (JSON.stringify(old.seo) !== JSON.stringify(p.seo) || old.slug !== p.slug || old.title !== p.title) out.push(`«${p.title}»: cambios en dirección, título o SEO.`);
    }
    if (JSON.stringify(prev.settings) !== JSON.stringify(next.settings)) out.push('Cambios en diseño, menú, pie o SEO del sitio.');
    return out.length ? out.slice(0, 40) : ['Sin cambios de contenido respecto de la versión anterior.'];
};

// ─── Roles y flujo editorial ───────────────────────────────────────────

/**
 * Quién puede qué. `admin` es el administrador central (rol `administrator`
 * de la plataforma): no se asigna desde este módulo. `editor` y `reviewer`
 * se conceden por persona. Quien no está en la lista no tiene acceso.
 */
export const ROLES = {
    admin: { label: 'Administrador central', abilities: ['view', 'edit', 'review', 'publish', 'domain', 'members', 'leads'] },
    editor: { label: 'Editor del sitio institucional', abilities: ['view', 'edit', 'leads'] },
    reviewer: { label: 'Revisor', abilities: ['view', 'review'] },
};
export const ASSIGNABLE_ROLES = ['editor', 'reviewer'];

/**
 * ¿Administrador CENTRAL? La regla de siempre de la plataforma
 * (`campaignScope.isOperator`, `programAccess.isPlatformOperator`):
 * `superadmin`, o `administrator` SIN club asignado. Un `administrator` con
 * club es el administrador local de ese club y NO hereda lo global: el sitio
 * institucional no es suyo.
 */
export const isCentralAdmin = (user) => {
    const role = String(user?.role || '');
    if (role === 'superadmin' || user?.isSuperAdmin === true) return true;
    return role === 'administrator' && !user?.clubId;
};
export const can = (role, ability) => Boolean(ROLES[role]?.abilities.includes(ability));

/** Borrador → En revisión → Aprobado → Publicado. `changes_requested` vuelve a borrador con nota. */
export const REVIEW_STATES = {
    draft: { label: 'Borrador' },
    in_review: { label: 'En revisión' },
    changes_requested: { label: 'Con cambios solicitados' },
    approved: { label: 'Aprobado para publicar' },
};

/**
 * ¿Se puede publicar esta versión del borrador? El administrador central
 * publica; si la revisión es obligatoria, además hace falta que ESA versión
 * del borrador esté aprobada (una edición posterior invalida la aprobación).
 */
export const canPublishNow = ({ role, requireReview, reviewStatus, reviewedVersion, draftVersion }) => {
    if (!can(role, 'publish')) return { ok: false, reason: 'Sólo un administrador central puede publicar el sitio institucional.' };
    // v4.1367: el administrador central publica DIRECTO. La revisión es el
    // camino de los editores (enviar a revisión → un revisor aprueba); pedirle
    // al mismo administrador que se apruebe a sí mismo era sólo trámite.
    void requireReview; void reviewStatus; void reviewedVersion; void draftVersion;
    return { ok: true };
};

/** Hechos validados de la plataforma: el ÚNICO contexto que recibe el asistente de redacción. */
export const PLATFORM_FACTS = [
    'Club Platform for Rotary es una plataforma tecnológica multisitio para el ecosistema Rotary.',
    'El panel de administración central está en app.clubplatform.org.',
    'Tipos de sitio que admite: clubes, distritos, asociaciones, eventos o convenciones, ferias de proyectos, programas de intercambio y zonas.',
    'Cada sitio puede publicarse en su propio dominio y se administra desde su panel.',
    'Módulos existentes: sitios web, noticias, proyectos, eventos e inscripciones, biblioteca multimedia, analíticas del sitio y de redes sociales, correo electrónico con editor visual, publicación en redes sociales, usuarios y roles, SEO, traducción del sitio público y herramientas de inteligencia artificial para redactar contenidos.',
    'Club Platform no es un sitio oficial de Rotary International.',
    'No hay clientes, cifras, precios, plazos ni resultados validados para comunicar: no deben mencionarse.',
];

export default {
    SITE_SCHEMA_VERSION, PLATFORM_SITE_ID, PLATFORM_SITE_TYPE, PLATFORM_SITE_TYPE_LABEL, ADMIN_HOST, DEFAULT_PUBLIC_HOST,
    BACKGROUNDS, ICONS, SPACINGS, ANIMATIONS, BUTTON_ACTIONS, BLOCK_TYPES, ACCENTS, HEADER_BUTTON_STYLES, LOGO_SIZE, LOGO_STRIP, RESERVED_SLUGS, ROLES, ASSIGNABLE_ROLES, REVIEW_STATES, PLATFORM_FACTS,
    normalizeLink, normalizeHost, slugify, shapeSite, shapePage, shapeBlock, validateSite, publishChecklist, defaultSite, newBlock, newPage,
    PLATFORM_TOOLS, toolForUrl, logosFor, NAV_CHILDREN_MAX, contactContent, contactFaq,
    PROCESS_VISUALS, PROCESS_MOTION_LIMITS, DEFAULT_PROCESS_MOTION, PROCESS_TONES, PROCESS_IDENTITY_TONES, PROCESS_ACCENTS, PROCESS_VISUAL_LABELS, DEFAULT_PROCESS_CONTENT, PROCESS_CONTENT_V1378, isFigureLabel,
    ABOUT_VISUAL_TYPES, VIDEO_ASPECTS, VIDEO_MODES, videoKind,
    HERO_VISUALS, HERO_FRAMES, HERO_ASPECTS, HERO_FITS, HERO_MOBILE, heroVisual, mediaUsageIn,
    TALENT_COLORS, TALENT_SHAPES, TALENT_MOTION, TALENT_WIDTHS, DEFAULT_TALENT_CONTENT,
    FOOTER_STYLES, FOOTER_SOCIAL, FOOTER_DEFAULTS, FOOTER_LIMITS, FOOTER_LOGO_TONES, DEFAULT_FOOTER_LINKS,
    resolvePage, resolveButton, blockReadiness, seoFor, structuredData, sitemapXml, robotsTxt, diffSummary, can, canPublishNow, isCentralAdmin,
    slugifyPath, PAGE_PATH_SEGMENTS, ASSISTANT_STATUSES, linesOf, addDistrictPage, pageStructuredData,
};
