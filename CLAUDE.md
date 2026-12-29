# Rotary Clubs App — guía para Claude

## Cómo está organizada esta guía (v4.1302)

Este archivo se carga ENTERO en cada conversación. Llegó a pesar 1,48 MB
(~21.000 líneas) y llenaba la ventana de contexto antes de empezar a trabajar.
Por eso aquí quedan sólo las reglas TRANSVERSALES, y el conocimiento de cada
módulo vive en su propio archivo bajo `docs/claude/`, sin recortar.

- **Antes de tocar un módulo, leer su archivo** de la tabla del final. Sus
  reglas siguen vigentes aunque no estén en este archivo.
- **Lo nuevo de un módulo se escribe en SU archivo**, no aquí. Este archivo sólo
  crece con reglas que valen para todo el proyecto.
- Ninguna sección que viva aquí debería pasar de ~150 líneas. Si una crece más,
  moverla a `docs/claude/` y dejar la entrada en la tabla.

## Despliegue a producción

**Regla durable**: cada vez que se cree un PR a `main`, pasarlo de **draft → ready** y hacer **squash-merge** automáticamente, sin pedir confirmación. Producción se despliega desde `main` vía Vercel, así que un PR sin mergear = el cambio no llega al usuario.

Si el merge falla por conflictos:

1. `git fetch origin main && git rebase origin/main` (commits ya squash-mergeados en main se saltean solos)
2. `git push --force-with-lease origin <branch>`
3. Reintentar el merge

Idioma del PR title/body y commits: español (el equipo del cliente es hispanohablante).

## Versionado

Cada PR que toca features visibles debe bumpear:

- `package.json` → `version` y `cache_bust`
- `package-lock.json` → ambas ocurrencias de la versión (raíz y `packages.""`)
- `src/pages/SystemUpdates.tsx` → cabecera + nueva entry al tope del array `SYSTEM_UPDATES`
- Log de arranque del controller afectado (ej. `contentStudioController.js`)

Usar incrementos de patch (`v4.323` → `v4.324`) para fixes. Major-feel changes pueden saltar pero mantener semver patch sigue siendo aceptable porque el equipo trackea por número de release.

## Barreras de verificación antes de dar algo por terminado

Todas corren en `prebuild` o son la única comprobación real de su clase. El
detalle y la historia de cada una está en el archivo indicado.

- **`npm run typecheck`** (`tsc -p tsconfig.app.json`). Nunca `tsc` a secas:
  sin `-p` no revisa nada. Correr `npm ci` antes: sin `node_modules` sale en
  verde sin haber leído un archivo (`npm run check:typecheck` lo detecta). El
  proyecto arrastra cientos de errores heredados: dejar sin errores PROPIOS lo
  que se toque. Detalle: `docs/claude/creador-de-reels-ia.md` y
  `docs/claude/el-ciclo-de-vida-de-un-aporte.md`.
- **`npm run check:hooks`**: todo hook va arriba del componente, antes de
  cualquier `return`; nunca un hook dentro de un `.map`.
- **`npm run check:syntax`**, **`check:routes`**, **`check:route-handlers`**,
  **`check:server-undef`**: el servidor no pasa por ningún compilador. Literal
  antes que su paramétrica; `export default` al final del archivo. Detalle:
  `docs/claude/plantillas-ia.md`.
- **`npm run check:api-mounts`**: producción arranca por `api/index.js`, NO por
  `server/server.js` (que sólo usa el servidor local). Toda ruta `/api/…` que
  se monte en `server.js` va TAMBIÉN en `api/index.js` (cargador perezoso), o
  en producción responde «Ruta de API no encontrada». Así quedaron hasta
  v4.1320 el Centro de Comando de Agentes, Cursos y los módulos de juventud.
  Y el `import('…')` va con la ruta LITERAL: Vercel sólo empaqueta lo que ve
  escrito; con `import(variable)` el archivo no viaja («No se puede encontrar
  el módulo …», v4.1321). La misma barrera lo rechaza en `api/` y `server/`.
- **`npm run test:version`**: el número tiene que coincidir en `package.json`,
  `src/lib/appVersion.ts` y la primera entrada de `SYSTEM_UPDATES`.
- **Nunca una comilla invertida dentro de un `db.query(\`…\`)`**, tampoco en
  un comentario del SQL: cierra el literal y el módulo deja de parsear.
- **Todo `ADD COLUMN` de un ensure va enumerado en su atajo**, o el `ALTER` no
  corre nunca en producción.
- **Un componente nunca se declara dentro de otro**: es un tipo nuevo en cada
  render y el formulario pierde el foco tras cada letra.
- **Ningún `fetch` a un tercero sin tope de tiempo, y ningún `.json()` a
  ciegas** (`src/lib/leerJson.ts`).
- **Un enlace que recibe otra persona se arma con `publicOriginOf(req)`**
  (`server/lib/publicOrigin.js`), nunca con `req.get('host')`: los crons entran
  por `*.vercel.app`, que pide iniciar sesión en Vercel. Así salió la primera
  campaña de un club (v4.1475). Barrera: `scripts/test-public-origin.mjs`.
- **`npm run check:fonts`** — **la tipografía del proyecto es Open Sans** (la de
  Rotary), en TODO lo que sea texto: sitios, sitio de Club Platform y panel. Se
  carga en `index.html`, va en `body` y `h1–h6` (`src/index.css`) y es la
  familia `sans` de Tailwind (`font-sans`). Ningún componente ni hoja del sitio
  declara otra familia; un CSS module usa `inherit` o `'Open Sans'`. Hasta
  v4.1380 `font-sans` caía en la fuente del sistema y el sitio de Club Platform
  salía en otra letra. Excepción: los editores donde el USUARIO elige la fuente
  (diseños, video, correo) — ahí la fuente es un dato, no la del sitio.

## Content Studio / Generador de Publicaciones

Archivo principal: `server/controllers/contentStudioController.js`. Función `generatePost`.

**Regla #1: NO POSTPROCESAR el output del modelo de imagen.** Equipo cliente rechazó múltiples versiones donde aplicamos composite-back / máscara / blur sobre el output — siempre se ve "overlay / pegado / montaje". ChatGPT (referencia explícita del equipo) no postprocesa. Replicar ese flujo: foto + prompt → output as-is. **Aplica a TODOS los engines del registry**, no solo a OpenAI.

> **Excepción EXPRESA del cliente para el Creador de Reels (v4.1407, 2026-12-01):** las fotos que se animan son material documental, y el cliente pidió «proteger las regiones originales mediante máscaras y composición determinista». Ahí la foto se COMPONE sobre el lienzo ampliado —donde el modelo la puso (`findPlacement`), con transición y costura medida— y la limpieza de logotipos toma del modelo SÓLO la zona de cada logotipo (`server/lib/reelImageProtect.js`). `REEL_PROTECT_ORIGINAL=off` vuelve a la salida del modelo tal cual. La regla sigue intacta en el Generador de Publicaciones. Detalle: `docs/claude/creador-de-reels-ia.md`.

### Arquitectura multi-engine (v4.326)

Registry `ENGINES` en `contentStudioController.js`. Cada engine tiene metadata `{ label, engineKey, available }`. `generatePost` rutea según `config.engine` (mandado por el frontend), con fallback a `DEFAULT_ENGINE = 'kie'` si el solicitado no existe o no está available.

Engines en Fase 1:

- `kie` (default) — KIE.AI gateway con modelo `google/nano-banana-edit`. Implementado vía `kieService.js` (createTask → poll → fetch). Async, ~30-60s típico.
- `openai` — gpt-image-1 directo en `/v1/images/edits` sin máscara, `input_fidelity:high`, `quality:high`. Sync, ~20-40s típico.

Placeholders en el registry (UI los muestra como "Próximamente"): `flux_kontext`, `nano_banana`, `higgsfield`. Para implementarlos, agregar la función `generateWithX` + flag `available: true` + (si va vía KIE) usar `createKieImageTask` con el modelo correcto.

### Pipeline común para todos los engines

1. Fetch + `enhanceOriginal` (sharp, pixel-space, identidad intacta). Solo se usa para engines que reciben buffer (OpenAI); KIE recibe el `imageUrl` original directo.
2. GPT-4o multimodal para copy social (FB/IG/X/LinkedIn). El `visual_prompt` no se usa por los engines de imagen.
3. Despacho al engine: `generateWithKie` o `generateWithOpenAI`, todos con el mismo `buildSimplePrompt({ targetFormat })`.
4. **Devolver el buffer TAL CUAL** que produzca el modelo. Sin composite, sin máscara, sin feather, sin blur. Upload a S3.

Trade-off aceptado: regeneración semántica = leve drift de rostros / ropa (visible incluso en la salida ChatGPT). A cambio: cero overlays visibles.

### Approaches DESCARTADOS (no volver a probarlos sin razón muy fuerte)

- **Masked outpainting con bandas grandes** (v4.317-v4.320): `gpt-image-1` con máscara grande duplica intermitentemente (efecto mosaico / tiling).
- **Letterbox / blur background** (v4.321): equipo rechazó — "no quiero fondos difuminados".
- **Composite-back del original** (v4.323-v4.324): equipo rechazó — "se ve overlay / montaje".
- **Seeded mirror + masked edit** (v4.324): otra forma de composite, mismo rechazo.

Prompts largos con listas negras son contraproducentes — el modelo se obsesiona con lo prohibido. Mantener prompts cortos y positivos.

`vercel.json` tiene `maxDuration: 120s` para `/api` — necesario por la latencia de `gpt-image-1` con `quality:"high"` y el polling de KIE.

### Variables de entorno

- `KIE_API_KEY` — para todos los modelos via KIE.AI gateway (Nano Banana, Flux Kontext, Seedream, etc.).
- `OPENAI_API_KEY` — gpt-image-1 directo + GPT-4o para copy. **DESHABILITADO desde v4.1417** (ver «Proveedores de IA»).
- `HIGGSFIELD_API_KEY` — pendiente, se usará cuando implementemos ese engine.

## Proveedores de IA — OpenAI deshabilitado (v4.1417)

**Decisión del cliente (2026-12-01): todo el TEXTO —visión/lecturas de
imágenes, copys, traducciones, asistentes, agentes— va por GEMINI; la IMAGEN y
el VIDEO, por KIE. OpenAI no se usa.**

- Interruptor central `server/lib/aiProviderPolicy.js`: al arrancar retira
  `OPENAI_API_KEY` del entorno del proceso (se importa en `api/index.js` y
  `server/server.js` antes que cualquier módulo, y se reaplica tras
  `dotenv.config()`). Así los 19 archivos que decidían «¿hay OpenAI?» por la
  variable usan su alternativa sin tocarlos uno por uno.
- Lo que no pasa por el entorno lo cubre `isOpenAIAllowed()`: modelos de
  OpenAI guardados con credencial propia en `ai_model_configs` (`ai-router.js`
  los bloquea y `routeToModel` los REEMPLAZA por `gemini-2.5-flash`, incluso
  elegidos a mano; `agentGateway.js` igual), el motor `openai` del Generador de
  Publicaciones (`available` es un getter).
- **Código nuevo**: no llamar a `api.openai.com` sin pasar por
  `isOpenAIAllowed()`; para texto usar `routeToModel` o `generateCopy`.
- `OPENAI_ENABLED=true` lo revierte sin desplegar (la credencial no se borra).
- Respaldo de texto/visión en `generateCopy`: Gemini por KIE
  (`gemini-3-5-flash-openai`, v4.1416). Un proveedor sin saldo se aparta 10 min.
- Pruebas: `npm run test:ai:policy`.

## Base de datos y despliegue — CAUSA DEL INCIDENTE DEL 2026-07-13

**El `build` NO debe ejecutar `prisma db push`.** Hasta v4.622 el script de build corría:

```
npx prisma db push --schema=./server/prisma/schema.prisma --accept-data-loss
```

`db push` deja la base **idéntica al schema**: toda tabla que exista en la base y
**no** esté en `schema.prisma` se **BORRA**, y `--accept-data-loss` autoriza que
se borre aunque tenga datos. Como el build corre en cada despliegue, **cada
deploy vaciaba todas las tablas creadas fuera de Prisma**.

Reproducido el 2026-07-28: con una fila en `ProjectFairSubmission`, ese comando
imprime *"You are about to drop the `ProjectFairSubmission` table, which is not
empty (1 rows)"* y la elimina. Es exactamente lo que ocurrió el 2026-07-13 con
`BannerTemplate`, y lo que hizo desaparecer una inscripción pagada de la feria.

