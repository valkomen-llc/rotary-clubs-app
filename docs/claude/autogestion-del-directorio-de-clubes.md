# Autogestión del Directorio de Clubes — cuenta, representantes y «Mi Club» (v4.1438)

> «La cuenta pertenece a la persona. La identidad digital pertenece al club. La
> validación institucional corresponde al distrito. La infraestructura
> tecnológica pertenece al ecosistema de Club Platform.»

## 1. Auditoría previa (lo que había y por qué se cambió)

| Hallazgo | Riesgo | Decisión |
|---|---|---|
| El formulario de 6 pasos pedía una contraseña propia y creaba una fila en `DistrictClubAccount` (segunda base de credenciales). | Dos sistemas de usuarios; contraseñas dentro del flujo del formulario. | El formulario usa la cuenta ÚNICA de Club Platform (`EventAttendeeAccount`, la de eventos y la Feria). `DistrictClubAccount` ya no se escribe. |
| `portalForgotPassword` devolvía `resetToken` en la propia respuesta HTTP. | **Toma de cuenta**: cualquiera con el correo de un club restablecía su contraseña. | Retirado: respuesta genérica, sin token. |
| `linkPlatformUser` y el `primaryManagerEmail` entregaban un club a quien tuviera el correo escrito en un formulario. | Cualquiera que escribiera el correo de otro se quedaba con el club. | Retirado. Ningún vínculo nace de una coincidencia de datos. |
| Un token del portal aún vigente subía archivos y los PUBLICABA al instante en el perfil (`clubMediaController`, `context=portal`). | Cambios públicos sin revisión. | 410 (`CLUB_LEGACY_PORTAL_MEDIA=on` lo restituye sólo para una emergencia). |
| El borrador quedaba como fila aparte de la solicitud enviada. | Borradores huérfanos, dos filas por envío. | El borrador SE CONVIERTE en la solicitud (mismo id). |
| Aprobar sobrescribía lo publicado aunque hubiera cambiado después de abrir la solicitud. | Pérdida silenciosa de cambios. | `STALE_BASE` (409) y confirmación explícita; queda `approvedDiff`. |

## 2. Arquitectura

```
Formulario /clubes/registro (UnifiedClubForm)
  └─ Sección C (ClubAccountSection) ── POST /district-clubs/self-service/access
        crear / entrar con EventAttendeeAccount → sesión attendee (evento_asistente_token)
  └─ borrador (PUT form-draft, Authorization: Bearer attendee) → accountId + baseProfileUpdatedAt
  └─ envío (submit) → submissionGate (política del distrito) → afterSubmission
        → ClubRepresentation PENDIENTE (nunca autorizada por enviar)

Mi panel /mi-inscripcion?seccion=mi-club (MiClubPanel)
  └─ /district-clubs/me/*  (attendeeAuth + requireRep en CADA petición)

Rotary en Acción → Directorio de Clubes → «Representantes» (ClubSelfServiceAdmin)
  └─ /district-clubs/admin/*  (clubs.view / clubs.manage + alcance por distrito)
```

Archivos del servidor:

- `server/lib/clubRepresentationSpec.js` — criterio PURO: estados, permisos,
  acciones (`planRepAction`), vencimiento calculado (`effectiveStatus`),
  `canRep`, configuración (`normalizeSelfServiceConfig`), piloto
  (`isPilotDistrict`), `safeReturnPath`, comparador (`diffClubVersions`),
  `staleBase` (tolerancia 1 s) e indicadores (`selfServiceIndicators`).
- `server/lib/clubSelfServiceStore.js` — tablas, eventos, migración del portal
  anterior, representaciones, invitaciones, recuperación y avisos.
- `server/controllers/clubSelfServiceController.js` — endpoints públicos, «Mi
  Club» y administración; `submissionGate` / `afterSubmission` para el envío.
- `server/controllers/districtClubsController.js` — envío, borrador, revisión
  (`STALE_BASE`, `approvedDiff`), detalle con representantes, portal → 410.
- `server/controllers/sessionController.js` — el ingreso del encabezado migra
  una cuenta del portal anterior la primera vez (mismo hash) y lleva a «Mi Club».
- `server/controllers/clubMediaController.js` — `context=portal` → 410.

