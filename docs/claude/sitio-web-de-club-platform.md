# Sitio web de Club Platform — v4.1348

El sitio institucional de la PROPIA plataforma, administrado desde el panel
central (`app.clubplatform.org/admin/sitio-institucional`) con el mismo motor
por contenedores que usan los sitios del ecosistema. Léelo antes de tocar el
módulo.

## Diagnóstico que motivó el diseño (2026-11-23)

| Qué se miró | Qué había de verdad |
|---|---|
| `clubplatform.org` | En Vercel pertenece a OTRO proyecto (`saas-landing`, la carpeta `saas-landing/`), cuyo `vercel.json` redirige todo a `app.clubplatform.org`. La aplicación principal (`rotary-clubs-website`) no recibe ese dominio. |
| «Crear website» del acceso | Lleva a `/registro`: aprovisiona el sitio de un CLUB. No crea nada para la plataforma. |
| `src/pages/LandingPage.tsx` | Inalcanzable en producción (tres redirecciones lo tapaban) y con testimonios y cifras inventadas. Ya no se importa; el archivo quedó sin uso. |
| Motor de sitios | Cada sitio es una fila de `Club`; `GET /api/clubs/by-domain` resuelve el tenant y `SmartHome` pinta una portada FIJA por tipo. No hay editor de páginas genérico para sitios de club. |
| Editor por contenedores | Sí existe, en la landing de Programas (v4.1281): lista cerrada de bloques, saneado en servidor, borrador ≠ publicado, bloqueo optimista, vista previa firmada, versiones. Es lo que se reutilizó. |
| Analíticas | GA4 Data API filtrando `hostName CONTAINS`. La entrada fija «Club Platform (Principal)» filtra `clubplatform.org`, que también casa con cada `{club}.clubplatform.org` y con el panel. No se excluía `/admin`. |
| SEO | El `<head>`, `robots.txt` y `sitemap.xml` se resuelven en el servidor por host (`seoServe.js`). |
| Agentes de IA | Hay catálogo y runtime (Command Center), ligados a sitios de club. Para redactar se usa `ai-router.routeToModel`. |

## La decisión: entidad propia, NO una fila de `Club`

El encargo pedía decidir entre registrar la plataforma como un sitio más o
crear una entidad «Sitio de plataforma». Es lo segundo, por evidencia: una fila
`Club.type = 'platform'` se colaba, sin filtro por tipo, en el catálogo y los
conteos de Analíticas, el KPI de clubes del dashboard, ocho selectores del panel
que llaman a `/api/admin/clubs` sin `?type=`, la distribución de noticias, el CRM
institucional, el barrido de SEO, las listas `type != 'district'` de Rotary en
Acción y el cron que suspende sitios por vencimiento. Además `by-domain` no
tiene subdominios reservados.

Por eso:

- **Seis tablas `PlatformSite*`, sin `clubId` y sin claves foráneas.** El sitio
  institucional no es un tenant. `test:platform-site` fija que ninguna lleve
  `clubId` y que el módulo no escriba en `Club`.
- **No se agregó `platform` a `ENTITY_TYPES`.** El sistema distingue: plataforma
  central (el panel), sitio institucional (`PlatformSite`), sitios de clubes y
  demás tipos (`Club`).
- De un club sólo se LEEN columnas públicas (`id, name, logo, domain, type`) de
  sitios activos con dominio propio, para el contenedor «Sitios del ecosistema».

## Archivos

| Qué | Dónde |
|---|---|
| Criterio puro y su espejo | `server/lib/platformSiteSpec.js`, `src/lib/platformSiteSpec.ts` |
| Esquema, almacén, controlador, rutas | `server/lib/ensurePlatformSiteSchema.js`, `server/lib/platformSiteStore.js`, `server/controllers/platformSiteController.js`, `server/routes/platform-site.js` |
| Head, robots y sitemap sin JavaScript | `server/lib/platformSiteServe.js` (lo llama `api/index.js`) |
| Renderizador público | `src/components/platform-site/PlatformSiteView.tsx`, `PlatformIcon.tsx` |
| Página pública y vista previa | `src/pages/PlatformSitePage.tsx` |
| Módulo del panel | `src/pages/admin/PlatformSiteAdmin.tsx`, `src/components/admin/platform-site/{api.ts,EditorTab.tsx,Tabs.tsx}` |
| Pruebas | `scripts/test-platform-site.mjs` (en `prebuild`), `scripts/test-platform-site-e2e.mjs` |

## Reglas durables

- **Publicar y ACTIVAR son dos decisiones.** `publish` deja la versión lista;
  `publicLive` (pestaña «Dominio», sólo administrador central, exige escribir el
  dominio) es lo que hace que el host público la muestre. Lo público responde
  404 hasta que ocurren las dos.
- **El borrador nunca se sirve sin token.** La vista previa es
  `/vista-previa/sitio-institucional[/pagina]?t=…`, firmada con HMAC, una hora,
  `no-store` y `X-Robots-Tag: noindex` (también en el catch-all).
- **Una capacidad sólo se anuncia si está VERIFICADA** (`solutions.items[].verified`).
  Nacen sin verificar. El asistente de redacción no puede marcarlas.
- **Un botón o enlace del menú que apunta a un contenedor que no se pinta
  tampoco se pinta** (`blockReadiness`): era un ancla a ninguna parte.
- **Los avisos de edición (`notes`) no viajan a lo público.**
- **Nunca HTML, CSS ni JS.** Catálogos cerrados; `javascript:` no es un enlace.
- **Direcciones reservadas** (`RESERVED_SLUGS`): el sitio y la aplicación
  comparten despliegue; una página `admin`, `api`, `login`… se rechaza al guardar.
- **Administrador central = `superadmin`, o `administrator` SIN club**
  (`isCentralAdmin`, la regla de `campaignScope.isOperator`). Un `administrator`
  con club es el administrador local de ese club: 403.
- **El rol se lee de la base en cada petición**: retirar un acceso surte efecto
  con el mismo token.
- **El administrador central publica DIRECTO (v4.1367).** «Guardar y publicar»
  (`PUT /admin/save-publish`, sólo `canPublish`) guarda y publica en un paso, sin
  revisión ni nota obligatoria: pedirle al mismo administrador que se aprobara a
  sí mismo con un comentario era sólo trámite, y el pedido fue explícito.
  `canPublishNow` sólo exige el rol. La revisión queda como el camino de los
  EDITORES (enviar a revisión → aprobar); cada publicación sigue dejando
  versión inmutable y bitácora, y «Versiones» revierte.
- **Lo público NO va a la caché del CDN (v4.1367).** `GET /public` respondía
  `s-maxage=300, stale-while-revalidate=600`: un cambio publicado tardaba hasta
  15 minutos en verse y parecía que «no se publicaba». Ahora `no-cache`, el
  cliente pide con `cache: 'no-store'` y publicar reinicia la memoria del head
  (`resetLiveSiteCache`, 30 s por instancia).
