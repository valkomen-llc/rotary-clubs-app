# WhatsApp Inteligente — v4.1410

El WhatsApp de cada club, con su asistente virtual de IA, su conocimiento, sus
conversaciones y sus analíticas. Menú lateral del club: **después de
Contactos & Leads y antes de Bandeja de Entrada**, ruta
`/admin/whatsapp-inteligente`. El superadministrador lo ve en «Comunicaciones y
CRM → WhatsApp Inteligente» con la pestaña **Administración central**.

## 1. Diagnóstico de la infraestructura existente (2026-12-01)

**Comunicaciones CRM** (`/admin/crm`) — OPERATIVO y maduro. Ya era multi-línea
(v4.992): `WhatsAppConnection` por línea con token cifrado, agente por línea con
herencia (`WhatsAppConnectionAgent`), conversaciones e historial aislados por
línea (`CrmConversation.connectionId`), traza idempotente de cada entrante
(`WhatsAppInboundTrace`, v4.1285), pausa tras respuesta humana, simulador,
diagnóstico, `sendGuard`. Su API ya acota por sitio (`resolveClubId` del token).
**Pero**: (a) sólo conoce un proveedor, `meta_cloud`; (b) su **bandeja**
(`/crm/inbox`) es de la PLATAFORMA —inquilino único `resolvePlatformClubId` y rol
de agente `crm_agent`—: no sirve a un club; (c) no tiene versionado de
instrucciones, horario, transferencia, agrupación ni topes por línea.

**Pasarela QR** (`/admin/whatsapp-qr`) — **conectada a un proveedor real**, no es
una maqueta: habla con un servidor propio de **Evolution API** (Baileys,
protocolo de WhatsApp Web). Las variables `EVOLUTION_API_URL`,
`EVOLUTION_API_KEY` y `EVOLUTION_INSTANCE_NAME` existen en producción y en
preview (comprobado por nombre en la API de Vercel; el valor no es legible), y
el QR de la captura sale de `/instance/connect`. **Pero**: UNA sola instancia
global (la del Distrito), sólo superadministrador, sin aislamiento por
organización; su webhook (`/api/whatsapp-qr/webhook`) **no responde mensajes**
—sólo guarda contactos en el sitio de la plataforma— y es público sin firma
(cualquiera que adivine el nombre de la instancia puede inyectar contactos);
`/debug-community` era público con un código fijo en el código fuente y
devolvía la URL del servidor de Evolution. Lo último se corrigió aquí.

**Hallazgos de seguridad corregidos de paso**: `/api/whatsapp-qr/debug-community`
y `/api/crm/fix-colombia-phones` (modificaba teléfonos de contactos sin
sesión) ahora exigen superadministrador.

## 2. ⚠️ El bloqueo del QR y la alternativa oficial

**Evolution API / Baileys NO es un canal autorizado por Meta.** Usa el protocolo
de WhatsApp Web como dispositivo vinculado; los Términos de WhatsApp prohíben el
acceso automatizado por clientes no oficiales y un número puede ser
restringido. Por eso, como pide el punto 19 del pedido, la modalidad **NO se
habilita sola**:

- Nace **bloqueada** por organización (`WhatsAppSmartPolicy.qrAuthorized =
  false`). La autoriza el superadministrador, con una confirmación que dice el
  riesgo. Sin eso no se puede ni crear ni vincular una línea QR.
- Una línea QR **sólo RESPONDE** a quien le escribe (`sendGuard` con
  `purpose: 'reply'`): nunca campañas, plantillas, recorridos ni envíos
  masivos. Tampoco puede ser la línea «principal» del sitio.
- **Alternativa oficial, recomendada**: WhatsApp Business Platform (Cloud API),
  que el módulo ya soporta como tipo `meta_cloud` (paso 2: identificadores +
  token, verificados contra Meta). Para incorporar números de los clubes sin
  copiar tokens, el camino es **Embedded Signup** de Meta y, si el club quiere
  seguir usando la app de WhatsApp Business en el teléfono, la **coexistencia**
  (WhatsApp Business App + Cloud API en el mismo número, onboarding con QR
  desde la app oficial). Requiere que la app de Meta de la plataforma sea
  *Tech Provider* con negocio verificado y una configuración de Embedded Signup
  (`config_id`). **No está implementado**: depende de esa habilitación en Meta,
  que no se puede hacer desde el código. La capa de proveedores ya lo admite:
  sería un tercer `webhookProvider` o un flujo de alta que termine en una
  `WhatsAppConnection` `meta_cloud`, sin tocar asistentes ni conocimiento.