Archivos del cliente: `src/lib/clubRepresentationSpec.ts` (espejo),
`src/components/directory/ClubAccountSection.tsx`, `MiClubPanel.tsx`,
`ClubSelfServiceAdmin.tsx`, `UnifiedClubForm.tsx`, `src/pages/MiInscripcion.tsx`
(pestaña «Mi Club»), `src/pages/ClubPortalPage.tsx` (página que explica el
cambio), `RotaryDirectorioClubes.tsx` y `DistrictClubsAdmin.tsx`.

### Tablas (creadas en tiempo de ejecución, protegidas por `db-push-guard`)

- `ClubRepresentation` — `accountId`, `profileId`, `districtNumber`, `position`
  (+ `positionOther`), `status`, `permissions` (jsonb), `validFrom`,
  `validUntil`, `source` (`formulario`, `panel`, `invitacion`, `recuperacion`,
  `portal_anterior`, `admin`), decisiones (quién, cuándo, motivo),
  `inviteEmail`, `reminderSentAt`, `lastActivityAt`.
- `ClubRepresentationEvent` — bitácora; `notifyKey` único evita avisos repetidos.
- `ClubSelfServiceConfig` — política por distrito (`settings` jsonb).
- `DistrictClubSubmission` suma `accountId`, `baseProfileUpdatedAt`,
  `claimedAt`, `claimedVia`, `approvedDiff` (todas en `OWNED_COLUMNS`).

## 3. Reglas que no se pueden romper

1. **Sin segundo sistema de usuarios.** Toda cuenta es `EventAttendeeAccount`;
   el ingreso acepta también la cuenta del panel y la de la Feria
   (`authenticatePlatform`, `authenticatePortal`) y las vincula con
   `linkAttendeeAccountTo`.
2. **La contraseña nunca entra al borrador** (se descartan `password`,
   `confirmPassword` y afines antes de guardar) ni a un correo o WhatsApp.
3. **Seleccionar o enviar no da permisos.** La representación nace
   `pendiente_aprobacion`; `requireRepresentativeApproval` es fijo en `true`.
4. **El servidor decide en cada petición** (`requireRep`): cuenta suspendida,
   representación no activa, permiso ausente o distrito apagado → 403. Por eso
   suspender o revocar vale con la sesión abierta. El vencimiento se CALCULA
   (`effectiveStatus`): ningún proceso tiene que marcarlo.
5. **Nunca vincular por coincidencia.** Recuperar = enlace firmado al correo con
   el que se envió (`club_claim`, 2 h, abierto con la MISMA cuenta) o
   vinculación manual del Distrito a una cuenta con correo VERIFICADO.
   Recuperar no da permisos: deja la representación pedida.
6. **Lo publicado sigue en línea** hasta que el Distrito aprueba. Si cambió
   después de abrir la solicitud, aprobar exige `confirmStale`.
7. **Indicadores por CLUB**, calculados de filas reales; nada inventado.
8. **Direcciones de retorno** sólo internas y conocidas (`safeReturnPath`).
9. **Mensajes al usuario** (literales del cliente):
   - «Tu cuenta ha sido creada. Ya puedes guardar tu formulario y continuar posteriormente.»
   - «Hemos recibido la información de tu club. Podrás consultar su estado desde tu panel personal.»
   - «Tu solicitud de acceso está siendo revisada por el administrador distrital.»
   - «La información de tu club ha sido actualizada en el Directorio Distrital.»
   - «El administrador ha solicitado algunos ajustes. Ingresa a tu panel para revisar las observaciones.»

## 4. Estados de una representación

| Estado | Puede actuar | Sale por |
|---|---|---|
| `pendiente_verificacion` | No | verificar el correo (si el distrito lo exige) |
| `pendiente_aprobacion` | No | aprobar / rechazar (con motivo) |
| `autorizado` | Sí, según sus permisos | suspender, revocar, vencer |
| `rechazado` | No | volver a pedir |
| `suspendido` | No | reactivar |
| `revocado` | No (definitivo; la cuenta personal NO se borra) | nueva solicitud |
| `vencido` (calculado) | No | renovar |

Permisos por club: `view_profile`, `create_updates`, `edit_drafts`,
`manage_media`, `manage_projects`, `manage_leadership`, `submit_requests`,
`view_feedback`, `manage_representatives` (este último NO va de fábrica).

## 5. Configuración por distrito — «Autogestión del Directorio de Clubes»