Tablas afectadas (creadas con `CREATE TABLE IF NOT EXISTS` en tiempo de
ejecución, fuera de Prisma): `BannerTemplate`, las once `ProjectFair*`, y las de
CRM/WhatsApp, FAQs, agentes, brains, registro de eventos y leads.

**Regla durable**: el build sólo hace `prisma generate` + `vite build`. Si un
cambio toca `server/prisma/schema.prisma`, hay que sincronizar la base **a
propósito** con `npm run db:push`, revisando antes el aviso de pérdida de datos.
Nunca volver a poner `db push` en el `build`.

### Dos barreras que lo hacen cumplir (v4.624)

1. **`prebuild` → `scripts/check-build-safety.mjs`.** Corre en cada despliegue,
   sin tocar la base. Si `build`, `vercel-build`, `postinstall` o `start`
   vuelven a contener `prisma db push` o `prisma migrate reset`, **rompe el
   despliegue** con la explicación, en vez de dejar que borre datos.
2. **`npm run db:push` → `scripts/db-push-guard.mjs`.** Compara las tablas de
   la base con los modelos del schema y **aborta** listando las que se
   perderían y cuántas filas tienen. Para sincronizar de todos modos, a
   sabiendas: `npm run db:push:force`.

Las 54 tablas que la aplicación crea sola y que estas barreras protegen:
`BannerTemplate`, `MediaOutroComposition` (la versión con outro de un video de la Biblioteca, v4.1039), `CreativeProfile`, `CreativeReference`, `DesignProject`,
`DisbursementBatch` (el desembolso agrupado, v4.996), las cinco de Notificaciones de Contribuciones (`NotificationDelivery`,
`NotificationBeneficiary`, `NotificationProfile`, `NotificationTemplate`,
`NotificationDomain`),
`DesignPublicTemplate`, `EcosystemClone`,
`EventRegistration`, `MediaFolder`, `EventAttendeeAccount`,
`EventAttendeeLogin`, `FAQ`, `OutroProject`, `ReelProject`, `ReelScene`,
`ReelCopy`, `ReelNarration`, `ReelUsage`, `CrmWebhookEvent`, `CrmOutboundLog`,
las seis del módulo de SEO Inteligente (`SeoSiteConfig`, `SeoPageMeta`,
`SeoAudit`, `SeoIssue`, `SeoKeyword`, `SeoMetric`),
las once `ProjectFair*` (más `ProjectFairPaymentAttempt`, los intentos de pago
de una inscripción, v4.978),
las tres del libro mayor de la Bóveda (`LedgerAccount`, `LedgerTransaction`,
`LedgerLine`), `SocialPublicationOrigin` (de qué campaña salió una publicación,
v4.967)
y las seis de Campañas de Contribución (`ContributionCampaign`,
`ContributionCenter`, `ContributionCampaignOverride`,
`ContributionCampaignHistory`, `ContributionCampaignMetric`,
`ContributionCampaignReading`), y las tres de los Aportes de contenido a una
campaña (`ContributionSubmission`, `ContributionSubmissionFile`,
`ContributionSubmissionEvent`, v4.968), y las seis de Solicitud → artículo de
noticia (`SubmissionArticle`, `SubmissionArticleMedia`,
`SubmissionArticleVersion`, `ArticleViewEvent`, `ArticleViewDaily`,
`ArticleViewVisitor`, v4.1000), y la del Reel que nace de una solicitud
(`SubmissionReel`, v4.1010), y las cuatro de la Analítica de Redes Sociales
(`SocialDailyMetric`, `SocialContentItem`, `SocialContentMetric`,
`SocialSyncRun`, v4.1053).
Y las siete de la Conciliación de inscripciones y traslados de un evento
(v4.1250, dominio propio de Eventos, sin la Bóveda): `EventFundsConfig`,
`EventFundsTransfer`, `EventFundsAllocation`, `EventFundsDocument`,
`EventFundsNotice`, `EventFundsHistory` y `EventStripeCheck`.
Y la de las Visitas del Gobernador de Rotary en Acción (v4.1260):
`GovernorVisit` (galería e historial en JSONB, sin tablas satélite).
Y la bitácora del Catálogo Maestro de Clubes (v4.1269): `ClubCatalogChange`
(el catálogo mismo es `DistrictClubProfile`, ampliada; ver su archivo).
Y las cuatro de la plantilla oficial de presentación de la Feria (v4.1264):
`ProjectFairResource`, `ProjectFairResourceVersion`,
`ProjectFairResourceDownload` y `ProjectFairResourceEvent`.
Y las tres de los códigos QR dinámicos de los enlaces inteligentes (v4.1278):
`LinkRedirectQr` (el código IMPRESO en cada pieza, su vigencia y su diseño),
`LinkRedirectQrDaily` y `LinkRedirectQrVisitor` (su medición aparte).
Y las cinco de las Estadísticas de descarga de los documentos de un evento
(v4.1279): `EventDocument` (el documento lógico y su histórico),
`EventDocumentVersion` (cada archivo que ocupó ese lugar), `EventDocumentDownload`,
`EventDocumentDaily` y `EventDocumentVisitor` (sin IP).
Y las quince de **Programas** (v4.1280): `Program` (la identidad única),
`ProgramDistrictLink` (vinculación por distrito), `ProgramClubActivation`
(activación de un club en su sitio), `ProgramMember` (perfiles por programa),
`ProgramContent` y `ProgramContentVersion` (el contenido vivo y sus versiones),
`ProgramChangeRequest` (el formato de gestión y su flujo editorial),
`ProgramRequest` (solicitudes públicas: datos personales PRIVADOS),
`ProgramSubscriber` (novedades, consentimiento aparte), `ProgramFile` (archivos
privados: autorizaciones y respaldos), `ProgramAuditLog`, `ProgramMetricDaily` y
`ProgramVisitor` (métricas sin IP), y la página pública por contenedores
(v4.1281): `ProgramLanding` (borrador y versión publicada) y
`ProgramLandingVersion`.
Y las dos del formulario institucional de programas (v4.1286):
`ProgramIntake` (cada envío: una PROPUESTA con borrador seguro y revisión por
ítem; los datos del remitente son PRIVADOS) y `ProgramIntakeFile` (sus
archivos, privados hasta que se aprueban y aplican).
Y la traza de cada mensaje entrante de WhatsApp (v4.1285):
`WhatsAppInboundTrace` (el recorrido de cada «Hola» y la única evidencia de
qué conversaciones quedaron sin respuesta).
Y las cinco del Video Pitch Profesional de la Feria de Proyectos (v4.1293):
`VideoPitchRequest` (la solicitud de cada postulación: número, estado,
respuestas, guion aprobado y video entregado), `VideoPitchFile` (materiales
del club, video final y miniatura), `VideoPitchScript` (cada versión de
guion, inmutable), `VideoPitchEvent` (quién hizo qué y cuándo) y
`VideoPitchNotification` (qué aviso salió por qué cambio: evita duplicados).
Y las cinco de su capa COMERCIAL (v4.1296): `VideoPitchPlan` (el catálogo que
vende el comité, editable desde el panel), `VideoPitchPlanVersion` (cada cambio
de precio o características, inmutable), `VideoPitchOrder` (la fotografía de
cada compra y su recorrido en Stripe: lo que se cobró NO se reconstruye),
`VideoPitchStripeEvent` (cada evento de Stripe ya aplicado: idempotencia) y
`VideoPitchUploadIntent` (cada URL de subida emitida, para limpiar huérfanos).
Y las cinco de los Videos de proyectos, el video PROPIO del club (v4.1298):
`ProjectVideo` (ficha, estado de revisión, autorización aceptada con su texto),
`ProjectVideoVersion` (cada archivo, inmutable), `ProjectVideoEvent` (historial
y bitácora de la configuración), `ProjectVideoNotification` (avisos sin
duplicar) y `ProjectVideoConfig` (la configuración por edición).
Y la de la INSCRIPCIÓN de un club a la Feria (v4.1299): `ProjectFairRegistration`
(uno o dos proyectos por club, un solo pago; es PADRE de `ProjectFairSubmission`,
que suma `registrationId` y `projectIndex`).
Y las nueve de **Cursos y capacitaciones**, el LMS de Rotary en Acción (v4.1302):
`LearningCollection` (la colección de cursos de un club, asociada a un
proyecto), `LearningCourse` (cada curso: ficha, acceso, estado de revisión),
`LearningModule`, `LearningLesson`, `LearningResource` (módulos → lecciones →
recursos), `LearningFile` (cada objeto subido y el estado de su carga),
`LearningEvent` (trazabilidad), `LearningNotification` (avisos sin duplicar) y
`LearningConfig` (la configuración del Distrito).
Y el registro de las vistas previas JPEG de las fotos HEIC/HEIF de los aportes
(v4.1305): `SubmissionImagePreview` (una fila por original: estado, claves
derivadas, intentos y motivo del fallo).
Y la de los archivos del Directorio Distrital de Clubes (v4.1306):
`DistrictClubMedia` (logotipo, portada y galería de cada borrador o perfil: su
dueño, estado, original, versión limpia, publicación e historial).
Y las siete del registro del AI Agent Command Center (v4.1315): `AgentTemplate`
(la identidad de cada agente y su borrador), `AgentTemplateVersion` (cada versión
publicada, inmutable), `AgentSkill` (habilidades reutilizables),
`AgentInstallation` (dónde trabaja cada agente: la plataforma o un sitio),
`AgentAuditLog` (quién cambió qué), `AgentSiteTypePolicy` (con qué tipos de
sitio se integran los agentes) y `AgentSetting` (ajustes de la plataforma).
Y las ocho del runtime de agentes (v4.1316): `AgentToolGrant` (herramientas
concedidas por instalación), `AgentTask` (la cola), `AgentRun` y `AgentRunStep`
(cada ejecución y cada paso), `AgentApproval` (acciones propuestas con su carga
congelada y su huella), `AgentWorkflowRun` (informes de los workflows),
`AgentSchedule` (programaciones) y `AgentEvent` (eventos de los módulos). Y las
tres del Consumo de IA: `AiUsageEvent` (cada llamada a un modelo),
`AiUsageDaily` (el agregado por día) y `AiModelPrice` (precios de referencia).
Y las dos de los despliegues de agentes por oleadas (v4.1317): `AgentRollout`
(el despliegue: agentes, destino por tipo de sitio, oleadas y estado) y
`AgentRolloutTarget` (cada sitio, su oleada y lo que se le instaló).
Y la de las alertas de los agentes (v4.1318): `AgentAlert` (se abren y se
resuelven solas). Y la tabla lateral de vectores de los Cerebros,
`BrainMemoryVector` (pgvector, opt-in; NO es una columna de `BrainMemory`, que
es de Prisma).
Y las cuatro del piloto y el escalamiento de los agentes (v4.1319): `AgentPilot`
(sitios, workflows, fechas, metas y conclusión), `AgentFeedback` (útil / no útil
/ falso positivo por hallazgo: la base de las métricas), `AgentCustomWorkflow`
(un workflow del constructor visual) y `AgentCustomWorkflowVersion` (cada
versión publicada, inmutable).
Y la de la Dirección IA (v4.1329): `AgentDirectorPlan` (cada objetivo, su plan,
quién lo aprobó, su ejecución paso a paso y el entregable).
Y la del Centro de Equipos de IA (v4.1331): `AgentTeamMember` (a qué OTROS
equipos se asocia cada agente del catálogo, sin copiarlo; no da permisos).
Y las siete del Expediente integral del proyecto de la Feria (v4.1324):
`ProjectDossierTranslation` (estado y aprobación vigente por proyecto e
idioma), `ProjectDossierTranslationField` (cada campo traducido con la huella
de su original), `ProjectDossierTranslationVersion` (cada versión aprobada,
inmutable), `ProjectDossierRevision` (la bitácora campo a campo),
`ProjectDossierGlossary` (terminología del comité), `ProjectDossierBooklet`
(las versiones de cada libreta) y `ProjectDossierExport` (quién descargó qué
ficha).
Y la bitácora de la verificación de traducciones por Cadres (v4.1356):
`ProjectDossierTranslationEvent` (cada verificación, pérdida de vigencia,
revocación, asignación y recordatorio, con estados, huellas y campos
afectados). La verificación misma vive en `ProjectDossierTranslation` y
`ProjectDossierTranslationVersion`, ampliadas con columnas nuevas.
Y las tres del Seguimiento documental de los proyectos de la Feria (v4.1332):
`ProjectPresentationFile` (cada presentación que entrega el club, inmutable),
`ProjectDocumentReview` (la revisión del comité por requisito, con la huella
de lo revisado, y el «No aplica» de cada proyecto) y `ProjectDocumentReminder`
(cada recordatorio de documentación: destinatario, proyectos, estado y error).
Y las cinco de **Exchange**, traslados y conciliación de la Feria (v4.1335):
`ExchangeReconciliation` (la conciliación de cada transferencia: estado, datos
bancarios, tasa registrada, comisión, quién concilió), `ExchangeDocument`
(soportes privados, se retiran con motivo, no se borran), `ExchangeEvent` (el
historial), `ExchangeConfig` (cuentas de origen y destino por edición) y
`ExchangeAccessGrant` (accesos de consulta del administrador del evento). El
giro en sí sigue en la Bóveda (`Disbursement`, `DisbursementBatch`).
Y la de los Usuarios de la Feria (v4.1342): `FairUserAccessLog` (quién
asignó una contraseña o generó un enlace de restablecimiento a qué cuenta;
nunca la contraseña).
Y las seis del **Sitio web de Club Platform**, el sitio institucional de la
plataforma (v4.1348): `PlatformSite` (la fila única: borrador, versión
publicada, revisión y dominio público), `PlatformSiteVersion` (cada
publicación, inmutable: es lo que permite revertir), `PlatformSiteEvent` (la
bitácora), `PlatformSiteMember` (editores y revisores), `PlatformSiteLead`
(solicitudes del formulario público: datos personales PRIVADOS) y
`PlatformSiteDaily` (visitas por día y página, sin IP). Ninguna lleva `clubId`:
el sitio institucional NO es un tenant.
Y las cinco de los Códigos QR y la ficha pública de los proyectos de la Feria
(v4.1405): `ProjectFairPublicLink` (el código PERMANENTE impreso en cada QR, la
fotografía publicada y sus opciones), `ProjectFairPublicVersion` (cada
publicación, inmutable), `ProjectFairPublicEvent` (vistas y conversiones, sin
IP), `ProjectFairPublicVisitor` (únicos con hash) y `ProjectFairPublicAudit`.
Y las siete de **WhatsApp Inteligente** (v4.1410): `WhatsAppSmartPolicy` (límites
y autorización del QR por organización), `WhatsAppSmartMember` (roles por
persona), `WhatsAppSmartLine` (perfil de cada línea del club),
`WhatsAppSmartSession` (qué instancia QR es de qué línea y su estado),
`WhatsAppAgentVersion` (cada versión de la instrucción, inmutable),
`WhatsAppKnowledgeEntry` (fichas oficiales aprobadas) y `WhatsAppSmartAudit`.
(Más las del registro de eventos que enumera su propia sección:
`EventEdition`, `EventRegistrationCategory`, `EventRegistrationCompanion`,
`EventRegistrationPayment`, `EventRegistrationHistory`,
`EventRegistrationMessage` y `EventCompletedRegistration`.)
Y las seis del **Compositor Integral de Redes Sociales** (v4.1419): `SocialPost`
(publicación compuesta, formato, copy general, entidad y programación),
`SocialPostMedia` (archivos referenciados sin duplicar y derivados),
`SocialPostTarget` (cola y ejecución independiente por cuenta social, con lock
atómico, idempotencia y métricas), `SocialPostAttempt` (bitácora inmutable de
intentos en Meta), `SocialPostEvent` (auditoría) y `SocialNotification`
(alertas internas accionables del Estudio de Contenido).

