# Marketing por Correo Electrónico independiente por sitio (v4.1442)

El módulo `/admin/email-marketing` (Panel, Campañas, Automatizaciones,
Plantillas, Calendario, Proveedor) ya guardaba todo por `clubId`. Lo que NO era
por sitio, y es lo que este cambio corrige:

1. **El envío.** `EmailService.sendEmail` cae al Resend de la plataforma cuando
   el club no tiene SMTP: cualquier sitio habría enviado con la credencial
   central.
2. **La pestaña «Proveedor»** era la configuración global de la plataforma.
3. **El webhook** era uno solo y daba de baja el correo en TODOS los sitios.
4. **El menú** sólo aparecía al superadministrador y a los sitios de evento.
5. **El sitio de la petición**: un usuario de sitio sin `clubId` caía al club
   central (`resolveClubId` del CRM).
6. **El envío era síncrono**, con tope de 500 y sin reclamo atómico.

## Reglas que no se rompen

- **Nunca el proveedor central como respaldo automático.** Todo envío de
  marketing pasa por `getSiteSender(clubId)` (`server/lib/siteEmailSender.js`).
  Código nuevo: NO llamar a `EmailService.sendEmail` desde campañas ni
  automatizaciones (`test:email:provider` lo rechaza en el controlador).
- **El sitio sale de la sesión**, nunca del cliente:
  `server/lib/emailMarketingTenant.js` → `resolveMarketingClubId`. Sólo el
  administrador de la plataforma conserva el `resolveClubId` del CRM. Un
  usuario de sitio sin sitio obtiene `null` (listas vacías / 400), no el central.
- **La credencial se cifra** (`tokenCrypto.js`, `TOKEN_ENCRYPTION_KEY`) y no
  vuelve a salir: la API sólo dice `hasSecret` / `hasWebhookSecret`. Sin la
  variable, guardar responde 503 `ENCRYPTION_UNAVAILABLE`; jamás texto plano.
- **Las tareas asíncronas llevan su sitio**: cada fila de
  `EmailCampaignRecipient` tiene `clubId` y el cron resuelve el emisor por la
  campaña, no por lo que haya en pantalla.

## Modos de envío (`resolveSendMode`, `emailProviderSpec.js`)

| Modo | Quién | Por dónde sale |
|---|---|---|
| `central` | el sitio central (`EMAIL_MARKETING_CENTRAL_CLUB_ID` o el club de plataforma heredado) | configuración de la plataforma, como siempre |
| `own` | sitio con proveedor **conectado** | su Resend o su SMTP |
| `delegated` | sitio autorizado EXPRESAMENTE por el superadministrador | infraestructura central, auditado |
| `none` | el resto | no envía: `PROVIDER_NOT_CONFIGURED`, `PROVIDER_NOT_VERIFIED`, `PROVIDER_ERROR` (HTTP 409) |

Estado del proveedor: `unconfigured → pending → connected | error`. Cambiar
credencial, proveedor, host, usuario o remitente lo devuelve a `pending`;
guardar sólo el secreto del webhook o los límites no.

**Migración única** (la primera vez que se crea `EmailSiteProvider`): los
sitios que ya tenían campañas enviadas, enviándose o programadas quedan en
`delegated` (auditoría `delegation_migrated`), para no cortarles un envío que
ya hacían por la infraestructura central. Es visible y revocable en «Estado por
sitio». No se asigna ninguna campaña central a otro sitio.

## Proveedores

Sin integraciones nuevas: las dos que ya existían (Resend por HTTP y SMTP con
nodemailer). Brevo, SendGrid, Mailgun, Amazon SES, Postmark y Resend-SMTP son
**preajustes de SMTP** (`SMTP_PRESETS`). `nodemailer` se agregó a
`package.json`: `EmailService` lo importaba sin estar instalado.

- SMTP: host público obligatorio (`isForbiddenSmtpHost` rechaza localhost,
  `.local`, `.internal` e IP literales) y puertos 25/465/587/2525.
- Verificar: Resend → `GET /domains` y el dominio del remitente debe estar
  `verified` (clave restringida → `pending`, se confirma con «Enviar prueba»);
  SMTP → `transport.verify()`.
- El remitente de una campaña sólo se respeta si es del MISMO dominio que el
  configurado (`pickFromAddress`).

## La cola

