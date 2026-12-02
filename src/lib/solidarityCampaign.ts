// ════════════════════════════════════════════════════════════════════════════
// «Rotario ayuda a Rotario» — el CRITERIO de la landing (v4.1387)
//
// La campaña solidaria del Distrito 4281. Este archivo es PURO: contenido de
// fábrica, a qué sitio pertenece la página, en qué fase está la campaña y cómo
// se mezclan los textos guardados con los de fábrica. La página pública y el
// editor del panel leen de acá; el servidor tiene su espejo mínimo en
// `server/lib/solidarityCampaign.js` (sitio, publicación y tarjeta social).
//
// DÓNDE VIVE EL CONTENIDO: en el CMS de siempre (`ContentSection`, la misma
// tabla que lee La Fundación Rotaria con `useCMSContent`), página
// `rotario-ayuda-a-rotario`, una fila por bloque. Lo que no está guardado se
// pinta con lo de fábrica.
//
// ⚠️ TRES COSAS QUE NO SE DECIDEN SOLAS:
//   1. La página nace en BORRADOR: sólo la ve quien tiene sesión en el panel.
//      Publicarla es una decisión de la administración distrital.
//   2. Los datos bancarios nacen SIN VALIDAR: no se pintan hasta que alguien
//      marca «validados» en el panel.
//   3. No hay cifras de recaudo, beneficiarios ni resultados de fábrica: el
//      bloque de resultado sólo aparece con lo que la administración escriba.
// ════════════════════════════════════════════════════════════════════════════

export const SOLIDARITY_PAGE = 'rotario-ayuda-a-rotario';
export const SOLIDARITY_PATH = '/rotario-ayuda-a-rotario';
export const SOLIDARITY_DISTRICT = '4281';

export type Publicacion = 'borrador' | 'publicada';
export type Fase = 'activa' | 'cerrada' | 'finalizada';

export interface Indicador { valor: string; etiqueta: string }
export interface Tarjeta { titulo: string; texto: string }
export interface Pregunta { pregunta: string; respuesta: string }
export interface Documento { titulo: string; descripcion: string; url: string }

export interface SolidarityContent {
    estado: {
        publicacion: Publicacion;
        /** `auto` deriva la fase de la fecha límite; lo demás la fija a mano. */
        fase: 'auto' | Fase;
        cierreTitulo: string;
        cierreTexto: string;
        resultadoTitulo: string;
        resultadoTexto: string;
        informeUrl: string;
    };
    hero: {
        etiqueta: string; titulo: string; descripcion: string;
        ctaPrincipal: string; ctaSecundario: string;
        /** v4.1397 — Si tiene un enlace https (p. ej. un PDF), «Conoce la iniciativa» lo abre en una pestaña nueva. */
        ctaSecundarioUrl: string;
        logo: string; imagen: string; imagenAlt: string;
        /** v4.1390 — Video bajo el título: YouTube, Vimeo o archivo de la Biblioteca. */
        video: string; videoPortada: string; videoTitulo: string;
        /** `ambiente`: siempre andando, sin sonido y sin controles (como Club Platform). */
        videoModo: string;
        /** v4.1394 — `activado` (de fábrica): el video suena; `silencio`: arranca sin sonido. */
        videoSonido: string;
    };
    datos: { items: Indicador[] };
    causa: {
        etiqueta: string; titulo: string; parrafos: string;
        frase: string; imagen: string; imagenAlt: string;
    };
    proposito: { etiqueta: string; titulo: string; items: Tarjeta[] };
    participar: {
        etiqueta: string; titulo: string; descripcion: string;
        monto: string; montoEtiqueta: string; nota: string;
        pasos: Tarjeta[]; cta: string;
    };
    reconocimiento: {
        etiqueta: string; titulo: string; descripcion: string;
        items: Tarjeta[]; seleccion: string; nota: string;
        imagen: string; imagenAlt: string;
    };
    fechas: {
        titulo: string;
        /** AAAA-MM-DD, hora de Bogotá. De acá salen la fase y el contador. */
        limite: string;
        items: Tarjeta[];
    };
    clubes: { etiqueta: string; titulo: string; descripcion: string; roles: Tarjeta[]; aclaracion: string };
    banco: {
        validado: boolean;
        entidad: string; tipo: string; numero: string; titular: string; nit: string;
    };
    faq: { titulo: string; items: Pregunta[] };
    documentos: { titulo: string; items: Documento[] };
    cierre: {
        titulo: string; descripcion: string; frase: string;
        ctaPrincipal: string; ctaSecundario: string;
        lema: string; firma: string;
    };
    seo: { titulo: string; descripcion: string; ogTitulo: string; ogDescripcion: string; imagen: string };
}

