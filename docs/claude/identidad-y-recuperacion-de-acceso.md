# Identidad única y recuperación de acceso — v4.1440

> Principio: **una persona, una identidad digital, una cuenta, una contraseña y
> múltiples servicios autorizados.** La recuperación de contraseña pertenece al
> sistema de identidad, no a cada módulo. El sitio de origen pone la identidad
> institucional de la comunicación.

## 1. El incidente (diciembre de 2026) y su causa raíz

**Síntoma.** Desde `rotary4281.org/clubes/registro`, «Olvidé mi contraseña»
entregaba varios correos casi simultáneos:

- «Restablece tu contraseña — XII Feria de Proyectos Rotary Colombia - Valledupar 2027»;
- «Crea o restablece tu contraseña — Club Platform», remitente «Registro de eventos»;
- según la persona, un tercero «Restablece tu contraseña» (panel).

Ninguno decía Rotary Distrito 4281, y en el modo oscuro de iCloud el texto azul
oscuro quedaba sobre fondo oscuro.

**Causa raíz, comprobada en el código.** `src/sections/Navbar.tsx` (el ÚNICO
formulario de ingreso del sitio; `ClubAccountSection`, `MiProyecto` y
`MiInscripcion` lo abren con `openLoginModal({ mode: 'forgot' })`) hacía, en
modo «forgot»:

```js
await Promise.all([
  ask('/project-fair/portal/forgot'),       // Feria: ProjectFairAccount
  ask('/event-registrations/portal/forgot'), // participante: EventAttendeeAccount
  ask('/auth/forgot'),                       // plataforma: User + InstitutionalProfile
]);
```

Cada endpoint tenía su propio almacén de credenciales, su JWT de 2 h, su
plantilla, su remitente y su ruta de restablecimiento (`/mi-proyecto?reset=`,
`/mi-inscripcion?reset=`, `/restablecer?token=`). **Un clic = una solicitud del
usuario = hasta tres correos**: uno por cada almacén donde existía el correo.

Agravantes:

- ni la Feria ni el participante tenían freno (sólo `/auth/forgot` usaba `loginThrottle`, en memoria), así que cada reintento sumaba otra tanda;
- ningún correo resolvía el sitio de origen: la Feria usaba el nombre de la edición; Eventos, «Registro de eventos»;
- el `Origin` del navegador se usaba TAL CUAL como base del enlace.

No había colas, triggers ni listeners duplicados. La duplicación venía de **una
sola solicitud** con fan-out en el cliente, no de solicitudes de prueba
separadas.

**Reproducción.** `npm run test:identity-recovery:e2e`, sección 1: las tres
llamadas antiguas en paralelo para una persona con las tres credenciales. Antes
salían 3 correos; ahora sale **1**, con 2 registros `deduplicated`.

## 2. Inventario (antes → ahora)

| Pieza | Antes | Ahora |
|---|---|---|
| `POST /api/project-fair/portal/forgot` | JWT propio, correo «Feria», `Origin` como base | delega en `handleRecoveryRequest(via:'fair')` |
| `POST /api/event-registrations/portal/forgot` | JWT propio, «Registro de eventos» | delega (`via:'attendee'`) |
| `POST /api/auth/forgot` | JWT propio, «Restablece tu contraseña» | delega (`via:'platform'`) |
| `POST /api/district-clubs/portal/forgot-password` | retirado en v4.1438 | sin cambios (sólo orienta) |
| Admin «Usuarios» de la Feria (`projectFairUsersController`) | enlace de 24 h generado por el comité | sin cambios: es una acción administrativa, no autoservicio |
| **Nuevo** `POST /api/auth/recover` | — | la puerta única |
| **Nuevo** `POST /api/auth/recover/check` | — | comprueba sin consumir |
| **Nuevo** `POST /api/auth/recover/complete` | — | guarda la contraseña |
| `/portal/reset` (Feria, participante) y `/api/auth/reset` | — | se conservan SÓLO para los enlaces ya enviados (vencen en ≤ 2 h) |
| Página | tres (`/mi-proyecto?reset`, `/mi-inscripcion?reset`, `/restablecer`) | `/restablecer` universal |

Código: `server/lib/identityRecovery.js` (criterio), `server/lib/siteIdentity.js`
(sitio de origen), `server/lib/authEmailTemplates.js` (`AUTH_PASSWORD_RESET`),
`server/controllers/identityRecoveryController.js`, `src/lib/accessRecovery.ts`,
`src/pages/RestablecerPassword.tsx`, `src/sections/Navbar.tsx`.

## 3. Arquitectura

Antes:

