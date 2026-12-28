<!-- Léelo ANTES de tocar el avance de los formularios del proyecto, las columnas documentales de «Proyectos postulados», los recordatorios de documentación, la entrega de la presentación o el avance que ve el club en «Mi Proyecto». -->

## Seguimiento documental de los proyectos — v4.1332

Pedido del comité (XII Feria, Valledupar 2027): convertir «Proyectos postulados»
(`/admin/dashboard?panel=proyectos` y el módulo Postulación de Proyectos) en un
centro de control del cumplimiento documental: avance real de la Formulación y
del FDD, estado de la presentación, del video y del Video Pitch, avance global,
faltantes, validación administrativa, recordatorios con fecha límite.

### Diagnóstico (cómo estaba hasta v4.1331)

- **El avance de un formulario era `completionOf`** (`projectFormEngine.js`):
  obligatorios CON VALOR ÷ obligatorios, `Math.round`. No miraba el formato
  (un correo «abc» contaba), no entendía condiciones y podía mostrar 100 % con
  un campo pendiente (199/200 → 100). Se guardaba en `completionPct` al
  guardar y la tarjeta de «Mi Proyecto» LEÍA esa columna: si cambiaba la
  plantilla, la cifra quedaba vieja.
- «Avance general» de «Mi Proyecto» era un promedio calculado en el navegador.
- **No existía la entrega de la presentación**: sólo la descarga de la
  plantilla (v4.1264). El video propio (v4.1298) y el Video Pitch (v4.1293)
  tienen sus módulos y estados.
- Los formularios tienen `reviewStatus` = la APROBACIÓN INSTITUCIONAL del
  Distrito, que además BLOQUEA la edición (`editability`). No sirve como
  «validado por el comité».
- Recordatorios: sólo los de pago (v4.1253), sin registro de fallidos.
- El cierre: la v4.1330 ya separa crear (fecha de postulación) de editar
  (política «Edición de proyectos después del cierre»). Este módulo NO lo toca.

### Qué es ahora

| Pieza | Dónde |
|---|---|
| El AVANCE de un formulario, la única cuenta (`formProgressOf`; `completionOf` delega) + condiciones `appliesIf` / `requiredIf` | `server/lib/projectFormEngine.js` |
| El CRITERIO documental, puro: requisitos, configuración, estados de entrega, validación, global, semáforo, filtros, indicadores, veredicto y agrupación de recordatorios | `server/lib/projectDocumentTracking.js` |
| La LECTURA por lotes (una consulta por fuente para N proyectos) y la caché `completionPct` | `server/lib/projectDocumentTrackingStore.js` |
| Las tres tablas | `server/lib/ensureProjectDocumentSchema.js` |
| Comité (indicadores, detalle, revisión, «No aplica», observación, recordatorios, configuración) y club (estado, presentación) | `server/controllers/projectDocumentTrackingController.js` |
| Listado: columnas `documents`, filtros/orden documentales, `responsable`; CSV con columnas documentales; `docViews` en el catálogo | `server/controllers/projectFairAdminController.js` |
| «Mi Proyecto» con la cifra calculada (`withLivePct`) | `server/controllers/projectFormsController.js` (`cardFor`, `getForm`, `adminGetForm`) |
| Tipos y llamadas del cliente | `src/lib/documentTracking.ts` |
| Franja, celdas, detalle, recordatorios, configuración | `src/components/admin/feria/seguimiento/*` |
| Integración (columnas contraíbles, tarjetas móviles, filtros, Excel) | `src/pages/admin/PostulacionesPagos.tsx` |
| PDF: columna «DOC.» | `src/lib/projectFairReportPdf.ts` |
| «Mi Proyecto»: panel y entrega de la presentación | `src/components/project-forms/DocumentProgressPanel.tsx`, `PresentationDeliveryCard.tsx` |

Rutas (`server/routes/project-fair.js`; literales antes de `/:id`):

| Ruta | Quién |
|---|---|
| `GET /admin/seguimiento-documental?evento=&<filtros>` (indicadores) · `GET …/config` · `GET …/recordatorios` · `GET …/:id` · `GET …/:id/presentacion/:fileId/url` | `fairRead` + `view` |
| `POST …/:id/revision` · `POST …/:id/aplicabilidad` · `POST …/recordatorios` · `POST …/recordatorios/:reminderId/reintentar` | `fairEdit` + `changeStatus` |
| `POST …/:id/observacion` | `fairEdit` + `comment` |
| `PUT …/config` | `fairManage` + `config` |
| `GET /portal/document-status` · `GET /portal/presentation` · `POST …/presign` · `POST /portal/presentation` · `GET …/:fileId/url` | El club (`portalAuth`); la postulación sale del TOKEN |

### Modelo de datos (tres tablas, fuera de Prisma)

- `ProjectPresentationFile` — cada archivo de presentación entregado (PDF o
  PPTX por sus bytes, reutiliza `judgeUploadedFile` de los recursos).
  Inmutable; la vigente es la de número mayor. S3 privado
  `private/project-fair-resources/club-presentations/{id}/`.
