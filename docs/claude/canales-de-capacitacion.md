# Canales de capacitación — v4.1423

Evolución del canal de la Librería de Medios (v4.954, ver
`carpetas-de-la-libreria-de-medios.md`). Capacitaciones administra los canales;
la Biblioteca es UNO de sus proveedores de contenido.

## Causa raíz que se reparó

`createChannel` insertaba SIEMPRE el slug `capacitaciones`, y el índice único
`"MediaChannel_slug_key" ("clubId", slug)` rechazaba el segundo canal del sitio
(23505) → 500 genérico «No se pudo crear el canal». Rotary 4281 ya tenía un
canal, así que toda carpeta nueva fallaba. Ahora el slug sale del nombre
(`slugForNewChannel`), el primero del sitio conserva `capacitaciones`, la
acción es idempotente por carpeta (devuelve el existente, `existed: true`) y un
choque se responde 409 con su motivo. **Nunca volver a un slug fijo.**

## Modelo

- Varios canales por sitio (`MediaChannel`, `folderId` ahora NULLABLE). El
  PRINCIPAL es el del slug `capacitaciones` → `/capacitaciones`; los demás →
  `/capacitaciones/:canal`; curso → `/capacitaciones/:canal/:curso`; video de
  un canal de carpeta no principal → `/capacitaciones/:canal/:video`. El
  servidor decide qué es cada ruta (`GET /trainings/public/resolve`); el slug
  de un canal nuevo evita los slugs de video del canal principal.
- `status` (`borrador | publicado | oculto | archivado`) manda; `active` se
  mantiene en espejo por compatibilidad con v4.954.
- Tablas runtime nuevas (en `ensureTrainingChannelSchema.js`, con su atajo):
  `MediaChannelCourse` (unidad: `kind` = `curso | referencia | portadas`),
  `MediaChannelItem` (material = REFERENCIA; `externalKey` nunca vacío:
  `google_drive:<id>`, `youtube:<id>`, `vimeo:<id>`, `media:<id>`,
  `url:<sha1>`; único por canal → sin duplicados), `MediaChannelSource`
  (carpeta/archivo de Drive vinculado, modo `manual | api`, última
  sincronización) y `MediaChannelDriveAuth` (refresh token CIFRADO por sitio).
- Columnas nuevas de `MediaChannel`: `ownerClubProfileId`,
  `participantClubIds`, `partners` (JSONB), `logoUrl`, `credits`, `categories`,
  `tags`, `sortOrder`, `status`.

## Reglas

- **Nada se copia ni se descarga**: sólo metadatos. La URL del visor la
  construye `parseExternal` (`externalContentSpec.js`, el mismo del LMS) con
  hosts permitidos; un enlace común NO se embebe, se abre en otra pestaña.
- **Nunca se tocan permisos de Drive** (scope `drive.readonly`). Si el archivo
  no es visible sin sesión, `probeMany` lo marca y el público ve el motivo y
  «Abrir en Google Drive».
- **Nada se inventa**: lo sincronizado entra en BORRADOR con el nombre real del
  archivo/carpeta; sin título no se publica (`publishBlocker`).
- `classifyFolderName`: «Licencias…» → `referencia` (jamás pública; el servidor
  rechaza publicarla), «Portada(s)…» → `portadas` (sus imágenes se ofrecen como
  portada de curso), el resto → `curso`.
- `planSync` es puro: crea, actualiza (`modificado` si cambió `modifiedTime`),
  marca `inaccesible` lo que ya no está; NUNCA borra, y con listado parcial no
  marca faltantes.
- Aislamiento en el WHERE: canal por `clubId`, curso/material/fuente por
  `channelId` (`trainingChannelStore.js`, `scopedChannel`/`scopedChild`).
  `adminScopeOf`: sólo `administrator` puede pasar `clubId`.
- Clubes: sólo ids de `DistrictClubProfile` publicados; web, logo y ficha salen
  de ahí. Aliado: nombre obligatorio; URL/logo sólo si se cargan.
- Analítica (`MediaChannelMetric`): `course_open`, `doc_open`,
  `external_click`, `player_open` + los de v4.954. Verificado =
  `VERIFIED_METRIC_TYPES` (reproductor propio). De Drive/YouTube/Vimeo sólo hay
  APERTURAS. Sin finalización de externos. El cliente también emite
  `gtag('event','capacitacion_<tipo>')`.

## Google Drive