```
[Modal] ──┬─ /project-fair/portal/forgot ─ ProjectFairAccount ─ correo «Feria» ─────────► /mi-proyecto?reset
          ├─ /event-registrations/portal/forgot ─ EventAttendeeAccount ─ «Registro de eventos» ► /mi-inscripcion?reset
          └─ /auth/forgot ─ User/InstitutionalProfile ─ «Restablece…» ──────────────────► /restablecer
```

Ahora:

```
[Modal / página] ── /auth/recover ──┐
[clientes viejos: 3 puertas] ───────┤  (delegan)
                                    ▼
             identityRecovery.requestRecovery
               ├─ candado pg_advisory_xact_lock(correo) · enfriamiento 60 s · ≤5/h/correo · ≤20/15 min/IP
               ├─ resolveTargets(correo)  → attendee | fair | platform (sin crear nada)
               ├─ resolveSiteIdentity(req) → fila District/Club por dominio REGISTRADO
               ├─ token 256 bits → sólo SHA-256 en "IdentityRecoveryRequest"
               └─ AUTH_PASSWORD_RESET → 1 correo «"Rotary Distrito 4281" <noreply@clubplatform.org>»
                                    │
                                    ▼
        https://<dominio del sitio>/restablecer?token=…
               ├─ /auth/recover/check     (no consume: antivirus)
               └─ /auth/recover/complete  (UPDATE … WHERE usedAt IS NULL: un solo uso)
                     └─ la misma contraseña en EventAttendeeAccount (+vínculos por correo demostrado),
                        ProjectFairAccount y User (si no está suspendido)
                                    │
                                    ▼
        «Iniciar sesión» → vuelve a returnPath (p. ej. /clubes/registro) con el ingreso abierto
```

## 4. Reglas de seguridad aplicadas