- `ProjectDocumentReview` — PK (`submissionId`, `requirementKey`): `status`
  (`in_review` | `validated` | `changes_requested`), `note`, **`fingerprint`**
  (qué se revisó: `lastEditedAt` del formulario o id de la versión) y
  `applicability` (`not_applicable` | `required`) con motivo.
- `ProjectDocumentReminder` — un envío por destinatario: proyectos
  (`submissionIds`), foto de lo pendiente, `status` (`queued`/`sent`/`failed`/
  `cancelled`), error, intentos, `dedupeKey` ÚNICA (correo + proyectos + día).

La configuración vive en la convocatoria de la edición: `cfg.documentTracking`
(+ `documentTrackingHistory`, últimos 30 cambios).

### Reglas durables

- **⚠️ UNA SOLA CUENTA.** Todo porcentaje —tabla, detalle, indicadores,
  CSV/Excel/PDF, correo, «Mi Proyecto»— sale de `formProgressOf` y
  `trackingOf`. El navegador no calcula. `completionPct` es caché: el
  seguimiento la refresca cuando no coincide (sólo esa columna, nunca
  respuestas ni `lastEditedAt`).
- **Avance de un formulario** = obligatorios APLICABLES con valor y formato
  válido ÷ obligatorios aplicables. Opcionales no frenan el 100 %. 100 % sólo
  si TODO está; si no, máximo 99 %. Un archivo cuenta con su enlace válido
  guardado.
- **DILIGENCIADO ≠ ENTREGADO ≠ VALIDADO.** El avance global mide formularios
  al 100 % y archivos entregados; la validación del comité es otra columna.
  «Cargada» no es «Validada».
- **El global se calcula sólo sobre lo OBLIGATORIO que aplica**, con pesos
  configurables (iguales por defecto). «Opcional» se muestra y no suma; «No
  aplica» (de la Convocatoria o del proyecto, con motivo) sale del cálculo: el
  proyecto puede llegar al 100 %.
- **La validación vale para lo que se revisó** (huella): si el club cambia el
  formulario o sube otra versión, la revisión queda «desactualizada» y el
  requisito vuelve a pendiente de revisión, sin que nadie la reabra. No se
  valida un formulario por debajo del 100 % (409).
- **NO SE USA `reviewStatus`** de los formularios: es la aprobación del
  Distrito y bloquea la edición del club.
- **El video se revisa en su módulo** (`applyStatus` de «Videos de
  proyectos»); el detalle llama a ESA ruta. `/revision` con `video` → 409.
- **El Video Pitch es un servicio**: columna aparte, nunca suma ni resta; su
  «Pago pendiente» no es el de la inscripción.
- **El comité NO edita respuestas desde aquí** (sin UPDATE a los formularios,
  al estado ni al pago; la prueba lo fija). Para editar está el expediente.
- **La presentación sigue la regla de edición de la Formulación**
  (`editability(…, 'master')`): antes del cierre, en el período posterior
  autorizado o con «Reabrir edición». En revisión o validada no se reemplaza;
  una corrección pedida sí.
- **Recordatorios**: sin `confirm: true` sólo plan + vista previa del correo
  real. Sólo a postulados, no archivados, ni retirados/rechazados/cerrados,
  incompletos y que PUEDAN editar. Un correo por responsable con todos sus
  proyectos. Intervalo y tope por proyecto configurables. Cada envío se
  registra ANTES de salir (`ON CONFLICT ("dedupeKey") DO NOTHING`); el
  fallido queda con su error y se reintenta con los datos de hoy (si ya está
  completo, se cancela).
- **Fecha límite documental por edición** (y por requisito). Ninguna fecha en
  el código. No reabre postulaciones; el servidor avisa si la fecha cae
  después del cierre de la edición de formularios (v4.1330) o si la edición
  posterior está apagada.
- **Semáforo en días de calendario de Colombia**: vencido / urgente (≤
  `urgentDays`) / atención (≤ `attentionDays`) / a tiempo / sin fecha / al día.
- **Listado**: sin filtro ni orden documental, SQL paginado de siempre + el
  seguimiento de la PÁGINA. Con `doc`, `docMin/docMax`, `actividadDesde/Hasta`
  u orden `docOverall|docMaster|docFdd|docPriority|docActivity`, se calcula
  para todo lo que pasa los demás filtros (tope 5000) y se filtra/ordena en el
  servidor: así se combinan con todo.
- **Esquemas: una sola creación en curso** (promesa compartida + reintento):
  la franja y la tabla piden a la vez y dos `CREATE TABLE IF NOT EXISTS`
  simultáneos chocan en Postgres (`pg_type_typname_nsp_index`). Lo encontró la
  prueba en navegador.
- **Indicadores** sobre los filtros activos SIN la vista documental: cada
  tarjeta dice cuántos hay en su grupo y sirve de filtro.

### Pruebas

- `npm run test:fair:document-tracking` (puro, en `prebuild`): motor,
  criterio, recordatorios e invariantes leídas de los archivos.