`server/lib/driveSource.js`. Credencial por orden: OAuth del sitio
(`MediaChannelDriveAuth`, cifrado con `tokenCrypto`, `state` JWT firmado) →
`GOOGLE_DRIVE_API_KEY` (sólo carpetas públicas por enlace) → 409 `manual_only`.
Variables: `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`,
`GOOGLE_DRIVE_API_KEY`, `GOOGLE_DRIVE_REDIRECT_URI` (por defecto
`https://app.clubplatform.org/api/trainings/drive/oauth/callback`),
`TOKEN_ENCRYPTION_KEY`. Cron diario `/api/cron/sync-training-sources`
(`vercel.json`) para las fuentes `api` con `autoSync`.

## Archivos

- Servidor: `trainingChannelSpec.js`, `trainingChannelStore.js`,
  `driveSource.js`, `ensureTrainingChannelSchema.js` (+ `seedInstitutionalChannel`),
  `controllers/trainingChannelController.js`, `controllers/trainingCoursesController.js`,
  `routes/trainings.js`, `routes/cron.js`.
- Cliente: `pages/admin/TrainingChannelsAdmin.tsx` (`/admin/canales-capacitacion`),
  `pages/CapacitacionCanal.tsx`, `components/training/ChannelBlocks.tsx`,
  `pages/Capacitaciones.tsx`, `pages/CapacitacionDetalle.tsx`,
  `pages/ClubPublicProfile.tsx` («Capacitaciones y recursos educativos»,
  `GET /trainings/public/by-club`).
- Pruebas: `npm run test:training` (spec) y `npm run test:training:e2e`
  (necesita un `DATABASE_URL` DESECHABLE; reproduce la causa raíz).

## Canal institucional (siembra)

`seedInstitutionalChannel` corre una vez con la migración: si existe la carpeta
«Club Rotario Cali Pance y Fundación Zoológico de Cali», crea el canal en
BORRADOR (`club-rotario-cali-pance-zoologico-de-cali`), aliado «Fundación
Zoológico de Cali» sin URL, y club responsable sólo si hay UNA ficha publicada
que coincida con «Cali Pance». La fuente de Drive la vincula una persona
pegando el enlace autorizado: el código no conoce esa URL.

## Pendiente / no incluido

Permisos por usuario a nivel de canal (hoy: administrador del sitio);
comentarios sólo en videos de la Biblioteca; subcarpetas de Drive más allá de
un nivel dentro de un curso se cuentan (`skippedFolders`) y no se importan.

## v4.1424 — Canal multicurso desde una carpeta de la Biblioteca

**Causa raíz del canal vacío (Cali Pance).** No era una sola:

1. El canal de carpeta (v4.954) lista sólo los videos DIRECTOS de su carpeta
   (`m."folderId" = $1 AND m.type = 'video'` en `trainingChannelController.js`).
   La carpeta del piloto tiene todo en diez subcarpetas y ningún archivo suelto.
2. El canal estaba inactivo (borrador): es un estado, no un error.
3. `ChannelAdminPanel.tsx` armaba la dirección con `/capacitaciones` fijo: para
   un canal que no es el principal mostraba y copiaba direcciones ajenas.
4. `/capacitaciones` sin canal principal publicado presentaba el primer canal
   publicado como si fuera el principal (cursos en `/capacitaciones/capacitaciones/…`).
   Ahora, en ese caso, es el DIRECTORIO de canales.

**Modelo (sin tablas nuevas, sólo columnas — todas en `OWNED_COLUMNS`):**

- `MediaChannelCourse.parentId` + `kind = 'modulo'`: un módulo es un curso hijo.
- `MediaChannelCourse.sourceName`: el nombre ACTUAL de la carpeta. Si cambia, se
  marca `syncState = 'modificado'` y se actualiza `sourceName`; el `title` público
  NO se toca.
- `MediaChannelItem.moduleId`: un material de un módulo tiene `courseId` = el curso
  y `moduleId` = el módulo. Moverlo a otro curso limpia `moduleId`.
- `MediaChannelSource` con `provider = 'library'`, `mode = 'library'`,
  `externalId` = id de la carpeta: guarda `lastSync*` y `syncHistory` (últimas 20).
- `MediaChannel.mode`: `videos` | `cursos` (pasa a `cursos` al incorporar el primero).

**Claves idempotentes:** curso/módulo = `mediafolder:<folderId>` en `externalId`;
material = `media:<mediaId>` en `externalKey` (`media:<id>@<courseId>` si se
comparte a propósito en otro curso). Repetir la detección no duplica.

**Mapeo** (`planFolderCourses` en `trainingChannelSpec.js`): subcarpeta = curso,
subcarpeta de 2.º nivel = módulo, lo más profundo se agrupa en su módulo
(`deepFolders`); archivos sueltos = material del canal. Tipo por `itemKindFromMedia`
(video/documento/audio/imagen, nunca «todo es video»). Orden natural
(`naturalCompare`, «Curso 2» < «Curso 10»). Carpetas «Licencias», «Portadas»…
se clasifican como referencia/portadas y NUNCA se publican. El árbol se lee sólo
del sitio (CTE con `clubId`), profundidad < 6, tope 500 carpetas / 5000 archivos,
ciclos cortados.

