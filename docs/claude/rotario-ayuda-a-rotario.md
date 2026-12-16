## «Rotario ayuda a Rotario» — la landing de la campaña solidaria del Distrito 4281 (v4.1387)

Página pública `/rotario-ayuda-a-rotario`, **exclusiva del sitio del Distrito
4281**. Es el destino de los correos, WhatsApp y redes de la campaña. Toma el
marco de La Fundación Rotaria (Navbar, Footer, banda azul `geo-darkblue`,
`bg-rotary-concrete`, botón de píldora) y el CMS de siempre.

| Archivo | Qué es |
|---|---|
| `src/lib/solidarityCampaign.ts` | El CRITERIO, puro: contenido de fábrica, mezcla con lo guardado, a qué sitio pertenece, fase, contador, analítica |
| `server/lib/solidarityCampaign.js` | Espejo mínimo del servidor: sitio, publicación y tarjeta social (caché de 60 s) |
| `src/pages/RotarioAyudaARotario.tsx` | La página: once bloques y menú interno |
| `src/pages/admin/RotarioAyudaARotarioAdmin.tsx` | El editor (`/admin/rotario-ayuda-a-rotario`), dirigido por el esquema `GROUPS` |
| `public/images/rotario-ayuda-a-rotario-og.jpg` | Tarjeta social de fábrica, 1200 × 630, tipográfica |

**Reglas durables:**

- **No hay tablas nuevas ni endpoints nuevos.** El contenido vive en
  `ContentSection` (modelo de Prisma), página `rotario-ayuda-a-rotario`, una
  fila por bloque (`estado`, `hero`, `datos`, `causa`, `proposito`,
  `participar`, `reconocimiento`, `fechas`, `clubes`, `banco`, `faq`,
  `documentos`, `cierre`, `seo`). Se lee con `useCMSContent` y se escribe con
  `/admin/sections/batch-upsert`. Fotos y documentos van a la Biblioteca.
- **La página es de UN sitio.** `isSolidarityCampaignSite` (dominio o subdominio
  `rotary4281`, o sitio de tipo distrito que se declara 4281) decide en el
  navegador y en el servidor. En cualquier otro sitio la ruta pinta
  `RutaNoEncontrada` y el servidor responde 404. Por eso NO va en
  `STATIC_ROUTES` ni en `SYSTEM_NAV_SECTIONS`, que son de todos los sitios: el
  sitemap la suma en `listSitePages` sólo si está publicada.
- **Nace en BORRADOR.** Sin publicar, el público ve «no existe» y el servidor
  responde 404 + `noindex`. La vista previa se abre con `?vista-previa=1`
  (v4.1388): la sesión del panel NO sirve de llave, porque el panel vive en
  `app.clubplatform.org` y su sesión no existe en el dominio del sitio. El
  borrador no guarda secretos; protege de indexación y tráfico, no de lectura.
  Publicarla es una decisión de la administración distrital.
- **Los datos bancarios nacen SIN VALIDAR** (`banco.validado = false`): la
  tarjeta de consignaciones y «Copiar número de cuenta» no se montan hasta
  marcarlos en el panel.
- **Sin pago ni formulario, a propósito.** El recaudo lo hacen los tesoreros de
  los clubes. No agregar pasarela, donación ni registro de aportes aquí.
- **Nada inventado.** Sin foto no se pinta una de banco (la portada se centra
  sobre el azul); sin documento con URL real no hay botón de descarga y el
  bloque entero se oculta al público; el bloque de resultado sólo muestra lo
  que la administración escriba. Sin cifras de recaudo ni beneficiarios.
- **La fase se DERIVA** (`solidarityPhase`): `auto` pasa de activa a cerrada al
  vencer `fechas.limite`. «Finalizada» nunca llega sola. El contador es por
  DÍAS y por fechas de `America/Bogota`: no hay hora de cierre confirmada, así
  que el día límite entero cuenta como abierto.
