// ════════════════════════════════════════════════════════════════════
// Sitio web de Club Platform — ESPEJO del navegador — v4.1348.0
//
// Duplicado a propósito (como `programLandingSpec.ts`): el servidor decide qué
// se GUARDA y qué se SIRVE; esto decide qué se PINTA y qué ofrece el editor.
// ⚠️ SI CAMBIA `server/lib/platformSiteSpec.js`, CAMBIA ESTO. Lo comprueba
// `scripts/test-platform-site.mjs` comparando los catálogos.
// ════════════════════════════════════════════════════════════════════

export const SITE_SCHEMA_VERSION = 14;
export const ADMIN_HOST = 'app.clubplatform.org';
export const PREVIEW_BASE = '/vista-previa/sitio-institucional';

export interface Labeled { id: string; label: string }
export const BACKGROUNDS: Labeled[] = [
    { id: 'white', label: 'Blanco' },
    { id: 'light', label: 'Azul claro' },
    { id: 'gray', label: 'Gris con textura (como las cifras del inicio de un sitio)' },
    { id: 'geo', label: 'Azul institucional con textura (como «Somos gente de acción»)' },
    { id: 'blue', label: 'Azul institucional' },
    { id: 'navy', label: 'Azul marino' },
    { id: 'slate', label: 'Azul pizarra #212C3F (como el pie de rotary.org)' },
];
export const ICONS: Labeled[] = [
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
export const SPACINGS: Labeled[] = [{ id: 'compact', label: 'Compacto' }, { id: 'normal', label: 'Normal' }, { id: 'wide', label: 'Amplio' }];
export const ANIMATIONS: Labeled[] = [{ id: 'none', label: 'Sin animación' }, { id: 'fade', label: 'Aparecer' }, { id: 'rise', label: 'Aparecer subiendo' }];
export const BUTTON_ACTIONS: Labeled[] = [
    { id: 'section', label: 'Ir a un contenedor de esta página' },
    { id: 'page', label: 'Ir a otra página del sitio' },
    { id: 'contact', label: 'Ir al formulario de contacto' },
    { id: 'app', label: 'Entrar al panel (app.clubplatform.org)' },
    { id: 'training', label: 'Agendar capacitación (/agendar-capacitacion)' },
    { id: 'external', label: 'Enlace externo' },
    { id: 'none', label: 'Sin acción (oculto)' },
];
/** Estilos de los botones de la cabecera. Espejo de `HEADER_BUTTON_STYLES` del servidor. */
export const HEADER_BUTTON_STYLES: Labeled[] = [
    { id: 'solid', label: 'Azul institucional' },
    { id: 'soft', label: 'Celeste' },
    { id: 'accent', label: 'Color de acento' },
    { id: 'outline', label: 'Contorno (blanco)' },
];
export const LOGO_SIZE = { min: 60, max: 200, step: 10, default: 100 };
/** Espejo de `LOGO_STRIP` del servidor (v4.1373). */
export const LOGO_STRIP = { seconds: { min: 2, max: 15, default: 6 }, height: { min: 28, max: 96, default: 44 } };
export const ACCENTS: (Labeled & { hex: string })[] = [{ id: 'gold', label: 'Dorado', hex: '#E29C00' }, { id: 'sky', label: 'Celeste', hex: '#38bdf8' }, { id: 'white', label: 'Blanco', hex: '#ffffff' }];

export interface BlockTypeSpec { id: string; label: string; single: boolean; source: string | null; help: string }
export const BLOCK_TYPES: Record<string, BlockTypeSpec> = {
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
/** Los contenedores de las páginas de soluciones (v4.1437). */
export const SOLUTION_BLOCK_TYPES = ['purpose', 'capabilities', 'ecosystem', 'cases', 'support'];
/** El estado REAL de un asistente de IA. Espejo de `ASSISTANT_STATUSES` del servidor. */
export const ASSISTANT_STATUSES: Labeled[] = [
    { id: 'available', label: 'Disponible' },
    { id: 'pilot', label: 'En piloto' },
    { id: 'upcoming', label: 'Próximamente' },
];
export const BLOCK_TYPE_IDS = Object.keys(BLOCK_TYPES);

// ─── «Tecnología al servicio del talento rotario» (v4.1431). Espejo del servidor. ───
export const TALENT_COLORS: Record<'title' | 'highlight' | 'text' | 'icon' | 'decor', Labeled[]> = {
    title: [{ id: 'white', label: 'Blanco' }, { id: 'gold', label: 'Dorado Rotary' }, { id: 'sky', label: 'Celeste Rotary' }],
    highlight: [{ id: 'gold', label: 'Dorado Rotary' }, { id: 'sky', label: 'Celeste Rotary' }, { id: 'white', label: 'Blanco' }],
    text: [{ id: 'soft', label: 'Blanco suave' }, { id: 'white', label: 'Blanco' }],
    icon: [{ id: 'sky', label: 'Celeste Rotary' }, { id: 'gold', label: 'Dorado Rotary' }, { id: 'white', label: 'Blanco' }],
    decor: [{ id: 'gold', label: 'Dorado Rotary' }, { id: 'sky', label: 'Celeste Rotary' }, { id: 'white', label: 'Blanco' }],
};
/** Los colores de la identidad: los mismos dorado y celeste Rotary de «Cómo trabajamos» sobre fondo oscuro (`PROCESS_ACCENTS`). */
export const TALENT_HEX: Record<string, string> = { white: '#ffffff', soft: 'rgba(255,255,255,0.85)', gold: '#f7a81b', sky: '#4fb8f0' };
export const TALENT_SHAPES: Labeled[] = [{ id: 'circle', label: 'Circular' }, { id: 'rounded', label: 'Rectangular con esquinas redondeadas' }];
export const TALENT_MOTION: Labeled[] = [{ id: 'none', label: 'Sin animación' }, { id: 'subtle', label: 'Sutil' }, { id: 'normal', label: 'Normal' }];
export const TALENT_WIDTHS: Labeled[] = [{ id: 'standard', label: 'Estándar (como el resto del sitio)' }, { id: 'narrow', label: 'Angosto' }, { id: 'wide', label: 'Amplio' }];

// ─── «Cómo trabajamos» (v4.1378). Espejo de lo mismo en el servidor. ───
export const PROCESS_VISUALS = ['diagnosis', 'infrastructure', 'team', 'improvement', 'support'] as const;
/** El dibujo de cada lugar para una etapa nueva (v4.1383: el 03 es la red de apoyo). */
export const DEFAULT_VISUAL_AT: ProcessVisual[] = ['diagnosis', 'infrastructure', 'support', 'improvement'];
export type ProcessVisual = (typeof PROCESS_VISUALS)[number];
export interface ProcessMotion {
    readonly enabled: boolean;
    /** %: el ritmo de todo, movimientos y pausas. 200 es el doble de rápido. */
    readonly speed: number;
    /** %: cuánto se queda cada elemento seleccionado (01) o trabajando (03). */
    readonly pause: number;
    /** %: la pausa en el último elemento antes de volver a empezar (01). */
    readonly finalPause: number;
    /** %: cuánto se atenúan las filas lejos de la seleccionada. 0 las deja iguales. */
    readonly depth: number;
    /** Las filas que se ven a la vez (01, 02 y 04). */
    readonly rows: number;
    /** Con «Reducir movimiento» en el dispositivo: más lento, o quieto. */
    readonly reducedMotion: 'gentle' | 'still';
}
export const PROCESS_MOTION_LIMITS = { speed: [25, 300], pause: [25, 300], finalPause: [0, 300], depth: [0, 200], rows: [2, 4] } as const;
export const DEFAULT_PROCESS_MOTION: ProcessMotion = { enabled: true, speed: 100, pause: 100, finalPause: 100, depth: 100, rows: 3, reducedMotion: 'gentle' };
export const PROCESS_TONES: Labeled[] = [
    { id: 'light', label: 'Blanco institucional (Club Platform)' },
    { id: 'concrete', label: 'Gris con textura (Club Platform)' },
    { id: 'geo', label: 'Azul institucional con textura (Club Platform)' },
    { id: 'night', label: 'Noche (dirección oscura del original)' },
    { id: 'black', label: 'Negro (exactamente como Valkomerce)' },
];
/** Los tonos que se pintan con la identidad visual de Club Platform (v4.1379). */
export const PROCESS_IDENTITY_TONES = ['light', 'concrete', 'geo'];
/** Sobre blanco o gris, el acento oscuro; sobre azul o negro, el claro. */
export const isLightProcessTone = (tone: string) => tone === 'light' || tone === 'concrete';
export const PROCESS_ACCENTS: (Labeled & { dark: string; light: string })[] = [
    { id: 'azure', label: 'Azul Rotary', dark: '#4fb8f0', light: '#004080' },
    { id: 'sky', label: 'Celeste Rotary', dark: '#4fb8f0', light: '#0067c8' },
    { id: 'gold', label: 'Dorado Rotary', dark: '#f7a81b', light: '#a86b00' },
];
/** El color del acento para un tono: claro sobre fondo oscuro, oscuro sobre blanco. */
export const processAccentHex = (accent: string, tone: string) => {
    const a = PROCESS_ACCENTS.find(x => x.id === accent) || PROCESS_ACCENTS[0];
    return isLightProcessTone(tone) ? a.light : a.dark;
};
export const PROCESS_VISUAL_LABELS: Readonly<Record<ProcessVisual, readonly string[]>> = {
    diagnosis: ['Memoria institucional', 'Distrito y club', 'Identidad e historia', 'Contactos', 'Socios y directiva', 'Responsables', 'Documentos', 'Trayectoria', 'Proyectos y actividades', 'Eventos y obras', 'Objetivos del período', 'Organizando la memoria'],
    infrastructure: ['tuclubrotario.org', 'Sitio institucional', 'Portal administrativo', 'Accesos por roles', 'Seguridad y permisos', 'Correos del club', 'Archivos en la nube', 'Infraestructura en la nube', 'Aportes en línea', 'Biblioteca de medios'],
    team: ['Gestión', 'Comunicación', 'Proyectos', 'Eventos', 'Socios', 'Administración', 'Informes', 'Noticias', 'Redes sociales', 'Correo', 'Formulación', 'Seguimiento', 'Aportes', 'Inscripciones', 'Agenda', 'Pagos'],
    // v4.1383: el proyecto del club y su red de apoyo: cuatro nodos, tres actividades de cada uno y el rótulo del centro.
    support: ['Donantes', 'Aliados', 'Voluntarios', 'Aportes', 'Campañas', 'Donaciones', 'Agradecimientos', 'Patrocinios', 'Alianzas', 'Difusión', 'Inscripciones', 'Jornadas', 'Eventos', 'Meta de campaña', 'Aporte en línea', 'Aporte confirmado', 'Proyecto del club'],
    improvement: ['Datos del club', 'Alcance', 'Participación', 'Aportes', 'Consultas e inscripciones', 'Audiencias', 'Tendencias y hallazgos', 'Reportes', 'Recomendación de IA', 'Próximas acciones', 'Revisión del equipo'],
};
/** Qué representa cada palabra de un dibujo, por lugar: lo que el editor muestra al lado de cada campo. */
export const PROCESS_VISUAL_SLOTS: Readonly<Record<ProcessVisual, readonly string[]>> = {
    diagnosis: ['Encabezado al terminar', ...Array.from({ length: 10 }, (_, i) => `Aspecto ${i + 1}`), 'Encabezado mientras se recorre'],
    infrastructure: ['Dominio (ilustrativo)', ...Array.from({ length: 9 }, (_, i) => `Servicio ${i + 1}`)],
    team: ['Área arriba a la izquierda', 'Área arriba a la derecha', 'Área abajo a la izquierda', 'Área abajo a la derecha', ...['1', '2', '3', '4'].flatMap(a => [1, 2, 3].map(n => `Actividad ${n} del área ${a}`))],
    improvement: [...Array.from({ length: 10 }, (_, i) => `Indicador ${i + 1}`), 'Etiqueta inferior'],
    support: ['Nodo arriba a la izquierda', 'Nodo arriba a la derecha', 'Nodo abajo a la izquierda', 'Nodo abajo a la derecha', ...['1', '2', '3', '4'].flatMap(a => [1, 2, 3].map(n => `Actividad ${n} del nodo ${a}`)), 'Rótulo del centro'],
};
export const PROCESS_VISUAL_NAMES: Record<ProcessVisual, string> = {
    diagnosis: '01 · Diagnóstico (lista que se recorre)',
    infrastructure: '02 · Ecosistema (dominio y servicios en banda)',
    team: '03 · Conexión (núcleo y cuatro áreas)',
    improvement: '04 · Medición (indicadores en banda)',
    support: '03 · Red de apoyo (proyecto del club en el centro)',
};
/** Las palabras de un dibujo: las propias del paso por lugar, o las de fábrica. */
export const visualLabels = (defaults: readonly string[], own: readonly string[] | undefined): readonly string[] => defaults.map((word, i) => own?.[i]?.trim() || word);
/** Una cifra, un porcentaje o un monto: lo que la palabra de un dibujo no puede llevar. */
export const isFigureLabel = (label: string): boolean => /[\d%$€£]/.test(label);

// ─── Video institucional de «Qué es» (v4.1384). Espejo del servidor. ───
export const ABOUT_VISUAL_TYPES: Labeled[] = [
    { id: 'cards', label: 'Tarjetas informativas' },
    { id: 'image', label: 'Imagen institucional' },
    { id: 'video', label: 'Video institucional' },
];
export const VIDEO_MODES: Labeled[] = [
    { id: 'ambient', label: 'Ambiente: siempre en reproducción, en bucle y sin sonido' },
    { id: 'player', label: 'Reproductor: portada y botón «Reproducir»' },
];
export const VIDEO_ASPECTS: Labeled[] = [{ id: '16:9', label: 'Panorámico 16:9' }, { id: '4:3', label: 'Clásico 4:3' }, { id: '1:1', label: 'Cuadrado 1:1' }];
export interface InstitutionalVideo {
    url: string; mode?: 'ambient' | 'player'; poster: { url: string; alt: string; focalX?: number; focalY?: number } | null; title: string; aspect: string;
    controls: boolean; autoplay: boolean; loop: boolean; startMuted: boolean; fullscreen: boolean; captionsUrl: string;
    /** v4.1430: en «ambiente», mostrar el botón de sonido (de fábrica, no). */
    soundButton?: boolean;
}

// ─── Recurso multimedia de la portada (v4.1429). Espejo del servidor. ───
export const HERO_VISUALS: Labeled[] = [
    { id: 'product', label: 'Ventana ilustrativa original' },
    { id: 'image', label: 'Imagen personalizada' },
    { id: 'video', label: 'Video personalizado' },
    { id: 'none', label: 'Sin recurso (sólo texto)' },
];
export const HERO_FRAMES: Labeled[] = [
    { id: 'browser', label: 'Ventana de navegador' },
    { id: 'clean', label: 'Contenedor limpio' },
    { id: 'none', label: 'Multimedia sin marco' },
];
export const HERO_ASPECTS: Labeled[] = [...VIDEO_ASPECTS, { id: 'auto', label: 'Proporción original de la imagen' }];
export const HERO_FITS: Labeled[] = [{ id: 'cover', label: 'Cubrir (llena el espacio, puede recortar)' }, { id: 'contain', label: 'Contener (se ve completo)' }];
export const HERO_MOBILE: Labeled[] = [
    { id: 'same', label: 'El mismo recurso' },
    { id: 'poster', label: 'Sólo la imagen de portada (sin reproducir el video)' },
    { id: 'image', label: 'Una imagen alternativa para móviles' },
];
export interface HeroImage { url: string; alt: string; focalX?: number; focalY?: number }
export interface HeroVideo {
    url: string; mediaId: string; fileName: string; size: number; poster: HeroImage | null; title: string;
    autoplay: boolean; loop: boolean; startMuted: boolean; controls: boolean; playButton: boolean; allowUnmute: boolean; pauseOffscreen: boolean; captionsUrl: string;
    /** v4.1430: reproducir siempre, también con «Reducir movimiento» o ahorro de datos. */
    alwaysPlay: boolean;
}
export interface HeroMedia {
    frame: 'browser' | 'clean' | 'none'; aspect: string; fit: 'cover' | 'contain'; focalX: number; focalY: number;
    mobile: 'same' | 'poster' | 'image'; mobileImage: HeroImage | null;
}
export const DEFAULT_HERO_VIDEO: HeroVideo = { url: '', mediaId: '', fileName: '', size: 0, poster: { url: '', alt: '', focalX: 50, focalY: 50 }, title: '', autoplay: true, loop: true, startMuted: true, controls: false, playButton: false, allowUnmute: false, pauseOffscreen: true, alwaysPlay: true, captionsUrl: '' };
export const DEFAULT_HERO_MEDIA: HeroMedia = { frame: 'browser', aspect: '16:9', fit: 'cover', focalX: 50, focalY: 50, mobile: 'same', mobileImage: { url: '', alt: '', focalX: 50, focalY: 50 } };

// ─── Pie institucional (v4.1386). Espejo del servidor. ───
export const FOOTER_STYLES: Labeled[] = [
    { id: 'myrotary', label: 'Institucional (patrón de My Rotary)' },
    { id: 'classic', label: 'Anterior (texto, enlaces y nota)' },
];
export const FOOTER_SOCIAL = ['x', 'youtube', 'facebook', 'instagram', 'linkedin'] as const;
export const FOOTER_DEFAULTS = { bg: '#0C3C7C', utilityBg: '#323C44', text: '#FFFFFF', maxWidth: 1200, padY: 40, padX: 40, gap: 32, iconSize: 24, logoHeight: 36 };
export const FOOTER_LIMITS = { maxWidth: [960, 1600], padY: [16, 96], padX: [16, 80], gap: [12, 64], iconSize: [16, 32], logoHeight: [20, 72] } as const;
/** Espejo del servidor (v4.1435): el logotipo del pie recoloreado al pintar, sin subir otro archivo. */
export const FOOTER_LOGO_TONES: Labeled[] = [
    { id: 'white', label: 'Blanco (como My Rotary)' },
    { id: 'gray', label: 'Gris claro' },
    { id: 'grayscale', label: 'Escala de grises' },
    { id: 'original', label: 'Colores originales' },
];
/**
 * El filtro de cada tono. «Blanco» pasa todo píxel visible a blanco puro
 * (brightness(0) lo vuelve negro, invert(1) lo vuelve blanco) conservando la
 * transparencia; por eso necesita un logotipo con fondo transparente.
 */
export const FOOTER_LOGO_FILTER: Record<string, string> = {
    white: 'brightness(0) invert(1)',
    gray: 'brightness(0) invert(1) opacity(0.72)',
    grayscale: 'grayscale(1)',
    original: 'none',
};
export interface FooterLink { id: string; label: string; action: ButtonAction; enabled?: boolean; newTab?: boolean; externalIcon?: boolean }
export interface FooterSettings {
    style?: string; text: string; note: string; links: FooterLink[];
    logoUrl?: string; logoHeight?: number; logoTone?: string; label?: string;
    social?: { id: string; url: string; enabled: boolean }[];
    holder?: string; copyright?: string; privacy?: ButtonAction; terms?: ButtonAction;
    colors?: { bg: string; utilityBg: string; text: string };
    layout?: { maxWidth: number; padY: number; padX: number; gap: number; iconSize: number };
}
export interface ResolvedFooter {
    style?: string; text: string; note: string; links: (ResolvedButton & { newTab?: boolean; externalIcon?: boolean })[];
    logoUrl?: string; logoHeight?: number; logoTone?: string; label?: string; social?: { id: string; url: string }[];
    holder?: string; copyright?: string; privacy?: ResolvedButton | null; terms?: ResolvedButton | null;
    colors?: { bg: string; utilityBg: string; text: string };
    layout?: { maxWidth: number; padY: number; padX: number; gap: number; iconSize: number };
}
/** El texto del copyright: el propio con {año} y {titular}, o el de fábrica. El año es el del día. */
export const footerCopyright = (f: { holder?: string; copyright?: string }, year = new Date().getFullYear()) => {
    const holder = f.holder || 'Club Platform';
    const tpl = (f.copyright || '').trim();
    return tpl ? tpl.replace(/\{año\}/g, String(year)).replace(/\{titular\}/g, holder) : `©${year} ${holder}. Todos los derechos reservados.`;
};

export const ROLE_LABELS: Record<string, string> = { admin: 'Administrador central', editor: 'Editor del sitio institucional', reviewer: 'Revisor' };
export const REVIEW_LABELS: Record<string, string> = { draft: 'Borrador', in_review: 'En revisión', changes_requested: 'Con cambios solicitados', approved: 'Aprobado para publicar' };

export interface ButtonAction { type: string; target: string }
export interface SiteButton { label: string; icon: string; variant: 'primary' | 'secondary' | 'gold'; action: ButtonAction }
export interface SiteImage { url: string; alt: string; focalX: number; focalY: number }
export interface BlockStyle { background: string; align: 'left' | 'center'; imageSide: 'left' | 'right'; spacing: string; animation: string }
export interface SiteBlock { id: string; type: string; name: string; enabled: boolean; content: any; style: BlockStyle }
export interface PageSeo { title: string; description: string; image: string; noindex: boolean }
export interface SitePage { id: string; slug: string; title: string; navLabel: string; showInNav: boolean; enabled: boolean; seo: PageSeo; blocks: SiteBlock[] }
export interface NavLink { id: string; label: string; icon?: string; action: ButtonAction; children?: NavLink[] }
export interface SiteSettings {
    name: string; tagline: string; language: string; logoUrl: string; logoSize: number; accent: string; header: 'dark' | 'light';
    nav: { links: NavLink[]; cta: SiteButton; showCta: boolean; ctaStyle: string; showLogin: boolean; loginLabel: string; loginStyle: string; buttonsOrder: 'cta-first' | 'login-first' };
    footer: FooterSettings;
    contact: { email: string };
    seo: { title: string; description: string; image: string; organization: boolean };
}
export interface Site { schemaVersion: number; settings: SiteSettings; pages: SitePage[] }

export interface ResolvedButton { label: string; icon?: string; variant?: string; kind: 'anchor' | 'link' | 'external'; href: string; sameTab?: boolean; id?: string; current?: boolean; children?: ResolvedButton[] }
/** Espejo de `NAV_CHILDREN_MAX` del servidor (v4.1376). */
export const NAV_CHILDREN_MAX = 16;
export interface ResolvedImage { url: string; alt: string; focalX: number; focalY: number; placeholder: boolean }
export interface ResolvedBlock { id: string; type: string; name: string; style: BlockStyle; data: any; ready: boolean; notes: string[] }
export interface ResolvedChrome {
    name: string; tagline: string; logoUrl: string; logoSize: number; accent: string; header: 'dark' | 'light'; language: string; home: string;
    nav: ResolvedButton[]; cta: ResolvedButton | null; ctaStyle: string;
    showLogin: boolean; loginLabel: string; loginStyle: string; loginHref: string; buttonsOrder: 'cta-first' | 'login-first';
    footer: ResolvedFooter;
}
export interface ResolvedPage {
    schemaVersion: number; page: { id: string; slug: string; title: string; isHome: boolean }; blocks: ResolvedBlock[]; chrome: ResolvedChrome;
    seo: { title: string; description: string; image: string; noindex: boolean; path: string; siteName: string };
}

/** Fondos: los MISMOS del sitio de un club (ver `programLandingSpec.ts`). `geo` se aplica en línea (`SITE_ACTION_BG`). */
export const BACKGROUND_CLASS: Record<string, { section: string; dark: boolean }> = {
    white: { section: 'bg-white', dark: false },
    light: { section: 'bg-gradient-to-br from-sky-100 via-sky-50 to-blue-100', dark: false },
    gray: { section: 'bg-rotary-concrete', dark: false },
    geo: { section: '', dark: true },
    blue: { section: 'bg-rotary-blue', dark: true },
    navy: { section: 'bg-rotary-navy', dark: true },
    slate: { section: 'bg-[#212C3F]', dark: true },
};
export const isDarkBackground = (bg: string) => Boolean(BACKGROUND_CLASS[bg]?.dark);

export const slugify = (v: string) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
/** La dirección de una página con tramos (v4.1437): `soluciones/distritos`. Espejo de `slugifyPath`. */
export const slugifyPath = (v: string) => String(v ?? '').split('/').map(slugify).filter(Boolean).slice(0, 3).join('/').slice(0, 80).replace(/[-/]+$/, '');
/** Mientras se escribe, una «/» final se conserva para poder seguir con el siguiente tramo. */
export const slugifyPathTyping = (v: string) => { const out = slugifyPath(v); return /\/\s*$/.test(v) && out && out.split('/').length < 3 ? `${out}/` : out; };

/** Lo que el editor avisa antes de ir al servidor (el servidor repite y amplía la validación). */
export const validateSiteLight = (site: Site): { pageId: string; blockId: string | null; message: string }[] => {
    const out: { pageId: string; blockId: string | null; message: string }[] = [];
    for (const p of site.pages) {
        if (!p.blocks.length && p.enabled) out.push({ pageId: p.id, blockId: null, message: `La página «${p.title}» necesita al menos un contenedor.` });
        const singles: Record<string, number> = {};
        for (const b of p.blocks) {
            if (BLOCK_TYPES[b.type]?.single) { singles[b.type] = (singles[b.type] || 0) + 1; if (singles[b.type] > 1) out.push({ pageId: p.id, blockId: b.id, message: `Sólo puede haber un contenedor «${BLOCK_TYPES[b.type].label}» por página.` }); }
            if (b.type === 'hero' && !String(b.content?.title || '').trim()) out.push({ pageId: p.id, blockId: b.id, message: 'La portada necesita un título.' });
            const imgs = [b.content?.image, ...(Array.isArray(b.content?.items) ? b.content.items.map((x: any) => x?.image) : [])].filter(Boolean);
            if (imgs.some((i: any) => i.url && !String(i.alt || '').trim())) out.push({ pageId: p.id, blockId: b.id, message: 'Cada imagen necesita texto alternativo (accesibilidad).' });
        }
    }
    return out;
};