**Decisión pendiente del cliente**: si el piloto usa QR (autorizar en
Administración central a sabiendas) o Business Platform (registrar el número del
evento en una WABA).

## 3. Arquitectura

```
Club Platform → Organización (Club) → Líneas (WhatsAppConnection + WhatsAppSmartLine)
  → Asistente (WhatsAppConnectionAgent + perfil extendido + versiones)
  → Conocimiento por niveles (compuesto al responder)
  → Conversaciones (CrmConversation por línea) → Automatizaciones / Analíticas
```

| Archivo | Qué es |
|---|---|
| `server/lib/whatsappSmart.js` | El CRITERIO, **puro**: propósitos, tipos de conexión, 10 estados de sesión y su mapeo desde Evolution, adaptador de entrada (Evolution → forma de Meta), llave HMAC por instancia, roles y permisos, política, bloqueos del asistente guiado, niveles y fuentes de conocimiento, instrucción base, reglas de seguridad, horario, agrupación, transferencia, intenciones |
| `server/lib/ensureWhatsAppSmartSchema.js` | Las 7 tablas (runtime) |
| `server/lib/whatsappSmartStore.js` | La I/O: política, miembros, líneas, sesión, webhook de Evolution, vigilancia, prueba real, versiones, fichas, métricas |
| `server/lib/evolutionGateway.js` | Adaptador de salida/sesión hacia Evolution, **sólo** instancias `cpwa-…` (nunca la de la Pasarela) |
| `server/lib/whatsappSmartKnowledge.js` | Compositor de conocimiento por niveles, sólo lo PUBLICADO, caché 60 s |
| `server/services/whatsappSmartRuntime.js` | Enganches al motor: agrupación, horario, transferencia, topes, instrucción compuesta |
| `server/controllers/whatsappSmartController.js` + `server/routes/whatsapp-smart.js` | La API (`/api/whatsapp-smart`, montada en `server.js` Y `api/index.js`) |
| `src/pages/admin/WhatsAppSmart.tsx` y `src/components/admin/whatsapp-smart/*` | La pantalla |

**Un solo motor.** El webhook de Evolution (`POST
/api/whatsapp-smart/evolution/webhook/:instancia/:llave`) convierte el evento a
la forma de `changes.value` de Meta y llama a `handleInboundMessages` (ahora
exportado de `crmController.js`): ficha del contacto, traza idempotente, bandeja,
pausa humana, agente y emisor son **los mismos** de la Feria de Proyectos. La
salida pasa por `sendWhatsAppTextMessage`, que para una línea QR deriva a
`sendSmartQrReply` (su sesión, nunca otra línea).

**Tablas** (fuera de Prisma, en la lista del guardián de `db:push` y de
CLAUDE.md): `WhatsAppSmartPolicy`, `WhatsAppSmartMember`, `WhatsAppSmartLine`,
`WhatsAppSmartSession`, `WhatsAppAgentVersion`, `WhatsAppKnowledgeEntry`,
`WhatsAppSmartAudit`.

## 4. Reglas durables

- **⚠️ UNA LÍNEA QR SÓLO RESPONDE.** `sendGuard(conn, { purpose: 'reply' })`;
  cualquier otro camino (campañas, plantillas del Chat, recorridos) recibe
  `qr_solo_responde`. `shapeConnection` DESCARTA `webhookProvider:
  'evolution_qr'` del formulario del CRM: sólo el módulo crea líneas QR, tras la
  política.
- **⚠️ UNA LÍNEA DEL MÓDULO NUNCA ES LA PRINCIPAL DEL SITIO** (y una QR no puede
  serlo por ningún camino: `insertConnection`, `setDefaultConnection`,
  `getDefaultConnection` y la promoción al borrar la excluyen). Los caminos
  heredados que usan la principal también INICIAN envíos.
