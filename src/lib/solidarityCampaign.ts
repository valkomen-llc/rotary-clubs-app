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
/**
 * v4.1453 — Un hito de la línea de tiempo. `fecha` (opcional) es AAAA-MM-DD o
 * AAAA-MM, o `{fecha_limite}`; de ahí sale si está cumplido, en curso o
 * próximo. Sin `fecha` el hito es «Por confirmar» y nunca aparece cumplido.
 */
export interface Hito extends Tarjeta { fecha?: string }

export interface SolidarityContent {
    estado: {
        /** v4.1453 — Revisión del contenido guardado (ver `CONTENT_REVISION`). */
        revision: string;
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
    /** v4.1453 — Aviso destacado de la ampliación del plazo, después de la portada. */
    aviso: {
        visible: boolean;
        etiqueta: string; titulo: string; descripcion: string;
        destacado: string; fechaDestacada: string; frase: string; cta: string;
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
        items: Tarjeta[];
        /** Vacío = sin fecha confirmada: la página muestra «Próximamente». */
        seleccion: string; nota: string;
        imagen: string; imagenAlt: string;
    };
    fechas: {
        titulo: string;
        /** AAAA-MM-DD, hora de Bogotá. De acá salen la fase y el contador. */
        limite: string;
        items: Hito[];
    };
    clubes: {
        etiqueta: string; titulo: string; descripcion: string; roles: Tarjeta[]; aclaracion: string;
        /** v4.1453 — Distribución, activación y validez de los códigos de control. */
        codigosTitulo: string; codigos: Tarjeta[];
    };
    banco: {
        validado: boolean;
        entidad: string; tipo: string; numero: string; titular: string; nit: string;
    };
    /** v4.1453 — Cómo reporta el tesorero los aportes (después de los datos bancarios). */
    reporte: {
        titulo: string; descripcion: string;
        /** Un requisito por línea. */
        requisitos: string;
        correosTitulo: string;
        /** Un correo por línea. */
        correos: string;
        asunto: string;
    };
    faq: { titulo: string; items: Pregunta[] };
    documentos: {
        titulo: string; items: Documento[];
        /** v4.1453 — Documentos retirados del público (fechas anteriores a la ampliación). Nunca se pintan. */
        retirados: Documento[];
    };
    cierre: {
        titulo: string; descripcion: string; frase: string;
        ctaPrincipal: string; ctaSecundario: string;
        lema: string; firma: string;
    };
    seo: { titulo: string; descripcion: string; ogTitulo: string; ogDescripcion: string; imagen: string };
}

/**
 * v4.1453 — La fecha límite de reporte (ampliada por la administración
 * distrital). Es la de FÁBRICA; la que manda es `fechas.limite`, editable en
 * el panel. Todo texto que diga `{fecha_limite}` se pinta con ella.
 */
export const SOLIDARITY_DEADLINE = '2026-12-23';
/** v4.1454 — Fecha de selección del benefactor confirmada (presentación oficial). */
export const SOLIDARITY_SELECTION = '26 de diciembre de 2026';
export const DEADLINE_TOKEN = '{fecha_limite}';
/** Los correos autorizados para el reporte de los tesoreros. */
export const REPORT_EMAILS = ['secretaria4281.2627@gmail.com', 'finanzas@colrotarios.org', 'caarango@comercializaresp.com'];
/** v4.1453 — Revisión del contenido: lo guardado antes de ella se actualiza al leer (`applyDeadlineExtension`). */
export const CONTENT_REVISION = 3;

/** La tarjeta social de fábrica: tipográfica, sin fotos ni logotipos ajenos. */
export const SOLIDARITY_OG_IMAGE = '/images/rotario-ayuda-a-rotario-og.jpg';

export const SOLIDARITY_DEFAULTS: SolidarityContent = {
    estado: {
        revision: '3',
        publicacion: 'borrador',
        fase: 'auto',
        cierreTitulo: 'Gracias por sumarte a esta causa',
        cierreTexto: 'El plazo para reportar los aportes solidarios ha finalizado. Gracias a cada socio y a cada club que respondió al llamado de nuestra familia rotaria. La selección del benefactor que recibirá el reconocimiento se realizará el 26 de diciembre de 2026, tomando como referencia la Lotería de Boyacá.',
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
    aviso: {
        visible: true,
        etiqueta: 'AMPLIAMOS EL PLAZO',
        titulo: 'Tenemos más tiempo para ayudar.',
        descripcion: 'Atendiendo la solicitud de algunos clubes rotarios, extendemos el plazo de nuestra campaña Rotario ayuda a Rotario para incrementar los aportes solidarios y brindar mayores oportunidades de participación.',
        destacado: 'Nueva fecha límite de reporte',
        fechaDestacada: DEADLINE_TOKEN,
        frase: '¡Sigamos multiplicando nuestra acción rotaria!',
        cta: 'Súmate a la campaña',
    },
    datos: {
        items: [
            { valor: '$50.000 COP', etiqueta: 'Aporte solidario sugerido' },
            { valor: DEADLINE_TOKEN, etiqueta: 'Fecha límite de reporte de aportes' },
            { valor: '26 de diciembre', etiqueta: 'Selección del benefactor' },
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
        nota: 'Quienes deseen realizar un aporte mayor podrán hacerlo en múltiplos de $50.000. Con el reporte enviado por el tesorero del club se asignarán y activarán los códigos de control correspondientes a los aportes adicionales.',
        pasos: [
            { titulo: 'Contacta a tu club', texto: 'Comunícate con el presidente, secretario o tesorero de tu club rotario para conocer los detalles de la campaña y los códigos de control asignados.' },
            { titulo: 'Realiza tu aporte solidario', texto: 'Realiza tu aporte de $50.000 a través del tesorero de tu club rotario. Quienes deseen realizar un aporte superior podrán hacerlo en múltiplos de $50.000.' },
            { titulo: 'Reporte y validación del aporte', texto: 'El tesorero de cada club apoyará el recaudo, realizará la consignación correspondiente y enviará el soporte junto con los nombres de los aportantes a los correos autorizados.' },
            { titulo: 'Activación de códigos', texto: 'Una vez validado el reporte, se activarán los códigos de control correspondientes al aporte solidario.' },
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
        // v4.1454 — Confirmada en la presentación oficial. Vacío = «Próximamente».
        seleccion: SOLIDARITY_SELECTION,
        nota: 'La selección para la entrega del reconocimiento simbólico se realizará tomando como referencia la Lotería de Boyacá.',
        imagen: '',
        imagenAlt: '',
    },
    fechas: {
        titulo: 'Fechas importantes',
        // v4.1453 — Plazo ampliado por la administración distrital. ÚNICA fuente de
        // la fecha de cierre: el contador, la fase y cada `{fecha_limite}` salen de acá.
        limite: SOLIDARITY_DEADLINE,
        items: [
            { titulo: '22 de noviembre de 2026', fecha: '2026-11-22', texto: 'Envío de códigos de control: distribución de los códigos asignados a los socios mediante comunicación dirigida a presidentes, secretarios y tesoreros.' },
            { titulo: DEADLINE_TOKEN, fecha: DEADLINE_TOKEN, texto: 'Cierre de aportes solidarios: nueva fecha límite para el reporte de los aportes realizados por los clubes rotarios.' },
            { titulo: SOLIDARITY_SELECTION, fecha: '2026-12-26', texto: 'Selección del benefactor: selección aleatoria para la entrega del reconocimiento simbólico de agradecimiento.' },
            { titulo: 'Mayo de 2027', fecha: '2027-05', texto: 'XIII Conferencia Rotaria: realización de la Conferencia Distrital en Villavicencio.' },
        ],
    },
    clubes: {
        etiqueta: 'GESTIÓN DE LA CAMPAÑA',
        titulo: 'El compromiso de nuestros clubes hace posible esta iniciativa.',
        descripcion: 'Los presidentes, secretarios y tesoreros de los clubes rotarios desempeñan un papel fundamental en la socialización de la campaña, el recaudo y la validación de los aportes solidarios.',
        roles: [
            { titulo: 'Presidentes', texto: `Socializar la campaña con los miembros de sus clubes, motivar la participación y promover la realización de aportes solidarios antes del ${DEADLINE_TOKEN}.` },
            { titulo: 'Secretarios', texto: 'Consultar la comunicación enviada el 22 de noviembre de 2026 y apoyar la gestión de los códigos de control asignados a los socios del club. En caso de no encontrar el mensaje, verificar la bandeja de correo no deseado.' },
            { titulo: 'Tesoreros', texto: 'Apoyar el recaudo de los aportes solidarios, realizar las consignaciones correspondientes y reportar los soportes junto con los nombres de los aportantes para facilitar la validación y activación de los códigos de control.' },
        ],
        aclaracion: 'Los aportes deben ser gestionados a través de los tesoreros de los clubes.',
        codigosTitulo: 'Códigos de control',
        // Sin cantidad de códigos por socio: la presentación V3 no la especifica.
        codigos: [
            { titulo: 'Distribución de códigos', texto: 'El 22 de noviembre de 2026, los presidentes, secretarios y tesoreros de cada club recibieron los códigos de control asignados a los socios de su club. Si no encuentras esta comunicación, revisa la bandeja de correo no deseado (Spam): el correo llegó desde secretaria4281.' },
            { titulo: 'Activación de códigos', texto: 'Una vez validado el aporte solidario, los códigos del socio quedarán activos para la selección aleatoria de agradecimiento.' },
            { titulo: 'Criterio de validez', texto: 'Los códigos preasignados que no cuenten con un aporte confirmado antes del cierre de la campaña no serán considerados en el proceso de selección.' },
        ],
    },
    banco: {
        validado: false,
        entidad: 'Banco de Occidente',
        tipo: 'Cuenta de ahorros',
        numero: '019848365',
        titular: 'Colrotarios',
        nit: '805.007.478-9',
    },
    reporte: {
        titulo: 'Reporta los aportes de tu club',
        descripcion: 'Para facilitar la validación de los aportes y la activación de los códigos de control, el tesorero de cada club deberá enviar la siguiente información:',
        requisitos: 'Soporte de la consignación realizada.\nNombre de los aportantes.',
        correosTitulo: 'Enviar la información a los siguientes correos electrónicos:',
        correos: REPORT_EMAILS.join('\n'),
        asunto: 'Reporte de aportes solidarios — Rotario ayuda a Rotario',
    },
    faq: {
        titulo: 'Preguntas frecuentes',
        items: [
            { pregunta: '¿Cuál es el valor del aporte solidario?', respuesta: 'El valor mínimo sugerido es de $50.000 COP. Se espera al menos un aporte por cada socio activo del Distrito 4281.' },
            { pregunta: '¿Puedo realizar aportes superiores a $50.000?', respuesta: 'Sí. Los aportes adicionales podrán realizarse en múltiplos de $50.000.' },
            { pregunta: '¿Hasta cuándo puedo realizar mi aporte solidario?', respuesta: `La fecha límite para el reporte de los aportes solidarios es el ${DEADLINE_TOKEN}. El plazo fue ampliado atendiendo la solicitud de algunos clubes rotarios para incrementar los aportes a esta causa.` },
            { pregunta: '¿A través de quién debo realizar mi aporte?', respuesta: 'A través del tesorero de tu club rotario, quien apoyará el recaudo y reporte correspondiente.' },
            { pregunta: '¿A qué cuenta se deben consignar los aportes?', respuesta: 'El tesorero de cada club rotario apoyará el recaudo de los aportes y los consignará en la siguiente cuenta:\n• Banco de Occidente, cuenta de ahorros 019848365. Titular: Colrotarios. NIT: 805.007.478-9' },
            { pregunta: '¿Cómo debe reportar los aportes el tesorero de mi club?', respuesta: `El tesorero deberá enviar el soporte de la consignación y los nombres de los aportantes a los siguientes correos:\n${REPORT_EMAILS.map(e => `• ${e}`).join('\n')}` },
            { pregunta: '¿Quiénes recibieron los códigos de control?', respuesta: 'El 22 de noviembre de 2026, los presidentes, secretarios y tesoreros de cada club recibieron los códigos asignados a sus socios.' },
            { pregunta: '¿Qué debo hacer si mi club no encuentra la comunicación con los códigos?', respuesta: 'Se recomienda revisar la bandeja de correo no deseado (Spam). La comunicación llegó desde el correo de secretaria4281 (Secretaría Distrital).' },
            { pregunta: '¿Cómo se activan los códigos de control?', respuesta: 'Una vez validado el aporte solidario, se activarán los códigos correspondientes para la selección aleatoria de agradecimiento.' },
            { pregunta: '¿Cómo se asignan los códigos de los aportes adicionales?', respuesta: 'Con el reporte enviado se asignarán y activarán los códigos de control correspondientes.' },
            { pregunta: '¿Qué sucede con los códigos que no tienen un aporte confirmado?', respuesta: 'Los códigos preasignados que no cuenten con un aporte confirmado antes del cierre de la campaña no serán considerados en el proceso de selección.' },
            { pregunta: '¿Cuándo se realizará la selección del benefactor?', respuesta: 'El 26 de diciembre de 2026, tomando como referencia la Lotería de Boyacá.' },
            { pregunta: '¿Qué sucede si ya estoy inscrito en la conferencia?', respuesta: 'Si el socio seleccionado ya se encuentra inscrito, podrá ceder el reconocimiento únicamente a otro socio o invitado que aún no esté inscrito.' },
            { pregunta: '¿Puedo solicitar el reconocimiento en dinero?', respuesta: 'No. El reconocimiento no es canjeable por dinero en efectivo ni aplica como reembolso o reemplazo de una inscripción previamente adquirida.' },
        ],
    },
    documentos: {
        titulo: 'Conoce todos los detalles de la campaña.',
        // Vacío a propósito: un botón de descarga sólo existe con un archivo
        // REAL publicado desde el panel. Nada de enlaces de relleno.
        items: [],
        retirados: [],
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
        descripcion: `Ampliamos el plazo hasta el ${DEADLINE_TOKEN}. Súmate a Rotario ayuda a Rotario y apoya a nuestros compañeros afectados por el terremoto del 10 de agosto.`,
        ogTitulo: 'Rotario ayuda a Rotario — ¡Ampliamos el plazo!',
        ogDescripcion: `Tenemos más tiempo para ayudar. Súmate a nuestra campaña solidaria hasta el ${DEADLINE_TOKEN} y contribuye a la recuperación de nuestros compañeros rotarios.`,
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
    // v4.1453 — Ampliación del plazo (v4.1454: hasta el 23 de diciembre de 2026): lo guardado ANTES de
    // esta revisión tenía las fechas anteriores. Se actualiza al leer; al guardar
    // desde el editor queda persistido con `revision = 2` y desde ahí lo escrito
    // a mano se respeta.
    if (needsDeadlineExtension(sections)) applyDeadlineExtension(out, sections as Record<string, any>);
    out.estado.revision = String(CONTENT_REVISION);
    if (out.estado.publicacion !== 'publicada') out.estado.publicacion = 'borrador';
    if (!['auto', 'activa', 'cerrada', 'finalizada'].includes(out.estado.fase)) out.estado.fase = 'auto';
    return out as SolidarityContent;
}

// ── v4.1453 — Ampliación del plazo ───────────────────────────────────────────

/** ¿Hay contenido guardado anterior a la revisión 2? (Sin nada guardado, la fábrica ya está al día.) */
export function needsDeadlineExtension(sections: Record<string, any> | null | undefined): boolean {
    if (!sections || typeof sections !== 'object') return false;
    if (!SECTION_KEYS.some(k => sections[k] && typeof sections[k] === 'object')) return false;
    const rev = Number(sections.estado?.revision || 0);
    return !(rev >= CONTENT_REVISION);
}

// Las preguntas que la ampliación reemplaza o conserva: todo lo que NO esté
// acá lo escribió la administración a mano y se agrega al final, intacto.
const KNOWN_FAQ = new Set([
    ...LEGACY_FAQ_V4_1421,
    '¿A qué cuenta se deben consignar los aportes y cómo se reporta el pago?',
]);

/**
 * Actualiza lo guardado antes de la ampliación: fechas, pasos, roles, códigos,
 * selección del benefactor, preguntas frecuentes y SEO. NO toca la portada, el
 * valor del aporte, los datos bancarios, el reconocimiento ni las fotos.
 * Los documentos publicados antes de hoy tienen las fechas anteriores: se
 * RETIRAN del público (quedan en `documentos.retirados` para reponerlos).
 */
function applyDeadlineExtension(out: any, sections: Record<string, any>): void {
    const D: any = SOLIDARITY_DEFAULTS;
    const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

    out.fechas.limite = D.fechas.limite;
    out.fechas.items = copy(D.fechas.items);
    out.datos.items = copy(D.datos.items);
    out.participar.pasos = copy(D.participar.pasos);
    out.participar.nota = D.participar.nota;
    out.clubes.roles = copy(D.clubes.roles);
    out.reconocimiento.seleccion = D.reconocimiento.seleccion;
    out.reconocimiento.nota = D.reconocimiento.nota;
    out.estado.cierreTexto = D.estado.cierreTexto;
    // Una campaña cerrada a mano lo fue por la fecha anterior: vuelve a la fase automática.
    if (out.estado.fase === 'cerrada') out.estado.fase = 'auto';
    for (const f of ['titulo', 'descripcion', 'ogTitulo', 'ogDescripcion']) out.seo[f] = D.seo[f];

    const custom = (Array.isArray(sections.faq?.items) ? sections.faq.items : [])
        .filter((q: any) => q && q.pregunta && !KNOWN_FAQ.has(String(q.pregunta).trim())
            && !D.faq.items.some((d: Pregunta) => d.pregunta === String(q.pregunta).trim()));
    out.faq.items = [...copy(D.faq.items), ...custom];

    // Los datos bancarios oficiales, confirmados con la presentación: si lo
    // guardado coincide EXACTAMENTE, quedan validados y visibles.
    const b = out.banco;
    if (['entidad', 'tipo', 'numero', 'titular', 'nit'].every(k => String(b[k] || '').trim() === D.banco[k])) b.validado = true;

    // Los documentos sólo se retiran si lo guardado era anterior a la revisión 2
    // (la presentación con el 16 de diciembre); lo publicado después se respeta.
    if (Number(sections.estado?.revision || 0) >= 2) return;
    const retirados: Documento[] = [...(out.documentos.retirados || [])];
    for (const d of out.documentos.items || []) if (d && (d.url || d.titulo)) retirados.push({ ...d });
    const heroUrl = String(out.hero.ctaSecundarioUrl || '').trim();
    if (heroUrl) {
        retirados.push({ titulo: 'Enlace del botón «Conoce la iniciativa»', descripcion: 'Retirado en la ampliación del plazo (v4.1453): tenía las fechas anteriores.', url: heroUrl });
        out.hero.ctaSecundarioUrl = '';
    }
    out.documentos.items = [];
    out.documentos.retirados = retirados;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «2026-12-23» → «23 de diciembre de 2026». Lo que no es una fecha se devuelve igual. */
export function formatFechaLarga(iso: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    if (!m) return String(iso || '');
    const mes = MESES[Number(m[2]) - 1];
    if (!mes) return String(iso);
    return `${Number(m[3])} de ${mes} de ${m[1]}`;
}

/**
 * El contenido listo para PINTAR: cada `{fecha_limite}` se reemplaza por la
 * fecha límite en letras («23 de diciembre de 2026»); en el campo `fecha` de un
 * hito, por la fecha AAAA-MM-DD. El editor trabaja SIN resolver, para que la
 * marca siga ahí y la fecha se cambie en un solo lugar.
 */
export function resolveSolidarityDates(content: SolidarityContent): SolidarityContent {
    const limite = content.fechas.limite;
    const larga = formatFechaLarga(limite);
    const walk = (v: any, key = ''): any => {
        if (typeof v === 'string') return v.split(DEADLINE_TOKEN).join(key === 'fecha' ? limite : larga);
        if (Array.isArray(v)) return v.map(x => walk(x));
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
        return v;
    };
    return walk(content) as SolidarityContent;
}

export type HitoEstado = 'cumplido' | 'en-curso' | 'proximo' | 'por-confirmar';

/**
 * El estado de cada hito de la línea de tiempo, por fechas de Bogotá. Un hito
 * sin fecha es «por confirmar» (nunca cumplido). El primero que no ha pasado
 * es el que está «en curso»; los siguientes, próximos. AAAA-MM se cumple al
 * terminar ese mes.
 */
export function timelineStates(items: Hito[], now: Date = new Date()): HitoEstado[] {
    const hoy = bogotaToday(now);
    let enCursoAsignado = false;
    return (items || []).map(h => {
        const f = String(h?.fecha || '').trim();
        let fin = '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(f)) fin = f;
        else if (/^\d{4}-\d{2}$/.test(f)) fin = `${f}-31`;
        if (!fin) return 'por-confirmar';
        if (fin < hoy) return 'cumplido';
        if (!enCursoAsignado) { enCursoAsignado = true; return 'en-curso'; }
        return 'proximo';
    });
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
    | 'solidarity_campaign_report_copy'
    | 'solidarity_campaign_report_mailto'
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