- **Sin enumeración.** Siempre el mismo mensaje. La respuesta se iguala a ≥ 900 ms, para que el envío no delate que existe la cuenta.
- **El encabezado no decide.** `Origin`/`Referer`/`Host` sólo son la clave de búsqueda. El enlace usa el dominio de la FILA (`District.domain`, `Club.domain` o `<subdominio>.clubplatform.org`). Lo desconocido cae en `app.clubplatform.org`.
- **Sin redirección abierta.** `safeReturnPath` sólo acepta rutas relativas propias: ni `//`, ni `/\`, ni esquemas, ni `/restablecer` o `/login`.
- **Token.**
  - 32 bytes aleatorios (`base64url`), con propósito propio y vigencia de 60 min (`AUTH_RESET_TTL_MINUTES`, entre 15 y 120).
  - Un solo uso, con consumo atómico.
  - Pedir otro marca los anteriores `superseded` y borra los `resetToken` de los tres módulos.
  - Nunca se escribe en logs: sólo correlación y correo enmascarado.
- **Abrir no consume.** Sólo `complete` consume el enlace.
- **Contraseña.** Al menos 8 caracteres, con letras y un número; confirmación en el servidor; bcrypt.
- **Cuenta suspendida.** Una identidad de plataforma suspendida no recibe enlace ni cambia su contraseña.
- **Sin fusión por correo.** Restablecer no une registros ni da permisos. Sólo pone la contraseña en las credenciales que ya existían para ese correo.
  - También en las que el sistema ya creaba al recuperar: la cuenta de participante desde una inscripción a un evento o desde el portal anterior de clubes, y la cuenta de la Feria desde una postulación.
  - Abrir el enlace prueba el correo: es el mismo fundamento con el que cada módulo ya restablecía la suya.
  - Los vínculos que dependen del correo demostrado (`attachOrphan*`, `attachLegacyRepresentations`) se aplican igual que antes.
- **Remitente.** El nombre es el de la institución. La dirección es siempre `noreply@clubplatform.org` (`AUTH_EMAIL_FROM_ADDRESS`); nunca el dominio del sitio, que no está verificado en el proveedor.

## 5. Plantilla `AUTH_PASSWORD_RESET`

Variables:

| Variable | Valor |
|---|---|
| `site_name` | nombre del sitio |
| `site_domain` | dominio del sitio |
| `logo_url` | sin SVG |
| `primary_color` | color principal |
| `support_email` | `Setting` `support_email` o `contact_email` del sitio |
| `privacy_policy_url` | `Setting` `privacy_policy_url` |
| `reset_url` | enlace de restablecimiento |
| `expiration_minutes` | vigencia del enlace |
| `user_first_name` | nombre de la persona |
| `locale` | `es` |
| `platform_branding` | pie «impulsadas por Club Platform» |

`Setting.institutional_name` sobrescribe el nombre. Si no está, un Distrito se
llama «Rotary » + `District.name` (o «Distrito N»).

Diseño:

- tablas con estilos en línea;
- `color-scheme: light`, con `bgcolor` y `background-color` en cada capa;
- texto #1F2937 sobre blanco;
- botón blanco sobre el color del sitio;
- el nombre del sitio también en texto, para cuando las imágenes están bloqueadas;
- `alt` en el logotipo;
- versión en texto plano.

Sin eventos, proyectos, listas de servicios ni contraseñas.

## 6. Frontend

- **Modal «Recupera tu acceso».**
  - Textos de la especificación.
  - Botón «Enviar enlace de recuperación».
  - La confirmación sólo aparece si el servidor aceptó la solicitud.
  - Reenvío tras 60 s.
  - «Volver a iniciar sesión».
  - «¿No recibes el correo? Contacta a soporte» lleva a `/contacto` del sitio.
- **`returnTo`.**
  - Es el `next` de quien abrió el modal o, si no hay, la página actual.
  - El borrador del Directorio vive en el servidor (`district_club_form_draft_token`), así que volver a `/clubes/registro` lo retoma.
  - Nunca hay contraseñas ni tokens en el borrador.
- **`/restablecer`.**
  1. Comprueba el enlace sin consumirlo.
  2. Muestra el sitio y el correo enmascarado.
  3. Ofrece «Nueva contraseña» y «Confirmar», requisitos en vivo y mostrar u ocultar.
  4. Al guardar con «Guardar nueva contraseña» muestra el éxito con el texto de la especificación.
  5. «Iniciar sesión» guarda `{correo, destino}` en `sessionStorage` (`rotary:pending-login`, 10 min, sin contraseña ni token), navega al destino, y el `Navbar` abre el ingreso con el correo puesto.
  - Un enlace vencido, usado o reemplazado muestra «Solicitar un nuevo enlace».
  - Los JWT antiguos de `/auth/forgot` siguen yendo a `/api/auth/reset`.

## 7. Observabilidad: `"IdentityRecoveryRequest"` (tabla runtime)

Una fila por solicitud.

| Campo | Contenido |
|---|---|
| `correlationId` | correlación de la solicitud |
| `clientRequestId` | idempotencia del cliente |
| `email` | correo |
| `tokenHash` | huella SHA-256 del token |
| `status` | estado de la solicitud |
| `targets` | credenciales afectadas |
| sitio | `siteKind`, `siteId`, `siteName`, `siteDomain`, `baseUrl` |
| `returnPath`, `via` | destino de vuelta y puerta de entrada |
| `ip`, `userAgent` | origen de la petición |
| `providerMessageId`, `sendError` | resultado del proveedor |
| fechas | `createdAt`, `expiresAt`, `sentAt`, `usedAt`, `supersededAt` |

Estados: `pending`, `sent`, `failed`, `deduplicated`, `rate_limited`,
`rate_limited_ip`, `no_account`, `used`, `superseded`. El vencimiento se deriva
de `expiresAt`.

Logs: `[identity-recovery] <correlación> enviado a da****@dominio · sitio … · vía … · destinos …`.

Ver por qué alguien no recibió el correo:

```sql
SELECT "createdAt", status, via, "siteName", "sendError"
  FROM "IdentityRecoveryRequest" WHERE email = lower('…') ORDER BY "createdAt" DESC LIMIT 20;