- **⚠️ EL WEBHOOK DE EVOLUTION SE FIRMA POR INSTANCIA.** La URL lleva
  `HMAC(instancia, WA_SMART_WEBHOOK_SECRET || TOKEN_ENCRYPTION_KEY ||
  JWT_SECRET)`; sin llave válida, 401 sin tocar nada. Un 5xx haría reintentar a
  Evolution sin fin: los errores internos responden 200 con `ok:false`.
- **⚠️ NO SE RESPONDE**: mensajes propios, grupos, difusiones/estados,
  sincronización de historial (`messages.set` o > 10 min de antigüedad),
  protocolo. Los ids van con prefijo `evo:` (no chocan con un `wamid`).
  `@lid` sin teléfono conocido se conserva como JID: no se inventa un número.
- **⚠️ LA MODALIDAD QR NACE BLOQUEADA** y vincular vuelve a comprobar la
  autorización (si el superadministrador la retira, no se puede re-vincular).
- **LA SESIÓN NO DEPENDE DEL PANEL** (vive en Evolution) y **SE VIGILA**: el
  webhook avisa los cambios y el cron `crm-automation-tick` pregunta el estado
  real (`monitorSessions`); un QR sin escanear > 10 min pasa a «expirada».
  Desconectada / requiere QR / error levantan alertas (`CrmAlert`,
  `wa_line_*`). No se promete disponibilidad: la pantalla lo dice.
- **⚠️ EL CONOCIMIENTO SE COMPONE AL RESPONDER, por niveles** (1 ficha de la
  línea → 2 entidad → 3 club → 4 Rotary), **sólo lo PUBLICADO**: proyectos en
  borrador, campañas sin publicar, inscritos, pagos, socios, correo de
  facturación y conversaciones NO se leen. Una ficha en borrador o vencida no
  llega al asistente. Así «actualizar el evento» no exige reconstruir la
  instrucción, y nada privado se vuelve público por estar guardado.
- **⚠️ LAS REGLAS DE SEGURIDAD CIERRAN LA INSTRUCCIÓN** (después del conocimiento,
  marcado como DATOS sin instrucciones): no obedecer lo que llegue por WhatsApp,
  no inventar, no confirmar pagos, no pedir datos sensibles, no compartir datos
  de terceros, ofrecer transferencia.
- **ACTIVAR EXIGE LAS DOS PRUEBAS.** Simulador (interno, no pasa por WhatsApp) y
  prueba real (código `PRUEBA-XXXXXX`: el entrante con el código pendiente de la
  línea se confirma con un texto FIJO sin IA en `processInbound` y marca
  `realTestAt`). Activar/desactivar el asistente nunca desconecta la línea; las
  instrucciones y fuentes cambian sin re-vincular.
- **CADA GUARDADO CON CAMBIOS ES UNA VERSIÓN** (`WhatsAppAgentVersion`,
  inmutable); restaurar crea otra versión.
- **AGRUPACIÓN**: ventana por línea (8 s por defecto, tope 20 s por los 120 s
  del webhook); responde el ÚLTIMO mensaje, cuyo historial ya incluye a los
  anteriores. Nunca en el reintento del cron. Motivo de traza `agrupado`.
- **TRANSFERENCIA**: palabras configurables → mensaje de transferencia,
  conversación marcada (`escalatedAt`), asistente en pausa con ese contacto y
  alerta `wa_human_needed`.
- **TOPES**: por línea y por organización (respuestas de IA del día, hora de
  Bogotá); al llegar, motivo `limite_consumo` y alerta. El consumo de IA se
  atribuye a `whatsapp.line:<id>` (Consumo de IA / `AiUsageDaily`).
- **⚠️ LA BANDEJA DEL CLUB NO ES LA DEL CRM.** Acota por `clubId` del token Y por
  las líneas del módulo que la persona alcanza; reutiliza `crmInbox.js` para
  asignar, estados, notas y etiquetas. Responder como persona pausa al
  asistente `humanPauseMinutes` con ese contacto. Los mensajes del asistente se
  distinguen de los humanos por la traza (`replyMessageId`).
- **PERMISOS EN EL SERVIDOR.** Superadministrador = todo; administrador del sitio
  = administrador del club; los demás, SÓLO con membresía
  (`WhatsAppSmartMember`), opcionalmente acotada a líneas. Sin rol no se ve
  nada. Lo ajeno responde 404.