Y las cuatro de los **Canales de capacitación** (v4.1423): `MediaChannelCourse`
(cursos y carpetas de referencia de un canal), `MediaChannelItem` (cada material,
una REFERENCIA a la Biblioteca o a un proveedor externo), `MediaChannelSource`
(la carpeta o archivo de Google Drive vinculado y su última sincronización) y
`MediaChannelDriveAuth` (la conexión autorizada de Drive del sitio, con el
token cifrado).

Y las tres de la **Autogestión del Directorio de Clubes** (v4.1438):
`ClubRepresentation` (el vínculo persona ↔ club: estado, cargo, permisos,
vigencia por período rotario e invitación), `ClubRepresentationEvent` (la
bitácora y la clave de cada aviso, que evita duplicados) y
`ClubSelfServiceConfig` (la política «Autogestión del Directorio de Clubes» por
distrito). `DistrictClubSubmission` suma `accountId`, `baseProfileUpdatedAt`,
`claimedAt`, `claimedVia` y `approvedDiff`.

Y la de la **recuperación de acceso unificada** (v4.1440):
`IdentityRecoveryRequest` (cada solicitud de «Olvidé mi contraseña»: estado del
envío, sitio de origen, correlación y la HUELLA del token, nunca el token).

Y las cuatro del **Marketing por Correo Electrónico por sitio** (v4.1442):
`EmailSiteProvider` (el proveedor de cada sitio: credencial CIFRADA, remitente,
estado, límites y delegación), `EmailSiteProviderAudit` (quién cambió qué),
`EmailSendDelivery` (id del mensaje del proveedor y entrega por destinatario) y
`EmailProviderWebhookEvent` (eventos ya procesados: idempotencia).

Y la de la **actividad por destinatario de una campaña** (v4.1474):
`EmailRecipientActivity` (cada apertura y cada clic con su destinatario y su
enlace, sin IP).

Y la de los clubes de My Rotary en el CRM (v4.1486): `RotaryClubCard` (la ficha
de My Rotary de cada club del catálogo, lo corregido a mano y su verificación).

## Identidad única y recuperación de acceso (v4.1440)

**La recuperación de contraseña es del sistema de identidad, no de cada
módulo.** Hasta v4.1439 el ingreso llamaba en paralelo a tres recuperaciones
(Feria, participante, plataforma) y una persona recibía hasta tres correos.
Regla: toda solicitud de «Olvidé mi contraseña» pasa por
`server/lib/identityRecovery.js` (`/api/auth/recover`; las puertas antiguas
delegan) → UN correo `AUTH_PASSWORD_RESET` con la identidad del sitio de origen
(`server/lib/siteIdentity.js`, resuelta contra la BASE, nunca contra el
encabezado) → `/restablecer` universal. **Código nuevo: no crear otro
«olvidé mi contraseña», otra plantilla ni otra página de restablecimiento.**
Detalle: `docs/claude/identidad-y-recuperacion-de-acceso.md`.

## Credenciales

**Nunca escribir cadenas de conexión ni claves en el código.** Siempre
`process.env.DATABASE_URL` (o la variable que corresponda), definida en el
entorno del despliegue.

El 2026-07-28 se encontraron siete archivos con la contraseña de producción de
Neon escrita en texto plano (`test-db.js`, `test-db-fetch.js`, `test_db.js`,
`check.js`, `cleanPasto.js`, `viewPasto.js`, `server/add_new_clubs.js`), todos
versionados. Eran scripts sueltos que nadie importaba; se eliminaron.

Borrarlos **no** los saca del historial de git: quien tenga un clon anterior
sigue viendo la contraseña. Por eso, ante una exposición así, lo que resuelve
es **rotar la credencial en Neon**, no sólo borrar el archivo.

## GitHub

- Repo único: `valkomen-llc/rotary-clubs-app`.
- Rama de trabajo actual: ver instrucciones de la sesión.
- No usar `gh` CLI — usar las MCP tools de GitHub.

## Índice de módulos (`docs/claude/`)

