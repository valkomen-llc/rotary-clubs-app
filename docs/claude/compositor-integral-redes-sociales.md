# Compositor Integral de Redes Sociales — Estudio de Contenido IA (v4.1419.0)

## Propósito

Evoluciona `/admin/content-studio` hacia un centro integral de comunicaciones e imagen pública donde clubes rotarios, Rotaract, distritos, eventos, proyectos y programas pueden componer, adaptar, previsualizar, publicar inmediatamente, programar de forma persistente desde el backend y medir sus publicaciones de Facebook e Instagram sin salir de Club Platform ni descargar y resubir archivos.

## Arquitectura y piezas reutilizadas

- **Reutiliza**:
  - `SocialAccount` y `tokenCrypto.js` (tokens cifrados en backend; cero secretos al frontend).
  - `uploadMediaFiles` / S3 (`src/lib/mediaUpload.ts`) sin duplicar almacenamiento.
  - `copywritingService.js` + `aiProviderPolicy.js` (v4.1417: OpenAI deshabilitado; texto y visión por Google Gemini con respaldo KIE Gemini 3.5 Flash) + `aiUsage.js` (`recordAiUsage`).
  - `Brain` / `BrainMemory` (Centro de Inteligencia del club) + entidades oficiales (`Project`, `CalendarEvent`, `EventEdition`, `Program`, `ContributionCampaign`, `Post`, `ContributionSubmission`).
  - `resolveTenantScope` (`contentStudioFeatures.js`) para aislamiento multi-tenant estricto.
  - Vercel Cron `/api/cron/publish-scheduled` (actualizado a `* * * * *`).
- **Módulos nuevos**:
  - `server/lib/socialComposerSpec.js` + `src/lib/socialComposerSpec.ts`: matriz dinámica de compatibilidad Meta Graph API (`META_PUBLISH_GRAPH_VERSION`, default `v23.0`), validación sin auto-truncado, recomendaciones editoriales separadas de límites técnicos, 17 objetivos, 10 tonos, 5 extensiones, Política Maestra del Agente IA, clasificación de errores (temporales vs intervención), backoff exponencial (`2, 5, 15, 45` min), política de publicaciones atrasadas (`overduePolicy`) e idempotencia.
  - `server/lib/ensureSocialComposerSchema.js`: 6 tablas runtime fuera de Prisma (`SocialPost`, `SocialPostMedia`, `SocialPostTarget`, `SocialPostAttempt`, `SocialPostEvent`, `SocialNotification`).
  - `server/services/socialPublishService.js`: ampliado con `publishRichContentToTarget`, `verifyRecentMetaPublication` (anti-duplicados) y `fetchPublicationMetricsFromMeta` (métricas reales sin datos ficticios) cubriendo los 7 formatos en Facebook e Instagram.
  - `server/lib/socialComposerWorker.js`: worker persistente con lock atómico, recuperación tras reinicios (>10 min), reintentos aislados por destino y notificaciones internas.
  - `server/lib/socialCopyAgent.js`: asistente inteligente de copies conectado al Brain y entidades institucionales.
  - `server/controllers/socialComposerController.js` + `server/routes/socialComposer.js` montado en `/api/social-composer` tanto en `server/server.js` como en `api/index.js` (import literal).
  - `src/components/admin/content-studio/composer/`: `SocialComposerHub`, `PostComposer`, `SocialPreview`, `AiCopyAssistantModal`, `UnifiedMediaSelectorModal`, `PublicationsListView`, `EditorialCalendar`.

## Permisos de Meta requeridos

- Facebook Pages: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_manage_metadata`, `read_insights` (métricas).
- Instagram Business / Creator: `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights` (métricas).
- Portafolios empresariales: `business_management`.

## Verificación

- `npm run test:social:composer` (38 pruebas unitarias y de contrato de red contra Meta).
- `npm run test:content-studio:features` (74 pruebas sin regresiones).
- `npm run test:ai:policy` (20 pruebas de cumplimiento de política Gemini/KIE).