- **Mezcla con lo de fábrica**: campo ausente → fábrica; campo guardado vacío →
  se respeta; las listas se toman ENTERAS (mezclarlas resucitaría la pregunta
  que alguien quitó).
- **SEO**: la tarjeta social la resuelve `seoServe.js` (los rastreadores no
  ejecutan JavaScript). `overrides.socialTitle` / `socialDescription` en
  `seoRender.js` son aditivos y los usa sólo esta página. Lo escrito a mano en
  `SeoPageMeta` sigue mandando. Los metadatos de fábrica están en los DOS
  archivos del criterio: cambiar uno es cambiar el otro. La canónica sigue la
  convención del sitio (`siteOrigin`), no se fuerza `www`.
- **`useSEO` no retira un `noindex` que puso**: por eso mientras carga no se le
  pasa `noindex`, y al quedar publicada la página reescribe `robots`.
- **Analítica**: `trackSolidarity` manda a `gtag` (GA4 del sitio) los eventos
  `solidarity_campaign_*` con los `utm_*` de la visita. En borrador no se
  cuenta la visita. Ninguno es un aporte confirmado: no marcarlos como
  conversión de aporte.
- **Sin menú propio ni franja de vista previa sobre la portada** (v4.1389, a
  pedido del cliente): la página empieza en la portada. Las anclas siguen
  vivas (`ANCHORS`) y usan `scrollMarginTop` MIDIENDO el alto de la barra del
  sitio, que cambia con el aviso de vencimiento. No reintroducir el menú
  interno sin que lo pidan.

- **Video bajo el título (v4.1390).** `hero.video` (YouTube, Vimeo o archivo
  https de la Biblioteca), `hero.videoModo` (`ambiente` de fábrica /
  `reproductor`), `hero.videoPortada`, `hero.videoTitulo`. Se pinta con
  `InstitutionalVideoPlayer` de Club Platform —el MISMO reproductor y marco—,
  que ahora acepta `address` para la barra del marco (aquí `rotary4281.org`; sin
  `address` sigue diciendo `app.clubplatform.org`). Un enlace que
  `resolveEventVideo` no resuelve NO se pinta (el editor avisa). Con video, la
  portada va centrada y la foto lateral no se muestra (queda guardada).
  Verificado con un MP4 en Chromium: debajo del H1, reproduciendo, sin sonido,
  en bucle, sin controles, escritorio y móvil sin desplazamiento horizontal.

- **Sin la franja de datos bajo la portada (v4.1391, a pedido del cliente).**
  Se retiró el bloque 02 de la página y del editor. La fila `datos` sigue en el
  criterio (de fábrica y si estuviera guardada) pero ya no se pinta. Los datos
  siguen en sus bloques: monto en «Cómo participar», fechas en «Fechas
  importantes». No reponer sin que lo pidan.

- **Sin avisos de vista previa ni bloques vacíos (v4.1392, a pedido del
  cliente).** No hay franjas amarillas de «Vista previa» en la página. El bloque
  de documentos NO existe sin documentos (tampoco en la vista previa) y la
  aclaración sobre los tesoreros sólo se pinta DENTRO de la tarjeta bancaria
  (cuando los datos están validados), nunca suelta. El estado de cada cosa se
  consulta en el panel.

- **La portada con video cabe en la primera pantalla (v4.1393).** Con video,
  relleno `pt-6/md:pt-7` y márgenes menores. El ancho del video lo acota
  `heroVideoMaxWidth(heroTop)`: `clamp(18rem, (100svh − heroTop −
  HERO_TEXT_RESERVE − FRAME_BAR) · 16/9, 48rem)`, donde `heroTop` es dónde
  EMPIEZA la portada (medido: barra superior + menú + avisos) y
  `HERO_TEXT_RESERVE = 385` el texto de la portada. Medido en Chromium: los
  botones quedan 32 px por encima del borde a 1024×768, 1280×720, 1366×768,
  1440×900 y 1536×864 (a 1920×1080 el video llega a su tope de 48rem). En
  móvil el video va a todo el ancho y los botones quedan debajo, a propósito.
  Si se agranda el título o la descripción, recalcular la reserva.