**Endpoints** (todos `authMiddleware, requireSiteAdmin`, alcance por sesión):

- `GET  /api/trainings/admin/library-folders`
- `POST /api/trainings/admin/channel/:id/folder/detect` — propuesta, NO escribe.
- `POST /api/trainings/admin/channel/:id/folder/import` — `{ folderId?, include?, exclude? }`.
- `POST /api/trainings/admin/channel/:id/publish-courses` — `{ courseIds, dryRun? }`;
  publica sólo cursos `kind = 'curso'` y sus materiales publicables; lo bloqueado
  (sin título, inaccesible, sin permiso) se lista con su razón.
- `POST /api/trainings/admin/sources/:id/sync` con una fuente `library` re-ejecuta
  la importación: lo nuevo entra en borrador con `syncState = 'nuevo'`, lo que ya
  no está queda `inaccesible` (no se borra) y lo que vuelve se recupera.

**Panel:** pestaña «Resumen» (deep link `?canal=<id>&tab=resumen`, el que usa el
botón «Organizar como canal de cursos» del modal de la Biblioteca), asistente
`FolderCoursesDialog` y `PublishCoursesDialog` en
`src/components/training/ChannelCourseTools.tsx`, módulos anidados y filtros en
«Cursos y contenidos».

**Público:** `/capacitaciones/:canal/:curso/:leccion` (id del material). Cambiar de
lección actualiza la dirección con `replace` sin recargar; anterior/siguiente
recorre el orden de la lista (módulos incluidos); los enlaces se abren aparte.

**No implementado (a propósito o pendiente):** asistente de IA para títulos,
progreso de aprendizaje de los materiales de curso, arrastrar y soltar (el orden
es con flechas), y la verificación del piloto EN PRODUCCIÓN (la hace un
administrador desde el panel: detectar → revisar → incorporar → editar títulos →
publicar seleccionados → publicar el canal).

## v4.1425 — Tipo de canal, eliminar un canal archivado, títulos limpios

- **Tipo de canal** (`MediaChannel.mode`): `videos` = «Canal de capacitaciones»,
  `cursos` = «Canal de cursos». Se elige al crear (`createChannel` acepta `mode`,
  por defecto `videos`) y se cambia en Configuración (`patchChannel`). Detectar
  cursos de una carpeta lo sigue pasando a `cursos`.
- **Eliminar** (`DELETE /api/trainings/admin/channel/:id`, `deleteChannel`): SÓLO
  un canal `archivado` (409 `CHANNEL_NOT_ARCHIVED` si no). En una transacción borra
  comentarios y progreso de sus fichas, métricas, materiales, cursos, fuentes,
  fichas y el canal. Nunca `Media` ni Google Drive.
- **Títulos**: `fileTitle` (spec) quita la extensión y el `_`/espacios finales
  («Módulo 1_.mp4» → «Módulo 1»). Lo ya importado se limpia con
  `cleanLibraryTitlesOnce` (ensure, una vez por proceso, también por el atajo;
  idempotente: sólo filas `provider = 'library'` o cursos `mediafolder:` que
  terminan en `_`).
- **Visor del curso**: debajo del reproductor ya no se repite el título ni
  «Abrir en …» (redundante); queda la descripción si la hay, compartir y
  anterior/siguiente.

## v4.1426 — Un canal de CURSOS vive en `/cursos/<canal>`

Pedido del cliente: «cuando el tipo de canal sea de cursos, el slug cambie de
capacitaciones a cursos». Lo que cambia es el **prefijo** de la dirección
pública, no el slug del canal: el canal de Cali Pance pasa de
`/capacitaciones/club-rotario-cali-pance-zoologico-de-cali` a
`/cursos/club-rotario-cali-pance-zoologico-de-cali`.

- **La dirección la decide `mode`**: `channelBaseOf` / `channelUrlOf`
  (`trainingChannelStore.js`). Cursos → `/cursos/<slug>`; capacitaciones →
  `/capacitaciones/<slug>`, y sólo el principal de capacitaciones a secas en
  `/capacitaciones`. `channelCard` suma `mode` y `base`; el panel recibe
  `publicUrl` ya correcto. En el cliente, `channelBase()` (`trainingChannel.ts`).
