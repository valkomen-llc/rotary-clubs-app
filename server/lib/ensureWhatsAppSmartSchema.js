// Tablas del módulo «WhatsApp Inteligente» (v4.1410), creadas en runtime de
// forma perezosa e idempotente — el build NO toca la base (regla durable desde
// el incidente del 2026-07-13).
//
// ⚠️ LAS SIETE VAN EN LA LISTA DEL GUARDIÁN DE `db:push`
// (`scripts/db-push-guard.mjs`) y en CLAUDE.md. `WhatsAppSmartSession` guarda
// el vínculo de cada línea QR: un `db push` que la borre deja a los clubes sin
// saber qué instancia es de quién.
//
// NO hay `ADD COLUMN` en este archivo. Si se agrega uno, va enumerado en
// `EXPECTED_COLUMNS` (la trampa de v4.908) o el ALTER no corre jamás en
// producción, donde las tablas ya existen.
//
// NO hay comillas invertidas dentro del SQL, tampoco en sus comentarios.
import db from './db.js';
import { ensureWhatsAppConnectionSchema } from './ensureWhatsAppConnectionSchema.js';

let _ready = false;

const EXPECTED_TABLES = [
  'WhatsAppSmartPolicy',
  'WhatsAppSmartMember',
  'WhatsAppSmartLine',
  'WhatsAppSmartSession',
  'WhatsAppAgentVersion',
  'WhatsAppKnowledgeEntry',
  'WhatsAppSmartAudit',
];

// v4.1413 — la foto del perfil de WhatsApp de una línea QR.
// v4.1420 — multi-servidor (serverId, serverUrl), credencial individual cifrada
// (instanceTokenEnc), registro de webhook (webhookConfiguredAt) y último QR.
const EXPECTED_COLUMNS = [
  ['WhatsAppSmartSession', 'profilePicUrl'],
  ['WhatsAppSmartSession', 'serverId'],
  ['WhatsAppSmartSession', 'serverUrl'],
  ['WhatsAppSmartSession', 'instanceTokenEnc'],
  ['WhatsAppSmartSession', 'webhookConfiguredAt'],
  ['WhatsAppSmartSession', 'lastQrAt'],
];