- **El video suena (v4.1394, a pedido del cliente).** `hero.videoSonido`:
  `activado` (de fábrica) / `silencio`. `InstitutionalVideoPlayer` recibe
  `withSound` y lo pasa a `AmbientVideo`: con sonido, el botón queda SIEMPRE
  visible (sin `withSound`, Club Platform sigue igual: sólo al pasar el cursor).
  ⚠️ Los navegadores bloquean el audio automático sin una interacción previa: si
  `navigator.userActivation.hasBeenActive` es falso, el video arranca en
  silencio y escucha el PRIMER `pointerdown`/`keydown`/`touchstart` de la
  página para encender el sonido; si la persona ya pulsó el botón de sonido, no
  se reactiva solo. Si `play()` con sonido se rechaza, se vuelve al silencio
  sin detener el video. Verificado en Chromium simulando un visitante sin
  interacción (arranca en silencio, suena tras un clic) y uno con interacción
  (suena desde el inicio). No es posible que suene «solo» al llegar desde un
  enlace: es una restricción del navegador, no del sitio.

- **La foto de «Nuestra causa» va DEBAJO de la frase destacada (v4.1395, a
  pedido del cliente).** Mismo campo `causa.imagen`; sólo cambia el orden.

- **Formulario de contacto (v4.1396, a pedido del cliente).** El botón
  principal del CIERRE (`cierre.ctaPrincipal`, de fábrica «Escríbenos para más
  información») abre `SolidarityContactDialog`
  (`src/components/solidarity/`), sobre el `Dialog` de `ui`. Envía a
  `POST /api/leads/submit` —el MISMO endpoint del formulario de Contacto— con
  el `clubId` del sitio y `source = 'rotario_ayuda_rotario'` (etiqueta en
  `Leads.tsx`); el motivo, el club y el rol van en `message` (para que el aviso
  por correo los muestre) y en `metadata` junto a los utm y la autorización de
  datos con fecha. Sin tablas ni endpoints nuevos. Campo trampa oculto contra
  bots. NO es un formulario de aporte: el recaudo sigue siendo del tesorero.
  El botón de la PORTADA sigue llevando a «¿Cómo puedes ayudar?».
- **Textos de fábrica que cambian (`LEGACY_DEFAULTS`).** Si lo guardado es
  EXACTAMENTE el texto de fábrica anterior, al leer se toma el nuevo; lo
  escrito a mano se respeta. Así cambió el botón del cierre y la firma, que
  ahora es UNA línea («Gobernación 2026–2027 del Distrito 4281 de Rotary
  International, genera un impacto duradero.») y lleva `data-no-translate`:
  el traductor del sitio convertía «Create Lasting Impact» en «Crea un impacto
  duradero» y quedaba la frase repetida.

- **«Conoce la iniciativa» con enlace (v4.1397).** `hero.ctaSecundarioUrl`
  (campo `file` del editor: sube el PDF a la Biblioteca o acepta un enlace).
  Si empieza por http(s), el botón abre ese destino en una pestaña nueva
  (`target=_blank`, `rel=noopener noreferrer`, ícono y texto para lectores de
  pantalla) y mide `solidarity_campaign_document_download`; vacío, sigue
  bajando a `#sobre-la-campana`.

- **Enlace en el pie, «Realiza una Acción» (v4.1398).** El skin del pie es
  COMPARTIDO por todos los distritos (`/public/footer-skin?type=district`), así
  que el enlace NO se escribe en el skin: `Footer.tsx` lo agrega al pintar con
  `withSolidarityLink` (después de «Aporte Voluntario», sin duplicar) sólo si
  `isSolidarityCampaignSite` y la fila `estado` del sitio dice `publicada` (una
  consulta por visita, compartida y con tope de 8 s; ante error, no se muestra).