- `FAIR_E2E_DATABASE_URL=… npm run test:fair:document-tracking:e2e` (79,
  Postgres real, S3 simulado, correo interceptado): misma cifra club/comité,
  inválidos, caché, presentación (DOCX disfrazado, versiones, corrección,
  validada bloqueada, otro club), video y Video Pitch, revisión con huella,
  «No aplica», filtros combinados, orden, rango, indicadores, recordatorios
  (agrupación, borrador, archivado, fallido + reintento, intervalo),
  configuración, CSV, permisos y que nada movió estados ni pagos.
- `FAIR_E2E_DATABASE_URL=… npm run test:fair:document-tracking:ui` (38,
  navegador, 1500 y 390 px; necesita `dist/assets` para el CSS): tabla,
  detalle, «No aplica», recordatorios con vista previa y registro, columnas
  contraíbles, tarjetas móviles, «Mi Proyecto».

### Pendientes conocidos

- **Validación ítem a ítem del formulario** (campo por campo): hoy se valida
  el formulario entero. La bitácora campo a campo del expediente
  (`ProjectDossierRevision`) es la base si se pide.
- **Presentación: CORS del bucket y objetos huérfanos**, igual que los demás
  PUT prefirmados (ver `plantilla-de-presentacion.md`).
- **Recordatorios automáticos programados**: deliberadamente NO hay; el pedido
  exige autorización explícita. Si se piden, montarlos sobre `planReminders`
  con una programación por edición y el mismo registro.
- **Fecha límite por tipo de proyecto**: hoy por edición y por requisito.

## Seguimiento de presentaciones y videos por clubes y por proyectos — v4.1455

Pedido del comité (XII Feria): saber de inmediato cuántos CLUBES ya entregaron
presentación y video, sin contar a mano. Un club puede postular varios
proyectos: contar filas inflaba las cifras.

| Pieza | Dónde |
|---|---|
| Criterio PURO: proyectos activos, llave de club, estado por requisito, agregado por club, indicadores, vistas y filtro | `server/lib/projectDeliveryTracking.js` |
| `filterDocRows` (la ÚNICA puerta de los filtros documentales de una lista: `matchesDocFilters` + vista de entrega) y alcances de recordatorio `presentacion` / `video` / `presentacion_video` | `server/lib/projectDocumentTracking.js` |
| `delivery` dentro de `GET /admin/seguimiento-documental` y el detalle `GET /admin/seguimiento-documental/clubes` (literal antes de `/:id`) | `server/controllers/projectDocumentTrackingController.js` |
| Listado, CSV y expediente filtran con `filterDocRows`; el catálogo expone `deliveryViews` | `projectFairAdminController.js`, `projectDossierController.js` |
| Bloque dentro de la franja (tarjetas-filtro, selector, barra, detalle por club, CSV del detalle, «Recordar») | `src/components/admin/feria/seguimiento/DeliveryTrackingPanel.tsx` (montado por `DocumentTrackingStrip`) |
| Filtros `entrega` + `entregaPor` (clubes \| proyectos) y alcance inicial del diálogo de recordatorios | `src/pages/admin/PostulacionesPagos.tsx`, `DocumentRemindersDialog.tsx` |

### Reglas durables

- **NO se redefine «cargado».** El estado de cada archivo es el de `trackingOf`
  (presentación vigente no retirada; video con versión en `received` /
  `in_review` / `approved`). «Cargado» = entregado según el motor; una
  corrección pedida o un rechazo NO cuentan. «Validado» se informa aparte
  (por archivo): cargado ≠ validado.
- **Activos** = postulados (no `draft`/`formulating`), no `withdrawn` ni
  `rejected`, no archivados. El pago NO interviene.
- **«No aplica»** (Convocatoria o proyecto) no se exige: ni cargado ni
  pendiente; un proyecto con presentación cargada y video que no aplica CUMPLE.
- **Llave de club** = número del distrito + `clubKey(clubName)` (el mismo
  normalizador de la sustitución de postulaciones): agrupa los proyectos del
  club aunque estén en inscripciones distintas o escritos con otra mayúscula /
  tilde / «Club Rotario». Mismo nombre en otro distrito = otro club. No hay un
  id de club en `ProjectFairSubmission`; si algún día se guarda el del Catálogo
  Maestro, cambiar SÓLO `clubIdentityOf`.
- **Por clubes**: un requisito está completo si TODOS los proyectos que lo deben
  lo entregaron, «X/N Parcial» si algunos, pendiente si ninguno. «Pendientes»
  incluye los parciales (cargados + pendientes = total sin «No aplica»).
  «Ambos pendientes» = ninguno de los dos entregado en ningún proyecto.
  «Parcial» = algún requisito parcial. **Por proyectos**: «parcial» = entregó
  uno de los dos y le falta el otro.
- **Una cuenta**: tarjetas, filtro de la tabla, detalle, CSV/Excel/PDF y
  recordatorios salen de las mismas filas (`buildFilters` + filtros
  documentales SIN la vista elegida) y de `projectDeliveryTracking.js`. Los
  porcentajes (un decimal) los calcula el servidor.
- **Filtro por clubes** = TODOS los proyectos de los clubes del grupo (la tabla
  muestra el club entero); por proyectos, sólo los proyectos del grupo.