```

## 8. Pruebas

- `npm run test:identity-recovery`: 54 comprobaciones, en `prebuild`, sin base.
  - plantilla, escape, modo oscuro y texto plano;
  - identidad del sitio y remitente;
  - `safeReturnPath` y requisitos de contraseña;
  - que el `Navbar` haga UNA llamada;
  - que las tres puertas deleguen, sin correo propio;
  - que los logs nunca lleven el token;
  - la página.
- `npm run test:identity-recovery:e2e`: 41 comprobaciones, Postgres real (`IDENTITY_RECOVERY_E2E_DATABASE_URL` local).
  - reproducción del incidente: 3 → 1 correo;
  - remitente y enlace del Distrito;
  - un `Origin` falso cae en la plataforma;
  - sin cuenta, nada se envía;
  - enfriamiento, idempotencia y rotación;
  - comprobar no consume y consumir sólo una vez;
  - contraseña débil o que no coincide;
  - la misma contraseña en las tres credenciales y el ingreso unificado con ella;
  - enlace vencido y cuenta suspendida;
  - cuenta de la Feria creada al restablecer;
  - redirecciones abiertas;
  - sólo el hash en la base.
- Ajustadas al flujo nuevo:
  - `test-club-self-service-e2e` (106);
  - `test-completed-accounts` 2.5 (99): la cuenta ya NO se crea al pedir el enlace, sólo al guardar la contraseña;
  - `test-fair-users` (30).

## 9. Pendiente (no implementado en v4.1440)

- **Cerrar las sesiones abiertas al cambiar la contraseña.** Los JWT son sin estado y no llevan versión de credencial. Hace falta `passwordChangedAt` o `tokenVersion` en cada reino y comprobarlo en `attendeeAuth`, `authenticatePortal` y `authMiddleware`.
- **SPF, DKIM y DMARC de `clubplatform.org`.** No se pudieron consultar desde el entorno de desarrollo (sin DNS). Verificar en Resend → Domains y con `dig TXT _dmarc.clubplatform.org`.
- **«Mi panel de control» multiservicio** con registro dinámico de herramientas (sólo navegación; la autorización sigue en el servidor). Hoy `/mi-inscripcion` ya agrupa eventos y «Mi Club».
- **Consolidar las credenciales históricas** en una sola fila. Hoy se SINCRONIZAN al restablecer; no se fusionan.
- **SSO entre dominios** (OIDC con PKCE). Evaluado: hoy cada dominio guarda su propia sesión en `localStorage`; las cookies compartidas no son viables entre dominios distintos.
- **Sitios sin dominio propio servidos como `app.clubplatform.org/?club=…`** salen con la identidad de Club Platform: el host no identifica el sitio y no se confía en un parámetro del cliente. Los subdominios `<slug>.clubplatform.org` sí se resuelven.
- **Plantillas en otros idiomas** (`locale`).
- **Salida diferida (outbox).** Hoy el envío es síncrono dentro de la petición, por Vercel; el estado queda en la fila.

## 10. Despliegue y reversión

- **Despliegue.** No hace falta migración manual: la tabla nace sola (`ensureRecoverySchema`). Se agrega `AUTH_RESET_TTL_MINUTES` y, opcionalmente, `AUTH_EMAIL_FROM_ADDRESS`.
- **Verificación.**
  1. Pedir «Olvidé mi contraseña» en rotary4281.org con un correo que tenga cuenta en la Feria y en eventos.
  2. Llega UN correo «Restablece tu contraseña — Rotary Distrito 4281» con un enlace a rotary4281.org/restablecer.
  3. Hay una fila `sent` en `IdentityRecoveryRequest`.
- **Reversión.** Revertir el PR. Las tres puertas antiguas vuelven a emitir su propio correo. La tabla nueva queda sin uso y no estorba. Los enlaces unificados ya enviados dejan de funcionar, porque la página vieja no los reconoce: la persona pide otro.

## Logotipos del correo (v4.1441)

El primer correo en producción llegó SIN logotipo: el de la fila `District`
del 4281 es SVG (ningún cliente de correo dibuja SVG) y `lookup` sólo miraba
`d.logo || site.logo`, así que el SVG tapaba al del sitio.

- **Cabecera = logotipo del sitio de origen.** `pickEmailLogo(candidatos)` en
  `server/lib/siteIdentity.js`: candidatos en orden (Distrito: el `Club.logo`
  del sitio del Distrito, luego `District.logo`; club: `Club.logo`). El
  primero https y no SVG se usa tal cual. Si sólo hay SVG, http o rutas
  relativas, el correo apunta a `GET /api/auth/email-logo/:kind/:id.png`
  (`identityRecoveryController.emailLogoHandler`): lee los logotipos
  GUARDADOS (`storedLogos`, nunca una URL de la petición), los vuelve https
  absolutos sin hosts internos (`absoluteLogoUrl`), y con sharp
  (`density: 300`, recorte, alto 128 px) devuelve PNG con caché larga.
  La base pública es `EMAIL_ASSETS_BASE_URL` (por defecto
  `https://app.clubplatform.org`).
- **Pie = logotipo de Club Platform, pequeño (22 px)**, debajo de «Tecnología
  e identidad digital impulsadas por Club Platform.»: `platformEmailLogo()` →
  `PlatformConfig.platform_logo` → `PLATFORM_LOGO_URL` →
  `PLATFORM_LOGO_FALLBACK` (PNG oficial). En un correo de la propia
  plataforma va en la cabecera y el pie no lo repite.
- El nombre del sitio sigue en TEXTO junto al logotipo (imágenes bloqueadas).
- **No** copiar el logo del 4281 escrito a mano de `emailBlocks.js` (Email
  Marketing): aquí todo sale de la fila del sitio.
- Pruebas: `npm run test:identity-recovery` (selección, SVG → endpoint,
  pie, sólo https).