Sobre `EmailCampaignRecipient` (sin tabla nueva de cola): estados
`queued | sending | sent | failed | cancelled`.

- `dispatchCampaign`: puerta de envío → destinatarios → reclamo ATÓMICO de la
  campaña (`UPDATE … WHERE status = ANY`) → encola → drena en línea hasta 40 s.
  Dos clics = un envío (409 `ALREADY_SENDING`).
- `processEmailQueue` (cron `/api/cron/email-queue-tick`, cada minuto): filas
  con `FOR UPDATE SKIP LOCKED`, turno entre campañas, ritmo y límite diario del
  sitio.
- Error de **autenticación** → la campaña queda `failed` (pausada) con lo
  pendiente en `queued`, y el proveedor en `error`. «Reintentar» reanuda sin
  repetir a quien ya recibió. Sólo afecta a ese sitio.
- Fila en `sending` más de 15 min → `failed` «resultado incierto»: NO se
  reenvía (pudo haber salido).
- Resend lleva `Idempotency-Key: em-<rid>`.
- Programadas: el cron sólo encola. Sitio sin proveedor → la campaña SIGUE
  programada (`waiting`), auditoría una vez al día.
- `POST /:id/cancel` cancela lo pendiente.
- La prueba A/B sigue síncrona (muestra ≤ 500), con la misma puerta y emisor.

## Webhooks y métricas

`POST /api/public/em/webhook/:token` — un token por sitio. Exige el secreto de
firma del sitio (Svix, `whsec_…`, tolerancia 5 min), deduplica por
`clubId:svix-id` en `EmailProviderWebhookEvent` y TODO `UPDATE` filtra por ese
`clubId`: un evento de un sitio con el id de un mensaje ajeno no toca nada.
Rebote permanente o queja → baja del contacto sólo en ese sitio. `api/index.js`
y `server/server.js` guardan `req.rawBody` para esa ruta.

`EmailSendDelivery` distingue **aceptado por el proveedor** / **entregado** /
rebote / queja / fallido. Aperturas y clics siguen saliendo del píxel y los
enlaces de la plataforma y se presentan como indicadores aproximados. Los
eventos de entrega por webhook sólo existen para Resend; con SMTP se ve
«aceptado» y el seguimiento propio.

## Administrador central

- Su módulo no cambia. En «Proveedor» ve la configuración de la plataforma y,
  debajo, **«Estado por sitio»** (`GET /provider/sites`): modo, estado, último
  error, campañas, en cola. Nunca credenciales.
- «Delegar envío / Retirar delegación» (`PUT /provider/sites/:clubId/delegation`).
- Registro de un sitio (`/provider/sites/:clubId/audit`): la consulta misma
  queda auditada (`support_audit_viewed`).
- Activar o desactivar: módulo `email_marketing` de Gestión de Módulos
  (`siteModulesSpec`, encendido de fábrica), exigido en el servidor con
  `requireSiteModule('email_marketing')`.

## Tablas (runtime, fuera de Prisma)

`EmailSiteProvider`, `EmailSiteProviderAudit`, `EmailSendDelivery`,
`EmailProviderWebhookEvent` — `ensureEmailProviderSchema`
(`emailProviderStore.js`). `schema.prisma` no se tocó. Reversa: revertir el
código; las cuatro tablas pueden quedarse (nada más las lee) o eliminarse.

## Pruebas

- `npm run test:email:provider` — en `prebuild`, sin base ni red.
- `npm run test:email:tenancy` — integración con Postgres LOCAL (se niega a
  correr contra otra base) y red simulada: Tuluá El Lago + segundo sitio +
  sitio sin proveedor + central. 67 comprobaciones.

## Pendiente / límites conocidos

- Eventos de entrega por webhook para proveedores SMTP (Brevo, SendGrid…).
- Zona horaria de la organización (la programación usa la del navegador).
- La audiencia sigue siendo «contactos activos no dados de baja»:
  `consentState` no se exige todavía.
- El superadministrador opera siempre sobre el sitio central (no hay «entrar
  como sitio» en este módulo).
- Los correos internos de «notificar» de una automatización siguen por
  `EmailService`.


## Plantillas: cada sitio ve sólo las suyas (v4.1444.0)

