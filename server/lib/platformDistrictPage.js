// ════════════════════════════════════════════════════════════════════
// Sitio web de Club Platform — la página «Soluciones → Distritos» — v4.1437.0
//
// DATOS PUROS, sin importaciones: el contenido de fábrica de la página de
// soluciones para distritos rotarios. `platformSiteSpec.js` lo sanea con los
// mismos `shapePage`/`shapeBlock` que cualquier página (lo que aquí no cumpla
// el criterio, se descarta al sanear), y la migración de esquema 13 → 14 lo
// inserta en el BORRADOR del sitio: lo publicado no cambia hasta publicar.
//
// Reglas de redacción (las del módulo):
//   · las capacidades nacen SIN VERIFICAR y las experiencias SIN AUTORIZAR: no
//     llegan al público hasta que alguien del equipo las confirma una por una;
//   · ninguna cifra, testimonio ni captura inventada;
//   · los asistentes de IA dicen su estado real (disponible, en piloto,
//     próximamente) y la IA se presenta como apoyo del equipo humano;
//   · las promesas de pagos, dominios, redes y conservación van condicionadas
//     a lo contratado e integrado.
//
// Es la referencia de la plantilla de páginas de soluciones: otra solución
// (clubes, organizaciones) repite los mismos tipos con su propio contenido.
// ════════════════════════════════════════════════════════════════════

export const DISTRICT_PAGE_ID = 'soluciones-distritos';
export const DISTRICT_PAGE_SLUG = 'soluciones/distritos';

const btn = (label, type, target = '', variant = 'primary', icon = '') => ({ label, icon, variant, action: { type, target } });

