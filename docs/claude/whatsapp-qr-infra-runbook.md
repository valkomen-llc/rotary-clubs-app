# Runbook de Infraestructura WhatsApp QR Multitenant (Evolution API v2.3.7 + EasyPanel + Vercel)

Guía operativa para desplegar, verificar, monitorear y recuperar el motor **Evolution API v2.3.7 dedicado** de **WhatsApp Inteligente** en **Club Platform for Rotary**, completamente aislado de otros clientes y de la Pasarela QR heredada.

---

## 1. Topología recomendada (Alternativa B — Dedicada)

```
Club Platform (Vercel — app.clubplatform.org)
   └─ WhatsApp Connection Manager (server/lib/evolutionGateway.js)
         ├─ WA_SMART_EVOLUTION_URL = https://evo.clubplatform.org  (HTTPS/TLS)
         ├─ EVOLUTION_GLOBAL_API_KEY = <AUTHENTICATION_API_KEY dedicada>
         └─ WA_SMART_WEBHOOK_SECRET = <secreto HMAC 32 bytes hex>
                │
                ▼ HTTPS (puerto 443, proxy inverso EasyPanel con Let's Encrypt)
VPS Hostinger KVM 2 — 31.97.142.237 (srv882886.hstgr.cloud)
   └─ Proyecto EasyPanel: clubplatform-whatsapp
         ├─ evolution-api   (atendai/evolution-api:v2.3.7 — puerto interno 8080)
         ├─ evolution-db    (PostgreSQL 16 — red interna Docker, SIN puerto público)
         └─ evolution-redis (Redis 7 — red interna Docker, SIN puerto público)
```

> **Aislamiento de otros clientes:** El servidor `76.13.101.187:8080` (`srv1298825.hstgr.cloud`) con instancias de terceros **no se toca, reinicia ni modifica**. La Pasarela QR heredada (`EVOLUTION_API_URL` / `EVOLUTION_API_KEY`) tampoco se ve afectada porque WhatsApp Inteligente usa `WA_SMART_EVOLUTION_URL` con prioridad.

---

## 2. Despliegue paso a paso en DNS + EasyPanel (`31.97.142.237`)

### Paso A — Crear registro DNS para HTTPS
- **Plataforma:** Proveedor DNS de `clubplatform.org` (ej. Cloudflare / Hostinger / GoDaddy).
- **Acción:** Crear un registro tipo **`A`**:
  - **Host / Nombre:** `evo` (resultando en `evo.clubplatform.org`)
  - **Valor / Apunta a:** `31.97.142.237`
  - **Proxy (si usas Cloudflare):** **DNS Only (nube gris)** inicialmente para que Let's Encrypt emita el certificado en EasyPanel sin interferencias.
  - **TTL:** Automático o 300 s.
- **Resultado esperado:** `dig +short evo.clubplatform.org` devuelve `31.97.142.237`.
- **Riesgo:** Ninguno (subdominio nuevo). **Rollback:** Eliminar el registro `A`.

### Paso B — Generar dos secretos seguros (en tu terminal local, NO compartir en chat)
Ejecuta localmente para generar la llave global de Evolution y el secreto HMAC de webhooks:

```bash
# 1) AUTHENTICATION_API_KEY (para EasyPanel y para EVOLUTION_GLOBAL_API_KEY en Vercel)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 2) WA_SMART_WEBHOOK_SECRET (solo para Vercel)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Guarda ambos valores en tu gestor de contraseñas.

### Paso C — Crear proyecto y bases internas en EasyPanel
- **Plataforma:** EasyPanel en `http://31.97.142.237:3000`.
- **Sección:** **Projects → Create Project** → Nombre: `clubplatform-whatsapp`.
- **1. Crear servicio PostgreSQL (interno):**
  - Clic en **+ Service → Postgres**.
  - **Nombre:** `evolution-db`
  - **Database:** `evolution`
  - **User:** `evolution`
  - **Password:** contraseña segura autogenerada.
  - **Exposición pública:** **DESACTIVADA** (no exponer puerto 5432 a internet).
  - Copia el host interno que muestre EasyPanel (usualmente `clubplatform-whatsapp_evolution-db:5432`).