`/admin/self-service/config?district=N` (GET/PUT, `clubs.manage`):
`enabled`, `allowAccountCreation`, `integratedLogin`, `authMode`
(`optional` = cuenta opcional, también la etapa de TRANSICIÓN: lo anónimo sigue
funcionando y lo anterior se recupera; `required` = sin sesión no se envía, 401
`AUTH_REQUIRED`; `off`), `requireEmailVerification`,
`allowMultipleRepresentatives`, `maxRepresentativesPerClub` (cuenta las
ABIERTAS), `historicalRecovery`, `autosave`, `notifications`,
`representationValidity` (`rotary_period` = hasta el 30 de junio, `none` o N
meses), `renewalReminderDays`, `availablePermissions`, `defaultPermissions`,
`positions` (cargos con su tipo de organización; «Otro» siempre existe).

Piloto: sin configuración guardada, sólo los distritos de
`CLUB_SELF_SERVICE_PILOT_DISTRICTS` (por defecto `4281`) quedan encendidos. Un
distrito con configuración guardada manda sobre eso. **No se activa en todos
los ecosistemas sin validar.**

## 6. Endpoints

Públicos: `GET /district-clubs/self-service/config`, `POST
/self-service/access` (crear/entrar; trampa `website`; freno
`loginThrottle`), `POST /self-service/session` (puente desde otra sesión de
Club Platform).

«Mi Club» (`attendeeAuth`): `GET /me/clubs`, `GET /me/catalog`, `POST
/me/representations`, `POST /me/drafts/attach`, `POST /me/recover`, `POST
/me/recover/confirm`, `POST /me/invitations/accept`, `GET
/me/submissions/:id`, `POST /me/submissions/:id/reopen`, `POST
/me/submissions/:id/discard`, `POST /me/clubs/:profileId/update-draft`.

Distrito: `GET /admin/representations`, `POST /admin/representations/invite`,
`GET|PUT /admin/self-service/config`, `GET /admin/self-service/indicators`,
`GET /admin/representations/:id/history`, `POST
/admin/representations/:id/decide` (`approve`, `reject`, `suspend`,
`reactivate`, `revoke`, `renew`, `permissions`), `POST
/admin/representations/:id/resend-invite`, `GET
/admin/submissions/:id/account`, `GET /admin/submissions/:id/diff`, `POST
/admin/submissions/:id/link-account`.

Literal antes que paramétrica; el router ya estaba montado en `api/index.js`.

## 7. Manual del administrador distrital

1. Rotary en Acción → Directorio de Clubes → **Representantes**: indicadores,
   cola de solicitudes de acceso y configuración.
2. **Aprobar** una solicitud de acceso: revisar la cuenta (nombre, correo, si
   está verificado, cargo declarado) y elegir permisos. **Rechazar** exige motivo.
3. **Suspender** (temporal), **revocar** (definitivo) o **renovar** al cambiar
   de período. Todo queda en el historial con quién y cuándo.
4. **Invitar** a una persona por correo para un club: al aceptar con su sesión,
   queda autorizada.
5. En la revisión de una solicitud del Directorio: la cuenta que la envió, el
   estado de su acceso (aprobar/rechazar desde ahí), el **comparador**
   publicado vs. solicitado, y la **vinculación manual** de un envío anterior a
   una cuenta con correo verificado.
6. Si aparece «lo publicado cambió después de abrir esta solicitud», revisar el
   comparador antes de confirmar.
7. Para apagar la autogestión de un distrito: desmarcar «Activada» en la
   configuración. El formulario vuelve a funcionar como antes.

## 8. Manual del representante del club

1. En `/clubes/registro`, Sección C: «Crear una cuenta» (o «Ya tengo una
   cuenta»). Con la sesión abierta el formulario se guarda solo y se retoma
   desde cualquier equipo.
2. Al enviar, el acceso al club queda **pendiente**: el Distrito lo revisa.
3. En **Mi panel → Mi Club**: el estado del acceso, las solicitudes, las
   observaciones del Distrito, «Corregir y reenviar» (conserva el número de
   seguimiento) y, ya autorizado, «Actualizar información» (prellenado con lo
   publicado; lo público no cambia hasta la aprobación).
4. ¿Llenaste el formulario antes sin cuenta? «Recuperar un registro anterior»:
   llega un enlace al correo con el que lo enviaste; ábrelo con tu sesión.
5. ¿Tenías acceso al portal anterior? Entra con tu correo y tu contraseña de
   siempre: tu cuenta se crea con la misma clave y tu acceso queda pendiente de
   la aprobación del Distrito.

## 9. Pruebas

