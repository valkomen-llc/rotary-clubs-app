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