- **2. Crear servicio Redis (interno):**
  - Clic en **+ Service → Redis**.
  - **Nombre:** `evolution-redis`
  - **Exposición pública:** **DESACTIVADA** (no exponer puerto 6379 a internet).
  - Copia la URI interna que muestre EasyPanel (usualmente `redis://default:<password>@clubplatform-whatsapp_evolution-redis:6379/1`).

### Paso D — Crear servicio Evolution API v2.3.7 en EasyPanel
- **Sección:** Dentro de `clubplatform-whatsapp` → **+ Service → App**.
- **Nombre:** `evolution-api`.
- **Source → Docker Image:** `atendai/evolution-api:v2.3.7` (versión fijada, no `:latest`).
- **Domains → Add Domain:**
  - **Host:** `evo.clubplatform.org`
  - **HTTPS:** **Activado** (certificado TLS automático)
  - **Port:** `8080`
- **Mounts / Storage (Persistencia obligatoria):**
  - Agregar volumen persistente:
    - **Type:** Volume
    - **Name:** `evolution-instances`
    - **Mount Path:** `/evolution/instances`
- **Environment Variables (en EasyPanel → `evolution-api` → Environment):**

```env
SERVER_TYPE=http
SERVER_PORT=8080
SERVER_URL=https://evo.clubplatform.org

# Seguridad — pegar el primer secreto generado en el Paso B
AUTHENTICATION_API_KEY=<TU_LLAVE_GLOBAL_64_HEX>
AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES=true

# Persistencia en PostgreSQL interno (NO efímero)
DATABASE_ENABLED=true
DATABASE_PROVIDER=postgresql
DATABASE_CONNECTION_URI=postgresql://evolution:<DB_PASSWORD>@clubplatform-whatsapp_evolution-db:5432/evolution?schema=public
DATABASE_CONNECTION_CLIENT_NAME=clubplatform_evolution
DATABASE_SAVE_DATA_INSTANCE=true
DATABASE_SAVE_DATA_NEW_MESSAGE=false
DATABASE_SAVE_MESSAGE_UPDATE=false
DATABASE_SAVE_DATA_CONTACTS=false
DATABASE_SAVE_DATA_CHATS=false
DATABASE_SAVE_DATA_LABELS=false
DATABASE_SAVE_DATA_HISTORIC=false

# Caché de sesiones Baileys en Redis interno
CACHE_REDIS_ENABLED=true
CACHE_REDIS_URI=redis://default:<REDIS_PASSWORD>@clubplatform-whatsapp_evolution-redis:6379/1
CACHE_REDIS_PREFIX_KEY=cp_evo
CACHE_REDIS_SAVE_INSTANCES=true
CACHE_LOCAL_ENABLED=false

# Ahorro de RAM en VPS KVM 2 (2 vCPU / 8 GB RAM)
CONFIG_SESSION_PHONE_CLIENT=Club Platform
CONFIG_SESSION_PHONE_NAME=Chrome
DEL_INSTANCE=false
QRCODE_LIMIT=30
LOG_LEVEL=ERROR,WARN
```

> **Nota sobre ahorro de RAM/Disco:** Al desactivar `DATABASE_SAVE_DATA_NEW_MESSAGE` / `HISTORIC` / `CHATS` en Evolution (ya que Club Platform persiste todo el historial y CRM en su propio PostgreSQL), Evolution solo guarda las credenciales de sesión y configuración de instancias, reduciendo drásticamente el consumo de memoria y almacenamiento del VPS.