/** La tarjeta social de fábrica: tipográfica, sin fotos ni logotipos ajenos. */
export const SOLIDARITY_OG_IMAGE = '/images/rotario-ayuda-a-rotario-og.jpg';

export const SOLIDARITY_DEFAULTS: SolidarityContent = {
    estado: {
        publicacion: 'borrador',
        fase: 'auto',
        cierreTitulo: 'Gracias por sumarte a esta causa',
        cierreTexto: 'El plazo para reportar los aportes solidarios ha finalizado. Gracias a cada socio y a cada club que respondió al llamado de nuestra familia rotaria. La selección del benefactor que recibirá el reconocimiento se realizará el 19 de diciembre de 2026.',
        resultadoTitulo: '',
        resultadoTexto: '',
        informeUrl: '',
    },
    hero: {
        etiqueta: 'CAMPAÑA SOLIDARIA · ROTARY DISTRITO 4281',
        titulo: 'Hoy, quienes siempre ayudan, necesitan de nosotros.',
        descripcion: 'Unamos nuestra fuerza como familia rotaria para apoyar a nuestros compañeros afectados por el terremoto del pasado 10 de agosto, contribuyendo a la recuperación de sus negocios y al mejoramiento de sus condiciones de vida.',
        ctaPrincipal: 'Súmate a la campaña',
        ctaSecundario: 'Conoce la iniciativa',
        ctaSecundarioUrl: '',
        logo: '',
        imagen: '',
        imagenAlt: '',
        video: '',
        videoPortada: '',
        videoTitulo: '',
        videoModo: 'reproductor',
        videoSonido: 'activado',
    },
    datos: {
        items: [
            { valor: '$50.000 COP', etiqueta: 'Aporte solidario sugerido' },
            { valor: '16 de diciembre', etiqueta: 'Fecha límite de reporte de aportes' },
            { valor: '19 de diciembre', etiqueta: 'Selección del benefactor' },
            { valor: 'Villavicencio 2027', etiqueta: 'Reconocimiento a la solidaridad' },
        ],
    },
    causa: {
        etiqueta: 'NUESTRA CAUSA',
        titulo: 'Ayudar a quienes ayudan es multiplicar nuestra acción rotaria.',
        parrafos: [
            'El pasado 10 de agosto, varios de nuestros compañeros rotarios se vieron afectados por el terremoto que sacudió nuestro país.',
            'Algunos sufrieron importantes pérdidas y hoy necesitan de nuestro respaldo para recuperar sus negocios y mejorar sus condiciones de vida.',
            'Rotario ayuda a Rotario es una iniciativa solidaria de Rotary Distrito 4281 que busca movilizar a nuestra comunidad y demostrar que la vocación de servicio también comienza entre nosotros.',
            'Quienes tantas veces han tendido la mano a los demás también merecen sentir el respaldo de su familia rotaria.',
        ].join('\n\n'),
        frase: 'Cada aporte es una manera de decirles a nuestros compañeros que no están solos.',
        imagen: '',
        imagenAlt: '',
    },
    proposito: {
        etiqueta: 'SOLIDARIDAD EN ACCIÓN',
        titulo: 'Juntos podemos ayudarles a salir adelante.',
        items: [
            { titulo: 'Recuperación económica', texto: 'Contribuir a la recuperación de los negocios y actividades económicas de nuestros compañeros afectados.' },
            { titulo: 'Bienestar y calidad de vida', texto: 'Apoyar el mejoramiento de las condiciones de vida de quienes sufrieron las consecuencias del terremoto.' },
            { titulo: 'Fraternidad rotaria', texto: 'Fortalecer los vínculos de solidaridad, amistad y servicio entre los miembros de nuestro distrito.' },
        ],
    },
    participar: {
        etiqueta: 'SÚMATE A ESTA CAUSA',
        titulo: 'Tu solidaridad puede marcar la diferencia.',
        descripcion: 'Con un aporte solidario de $50.000 COP puedes contribuir a la recuperación de nuestros compañeros rotarios. Invitamos a cada socio activo del Distrito 4281 a realizar al menos un aporte.',
        monto: '$50.000 COP',
        montoEtiqueta: 'Aporte solidario sugerido por socio',
        nota: 'Quienes deseen contribuir con un valor superior podrán realizar aportes adicionales en múltiplos de $50.000.',
        pasos: [
            { titulo: 'Contacta a tu club', texto: 'Comunícate con el presidente, secretario o tesorero de tu club rotario para conocer los detalles de la campaña.' },
            { titulo: 'Realiza tu aporte', texto: 'Entrega tu aporte solidario al tesorero de tu club, quien apoyará el proceso de recaudo.' },
            { titulo: 'Validación del aporte', texto: 'El club realizará el reporte correspondiente para validar tu aporte y activar los códigos de control preasignados.' },
            { titulo: 'Multiplica nuestra acción rotaria', texto: 'Con tu participación estarás contribuyendo a la recuperación y bienestar de nuestros compañeros.' },
        ],
        cta: 'Consulta el procedimiento con tu club.',
    },
    reconocimiento: {
        etiqueta: 'UN GESTO DE GRATITUD',
        titulo: 'Un reconocimiento a quienes se suman a esta causa.',
        descripcion: 'Como muestra de gratitud, entre los benefactores de la campaña se realizará una selección aleatoria para entregar un reconocimiento especial relacionado con nuestra XIII Conferencia Rotaria del Distrito 4281.',
        items: [
            { titulo: 'Inscripción doble', texto: 'Dos cupos de inscripción a la XIII Conferencia Rotaria del Distrito 4281, Villavicencio, mayo de 2027.' },
            { titulo: 'Alojamiento para dos personas', texto: 'Tres días y dos noches en habitación doble en el Hotel Estelar Villavicencio, hotel sede de la conferencia.' },
        ],
        seleccion: '19 de diciembre de 2026',
        nota: 'La selección se realizará tomando como referencia la Lotería de Boyacá.',
        imagen: '',
        imagenAlt: '',
    },
    fechas: {
        titulo: 'Fechas importantes',
        limite: '2026-12-16',
        items: [
            { titulo: '16 de noviembre de 2026', texto: 'Semana de envío de los listados de códigos de control a los clubes rotarios.' },
            { titulo: '16 de diciembre de 2026', texto: 'Fecha límite para el reporte de aportes solidarios.' },
            { titulo: '19 de diciembre de 2026', texto: 'Selección del benefactor que recibirá el reconocimiento.' },
            { titulo: 'Mayo de 2027', texto: 'XIII Conferencia Rotaria del Distrito 4281 en Villavicencio.' },
        ],
    },
    clubes: {
        etiqueta: 'GESTIÓN DE LA CAMPAÑA',
        titulo: 'El compromiso de nuestros clubes hace posible esta iniciativa.',
        descripcion: 'Los presidentes, secretarios y tesoreros de los clubes rotarios desempeñan un papel fundamental en la socialización de la campaña, el recaudo y la validación de los aportes solidarios.',
        roles: [
            { titulo: 'Presidentes', texto: 'Socializar la iniciativa y motivar la participación de los socios activos.' },
            { titulo: 'Secretarios', texto: 'Consultar y gestionar los listados de códigos de control preasignados a los socios del club.' },
            { titulo: 'Tesoreros', texto: 'Apoyar el recaudo, realizar las consignaciones y reportar los aportes para su correspondiente validación.' },
        ],
        aclaracion: 'Los aportes deben ser gestionados a través de los tesoreros de los clubes.',
    },
    banco: {
        validado: false,
        entidad: 'Banco de Occidente',
        tipo: 'Cuenta de ahorros',
        numero: '019848365',
        titular: 'Colrotarios',
        nit: '805.007.478-9',
    },
    faq: {
        titulo: 'Preguntas frecuentes',
        items: [
            { pregunta: '¿Cuál es el valor del aporte solidario?', respuesta: 'El valor sugerido es de $50.000 COP por socio activo.' },
            { pregunta: '¿Puedo realizar un aporte superior?', respuesta: 'Sí. Los aportes adicionales podrán realizarse en múltiplos de $50.000.' },
            { pregunta: '¿A través de quién debo realizar mi aporte?', respuesta: 'A través del tesorero de tu club rotario, quien apoyará el recaudo y reporte correspondiente.' },
            { pregunta: '¿A qué cuenta se deben consignar los aportes y cómo se reporta el pago?', respuesta: 'El Tesorero de cada club rotario apoyará con el recaudo de los aportes y los consignará en la siguiente cuenta:\n• Banco de Occidente, cuenta: Ahorros 019848365. Titular: Colrotarios. NIT: 805.007.478-9\n\nUna vez realizada la consignación, se debe enviar un correo a finanzas@colrotarios.org (con copia a secretaria4281.2627@gmail.com) indicando el valor depositado, copia de la consignación y los nombres de las personas asociadas a la donación.' },
            { pregunta: '¿Cómo funcionan los códigos de control?', respuesta: 'Cada socio activo cuenta con dos códigos preasignados, que serán activados una vez se valide su aporte solidario.' },
            { pregunta: '¿Qué sucede si deseo realizar aportes adicionales?', respuesta: 'El tesorero del club reportará los aportes adicionales para que se asignen los códigos de control correspondientes.' },
            { pregunta: '¿Hasta cuándo puedo participar?', respuesta: 'La fecha límite para el reporte de aportes es el 16 de diciembre de 2026.' },
            { pregunta: '¿Cuándo se realizará la selección del benefactor?', respuesta: 'El 19 de diciembre de 2026, tomando como referencia la Lotería de Boyacá.' },
            { pregunta: '¿Qué sucede si ya estoy inscrito en la conferencia?', respuesta: 'Si el socio seleccionado ya se encuentra inscrito, podrá ceder el reconocimiento únicamente a otro socio o invitado que aún no esté inscrito.' },
            { pregunta: '¿Puedo solicitar el reconocimiento en dinero?', respuesta: 'No. El reconocimiento no es canjeable por dinero en efectivo ni aplica como reembolso o reemplazo de una inscripción previamente adquirida.' },
        ],
    },
    documentos: {
        titulo: 'Conoce todos los detalles de la campaña.',
        // Vacío a propósito: un botón de descarga sólo existe con un archivo
        // REAL publicado desde el panel. Nada de enlaces de relleno.
        items: [],
    },
    cierre: {
        titulo: 'Somos compañeros de servicio. Somos una familia.',
        descripcion: 'Quienes tantas veces han tendido la mano a los demás también merecen sentir nuestro respaldo. Hoy tenemos la oportunidad de demostrar la fuerza de nuestra unión y convertir nuestra solidaridad en acciones que generen un impacto duradero.',
        frase: 'Ayudar a quienes ayudan es multiplicar nuestra acción rotaria.',
        ctaPrincipal: 'Escríbenos para más información',
        ctaSecundario: 'Comparte esta iniciativa',
        lema: '¡Dar de Sí antes de Pensar en Sí!',
        firma: 'Gobernación 2026–2027 del Distrito 4281 de Rotary International, genera un impacto duradero.',
    },
    seo: {
        titulo: 'Rotario ayuda a Rotario | Rotary Distrito 4281',
        descripcion: 'Súmate a Rotario ayuda a Rotario, una campaña solidaria del Distrito 4281 para apoyar a nuestros compañeros rotarios afectados por el terremoto del 10 de agosto.',
        ogTitulo: 'Rotario ayuda a Rotario — Hoy, quienes siempre ayudan, necesitan de nosotros.',
        ogDescripcion: 'Con tu aporte solidario puedes contribuir a la recuperación de nuestros compañeros. Únete a esta iniciativa de Rotary Distrito 4281.',
        imagen: '',
    },
};