- El detalle por club no expone correos.

### Pruebas

- Puro (`test:fair:document-tracking`): clubes con 1, 2 (dos inscripciones) y 3
  proyectos, parcial 2/3 y 1/3, corrección pedida ≠ cargado, «No aplica»,
  excluidos, mismo nombre en otro distrito, filtros por las dos unidades.
- e2e (`test:fair:document-tracking:e2e`, +16): los indicadores contra una
  cuenta INDEPENDIENTE en SQL directo, detalle = tarjetas, tabla filtrada =
  indicador, combinación con el buscador, CSV filtrado y recordatorio por
  alcance (sólo vista previa).

### v4.1456 — Cada indicador despliega SUS clubes

El cliente hacía clic en una tarjeta y no veía nada: el filtro sí se aplicaba,
pero a la tabla de proyectos, muy abajo. Ahora `pickCard` (en
`DeliveryTrackingPanel.tsx`) además abre el «Detalle por club» con ESA vista
(`/seguimiento-documental/clubes?entrega=…&entregaPor=…`), con los proyectos de
cada club desplegados (`expandAll`) y desplaza la página hasta él cuando llega
la respuesta. «Clubes postulantes» = todos. Sin cambios en el servidor.

## Notificaciones de documentación por correo y WhatsApp — v4.1462

Pedido: desde un indicador («Videos pendientes»…) ver los proyectos con su
encargado, marcarlos en bloque y notificarles por correo y por WhatsApp (con
una plantilla de la cuenta de Meta de la Feria), todo en UNA herramienta.

**No es un módulo nuevo**: se extendieron los «Recordatorios de documentación»
(v4.1332), que ya tenían vista previa, confirmación explícita, registro antes
de salir, huella contra duplicados, intervalo, tope y reintento. El diálogo se
llama ahora «Notificaciones de documentación».

| Pieza | Dónde |
|---|---|
| Selección masiva (casillas por proyecto/club, «Seleccionar todos», encargado con ✉/💬, «Enviar notificación» con el foco de la vista) | `DeliveryTrackingPanel.tsx` (`onNotify`) |
| La herramienta: a quién · qué se pide (`focus`) · canales · vista previa de ambos · confirmación · resultado · registro | `DocumentRemindersDialog.tsx` |
| Canal WhatsApp: línea, plantilla, crear/enviar a Meta, consultar aprobación | `WhatsAppChannelCard.tsx` · `GET /seguimiento-documental/whatsapp` · `POST …/whatsapp/plantilla {action: submit|sync}` (`config`) |
| La plantilla fija y su envío por conexión | `server/lib/documentNotifyWhatsApp.js` |
| `channels`, `focus`, asunto por foco, huella por canal, `whatsapp.connectionId` en la config | `server/lib/projectDocumentTracking.js` |
| Columna `channel` en `ProjectDocumentReminder` (en `OWNED_COLUMNS`) | `ensureProjectDocumentSchema.js` |

### Reglas durables

- **La plantilla de WhatsApp es de UTILIDAD y es la verdad**: avisa a quien
  postuló qué le falta de SU postulación. Por eso además llega a los +1 (Meta
  no entrega MARKETING a EE. UU., código 131049). Texto fijo
  (`DOC_WA_TEMPLATE`), validado con `validateTemplate` del CRM: no empieza ni
  termina con variable, 4 variables con ejemplos.
- **La línea la decide la EDICIÓN** (`documentTracking.whatsapp.connectionId`),
  nunca la pantalla del CRM ni «la principal»: es una conexión del CRM de la
  plataforma (`resolvePlatformClubId`), sin las QR. La plantilla se ata a ESA
  conexión y a su WABA (`uniq_wa_template_scope`); enviarla dos veces no la
  vuelve a mandar; si Meta dice que ya existe, se ADOPTA con `sync`.
- **Sólo se envía con la plantilla APROBADA** (`status.ready`). Crear/enviar a
  Meta exige `config`; notificar, `changeStatus`.
- **WhatsApp: uno por PROYECTO** (la plantilla nombra un proyecto); correo: uno
  por responsable con todos sus proyectos, como siempre.
- **Sin enlaces con credenciales por WhatsApp** (`portalLinkFor`, sin token):
  el cuerpo queda en `CrmOutboundLog` (operación `document_reminder`).
- **La baja del CRM se respeta** (`WhatsAppContact.optedOutAt` o estado
  bloqueado/dado de baja) y se dice por qué no se envía.
- **Un recordatorio por LOTE**: correo y WhatsApp de la misma notificación
  cuentan UNO para el intervalo y el tope (`DISTINCT ON (sid, batchId)`).
- **Huella por canal**: la del correo conserva su forma de siempre (las ya
  guardadas siguen valiendo); WhatsApp lleva el prefijo `whatsapp|`.
- **Foco**: con `focus`, un proyecto marcado que ya entregó eso no recibe nada
  (`focus_done`, con motivo); el correo y el WhatsApp piden SÓLO eso y el resto
  se menciona aparte. El reintento usa el mismo canal y foco con los datos de
  hoy.
