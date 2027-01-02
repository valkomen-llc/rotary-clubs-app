#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// Barrera 2 — avisa qué se perdería antes de sincronizar el schema
// v4.624.0
//
// Corre antes de `npm run db:push`. Compara las tablas que hay en la base
// con los modelos declarados en schema.prisma y ABORTA si alguna tabla con
// datos fuera a desaparecer, diciendo cuál y cuántas filas tiene.
//
// La aplicación crea 61 tablas en tiempo de ejecución que no están en el
// schema (las once ProjectFair*, BannerTemplate, DesignProject,
// SocialPublicationOrigin (la procedencia de una publicación, v4.967),
// DesignPublicTemplate, EcosystemClone, FAQ, MediaFolder, OutroProject,
// MediaOutroComposition (la versión con outro de un video de la Biblioteca, v4.1039),
// las dos de la auditoría del CRM: CrmWebhookEvent y CrmOutboundLog, las seis del módulo
// de SEO Inteligente: SeoSiteConfig, SeoPageMeta, SeoAudit, SeoIssue,
// SeoKeyword y SeoMetric, las seis
// del módulo de inscripciones a eventos: EventRegistration, EventEdition,
// EventRegistrationCategory, EventRegistrationCompanion,
// EventRegistrationPayment, EventRegistrationHistory,
// EventRegistrationMessage, EventCompletedRegistration (v4.943, las
// inscripciones completadas por fuera de la página) y EventImportBatch
// (v4.950, los lotes del motor de importación histórica), las dos del módulo de
// traducción: Translation y
// TranslationEvent, las cinco del Creador de Reels: ReelProject, ReelScene,
// ReelCopy, ReelNarration y ReelUsage, y las seis de Campañas de
// Contribución: ContributionCampaign, ContributionCenter,
// ContributionCampaignOverride, ContributionCampaignHistory,
// ContributionCampaignMetric y ContributionCampaignReading, las dos del
// Director Creativo IA: CreativeProfile y CreativeReference, las tres del
// libro mayor de la Bóveda —LedgerAccount, LedgerTransaction y LedgerLine— y
// las cinco de Notificaciones de Contribuciones: NotificationDelivery,
// NotificationBeneficiary, NotificationProfile, NotificationTemplate y
// NotificationDomain, y las tres de la Distribución multi-destino:
// DistributionCampaign, DistributionJob, DistributionEvent y
// DistributionGroup, la del Slider Global / Llamados a la Acción:
// SpotlightSlide, y las tres del ciclo de vida de un aporte en la Bóveda:
// PaymentLifecycleEvent, Disbursement y DisbursementBatch (el desembolso
// agrupado, v4.996) mas DisbursementNotice (el reenvio de la conciliacion
// de un traslado, v4.1014), y las tres de Aniversarios IA:
// AnniversaryConfig, AnniversaryConfigVersion, AnniversaryPiece,
// AnniversaryBenchmark y AnniversaryBenchmarkResult, las dos de los accesos
// institucionales: InstitutionalProfile e InstitutionalAccessEvent, las dos
// del RBAC multi-tenant: SiteRole y SiteMembership, y las cinco del Canal de
// Capacitaciones (v4.954): MediaChannel, MediaChannelVideo,
// MediaChannelComment, MediaChannelProgress y MediaChannelMetric, y las tres
// de los Aportes de contenido a una campaña (v4.968): ContributionSubmission,
// ContributionSubmissionFile y ContributionSubmissionEvent, más las dos que
// v4.972 les agregó: ContributionSubmissionClub y ContributionSubmissionPost),
// y la de los intentos de pago de la Feria de Proyectos (v4.978):
// ProjectFairPaymentAttempt, y las tres de las conexiones multi-WABA del
// WhatsApp CRM (v4.992): WhatsAppConnection, WhatsAppConnectionAgent y
// ContactChannel, y las cinco de las Redirecciones de Enlaces medibles
// (v4.993): LinkRedirect, LinkRedirectEvent, LinkRedirectDaily,
// LinkRedirectVisitor y LinkRedirectAudit, más las tres de sus códigos QR
// dinámicos (v4.1278): LinkRedirectQr, LinkRedirectQrDaily y
// LinkRedirectQrVisitor —el código IMPRESO en cada pieza, su vigencia y su
// medición aparte—, y las seis de Solicitud → artículo
// de noticia (v4.1000): SubmissionArticle, SubmissionArticleMedia y
// SubmissionArticleVersion —el workflow, la galería y las versiones de cada
// artículo generado desde una solicitud— más ArticleViewEvent,
// ArticleViewDaily y ArticleViewVisitor, la analítica de lectura de los
// artículos publicados, y la del Reel que nace de una solicitud (v4.1006):
// SubmissionReel —el workflow, su selección de fotografías, su storyboard y el
// proyecto del motor de Reels al que apunta—, y la de la Difusión de contenido
// en redes (v4.1013): ContentDistribution —una fila por entidad, cuenta y
// operación: qué se publicó en Facebook, con qué texto, qué contestó Meta,
// quién lo pidió y cuándo—, y las cuatro de la Analítica de Redes Sociales
// (v4.1053): SocialDailyMetric, SocialContentItem, SocialContentMetric y
// SocialSyncRun, y las cuatro del Video Informe IA (v4.1100):
// VideoReportProject, VideoReportVersion, VideoReportScene y VideoReportRender,
// y la del Editor de Video Profesional (v4.1141): VideoEditorProject, y las cinco
// de Curaduría Visual Inteligente IA (v4.1210): SiteImageCurationConfig, SiteImageCandidate,
// SiteImageRecommendation, SiteImageLock y SiteImageHistory, y las dos del
// Directorio Distrital Inteligente de Clubes (v4.1212): DistrictClubProfile y DistrictClubSubmission,
// y las siete de la Conciliación de inscripciones y traslados de un evento (v4.1250): EventFundsConfig,
// EventFundsTransfer, EventFundsAllocation, EventFundsDocument, EventFundsNotice, EventFundsHistory y EventStripeCheck.
// Y la de las Visitas del Gobernador de Rotary en Acción (v4.1260): GovernorVisit.
// Y la bitácora del Catálogo Maestro de Clubes (v4.1269): ClubCatalogChange —quién
// creó, renombró, inactivó, importó o marcó como duplicado cada club, y cuándo—.
// (El catálogo mismo es DistrictClubProfile, ya protegida desde v4.1212.)
// Y las cuatro de la plantilla oficial de presentación de la Feria de Proyectos
// (v4.1264): ProjectFairResource, ProjectFairResourceVersion,
// ProjectFairResourceDownload y ProjectFairResourceEvent — el archivo vigente,
// sus versiones y QUIÉN LO DESCARGÓ: ese registro no se reconstruye de ninguna parte.
// Y las cinco de las Estadísticas de descarga de los documentos de un evento
// (v4.1279): EventDocument, EventDocumentVersion, EventDocumentDownload,
// EventDocumentDaily y EventDocumentVisitor — cuántas veces se pidió la guía
// de hoteles de cada evento, por versión y por día: tampoco se reconstruye.
// Y las siete del Expediente integral del proyecto de la Feria (v4.1324):
// ProjectDossierTranslation, ProjectDossierTranslationField,
// ProjectDossierTranslationVersion, ProjectDossierRevision,
// ProjectDossierGlossary, ProjectDossierBooklet y ProjectDossierExport — las
// traducciones revisadas a mano y sus versiones aprobadas no se reconstruyen.
// Y las seis del Compositor Integral de Redes Sociales (v4.1419):
// SocialPost, SocialPostMedia, SocialPostTarget, SocialPostAttempt,
// SocialPostEvent y SocialNotification — publicaciones programadas, bitácora
// de ejecución en Meta e historial editorial no se reconstruyen.
// Y las tres de la Autogestión del Directorio de Clubes (v4.1438):
// ClubRepresentation (el vínculo persona ↔ club, su estado, permisos y
// vigencia), ClubRepresentationEvent (la bitácora y los avisos sin duplicar) y
// ClubSelfServiceConfig (la política por distrito) — quién representa a qué
// club y quién lo aprobó no se reconstruye.
// Y la de la recuperación de acceso unificada (v4.1440): IdentityRecoveryRequest
// (cada solicitud de «Olvidé mi contraseña»: estado del envío, sitio de origen
// y la HUELLA del token —nunca el token—; es la única evidencia de por qué
// alguien no recibió su correo).
// Y las cuatro del Marketing por Correo Electrónico por sitio (v4.1442):
// EmailSiteProvider (el proveedor de cada sitio con su credencial CIFRADA y la
// delegación), EmailSiteProviderAudit (quién cambió qué), EmailSendDelivery (el
// id del mensaje del proveedor y la entrega por destinatario: no se reconstruye)
// y EmailProviderWebhookEvent (eventos ya procesados: idempotencia).
// Y EmailRecipientActivity (v4.1474): cada apertura y clic con su destinatario.
// Y RotaryClubCard (v4.1486): la ficha de My Rotary de cada club y lo corregido a mano.
// Y MyRotarySearchRun: historial de búsquedas y extracción de enlaces del buscador de My Rotary.
//
// ⚠️ SocialDailyMetric es el HISTÓRICO PROPIO de Facebook e Instagram, y es lo
// que un `db push` no puede borrar sin consecuencia: Meta guarda 30 días de
// algunas métricas —los seguidores ganados de Instagram, entre ellas— y el
// valor de HOY de otras. Lo que se pierda de ahí **no se puede volver a pedir**
// por ninguna vía: no es una caché que se reconstruye, es la única copia.
//
// ⚠️ LinkRedirect lleva las direcciones cortas que el cliente REPARTIÓ —por
// WhatsApp, impresas en un pendón, dichas en voz alta— y las otras cuatro, todo
// el historial de clics de esos enlaces. Un `db push` que las borre rompe cada
// enlace ya compartido a la vez y no deja rastro de cuánta gente entró por
// ellos: eso no se recupera de ninguna parte.
//
// ⚠️ WhatsAppConnection lleva los ACCESS TOKENS de todas las líneas de
// WhatsApp del ecosistema (cifrados, pero cifrados no es lo mismo que
// recuperables): un `db push` que la borre no se arregla con un respaldo del
// código, hay que volver a generar cada token en Meta Business.
//
// ⚠️ Esas dos últimas viven fuera de Prisma por el motivo más caro de la lista:
// lo que las querría dentro es `Payment`, que se consulta con `findMany` SIN
// `select` en media plataforma —así que una columna declarada y todavía
// inexistente deja esas consultas en 500— y lo que caería en 500 ahí es el
// webhook del COBRO. Ver `ensureDisbursementSchema.js`.
// Sin esta barrera, un `db push` las borra sin preguntar.
//
// La lista de arriba es DOCUMENTACIÓN: el guardián no la lee, deriva los
// modelos declarados del propio `schema.prisma`. Se mantiene al día igual,
// porque es donde alguien mira para saber qué hay fuera de Prisma.
//
// Perder "Translation" no destruye contenido del cliente —se regenera sola
// llamando al proveedor—, pero sí borra las traducciones CORREGIDAS A MANO y
// aprobadas desde el panel, que son trabajo humano y no se recuperan.
//
// La comparación es DINÁMICA —lo que hay en la base contra lo que declara el
// schema—, así que una tabla nueva creada en runtime queda protegida sola: esta
// lista es documentación, no configuración.
//
// Para sincronizar de todos modos, a sabiendas:  npm run db:push:force
// ════════════════════════════════════════════════════════════════════
// Y la de los archivos del Directorio Distrital de Clubes (v4.1306):
// DistrictClubMedia — qué logotipo, portada y fotos subió cada club, de qué
// borrador o perfil son y si ya se publicaron: sin ella, los formularios en
// curso pierden la asociación con sus archivos.
// Y la de las vistas previas HEIC/HEIF de los aportes (v4.1305):
// SubmissionImagePreview — qué foto ya tiene su versión JPEG y por qué falló
// la que no (se puede regenerar, pero se perdería el diagnóstico).
// Y las quince de Programas (v4.1280; la página pública por contenedores,
// v4.1281): Program, ProgramDistrictLink, ProgramClubActivation, ProgramMember,
// ProgramContent, ProgramContentVersion, ProgramChangeRequest, ProgramRequest,
// ProgramSubscriber, ProgramFile, ProgramAuditLog, ProgramMetricDaily,
// ProgramVisitor, ProgramLanding y ProgramLandingVersion.
// Y las seis del Sitio web de Club Platform (v4.1348): PlatformSite,
// PlatformSiteVersion, PlatformSiteEvent, PlatformSiteMember, PlatformSiteLead
// y PlatformSiteDaily.
// Y las cinco del Video Pitch Profesional de la Feria de Proyectos (v4.1293):
// VideoPitchRequest, VideoPitchFile, VideoPitchScript, VideoPitchEvent y
// VideoPitchNotification — las solicitudes de los clubes, sus materiales, cada
// versión de guion, el historial y qué aviso ya salió: nada se reconstruye.
// Y las cinco de su capa comercial (v4.1296): VideoPitchPlan, VideoPitchPlanVersion,
// VideoPitchOrder, VideoPitchStripeEvent y VideoPitchUploadIntent — el catálogo,
// sus versiones, QUÉ SE COBRÓ a cada club y con qué precio, y qué evento de
// Stripe ya se aplicó: perderlas es perder la contabilidad del servicio.
// Y las cinco de los Videos de proyectos, el video propio del club (v4.1298):
// ProjectVideo, ProjectVideoVersion, ProjectVideoEvent, ProjectVideoNotification
// y ProjectVideoConfig — qué video subió cada club, qué versión, qué autorizó
// y qué decidió el comité: no se reconstruye de ninguna parte.
// Y las tres del Seguimiento documental de la Feria (v4.1332):
// ProjectPresentationFile, ProjectDocumentReview y ProjectDocumentReminder —
// qué presentación entregó cada club, qué validó o pidió corregir el comité y
// qué recordatorio salió a quién: nada se reconstruye.
// Y las dos del formulario institucional de programas (v4.1286): ProgramIntake
// (cada envío, una PROPUESTA con borrador y revisión por ítem) y
// ProgramIntakeFile (sus archivos, privados hasta aplicarse).
// Y las nueve de Cursos y capacitaciones, el LMS de Rotary en Acción (v4.1302):
// LearningCollection, LearningCourse, LearningModule, LearningLesson,
// LearningResource, LearningFile, LearningEvent, LearningNotification y
// LearningConfig — las colecciones y cursos que cada club construyó durante
// semanas, sus videos y documentos, quién aprobó y publicó qué: no se
// reconstruye de ninguna parte.
// Y las siete del registro del AI Agent Command Center (v4.1315): AgentTemplate,
// AgentTemplateVersion, AgentSkill, AgentInstallation, AgentAuditLog,
// AgentSiteTypePolicy y AgentSetting — qué agentes existen, cada versión
// publicada, dónde trabaja cada uno, con qué tipos de sitio se integran y quién
// cambió qué: perderlas deja a los sitios sin agentes y sin historial.
// Y las ocho del runtime de agentes (v4.1316): AgentToolGrant, AgentTask,
// AgentRun, AgentRunStep, AgentApproval, AgentWorkflowRun, AgentSchedule y
// AgentEvent — la cola, cada ejecución paso a paso, lo que una persona aprobó
// con su huella y los informes de los workflows. Y las tres del Consumo de IA:
// AiUsageEvent, AiUsageDaily y AiModelPrice — cada llamada a un modelo y su
// costo estimado: perderlas es perder la medición del gasto.
// Y las dos de los despliegues de agentes (v4.1317): AgentRollout y
// AgentRolloutTarget — qué se desplegó, a qué sitios, en qué oleada y qué se
// instaló en cada uno: sin ellas no se puede revertir exactamente un despliegue.
// Y la de las alertas de los agentes (v4.1318): AgentAlert. Y la tabla lateral
// de vectores de los Cerebros, BrainMemoryVector (sólo existe si se activa
// pgvector): se reconstruye desde BrainMemory, pero su borrado deja a los
// agentes con la búsqueda clásica hasta reindexar.
// Y las cuatro del piloto y el constructor de workflows (v4.1319): AgentPilot,
// AgentFeedback (la opinión de quien revisó cada hallazgo: sin ella no hay
// métricas del piloto), AgentCustomWorkflow y AgentCustomWorkflowVersion (cada
// versión publicada de un workflow del constructor, inmutable).
// Y la de la Dirección IA (v4.1329): AgentDirectorPlan — cada objetivo que se
// le dio al Director, el plan que propuso, quién lo aprobó, su ejecución paso a
// paso y el entregable: es la trazabilidad de lo que se decidió.
// Y las cinco de los Códigos QR de los proyectos de la Feria (v4.1405):
// ProjectFairPublicLink (el código IMPRESO en cada QR: perderlo deja sin destino
// los pendones ya impresos), ProjectFairPublicVersion, ProjectFairPublicEvent,
// ProjectFairPublicVisitor y ProjectFairPublicAudit.
// Y la del Centro de Equipos de IA (v4.1331): AgentTeamMember — a qué otros
// equipos se asocia cada agente del catálogo, sin copiarlo.
// Y las cinco de EXCHANGE, traslados y conciliación de la Feria (v4.1335):
// ExchangeReconciliation, ExchangeDocument, ExchangeEvent, ExchangeConfig y
// ExchangeAccessGrant — quién concilió qué transferencia y con qué datos
// bancarios (tasa, comisión, recibido), sus soportes, el historial, las cuentas
// de la edición y quién puede consultar: es la trazabilidad financiera, no se
// reconstruye de ninguna parte (el giro en sí sigue en la Bóveda).
// Y la traza de cada mensaje entrante de WhatsApp (v4.1285):
// WhatsAppInboundTrace — el recorrido de cada «Hola» de punta a punta y la
// única evidencia de qué conversaciones quedaron sin respuesta.
// Y la de los Usuarios de la Feria (v4.1342): FairUserAccessLog — quién asignó
// una contraseña o generó un enlace de restablecimiento a qué cuenta (nunca la
// contraseña).
// Y las siete de WhatsApp Inteligente (v4.1410): WhatsAppSmartPolicy (límites
// y autorización del QR por organización), WhatsAppSmartMember (roles por
// persona), WhatsAppSmartLine (perfil de cada línea del club),
// WhatsAppSmartSession (qué instancia QR es de qué línea y su estado),
// WhatsAppAgentVersion (cada versión de la instrucción maestra),
// WhatsAppKnowledgeEntry (las fichas oficiales aprobadas por el club) y
// WhatsAppSmartAudit (la bitácora).
import { readFileSync } from 'node:fs';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
    console.error('[db-push-guard] Falta DATABASE_URL.');
    process.exit(1);
}