export async function ensureWhatsAppSmartSchema() {
  if (_ready) return;
  // Las conexiones, sus agentes y la columna connectionId de las
  // conversaciones son el suelo de este módulo.
  await ensureWhatsAppConnectionSchema();

  const t = await db.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = current_schema() AND table_name = ANY($1)`,
    [EXPECTED_TABLES]
  );
  const have = new Set(t.rows.map((r) => r.table_name));
  const c = await db.query(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = ANY($1)`,
    [[...new Set(EXPECTED_COLUMNS.map(([tb]) => tb))]]
  );
  const haveCols = new Set(c.rows.map((r) => `${r.table_name}.${r.column_name}`));
  const colsOk = EXPECTED_COLUMNS.every(([tb, col]) => haveCols.has(`${tb}.${col}`));
  if (EXPECTED_TABLES.every((x) => have.has(x)) && colsOk) { _ready = true; return; }

  await db.query(`
    -- La política de cada organización. La escribe SÓLO el superadministrador:
    -- límites de líneas y asistentes, modelos permitidos, tope diario de
    -- respuestas de IA, retención y la autorización expresa de la vinculación
    -- por QR (que no es un canal oficial de Meta).
    CREATE TABLE IF NOT EXISTS "WhatsAppSmartPolicy" (
      "clubId" TEXT PRIMARY KEY,
      policy JSONB NOT NULL DEFAULT '{}'::jsonb,
      "updatedBy" TEXT,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- Quién hace qué dentro del módulo de SU sitio. Sin fila no hay acceso,
    -- salvo el administrador del sitio: ver conversaciones es ver datos
    -- personales de terceros.
    CREATE TABLE IF NOT EXISTS "WhatsAppSmartMember" (
      id TEXT PRIMARY KEY,
      "clubId" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      role TEXT NOT NULL,
      -- Vacío = todas las líneas del sitio.
      "connectionIds" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "createdBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppSmartMember_club_user_key"
      ON "WhatsAppSmartMember"("clubId", "userId");

    -- El PERFIL de una línea del módulo. Una fila por WhatsAppConnection: la
    -- conexión sigue siendo la única identidad de la línea; esto le suma el
    -- propósito, la entidad, el responsable y la configuración extendida del
    -- asistente (personalidad, tono, idioma, horario, escalamiento, ventana de
    -- agrupación, tope diario) sin tocar WhatsAppConnectionAgent.
    CREATE TABLE IF NOT EXISTS "WhatsAppSmartLine" (
      "connectionId" TEXT PRIMARY KEY,
      "clubId" TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'club',
      "entityType" TEXT,
      "entityId" TEXT,
      "entityName" TEXT,
      description TEXT,
      "ownerUserId" TEXT,
      "ownerName" TEXT,
      assistant JSONB NOT NULL DEFAULT '{}'::jsonb,
      sources JSONB NOT NULL DEFAULT '[]'::jsonb,
      "simulatedAt" TIMESTAMP(3),
      "realTestAt" TIMESTAMP(3),
      "activatedAt" TIMESTAMP(3),
      "createdBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS "WhatsAppSmartLine_club_idx"
      ON "WhatsAppSmartLine"("clubId");

    -- La SESIÓN de una línea vinculada por QR: la instancia en Evolution, su
    -- estado y sus señales. Las credenciales de la sesión viven en el
    -- proveedor, nunca aquí ni en el navegador.
    CREATE TABLE IF NOT EXISTS "WhatsAppSmartSession" (
      "connectionId" TEXT PRIMARY KEY,
      "clubId" TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'evolution_qr',
      "instanceName" TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'pending_config',
      "previousState" TEXT,
      phone TEXT,
      "profileName" TEXT,
      "qrIssuedAt" TIMESTAMP(3),
      "connectedAt" TIMESTAMP(3),
      "lastSeenAt" TIMESTAMP(3),
      "lastStateAt" TIMESTAMP(3),
      "statusReason" TEXT,
      "lastError" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    -- El webhook resuelve la línea por el nombre de la instancia: único.
    CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppSmartSession_instance_key"
      ON "WhatsAppSmartSession"("instanceName");
    CREATE INDEX IF NOT EXISTS "WhatsAppSmartSession_club_idx"
      ON "WhatsAppSmartSession"("clubId", state);

    -- Cada versión GUARDADA de la configuración del asistente. Inmutable: es
    -- lo que permite volver a una instrucción anterior.
    CREATE TABLE IF NOT EXISTS "WhatsAppAgentVersion" (
      id TEXT PRIMARY KEY,
      "connectionId" TEXT NOT NULL,
      "clubId" TEXT NOT NULL,
      version INTEGER NOT NULL,
      snapshot JSONB NOT NULL,
      note TEXT,
      "createdBy" TEXT,
      "createdByName" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppAgentVersion_conn_version_key"
      ON "WhatsAppAgentVersion"("connectionId", version);

    -- Las FICHAS de conocimiento de una línea (nivel 1). Sólo las aprobadas y
    -- vigentes llegan al asistente.
    CREATE TABLE IF NOT EXISTS "WhatsAppKnowledgeEntry" (
      id TEXT PRIMARY KEY,
      "connectionId" TEXT NOT NULL,
      "clubId" TEXT NOT NULL,
      section TEXT NOT NULL DEFAULT 'general',
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      "sourceNote" TEXT,
      "validFrom" TIMESTAMP(3),
      "validUntil" TIMESTAMP(3),
      "approvedBy" TEXT,
      "approvedAt" TIMESTAMP(3),
      "createdBy" TEXT,
      "updatedBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS "WhatsAppKnowledgeEntry_conn_idx"
      ON "WhatsAppKnowledgeEntry"("connectionId", status);

    -- La bitácora: quién hizo qué, sobre qué línea. Nunca credenciales ni el
    -- contenido de una conversación.
    CREATE TABLE IF NOT EXISTS "WhatsAppSmartAudit" (
      id TEXT PRIMARY KEY,
      "clubId" TEXT NOT NULL,
      "connectionId" TEXT,
      "actorId" TEXT,
      "actorName" TEXT,
      action TEXT NOT NULL,
      detail JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS "WhatsAppSmartAudit_club_idx"
      ON "WhatsAppSmartAudit"("clubId", "createdAt");

    -- v4.1413: la foto del perfil de WhatsApp (URL del CDN de WhatsApp; vence
    -- y se refresca al reconectar o cuando la vigilancia la encuentra vacía).
    ALTER TABLE "WhatsAppSmartSession" ADD COLUMN IF NOT EXISTS "profilePicUrl" TEXT;
    -- v4.1420: soporte multi-servidor Evolution, token individual de instancia
    -- cifrado (sealToken), marca de webhook configurado y último QR emitido.
    ALTER TABLE "WhatsAppSmartSession" ADD COLUMN IF NOT EXISTS "serverId" TEXT NOT NULL DEFAULT 'default';
    ALTER TABLE "WhatsAppSmartSession" ADD COLUMN IF NOT EXISTS "serverUrl" TEXT;
    ALTER TABLE "WhatsAppSmartSession" ADD COLUMN IF NOT EXISTS "instanceTokenEnc" TEXT;
    ALTER TABLE "WhatsAppSmartSession" ADD COLUMN IF NOT EXISTS "webhookConfiguredAt" TIMESTAMP(3);
    ALTER TABLE "WhatsAppSmartSession" ADD COLUMN IF NOT EXISTS "lastQrAt" TIMESTAMP(3);
  `);
  _ready = true;
}

export const SMART_TABLES = EXPECTED_TABLES;
export default { ensureWhatsAppSmartSchema, SMART_TABLES };