**Problema:** en el panel de un sitio (caso Tuluá El Lago), la pestaña
«Plantillas» y el selector del modal de campaña listaban las plantillas
GLOBALES (Rotary en Acción, Feria de Proyectos, Directorio de Clubes y las
cuatro del flujo): `templateVisibleTo` ofrece toda global a cualquier sesión,
porque Rotary en Acción las necesita.

**Regla:** el Marketing por Correo de un sitio pide `?site=1` (lista) o manda
`site: true` (crear, duplicar, «Guardar como plantilla»). Para quien NO es
administrador de la plataforma, `contentActivationTemplateController` resuelve
el sitio con `resolveMarketingClubId` (la sesión, nunca el navegador) y:

- lista SÓLO `scope = <sitio>` (consulta filtrada en la base, no recorte del
  `LIMIT 100` general);
- lo creado o duplicado nace en ese sitio (`siteScopeOf`): un administrador de
  distrito tiene varios clubes en `grant.clubIds` y `clubIds[0]` no es su sitio;
- si el sitio no tiene NINGUNA plantilla de correo (de cualquier estado), nace
  «Plantilla del club · envíos masivos» (`ensureSiteStarterTemplate`): activa,
  neutra, con el nombre del club, HTML renderizado con `renderDesignToHtml` del
  servidor e id determinista `ct_site_<clubId>` + `ON CONFLICT DO NOTHING`
  (dos pestañas no crean dos). Si el club borra todas, vuelve a nacer una.

El administrador de la plataforma (aun con `site=1`) y Rotary en Acción (sin
`site=1`, `<TemplatesTab />` sin `siteOnly`) conservan la biblioteca completa.
Las campañas que ya congelaron una versión global no cambian. No se borró
ninguna plantilla global. Pruebas: `scripts/test-email-site-provider.mjs`
(estáticas, prebuild) y prueba local con Postgres (aislamiento A/B, cabecera o
`clubId` ajenos ignorados, sin duplicados).

### La plantilla inicial es una copia de la maestra (v4.1445.0)

Pedido del cliente: partir de la estructura visual de «Plantilla Maestra
Institucional · Rotary en Acción» (cabecera adaptable con el logo del sitio,
bloques globales, firma, CTA de Club Platform y pie), no de una plantilla en
blanco. `ensureSiteStarterTemplate` copia el diseño, asunto y preheader VIVOS de
`tpl-rotary-en-accion-master` (`SITE_STARTER_SOURCE_ID`; respaldo
`createRotaryMasterDesign()` y, en último caso, el neutro). El HTML se pinta en
el servidor con la identidad del sitio (`siteContext` armado con `Club.logo`,
`name`, `domain` y el criterio del 4281 de `getActiveSiteBrandingContext`), así
que la cabecera muestra el logo del sitio igual que el editor.

Migración: la plantilla neutra de v4.1444.0 se reemplaza UNA vez, sólo si sigue
intacta (versión 1 y primer bloque `site-h1`, condición dentro del mismo
`UPDATE`); se reescribe también su fila de versión 1. Una plantilla que el club
ya editó nunca se toca. La maestra global no se modifica.

### Todos los bloques de la copia se editan (v4.1446.0)

**Causa:** el diseñador en línea de la pestaña «Plantillas»
(`MessageDesigner/EmailDesigner.tsx`) no tenía caso para `type: 'global'`:
`EditorBloque` devolvía `null`, así que al tocar el logo (bloque 1) o el pie no
aparecía ningún control. Además la maestra marca sus bloques globales como
`isProtected` y, en el Editor Visual, un bloque protegido no se edita en línea.

**Arreglo:** `EditorGlobal` edita los campos que el bloque trae, de una lista
cerrada con su control (`GLOBAL_FIELDS`: logo con selector de la Biblioteca,
tamaños, títulos, lema, botón, WhatsApp, redes, texto legal y colores; el logo
de la cabecera vacío = logo del sitio). Los tipos sin editor en línea (tabla,
menú) ofrecen abrir el Editor Visual (`onOpenVisual`). En el servidor,
`unlockDesign` deja la copia del sitio con `isProtected/isLocked` en `false`; la
copia de v4.1445 que siga en versión 1 se desbloquea una vez (sólo las marcas, no
el contenido). La maestra global sigue protegida.

## v4.1447.0 — el editor de plantillas a todo el ancho

Pedido del cliente: con la lista de plantillas a la izquierda (2/5 del ancho) el
editor quedaba angosto y la vista previa recortaba el correo de 600 px.