export type SectionKey = keyof SolidarityContent;

/** Textos de fábrica anteriores que se reemplazan al leer (sección, campo, texto viejo). */
// Las preguntas de fábrica hasta v4.1421, en su orden.
const LEGACY_FAQ_V4_1421 = [
    '¿Cuál es el valor del aporte solidario?',
    '¿Puedo realizar un aporte superior?',
    '¿A través de quién debo realizar mi aporte?',
    '¿Cómo funcionan los códigos de control?',
    '¿Qué sucede si deseo realizar aportes adicionales?',
    '¿Hasta cuándo puedo participar?',
    '¿Cuándo se realizará la selección del benefactor?',
    '¿Qué sucede si ya estoy inscrito en la conferencia?',
    '¿Puedo solicitar el reconocimiento en dinero?',
];

const LEGACY_DEFAULTS: [SectionKey, string, string][] = [
    ['cierre', 'ctaPrincipal', 'Súmate a la campaña'],
    ['cierre', 'firma', 'Rotary Distrito 4281\nGobernación 2026–2027\nCreate Lasting Impact — Genera un impacto duradero.'],
];
export const SECTION_KEYS = Object.keys(SOLIDARITY_DEFAULTS) as SectionKey[];

/**
 * Lo guardado sobre lo de fábrica, bloque por bloque.
 *
 * Un campo ausente cae en el de fábrica; uno guardado VACÍO se respeta (el
 * administrador pudo borrar una frase a propósito). Las listas se toman
 * enteras: mezclar una lista editada con la de fábrica haría reaparecer la
 * pregunta que alguien acaba de quitar.
 */