- **El video arranca SIEMPRE solo; «reproductor» = controles al pasar el
  cursor (v4.1399, a pedido del cliente).** La landing pinta siempre el modo
  `ambient` de `InstitutionalVideoPlayer`; `hero.videoModo === 'reproductor'`
  (de fábrica) le pasa `withControls`: `<video controls>` nativo (el
  navegador muestra la barra al pasar el cursor) o el iframe de YouTube/Vimeo
  con `controls=1` y sin `pointer-events:none`. El botón «Reproducir» ya NO se
  usa en esta landing. Con `withControls` el volumen es de la barra nativa
  (`onVolumeChange` manda; los cambios hechos por la página se marcan con
  `byPage` para no contarlos como elección) y sólo se muestra el aviso
  «Activar sonido» mientras el navegador mantenga el silencio. Un video pausado
  por la persona no se reanuda al volver a la vista (`pausedByPage`). Sin
  `withControls`, Club Platform y el modo «ambiente» siguen igual.

- **El enlace del pie SIEMPRE en el sitio 4281 (v4.1400, a pedido explícito
  del cliente).** Se retiró la condición de «publicada» de v4.1398: el enlace
  se agrega en el sitio del Distrito 4281 aunque la página esté en borrador (en
  ese caso lleva a «Esta dirección no existe»). Para que eso no pase
  inadvertido, el editor muestra un aviso de BORRADOR con «Publicar ahora»
  (guarda con `publicacion = 'publicada'`): en producción se vio que la «Fase
  de la campaña» (activa) se confundía con la publicación.

**Pendiente de la administración distrital** (no es código): logotipo oficial,
fotografías oficiales, presentación en PDF/PPTX, validar los datos bancarios y
las condiciones de la selección, publicar, y enlazar la página desde el menú
configurable del sitio.

## v4.1403 — el enlace lleva al dominio del Distrito, nunca al del panel

El enlace del pie («Realiza una Acción») era la ruta relativa
`/rotario-ayuda-a-rotario`. Visto el sitio desde `app.clubplatform.org` (vista
del panel, «Abrir Sitio»), el navegador la resolvía contra ese host y llevaba a
`app.clubplatform.org/rotario-ayuda-a-rotario`.

Ahora toda dirección pública de la página sale de `solidarityPublicUrl(club)`
(`src/lib/solidarityCampaign.ts`): `https://www.<dominio del club>` si es el de
rotary4281, y si no `https://www.rotary4281.org`. La usan el pie
(`withSolidarityLink`, que también CORRIGE el destino si alguien escribió el
enlace en el skin), el botón «Ver página» del editor y el botón de compartir.
**No volver a una ruta relativa para este enlace.**

## v4.1422 — la pregunta de la cuenta y el reporte del pago

Nueva pregunta de fábrica, después de «¿A través de quién debo realizar mi
aporte?»: «¿A qué cuenta se deben consignar los aportes y cómo se reporta el
pago?» (Banco de Occidente, ahorros 019848365, Colrotarios, NIT 805.007.478-9;
correo a finanzas@colrotarios.org con copia a secretaria4281.2627@gmail.com).

Como el FAQ ya estaba GUARDADO en producción, se agrega con una migración al
leer en `mergeSolidarityContent`: si las preguntas guardadas son EXACTAMENTE
las nueve de fábrica anteriores (`LEGACY_FAQ_V4_1421`, en orden), se toma la
lista nueva. Una lista editada a mano se respeta. Al guardar desde el editor
queda persistida.

Las respuestas se pintan con `RespuestaFaq`: salto de línea = renglón, línea en
blanco = párrafo, «• »/«* »/«- » al inicio = viñeta, correos → `mailto:`.
Siempre texto, nunca HTML.

## v4.1453 — ampliación del plazo al 30 de enero de 2027

Decisión de la administración distrital (a pedido de algunos clubes). La
presentación «Rotario ayuda a rotario V3» queda superada en las fechas.