export const DISTRICT_PAGE = {
    id: DISTRICT_PAGE_ID,
    slug: DISTRICT_PAGE_SLUG,
    title: 'Soluciones para distritos',
    navLabel: 'Distritos',
    // Se llega desde el submenú «Soluciones → Distritos»: no se suma sola al menú.
    showInNav: false,
    enabled: true,
    seo: {
        title: 'Club Platform para distritos rotarios | Gestión y comunicación distrital',
        description: 'Conecta a tus clubes, fortalece la gestión de tu Gobernación y amplifica el impacto de Rotary con un ecosistema digital de comunicación, tecnología e inteligencia institucional.',
        image: '',
        noindex: false,
    },
    blocks: [
        // ── BLOQUE 01 — Hero ─────────────────────────────────────────────
        {
            id: 'portada', type: 'hero', name: 'Bloque 01 — Hero',
            style: { background: 'geo', align: 'left', imageSide: 'right' },
            content: {
                eyebrow: 'Soluciones para distritos rotarios',
                title: 'Conecta a tus clubes. Amplifica su impacto.',
                description: 'Fortalece la gestión de tu Gobernación, integra las comunicaciones de tus clubes y proyecta el impacto de Rotary a través de un ecosistema digital diseñado para acompañar el liderazgo distrital.\n\nClub Platform reúne herramientas de gestión institucional, comunicación, imagen pública, tecnología e inteligencia artificial para ayudar a tu equipo a construir un distrito más conectado.',
                buttons: [btn('Solicitar una propuesta', 'contact', '', 'gold'), btn('Conocer las soluciones', 'section', 'soluciones', 'secondary')],
                // Mientras no haya video definitivo, la ventana ilustrativa original (no es una captura).
                visual: 'product',
            },
        },
        // ── BLOQUE 02 — Propósito de la solución ─────────────────────────
        {
            id: 'proposito', type: 'purpose', name: 'Bloque 02 — Propósito',
            style: { background: 'white', align: 'left', imageSide: 'right' },
            content: {
                eyebrow: 'Tecnología al servicio del liderazgo distrital',
                title: 'Una Gobernación conectada con toda su comunidad.',
                description: 'Liderar un distrito rotario implica conectar personas, coordinar equipos, acompañar a los clubes, comunicar oportunidades y proyectar ante la sociedad el impacto de las iniciativas que transforman nuestras comunidades.\n\nClub Platform proporciona un entorno digital que facilita la gestión de la Gobernación y fortalece las capacidades de sus equipos de Imagen Pública, Comunicaciones y Tecnología.',
                highlight: 'El propósito no es reemplazar el liderazgo humano, sino proporcionar herramientas que permitan ejercerlo con mayor capacidad, organización y alcance.',
                image: { url: '', alt: '' },
                channelsEnabled: true,
                channelsTitle: 'Comunicación interna y externa del distrito',
                channelsIntro: 'Un distrito no solamente comunica para sus integrantes: también tiene la oportunidad de contribuir al posicionamiento de Rotary ante la sociedad.',
                channels: [
                    {
                        id: 'canal-interno', icon: 'users', title: 'Comunicación interna', subtitle: 'Fortalecer nuestra comunidad rotaria.',
                        audiences: 'Gobernación, comités, asistentes de gobernador, presidentes, juntas directivas, socios y líderes de programas.',
                        contents: 'Cartas del gobernador, circulares, convocatorias, capacitaciones, agendas, informes, eventos y oportunidades de participación.',
                        purpose: 'Informar, conectar, coordinar, capacitar y fortalecer el sentido de pertenencia.',
                    },
                    {
                        id: 'canal-externo', icon: 'globe', title: 'Comunicación externa', subtitle: 'Conectar a Rotary con el mundo.',
                        audiences: 'Comunidades, empresas, medios de comunicación, donantes, voluntarios, organizaciones y potenciales socios.',
                        contents: 'Historias de impacto, obras sociales, proyectos, campañas, causas, testimonios y oportunidades de colaboración.',
                        purpose: 'Posicionar, sensibilizar, generar confianza, construir alianzas y movilizar recursos.',
                    },
                ],
                closingTitle: 'Dos estrategias de comunicación. Una comunidad conectada.',
                closingText: 'Ambas dimensiones se complementan y pueden gestionarse desde un mismo entorno de trabajo, con mensajes, audiencias y objetivos diferenciados.',
            },
        },
        // ── BLOQUE 03 — Soluciones y capacidades ─────────────────────────
        {
            id: 'soluciones', type: 'capabilities', name: 'Bloque 03 — Soluciones y capacidades',
            style: { background: 'gray', align: 'center', imageSide: 'right' },
            content: {
                eyebrow: 'Un ecosistema digital integrado',
                title: 'Todo lo que tu distrito necesita, en un solo lugar.',
                description: 'Integra la gestión institucional, las comunicaciones, la infraestructura tecnológica y las herramientas de inteligencia digital en un entorno diseñado para fortalecer las capacidades de tu equipo distrital.',
                moreLabel: 'Ver capacidades',
                // Nacen SIN VERIFICAR: quien publica confirma cada una contra lo disponible hoy.
                items: [
                    { id: 'cap-gobernacion', icon: 'district', title: 'Gobernación y gestión institucional', summary: 'Visitas oficiales, cartas, agenda y plan de trabajo.', details: 'Cartas del gobernador\nAgenda distrital\nVisitas oficiales\nPlanes de trabajo\nDirectorios institucionales\nDocumentación\nCoordinación de equipos y comités' },
                    { id: 'cap-infraestructura', icon: 'archive', title: 'Infraestructura y patrimonio digital', summary: 'Sitio web, dominio, correos y almacenamiento.', details: 'Presencia web institucional\nGestión de dominios\nCorreos institucionales, según los servicios habilitados\nAlmacenamiento digital\nBiblioteca multimedia\nConservación del patrimonio documental\nContinuidad tecnológica entre gobernaciones' },
                    { id: 'cap-comunicaciones', icon: 'megaphone', title: 'Comunicaciones e imagen pública', summary: 'Campañas, contenidos y canales institucionales.', details: 'Gestión editorial\nNoticias y comunicados\nCampañas de imagen pública\nPlanificación de contenidos\nComunicación interna y externa\nDistribución multicanal\nFortalecimiento de la identidad institucional' },
                    { id: 'cap-rotary-accion', icon: 'coordination', title: 'Rotary en Acción', summary: 'Integración y difusión de las iniciativas de los clubes.', details: 'Historias de impacto\nProyectos de servicio\nActividades de los clubes\nIntegración editorial entre clubes y distrito\nVisibilidad de las iniciativas rotarias\nAmplificación de contenidos', link: btn('Ver cómo funciona', 'section', 'rotary-en-accion') },
                    { id: 'cap-eventos', icon: 'calendar', title: 'Eventos y programas', summary: 'Promoción, participación, inscripciones y seguimiento.', details: 'Calendario distrital\nEventos\nConferencias\nCapacitaciones\nInscripciones\nProgramas rotarios\nSeguimiento de participación' },
                    { id: 'cap-recursos', icon: 'fundraising', title: 'Movilización de recursos', summary: 'Fundraising, crowdfunding y comercio electrónico.', details: 'Campañas de recaudación\nMovilización de recursos\nDonaciones\nComercialización de productos\nInscripciones pagadas\nIniciativas de sostenibilidad financiera\nLos pagos dependen de las integraciones financieras disponibles en cada país y de lo contratado.' },
                    { id: 'cap-ia', icon: 'brain', title: 'Inteligencia artificial', summary: 'Asistencia creativa, editorial y automatización.', details: 'Redacción\nCreación de contenidos\nConceptualización creativa\nPlanificación\nMarketing\nAutomatización\nConsultas institucionales\nInterpretación de información' },
                    { id: 'cap-analitica', icon: 'chart', title: 'Analítica y posicionamiento', summary: 'Indicadores, SEO e informes de gestión.', details: 'Estadísticas de tráfico web\nRendimiento de contenidos\nIndicadores de comunicación\nPosicionamiento digital\nInformes de gestión\nEvaluación de campañas\nOportunidades de mejora' },
                ],
                ai: {
                    enabled: true,
                    itemId: 'cap-ia',
                    title: 'La inteligencia artificial al servicio del equipo distrital',
                    intro: 'La tecnología potencia el talento rotario: el equipo conserva el liderazgo, el criterio y la supervisión.',
                    teamTitle: 'Equipo distrital',
                    teamText: 'Estrategia · Liderazgo · Creatividad · Supervisión',
                    coreTitle: 'Inteligencia institucional',
                    coreText: 'Identidad, historia, objetivos, programas, documentos y conocimiento del distrito.',
                    // Estado auditado en el código (v4.1437). Quien publica lo confirma.
                    assistants: [
                        { id: 'ia-editorial', icon: 'file', title: 'Asistente editorial', text: 'Noticias, artículos y comunicados.', status: 'available' },
                        { id: 'ia-creativo', icon: 'palette', title: 'Asistente creativo', text: 'Conceptos, piezas y guiones.', status: 'available' },
                        { id: 'ia-redes', icon: 'message', title: 'Agente de redes sociales', text: 'Planificación y distribución.', status: 'available' },
                        { id: 'ia-marketing', icon: 'megaphone', title: 'Asistente de marketing', text: 'Estrategias y campañas.', status: 'pilot' },
                        { id: 'ia-analitica', icon: 'chart', title: 'Asistente de analítica', text: 'Indicadores e informes.', status: 'pilot' },
                        { id: 'ia-institucional', icon: 'help', title: 'Asistente institucional', text: 'Consultas y orientación.', status: 'available' },
                    ],
                    closing: 'El talento es humano. La tecnología lo potencia.',
                },
            },
        },
        // ── BLOQUE 04 — Rotary en Acción ─────────────────────────────────
        {
            id: 'rotary-en-accion', type: 'ecosystem', name: 'Bloque 04 — Rotary en Acción',
            style: { background: 'geo', align: 'center', imageSide: 'right' },
            content: {
                eyebrow: 'Un ecosistema colaborativo de comunicaciones',
                title: 'Cada club tiene una historia. Hagamos que el mundo la conozca.',
                description: 'Cada día, los clubes rotarios desarrollan proyectos, iniciativas y actividades que generan un impacto positivo en sus comunidades.\n\nClub Platform conecta estas historias con la estrategia de comunicación distrital, facilitando su integración, organización y difusión a través de los canales institucionales correspondientes.\n\nEl distrito deja de ser un sitio web aislado y se convierte en un punto de encuentro que amplifica el trabajo de sus clubes, respetando la autonomía y la identidad de cada organización.',
                message: 'Cada club conserva su identidad. El distrito amplifica su impacto.',
                centerTitle: 'Distrito rotario',
                centerSubtitle: 'Club Platform',
                centerLabel: 'Rotary en Acción',
                centerCaption: 'Comunicación integrada',
                nodeLabel: 'Club rotario',
                leftLabel: 'Información institucional',
                rightLabel: 'Difusión y visibilidad',
                steps: [
                    { id: 'flujo-1', title: 'El club publica', text: 'Una actividad, un proyecto o una iniciativa.' },
                    { id: 'flujo-2', title: 'Se integra', text: 'La información entra al flujo de integración distrital.' },
                    { id: 'flujo-3', title: 'Se revisa', text: 'El equipo autorizado revisa y aprueba cuando corresponde.' },
                    { id: 'flujo-4', title: 'Rotary en Acción', text: 'La historia se integra en Rotary en Acción.' },
                    { id: 'flujo-5', title: 'Se amplifica', text: 'El distrito la difunde por los canales habilitados.' },
                ],
                contentTypes: 'Noticias\nFotografías\nVideos\nProyectos\nEventos\nHistorias de impacto\nCampañas\nCanales de comunicación',
                note: 'Nada se publica en los canales del distrito sin la revisión del equipo autorizado.',
                motion: true,
                button: btn('Descubrir Rotary en Acción', 'external', 'https://www.rotary4281.org/rotary-en-accion', 'gold'),
            },
        },
        // ── BLOQUE 05 — Experiencias reales ──────────────────────────────
        {
            id: 'experiencias', type: 'cases', name: 'Bloque 05 — Experiencias reales',
            style: { background: 'white', align: 'center', imageSide: 'right' },
            content: {
                eyebrow: 'Experiencias que inspiran',
                title: 'La transformación digital de Rotary ya está en marcha.',
                description: 'La evolución tecnológica de Rotary se construye a partir de experiencias reales, necesidades institucionales y equipos comprometidos con fortalecer la gestión y la comunicación de sus organizaciones.\n\nConoce algunas de las iniciativas que permiten llevar estas capacidades a la práctica.',
                // Nacen SIN AUTORIZAR y sin captura: el equipo sube la captura real y confirma.
                items: [
                    { id: 'caso-ecosistema', title: 'Ecosistema digital distrital', organization: 'Distrito 4281', description: 'El sitio institucional del Distrito, con la gestión de contenidos, las comunicaciones y las herramientas habilitadas para la Gobernación.', capabilities: 'Sitio web institucional\nNoticias y comunicados\nAgenda de eventos\nBiblioteca multimedia', link: btn('Conocer la experiencia', 'external', 'https://www.rotary4281.org') },
                    { id: 'caso-rotary-accion', title: 'Rotary en Acción', organization: 'Distrito 4281', description: 'Los clubes envían sus historias, actividades y proyectos; el equipo distrital los revisa y los integra a los canales del Distrito.', capabilities: 'Solicitudes de los clubes\nRevisión y aprobación\nVisitas del Gobernador\nDifusión distrital', link: btn('Conocer la experiencia', 'external', 'https://www.rotary4281.org/rotary-en-accion') },
                    { id: 'caso-programas', title: 'Campañas, eventos y programas', organization: 'Distrito 4281', description: 'La gestión digital de campañas solidarias, eventos con inscripción y programas distritales desde el mismo ecosistema.', capabilities: 'Campañas solidarias\nInscripciones a eventos\nFeria de proyectos\nFormularios institucionales', link: btn('Conocer la experiencia', 'external', 'https://www.rotary4281.org/rotario-ayuda-a-rotario') },
                ],
            },
        },
        // ── BLOQUE 06 — Acompañamiento y capacitación ────────────────────
        {
            id: 'acompanamiento', type: 'support', name: 'Bloque 06 — Acompañamiento y capacitación',
            style: { background: 'light', align: 'left', imageSide: 'right' },
            content: {
                eyebrow: 'Crecemos junto a tu equipo',
                title: 'Tu equipo lidera. Nosotros lo acompañamos.',
                description: 'La transformación digital de un distrito no depende únicamente de disponer de herramientas tecnológicas. También requiere acompañamiento, capacitación y una estrategia que permita a los equipos aprovechar sus capacidades.\n\nClub Platform acompaña a las gobernaciones y a sus equipos de trabajo en la implementación y adopción de su ecosistema digital, facilitando una transición organizada y fortaleciendo sus capacidades institucionales.',
                image: { url: '', alt: '' },
                pillars: [
                    { id: 'pilar-implementacion', icon: 'rocket', title: 'Implementación', text: 'Configuración y puesta en marcha del ecosistema digital distrital.' },
                    { id: 'pilar-capacitacion', icon: 'training', title: 'Capacitación', text: 'Talleres y orientación para los responsables de Imagen Pública, Comunicaciones, Tecnología y gestión institucional.' },
                    { id: 'pilar-soporte', icon: 'settings', title: 'Soporte', text: 'Acompañamiento técnico y operativo conforme a las condiciones del servicio contratado.' },
                    { id: 'pilar-continuidad', icon: 'archive', title: 'Continuidad institucional', text: 'Organización y preservación del patrimonio digital entre periodos rotarios.' },
                ],
                continuity: {
                    enabled: true,
                    title: 'Las gobernaciones cambian. El patrimonio institucional permanece.',
                    description: 'Cada periodo rotario puede conservar sus cartas del gobernador, planes de trabajo, informes, documentos, fotografías, videos, campañas, estadísticas, directorios y memorias de eventos.\n\nDe esta manera, la siguiente Gobernación puede recibir un activo digital organizado, con información histórica y herramientas disponibles para continuar su gestión, de acuerdo con las políticas de acceso y las condiciones del servicio.',
                    periodLabel: 'Periodo',
                    periodCaption: 'Gobernación',
                    baseTitle: 'Patrimonio digital distrital',
                    baseItems: 'Historia\nDocumentos\nContenidos\nConocimiento',
                    caption: 'El patrimonio digital pertenece a la institución, no a una administración temporal.',
                },
                ctaTitle: 'Construyamos juntos el futuro digital de tu distrito.',
                buttons: [btn('Solicitar una propuesta', 'contact', '', 'gold'), btn('Agendar una presentación', 'training', '', 'secondary')],
            },
        },
        // ── BLOQUE 07 — Preguntas frecuentes ─────────────────────────────
        {
            id: 'preguntas', type: 'faq', name: 'Bloque 07 — Preguntas frecuentes',
            style: { background: 'gray', align: 'center', imageSide: 'right' },
            content: {
                eyebrow: 'Estamos para orientarte',
                title: 'Todo lo que necesitas saber para comenzar.',
                description: 'Conoce las respuestas a las preguntas más frecuentes sobre la implementación de Club Platform en los distritos rotarios.',
                structuredData: true,
                items: [
                    { id: 'faq-d1', question: '¿Club Platform reemplaza el sitio web actual del distrito?', answer: 'Club Platform puede convertirse en la nueva infraestructura digital del distrito. El proceso de implementación contempla la evaluación del sitio existente, sus contenidos y los requerimientos de migración, con el objetivo de preservar el patrimonio institucional.' },
                    { id: 'faq-d2', question: '¿Todos los clubes deben contratar Club Platform?', answer: 'La implementación distrital puede plantearse de manera independiente de la contratación individual de los clubes. Las modalidades de participación e integración dependerán de las capacidades disponibles y del modelo acordado con el distrito.' },
                    { id: 'faq-d3', question: '¿Podemos conservar nuestro dominio institucional?', answer: 'Sí, siempre que el distrito disponga de la titularidad o autorización correspondiente y se cumplan los requisitos técnicos necesarios para conectar o migrar el dominio.' },
                    { id: 'faq-d4', question: '¿La plataforma reemplaza My Rotary?', answer: 'No. Club Platform es una solución complementaria orientada a fortalecer la presencia digital, la gestión institucional y las comunicaciones de los distritos y clubes. No sustituye los sistemas oficiales de Rotary International.' },
                    { id: 'faq-d5', question: '¿Qué sucede cuando cambia el gobernador?', answer: 'Club Platform está orientado a facilitar la continuidad institucional, permitiendo organizar la información y el patrimonio digital del distrito para acompañar la transición entre gobernaciones, de acuerdo con las políticas de acceso, conservación y servicio aplicables.' },
                    { id: 'faq-d6', question: '¿Podemos gestionar nuestras redes sociales?', answer: 'Club Platform contempla herramientas para la planificación, creación y gestión de contenidos. Las capacidades de publicación y distribución directa dependen de los canales conectados y de las integraciones habilitadas.' },
                    { id: 'faq-d7', question: '¿Podemos organizar eventos y recibir pagos?', answer: 'La plataforma contempla capacidades para la gestión de eventos e inscripciones. La recepción de pagos depende de las funcionalidades contratadas, las integraciones financieras disponibles y los requisitos aplicables.' },
                    { id: 'faq-d8', question: '¿Necesitamos un equipo especializado en tecnología?', answer: 'El propósito de Club Platform es facilitar el trabajo de los equipos distritales mediante herramientas integradas y acompañamiento, reduciendo la necesidad de contar con conocimientos técnicos avanzados para las tareas habituales.' },
                    { id: 'faq-d9', question: '¿La inteligencia artificial reemplaza al equipo de comunicaciones?', answer: 'No. La inteligencia artificial está concebida como una herramienta de asistencia que fortalece las capacidades creativas, editoriales y operativas del equipo. Las personas conservan el liderazgo, el criterio y la responsabilidad institucional.' },
                    { id: 'faq-d10', question: '¿Cuál es la inversión para un distrito?', answer: 'La inversión se determina de acuerdo con el alcance del ecosistema digital, las herramientas requeridas, las necesidades de implementación y los servicios de acompañamiento. El distrito puede solicitar una propuesta personalizada.' },
                ],
            },
        },
    ],
};

/** Cómo se llega desde el menú: «Soluciones» → «Distritos». */
export const DISTRICT_NAV_PARENT = { id: 'nav-soluciones-menu', label: 'Soluciones', icon: '' };
export const DISTRICT_NAV_CHILD = { id: 'sub-distritos', label: 'Distritos', icon: 'district', action: { type: 'page', target: DISTRICT_PAGE_SLUG } };