- **Correo**: estructura de la Plantilla Maestra Institucional en HTML con
  tablas y estilos en línea; la marca es la de la Feria
  (`headerLogoHtml`/`footerBrandingHtml`). No se renderiza la maestra por
  bloques de la base (sus variables son de Email Marketing).

### Pruebas

- Puras (+14): plantilla válida y de utilidad, variables saneadas, frase de lo
  pendiente, sin credenciales, canales, foco, asunto, huella por canal, config.
- e2e (+26): selección con foco, WhatsApp no listo → 409, «ya lo entregó»,
  permisos, y **WhatsApp de punta a punta con Meta simulado** (las tablas de
  Prisma del CRM se crean desde el schema real con `prisma migrate diff`):
  crear → «En revisión» → aprobar → enviar por la línea de la Feria con su
  token, 4 variables, sin credenciales, rechazo de Meta registrado con código,
  baja respetada, registro por canal y en `CrmOutboundLog`, sin duplicar.
- Navegador (+4): «Seleccionar todos», abre la herramienta con los proyectos y
  el foco de la vista, vista previa del correo enfocada.

### Pendiente

- Si se quiere WhatsApp en INGLÉS para los internacionales: misma plantilla con
  `language: 'en'` (mismo nombre, otra fila) y elegirla por el país del
  teléfono. No se hizo: los responsables de proyectos son clubes colombianos.

## Plantillas elegibles: correo en Marketing por Correo, WhatsApp en Meta — v4.1463

Pedido: ver cómo queda la plantilla, tener formatos para presentaciones y
videos, administrarlos **en los módulos de plantillas** y que la herramienta de
notificaciones sólo los ELIJA (sin entorno visual dentro, para no saturarla).

| Pieza | Dónde |
|---|---|
| Plantillas de correo de fábrica (4), su diseño sobre la Maestra, la creación única en la biblioteca de la Feria y el render con datos | `server/lib/documentNotifyTemplates.js` |
| Ámbito `project.*` del catálogo (`name`, `ref`, `club`, `url`, `deadline`, `pending`, `details`) | `contentActivationVariables.js` (servidor y navegador, iguales) |
| Plantillas de WhatsApp (4) por foco, envío/sincronización de todas | `server/lib/documentNotifyWhatsApp.js` (`DOC_WA_TEMPLATES`, `waSpecForFocus`) |
| `GET /seguimiento-documental/plantillas` (lista para elegir; crea las de correo UNA vez) | controlador, `listNotifyTemplates` |
| `emailTemplateId` y `waTemplate` en el envío y en el reintento (snapshot) | `sendReminders`, `retryReminder` |
| Selectores en la herramienta + «Editar diseño» (`/admin/email-marketing?plantilla=<id>`) + «Configurar WhatsApp» plegado | `DocumentRemindersDialog.tsx`, `WhatsAppChannelCard.tsx` |

### Reglas durables

- **Las plantillas se administran en SU módulo.** Correo: `ContentActivationTemplate`
  con `scope` = el sitio de la Feria (`PROJECT_FAIR_CLUB_ID`). WhatsApp:
  `WhatsAppTemplate` de la línea elegida. La herramienta no edita: elige.
- **Sólo se ofrece y se acepta lo usable**: correo ACTIVO del sitio de la Feria
  (409 si no es suyo, no existe o no está activo); WhatsApp APROBADO por Meta.
  Sin plantilla de correo elegida, queda el **formato integrado**.
- **Creación única**: la primera lectura crea las 4 de correo y lo anota en la
  edición (`documentTracking.notify = { emailTemplates: {foco: id}, seededAt }`);
  una borrada no reaparece. Nunca se pisa una editada.
- **Diseño**: la Plantilla Maestra (cabecera, firma, pie) sin los bloques
  promocionales, con el cuerpo de la Feria; firma «Comité Organizador · Feria
  de Proyectos Rotary Colombia»; todos los bloques desbloqueados.
- **`{{project.details}}`** (tarjetas por proyecto) y **`{{project.url}}`** los
  inserta el envío ANTES del render de variables, con datos escapados; el
  botón del editor guarda `href="{{project.url}}"` y `safeUrl` lo vuelve
  `https://{{project.url}}`, que también se reemplaza. El asunto se
  des-escapa (es texto).
- **Correo agrupado por responsable** (`{{project.name}}` = «A y B»);
  WhatsApp, uno por proyecto, con la plantilla del foco o la elegida.
- El reintento usa la MISMA plantilla (`snapshot.emailTemplateId` /
  `snapshot.waTemplate`); si la de correo ya no está activa, el formato
  integrado.

### Pruebas

- Puras (+13): 4 plantillas de WhatsApp válidas y únicas, variables por tokens,
  diseño sobre la Maestra sin promos y editable, variables en el catálogo,
  render con datos escapados y sin variables sueltas, restricciones del envío.
- e2e (+8): creación única en la biblioteca de la Feria, vista previa con lo
  EDITADO en Marketing por Correo, borrada no reaparece, plantilla ajena → 409,
  formato integrado; WhatsApp con las 4 aprobadas y envío con la de VIDEO.
- Navegador (+2): la herramienta preselecciona la plantilla del foco y enlaza a
  Marketing por Correo para editarla.