- `TemplatesTab.tsx`: con una plantilla abierta (`sel` o `selError`) la lista
  se repliega a una barra superior —«☰ Plantillas (n)», nombre y versión,
  «+ Nueva», «✨ IA», «Editor Visual de Plantillas»— y el editor ocupa todo el
  ancho. La lista (`listControls`, JSX compartido, NO un componente anidado) se
  despliega encima en un panel flotante que se cierra al elegir o al hacer clic
  fuera. Sin plantilla abierta se mantiene la vista de dos columnas.
- `EmailDesigner.tsx`: columnas 5/7 (bloques / vista previa), vista previa
  `sticky` con alto `max(480px, calc(100vh - 220px))`. Vale también para
  Rotary en Acción, que usa el mismo diseñador.

## v4.1448.0 — el tamaño del logo de la cabecera y del pie

Causa: `logoMaxWidth`/`logoMaxHeight` se pintaban como `max-width`/`max-height`
con `width/height:auto`: son TOPES, y un logo de menos píxeles que el tope no
crece. Por eso subir «Ancho máx.» a 800 no cambiaba nada. El logo del pie
tenía `max-height:48px` fijo, sin control.

- Campo nuevo `logoHeight` (alto EXACTO, 16–240 px, `logoHeightOf` en
  `src/lib/emailBlocks.ts`) en `rotary_header` y `rotary_footer`: con valor,
  la imagen sale con `height` (atributo y estilo), `width:auto` y
  `max-width:100%`; sin valor, rige lo de siempre, así que las plantillas no
  tocadas se ven igual.
- `EmailDesigner.tsx`: tipo de campo `logosize` (barra + número + − / +),
  siempre visible en cabecera y pie; muestra el tamaño actual cuando aún no
  se fijó. Los campos «Ancho/Alto máx.» salieron de la pestaña.
- `VisualTemplateEditor.tsx`: la cabecera cambia sus dos barras de máximos
  por una de alto exacto, y el pie suma la suya.

## v4.1449.0 — «✂ Recortar espacios vacíos» del logo

Pedido del cliente: el logo de la cabecera venía exportado sobre una mesa de
trabajo 16:9 y, aun con la barra de tamaño, el alto vacío lo dejaba pequeño.

- `server/lib/logoTrim.js` → `trimLogoBuffer`: `sharp().trim({threshold:18})`
  (borde transparente o del color de la esquina, el criterio del sitio de Club
  Platform y del correo de recuperación), margen de 4 px transparente, PNG,
  lado máximo 2000 px. Si no hay borde que quitar, o el recorte dejaría menos
  de 8 px, devuelve `changed:false` y no se sube nada.
- `POST /api/content-activation/templates/trim-logo` `{ url }` (literal ANTES
  de las paramétricas): descarga con `fetchReceiptFromUrl` —la guarda contra
  SSRF de «Importar comprobante desde URL»: HTTPS, sin hosts internos, cada
  redirección revisada, tipo por los bytes— y sólo acepta PNG/JPG/WebP (SVG
  → 415). Sube una COPIA `clubs/<sitio de la sesión>/email-logos/logo-recortado-<sha>.png`
  pública; el original nunca se toca. La carpeta sale de
  `resolveMarketingClubId`, nunca del navegador.
- `EmailDesigner.tsx` (`EditorGlobal`): botón junto a «Logo (imagen)» de la
  cabecera y del pie, aviso con el antes/después y «Deshacer» a la dirección
  anterior. Con el logo vacío (el del sitio) pide elegirlo primero.
- Pendiente: el mismo botón en el Editor Visual de Plantillas.

## v4.1450.0 — el recorte del logo, reparado y en la Biblioteca

Falla de v4.1449: el botón respondía «No se pudo recortar el logo.» (el 500
genérico). La copia se subía con `ACL: 'public-read'` y el bucket no admite
ACL —ninguna subida de la Biblioteca la manda; lo público lo da la política del
bucket—. Además la descarga pasaba por la red pública con la guarda de los
comprobantes, innecesaria para un objeto propio.

- `server/lib/logoTrim.js`: `ownS3KeyOf` reconoce las direcciones del bucket
  propio (virtual-host y path-style, sólo HTTPS); `readS3Object` lee con
  GetObject y tope de 8 MB; `imageMimeOf` decide el tipo por los bytes;
  `storeTrimmedCopy` sube la copia SIN ACL a `clubs/<club>/images/` y la
  REGISTRA en `Media` (misma forma que `/media/save`; si el registro falla, la
  copia igual sirve).