| Módulo | Archivo |
|---|---|
| **Marketing por Correo Electrónico independiente por sitio** (el módulo ya guardaba por `clubId`; lo que no era por sitio: el ENVÍO —`EmailService` caía al Resend central—, la pestaña «Proveedor», el webhook único con baja global, el menú y el sitio de la petición; ahora cada sitio conecta SU proveedor —Resend o SMTP con preajustes Brevo/SendGrid/Mailgun/SES/Postmark— con credencial cifrada que no vuelve a salir, modos `central`/`own`/`delegated`/`none`, **nunca el central como respaldo automático** —todo pasa por `getSiteSender`—, el sitio sale de la sesión con `resolveMarketingClubId`, cola sobre `EmailCampaignRecipient` con reclamo atómico, `SKIP LOCKED`, ritmo y límite diario por sitio, pausa por error de credencial sin repetir envíos, cron `email-queue-tick`, webhook por sitio firmado y deduplicado, «aceptado» ≠ «entregado», «Estado por sitio» y delegación explícita para el central, módulo `email_marketing`; migración única: quien ya enviaba queda «delegado») — v4.1442 (**en el panel de un sitio, «Plantillas» y el modal de campaña sólo muestran las plantillas DEL SITIO —`?site=1` / `site: true`, resuelto por la sesión—, sin las de la plataforma ni del distrito, y un sitio sin ninguna recibe «Plantilla del club · envíos masivos» editable: v4.1444**; **esa plantilla es una COPIA de la «Plantilla Maestra Institucional · Rotary en Acción» —cabecera con el logo del sitio, firma y pie—, y la neutra sin editar de v4.1444 se reemplaza una vez: v4.1445**; **los bloques globales —logo, firma, pie, CTA— se editan desde la pestaña (`EditorGlobal`; antes el diseñador en línea no tenía controles para ellos) y la copia del sitio nace desbloqueada (`unlockDesign`): v4.1446**; **con una plantilla abierta, la lista se repliega a una barra superior desplegable y el editor ocupa todo el ancho, con la vista previa fija y a la altura de la ventana: v4.1447**; **tamaño EXACTO del logo de la cabecera y del pie con barra —`logoHeight`; los máximos no agrandaban un logo pequeño—: v4.1448**; **«✂ Recortar espacios vacíos» del logo: copia PNG recortada con `sharp().trim()` vía `POST /content-activation/templates/trim-logo` con la guarda SSRF de los comprobantes, deshacer: v4.1449**; **reparado —el bucket NO admite ACL: la copia se sube sin ella—, lectura directa de S3 y copia registrada en la Biblioteca; botón «Recortar espacios vacíos» también en la Biblioteca (`/media/:id/trim-whitespace`): v4.1450**; **`{{unsubscribe_url}}` y `{{preferences_url}}` en el catálogo (sólo email): guardar ya no las rechaza y cada envío pone el enlace de baja del contacto (`fillLinkVars`, `deferLinks`): v4.1451**; **«✉️ Enviar prueba» en el editor de plantillas —lo que está en pantalla sin guardar, por `/email-marketing/test-send` con `source: 'template'` y el proveedor del sitio—: v4.1452**; **pestaña «Contactos»: listados, contactos e importación Excel/CSV/pegado por sitio sobre las MISMAS tablas del CRM —sin tablas nuevas—, campañas por uno o varios listados, importar nunca re-suscribe, la baja es del correo y no de la ficha, listados internos fuera de la página de preferencias: v4.1472**; **la plantilla cargada en una campaña queda seleccionada y sus bloques pasan al editor visual —antes seguía el diseño de fábrica y editar la reemplazaba—, y la audiencia dice el sitio y «Ver quiénes»: v4.1473**; **actividad POR DESTINATARIO —«Ver destinatarios»: quién la recibió, abrió e hizo clic y en qué enlace, filtros, exportación y detalle; tabla `EmailRecipientActivity`; «Entregados» = confirmado por el proveedor, nunca los enviados; «Comprobar entrega»—: v4.1474**; **«Reenviar a los afectados» por el enlace dañado de v4.1475 —se lee en Resend el enlace que recibió cada uno; la corrección es una campaña normal `linkfix-<id>`, una por campaña—: v4.1476**) | `docs/claude/marketing-por-correo-por-sitio.md` |
| **Identidad única y recuperación de acceso** (causa raíz de los correos duplicados de «Olvidé mi contraseña»: el ingreso del encabezado llamaba en paralelo a las recuperaciones de la Feria, del participante y de la plataforma, cada una con su correo; ahora `/api/auth/recover` —y las tres puertas antiguas delegan— produce UNA solicitud y UN correo con candado por correo, enfriamiento de 60 s y topes en la base; plantilla única `AUTH_PASSWORD_RESET` con nombre, logotipo, color y dominio del sitio de origen resueltos contra la BASE —el `Origin` sólo es clave de búsqueda—, fondos explícitos para el modo oscuro y texto plano; remitente con el nombre del sitio en la dirección verificada; token de 256 bits con sólo su hash, 60 min, un solo uso, abrir no lo consume; la contraseña nueva en todas las credenciales del correo sin fusionar ni dar permisos; `/restablecer` universal que vuelve a la página de origen; registro `IdentityRecoveryRequest`; pendiente: cerrar sesiones abiertas, SPF/DKIM/DMARC, panel multiservicio y SSO) — v4.1440 (**logotipo del sitio en la cabecera —el primero guardado que sirve, o el PNG que produce `/api/auth/email-logo/:kind/:id` desde un SVG— y el de Club Platform pequeño en el pie: v4.1441**) | `docs/claude/identidad-y-recuperacion-de-acceso.md` |
| **Autogestión del Directorio de Clubes** (Sección C «Cuenta de acceso y autogestión» en el paso 1 del formulario `/clubes/registro`: crear la cuenta o entrar con la cuenta ÚNICA de Club Platform —`EventAttendeeAccount`, sin otra base de credenciales—, trampa para robots, freno de intentos, sin revelar si un correo existe, contraseña nunca en el borrador; **Representante Digital del Club** = vínculo persona ↔ club con siete estados, permisos por club y vigencia por período rotario, el vencimiento se CALCULA; seleccionar o enviar NO da permisos —el Distrito aprueba— y el servidor lo comprueba en cada petición, así que suspender o revocar vale con la sesión abierta; «Mi Club» dentro de `/mi-inscripcion?seccion=mi-club`, no un segundo panel; actualizar = borrador prellenado con lo publicado, que sigue en línea hasta aprobar, con comparador y aviso `STALE_BASE` si lo publicado cambió; el borrador SE CONVIERTE en la solicitud; recuperar registros anteriores sólo por enlace al correo o vinculación manual a una cuenta verificada, nunca por nombre o teléfono, y sin permisos; política por distrito apagada/opcional/obligatoria/transición, piloto `CLUB_SELF_SERVICE_PILOT_DISTRICTS`; portal anterior RETIRADO —filtraba el token de restablecimiento y entregaba clubes por correo coincidente—, sus cuentas migran al iniciar sesión con el mismo hash y acceso PENDIENTE) — v4.1438 (**«Activar acceso de los responsables»: el Distrito crea la cuenta SIN contraseña y autoriza en un paso, con vista previa, a quien ya diligenció el formulario; la persona entra con «Olvidé mi contraseña» —409 `needs_password` mientras tanto—: v4.1439**) | `docs/claude/autogestion-del-directorio-de-clubes.md` |
| **Clubes de My Rotary en el CRM** (Comunicaciones CRM → «Clubes», sólo administración de la plataforma: el enlace de la ficha es la fuente —se lee sin sesión, de a un club— y la captura el respaldo; siempre con revisión antes de guardar; el club vive UNA vez en el Catálogo Maestro con estado `externo`, que no sale en formularios ni en el Directorio; listas inteligentes `rotary_clubs` por país/estado/ciudad/distrito/idioma/tipo/cercanía sobre el motor de v4.1485; «Actualizar desde My Rotary» con antes/después, lo corregido a mano no se pisa, historial por período y «por verificar» desde el 1 de julio; clubes relacionados) — v4.1486 (**importar una lista de enlaces en un paso, sin revisión previa sólo para clubes NUEVOS leídos del enlace; filtros en una línea: v4.1487**) | `docs/claude/clubes-de-my-rotary-en-el-crm.md` |
| **Canales de capacitación** (causa raíz de «No se pudo crear el canal»: slug fijo `capacitaciones` contra el índice único por sitio; ahora varios canales por sitio con slug propio, el principal en `/capacitaciones` y los demás en `/capacitaciones/:canal[/:curso]`; módulo `/admin/canales-capacitacion` —Canales, Cursos y contenidos, Fuentes externas, Clubes y aliados, Analítica, Configuración—; canal SIN carpeta; materiales como REFERENCIAS de Biblioteca, Google Drive, YouTube, Vimeo o enlace, sin copiar ni duplicar; Drive manual o con OAuth de sólo lectura por sitio, sincronización que nunca borra ni toca permisos; lo importado entra en borrador y «Licencias» jamás se publica; clubes por su ficha real del directorio y sección en la ficha del club; reproducciones verificadas ≠ aperturas de reproductor externo) — v4.1423 (**canal MULTICURSO desde una carpeta de la Biblioteca: el canal de carpeta sólo listaba los videos sueltos y la de Cali Pance lo tiene todo en subcarpetas; «Detectar cursos desde esta carpeta» —subcarpeta = curso, 2.º nivel = módulo, tipo real por archivo, vista previa, incluir/excluir, idempotente por id— en borrador, «Publicar cursos seleccionados» con resumen, sincronización con historial que no pisa títulos, pestaña «Resumen», lección con dirección propia y anterior/siguiente, `/capacitaciones` sin principal = directorio; sólo columnas nuevas: v4.1424**; **tipo de canal capacitaciones/cursos al crearlo, «Eliminar» sólo para archivados sin tocar archivos, títulos sin «_» final y sin título repetido bajo el video: v4.1425**; **un canal de CURSOS vive en `/cursos/<canal>[/<curso>[/<lección>]]` —el prefijo lo decide `mode`, `/cursos/:slug` lo reparte `CursoOCanal` con el LMS, slug que no choca con `colecciones` ni con un curso del LMS del sitio, los enlaces `/capacitaciones/…` redirigen, SEO en el servidor—: v4.1426**; **portadas de cursos, módulos y lecciones desde «Cursos y contenidos» —`CoverDialog`: subir a la raíz de la Biblioteca, elegir de ella, portadas de la fuente o URL; sin columnas nuevas (`coverUrl`/`thumbUrl`); lección con portada en «Contenido del curso» y como `poster` del video—: v4.1427**; **«Cursos y capacitaciones» en «Realiza una Acción» del pie del sitio 4281, directo al canal de Cali Pance (`withCoursesLink`, absoluto, agregado al pintar como «Rotario ayuda a Rotario»): v4.1428**) | `docs/claude/canales-de-capacitacion.md` |
| **Compositor Integral de Redes Sociales (Estudio de Contenido IA)** (reorganización en 8 secciones: Publicaciones [Componer, Borradores, Programadas, Publicadas, Historial], Generador de Contenido IA, Reel y Video IA, Infografías, Biblioteca, Calendario Editorial [mensual/semanal/diaria/lista + drag & drop persistido], Rotary en Acción y Cuentas Sociales; botón «Crear publicación» desde todos los generadores sin descargar; matriz dinámica Meta Graph API `v23.0` para 7 formatos —Imagen, Carrusel/multifoto FB, Video, Reel 9:16, Historia 9:16, Texto y Enlace—; asistente IA de copies conectado al Brain y entidades bajo política Gemini/KIE v4.1417 + `recordAiUsage`; personalización independiente FB/IG; vista previa interactiva con zonas seguras; worker persistente backend cada minuto con lock atómico, anti-duplicados, backoff exponencial, política de atraso, reintento aislado por destino y métricas reales; 6 tablas runtime) — v4.1419 | `docs/claude/compositor-integral-redes-sociales.md` |
| **WhatsApp Inteligente** (el WhatsApp de cada club, después de Contactos & Leads: líneas por club/proyecto/programa/evento/campaña sobre el MISMO motor de Comunicaciones CRM —conexión, agente, traza, bandeja, emisor—; asistente guiado de 5 pasos; dos proveedores detrás de la misma capa: Business Platform (oficial) y QR sobre Evolution con una instancia `cpwa-` por línea, webhook firmado por instancia y sesión vigilada; **el QR NO es oficial de Meta: nace bloqueado, lo autoriza el superadministrador y una línea QR sólo RESPONDE** (`sendGuard` con `purpose:'reply'`); conocimiento por niveles compuesto al responder, sólo lo publicado y fichas aprobadas; reglas de seguridad al final de la instrucción; versiones, horario, transferencia, agrupación y topes; bandeja del CLUB —la del CRM es de la plataforma—; roles por persona; caso piloto por procedimiento, sin código exclusivo) — v4.1410 | `docs/claude/whatsapp-inteligente.md` |
| **Códigos QR y ficha pública de los proyectos de la Feria** (código permanente por proyecto `/p/FP-XXXXXX` —la referencia, único y nunca reutilizado—; botón «QR» junto a la insignia EN, en el «⋯» y en el expediente; modal con PNG/SVG, ficha imprimible en plantilla —no IA— PDF A4/Carta/A3 y PNG, copiar, ver y compartir; publicar es explícito y lo público es una FOTOGRAFÍA versionada; inglés SÓLO con la verificación del Cadre bloque a bloque y `translate="no"` contra el traductor del sitio; menú «Códigos QR» con ZIP por club, fichas en lote, CSV y analítica de la edición; vistas y conversiones sin IP, sin bots ni vistas previas; la ficha SIN límite por IP por el Wi-Fi del recinto) — v4.1405 (**se publica todo proyecto POSTULADO —también «En revisión»—, sin el aviso que lo impedía, y «Publicar fichas públicas» en lote que no republica lo retirado: v4.1420**; **la ficha de un proyecto postulado se publica SOLA en el primer escaneo del QR —nunca la retirada por el comité—: v4.1421**) | `docs/claude/codigos-qr-de-proyectos.md` |
| **«Rotario ayuda a Rotario»** (landing de la campaña solidaria, EXCLUSIVA del sitio del Distrito 4281: `/rotario-ayuda-a-rotario`, once bloques y menú interno con el marco de La Fundación Rotaria; contenido en `ContentSection` —sin tablas ni endpoints nuevos— y editor `/admin/rotario-ayuda-a-rotario` dirigido por esquema; nace en BORRADOR y con los datos bancarios SIN VALIDAR; sin pago ni formulario; fase derivada de la fecha límite en hora de Bogotá, contador por días; 404 real fuera del sitio o sin publicar; tarjeta social en el servidor; eventos `solidarity_campaign_*`) — v4.1387 (**sin franja de vista previa ni menú interno sobre la portada: v4.1389**; **video bajo el título con el reproductor y el marco del video institucional de Club Platform —`BrowserFrame` con `address`—: v4.1390**; **sin la franja de datos destacados bajo la portada: v4.1391**; **sin avisos amarillos de vista previa, sin la aclaración suelta y sin el bloque de documentos vacío: v4.1392**; **la portada con video cabe en la primera pantalla —menos relleno y el video acotado por la altura de la ventana—: v4.1393**; **el video suena —`withSound`, botón siempre visible, sonido con la primera interacción si el navegador lo bloquea—: v4.1394**; **la foto de «Nuestra causa» debajo de la frase destacada: v4.1395**; **«Escríbenos para más información» abre un formulario emergente que llega a «Contactos & Leads» (`/leads/submit`, origen `rotario_ayuda_rotario`) y el cierre institucional en una línea —`LEGACY_DEFAULTS` migra los textos de fábrica viejos al leer—: v4.1396**; **«Conoce la iniciativa» puede abrir un PDF en pestaña nueva (`hero.ctaSecundarioUrl`): v4.1397**; **enlace en «Realiza una Acción» del pie sólo en el sitio 4281 y con la página publicada, agregado al pintar —el skin es compartido—: v4.1398**; **el video arranca siempre solo y «reproductor» muestra los controles nativos al pasar el cursor (`withControls`), con aviso «Activar sonido» si el navegador lo silencia: v4.1399**; **el enlace del pie siempre en el sitio 4281 (pedido del cliente) y aviso de BORRADOR con «Publicar ahora» en el editor: v4.1400**; **el enlace del pie, el del editor y el de compartir son ABSOLUTOS a www.rotary4281.org —`solidarityPublicUrl`—, la ruta relativa abierta desde app.clubplatform.org llevaba allá: v4.1403**; **pregunta «¿A qué cuenta se deben consignar los aportes…?» con migración al leer de la lista de fábrica guardada (`LEGACY_FAQ_V4_1421`) y respuestas con párrafos, viñetas y correos enlazados (`RespuestaFaq`): v4.1422**; **plazo ampliado al 30 de enero de 2027 con UNA fecha (`fechas.limite` + marca `{fecha_limite}` resuelta al pintar y en la tarjeta social), lo guardado antes se actualiza al leer (`estado.revision = 2`), aviso «Ampliamos el plazo» bajo la portada, «Reporta los aportes de tu club» con los tres correos, códigos de control sin cantidad por socio, selección del benefactor «Próximamente», hitos con estado y documentos con fechas viejas retirados del público: v4.1453**; **corrección con la presentación oficial: cierre el 23 de diciembre de 2026 y selección del benefactor el 26 (`SOLIDARITY_SELECTION`), revisión 3: v4.1454**) | `docs/claude/rotario-ayuda-a-rotario.md` |
| **Traducción verificada por Cadre** (Feria de Proyectos: «Aprobar versión inglesa» pasa a ser «Verificar traducción» —la MISMA aprobación reforzada, sin segundo proceso—: todo revisado, avisos bloqueantes, justificación, huella exacta, sin autocertificación, idempotente; estado de seguimiento DERIVADO con dos porcentajes; insignia «EN ✓» junto al nombre; columna «Traducción EN», filtros, orden, indicadores y carga por Cadre; perfil `cadre` y `manageTranslation`; vigencia automática registrada una vez con aviso; las aprobaciones anteriores NO se certifican retroactivamente; bitácora `ProjectDossierTranslationEvent`) — v4.1356 (**verificar en UN paso —`markAllReviewed`, los campos traducidos se marcan revisados en la misma transacción— y desde el listado: botón en la columna «Traducción EN» y «Verificar seleccionados»: v4.1357**) | `docs/claude/verificacion-de-traducciones-por-cadres.md` |
| **Sitio web de Club Platform** (el sitio institucional de la PROPIA plataforma, administrado desde `/admin/sitio-institucional` del panel central: entidad propia `PlatformSite*` y NO una fila de `Club` —una fila `type='platform'` se colaba en más de diez listados y conteos—; mismo motor por contenedores de la landing de Programas ampliado a páginas; borrador con bloqueo optimista → vista previa firmada y responsive → revisión atada a la versión → publicación con versión inmutable → reversión directa; una capacidad sólo se anuncia si está VERIFICADA; roles administrador central / editor / revisor validados en el servidor; publicar y ACTIVAR el dominio son dos decisiones; `clubplatform.org` ya no redirige a ciegas: pregunta si el sitio está en vivo; head, robots y sitemap en el servidor; analíticas con host exacto y sin `/admin`; asistente de redacción que sólo propone) — v4.1348 (**cabecera configurable desde «Diseño»: orden del menú, tamaño del logotipo y los dos botones —mostrar, texto, estilo de lista cerrada y orden— con vista previa en vivo: v4.1366**; **el administrador central «Guarda y publica» en un paso sin revisión —la revisión queda para los editores— y lo público sin caché del CDN, que retrasaba lo publicado hasta 15 min: v4.1367**; **la agenda de capacitación en `clubplatform.org/agendar-capacitacion` dentro de la plantilla del sitio —`PlatformToolPage`, `PLATFORM_TOOLS`—, app.clubplatform.org redirige con sus parámetros: v4.1368**; **barra, cabecera y pie PERSISTENTES al navegar —ruta de diseño `PlatformHostLayout`, sólo cambia `<main>`— y `HashRedirector` limitado a `#/ruta`: v4.1369**; **la portada con el fondo de «Somos gente de acción» (`geo`, `SITE_ACTION_BG`), migración única esquema 1 → 2: v4.1370**; **franja de logos bajo la portada —automática con los sitios activos de dominio conectado y logotipo, desplazamiento continuo con pausa y «Reducir movimiento»—, esquema 2 → 3: v4.1371**; **franja SIEMPRE en una línea y logos recortados en el servidor (`/public/logo/:id`, `sharp().trim()`) a la misma altura para que la rueda de Rotary sea igual: v4.1372**; **velocidad (s por logo), alto y ocultos configurables con un gestor «En la franja / Ocultos / Faltan» y el motivo de cada uno; «activo» como `normalizeSiteStatus`, no sólo `status = active`: v4.1373**; **el contacto sale de la portada a `/contacto` con la estructura de la página Contacto de los sitios —`PlatformContactPage`, contenedor oculto como fuente de textos, esquema 3 → 4—: v4.1374**; **orden manual de la franja, «Incluir» sitios que no cumplen el criterio y el dominio del sitio de un Distrito tomado de `District` con el criterio de `by-domain`: v4.1375**; **submenús desplegables en el menú principal —`nav.links[].children`, `NavDropdown` con el comportamiento del `Navbar` de los sitios—: v4.1376**; **íconos en enlaces y opciones del submenú —lista cerrada ampliada con tipos de organización— y el padre ya no se repite dentro de su submenú: v4.1377**; **«Cómo trabajamos» animado —contenedor `process`, COPIA independiente del bloque de Valkomerce en `platform-site/how-we-work/` con sus cuatro animaciones, conceptos de Club Platform, tono/acento/movimiento editables—, entra OCULTO, esquema 4 → 5: v4.1378**; **con la identidad de Club Platform —tonos blanco, gris con textura y azul con textura (`data-identity`), tipografía y tarjetas del sitio, azul Rotary y punto dorado—, esquema 5 → 6: v4.1379**; **lo terminado de las animaciones en el dorado de Club Platform en vez de verde —sólo «Negro» conserva el original—: v4.1380**; **«Cómo funciona»: el recorrido de un club —memoria, casa rotaria virtual, red de apoyo (dibujo `support`) e IA con revisión humana—, textos validados contra los módulos, esquema 6 → 7 que sólo cambia lo que seguía de fábrica: v4.1383**; **video institucional en «Qué es» —tipo de contenido visual tarjetas/imagen/video sin perder los otros, el marco del Hero compartido (`BrowserFrame`), Biblioteca/subida/YouTube/Vimeo con `resolveEventVideo`, carga sólo al reproducir, sin video el público ve las tarjetas—, esquema 7 → 8: v4.1384**; **modo «ambiente» de fábrica: siempre en reproducción, en bucle y sin sonido, sin línea de tiempo; sólo el botón de sonido al pasar el cursor: v4.1385**; **pie institucional con el patrón de My Rotary —banda #0C3C7C y franja #323C44 medidas en su hoja, menú y redes PROPIOS administrables desde «Diseño», legales ocultos sin destino, sólo en este sitio—, esquema 8 → 9: v4.1386**; **«Qué es» con el fondo gris con textura de «Preguntas frecuentes», esquema 9 → 10 sólo si seguía en blanco: v4.1402**; **«Recurso multimedia del Hero»: la columna derecha de la portada es la ventana original, una imagen o un video (Biblioteca, YouTube o Vimeo) en el marco de navegador, limpio o sin marco, con reproducción, encuadre y móvil configurables y respaldo a la portada o a la ventana original —`HeroMedia.tsx`, `heroVisual`—; borrar de la Biblioteca un archivo que usa el sitio pide confirmación (409 `MEDIA_IN_USE`): v4.1429**; **los videos de la portada y de «Qué es» siempre en reproducción, en bucle, sin sonido y SIN mandos visibles —«Mandos del video» desactivados de fábrica en el editor, esquema 10 → 11—: v4.1430**; **Bloque 04 «Tecnología al servicio del talento rotario» —tipo `talent`, azul con círculo y arco punteado, fotos circulares con contorno dorado SIN fotos de relleno (marcadores sólo en la vista previa), seis beneficios 3×2/2/1 sin tarjetas, editor propio `TalentFields`—; esquema 11 → 12 visible SÓLO en el borrador (con «Beneficios» y «Tecnología y arquitectura» ocultos como propuesta, restaurables) y oculto en lo publicado; publicar publica el borrador SANEADO: v4.1431**; **las cuatro animaciones de «Cómo funciona» con los azules del Bloque 04 —«Azul Rotary» = #004080 / #4fb8f0 resuelto al pintar, lo seleccionado azul lleno con texto blanco e ícono celeste, líneas y pulsos celestes, lo terminado dorado—: v4.1432**; **la selección CONSERVA su gris —sin relleno azul—, los azules sólo en íconos, líneas y pulsos: v4.1433**; **NINGÚN fondo azul tampoco en los rótulos, diseño anterior con los azules sólo en detalles: v4.1434**; **«Color del logotipo» del pie —blanco de fábrica como My Rotary, gris claro, escala de grises u original— con un filtro CSS sobre el MISMO archivo, sin subir otra versión (`logoTone`, `FOOTER_LOGO_FILTER`): v4.1435**; **«Beneficios» en el azul pizarra #212C3F del pie de rotary.org con textos en blanco —fondo nuevo `slate` para cualquier bloque, esquema 12 → 13 sólo si seguía en blanco—: v4.1436**; **página «Soluciones → Distritos» en `/soluciones/distritos` DENTRO del motor de páginas —cinco contenedores reutilizables `purpose`/`capabilities`/`ecosystem`/`cases`/`support`, direcciones de hasta 3 niveles, menú «Soluciones» desplegable con migración 13 → 14 sólo del borrador, categorías sólo verificadas, casos sólo autorizados, asistentes con estado real, Rotary en Acción animado con «Reducir movimiento», FAQPage por página y SEO 80/200—: v4.1437**) | `docs/claude/sitio-web-de-club-platform.md` |
| **AI Agent Command Center — Agentes IA** (programa por fases: Fase 0 contención con el criterio único `agentScope.js` —agentes por club, cerebro maestro recortado a lo global y lo propio, orquestadora y chat público por dominio con límite, Mission Control por alcance, herramientas de envío desactivadas, siembra que ya no pisa ediciones — v4.1314; Fase 1 el registro: plantillas con versiones, instalaciones por sitio, integración por TIPO DE SITIO, migración de los heredados con espejo a "Agent", importador de The Agency y habilidades — v4.1315; Fase 2 runtime por pasos con cola y lease, Model Gateway con herramientas, aprobaciones con huella, los tres pilotos con hallazgos deterministas, programaciones y eventos de los módulos, y el módulo **Consumo de IA** que mide cada llamada a un modelo — v4.1316; Fase 3 despliegues por oleadas con plantillas de equipo, confirmación, compuerta de salud y reversión —«desplegar a todos» retirado—, vista por SITIO con alcance forzado por la sesión, mapa de agentes con conexiones reales y workflows de formulación, auditoría web e informe distrital — v4.1317; Fase 4 el maestro sólo recibe lo global, conocimiento por alcances con fuente, pgvector opt-in en tabla LATERAL, presupuestos de plataforma/sitio/agente, alertas que se resuelven solas, rendimiento y revisión financiera de SÓLO lectura — v4.1318; Fases 5–6 piloto controlado con opinión por hallazgo y métricas calculadas al leer, constructor visual de workflows lineales con versiones y el mismo `runWorkflow` (`custom:<id>`), y Membresía con cifras SÓLO agregadas — v4.1319; programa COMPLETO; **el catálogo ES el repositorio msitarzewski/agency-agents: 283 agentes fijados a un commit en `agencyAgentsBundle.js`, restablecimiento único con copia de lo borrado, sin migración de heredados ni pilotos; la tabla `Agent` de Control de Misión VIP no se toca — v4.1323**; **Dirección IA: Director de Inteligencia y Operaciones Rotarias por organización, objetivo → plan → aprobación → pasos sobre workflows existentes → entregable, el modelo no planifica — v4.1329**; **Centro de Equipos de IA: el Resumen son los ocho equipos navegables con plantillas / instalados / activos reales del alcance, vista de equipo paginada que reutiliza ficha, instalación y tareas, agentes en varios equipos SIN copias (`AgentTeamMember` + categorías) que NO da permisos, equipos configurables y Dirección IA por equipos — v4.1331**) | `docs/claude/agentes-ia-command-center.md` |
| **Usuarios de la Feria** (pestaña «Usuarios» de Postulación de Proyectos, sólo perfil admin —`manageUsers`—: cuentas de gestores de proyecto y asistentes al evento de la edición, búsqueda sin tildes, perfil; asignar contraseña escrita o generada —sólo el hash, la generada se ve UNA vez— o enlace de 24 h para copiar, correo opcional que informa si salió; vinculadas y suspendidas no; bitácora `FairUserAccessLog` sin la contraseña; «Olvidé mi contraseña» ya no descarta el fallo del correo) — v4.1342 | `docs/claude/usuarios-de-la-feria.md` |
| **Exchange — traslados y conciliación financiera de la Feria** (columna «Exchange» en «Proyectos postulados» junto a Pago y Valor; capa de CONTROL sobre el motor de traslados de la Bóveda —que sólo LEE: registrar y revertir siguen en `BulkDisbursementBar`—; operación = lote o desembolso, asignación = cada `Disbursement`, comprobante compartido una vez; pago, traslado y conciliación con estados independientes; conciliar exige comprobante + referencia y explicar la diferencia, lo conciliado se reabre con motivo y el original queda en el historial; tasa REGISTRADA con fuente, nada se convierte, KPIs por moneda; soportes privados validados por bytes; perfil `exchange_viewer` de sólo consulta para el administrador del evento por acceso concedido o relación con el evento, sin datos personales; CSV de operaciones y de asignaciones) — v4.1335 | `docs/claude/exchange-traslados-y-conciliacion.md` |
| **Barra lateral minimizable del panel** (todos los sitios: minimizar a 80 px con sólo íconos y su título flotante FIJO fuera de la barra —la lista con overflow lo recortaría—, accesible con teclado, sólo en escritorio, preferencia en el navegador, ⌘K maximiza) — v4.1333 (**minimizada, el logotipo pasa al encabezado junto al título: v4.1334**; **arranca SIEMPRE minimizada, maximizar sólo dura la pestaña: v4.1341**) | `docs/claude/barra-lateral-minimizable.md` |
| **Seguimiento documental de los proyectos (Feria de Proyectos)** («Proyectos postulados» como centro de control: avance REAL de Formulación y FDD con UNA sola cuenta —`formProgressOf`, válidos y aplicables, 100 % sólo si todo está— también en «Mi Proyecto»; presentación entregada por el club y validada por bytes; video desde su módulo; Video Pitch aparte; avance global sólo sobre lo obligatorio que aplica; diligenciado ≠ entregado ≠ validado, la validación con huella de lo revisado; «No aplica» por proyecto con motivo; semáforo con fecha límite por edición; indicadores, filtros combinables, detalle, recordatorios con vista previa, registro y reintento; exportaciones) — v4.1332 (**«Seguimiento de presentaciones y videos» por CLUBES y por proyectos —un club cumple si TODOS sus proyectos entregaron, «X/N Parcial» si no; llave de club distrito + nombre normalizado; activos sin borradores, rechazados, retirados ni archivados y sin mirar el pago; cargado ≠ validado; tarjetas que filtran la tabla con `entrega`/`entregaPor` por `filterDocRows`, detalle por club `/seguimiento-documental/clubes` y recordatorios por alcance—: v4.1455**; **notificaciones masivas por correo y WhatsApp en UNA herramienta —selección por proyecto/club desde cada indicador, foco presentación/video, correo con la estructura de la Plantilla Maestra, plantilla de UTILIDAD `feria_documentacion_pendiente` atada a la línea de la Feria elegida en la edición, creada y aprobada desde el panel, uno por proyecto, sin credenciales, baja respetada, correo y WhatsApp = un recordatorio—: v4.1462**; **las plantillas se administran en SU módulo y la herramienta sólo las ELIGE —4 de correo creadas UNA vez en Marketing por Correo → Plantillas del sitio de la Feria sobre la Maestra, ámbito `project.*` en el catálogo, 4 de WhatsApp de Utilidad por foco; sólo activas/aprobadas; formato integrado de respaldo—: v4.1463**; **las cuatro de correo nacen también al abrir Marketing por Correo → Plantillas del sitio de la Feria, sin duplicar: v4.1464**; **cabecera (logo 60 px), firma, pie y botón de «Feria · Documentación pendiente» en TODAS las plantillas de correo de la Feria y en las nuevas, sólo ese sitio (`syncFairTemplateStyle`): v4.1465**; **cada envío queda como campaña-registro `docrem-<lote>` en Marketing por Correo → Campañas de la Feria —también los anteriores—, no se reenvía ni borra; correos espaciados con reintento ante «Demasiadas solicitudes»: v4.1466**; **el intervalo mínimo entre recordatorios se mide POR CANAL —el correo de hoy no impide el primer WhatsApp; el tope sigue contando lotes—: v4.1467**; **«0 aperturas» era «sin medir»: estos correos llevan ahora píxel, enlaces e id del proveedor, y el reporte comprueba con Resend la entrega de cada destinatario, también la de los últimos 30 días (`documentReminderDelivery.js`): v4.1469**; **«Analítica avanzada» también comprueba la entrega —nunca «0 entregados» sin preguntar— y dice remitente, dominio y DMARC: v4.1470**; **destinatarios adicionales con copia del correo —una por persona y lote, canal `email_copy` sin proyectos: no suma a topes, campaña ni aperturas—: v4.1471**; **el avance de «Mi proyecto» lleva a la sección del video y de la presentación: v4.1477**; **«Mi proyecto» simplificado —avance en la cabecera en vez de «Salir», con UNA carga compartida con el panel (`useClubDocStatus`); sin las cajas Postulación/Formularios/Plazo ni la cabecera y el cierre de la sección de video; la inscripción arriba si falta el pago y al final si está pagada; tarjetas minimizables (`CollapsibleCard`)—: v4.1478**; **las dos tarjetas de video con marco común (`VideoOptionCard`), misma altura y detalle desplegable —el valor del Video Pitch NUNCA de entrada, sólo en el detalle y en el resumen antes de pagar— y la página al ancho de la ficha del evento (`max-w-7xl`): v4.1479**; **en el Video Pitch el CLUB lee «aporte», nunca pago/precio/compra —`CLUB_COMMERCIAL_LABELS`, `clubWording`; el comité conserva sus rótulos—, «Pendiente» en vez de «Sin costo», la plantilla de presentación en un solo lugar y tres columnas de formularios: v4.1480**; **el porcentaje de avance SÓLO en la cabecera; el panel no lo repite ni dice «Sin fecha límite»: v4.1481**; **la explicación de cada bloque va detrás de una «i» (`InfoTip`), nunca una fecha límite ni un error; cabecera con club, distrito y referencia en renglones y sin las etiquetas de estado: v4.1482**; **los íconos junto al encargado abren su conversación en WhatsApp Web o un correo —`project.contact` sólo con `viewPersonalData`, teléfono validado sin inventar indicativo, no cuenta como recordatorio—: v4.1484**) | `docs/claude/seguimiento-documental-de-proyectos.md` |
| **Edición de proyectos después del cierre (Feria de Proyectos)** (la fecha límite cierra las postulaciones NUEVAS —wizard y envío de borradores, en el servidor— y la edición de lo ya inscrito la decide la política «Edición de proyectos después del cierre» de la Convocatoria: vigencia, formularios, regla por estado, alcance y campos sensibles bloqueados EN EL SERVIDOR; criterio genérico reutilizable `postCloseEditPolicy.js`; «Reabrir edición» es la autorización individual y ya no devuelve a borrador; editar no mueve estado, fecha de postulación ni pago; bitácora campo a campo en `ProjectDossierRevision`, filtro y «Marcar cambios como revisados») — v4.1330 (**plazo de edición completa para los gestores —todos los campos, también «En revisión»—, de fábrica hasta el 2026-11-20 y ampliable desde la Convocatoria: v4.1340**) | `docs/claude/edicion-de-proyectos-despues-del-cierre.md` |
| **Expediente integral del proyecto (Feria de Proyectos)** («Ver» abre el expediente con 8 pestañas: todo el formulario real —registro, Formulación y FDD— también los campos vacíos; edición auditada campo a campo con lista blanca, motivo para cifras y 409 si otro cambió; traducción al inglés con IA SÓLO de lo narrativo, editor de dos columnas, glosario Rotary, estado DERIVADO por huella, versiones aprobadas inmutables; fichas PDF ES/EN/bilingüe con vista previa y marca de borrador; libretas; lote en ZIP y traducción secuencial; perfil «Traductores»; no toca estados ni pagos) — v4.1324 (**el GESTOR descarga su ficha técnica desde «Mi Proyecto» —`/portal/ficha`, proyecto del token, sin documento, pagos ni espacios del Distrito, logotipo de la Feria traído por el servidor—, y todas las fichas en Open Sans con respaldo en Helvetica: v4.1345**; **la ficha del gestor incluye la Aprobación institucional —sólo se quita `adminOnly`—, el desglose del presupuesto es tabla con total y diferencia, y lo solicitado al FDD se indica bajo la tabla de la Formulación: v4.1347**; **la portada suma los clubes escritos en «Club Rotario» de la Formulación o del FDD y una fila «Total» del desglose no se numera ni se suma —se muestra aparte—: v4.1353**; **la portada toma el TÍTULO y el CLUB PRINCIPAL de lo diligenciado (Formulación → FDD → registro), el club del registro pasa a participantes, y el formulario avisa de la fila que parece el total: v4.1354**; **el «Registro inicial» de la ficha también: «Club postulante» y «Nombre del proyecto» dicen lo diligenciado, con lo inscrito debajo en gris: v4.1355**; **y el PRESUPUESTO —el del FDD o el «Costo del Proyecto» de la Formulación— y el área de enfoque: v4.1358**) | `docs/claude/expediente-integral-del-proyecto.md` |
| **Editar el valor de la inscripción de un proyecto de la Feria** («Editar valor» en la ficha: 250.000 → 100.000 u otro, motivo obligatorio; `metadata.amountOverride` + la línea; `lineAmountOfRow` es la ÚNICA puerta del valor para la orden, el desglose y la confirmación manual; en un pagado cambia sólo la línea, nunca `amountReceived`; cobro abierto expirado; historial antes/después) — v4.1313 | `docs/claude/editar-el-valor-de-un-proyecto.md` |
| **Importar el comprobante de una inscripción desde una URL** (botón debajo de «Subir comprobante»; el SERVIDOR descarga con guardas contra SSRF validadas en el `lookup` del socket, cada redirección revisada, tipo por los bytes, copia propia en el prefijo privado del evento, vinculación por el id de la inscripción vía `replaceCompletedReceipt`; no cambia estado ni pago; huella SHA-256 contra duplicados; enlace guardado sin tokens; tarjeta «Comprobante adjunto» con visor y descarga; lote por `importMeta.receiptUrl` diseñado) — v4.1312 | `docs/claude/importar-comprobantes-desde-url.md` |
| **Sustituir una postulación de la Feria por otra del mismo club, con su pago** (verificar contra la base, Stripe y la Bóveda con bloqueo ante cualquier diferencia; aplicar en una transacción con huella; el pago se queda en su ancla y el conservado queda `coveredBy`, sin copiar referencias de Stripe; el pago anterior se guarda y etiqueta; auditoría antes/después; idempotente; caso Cúcuta FP-GLMGQL → FP-GVGEQX) — v4.1311 | `docs/claude/sustituir-una-postulacion-con-su-pago.md` |
| **Confirmar a mano el pago de un inscrito al evento** (nacional, internacional, CADRE: ventana con comprobante a S3 privado propio de cada inscripción, fila de pago `provider = manual`, mismo final que Stripe/PayPal con correo opcional, UPDATE condicional; «Cambiar a → Pago confirmado» abre la ventana) — v4.1310 | `docs/claude/inscripciones-a-eventos-feria-de-proyectos.md` (sección v4.1310) |
| **Confirmación manual de pagos de la Feria** (comprobante adjunto a S3 privado validado por sus bytes, el mismo pago cubre la inscripción completa de dos proyectos con el dinero una sola vez en el ancla, la línea se escribe si faltaba para sumar al recaudo, fecha con zona, UPDATE condicional; no va a la Bóveda a propósito) — v4.1308 | `docs/claude/confirmacion-manual-de-pagos-de-la-feria.md` |
| **Los módulos del panel ocupan el ancho completo** (ningún módulo se encierra en `max-w-* mx-auto`: el ancho y el relleno los pone `AdminLayout`; barrera `check:admin-width` en `prebuild`, escape `ancho-acotado-ok`) — v4.1307 | `docs/claude/ancho-completo-del-panel.md` |
| **Archivos del Directorio Distrital de Clubes** (el logotipo no subía: presign ajeno sin `size` → 400 siempre y sin URL; ahora «Club Media Uploader» con confirmación del servidor, progreso, reintento, reemplazo y eliminación; borrador con token del servidor y guardado automático; validación por bytes, HEIC → JPG, sin EXIF/GPS; privado hasta aprobar; panel «Archivos del registro»; portal del club con el mismo componente) — v4.1306 (**aprobar ya no falla con «tipo entero: NaN»: el año de fundación y los socios escritos como texto se leen con `clubProfileNumbers.js`, nunca `Number(texto)`: v4.1336**) | `docs/claude/archivos-del-directorio-de-clubes.md` |
| **Vistas previas HEIC/HEIF de los aportes** (fotos de iPhone/Samsung en Visitas del Gobernador y Solicitudes de Rotary en Acción: vista previa JPEG + miniatura al lado del original intacto, registro idempotente con candado y reintentos, galería de revisión con visor, recuperación por lotes de lo ya enviado, publicación a la Biblioteca por el JPEG) — v4.1305 | `docs/claude/vistas-previas-heic-de-los-aportes.md` |
| **Cursos y capacitaciones** (LMS de Rotary en Acción, Fase 1: la categoría renombrada con dos modalidades, «Mis cursos y capacitaciones» con colecciones, cursos, módulos, lecciones, recursos, guardado automático y carga confirmada por bytes; «Gestión educativa» para el comité; biblioteca pública `/cursos` con acceso por modalidad; nueve tablas propias; Fases 2 y 3 diseñadas, no activadas) — v4.1302 (**contenido externo por referencia: videos, PDF y documentos de Google Drive dentro del curso sin copiar archivos —`externalContentSpec.js`, `ExternalContentPlayer`, la URL del visor la construye el sistema y sólo de hosts permitidos—, verificación de disponibilidad con diagnóstico, la lección no se borra si el archivo falta, «completada» sólo por decisión de la persona: v4.1382**) | `docs/claude/cursos-y-capacitaciones.md` |
| **Hasta dos proyectos por club: la INSCRIPCIÓN** (modalidad en el paso 1 del wizard, una ficha por proyecto, primer proyecto $250.000 y segundo con tarifa especial $100.000 en UN solo pago; con el primero ya pagado, cobro complementario; «Mis proyectos postulados» con un token por proyecto; agregar/quitar/restaurar el segundo; indicadores de clubes frente a proyectos y recaudo por posición; tarifas administrables; lo heredado migra a inscripciones de un proyecto) — v4.1299 (**pagar uno o los dos: «Pagar los 2 proyectos» / «Pagar solo el primer proyecto» con su total, `scope` validado en el servidor: v4.1344**) | `docs/claude/dos-proyectos-por-club.md` |
| **Videos de proyectos** (el video PROPIO del club, sin costo: dos tarjetas lado a lado en `/mi-proyecto`, subida privada validada por bytes con «recibido» sólo confirmado por el servidor, versiones, autorización con evidencia, revisión del comité con motivo, configuración por edición; módulo unificado «Videos de proyectos» que también monta el Video Pitch Profesional) — v4.1298 | `docs/claude/videos-de-proyectos.md` |
| **Video Pitch Profesional de la Feria de Proyectos** (tarjeta en `/mi-proyecto`, formulario precargado con materiales al almacenamiento privado, bandeja «Video Pitch» en Postulación de Proyectos, guiones con IA sobre el expediente real, aprobación del club, producción y entrega auditadas) — v4.1293 (paso B = un campo: v4.1295; **capa comercial: planes administrables, órdenes con precio histórico, Stripe por el webhook único, pagar después, compuerta de producción y exoneración auditada: v4.1296**; **valor especial USD 65 / habitual USD 130 desde el catálogo, órdenes pendientes de planes retirados rehechas sin tocar lo pagado, duración contratada, voz preferida, y sección audiovisual de «Mi proyecto» —video propio, Video Pitch y presentación juntos, tras el avance—: v4.1477**) | `docs/claude/video-pitch.md` |
| **Formulario institucional de programas** (`/formulario-programas`: un solo formulario guiado por esquema y configurable por programa, carga inicial / actualización / aporte, borrador en servidor con enlace secreto y recuperación por correo, archivos privados con carga directa o multiparte reanudable, revisión por ítem en la pestaña «Formulario institucional» que convierte lo aprobado en solicitudes del flujo editorial; nada se publica ni se sobrescribe solo) — v4.1286 (**diez pasos con bloques desplegables, resumen con edición y borradores anteriores migrados: v4.1287**) | `docs/claude/formulario-institucional-de-programas.md` |
| **Programas** (identidad única por programa, vinculación distrital, activación por clubes con contenido central compartido, formato «Gestión de contenidos» en tres pasos, flujo editorial con revisión médica sólo para lo clínico, página pública `/programas/:slug` por secciones, cuatro formularios públicos, solicitudes con seguimiento, donación por enlace externo, auditoría y métricas; piloto D4281 «Clínicas Ponseti» en borrador) — v4.1280 (**la landing por contenedores con borrador, vista previa y publicación, fiel a la referencia: v4.1281; con los patrones institucionales del sitio: v4.1282**) | `docs/claude/programas.md` |
| **Estadísticas de descarga de los documentos de un evento** (la «Guía descargable» de hoteles: el botón público pasa por la plataforma, registro en una sentencia sin IP, histórico por versión que sobrevive a reemplazar/quitar/desactivar, cifra y panel «Ver estadísticas» sólo en el administrador, filtros por fecha) — v4.1279 | `docs/claude/estadisticas-de-descarga-de-documentos-de-un-evento.md` |
| **Enlaces inteligentes y códigos QR dinámicos** (Configuración → Identidad; varios QR por enlace, vigencia 30/90/nunca/fecha calculada en el servidor, estados derivados del reloj, página institucional, analítica por QR frente a enlace directo, resumen del sitio; descargas PNG/SVG/PDF verificadas con dos codificadores) — v4.1278 | `docs/claude/enlaces-inteligentes-y-codigos-qr.md` |
| **Programación del evento** (segundo carrusel en la ficha pública, el MISMO `MediaGallery` de la galería, con título y descripción propios, antes del contenido HTML; `metadata.schedule`, capacidad Multimedia, editor `EventScheduleEditor` en la pestaña Multimedia; sin tablas) — v4.1457 | `docs/claude/programacion-del-evento.md` |
| Movimiento de la portada del evento (Ken Burns en la ficha pública, configurable por evento en Multimedia, encendido por defecto) — v4.1276.0 (**continuo y vivo con «Reducir movimiento»: v4.1277.0**) | `docs/claude/movimiento-de-la-portada-del-evento.md` |
| **Hoteles de la conferencia** (sección pública de diapositivas entre el carrusel de fotos y el HTML de la ficha; pestaña «🏨 Hoteles y alojamiento»; subida prefirmada validada por bytes y optimizada en WebP; historial sellado por el servidor; liberación acotada de archivos sin uso; PDF → diapositivas es Fase 2) — v4.1275.0 | `docs/claude/hoteles-de-la-conferencia.md` |
| Carrusel de la «Imagen lateral del evento» (varias imágenes con alt/enlace/estado propios, miniaturas reordenables, «Configuración del carrusel» por evento, vista previa con el mismo componente, migración al leer de la imagen única) — v4.1273.0 (avance automático corregido: v4.1274.0) | `docs/claude/carrusel-de-la-imagen-lateral-del-evento.md` |
| **Catálogo Maestro de Clubes** — la fuente ÚNICA de clubes (Directorio = catálogo; lista estática sólo semilla; catálogo vivo para todos los formularios; estados, alias, duplicados reversibles, importación con revisión, permisos por distrito) — v4.1269 (**el Directorio público abre con los clubes que ya diligenciaron su información, con portada primero: v4.1350**; **«C.R.» no es parte del nombre: «Fusagasugá», no «C.R. Fusagasugá», limpieza única con bitácora: v4.1351**) | `docs/claude/catalogo-maestro-de-clubes.md` |
| Guía de pago por COLROTARIOS / AvalPay en el paso 4 de «Completar inscripción» (tarjeta contextual, configurable por evento, concepto verificado, volver de pagar sin perder el paso) — v4.1268 | `docs/claude/guia-de-pago-colrotarios.md` |
| La cuenta del participante en «Completar inscripción» (crear acceso o entrar con la cuenta de siempre, «Mis eventos», vincular lo anterior sólo con el correo demostrado, envío idempotente) — v4.1267 (**subir o reemplazar el comprobante desde la ficha del panel y desde «Mis eventos», el anterior conservado en el historial: v4.1291**) | `docs/claude/cuenta-del-participante-en-completar-inscripcion.md` |
| Secretaría Digital — Control de Aportes (rol de sólo lectura y descarga sobre la Bóveda, vigencia del acceso por período rotario, auditoría de consultas y descargas, pestaña «Control y Justificación de Aportes») — v4.1265 (**vuelve a ver Eventos, como antes del rol: v4.1288; y Analíticas: v4.1289; suma el Estudio de Contenido: v4.1290; suma Rotary en Acción completo: v4.1303**; **suma Contactos & Leads sin borrar ni crear: v4.1401**) | `docs/claude/secretaria-digital-control-de-aportes.md` |
| Plantilla oficial de presentación del proyecto (Recursos y plantillas de la Feria: subir, versionar, descarga autenticada y auditada desde `/mi-proyecto`, analítica de quién descargó) — v4.1264 | `docs/claude/plantilla-de-presentacion.md` |
| Visitas del Gobernador (sección de Rotary en Acción: formulario público en `dominio.org/visitas-del-gobernador` en tres pasos, gestión, publicación sin duplicar) — v4.1260 (dirección canónica: v4.1261; tres pasos: v4.1262; **paso 1 sin título ni motivo, descripción 80–700 y Gobernador del período desde la configuración del distrito: v4.1283; Memoria institucional por seis categorías nuevas, las anteriores conservadas: v4.1284; fotos HEIC visibles: v4.1305**) | `docs/claude/visitas-del-gobernador.md` |
| Centro de Gestión del Evento (dashboard de la Feria: proyectos e inscripciones embebidos) — v4.1259 (**columnas FDD y FAP en Proyectos postulados, leídas de la Solicitud de Aportes del FDD de cada proyecto, con orden numérico, rangos y exportaciones; el orden de la tabla pedía el del clic anterior: v4.1304**) | `docs/claude/centro-de-gestion-del-evento.md` |
| Conciliación de inscripciones y traslados de un evento — **dominio PROPIO de Eventos, sin la Bóveda** (v4.1250; corrige v4.1248–v4.1249, que usaban la Bóveda) | `docs/claude/conciliacion-de-inscripciones-y-traslados-de-un-evento.md` |
| El ciclo de vida de un evento (próximos, en curso, finalizados, por confirmar; historial en `/eventos/anteriores`) — v4.1247 | `docs/claude/el-ciclo-de-vida-de-un-evento.md` |
| Persistencia del Editor Visual de Plantillas (Email Marketing) — v4.1235 | `docs/claude/persistencia-del-editor-visual-de-plantillas.md` |
| Generador de Outros IA — v4.647 (el selector de outros con el generador apagado: v4.1241) | `docs/claude/generador-de-outros-ia.md` |
| Outro sobre un video de la Biblioteca — v4.1039 | `docs/claude/outro-sobre-un-video-de-la-biblioteca.md` |
| Creador de Reels IA — v4.797 (voz en off con diagnóstico y borrador → aplicar: v4.1236–v4.1238; motor KIE: v4.1239; Google Gemini: v4.1240; el outro se pega sobre el Reel montado: v4.1245; volver a montar sin el Creador y en dos pasos: v4.1246; **Reel estándar de 3 a 6 fotos con duración calculada, «Formato del video» 9:16/16:9, «Reglas de edición con IA» —limpieza de logotipos SUPERPUESTOS en la misma pasada que la adaptación, sin máscara; lo físico y la autoría se conservan—, instrucciones propias que se suman a los tres modelos, revisión y aprobación de las fotos ANTES de los créditos de video (`reviewing_images`, `awaitsUser`, fuera del barrido), reutilización de fotos ya procesadas, desglose previo de créditos y ocho etapas con estado propio: v4.1404**; **pipeline de imagen por etapas —detección dedicada de superpuestos, limpieza LOCAL verificada por una segunda inspección, ampliación con la foto PROTEGIDA donde el modelo la puso (excepción expresa a la Regla #1), control de calidad independiente que habilita «Aprobar», conservación medida sobre la región real sin contar lo limpiado, reintentos por causa con tope de créditos; nada sin control se anima y NUNCA la original en silencio («Requiere corrección»)—: v4.1407; los Reels que ya estaban en revisión siguen las reglas nuevas: v4.1408**; **preservación facial en el VIDEO —«Fidelidad visual y animación»: estilos Cinematográfico seguro (de fábrica, estrategia `camara`: dolly/paralaje con las personas quietas) / natural / dinámico, prompt maestro y negativo del cliente (el negativo INTEGRADO en el prompt: la auditoría mostró que Kling 2.6 en KIE sólo recibe prompt, imagen, duración y sonido), control automático por riesgo de rostros, QA de video por criterio sobre la secuencia completa con corroboración de dos fotogramas, escalera narrativo → conservador → camara → foto en movimiento sin IA AUTOMÁTICA (supersede v4.1029; `REEL_AUTO_STILL_FALLBACK=off` la restituye) y nunca una escena rechazada por identidad—: v4.1415**; **sin visión no se gasta un crédito de KIE —el Reel se detiene antes de procesar, una foto sin detección no se amplía—, respaldo de visión por KIE en `generateCopy` (proveedor `kie`, chat con la forma de OpenAI; OpenAI y Gemini sin saldo eran la causa del «26 %» con logotipos) y «Revisar fotografías» desde la Biblioteca: v4.1416**; **«Living Moment Animation» —SUPERSEDE la política de v4.1415: movimiento INTERNO obligatorio (la cámara sólo complementa; validador que compensa desplazamiento, zoom y brillo), plan de movimiento por foto, intensidades automática/sutil/natural/dinámica/deportiva/cinematográfica, prompt maestro y negativo «Living Moment» del cliente, regeneración por DIAGNÓSTICO con correcciones y modelo alternativo Kling 2.5 Turbo Pro, SIN sustitución estática automática («Animación pendiente de resolución», fuera del montaje; `REEL_AUTO_STILL_FALLBACK=on` la restituye), regenerar con instrucciones; Kling 2.1 Pro con su id real `kling/v2-1-pro`—: v4.1418**) | `docs/claude/creador-de-reels-ia.md` |
| «Maneras de Contribuir» en el Generador de Publicaciones — v4.967 | `docs/claude/maneras-de-contribuir-en-el-generador-de-publicaciones.md` |
| El directorio de socios se deja encontrar — v4.985 | `docs/claude/el-directorio-de-socios-se-deja-encontrar.md` |
| Aportes de contenido a una campaña — v4.968 (participación y difusión: v4.972; topes 50 MB / 2 GB: v4.1242) | `docs/claude/aportes-de-contenido-a-una-campana.md` |
| Solicitud → artículo de noticia — v4.1003 | `docs/claude/solicitud-articulo-de-noticia.md` |
| Analítica de Redes Sociales — v4.1053 | `docs/claude/analitica-de-redes-sociales.md` |
| Publicar una noticia en Facebook — v4.1013 (cambiar la imagen de la publicación: v4.1244) | `docs/claude/publicar-una-noticia-en-facebook.md` |
| Solicitud → Reel para redes — v4.1010 | `docs/claude/solicitud-reel-para-redes.md` |
| Solicitudes de contenido: la BANDEJA — v4.999 | `docs/claude/solicitudes-de-contenido-la-bandeja.md` |
| El tablero de campañas — v4.990 | `docs/claude/el-tablero-de-campanas.md` |
| El sitio edita la campaña compartida — v4.988 (matiza v4.987) | `docs/claude/el-sitio-edita-la-campana-compartida.md` |
| Sin el accesorio «Página de aportes sin campaña» — v4.989 | `docs/claude/sin-el-accesorio-pagina-de-aportes-sin-campana.md` |
| Una sola herramienta: Campañas de Contribución — v4.987 (supersede v4.986; el alcance de escritura lo matiza v4.988) | `docs/claude/una-sola-herramienta-campanas-de-contribucion.md` |
| Distribución multi-destino — v4.864 (vista previa v4.865, panel de grupos v4.876) | `docs/claude/distribucion-multi-destino.md` |
| WhatsApp CRM — motor de automatización — v4.701 (**el agente responde los mensajes reales y el panel lo demuestra: traza por mensaje, cinco silencios corregidos, verde falso de la suscripción, prueba real y reporte de sin respuesta: v4.1285**; **«Dirigir el webhook a esta plataforma» en la TARJETA de la línea —«Suscribir al webhook» re-suscribía la app del token; «Verificar» y cambiar el token no cambian la suscripción—, token de verificación propio si falta, el diagnóstico nombra la app del token: v4.1362**; **el 131049 de Meta en las campañas —marketing a EE. UU. +1 o límite por persona— se explica por fila, sin «Corregir número», el reintento lo omite y la verificación previa avisa de los +1 (`whatsappCampaignFailure.js`): v4.1363**; **listas inteligentes de la Feria —encargados que aún no suben el video, salen solos al subirlo; regla en `metadata.smart`, miembros reales, `refreshSmartLists` antes de contar o enviar, y sin lectura no se envía—: v4.1485**) | `docs/claude/whatsapp-crm.md` |
| Inscripciones a eventos / Feria de Proyectos — v4.648 (PayPal de la plataforma por defecto en el pago: v4.1251; **la Feria de Proyectos cobra SÓLO con tarjeta —ni inscripciones ni aportes por PayPal, `fairPaymentPolicy.js`; el Distrito 4281 lo conserva—: v4.1483**; seleccionar, editar y eliminar desde el listado: v4.1263; mostrar u ocultar el botón público de cada categoría: v4.1266) | `docs/claude/inscripciones-a-eventos-feria-de-proyectos.md` |
| Aniversarios IA — v4.895 (motor multimodelo: v4.897; **FLUJO SIMPLE: v4.907**) | `docs/claude/aniversarios-ia.md` |
| Cuentas institucionales como identidades de acceso — v4.932 | `docs/claude/cuentas-institucionales-como-identidades-de-acceso.md` |
| El asistente de redacción de Noticias — v4.891 | `docs/claude/el-asistente-de-redaccion-de-noticias.md` |
| Publicaciones fantasma: maestro y réplicas — v4.938 (dónde se publica una noticia que ya existe: distrito y COLROTARIOS por defecto, v4.1243) | `docs/claude/publicaciones-fantasma-maestro-y-replicas.md` |
| La dirección de un artículo — v4.873 | `docs/claude/la-direccion-de-un-articulo.md` |
| El estado «En construcción» de un sitio — v4.883 | `docs/claude/el-estado-en-construccion-de-un-sitio.md` |
| Lo que el panel descarga para abrirse — v4.880 | `docs/claude/lo-que-el-panel-descarga-para-abrirse.md` |
| Slider Global / Llamados a la Acción — v4.879 | `docs/claude/slider-global-llamados-a-la-accion.md` |
| Los bloques de la página pública de Proyectos — v4.750 | `docs/claude/los-bloques-de-la-pagina-publica-de-proyectos.md` |
| Notificaciones de Contribuciones — v4.855 (Fase 0: la traza) | `docs/claude/notificaciones-de-contribuciones.md` |
| En qué moneda se cobra un aporte — v4.834 | `docs/claude/en-que-moneda-se-cobra-un-aporte.md` |
| Infografías de Campaña (Generador de Publicaciones) — v4.833 (Fase 1) | `docs/claude/infografias-de-campana.md` |
| Campañas de Contribución — v4.807 (COMPLETO, F1-F5) | `docs/claude/campanas-de-contribucion.md` |
| Un solo camino de cobro para los aportes — v4.808 | `docs/claude/un-solo-camino-de-cobro-para-los-aportes.md` |
| La agenda del Distrito: traer eventos del ecosistema — v4.747 | `docs/claude/la-agenda-del-distrito-traer-eventos-del-ecosistema.md` |
| Postulación de Proyectos — ediciones (v4.683; fechas importantes editables: v4.1252; **postular NO exige pagar, postulación y pago desacoplados: v4.1253**, supersede el bloqueo fijo de v4.979; **sólo el sitio de la Feria administra el módulo —el grant RBAC cuenta sólo si es de ese sitio—: v4.1325; sin perfil en la Feria (`viewer`) no se ve nada, 403 `NO_FAIR_PROFILE`: v4.1326**; **la caja «Inscripción a la Feria de Proyectos» de /mi-proyecto en acordeón, minimizada por defecto, «Pagar inscripción» siempre a la vista: v4.1343**) | `docs/claude/postulacion-de-proyectos.md` |
| Formularios del proyecto (Gestión de Proyectos) — v4.788 (**«Clubes participantes en el proyecto»: tipo `clubs` del Catálogo Maestro, opcional, agregado al leer a las plantillas guardadas: v4.1346**) | `docs/claude/formularios-del-proyecto.md` |
| Plantillas IA (Generador de Diseños) — v4.729 | `docs/claude/plantillas-ia.md` |
| Generador de Pendones | `docs/claude/generador-de-pendones.md` |
| La Bóveda de Fondos — libro mayor en sombra (v4.847, Fase 1) | `docs/claude/la-boveda-de-fondos.md` |
| Reenviar la conciliación de un traslado — v4.1014 | `docs/claude/reenviar-la-conciliacion-de-un-traslado.md` |
| El ciclo de vida de un aporte — v4.885 | `docs/claude/el-ciclo-de-vida-de-un-aporte.md` |
| El dinero de otra fuente llega a la Bóveda — v4.1025 | `docs/claude/el-dinero-de-otra-fuente-llega-a-la-boveda.md` |
| Aportes por PayPal — v4.866 | `docs/claude/aportes-por-paypal.md` |
| SEO Inteligente (AI SEO Engine) — v4.703 | `docs/claude/seo-inteligente.md` |
| Tipo de sitio y portada — v4.737 | `docs/claude/tipo-de-sitio-y-portada.md` |
| El dominio propio de un sitio — v4.743 (**un club no guarda el dominio de otro club o de un Distrito —409 `DOMAIN_TAKEN`—, slug automático del nombre y aviso en el listado; caso Tuluá El Lago con rotary4281.org: v4.1359**; **«Abrir Sitio» y Analíticas con el club DEL USUARIO —`/admin/my-site`, dominio ajeno descartado al leer, Analíticas ya no suma el dominio del Distrito a cualquier club del distrito, un club común no gana el dominio de un Distrito en el sitio público—: v4.1360**; **la cabecera y el alcance de Analíticas de un club salen de su SESIÓN —`?hostname=` sólo para el administrador de la plataforma, ni el dominio del panel ni `districtId` le dan el del Distrito—, «Abrir Sitio» sólo con la dirección del servidor y el dueño de un dominio se reconoce aunque esté guardado como `https://…/` o sólo por su subdominio (`normDomainSql`): v4.1361**; **el sitio público ya no le presta `rotary4281.org` a TODO club del distrito (sólo al sitio del Distrito) y Configuración sólo envía «Dominio Propio» si se editó —el dominio prestado bloqueaba con 409 guardar el logo—: v4.1409**) | `docs/claude/el-dominio-propio-de-un-sitio.md` |
| El pool registrador de un dominio — v4.877 | `docs/claude/el-pool-registrador-de-un-dominio.md` |
| Un PDF público de la Biblioteca se abre en el móvil — v4.1016 | `docs/claude/un-pdf-publico-de-la-biblioteca-se-abre-en-el-movil.md` |
| Qué entra en el menú y qué botones se muestran — v4.1022 | `docs/claude/que-entra-en-el-menu-y-que-botones-se-muestran.md` |
| El período rotario en un título — v4.1023 | `docs/claude/el-periodo-rotario-en-un-titulo.md` |
| El botón flotante del sitio — v4.1021 | `docs/claude/el-boton-flotante-del-sitio.md` |
| Redirecciones de enlaces por sitio — v4.781 | `docs/claude/redirecciones-de-enlaces-por-sitio.md` |
| La barra de vencimiento de un sitio — v4.878 | `docs/claude/la-barra-de-vencimiento-de-un-sitio.md` |
| Recursos que cambian con el idioma — v4.699 | `docs/claude/recursos-que-cambian-con-el-idioma.md` |
| Carpetas de la Librería de Medios — v4.738 | `docs/claude/carpetas-de-la-libreria-de-medios.md` |
| Traducción del sitio público — v4.662 (**ventana de idioma al entrar: sugiere el del navegador —nunca la IP—, elegir se recuerda un año y cerrar 30 días, `language_prompt` encendido en la Feria y apagado en el resto: v4.1468**) | `docs/claude/traduccion-del-sitio-publico.md` |
| La pantalla en blanco del panel — v4.791 | `docs/claude/la-pantalla-en-blanco-del-panel.md` |
| Disponibilidad: ninguna dependencia lenta deja un sitio en blanco — v4.1180 | `docs/claude/disponibilidad-ninguna-dependencia-lenta-deja-un-sitio-en-bl.md` |
| Rendimiento de carga — v4.659 | `docs/claude/rendimiento-de-carga.md` |
| Botones configurables (CTA) — v4.657 | `docs/claude/botones-configurables.md` |
| Acceso e identidades (v4.655) (**la sesión del panel vencida se detecta en cualquier petición —`sessionExpiry.ts` envuelve `fetch` y sólo mira—, se avisa UNA vez y se renueva en otra pestaña sin perder lo que hay en pantalla —`/login?reauth=1` + evento `storage`—: v4.1406**; **el aviso salía al entrar a CUALQUIER sitio —`Bearer null` de un visitante, la comprobación de arranque y páginas públicas—: ahora sólo en `/admin`, sólo si la pestaña tuvo sesión y nunca por la comprobación marcada con `X-Session-Probe`: v4.1443**) | `docs/claude/acceso-e-identidades.md` |