## Las plantillas también nacen al abrir Marketing por Correo → Plantillas — v4.1464

Hasta v4.1463 las cuatro plantillas de correo sólo se creaban al abrir
«Notificaciones de documentación»; quien entraba primero a Plantillas sólo veía
«Plantilla del club · envíos masivos». Ahora `listTemplates` con `?site=1`, en
el sitio de la Feria (`FAIR_SITE_CLUB_ID`), llama a
`ensureDocEmailTemplatesOnSite`: si ninguna edición tiene `notify.seededAt`, las
crea y las anota en la edición más reciente (la misma marca de la herramienta,
así que una borrada a propósito no reaparece). `seedDocEmailTemplates` ADOPTA
una plantilla que ya existe con el nombre de fábrica en vez de duplicarla
(p. ej. otra edición sin la marca). Pruebas en el e2e del seguimiento.

## Estilo único de las plantillas de correo de la Feria — v4.1465

Pedido del comité: el pie, la firma, la cabecera (logo de 60 px) y el botón
«Completar en Mi Proyecto» tal como están en **«Feria · Documentación
pendiente»** valen para TODAS las plantillas de correo del sitio de la Feria
(`FAIR_SITE_CLUB_ID`), y para las nuevas. Sólo ese sitio.

- `fairStyleOf(design)`: los globales `rotary_header`, `rotary_signature`,
  `rotary_footer` (sin el id) y la configuración del botón del proyecto
  (`{{project.url}}`, o el primero) sin su texto.
- `applyFairStyle`: reemplaza cada global conservando id y lugar (si falta la
  cabecera va arriba, el pie abajo, la firma antes del pie); el botón en las
  plantillas de documentación es el primero, en las demás sólo los que llevan
  a `{{project.url}}`. El texto del botón no cambia.
- `syncFairTemplateStyle`: si la huella del estilo de la referencia difiere de
  `documentTracking.notify.styleHash` (edición más reciente con `eventId`),
  actualiza las demás plantillas activas/borrador (versión nueva, html
  re-renderizado; las campañas no se tocan) y anota la huella. Corre al listar
  Plantillas (`?site=1`) y al guardar cualquier plantilla de la Feria. Un
  cambio hecho aparte en otra plantilla se respeta hasta que la referencia
  vuelva a cambiar.
- `withFairStyle`: `create` del sitio de la Feria aplica el estilo a la
  plantilla nueva; la siembra de las cuatro de fábrica también.
- `notify` ahora se fusiona (`...config.notify`) al anotar `seededAt`, para no
  perder `styleHash`. Pruebas en el e2e del seguimiento.

## Las notificaciones quedan como campañas de Marketing por Correo — v4.1466

Pedido del comité: el histórico de lo enviado debe verse en «Marketing por
Correo → Campañas» del sitio de la Feria.

- `server/lib/documentReminderCampaign.js`: `mirrorReminderBatch(batchId)`
  registra un lote (sólo canal correo) como `EmailCampaign` con id
  `docrem-<batchId>`, `clubId` = sitio de la Feria, `audience = 'notification'`,
  `status = 'sent'`, contadores y el HTML del primer correo enviado; cada
  destinatario en `EmailCampaignRecipient` con id `docrem-<reminderId>`.
  Idempotente (ON CONFLICT). Se llama al terminar `sendReminders` y tras cada
  `retryReminder` de correo.
- `backfillReminderCampaigns`: al listar campañas en el sitio de la Feria,
  registra los lotes sin campaña (los anteriores a v4.1466) con un resumen de
  destinatarios como contenido (el HTML de entonces no se guardó).
- Son un REGISTRO: `status = 'sent'` ya impide enviar, editar y programar;
  `deleteCampaign` y `duplicateCampaign` responden 409 para
  `audience = 'notification'` y el listado no muestra «Eliminar». Archivar sí.
- `sendPacedEmail`: ≥ 250 ms entre correos (`DOC_REMINDER_EMAIL_GAP_MS`) y,
  ante «Demasiadas solicitudes»/429, espera 1,1 s × intento y reintenta hasta 3
  veces. Causa: el lote del 2026-12-19 dejó 2 de 12 en el límite de 10
  solicitudes por segundo del proveedor.
- Pruebas en el e2e (tablas `EmailCampaign*` del esquema real de Prisma).

## El intervalo mínimo se mide por canal — v4.1467

Caso real (2026-12-19): tras enviar por correo «Presentación pendiente» a 15
proyectos, el WhatsApp con la misma plantilla dejaba a los 15 en «No lo
recibirán — Recibió un recordatorio hace menos de 3 días». El intervalo
`reminders.minDays` se medía con `lastReminderAt` de CUALQUIER canal.

- El almacén lee los envíos agrupados por proyecto, lote y canal
  (`{ at, channel, batchId }`); `trackingOf` sigue aceptando fechas sueltas.
- `reminderCount` (el TOPE `reminders.max`) cuenta lotes: correo + WhatsApp del
  mismo envío = 1. `lastReminderByChannel` lleva la última fecha por canal.