- `npm run test:club-self-service` — 92 comprobaciones puras y barreras de
  código (en `prebuild`).
- `npm run test:club-self-service:e2e` — 90 comprobaciones con Postgres real
  (`CLUB_SELF_SERVICE_E2E_DATABASE_URL`, sólo local): crear/entrar, trampa,
  freno, borrador sin contraseña, atar borrador anónimo, envío que convierte el
  borrador, sin permisos al seleccionar, aprobación, comparador y `STALE_BASE`,
  actualización prellenada, correcciones y reenvío, suspensión/vencimiento/
  renovación/revocación con la sesión abierta, varios representantes y tope,
  recuperación por enlace, vinculación manual, invitación, migración del portal
  anterior y sus 410, modos obligatorio y apagado, indicadores y avisos.
- Regresión: `test-club-catalog`, `test-club-media` (+e2e),
  `test-club-profile-numbers` (ahora tres escrituras: la del portal se retiró),
  `test-club-directory-approve-e2e`.

## 10. Limitaciones conocidas

- El formulario público toma el distrito 4281 para el catálogo y la política
  (como antes de este cambio); otro distrito necesita su sitio del formulario.
- Los recordatorios de renovación se envían de forma oportunista, cuando el
  Distrito abre la cola de «Representantes», no por un programador dedicado.
- Los avisos salen por correo; WhatsApp no está conectado a este módulo.
- `pendiente_verificacion` se usa sólo si el distrito exige verificar el correo.
- El alcance distrital de `reviewSubmission` (aprobar una solicitud del
  Directorio) es el que ya existía; no se endureció en este cambio.
- Las representaciones heredadas del portal anterior requieren aprobación: los
  clubes que lo usaban verán su acceso «pendiente» hasta que el Distrito actúe.

## 11. Despliegue y reversión

- Despliegue normal (Vercel desde `main`). Las tablas se crean solas al primer
  uso; no hace falta `db:push`.
- **Apagar sin desplegar**: en la configuración del distrito, «Activada» = no
  (o `CLUB_SELF_SERVICE_PILOT_DISTRICTS=` vacío para los distritos sin
  configuración guardada). El formulario vuelve al envío anónimo de siempre.
- **Revertir el código**: revertir el squash de v4.1438. Las tablas y columnas
  nuevas quedan sin uso y no estorban; los envíos hechos con cuenta conservan
  sus datos.
- `CLUB_LEGACY_PORTAL_MEDIA=on` restituye sólo la subida de archivos del portal
  anterior (no recomendado: publica sin revisión).

## 12. «Activar acceso de los responsables» (v4.1439)

Pedido del cliente: quienes YA diligenciaron el formulario (antes de que
existieran las cuentas) deben poder entrar a «Mi Club» sin volver a
registrarse. La entrada es «Olvidé mi contraseña».

- `POST /district-clubs/admin/representations/activate-applicants`
  `{ submissionIds, dryRun = true, notify = true }` (`clubs.manage`, alcance por
  distrito). Sin `dryRun: false` sólo devuelve el plan por fila.
- Por fila: correo real del responsable (no `borrador@…` ni `@clubplatform.org`)
  → club del catálogo (`profileId` de la fila o del payload, o un nombre que
  coincide con UNA sola ficha del distrito) → cuenta con
  `ensurePendingAccountFor` (hash `'!'`: nadie entra hasta crear la contraseña
  desde el enlace que llega a ESE correo, y `resetPassword` marca el correo
  como demostrado) → la fila se vincula (`claimedVia = 'admin'`) →
  representación `source = 'admin'` aprobada (o renovada si estaba vencida) con
  los permisos de fábrica. Suspendida u otra cuenta ya vinculada → no se toca.
- No contradice la regla 5: no es una vinculación automática por coincidencia,
  es una decisión expresa del Distrito, fila por fila y con vista previa.
- Ingresar con una cuenta así responde 409 `needs_password` («Usa "Olvidé mi
  contraseña" para crearla»).
- Aviso opcional `activate:<repId>` (una vez), sin contraseñas.
- UI: `ActivateApplicantsDialog` en `ClubSelfServiceAdmin.tsx`; botones en
  «Gestión en curso» (en bloque y por fila), solicitudes pendientes e historial
  (sólo aprobadas) de `RotaryDirectorioClubes.tsx`.
- e2e: sección 21 de `test-club-self-service:e2e` (106 comprobaciones).