- `trim-logo`: bucket propio → S3 directo; otra web → `fetchReceiptFromUrl`.
  La copia va a la Biblioteca del sitio de la sesión, en la carpeta del
  original sólo si el original es de ese mismo sitio. Los errores devuelven
  `details`, y el editor los muestra.
- Biblioteca (`server/routes/media.js` → `POST /media/:id/trim-whitespace`,
  mismo permiso que «Convertir»; `MediaLibrary.tsx`, botón en el detalle de
  la imagen): copia PNG en la misma carpeta, el original intacto.


## v4.1451.0 — `{{unsubscribe_url}}` es una variable del correo

**Síntoma**: guardar una plantilla personalizada (copia de la Plantilla Maestra)
respondía «Variables desconocidas en el email: {{unsubscribe_url}}.» El pie
legal de la maestra y del Editor Visual traen
`<a href="{{unsubscribe_url}}">Preferencias de comunicación y cancelar suscripción</a>`,
pero `VARIABLE_CATALOG` (`server/lib/contentActivationVariables.js`) no la
conocía y `assertEmailDesign` → `findUnknownVars` rechazaba el guardado.
Además, NINGÚN envío la sustituía: los constructores sólo añadían su propio pie,
así que el enlace quedaba con la dirección literal `{{unsubscribe_url}}`.

**Arreglo**:
- `unsubscribe_url` y `preferences_url` entran al catálogo (servidor y espejo
  `src/lib/contentActivationVariables.ts`) con `canales: ['email']`. Son
  enlaces de SISTEMA (`LINK_VARS`): los pone el envío, uno por contacto.
- `renderWithDefaults(…, { deferLinks: true })` los deja intactos y no los
  cuenta como faltantes; `fillLinkVars(html, { unsubscribeUrl, preferencesUrl })`
  los reemplaza (escapados, con espacios y `|por defecto`).
- Envío: `buildEmailHtml` (emailMarketingController, antes de `wrapLinks`),
  `buildStepHtml` (emailAutomationController) y `buildFullEmailHtml`
  (rotaryMarketingController) ponen `${baseUrl}/api/public/unsubscribe?cid=<contacto>`
  y `/api/public/preferences?cid=<contacto>`.
- Activación de contenido (`buildFinalEmail`): usa `vars.unsubscribe_url` si
  quien llama lo trae; si no, el enlace queda inerte (`#`), nunca el literal.
  Pendiente: esos destinatarios no son `CrmContact` y no tienen baja propia.
- WhatsApp (`validateWhatsAppFields` / `assertWhatsAppFields`) las sigue
  rechazando, y sus fichas de variables sólo muestran las de `whatsapp`.
- Pruebas: `scripts/test-content-activation-templates.mjs` (108).


## v4.1452.0 — Correo de prueba desde el editor de plantillas

`TemplatesTab.tsx`: bloque «Enviar correo de prueba a» (prellenado con el
correo de `rotary_user`) + «✉️ Enviar prueba», visible con cualquier plantilla
abierta. Manda `renderDesignToHtml(editDesign)` —lo que está en pantalla, SIN
guardar— al endpoint EXISTENTE `POST /email-marketing/test-send` con
`source: 'template'` y el preheader; no hay endpoint nuevo.

`sendTest` (emailMarketingController) con `source: 'template'`:
- sin nombre de contacto, para que los `|por defecto` se vean como los verá
  quien no tenga nombre; `{{club.name}}` = nombre del sitio de la sesión;
- el HTML del diseño va a ancho completo bajo una franja «PRUEBA» (antes se
  encerraba en un contenedor de 600 px con relleno, pensado para el contenido
  de una campaña), con el preheader oculto;
- `{{unsubscribe_url}}` / `{{preferences_url}}` → `#`: una prueba no da de
  baja a nadie;
- tope de 900 KB; sale por `getSiteSender(clubId)` —el proveedor del SITIO,
  nunca el central como respaldo— y no crea destinatarios ni métricas.


## v4.1473.0 — La plantilla cargada y la audiencia del sitio, a la vista

- El selector de plantillas tenía `value=""` fijo: nunca mostraba la elegida.
  Ahora su valor es `templateRef` (`design._template` = `{ id, version, name }`),
  también al reabrir la campaña y en modo HTML.