- `documentReminderVerdict({ …, channel })` mide el intervalo en ese canal; sin
  canal, como antes.
- `planReminders({ channels })` da un veredicto por canal: `sendEmail`,
  `sendWhatsApp`, `emailReason`, `whatsappReason`; `send` = alguno de los
  elegidos. Los correos salen sólo con `sendEmail`, los WhatsApp sólo con
  `sendWhatsApp`.


## Entrega comprobada y aperturas medidas — v4.1469

Caso real (2026-12-22): dos lotes del 19-dic, 34 correos, «0 aperturas»; el
comité creyó que no habían salido. Causa: estos correos salen por
`sendFairEmail`, no por el envío de campañas, que es quien pone el píxel y los
enlaces de seguimiento; y el identificador del proveedor se descartaba. El
reporte leía 0 de algo que nadie medía.

- `server/lib/documentReminderDelivery.js`: `instrumentReminderHtml` (mismo
  píxel y enlaces `/api/public/em/o|c/:rid` de las campañas, `rid` =
  `docrem-<reminderId>`) y `checkReminderDelivery` (sólo lee `GET /emails` de
  Resend; empareja por identificador o, en lo anterior a esta versión, por
  destinatario + asunto + hora; Resend conserva 30 días).
- `registerReminderRecipient` crea la fila del destinatario ANTES de enviar: sin
  ella `trackOpen` no tiene dónde anotar. La copia guardada en la campaña va SIN
  seguimiento. Si el registro falla, el correo sale igual y queda sin medir.
- `snapshot.tracked` dice si el envío se midió. **«Sin medir» ≠ «0 aperturas»**:
  el reporte sólo da tasa sobre lo medido.
- El identificador va a `EmailSendDelivery` (`mode = 'central'`), así que el
  webhook central también actualiza entregas y rebotes. Esas filas no cuentan
  para el cupo diario del proveedor propio del sitio (`acceptedToday`).
- `POST /email-marketing/:id/verify-delivery` y `NotificationDelivery.tsx`: se
  comprueba al abrir el reporte. «Sin registro» sólo se afirma si el listado del
  proveedor se recorrió completo; si no, «Sin confirmar». Una credencial de
  «sólo envío» o el SMTP de la plataforma no permiten consultar: se dice.
- **v4.1470** — «Analítica avanzada» pintaba «Entregados: 0» sin haber
  preguntado (la consulta sólo corría en «Ver reporte») y el comité entendió que
  nada había llegado. Ahora monta `NotificationDelivery` y muestra «Comprobando»,
  «Sin confirmar» o «Sin medir»; un 0 sólo si se comprobó. `senderDiagnosis`
  añade el remitente real, el estado de su dominio en Resend y el DMARC.
- El promedio de aperturas del «Resumen» sí incluye los envíos sin medir.
- Pruebas en el e2e del seguimiento.


## Copia del correo a otras personas — v4.1471

El comité pidió recibir copia para comprobar que el envío salió. Campo «Enviar
copia a otras personas» (`CopyRecipientsField.tsx`), máximo 10, sólo por correo.

- `server/lib/documentReminderCopies.js`. UNA copia por persona y lote, al
  terminar: el primer correo que de verdad salió, con «[Copia]» en el asunto y
  una franja con enviados y fallidos. Si no salió ninguno, no hay copia.
- Se guarda en `ProjectDocumentReminder` con canal `email_copy` y SIN proyectos:
  no suma al tope ni al intervalo de un club, ni a la campaña del lote.
- Va sin píxel ni enlaces medidos: abrirla no es una apertura del club.
- Una copia que falla no afecta lo enviado a los clubes; se reintenta desde el
  registro con el correo guardado en la campaña.

## El avance lleva a su sección — v4.1477

`DocumentProgressPanel` recibe `onGoTo` (requisito → función): «Video del
proyecto» y «Presentación del proyecto» son botones que desplazan y pasan el
foco (`goToSection`, respeta «Reducir movimiento»). `PresentationDeliveryCard`
va dentro de la sección audiovisual y suma «Descargar plantilla» con el mismo
hook de la tarjeta de la plantilla (`usePresentationTemplate`). **Las reglas de
cálculo no cambiaron.**

## «Mi proyecto» simplificado — v4.1478

Pedido del cliente sobre `/mi-proyecto`. Qué quedó y por qué:

- **El avance va en la cabecera**, donde estaba «Salir» (`ProgressSummary`): el
  porcentaje y cuántas cosas faltan; al pulsarlo se llega al panel, también
  desde un formulario abierto. «Salir» se retiró porque el avatar del
  encabezado (`Navbar.signOut` → `closeAllSessions`) ya cierra también la sesión
  del club. **No quitar esa salida del avatar**: es la única que queda.
- **Una sola carga del avance**: `useClubDocStatus` la hace la página y la
  reparte a la cabecera y a `DocumentProgressPanel`, que ya no consulta nada.
  Se vuelve a pedir al guardar un formulario, la presentación o el video.
- **Sin las cajas Postulación / Formularios / Plazo.** El estado de la
  postulación es una etiqueta de la cabecera; el plazo de postulación sólo se
  dice mientras el proyecto es un BORRADOR (después lo dicen los avisos de la
  página y la fecha límite del panel).