- **Desplegar:** Clic en **Deploy** y esperar ~60 s.
- **Comprobación:** Abrir `https://evo.clubplatform.org/` en el navegador o ejecutar `curl -s https://evo.clubplatform.org/`.
  - **Resultado esperado:** JSON con `"status": 200`, `"version": "2.3.7"`, `"message": "Welcome to the Evolution API, it is working!"`.
- **Seguridad adicional recomendada:** Una vez validado, restringir acceso a `/manager` mediante Basic Auth / IP allowlist en el proxy o mantener `AUTHENTICATION_API_KEY` robusta (64 caracteres aleatorios) y firewall UFW permitiendo solo `22` (SSH con clave), `80`, `443` y `3000` (EasyPanel restringido si es posible). **Nunca habilitar UFW sin permitir SSH (`22`) primero.**

---

## 3. Configuración en Vercel (Sin tocar la Pasarela QR heredada)

- **Plataforma:** Vercel (`vercel.com`) → Proyecto **`rotary-clubs-website`** → **Settings → Environment Variables**.
- **Agregar en Production (y Preview si deseas probar):**

| Variable | Valor | Notas |
|---|---|---|
| `WA_SMART_EVOLUTION_URL` | `https://evo.clubplatform.org` | URL HTTPS dedicada. No modifica `EVOLUTION_API_URL`. |
| `EVOLUTION_GLOBAL_API_KEY` | *(secreto 1 del Paso B)* | Llave global `AUTHENTICATION_API_KEY` del servidor dedicado. |
| `WA_SMART_EVOLUTION_SERVER_ID` | `hostinger-kvm2-1` | Identificador del nodo (preparado para múltiples servidores). |
| `WA_SMART_WEBHOOK_SECRET` | *(secreto 2 del Paso B)* | Firma HMAC-SHA256 exclusiva de los webhooks de WhatsApp Inteligente. |
| `WA_SMART_PUBLIC_BASE` | `https://app.clubplatform.org` | Base pública de los webhooks. |

- **Redesplegar:** En Vercel → **Deployments** → sobre el último deployment de `main`, clic en `⋯` → **Redeploy**.
- **Comprobación inmediata (Prueba 1 — Autenticación):**
  1. Ingresa como Superadministrador a `https://app.clubplatform.org/admin/whatsapp-inteligente?tab=admin`.
  2. Presiona **Probar servidor de vinculación**.
  3. **Resultado esperado:** Banner verde mostrando: `Servidor: responde (Evolution 2.3.7) · Protocolo: HTTPS (dedicado) · Llave usada: EVOLUTION_GLOBAL_API_KEY · Aceptada: sí · Llave global: sí`.

---

## 4. Verificación end-to-end (Pruebas 1–12 y Caso Piloto Rotary Run)