const schema = readFileSync(new URL('../server/prisma/schema.prisma', import.meta.url), 'utf8');

// Nombre real de cada modelo: el de @@map si lo tiene, si no el del modelo.
const declared = new Set();
for (const block of schema.split(/\nmodel\s+/).slice(1)) {
    const name = block.match(/^(\w+)/)?.[1];
    const mapped = block.match(/@@map\("([^"]+)"\)/)?.[1];
    if (name) declared.add(mapped || name);
}

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();

const { rows } = await client.query(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      -- Las que empiezan con "_" son de Prisma: su registro de migraciones y
      -- las tablas puente de las relaciones muchos-a-muchos implícitas.
      AND tablename NOT LIKE '\\_%'
    ORDER BY 1
`);

const atRisk = [];
for (const { tablename } of rows) {
    if (declared.has(tablename)) continue;
    const { rows: [c] } = await client.query(`SELECT count(*)::int AS n FROM "${tablename}"`);
    atRisk.push({ tabla: tablename, filas: c.n });
}
await client.end();

if (!atRisk.length) {
    console.log('[db-push-guard] Ninguna tabla quedaría fuera del schema. Adelante.');
    process.exit(0);
}

const conDatos = atRisk.filter(t => t.filas > 0);

console.error(`
╔════════════════════════════════════════════════════════════════════╗
║  SINCRONIZACIÓN DETENIDA — "prisma db push" borraría estas tablas  ║
╚════════════════════════════════════════════════════════════════════╝

Existen en la base pero no están en server/prisma/schema.prisma:
`);
for (const t of atRisk) {
    console.error(`  ${t.filas > 0 ? '⚠️ ' : '   '}${t.tabla.padEnd(28)} ${t.filas} fila(s)`);
}

if (conDatos.length) {
    console.error(`
${conDatos.length} de ellas TIENEN DATOS. Son tablas que la aplicación crea sola
(inscripciones y pagos de la feria, plantilla de pendones, inscripciones a
eventos, preguntas frecuentes). Sincronizar ahora las elimina.

Si el cambio de schema es urgente, respalde primero esas tablas y luego:
    npm run db:push:force
`);
    process.exit(1);
}

console.error(`
Ninguna tiene datos, así que no se perdería nada — pero se van a borrar y la
aplicación las volverá a crear vacías. Para continuar:
    npm run db:push:force
`);
process.exit(1);