- **La inscripción se ubica sola**: con algo por pagar —de este proyecto o del
  segundo del club— va primero; pagada del todo, al final, con la etiqueta
  «Inscripción pagada» en la cabecera que lleva a ella.
- **Sección de video sin cabecera azul ni franja de cierre**: un título como el
  de las demás secciones. Con el video entregado, lo que incluye el Video Pitch
  se pliega en «¿Qué incluye?».
- **Tarjetas minimizables** (`CollapsibleCard`, `useOpenCards`): arrancan
  minimizadas con ícono, título, estado con porcentaje y acción. Se recuerda en
  el navegador (`mi_proyecto_tarjetas`). Lo que no puede quedar escondido va en
  `notice` (observación del comité, error o resultado de una descarga); la que
  ofrece «Solicitar autorización para editar» arranca abierta.
- El marco de la tarjeta ya no es un botón: tiene dos controles distintos.

### Tarjetas de video compactas y ancho de la página — v4.1479

- `VideoOptionCard` es el marco de `ProjectVideoCard` y `VideoPitchCard`:
  encabezado, estado, resumen, detalle y acción abajo. Minimizadas miden lo
  mismo; con una sola abierta, la otra no se estira (`evenHeight`).
- **El valor del Video Pitch no va de entrada** (pedido del cliente): sólo en el
  detalle, también con el pago pendiente. El resumen lo muestra SIEMPRE antes de
  pagar; no quitarlo de ahí.
- El reparto por etapas sale de `creditsBreakdown` del plan (`CreditsMeter`, el
  mismo del resumen): lo edita el comité, nunca se escribe en la pantalla.
- Ancho: `max-w-7xl` con `sm:px-6`, como `EventoDetalle`; las cajas de la
  cabecera usan `77rem` porque su relleno va por fuera.

### Vocabulario de aportes y tres columnas — v4.1480

- **Lo que lee el club sobre el Video Pitch dice «aporte», nunca pago, precio ni
  compra** (pedido del cliente: es una fundación). `CLUB_COMMERCIAL_LABELS` y
  `clubWording` en `videoPitchCommerce.js`; el comité conserva «Pagado»,
  «Pendiente de pago»… porque concilia. No cambia el cobro ni su naturaleza: el
  tratamiento tributario lo define el contador, no el texto.
- «Solicitar Video Pitch» abre SIEMPRE el resumen con el valor antes de la
  pasarela: el rótulo no dice que hay un aporte.
- La inscripción a la Feria conserva «pago»: no se pidió cambiarla.
- La plantilla de presentación vive sólo en `PresentationDeliveryCard`; sigue
  disponible si la entrega no aplica o no se pudo consultar.
- Formularios: tres columnas desde `lg` cuando son tres tarjetas.

### El avance, una sola vez — v4.1481

El porcentaje va sólo en la cabecera (`ProgressSummary`). `DocumentProgressPanel`
conserva la barra y los requisitos, y muestra el semáforo únicamente si la
edición tiene fecha límite y falta algo.

### Explicaciones detrás de una «i» — v4.1482

- `InfoTip` (cursor, toque y teclado; Esc cierra) reemplaza el texto de apoyo
  bajo los cuatro títulos. **Una fecha límite, «Es opcional», un error o una
  acción NO van ahí**: quedan a la vista. Va al lado del título, no dentro.
- La cabecera muestra club, distrito y referencia en renglones. Se quitaron
  «Postulación: …» e «Inscripción pagada»: el estado sigue en el detalle de la
  caja de inscripción.

## Escribirle al encargado con un clic — v4.1484

En el detalle por club, los dos íconos junto a «Encargado: …» eran sólo
indicadores. Ahora son enlaces (`ContactIcons.tsx`):

- **WhatsApp** → `web.whatsapp.com/send?phone=…` en el computador, `wa.me` en el
  teléfono. Abre la conversación VACÍA: el mensaje lo escribe la persona.
- **Correo** → `mailto:` con destinatario y asunto (abre el programa de correo
  predeterminado del equipo).
- El servidor manda `project.contact = { email, whatsapp, phoneRaw }`
  (`server/lib/projectContact.js`), y `null` a quien tiene
  `viewPersonalData: false`. `email` y `phone` sueltos siguen sin salir.
- El teléfono se valida con `validateForMeta`, como las notificaciones masivas.
  **Sin indicativo reconocible no hay enlace**: adivinarlo abriría la
  conversación de otra persona. El ícono queda gris y muestra lo que escribió
  el club.
- Contacto manual ≠ recordatorio: no se registra ni suma al tope ni al
  intervalo de los recordatorios.

## Lista inteligente en el CRM (v4.1485)

`projectDeliveryOf` alimenta también las listas inteligentes del CRM (encargados
con el video pendiente). Cambiar qué cuenta como «entregado» las cambia a ellas.
`loadSources(ids, { strict: true })` lanza si una lectura falla: usarlo siempre
que el resultado decida a quién se le escribe. Detalle: `whatsapp-crm.md`.