1. **Prueba 1 (Autenticación):** Botón *Probar servidor de vinculación* en verde con `HTTPS (dedicado)` y `Llave global: sí`.
2. **Prueba 2 y 3 (Provisionamiento y QR):** En el panel del **Club Rotario Tuluá El Lago** (`/admin/whatsapp-inteligente?tab=connections`), presionar **Nueva conexión → Conectar mediante código QR**. Confirmar que el modal pasa por `Creando instancia…` → muestra un QR real con cuenta regresiva.
3. **Prueba 4 (Vinculación):** Escanear desde WhatsApp (`Dispositivos vinculados → Vincular un dispositivo`) con la línea autorizada de **Rotary Run**. Confirmar transición a `¡Tu WhatsApp está conectado!` con número real y perfil. Luego usar **Editar conexión** para nombrarla `Rotary Run` (y asociarla al evento Rotary Run cuando exista en Eventos).
4. **Prueba 5 (Persistencia):** Cerrar el navegador, volver a iniciar sesión y confirmar que la tarjeta sigue en estado **Conectada**; ejecutar **Reconciliar instancias** desde Administración central y confirmar `0` webhooks faltantes.
5. **Prueba 6 (Recepción):** Enviar un WhatsApp desde otro teléfono y confirmar que llega a la pestaña **Conversaciones** (y que NO responde sola porque el asistente nace apagado).
6. **Prueba 7 (Asistente Virtual Rotary Run):** En **Conocimiento**, cargar únicamente información oficial autorizada del club (general, inscripciones, tarifas, categorías, distancias, recorridos, kits, pagos, impacto social / Una Sonrisa para la Vida) y **aprobar** las fichas. En **Asistentes IA**, configurar **Asistente Virtual Rotary Run**, ejecutar el **Simulador**, ejecutar la **Prueba real (`PRUEBA-XXXXXX`)** y **Activar**. Verificar respuesta automática 24/7 por la misma instancia.
7. **Prueba 8 (Aislamiento multitenant):** Con un usuario de otro club, intentar `GET /api/whatsapp-smart/lines/<id-tulua>` y `POST /api/whatsapp-smart/lines/<id-tulua>/qr/logout` → debe devolver `404` / `403`.
8. **Prueba 9 (Múltiples conexiones):** Vincular una segunda línea en el mismo club (si `maxConnections >= 2`) y verificar conversaciones y asistentes independientes.
9. **Prueba 10 (Reconexión):** Desvincular desde el teléfono → confirmar alerta `Requiere autenticación` → pulsar **Reconectar** y escanear nuevo QR sin perder el asistente ni su conocimiento.
10. **Prueba 11 (Idempotencia):** Hacer doble clic rápido en *Nueva conexión* → el advisory lock garantiza una única línea/instancia; enviar el mismo `messageId` dos veces al webhook → una sola traza/respuesta.
11. **Prueba 12 (Regresión):** Verificar que las dos líneas `meta_cloud` activas (`WhatsApp Club Platform for Rotary` y `Feria de Proyectos Rotary Colombia`) y las instancias en `76.13.101.187` siguen intactas.

---

## 5. Capacidad operativa y monitoreo (VPS 2 vCPU / 8 GB RAM)

- Cada instancia Baileys conectada consume aproximadamente entre **60 MB y 150 MB de RAM** en estado estable (con picos durante sincronización inicial o envío de media).
- En un VPS KVM 2 (8 GB RAM), descontando SO + EasyPanel + PostgreSQL + Redis (~1.5–2 GB), se recomienda realizar pruebas de carga progresivas y monitorear en EasyPanel (**System Stats**) CPU, RAM y disco al superar 15–20 instancias simultáneas.
- **Escalamiento horizontal futuro:** `WhatsAppSmartSession` almacena `serverId` y `serverUrl` por sesión. Para añadir un segundo VPS Evolution, basta cambiar `WA_SMART_EVOLUTION_URL` y `WA_SMART_EVOLUTION_SERVER_ID` a un nuevo nodo: las conexiones nuevas se provisionarán en el nodo 2 mientras las existentes continúan enrutando a su `serverUrl` original sin migración forzosa.

---

## 6. Procedimiento de recuperación y rollback

- **Rollback de código:** Revertir el commit en Git / redeploy del build anterior en Vercel. Las 5 nuevas columnas de `WhatsAppSmartSession` son aditivas con defaults nulos/`'default'`, por lo que versiones previas siguen funcionando sin romper el esquema.
- **Rollback de servidor Evolution:** Eliminar o cambiar `WA_SMART_EVOLUTION_URL` en Vercel y redesplegar. Las conversaciones y configuraciones de asistentes residen en el PostgreSQL de Club Platform y nunca se pierden.
- **Recuperación tras reinicio del VPS:** Al tener `DATABASE_SAVE_DATA_INSTANCE=true`, `CACHE_REDIS_SAVE_INSTANCES=true` y volumen persistente `/evolution/instances`, EasyPanel reinicia el contenedor y Baileys restaura sesiones activas automáticamente. Si WhatsApp revocó alguna sesión, `monitorSessions` (cron cada 5 min) levanta alerta en Club Platform para re-escanear el QR sin perder el asistente.