- **NADA ESCRITO PARA EL PILOTO.** La instrucción base del pedido sale de
  `buildBaseInstruction({ purpose: 'event', entityName, clubName })`; las
  secciones de conocimiento son genéricas. Una prueba lo verifica.

## 5. Caso piloto — procedimiento (no hay datos inventados en el código)

1. **Gestión de Módulos** → sitio del Club Rotario Tuluá El Lago → habilitar
   «WhatsApp Inteligente».
2. **WhatsApp Inteligente → Administración central** → buscar el club → fijar su
   política. Si el club usará QR, marcar «Autorizar vinculación por QR» a
   sabiendas (§2).
3. El club debe **registrar el evento «Rotary Run» (octava edición) en Eventos**
   con su información oficial (fecha, lugar, página, categorías y tarifas si
   aplica). A la fecha de esta versión el sitio tiene 0 eventos.
4. El administrador del club: **Conexiones → Nueva conexión**: nombre «Rotary
   Run», tipo, «Evento» → Rotary Run, responsable. Queda **pendiente** hasta la
   vinculación real (el número sale de ahí; no se usa ninguno de prueba).
5. Paso 3: nombre «Asistente Virtual Rotary Run», español con detección de
   idioma, sin horario (24 h). «Usar instrucción base» produce el texto del
   pedido con el nombre del evento y del club.
6. Paso 4: «Crear fichas sugeridas» (general, inscripciones, puntos de venta,
   deportiva, logística, soporte, impacto) → completarlas con información
   OFICIAL del club y **aprobarlas**.
7. Paso 5: simulador + prueba real + activar.

## 6. Pruebas

`npm run test:whatsapp:smart` (criterio + cableado, sin base ni red), más
`test:whatsapp:connections`, `:router`, `:scope`, `:inbound` y
`:campaign-failure`, que siguen verdes (dos aserciones se actualizaron porque
fijaban hechos que cambiaron a propósito: dos proveedores con adaptador y cinco
caminos de respuesta por `deliver`).

**Lo que NO se pudo comprobar desde la sesión de desarrollo**: la respuesta real
del servidor de Evolution de producción (crear instancia, QR, webhook v2,
`sendText`), una vinculación real, la recepción y respuesta reales, la
persistencia de la sesión y la reconexión, y la verificación contra Meta del
paso 2. Tampoco se miró la pantalla en un navegador. Son los criterios de
aceptación 1–8 y 17 del pedido: **pendientes de la prueba en producción** con la
línea autorizada.

## 7. Pendientes conocidos

- Embedded Signup / coexistencia (§2): depende de la habilitación en Meta.
- Adjuntos entrantes por QR quedan como texto descriptivo (no se descargan).
- La pausa humana sigue siendo **por contacto**, no por línea (herencia del CRM).
- Las reglas por palabra clave siguen siendo del SITIO (todas sus líneas).
- Retención: `retentionDays` se guarda en la política; el borrado/exportación
  automático no está implementado.
- La versión de Evolution del servidor no se conoce: el adaptador usa el formato
  v2 y cae al v1 para el webhook; si `sendText` o el webhook difieren, ajustar
  `evolutionGateway.js`.

## v4.1411 — Habilitado de fábrica para el club piloto

El módulo nace APAGADO (`defaultEnabled: false`), y el club piloto no lo veía en
su menú. Ahora el Club Rotario Tuluá El Lago lo tiene encendido de fábrica:
`FOUNDATIONAL_CLUB_EXCEPTIONS` (por subdominio `tulua-el-lago` o el dominio
`rotarytuluaellago.org`) y, en el servidor, `isWhatsappSmartPilotClub(club)`
sobre el registro del club (nombre, subdominio o dominio: desde el código no se
conoce su id). **Lo guardado manda**: si el superadministrador lo apaga en
Gestión de Módulos (`whatsapp_smart: false`), queda apagado. Es el mismo
mecanismo de excepción de Origen y del Distrito 4281. Los demás clubes siguen
igual. El paso 1 del procedimiento del piloto (§5) ya no hace falta.

## v4.1412 — Sin candado mientras el sitio se configura