- **Reversión no borra**: escribe una versión NUEVA con `restoredFrom`.
- **`clubplatform.org` no redirige a ciegas.** Se quitaron las redirecciones de
  `index.html` y `ClubContext`; `PlatformSitePage` pregunta al servidor y, si el
  sitio no está en vivo, lleva al panel. La del servidor (`saas_redirect`) se
  apaga sola sólo con el sitio en vivo en ese host.
- **Clases `bg-rotary-*` sin modificador de opacidad** (v4.719): con
  `bg-rotary-navy/95` la cabecera quedó transparente. Lo fija la prueba.
- **La cabecera y la barra superior son las de un sitio institucional, no
  propias (v4.1349).** El sitio nació con una cabecera azul marino y el pedido
  fue explícito: conservar los estilos de los sitios. Arriba va
  `<PublicTopBar rotaryLinks />` (`bg-rotary-topbar`, Endpolio.org · My Rotary ·
  idioma: la misma barra del `Navbar`), y debajo la barra blanca
  `bg-white shadow-sm sticky` con las clases de enlaces, botón (`CTA_SOLID`) e
  «Iniciar sesión» copiadas de `Navbar.tsx`. No se monta el `Navbar` entero
  porque lee el menú, el logotipo y los botones de un CLUB. `test:platform-site`
  compara las clases contra `Navbar.tsx`: si cambian allá, la prueba avisa. El
  ajuste `settings.header` quedó sin uso (se conserva en el esquema).
- **La cabecera se configura, con lista cerrada (v4.1366).** «Diseño» →
  «Cabecera»: `settings.logoSize` (60–200 %, `LOGO_SIZE`; 100 % = 60 px de alto
  como el `Navbar`), y en `settings.nav`: `showCta`, `ctaStyle`, `showLogin`,
  `loginLabel` (30), `loginStyle` y `buttonsOrder` (`cta-first` |
  `login-first`). Los estilos son `HEADER_BUTTON_STYLES` (solid = `CTA_SOLID`,
  soft = `CTA_SOFT`, accent = color de acento, outline = la piel de «Iniciar
  sesión»): nunca clases ni colores libres. El orden del menú es el del arreglo
  `nav.links` (flechas en el editor). La vista previa del editor usa el MISMO
  `SiteHeaderBar` del público. El editor avisa (`linkHiddenReason`, espejo
  liviano de `blockReadiness`) del enlace que no saldrá en público; quien manda
  sigue siendo el servidor. El destino de «Iniciar sesión» no se configura:
  siempre `https://app.clubplatform.org/`.
- **La agenda de capacitación vive en el sitio institucional (v4.1368).**
  `/agendar-capacitacion` y `/mi-capacitacion/:token` pasan por
  `PlatformToolPage`: en el dominio del sitio EN VIVO se pintan dentro de
  `PlatformSiteShell` (barra superior, cabecera configurable y pie, el mismo
  `chrome` publicado), con `embedded` en `AgendarCapacitacion` y
  `MiCapacitacion` para no repetir su cabecera propia; en app.clubplatform.org
  redirigen a `https://{publicHost}{ruta}{parámetros}` (el `success_url` de
  Stripe y los enlaces de correo ya emitidos siguen funcionando); sin sitio en
  vivo o en el dominio de un club se ven como antes. Las herramientas son la
  lista cerrada `PLATFORM_TOOLS` (head con canónica en el servidor, sitemap,
  `RESERVED_SLUGS`). Acción de botón `training`, y un enlace «externo» a
  `(app.|www.)clubplatform.org/agendar-capacitacion` se resuelve como enlace
  interno (`toolForUrl`) sin republicar. Agregar otra herramienta = una fila en
  `PLATFORM_TOOLS` + su ruta con `PlatformToolPage`.
- **Íconos en el menú y el padre no se repite (v4.1377).** `nav.links[].icon` y
  `children[].icon` (lista cerrada `ICONS`, ampliada con tipos de organización y
  soluciones: `district`, `club`, `rotaract`, `interact`, `exchange`,
  `association`, `fair`, `convention`, `zone`, `coordination`, `finance`,
  `crowdfunding`, `fundraising`, `donation`, `award`, `training`, `idea`,
  `target`; `PlatformIcon` los pinta con lucide). El editor descartaba el ícono
  al guardar (`icon: ''` fijo): ahora lo conserva. El desplegable lista SÓLO
  los hijos: el padre ya no se repite como primera opción aunque tenga destino
  propio (pedido explícito).
- **«Cómo trabajamos», clonado de Valkomerce (v4.1378).** Contenedor `process`
  (uno por página). El MOTOR es una COPIA del bloque de Valkomerce
  (`apps/dashboard/app/_components/sections/process-*`, `statement-head*` e
  `icons.tsx`, rama `claude/kind-mendel-nx4k7o`, commit `b9ebb24`) en
  `src/components/platform-site/how-we-work/`: líneas de tiempo puras
  (`diagnosis-timeline`, `conveyor`, `team-flow`, `team-timeline`), reloj y
  banda (`motion-clock`, `conveyor-motion`), los cuatro dibujos y la hoja CSS.
  Sólo cambian importaciones, íconos por lugar y los tokens de color (por
  `data-tone`: `night` por defecto, `black` = los de la portada de Valkomerce,
  `light`). Tres dependencias de Valkomerce no existen aquí y se sustituyen en
  `motion-clock.ts`: `useReducedMotion` (reescrita igual), `usePreviewMotion`
  (siempre `false`: la vista previa es la página real) y `useMovingBackground`
  (la pausa del pie, que Club Platform no tiene). NO se comparte código con
  Valkomerce: si allá se corrige, se copia a mano. Diferencia deliberada: el
  movimiento es UNO por contenedor (en Valkomerce, por paso). Las palabras de
  fábrica (`PROCESS_VISUAL_LABELS`) son de Club Platform y nombran sólo lo que
  la plataforma hace hoy; el dominio del paso 02 (`tuclubrotario.org`) es
  ilustrativo; una palabra con cifras no se guarda (`isFigureLabel`, regla del
  original). Esquema 4 → 5: entra en la portada OCULTO tras «Cómo funciona»,
  una vez; publicar es decisión de quien administra. Comparación con el
  original: un arnés local (fuera del repositorio) monta los archivos de
  Valkomerce sin modificar junto al clon; muestreados cada 250 ms durante 12 s,
  los cuatro dibujos dan el MISMO cuadro en los dos.