export function mergeSolidarityContent(sections: Record<string, any> | null | undefined): SolidarityContent {
    const out: any = {};
    for (const key of SECTION_KEYS) {
        const base: any = SOLIDARITY_DEFAULTS[key];
        const saved = sections?.[key];
        const merged: any = { ...base };
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
            for (const field of Object.keys(base)) {
                const value = saved[field];
                if (value === undefined || value === null) continue;
                if (Array.isArray(base[field])) {
                    if (Array.isArray(value)) merged[field] = value;
                } else if (typeof base[field] === 'boolean') {
                    merged[field] = value === true || value === 'true';
                } else if (typeof value === 'string') {
                    merged[field] = value;
                }
            }
        }
        out[key] = merged;
    }
    // v4.1396 — Textos de fábrica que cambiaron: si lo guardado es EXACTAMENTE el
    // texto de fábrica anterior, se toma el nuevo. Lo que alguien escribió a mano
    // se respeta.
    for (const [section, field, previous] of LEGACY_DEFAULTS) {
        const block: any = out[section];
        if (block && String(block[field] ?? '').trim() === previous) block[field] = (SOLIDARITY_DEFAULTS as any)[section][field];
    }
    // v4.1422 — La pregunta de la cuenta y el reporte del pago. Si las preguntas
    // guardadas son EXACTAMENTE las nueve de fábrica anteriores, se toma la lista
    // nueva; una lista editada a mano se respeta (la pregunta se agrega desde el editor).
    const savedFaq = (out.faq?.items || []).map((q: any) => String(q?.pregunta || '').trim());
    if (savedFaq.length === LEGACY_FAQ_V4_1421.length && savedFaq.every((q: string, i: number) => q === LEGACY_FAQ_V4_1421[i])) {
        out.faq.items = SOLIDARITY_DEFAULTS.faq.items.map(q => ({ ...q }));
    }
    if (out.estado.publicacion !== 'publicada') out.estado.publicacion = 'borrador';
    if (!['auto', 'activa', 'cerrada', 'finalizada'].includes(out.estado.fase)) out.estado.fase = 'auto';
    return out as SolidarityContent;
}

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();