- **Cargar una plantilla cambia `content` Y `builderDesign`.** Antes sólo
  cambiaba `content`: el editor seguía con `DEFAULT_DESIGN` y tocar un bloque
  re-renderizaba ese diseño encima de la plantilla. Con bloques se abre el
  editor visual en vista previa; sin ellos (guardada con `design: {}`), HTML.
- Borradores anteriores: `isStaleDefaultDesign` los reconoce (diseño de fábrica
  con otro contenido) y se recuperan los bloques de ESA versión sólo si su HTML
  es idéntico al guardado. Abrir nunca cambia lo que se va a enviar.
- Audiencia: siempre fue del sitio de la sesión (`resolveRecipients`), pero la
  pantalla no lo decía. `/audience` responde `siteName` y los primeros 200
  `recipients`, calculados con la MISMA función del envío.

## v4.1472.0 — Contactos y listados de cada sitio

Pedido del cliente (referencia: FluentCRM): crear listados, crear e importar
contactos, organizarlos y enviar campañas a cada listado, dentro del módulo y
de forma independiente por sitio.

**No hay tablas nuevas ni otra base de contactos.** Son las del Directorio CRM
(`WhatsAppContact`, `WhatsAppContactList`, `WhatsAppListMember`), de donde las
campañas ya tomaban su audiencia. Un contacto creado aquí es el mismo que ve el
CRM/WhatsApp del sitio.

- Código: `server/lib/emailContactsSpec.js` (reglas puras),
  `server/controllers/emailContactsController.js`, rutas `/email-marketing/lists`
  y `/email-marketing/contacts…` (literales antes que `/:id`),
  `src/lib/contactImport.ts` (leer archivos) y
  `src/components/admin/email-marketing/contacts/`.
- **El sitio sale de la sesión** (`resolveMarketingClubId`) y va en el `WHERE` de
  toda consulta. La página ya no llama a `/crm/lists`.
- **Listados compartidos** por otro sitio (`siteIds`): se ven y se les puede
  enviar, no se editan ni se listan sus contactos.
- **Suscrito** = `sendableSql`: sin archivar, sin baja, estado `active` o
  `subscribed` y correo válido. Es la misma cuenta de la campaña:
  `resolveRecipients` ahora filtra el estado también en la audiencia por listado
  (antes salían `pending` y `unsubscribed`).
- **La baja es del correo, no de la ficha**: si un correo está dos veces en el
  sitio y una ficha se dio de baja, no recibe por la otra. Por eso volver a
  suscribir (panel o página de preferencias) levanta la baja de todas.
- **Importar nunca re-suscribe.** Exige declarar la autorización
  (`consentState = granted` y su origen en los contactos nuevos). Empareja por
  correo; si el teléfono es de un contacto SIN correo, lo completa; si es de otra
  persona, el contacto entra sin teléfono (`(phone, clubId)` es único). «fill»
  sólo llena lo vacío; «update» pisa, pero una celda vacía nunca borra. Lotes de
  500 desde la pantalla (tope 1.000), en transacción y con candado por sitio:
  repetir un lote no duplica.
- **Eliminar un contacto** lo borra sólo si no se dio de baja y no tiene mensajes
  de WhatsApp; si no, se archiva y sale de los listados (la baja se conserva).
- **Eliminar un listado** conserva los contactos y se rechaza (409) si lo usa una
  campaña programada o en envío.
- **Preferencias públicas**: los listados creados aquí nacen internos
  (`metadata.prefsHidden`); los anteriores siguen visibles hasta que se editen.
- El teléfono pasa a opcional si la columna seguía `NOT NULL`
  (`ensurePhoneOptional`, una comprobación por arranque).
- Pruebas: `npm run test:email:contacts` (prebuild) y
  `npm run test:email:contacts:db` (Postgres LOCAL, red simulada).
- Pendiente: segmentos dinámicos guardados e importar desde «Contactos & Leads».

## v4.1474.0 — Quién la recibió, quién la abrió y dónde hizo clic

Pedido del cliente tras la primera campaña real: ver la actividad por persona,
con la tabla de destinatarios de FluentCRM como referencia.