- **«Cómo trabajamos» con la identidad de Club Platform (v4.1379).** Tonos
  `light` (blanco institucional, por defecto), `concrete` (gris con textura,
  `/concrete_seamless.jpg`) y `geo` (azul con textura, el de `SITE_ACTION_BG`)
  llevan `data-identity`: la hoja aplica la piel del sitio —titular como los H2
  (ligero, 28–36 px), números de 36 px como «Cómo funciona», títulos de etapa en
  negrita de 18 px, tarjetas gris-50 con borde gris-100 (blancas sobre el gris,
  translúcidas sobre el azul), punto dorado #F7A81B y el padding de `PAD`—. El
  acento por defecto es «Azul Rotary» (#17458f sobre claro). `night` y `black`
  conservan la dirección oscura del original. Esquema 5 → 6: el bloque que
  conservaba el tono y acento de fábrica de v4.1378 (noche + celeste) pasa a
  blanco + azul Rotary UNA vez; uno elegido a mano se respeta. Con la identidad,
  los nombres de las áreas de 03 son algo más pequeños y, en columnas estrechas,
  sin ícono, para que «Comunicación» se lea entero.
- **Dorado en vez de verde (v4.1380).** El color de «lo terminado»
  (`--process-done` = `--vk-success`: aspecto leído en 01, servicio configurado
  y su rastro en 02, pulsos de vuelta en 03, reporte/hallazgo/acción en 04) es
  el dorado de la configuración de colores: `ACCENTS.gold` #E29C00 en `light` y
  `concrete`, #F7A81B (dorado Rotary) en `geo` y `night`. Sólo `black` conserva
  el verde del original (#7bd93f). Lo comprueba `test:platform-site`.
- **«Cómo funciona»: el recorrido de un club (v4.1383).** Encabezado «Cómo
  funciona» y cuatro pasos: memoria del club → casa rotaria virtual → proyectos
  conectados con su red de apoyo → impacto y mejora con IA
  (`DEFAULT_PROCESS_CONTENT`). Dibujo NUEVO `support` (`TeamCore` con
  `variant="support"`): en el centro una tarjeta «Proyecto del club» —último
  rótulo de sus palabras— en lugar del procesador, y alrededor Donantes, Aliados,
  Voluntarios y Aportes con tres actividades cada uno; el mismo reloj y los mismos
  pulsos (salen en azul = difusión; vuelven en dorado = apoyo). 01 suma un
  destello discreto de IA (`SparkleIcon`) y 04 lleva la IA en el lugar 8 y
  «Revisión del equipo» como etiqueta inferior. Esquema 6 → 7: campo por campo,
  sólo lo que todavía dice el texto de fábrica de v4.1378
  (`PROCESS_CONTENT_V1378`); la etapa 03 de fábrica pasa a `support` si su
  título y sus palabras no se tocaron. **Afirmaciones ajustadas tras revisar los
  módulos:** no existe un portal de socios (los socios no entran; el club crea
  cuentas institucionales para su equipo) → «accesos para tu equipo» / «Accesos
  por roles»; correos (Resend, requiere el DNS del dominio) y dominio (propio o
  matriculado por la plataforma) quedan bajo «según los servicios habilitados»;
  el «Recaudado» de un proyecto se escribe a mano, distinto del aporte
  CONFIRMADO en la Bóveda → las palabras distinguen «Meta de campaña», «Aporte en
  línea» y «Aporte confirmado»; la IA CONSULTA la memoria (Cerebros), no se
  entrena con ella; nada promete recursos ni pagos en todos los países. Lo
  comprueba `test:platform-site`.
- **«Beneficios» en el azul pizarra del pie de rotary.org (v4.1436).** Pedido
  del cliente: el bloque 5 «Beneficios», que estaba en blanco, pasa a #212C3F
  con los textos en blanco, como el pie de rotary.org. Fondo NUEVO `slate` en
  `BACKGROUNDS` (servidor y espejo TS), `BACKGROUND_CLASS.slate =
  { section: 'bg-[#212C3F]', dark: true }`: lo puede elegir cualquier bloque y
  todo lo que mira `isDarkBackground` se aclara solo. La clase arbitraria vive en
  `src/lib/platformSiteSpec.ts`, que el `content` de Tailwind sí escanea
  (`./src/**/*.{js,ts,jsx,tsx}`); si algún día se acota a `.tsx`, el fondo
  desaparece. Fábrica: `STYLE_DEFAULTS.benefits.background = 'slate'`.
  Esquema 12 → 13: borrador y publicado, una vez, sólo el «Beneficios» que seguía
  en `white` (precedente v4.1402); después, el blanco elegido a mano se respeta.
  Los íconos conservan su círculo celeste (`bg-sky-100`) en cualquier fondo; los
  textos van en `text-white/85`. Prueba: sección «Beneficios en el azul pizarra».
- **Color del logotipo del pie (v4.1435).** Pedido del cliente: que el logotipo
  del pie quede todo en blanco, como el pie de My Rotary, SIN subir una versión
  blanca. `settings.footer.logoTone` (lista cerrada `FOOTER_LOGO_TONES`: `white`
  de fábrica, `gray`, `grayscale`, `original`; desconocido o ausente → `white`,
  así que lo ya guardado pasa a blanco sin migración). Se pinta con un filtro CSS
  sobre el MISMO archivo (`FOOTER_LOGO_FILTER` en el cliente): blanco =
  `brightness(0) invert(1)` —todo píxel visible a blanco puro, la transparencia
  se conserva—, gris claro = lo mismo con `opacity(0.72)`, escala de grises =
  `grayscale(1)`. Nada se sube ni se procesa en el servidor. Requisito: fondo
  transparente; con fondo sólido el filtro daría un rectángulo (lo dice la ayuda
  del editor). Editor: «Diseño» → «Pie» → «Logotipo», botones de opción con la
  vista previa en vivo. El `<img>` lleva `data-logo-tone`. Prueba: sección
  «Color del logotipo del pie» de `test-platform-site`.

- **«Cómo funciona» con los azules del Bloque 04 (v4.1432).** Pedido del
  cliente: las cuatro animaciones toman el azul de fondo del bloque 04
  (`bg-rotary-blue`, #004080) y el celeste de los íconos de sus beneficios
  (`TALENT_HEX.sky`, #4fb8f0), para que portada, «Qué es», «Cómo funciona» y el
  bloque 04 se lean como un mismo sistema. Cómo:
  - el acento «Azul Rotary» (`PROCESS_ACCENTS.azure`, servidor y cliente) pasa a
    `light: '#004080'` / `dark: '#4fb8f0'`. El acento se resuelve AL PINTAR
    (`processAccentHex`), así que no hace falta migrar nada y alcanza también a
    lo publicado; elegir otro acento en el editor sigue mandando;
  - en `how-we-work.module.css` (sección v4.1432, al final) la identidad suma
    `--cp-fill` (= `--process-light`, el acento) y `--cp-sky`. En los tonos
    claros (`light`, `concrete`) lo seleccionado es un «mini bloque 04»: azul
    lleno, texto blanco e ícono celeste —el marcador de 01, el dominio y el
    servicio del medio de 02, el área que trabaja y el proyecto del centro de 03,
    la categoría del medio y «Revisión del equipo» de 04, y los rótulos—. Líneas,
    pulsos, halo y trazos van en celeste; lo terminado sigue en dorado. En `geo`
    sólo cambian las líneas y el halo: el acento ya es el celeste;
  - las filas que se iluminan por `--hl` pasan el texto a blanco con un umbral
    (`clamp((hl − 0.35) × 400 %)`), nunca gris sobre un azul a medias, y el área
    de 03 transiciona también `color`. Medido en Chromium: 3 de 240 muestras sin
    contraste, todas en plena transición.
  Prueba: `test-platform-site` (sección 1ag).
  **v4.1433 (corrección del cliente):** la selección NO se llena de azul. La fila
  que se lee (01), el servicio del medio (02), el área que trabaja (03) y la
  categoría del medio (04) conservan el gris de siempre (las mezclas al 11–12 %
  del acento de la identidad v4.1379). Los azules quedan SÓLO en los detalles:
  íconos en #004080 (el de la fila activa en celeste), líneas, pulsos, halo y
  trazos en celeste. Los rótulos fijos —«Organizando la memoria», el dominio, el
  proyecto del club, «Revisión del equipo»— siguen azul lleno: no son selección.
  La prueba exige que no vuelva un relleno azul en lo seleccionado.
  **v4.1434 (segunda corrección):** tampoco los rótulos fijos llevan fondo azul
  —«Memoria institucional», el dominio, «Proyecto del club», «Revisión del
  equipo» vuelven al diseño claro anterior, y el procesador ya no se pinta—.
  NINGÚN fondo azul en las animaciones: los dos azules sólo en íconos,
  conexiones, pulsos de transferencia, halo y trazos. La prueba rechaza
  cualquier `background`/`fill` con `--cp-fill` en la sección v4.1432.

- **Bloque 04 — «Tecnología al servicio del talento rotario» (v4.1431).** Tipo
  de contenedor `talent` (uno por página), componente
  `src/components/platform-site/TalentBlock.tsx` y campos
  `src/components/admin/platform-site/TalentFields.tsx` (el editor de
  contenedores lo usa en vez de `BlockFields` genérico). Inspirado en la
  composición de «Rotary en cifras» / «Encuentra tu lugar en Rotary» —azul a
  todo lo ancho, círculo parcial arriba a la izquierda, arco punteado en la
  esquina inferior derecha (centrado en la esquina para no cruzar el texto),
  fotos circulares con contorno dorado discontinuo, la de personas más grande—
  SIN copiar fotos, testimonios ni recursos de rotary.org: las formas se dibujan
  en SVG/CSS y las fotos las carga el equipo desde la Biblioteca.
  - Contenido: `eyebrow`, `title`, `highlight` (fragmento del titular; si deja de
    estar en el titular no se destaca nada y se avisa), `description`,
    `closing`, `imagePrimary`/`imageSecondary` (`shapeImage` + `enabled`),
    `shape` circle|rounded, `outlines`, `items[]` (hasta 9, con `enabled`),
    `columns` 2|3, `maxWidth`, `decor`, `motion` none|subtle|normal y colores de
    LISTA CERRADA (`TALENT_COLORS`: blanco, dorado y celeste Rotary). Sobre un
    fondo claro se usan los colores del sitio. Íconos nuevos: `handshake`,
    `clock`, `archive`, `brain`.
  - **Nunca una foto de relleno**: nace sin fotografías; una foto pendiente es
    un MARCADOR sólo en la vista previa (`img(…, preview)`); en público la
    columna de fotos desaparece. La foto exige texto alternativo para guardar.
  - Cuadrícula sin tarjetas: 1 columna en el móvil, 2 en tableta, 3 (o 2) en
    escritorio. Aparición escalonada; «normal» añade el giro lento del contorno;
    con «Reducir movimiento», nada se mueve. El selector general de «Animación»
    no se muestra para este bloque (tiene su intensidad propia).
  - **Esquema 11 → 12**: `shapeSite(raw, { draft })`. En el BORRADOR (lo pasa
    `hydrate`) entra VISIBLE después del «Cómo funciona» que se ve (`process` o
    `steps` habilitado) y, como propuesta, oculta (no borra) «Beneficios» y
    «Tecnología y arquitectura» guardando sus ids en `content.replaced` —el
    editor ofrece «Restaurar los bloques reemplazados»—. En lo PUBLICADO entra
    OCULTO y nada más cambia: el sitio en vivo sigue igual. Leer no escribe en la
    base. Un enlace del menú que apunte a un bloque oculto deja de pintarse (así
    funciona `resolveButton`): se avisa en el editor.
  - **Publicar publica el borrador SANEADO** (`draft = published = cur.draft`),
    no el JSON crudo: así una migración que sólo toca el borrador llega tal como
    se vio en la vista previa. La versión guardada queda en el esquema actual.
  - Asistente de redacción: `highlight` y `closing` en `TEXT_KEYS`; nunca toca
    fotos ni `replaced`.
  - Pruebas: sección 1af de `test:platform-site` (476 puras; 52 con base) y
    Chromium sobre el componente a 1280/820/390 con marcadores, con fotos y sin
    fotos, y sobre el editor (agregar, desactivar, reordenar, quitar, colores,
    destacado inválido, restaurar).
- **Videos siempre en reproducción y sin mandos (v4.1430).** Pedido explícito
  del cliente: el video de la portada y el de «Qué es» SIEMPRE en reproducción,
  en bucle, sin sonido y sin ningún mando visible (ni pausa, ni reproducir, ni
  sonido, tampoco al pasar el cursor). Portada: `playButton`/`allowUnmute`/
  `controls` en `false` de fábrica y `alwaysPlay: true` (arranca también con
  «Reducir movimiento» o ahorro de datos). «Qué es» en modo ambiente: el botón de
  sonido sólo con `video.soundButton` (de fábrica `false`). Esquema 10 → 11: una
  vez, sobre borrador y publicado, deja la portada sin mandos y «Qué es» en
  ambiente sin botón de sonido; después, lo que se habilite en «Mandos del
  video» (editor de cada bloque) se respeta. Sin mandos, un inicio bloqueado por
  el navegador muestra la portada SIN botón y se reintenta con el primer toque,
  tecla o desplazamiento; un video que pausa el sistema vuelve a andar. La
  landing de «Rotario ayuda a Rotario» comparte el reproductor y CONSERVA su
  botón (`soundButton: true` en `heroVideoOf`).
- **Recurso multimedia del Hero (v4.1429).** La columna derecha de la portada
  se administra desde Páginas y contenido → «Portada» → apartado «Recurso
  multimedia del Hero» (`src/components/admin/platform-site/HeroMediaFields.tsx`).
  **Diagnóstico previo:** la ventana era HTML/CSS/SVG (`ProductVisual` dentro de
  `BrowserFrame`), sin captura ni datos; el Hero ya admitía `visual: product |
  image | none`; el video de «Qué es» (v4.1384) ya resolvía YouTube/Vimeo/archivo
  con `resolveEventVideo`; borrador → vista previa responsive → publicación con
  versión inmutable → reversión ya existían. Nada paralelo: se extendió el
  contenido del bloque `hero`. **Modelo** (`server/lib/platformSiteSpec.js`):
  `visual` ∈ `HERO_VISUALS` (`product` de fábrica y para todo lo guardado,
  `image`, `video`, `none`); `video` (`shapeHeroVideo`: url aceptada por
  `videoKind`, `mediaId`/`fileName`/`size` del archivo de la Biblioteca —sólo
  referencias, nunca el archivo—, `poster`, `title`, `autoplay`/`loop`/
  `startMuted`/`playButton`/`allowUnmute`/`pauseOffscreen` en `true` y
  `controls` en `false` de fábrica, `captionsUrl`); `media` (`shapeHeroMedia`:
  `frame` `browser`/`clean`/`none`, `aspect` 16:9/4:3/1:1/`auto`, `fit`
  cover/contain, `focalX/Y`, `mobile` `same`/`poster`/`image`, `mobileImage`).
  Lo no elegido se CONSERVA. Una portada con imagen guardada antes de v4.1429
  (sin `media`) se sanea a `clean` + `auto`: se sigue viendo como antes (sin
  barra, proporción del archivo). Sin migración de esquema: los valores de
  fábrica bastan. **Resolución** (`heroVisual`, pura): video sin archivo o
  imagen sin URL → en público la ventana original, en vista previa un aviso; la
  imagen para móviles sin archivo → «el mismo recurso». **Público**
  (`src/components/platform-site/HeroMedia.tsx`): `HeroOriginalWindow` es la
  ventana original (movida desde `PlatformSiteView`) y el RESPALDO; el contenedor
  `browser` es el mismo `BrowserFrame` y el recurso reemplaza sólo la
  ilustración. El `<video>` va `muted playsInline` (nunca pantalla completa
  automática), se monta al acercarse (`IntersectionObserver`) y nunca retrasa el
  texto; si `play()` se rechaza, o con «Reducir movimiento» o ahorro de datos
  (`constrainedConnection`), se ve la portada con un botón grande; botones
  discretos de pausa (abajo izquierda) y sonido (abajo derecha), visibles con el
  cursor, el foco y siempre en táctiles; con «controles» se usan los nativos.
  Fallo del video → la portada; sin portada → la ventana original. En el móvil
  con `poster`/`image` el video NO se descarga. **Biblioteca:** el selector pinta
  cada video con fotograma, nombre, duración, resolución, tamaño y fecha
  (`VideoTile`); `DELETE /api/media/:id` responde 409 `MEDIA_IN_USE` si el sitio
  (publicado o borrador) usa el archivo (`mediaUsageIn` + `mediaUsage`, por URL
  sin consulta o por `mediaId`) y la Librería pide confirmar y reintenta con
  `?force=1`. **Aislamiento:** vive en la fila única `PlatformSite`, sin
  `clubId`; ningún sitio de club o distrito lo lee. El componente es reutilizable
  (`HeroMediaView` no depende del sitio) pero no se habilitó en otros sitios.
  **Cómo administrarlo:** Sitio institucional → Páginas y contenido → «Portada»
  → «Recurso multimedia del Hero» → Video personalizado → «Subir video» /
  «Biblioteca de medios» / enlace → imagen de portada → contenedor, aspecto y
  encuadre → reproducción → móvil → vista previa en vivo (Escritorio/Móvil) →
  Guardar borrador → «Vista previa» (escritorio, tableta, móvil) → Publicar.
  «Restaurar ventana original» vuelve a `product` sin borrar el video. Lo
  comprueba `test:platform-site` (sección 1ae).
- **Video institucional en «Qué es» (v4.1384).** `about.content.visualType`
  (`cards` / `image` / `video`, `ABOUT_VISUAL_TYPES`) y `about.content.video`
  (url, portada con alt, título accesible, aspecto 16:9/4:3/1:1, controles,
  automático, bucle, `startMuted`, pantalla completa, subtítulos .vtt). Lo no
  elegido se CONSERVA (las tres tarjetas y la imagen siguen guardadas). El
  servidor sólo guarda enlaces de YouTube, Vimeo o un archivo de video por https
  (`videoKind`); el navegador los resuelve con `resolveEventVideo`
  (`src/lib/eventVideo.ts`, el de los eventos) y el reproductor es
  `InstitutionalVideo.tsx`: el MISMO marco que la portada (`BrowserFrame`, que
  ahora usa también `ProductVisual`), portada diferida, iframe/`<video>` sólo al
  pulsar (o al entrar en pantalla si es automático: siempre sin sonido y nunca con
  «Reducir movimiento»), `preload="metadata"`, YouTube sin cookies, error con
  enlace de respaldo. Sin video, en público se ven las tarjetas (`visual =
  'cards'`) y en la vista previa un aviso (`video-pending`). El editor
  (`VideoFields`) sube a la Biblioteca (`uploadMediaFiles`), elige de ella
  (`MediaPicker mediaType="video"`) o enlaza, con vista previa en vivo del mismo
  reproductor. Esquema 7 → 8: «Qué es» pasa a «Video institucional» una vez,
  salvo si mostraba una imagen. **Cómo cargar el video:** Sitio institucional →
  Páginas y contenido → «Qué es Club Platform» → Tipo de contenido visual: Video
  institucional → «Subir video» / «Biblioteca de medios» / pegar el enlace →
  portada y ajustes → Guardar borrador → Vista previa → Publicar.
- **Video en modo ambiente (v4.1385).** `video.mode`: `ambient` (de fábrica,
  también para lo ya guardado) o `player` (`VIDEO_MODES`). Ambiente =
  `AmbientVideo` en `InstitutionalVideo.tsx`: `<video autoPlay muted loop
  playsInline>` SIN `controls` (no hay línea de tiempo ni duración), o el
  iframe de YouTube/Vimeo con `controls=0`, `mute=1`, `loop=1` y
  `pointer-events: none` (así el proveedor no muestra su barra al pasar el
  cursor). Sonido: un botón propio que aparece con `group-hover` y con el foco,
  visible siempre en táctiles (`@media (hover: none)`); en YouTube y Vimeo manda
  la orden por `postMessage` (`enablejsapi=1`). Se monta cerca de la pantalla y
  se pausa fuera de ella. Pedido explícito: SIEMPRE en reproducción, también con
  «Reducir movimiento» (en «Reproductor» sí se respeta). Verificado con un MP4
  real en Chromium: reproduciendo, sin sonido, en bucle y sin controles.
- **«Qué es» con la textura gris (v4.1402).** El fondo de fábrica del bloque
  `about` pasa de `white` a `gray` (`bg-rotary-concrete`, el de «Preguntas
  frecuentes»). Esquema 9 → 10: sólo el `about` que seguía en `white`; otro
  fondo elegido a mano se respeta, y ya en esquema 10 volver a blanco también.
  Como `hydrate` reaplica `shapeSite` al borrador Y a lo publicado, el cambio se
  ve en el sitio público sin volver a publicar.
- **Open Sans en todo (v4.1381).** El sitio salía en la fuente del sistema: su
  raíz usa `font-sans` y la familia `sans` de Tailwind no estaba definida, así
  que le ganaba al `body` en Open Sans. Ahora `tailwind.config.js` define
  `fontFamily.sans` con Open Sans primero (regla de TODO el proyecto, ver
  CLAUDE.md), y `how-we-work.module.css` fija `--site-body-font` y
  `--site-heading-font` en Open Sans. Barrera `check:fonts` en `prebuild`, y el
  e2e comprueba que cada texto de cabecera, contenido y pie se pinta en Open Sans.
- **Submenús en el menú principal (v4.1376).** `nav.links[].children` (un
  nivel, `NAV_CHILDREN_MAX` = 16), cada hijo con su acción de la misma lista
  cerrada. Un padre con hijos puede quedar en «Sin acción»: se guarda si tiene
  destino propio o algún hijo válido, y se pinta si él o algún hijo resuelve
  (`chrome.nav[].children`, padre con `href: ''`). `NavDropdown` copia el
  comportamiento y el estilo del desplegable del `Navbar` (puntero, clic,
  Escape, clic fuera, tarjeta blanca redondeada); en móvil, `MobileNavGroup`.
  `chromeForPath` también vuelve `/#ancla` las anclas de los hijos. Editor:
  `SubLinks` dentro de cada enlace de «Diseño → Menú».
- **Orden, incluidos a mano y el dominio de los distritos en la franja (v4.1375).**
  `logos.order` (orden manual; lo no ordenado va después por nombre) e
  `includeIds` (sitios mostrados aunque no cumplan el criterio: basta con que
  tengan logotipo; `excludeIds` manda sobre incluir). Los incluidos se leen con
  `forcedLogoSites` y viajan a `resolvePage` como `sources.logoSites`. **El
  dominio de un sitio de distrito vive en `District.domain`**, no en su fila de
  `Club` (regla v4.744 de «El dominio propio de un sitio»): `siteRows` lo cruza
  con `DISTRICT_SITE_SQL` + `pickDistrictSite`, el MISMO criterio de `by-domain`
  (memoria de 60 s). Sin eso, el Distrito 4281 figuraba «sin dominio propio».
  El motivo de cada sitio lo da `siteReason` (puro). El recorte de logotipos
  (`/public/logo/:id`) acepta cualquier sitio con logotipo guardado.
- **El contacto es una página propia: `/contacto` (v4.1374).** Pedido: quitarlo
  de la portada y hacerlo «como en los demás sitios». `PlatformContactPage`
  copia la estructura de `src/pages/Contacto.tsx` (encabezado
  `PAGE_HEADER_BACKGROUND`, tarjetas sobre `bg-rotary-concrete`, formulario +
  columna lateral, preguntas frecuentes) con el `ContactForm` del sitio
  institucional. `/contacto` es una herramienta (`PLATFORM_TOOLS`) dentro de la
  plantilla persistente: en clubplatform.org pinta la de Club Platform, en un
  club la suya de siempre (`PlatformToolPage` → `embedded`). Esquema 3 → 4: el
  contenedor `contact` de la portada se OCULTA (no se borra): sus textos
  (`contactContent`) alimentan la página y `publicLead`, que ya no exige que esté
  visible. Una acción `contact` sin contenedor visible lleva a `/contacto`.
  `GET /public/contact` da los textos y las preguntas publicadas (`contactFaq`).
- **La franja se configura y ya no deja sitios por fuera (v4.1373).**
  `secondsPerLogo` (2–15, de fábrica 6) y `height` (28–96 px, de fábrica 44) en
  `LOGO_STRIP`; `excludeIds` = los que se ocultan en modo automático. El
  editor (`LogoSitesManager`) lista TODOS los sitios con
  `GET /admin/sources/logo-candidates` (`logoCandidates`): «En la franja»,
  «Ocultos» y «Faltan» con el motivo (`sin_logo`, `sin_dominio`,
  `en_construccion`, `inactivo`). **«Activo» es lo de `normalizeSiteStatus`**:
  todo lo que no sea en construcción ni inactivo (`published`, `production` o
  vacío incluidos). `ecosystemSites` filtraba `status = 'active'` y dejaba
  fuera sitios públicos; lo mismo afectaba a «Sitios del ecosistema».
- **La franja va en UNA línea y las ruedas de Rotary salen iguales (v4.1372).**
  Pedido explícito, por manejo de la marca de Rotary: nunca varias filas, nunca
  una rueda más grande que otra, nunca un nombre largo encogido. Por eso: la
  tira SIEMPRE se mueve (no se detiene con «Reducir movimiento», que dejaba
  una cuadrícula; se pausa con el puntero o el foco) y se repite hasta
  `LOGO_MIN_PER_LAP` elementos por vuelta; todos los logotipos a la misma
  altura (`h-14 md:h-16`) sin `max-width`; y cada logotipo pasa por
  `GET /public/logo/:id`, que lo descarga (sólo el logotipo GUARDADO de un sitio
  activo, sólo https de host público —`logoHostAllowed`—, 8 s, 8 MB), recorta
  su margen con `sharp().trim()` y lo entrega a 160 px de alto con caché de CDN.
  Si falla, el navegador vuelve al original.
- **Franja de logos (v4.1371).** Contenedor `logos` (uno por página). Modo
  `auto` (de fábrica): TODOS los sitios de `ecosystemSites()` —`Club` activo
  con dominio propio que no es `*.clubplatform.org` ni `*.vercel.app`— que
  tengan logotipo (`logosFor`: `https://…` o ruta `/…`); `selected`: los
  `siteIds` elegidos. Sin ningún logotipo no se pinta. Con 5 o más se desplaza
  (CSS `cp-logos-mover`, la lista duplicada con la copia `aria-hidden` y fuera
  del orden de tabulación; pausa con el puntero o el foco; quieta con «Reducir
  movimiento»); con menos, fila centrada. `sourcesFor` carga todos los sitios
  si hay una franja automática. Esquema 2 → 3: se inserta UNA vez bajo la
  portada; en el esquema 3 quitarla o moverla se respeta. Sólo viajan nombre,
  logotipo y enlace público.
- **La portada usa el fondo de «Somos gente de acción» (v4.1370).** El
  `hero` nace con `background: 'geo'` (`SITE_ACTION_BG`, la MISMA constante que
  `ActionSection` de los sitios de distritos y clubes). Esquema 1 → 2: al sanear,
  un hero de un sitio en esquema 1 que conservaba `navy` (el valor de fábrica
  anterior) pasa a `geo`, en borrador y publicado, sin republicar; en el esquema 2
  cualquier fondo elegido se respeta. Un cambio de valor de fábrica que deba
  llegar a sitios ya creados se hace así: sube `SITE_SCHEMA_VERSION` y migra
  sólo lo que sigue en el valor viejo.
- **La plantilla del dominio público es PERSISTENTE (v4.1369).** En App.tsx,
  `/`, `/agendar-capacitacion`, `/mi-capacitacion/:token` y `*` cuelgan de la
  ruta de diseño `PlatformHostLayout` (transparente en otros dominios, sin
  descargar nada). En el dominio del sitio en vivo, `PlatformShellLayout` monta
  UNA vez barra, cabecera y pie, y sólo cambia `<main>`: lo que carga se ve
  dentro de él (`ContentLoading`), nunca a pantalla completa. Las páginas
  pintan sólo `PlatformSiteBlocks` y comunican su `chrome` (`setPageChrome`);
  fuera de la portada, las anclas de la portada se vuelven `/#ancla`
  (`chromeForPath`). Lo público pedido se recuerda en la pestaña
  (`fetchPublic`/`cachedPublic`, `platformHost.ts`). Antes cada página montaba
  su plantilla y un cargador de pantalla completa: la página quedaba en blanco.
  Una ruta nueva del sitio que deba compartir la plantilla va DENTRO de esa
  ruta de diseño. La prueba e2e fija que barra, cabecera y pie sean los mismos
  nodos tras navegar.
- **`HashRedirector` sólo toca `#/ruta` (v4.1369).** Convertía cualquier ancla
  en ruta: `/#que-es` → `/que-es` → «Página no encontrada».
- **«Comprobar» revisa la raíz Y www (v4.1364).** Vercel redirige una
  variante a la otra cuando una es la principal (el 2026-11-28,
  `clubplatform.org` → 308 → `www.clubplatform.org`). Una comprobación que
  sólo mira la raíz y trata toda redirección como «no llega» reporta un fallo
  con el dominio bien conectado. `sameSiteRedirect` acepta raíz ↔ www y nada
  más: una redirección al panel u otro sitio sigue siendo «no llega».
- **Un AAAA bloquea el certificado (v4.1365).** Vercel no sirve dominios propios
  por IPv6, y Let's Encrypt prueba IPv6 primero: un registro AAAA heredado del
  aparcamiento del registrador hace que la emisión falle con
  `http_pretest_domain_not_resolving_to_vercel_error` aunque el A ya apunte bien.
  Mientras no hay certificado, Vercel entrega uno genérico y el navegador ve
  `CERT_HAS_EXPIRED`. «Comprobar» revisa los AAAA y lo explica (`domainHint`).
- **El dominio principal en Vercel debe ser la RAÍZ**, con `www` redirigiendo
  a ella: la canónica, el sitemap y el robots del sitio usan
  `https://clubplatform.org/`. Si Vercel deja `www` como principal, la
  canónica apunta a una dirección que redirige.
- **Analíticas**: entrada `platform-site` con `exactHostnames` (filtro
  `inListFilter` de host exacto + `pagePath` que no empiece por `/admin`). El
  conteo propio (`PlatformSiteDaily`) no guarda IP, sólo cuenta el sitio en vivo
  y descarta peticiones con sesión del panel.

## Flujo y roles

Borrador → Vista previa → Revisión → Publicación.

| Rol | Puede |
|---|---|
| Administrador central | Todo: crear, editar, revisar, publicar, revertir, dominio, accesos, solicitudes |
| Editor del sitio institucional | Editar el borrador, enviarlo a revisión, gestionar solicitudes |
| Revisor | Ver el borrador, aprobar o pedir cambios (con motivo) |
| Sin acceso | 403 en el servidor |

Editor y revisor se conceden por correo a cuentas existentes («Accesos»).
Entran por la dirección directa `/admin/sitio-institucional`: la entrada del
menú sólo se pinta al administrador central.

## Uso

1. Panel central → «Sitio web de Club Platform» → **Crear sitio institucional**.
2. «Páginas y contenido»: editar contenedores, verificar capacidades, elegir
   sitios del ecosistema. **Guardar borrador**.
3. «Diseño» (correo de contacto, cabecera —logotipo y botones—, orden del menú, pie) y «SEO» (título, descripción,
   imagen para compartir).
4. «Vista previa» en escritorio, tableta y móvil.
5. Administrador central: **Guardar y publicar**. Un editor: guardar → enviar a revisión → un administrador publica.
6. «Dominio»: comprobar conexión y, con autorización, **Activar el sitio público**.
7. Ante un error: «Versiones» → **Revertir a ésta**, o «Dominio» → desactivar.

## Pendientes para publicación (requieren autorización, no se hicieron)

Estado al 2026-11-28: los dominios YA están en el proyecto `rotary-clubs-website`.
`www.clubplatform.org` apunta por CNAME a Vercel; `clubplatform.org` sigue con el
registro A del aparcamiento del registrador (`2.57.91.91`, DNS `dns-parking.com`):
hay que cambiarlo a `76.76.21.21`, en el proveedor del dominio.

1. **Mover `clubplatform.org` y `www.clubplatform.org`** del proyecto de Vercel
   `saas-landing` al proyecto `rotary-clubs-website`. Hasta entonces, activar el
   sitio no tiene efecto visible: la pestaña «Dominio» lo detecta y lo dice.
2. Validar y marcar como verificadas las capacidades de «Soluciones».
3. Revisar los textos iniciales (son la propuesta editorial del encargo) y las
   respuestas de las preguntas frecuentes.
4. Subir la imagen para compartir y, si se quiere, capturas reales del producto
   (la portada usa por omisión una representación esquemática, no una captura).
5. Configurar el correo de contacto y elegir, con permiso de cada club, los
   sitios del ecosistema que se muestran.
6. Decidir si el widget global de chat debe mostrarse en el sitio institucional.
7. No construido: traducción por idioma del contenido (hoy un idioma por sitio),
   entrada de menú para editores y revisores, e instalación de agentes del
   Command Center sobre este sitio (el asistente usa el enrutador de modelos).

## Pie institucional con el patrón de My Rotary (v4.1386)

El pie del sitio institucional (y SÓLO de él: `SiteFooter` de
`PlatformSiteView.tsx`; los sitios de clubes, distritos y eventos usan
`src/sections/Footer.tsx`, que no cambia) reproduce el `rwc-footer-v2` de
my.rotary.org, medido en su hoja de estilos:

| Elemento | Valor |
|---|---|
| Banda principal | `#0C3C7C`, texto blanco, contenido `box-content` de 1200 px con 40 px laterales (20 px bajo 992 px) y 40 px verticales |
| Desde 992 px | un tercio logotipo + redes, dos tercios menú en fila alineado a la derecha, 32 px entre enlaces |
| Menú | 14 px negrita, alto de línea 25 px, subrayado de 1 px (`inset 0 -1px`) al pasar el cursor, ícono externo a 8 px |
| Texto complementario | 18 px, separado por una línea vertical de 1 px con 12 px a cada lado |
| Redes | íconos de 24 px separados 20 px, 36 px arriba y abajo (0 abajo desde 992 px) |
| Franja | `#323C44`, 16 px verticales, copyright 14/24 px; enlaces legales con «|» y 32 px |

Lo que es de Club Platform: logotipo (blanco, https), titular del copyright
(«Club Platform» de fábrica; el texto admite `{año}` y `{titular}`), menú PROPIO
(no se llena con los contenedores de la portada) y redes PROPIAS. De fábrica:
«Comunícate con nosotros» → `/contacto`, «Club Platform» → `/` y «Rotary.org»
externo. Sin redes: no se reutilizan perfiles de Rotary International. Política
de Privacidad y Condiciones de uso no se muestran hasta tener destino (no
existen esas páginas). No hay botón de cookies. La nota legal va bajo el
copyright.

- Datos: `settings.footer` → `style` (`myrotary` | `classic`, el anterior),
  `links[]` con `enabled`/`newTab`/`externalIcon`, `logoUrl`, `logoHeight`,
  `label`, `social[]` (lista cerrada `FOOTER_SOCIAL`, sólo https), `holder`,
  `copyright`, `privacy`/`terms` (acciones), `colors` (hex, con respaldo) y
  `layout` (acotado a `FOOTER_LIMITS`). Migración de esquema 8 → 9: pone los
  enlaces de fábrica sólo si el pie no tenía ninguno.
- Íconos: `src/components/platform-site/SocialIcons.tsx` (Simple Icons, CC0).
- Panel: «Diseño y personalización» → «Pie de página», con la vista previa en
  vivo que pinta el MISMO `InstitutionalFooter`.
- Pruebas: 24 comprobaciones en `test:platform-site` y 22 en el e2e (colores,
  fila/columna por ancho, 1200 px, copyright con el año, sin desborde, edición
  con vista previa).

## «Soluciones → Distritos» y la plantilla de páginas de soluciones (v4.1437)

Página para distritos rotarios en `clubplatform.org/soluciones/distritos`,
construida DENTRO del mismo motor de páginas y contenedores: no es una landing
fija ni un sistema de diseño aparte. El menú gana «Soluciones → Distritos».

- **Datos de fábrica**: `server/lib/platformDistrictPage.js` (sólo datos: la
  página, sus siete bloques con el texto del encargo, y el padre/hijo del
  menú). `defaultSite()` la incluye (`withDistrictPage`).
- **Siete bloques**: `hero` (01), `purpose` (02), `capabilities` (03),
  `ecosystem` (04), `cases` (05), `support` (06) y `faq` (07). Los cinco tipos
  nuevos son `single: true` y sirven para las próximas páginas de soluciones
  (clubes, Rotaract, eventos…): basta con otra página con esos contenedores.
- **Direcciones anidadas**: `slugifyPath` admite hasta 3 niveles
  (`PAGE_PATH_SEGMENTS`). Los nombres reservados se validan contra el PRIMER
  nivel. El editor escribe con `slugifyPathTyping`, que deja la «/» final
  mientras se teclea. En el host de la plataforma, el comodín `RutaLibre` de
  `App.tsx` ya entrega cualquier ruta a `PlatformSitePage`.
- **Esquema 13 → 14** (sólo el BORRADOR): `addDistrictPage(pages, settings)`
  es idempotente. Reutiliza una página con slug `soluciones/distritos` o
  `distritos`, o la inserta si hay menos de 12. En el menú, busca un padre
  «Soluciones» y le agrega «Distritos» (o reapunta un hijo «Distrito…»). Si el
  padre tenía destino propio y no tenía hijos, ese destino queda como primer
  hijo, «Todas las soluciones». Si no hay padre, inserta uno en la posición 1.
  Lo publicado no cambia hasta que se publique.
- **Lo que no se anuncia**:
  - Una categoría de `capabilities` se publica sólo si está `verified`. El
    esquema de IA acompaña a su categoría (`ai.itemId`): si ella no sale,
    él tampoco.
  - Los asistentes llevan `status`: `available`, `pilot` («En piloto») o
    `upcoming` («Próximamente»). Marketing y analítica nacen en piloto.
  - Una experiencia de `cases` sale sólo si está `authorized`. Nacen las tres
    del Distrito 4281 SIN autorizar y sin imagen.
  - Las fotos de 02 y 06 son marcadores en la vista previa y nada en público.
- **SEO**: el título de página admite 80 caracteres y la descripción 200 (el
  título del encargo tiene 72). `pageStructuredData(site, page, host)`
  devuelve el grafo de la organización en la portada y suma un `FAQPage` en
  cualquier página cuya sección de preguntas tenga `structuredData` (de
  fábrica, `false`; la portada no cambia). Lo usan el controlador y
  `platformSiteServe.js`. Imagen para compartir por página en la pestaña SEO.
- **Renderizador**: `src/components/platform-site/SolutionBlocks.tsx`.
  `PlatformSiteView` le pasa `Section`, `SiteButton`, `SiteImage` y
  `SmartLink` en `parts` (sin importarse en círculo).
  - Rotary en Acción: un SVG (viewBox 1000×640) en escritorio y tableta, y una
    secuencia vertical en HTML en el celular. Una máquina de cinco pasos
    ilumina uno a la vez. Los pulsos se mueven con una transición CSS de
    `transform`. Se detiene con `prefers-reduced-motion`, fuera de pantalla
    (`IntersectionObserver`) o con `motion: false`. Los pasos siempre se leen
    en la lista.
  - Continuidad: un diagrama en HTML/CSS con un pulso dorado secuencial.
    Respeta la animación del bloque.
- **Medición**: `trackSite(event, params)` usa `gtag` sólo si existe y nunca
  rompe la página. Eventos: `platform_hero_cta`, `platform_solution_cta` y
  `platform_solution_case`. Sólo el texto del botón y la ruta; ningún dato
  personal.
- **Editor**: `src/components/admin/platform-site/SolutionFields.tsx`. Los
  ayudantes llegan en `parts`; el botón es una FUNCIÓN (`boton(...)`), no un
  componente creado en el render, para no perder el foco. La sección de
  preguntas gana «Antetítulo» y el interruptor de FAQPage.
- **Pendiente del cliente** (no se inventa):
  - Medios: video o imagen de la portada, foto de 02, foto de 06 y capturas
    reales de los casos.
  - Verificar las ocho categorías.
  - Autorizar los tres casos.
  - Confirmar el estado de los seis asistentes.
  - Confirmar los enlaces a rotary4281.org.

## Cómo se probó

- `npm run test:platform-site`: 339 comprobaciones puras (v4.1379); con
  `TEST_DATABASE_URL`, 47 más contra Postgres.
- `npm run test:platform-site:e2e` (base local + `dist/`): 120 comprobaciones (v4.1381) —
  matriz de permisos por HTTP con tokens reales, borrador que no se filtra,
  vista previa, activación, formulario, reversión, y Chromium sobre el build:
  sitio público a 1440/820/390 px sin desborde, head resuelto sin JavaScript,
  panel, vista previa responsive y cero errores de consola.