/**
 * ¿Este sitio es el del Distrito 4281?
 *
 * La página es EXCLUSIVA de ese sitio: en cualquier otro la ruta responde
 * «no existe». Mismo criterio que usa el panel para reconocerlo
 * (`submissionInbox.ts`): el dominio o subdominio `rotary4281`, o un sitio de
 * tipo distrito que se declara 4281.
 */
export function isSolidarityCampaignSite(club: any, hostname = ''): boolean {
    const host = norm(hostname);
    const sub = norm(club?.subdomain);
    const domain = norm(club?.domain);
    if (host.includes('rotary4281') || sub.includes('rotary4281') || domain.includes('rotary4281')) return true;
    if (sub === 'd4281' || sub === 'distrito-4281') return true;
    const type = norm(club?.type);
    const esDistrito = type === 'district' || type === 'distrito rotario' || type === 'distrito';
    if (!esDistrito) return false;
    const numeros = norm(club?.district).split(/[^0-9]+/).filter(Boolean);
    return numeros.includes(SOLIDARITY_DISTRICT) || /\b4281\b/.test(norm(club?.name));
}

/** La fecha de HOY en Bogotá, como AAAA-MM-DD. */
export function bogotaToday(now: Date = new Date()): string {
    // `en-CA` escribe AAAA-MM-DD; la zona la pone Intl, no una resta de horas.
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
}