- **Una sola fecha de cierre**: `fechas.limite` (fábrica `SOLIDARITY_DEADLINE =
  '2027-01-30'`). De ella salen la fase, el contador y cada `{fecha_limite}` de
  los textos (aviso, hito, rol de presidentes, FAQ, meta description y Open
  Graph). `resolveSolidarityDates` la reemplaza AL PINTAR («30 de enero de
  2027»; en el campo `fecha` de un hito, AAAA-MM-DD); el editor guarda la marca.
  El servidor (`solidarityPageFor`) la resuelve igual en la tarjeta social y
  ahora lee también la fila `fechas`. Sin hora de cierre confirmada: el 30 de
  enero entero cuenta como abierto (hora de Bogotá).
- **Lo guardado antes se actualiza AL LEER** (`needsDeadlineExtension` /
  `applyDeadlineExtension`, revisión `estado.revision = '2'`, `CONTENT_REVISION`
  en los dos archivos): fecha límite, hitos, pasos, nota de aportes
  adicionales, roles, selección del benefactor, texto de cierre, FAQ (las
  preguntas escritas a mano se agregan al final), SEO (la imagen se conserva) y
  una fase `cerrada` vuelve a `auto`. Los datos bancarios oficiales, si
  coinciden EXACTAMENTE, quedan validados. NO toca portada, valor del aporte,
  reconocimiento ni fotos. Al guardar desde el editor (que avisa y queda con
  «cambios pendientes») se persiste con revisión 2 y desde ahí manda lo escrito.
- **Documentos**: todo documento o enlace de «Conoce la iniciativa» publicado
  antes de la ampliación tiene las fechas anteriores: se RETIRA del público y
  queda en `documentos.retirados` (lista del editor, nunca se pinta). Reponer
  sólo una versión oficial corregida.
- **Bloques nuevos**: `aviso` (02b, debajo de la portada, sólo con la campaña
  activa; CTA baja a `#como-participar`) y `reporte` (después de los datos
  bancarios: requisitos, correos con `mailto:`, copiar cada uno, «Copiar todos
  los correos» y «Enviar reporte de aportes» con asunto). Sin formulario ni
  envío automático: el tesorero envía desde su correo. Eventos
  `solidarity_campaign_report_copy` / `_report_mailto`.
- **Códigos de control** (`clubes.codigos`): distribución del 22-11-2026,
  activación y validez, SIN cantidad por socio (la V3 no la dice).
- **Selección del benefactor**: `reconocimiento.seleccion` vacío = «Fecha de
  selección: Próximamente». No inferirla de la Lotería de Boyacá.
- **Línea de tiempo con estado** (`timelineStates`): `fecha` opcional por hito
  (AAAA-MM-DD, AAAA-MM o `{fecha_limite}`) → Realizado / Vigente / Próximo; sin
  fecha, «Por confirmar» (nunca realizado).
- Prueba: `npm run test:solidarity` (en `prebuild`).

**Pendiente de la administración distrital**: fecha de selección del
benefactor, cantidad de códigos por socio, hora de cierre (si la hay) y la
presentación oficial corregida con el 30 de enero de 2027.

## v4.1454 — corrección: cierre el 23 de diciembre de 2026, selección el 26

La administración envió la presentación oficial (diapositivas «Información
importante» y «¿Qué sigue?»): la fecha límite de reporte es el **23 de diciembre
de 2026** (no el 30 de enero de 2027 de v4.1453) y la selección del benefactor
el **26 de diciembre de 2026**, con la Lotería de Boyacá como referencia
(`SOLIDARITY_SELECTION`). Lo anterior de v4.1453 sobre la fecha única, el
`{fecha_limite}`, el aviso y el reporte sigue vigente; sólo cambian las fechas.

- `SOLIDARITY_DEADLINE = '2026-12-23'` y `CONTENT_REVISION = 3` en los DOS
  archivos. Lo guardado con revisión < 3 se actualiza al leer; los documentos
  sólo se retiran si lo guardado era anterior a la revisión 2.
- El hito de la selección tiene fecha (`2026-12-26`): ya no es «Por confirmar».
- Texto de la presentación: aporte «mínimo sugerido», al menos uno por socio
  activo; el correo de los códigos «llegó desde secretaria4281».