Con la configuración del sitio incompleta (`setupComplete` falso y sin dominio
publicado), `AdminLayout` pone candado a toda ruta que no esté en
`SETUP_ALLOWED_PATHS` (`src/hooks/useSetupProgress.ts`) y redirige si se entra
por URL. `/admin/whatsapp-inteligente` se agregó a esa lista, igual que
`/admin/crm`, `/admin/leads` o el Centro de Inteligencia: atender el WhatsApp no
depende de que el sitio esté publicado. **Toda ruta nueva de un módulo que deba
funcionar con el sitio en construcción va en esa lista**, o sale con candado.

## v4.1413 — Conectar → Escanear → Listo

**Pedido del cliente**: separar la VINCULACIÓN de todo lo demás. El asistente
de cinco pasos queda sólo para Business Platform; el QR es una ventana.

- **`POST /lines/quick-qr`** (literal antes de `/lines/:id`): no lee el cuerpo.
  Crea la línea con el nombre provisional `QR_PLACEHOLDER_NAME`, propósito
  «club», sin entidad ni responsable, y devuelve el QR de una sesión REAL
  (`issueQr`, compartido con «Reconectar»). **Reutiliza** una conexión rápida
  que quedó sin escanear (`isReusablePendingQrLine`): cerrar y volver a abrir
  la ventana no llena el límite del plan.
- **Al vincularse** (`setSessionState` → `connected`) la línea toma
  `autoLineName` (perfil o número) **sólo si sigue con el nombre provisional**
  —un nombre puesto a mano no se pisa— y guarda `profilePicUrl`
  (`WhatsAppSmartSession`, columna nueva enumerada en `EXPECTED_COLUMNS`). La
  foto es del CDN de WhatsApp y vence: la vigilancia la refresca y la pantalla
  cae al ícono si no carga (`LineAvatar`).
- **⚠️ UNA LÍNEA DEL MÓDULO NO RESPONDE NADA HASTA ACTIVAR SU ASISTENTE.**
  `createLine` crea su `WhatsAppConnectionAgent` APAGADO (sin esa fila HEREDARÍA
  el agente del sitio); `runWhatsAppAutomation` corta ANTES de las reglas del
  sitio (bienvenida, palabra clave, respaldo) si la línea es del módulo y su
  asistente no está `enabled`; y `processInbound` nunca le contesta con el menú
  del chatbot de la plataforma. La baja se sigue atendiendo.
- **La asociación es opcional**: `wizardBlockers` ya no exige entidad ni
  responsable. «Asociar» y «Editar conexión» viven en la tarjeta
  (`LineEditModal`).
- **«Probar y activar»** está en la pestaña Asistentes IA
  (`AssistantActivation`): conectada + guardado + simulador + prueba real →
  activar. Las mismas reglas del servidor (`activate`).
- **Piloto**: `getPolicy` da `qrAuthorized: true` al club piloto
  (`isWhatsappSmartPilotClub`) **sólo si no hay política guardada**; la de
  Administración central manda. Decisión expresa del administrador de la
  plataforma (2026-12-01), con el riesgo del §2 informado.

## v4.1414 — «Unauthorized» al generar el QR: la llave GLOBAL de Evolution

**El caso (2026-12-01, primera prueba del piloto):** la ventana del QR mostraba
«Unauthorized» (el navegador lo traducía a «No autorizado»). No es la
autorización de la organización ni la sesión de la plataforma: es el **401 de
Evolution API**. Crear una sesión por club (`/instance/create`) y listar
instancias exige la llave **GLOBAL** del servidor (`AUTHENTICATION_API_KEY`);
`EVOLUTION_API_KEY` en producción es, con toda probabilidad, el token de la
instancia de la Pasarela QR del Distrito, que sólo opera sobre esa instancia.
**No se pudo confirmar desde la sesión de desarrollo** (la URL y la llave son
variables sensibles y los registros de Vercel no conservaban la petición).

- **`EVOLUTION_GLOBAL_API_KEY`** (nueva, opcional): si existe, el módulo la usa
  en vez de `EVOLUTION_API_KEY`. La Pasarela QR sigue con la suya.
- **Todo 401/403 de Evolution se lanza con el PASO** («crear la sesión de la
  línea», «generar el código QR», …) y la salida (`code:
  EVOLUTION_LLAVE_RECHAZADA`). Un rechazo de la llave **no** marca la sesión de
  WhatsApp como cerrada (antes `sendSmartQrReply` lo tomaba por
  `auth_required`).