- **`/cursos` lo comparte con el LMS** (v4.1302: `/cursos`,
  `/cursos/colecciones/:slug`, `/cursos/:slug/aprender`, `/cursos/:slug`).
  `/cursos/:slug` monta `CursoOCanal`: pregunta UNA vez a `public/resolve`; si
  es un canal de cursos publicado muestra el canal, si no (o si falla) la ficha
  del LMS de siempre. `/cursos/:slug/:sub[/:lesson]` es del canal
  (`CapacitacionCanal`). Un curso del canal con slug `aprender` quedaría tapado
  por la ruta literal del LMS (caso marginal, no reservado).
- **Sin choques**: un canal de cursos no toma `colecciones` ni el slug de un
  `LearningCourse` del MISMO sitio (`siteId`): al crearlo se le libera otro
  slug; al cambiar slug o tipo en Configuración, 409
  `CHANNEL_SLUG_COURSE_CLASH`. Tampoco nace con el slug reservado
  `capacitaciones` (quedaría `/cursos/capacitaciones`).
- **Enlaces anteriores**: `public/resolve` devuelve `mode` y `base`; si el
  prefijo abierto no es el del tipo, `CapacitacionCanal` redirige (`replace`)
  a la dirección canónica conservando curso, lección y query. Funciona en los
  dos sentidos (un canal que vuelve a capacitaciones también).
- **SEO en el servidor**: `courseChannelSeoFor` (desde `trainingSeoFor`) y el
  guard de `seoServe.js` cubren `/cursos/`; devuelve `null` cuando el primer
  segmento no es un canal de cursos, así nunca marca 404 una página del LMS.
- Pruebas: sección 9 de `test-training-channels-e2e.mjs` (114 OK).

## v4.1427 — Portadas de cursos, módulos y lecciones

Pedido del cliente: en «Cursos y contenidos», poder poner carátulas a los
cursos «y obviamente a cada módulo» (en el canal de Cali Pance los «Módulo
1…7» son LECCIONES, materiales de cada curso; los módulos de verdad son cursos
`kind = 'modulo'` con `parentId`). Se cubren los tres:

- **Sin columnas nuevas**: curso y módulo → `MediaChannelCourse.coverUrl`;
  lección → `MediaChannelItem.thumbUrl`. Ya eran editables por
  `sanitizeCoursePatch` / `sanitizeItemPatch` (sólo `http(s)`, vacío = quitar);
  faltaba la interfaz. `courseModules` ahora entrega `coverUrl`.
- **`CoverDialog`** (`src/components/training/CoverDialog.tsx`): vista previa
  16:9, «Subir imagen» por `uploadMediaFiles` a la RAÍZ de la Biblioteca (en la
  carpeta del canal la detección/sincronización la tomaría como un material),
  «Elegir de la Biblioteca» con el `MediaPicker` único de la pantalla (destinos
  `cover` y `courseCover`), portadas de la carpeta de la fuente, dirección a
  mano y «Quitar». Sin portada propia, la lección muestra la miniatura
  automática del archivo (`view.thumbUrl`, rotulada así).
- **Panel**: recuadro clicable en la cabecera del curso + enlace «Portada»;
  «Portada» en la franja de cada módulo; recuadro a la izquierda de cada
  lección. El diálogo «Editar» del curso suma «Biblioteca».
- **Público**: `MaterialList` muestra la portada de la lección (oculta si la
  imagen falla); `<video poster>` en el visor; portada del módulo sobre su
  grupo; la del curso ya salía en `CourseGrid`.
- Un módulo no se publica (`patchCourse` lo impide si queda `publicado`): su
  portada se edita en borrador, que es su estado normal.
- Pruebas: sección 10 de `test-training-channels-e2e.mjs` (121 OK).

## v4.1428 — «Cursos y capacitaciones» en «Realiza una Acción» del pie

Pedido del cliente: el menú «Realiza una Acción» del pie enlaza, POR AHORA,
directo al canal de Cali Pance:
`https://www.rotary4281.org/cursos/club-rotario-cali-pance-zoologico-de-cali`.

- `withCoursesLink` + `COURSES_FOOTER_URL` en `src/sections/Footer.tsx`, con el
  mismo criterio que «Rotario ayuda a Rotario» (v4.1398–v4.1403): el skin del
  pie es COMPARTIDO por los sitios de distrito, así que el enlace se agrega al
  pintar, sólo donde `isSolidarityCampaignSite` (el sitio del 4281), y es
  ABSOLUTO para que desde app.clubplatform.org no lleve a otro host.
- Va después de «Rotario ayuda a Rotario» (o al final). Si el skin ya tiene un
  enlace a `/cursos` o `/capacitaciones` o rotulado «Cursos y capacitaciones»,
  se respeta su lugar y se corrige el destino: nunca sale dos veces.
- Cuando haya más canales, el destino pasará al directorio (`/capacitaciones`)
  o a una lista de cursos: es un cambio de UNA constante.