const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * Días que faltan para la fecha límite, contados por FECHAS de Bogotá.
 *
 * ⚠️ No hay hora de cierre confirmada, así que no se cuenta en horas ni
 * minutos: el día límite ENTERO cuenta como abierto (devuelve 0 = «hoy es el
 * último día») y el plazo vence al empezar el día siguiente (negativo).
 * `null` si la fecha guardada no es una fecha.
 */
export function daysUntilDeadline(limite: string, now: Date = new Date()): number | null {
    if (!isIsoDate(limite)) return null;
    const hoy = Date.parse(`${bogotaToday(now)}T00:00:00Z`);
    const fin = Date.parse(`${limite}T00:00:00Z`);
    if (Number.isNaN(hoy) || Number.isNaN(fin)) return null;
    return Math.round((fin - hoy) / 86400000);
}

/**
 * La fase efectiva. Se DERIVA al leer, sin cron: `auto` pasa de activa a
 * cerrada cuando vence la fecha límite. «Finalizada» nunca llega sola: publicar
 * un resultado es una decisión de la administración.
 */
export function solidarityPhase(content: SolidarityContent, now: Date = new Date()): Fase {
    const fijada = content.estado.fase;
    if (fijada !== 'auto') return fijada;
    const dias = daysUntilDeadline(content.fechas.limite, now);
    return dias !== null && dias < 0 ? 'cerrada' : 'activa';
}

/** El texto del contador. Vacío si no hay nada honesto que decir. */
export function countdownLabel(dias: number | null): string {
    if (dias === null || dias < 0) return '';
    if (dias === 0) return 'Hoy es el último día para reportar aportes';
    if (dias === 1) return 'Falta 1 día para el cierre del reporte de aportes';
    return `Faltan ${dias} días para el cierre del reporte de aportes`;
}

// ── Analítica ────────────────────────────────────────────────────────────────
// Los eventos van a la analítica que el sitio ya tiene (GA4 por `gtag`). Sin
// analítica configurada no pasa nada: medir nunca rompe la página.
//
// ⚠️ Ninguno de estos eventos es un aporte confirmado: el recaudo ocurre en los
// clubes y acá no hay integración con su validación. No marcar ninguno como
// conversión de aporte.

export type SolidarityEvent =
    | 'solidarity_campaign_view'
    | 'solidarity_campaign_cta_click'
    | 'solidarity_campaign_participation_view'
    | 'solidarity_campaign_document_download'
    | 'solidarity_campaign_share'
    | 'solidarity_campaign_bank_copy'
    | 'solidarity_campaign_faq_open'
    | 'solidarity_campaign_contact_submit';

/** Los `utm_*` de la visita, para saber de qué canal vino cada evento. */
export function readUtm(search: string): Record<string, string> {
    const out: Record<string, string> = {};
    const params = new URLSearchParams(search || '');
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
        const value = (params.get(key) || '').trim().slice(0, 100);
        if (value) out[key] = value;
    }
    return out;
}

export function trackSolidarity(event: SolidarityEvent, params: Record<string, unknown> = {}): void {
    try {
        const w = window as any;
        if (typeof w.gtag !== 'function') return;
        w.gtag('event', event, { campaign_page: SOLIDARITY_PAGE, ...readUtm(window.location.search), ...params });
    } catch { /* medir nunca rompe la página */ }
}

// v4.1403: la dirección pública SIEMPRE en el dominio propio del Distrito.
// Una ruta relativa, abierta desde app.clubplatform.org, llevaba allá.
export const SOLIDARITY_PUBLIC_DOMAIN = 'www.rotary4281.org';

/** La dirección pública de la página, en el dominio propio del Distrito. */
export const solidarityPublicUrl = (club?: { domain?: string | null } | null) => {
    const raw = String(club?.domain || '').trim().toLowerCase()
        .replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const host = raw.includes('rotary4281') ? (raw.startsWith('www.') ? raw : `www.${raw}`) : SOLIDARITY_PUBLIC_DOMAIN;
    return `https://${host}${SOLIDARITY_PATH}`;
};