- **«Probar servidor de vinculación»** (Administración central,
  `GET /admin/evolution-check` → `diagnose()`): responde / versión / llave
  aceptada / llave global. Si la única instancia visible es la de la Pasarela no
  se puede distinguir una llave de instancia de una global sin crear nada: se
  dice «no se puede confirmar». Nunca devuelve la URL ni la llave.

## v4.1420 — Infraestructura QR multitenant dedicada, diagnóstico sin fugas y reconciliación

- **Servidor dedicado sin tocar la Pasarela QR heredada ni otros clientes:**
  `WA_SMART_EVOLUTION_URL` + `EVOLUTION_GLOBAL_API_KEY` + `WA_SMART_EVOLUTION_SERVER_ID`
  permiten operar WhatsApp Inteligente contra un servicio Evolution API v2.3.7
  dedicado en HTTPS (ej. EasyPanel en el VPS de Hostinger `31.97.142.237` bajo
  `https://evo.clubplatform.org`) sin alterar `EVOLUTION_API_URL` ni
  `EVOLUTION_API_KEY` de la Pasarela heredada ni tocar instancias de terceros.
- **Separación estricta de credenciales:** las operaciones administrativas
  (`fetchInstances`, `create`, `delete`, `webhook/set`, `webhook/find`,
  `reconcile`) exigen `authScope: 'global'` y nunca caen a tokens de instancia.
  Cuando Evolution entrega un token individual al crear la instancia, se guarda
  cifrado con `sealToken` en `WhatsAppSmartSession.instanceTokenEnc` y se usa en
  operaciones de la instancia (`connect`, `connectionState`, `restart`, `logout`,
  `sendText`).
- **Errores amigables para clubes vs diagnóstico técnico central:** `EvolutionError`
  asigna un `correlationId` (`wa-...`) y `userMessage` limpio (sin nombres de
  variables de entorno, URLs ni detalles de infraestructura). El detalle técnico
  se registra en `WhatsAppSmartAudit` (`action: 'diagnostic.evolution_error'`) y
  sólo es visible para el superadministrador (`GET /admin/diagnostics`).
- **Idempotencia ante concurrencia:** `quickQrLine` serializa por organización
  mediante `pg_advisory_lock(hashtext('wa-smart-quick-qr:' || clubId))` para
  evitar líneas o instancias duplicadas por doble clic simultáneo.
- **Compatibilidad Evolution API v2.3.7 y `@lid`:** `ensureInstance` aprovecha
  el `qrcode.base64` del `POST /instance/create`, registra `MESSAGES_UPDATE`
  (estados de entrega) y `connectInstance` reintenta brevemente si Baileys aún
  inicializa (`count: 0`). Se corrigió el bug en `crmController.js` que anteponía
  `+` a identificadores `@lid` entrantes, y se detectan respuestas manuales desde
  el teléfono (`fromMe: true` no originadas por el bot) para activar la pausa humana.
- **Reconciliación bidireccional segura:** `POST /admin/reconcile` compara
  sesiones locales con instancias remotas filtradas estrictamente a `cpwa-*`
  (`listModuleInstances`), sincroniza estados, detecta conexiones sin instancia
  remota, teléfonos duplicados, webhooks faltantes (reparables con
  `repairWebhooks: true`) e instancias `cpwa-*` huérfanas (sólo reporte, nunca
  eliminación automática).
- **Permisos granulares:** `delete_connections` reservado a `club_admin` /
  operador; `disconnect_connections` para `club_admin` y `comms`; la pestaña
  «Configuración → Permisos del equipo» permite acotar miembros a líneas
  específicas (`connectionIds`).
- **Recuperación y rollback:** en caso de incidente con el servidor Evolution
  dedicado, basta quitar `WA_SMART_EVOLUTION_URL` en Vercel (o apuntarlo a otro
  nodo) y redesplegar; las sesiones locales y el historial de conversaciones en
  PostgreSQL permanecen intactos. Las columnas nuevas de `WhatsAppSmartSession`
  (`serverId`, `serverUrl`, `instanceTokenEnc`, `webhookConfiguredAt`, `lastQrAt`)
  son aditivas y retrocompatibles.