- **El hueco**: `EmailLinkClick` guardaba el enlace pulsado sin decir quién lo
  pulsó. `EmailRecipientActivity` (tabla lateral, `server/lib/emailRecipientActivity.js`)
  guarda cada apertura y cada clic con su `rid`, sin IP y con tope de 200 por
  destinatario. Los TOTALES siguen saliendo de `EmailCampaignRecipient`: lo
  anterior cuenta y se presenta como «sin detalle» / «Enlace no registrado».
- **Una sola definición de cada estado** (`FILTER_SQL`): conteos, filtros y
  filas salen de ahí. «No lo recibieron» = fallido o rebotado.
- **«Entregado» sólo si lo confirmó el proveedor.** `getAnalytics` devolvía los
  enviados como entregados; ahora `funnel.delivered` es `null` sin confirmación
  y la interfaz dice «Sin confirmar». `checkCampaignDelivery` pregunta a Resend
  con la credencial DEL SITIO si envió por la suya, o la central si es delegado;
  recorre `/emails` (`listProviderEmails`, compartida con las notificaciones de
  la Feria) y sólo lee. Con SMTP o una credencial de «sólo envío» se explica.
- Los enlaces de baja y preferencias se guardan sin sus parámetros (llevan el
  contacto). `trackClick` convierte `&amp;` en `&`: los enlaces con varios
  parámetros llegaban rotos.
- «Interacción por hora» se cuenta en la zona de quien mira (`?tz=`).
- Interfaz: `CampaignRecipients.tsx`, desde el listado, el reporte (cada cifra
  abre su filtro) y la analítica.
- Las aperturas son aproximadas por naturaleza: un cliente que bloquea imágenes
  no se cuenta y uno que las precarga (Apple Mail) cuenta sin que nadie lea.
- Pruebas: `npm run test:email:recipients:db` (Postgres local).

## v4.1475.0 — Los enlaces llevaban a «Log in to Vercel»

- **Causa raíz**: la cola la mueve `email-queue-tick` y Vercel llama a los crons
  por la dirección del despliegue (`rotary-clubs-website-….vercel.app`). El
  enlace de seguimiento, el píxel y la baja se armaban con el `Host` de esa
  petición. Esa dirección tiene Vercel Authentication: nadie de fuera entra.
  Los primeros correos, enviados dentro de la petición del panel, sí salían
  bien; todos los de la cola, no. Por eso además casi no había aperturas: el
  píxel tampoco cargaba.
- **Regla**: `publicOriginOf(req)` / `safeOrigin(origen)`; un host interno, vacío
  o malformado cae en `PUBLIC_BASE_URL` o `https://app.clubplatform.org`.
  `buildEmailHtml`, `buildStepHtml` e `instrumentReminderHtml` lo vuelven a
  aplicar: es la última puerta antes de que el correo salga.
- **Lo ya enviado no se corrige desde el código**: el enlace viaja dentro del
  correo. Vuelve a funcionar si en Vercel → proyecto → Settings → Deployment
  Protection se elige «(Legacy) Pre-Production Deployments» (las direcciones de
  producción, también las pasadas, quedan abiertas y las vistas previas siguen
  protegidas), mientras ese despliegue no se borre.
- Pruebas: `scripts/test-public-origin.mjs` (en `prebuild`) y
  `npm run test:email:contacts:db`.

## v4.1476.0 — «Reenviar a los afectados» por el enlace dañado

- `server/lib/emailLinkRepair.js` + `LinkRepair.tsx` (dentro de «Ver
  destinatarios»). Sólo para lo enviado antes de `LINKS_FIXED_AT`.
- **Quién es afectado**: quien abrió o hizo clic NO lo es (se midió con el
  enlace bueno). Del resto se lee el correo que guarda Resend (`GET
  /emails/:id`) y se mira su enlace; queda en `EmailSendDelivery.linkState`
  (columna de runtime). Si no se puede leer (SMTP, credencial de sólo envío,
  404) se estima por la hora (`claimedAt` > 41 s después del primero) y la
  pantalla lo dice. La hora sola NO basta: el cron puede drenar a la vez que el
  panel.
- La revisión va por tramos de 25 s; la pantalla llama hasta `unread = 0`.
- **La corrección es una campaña normal** con id `linkfix-<campaña>` (una por
  campaña) y un listado interno con el mismo id. El envío, la cola, las bajas y
  el proveedor son los de siempre: no hay un segundo camino de envío.
- Pruebas: `npm run test:email:link-repair:db`.
