// ════════════════════════════════════════════════════════════════════════════
// Códigos QR y ficha pública de los proyectos de la Feria — el esquema (v4.1405)
//
// CINCO tablas fuera de Prisma. No se duplica la postulación ni sus
// formularios: todo cuelga de `submissionId`.
//
//   ProjectFairPublicLink      una por proyecto: el CÓDIGO permanente que va
//                              impreso en el QR (único en toda la plataforma y
//                              nunca reutilizado), si está publicado, la
//                              FOTOGRAFÍA de lo publicado, las opciones de la
//                              ficha y los contadores.
//   ProjectFairPublicVersion   cada publicación, inmutable: qué se publicó,
//                              quién y cuándo (trazabilidad histórica).
//   ProjectFairPublicEvent     cada vista, cambio de idioma y conversión, con
//                              origen, idioma, país y si fue un bot. Sin IP.
//   ProjectFairPublicVisitor   el visitante seudónimo (hash) por proyecto: el
//                              «únicos» exacto sin recorrer eventos.
//   ProjectFairPublicAudit     quién emitió el código, publicó, retiró, cambió
//                              opciones o descargó QR / fichas.
//
// Sin claves foráneas, por la regla de siempre. Están en la lista del guardián
// de `db:push` y en la de CLAUDE.md.
// ════════════════════════════════════════════════════════════════════════════
import db from './db.js';

// ⚠️ TODO `ADD COLUMN` VA ENUMERADO ACÁ (la trampa de v4.908). Hoy no hay
// ninguno: las cinco tablas nacen completas.
export const OWNED_COLUMNS = {
    ProjectFairPublicLink: [],
    ProjectFairPublicVersion: [],
    ProjectFairPublicEvent: [],
    ProjectFairPublicVisitor: [],
    ProjectFairPublicAudit: [],
};
const TABLES = Object.keys(OWNED_COLUMNS);

let _ready = false;
let _pending = null;
export function ensureProjectPublicSchema() {
    if (_ready) return Promise.resolve();
    if (!_pending) {
        _pending = createSchema().catch(async () => {
            // Una carrera con OTRO proceso (dos CREATE simultáneos): un reintento basta.
            await new Promise(r => setTimeout(r, 150));
            return createSchema();
        }).finally(() => { _pending = null; });
    }
    return _pending;
}

async function createSchema() {
    if (_ready) return;
    const columnas = Object.entries(OWNED_COLUMNS).flatMap(([t, cols]) => cols.map(c => `${t}.${c}`));
    const { rows } = await db.query(
        `SELECT (SELECT COUNT(*) FROM unnest($1::text[]) AS t(name) WHERE to_regclass('public."' || t.name || '"') IS NOT NULL)::int AS tablas,
                (SELECT COUNT(*) FROM information_schema.columns
                  WHERE table_name || '.' || column_name = ANY($2))::int AS columnas`,
        [TABLES, columnas]
    );
    if (rows[0]?.tablas === TABLES.length && rows[0]?.columnas === columnas.length) { _ready = true; return; }

    await db.query(`
        CREATE TABLE IF NOT EXISTS "ProjectFairPublicLink" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "submissionId" TEXT NOT NULL,
            "eventId" TEXT,
            code TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'unpublished',
            content JSONB,
            "contentFingerprint" TEXT,
            "publishedVersion" INT NOT NULL DEFAULT 0,
            "publishedAt" TIMESTAMPTZ,
            "publishedBy" TEXT,
            "firstPublishedAt" TIMESTAMPTZ,
            "retiredAt" TIMESTAMPTZ,
            "retiredBy" TEXT,
            "retiredReason" TEXT,
            "keepWhenArchived" BOOLEAN NOT NULL DEFAULT TRUE,
            "showContactForm" BOOLEAN NOT NULL DEFAULT TRUE,
            "showBudget" BOOLEAN NOT NULL DEFAULT TRUE,
            "contributeUrl" TEXT,
            "contributeLabel" TEXT,
            "totalViews" INT NOT NULL DEFAULT 0,
            "qrScans" INT NOT NULL DEFAULT 0,
            "uniqueVisitors" INT NOT NULL DEFAULT 0,
            "botHits" INT NOT NULL DEFAULT 0,
            conversions INT NOT NULL DEFAULT 0,
            "lastViewAt" TIMESTAMPTZ,
            "createdBy" TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    // El código es ÚNICO EN TODA LA PLATAFORMA y el índice NO es parcial: un
    // código emitido está impreso en alguna parte y no se reutiliza.
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "ProjectFairPublicLink_code_key" ON "ProjectFairPublicLink" (code)`);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "ProjectFairPublicLink_submission_key" ON "ProjectFairPublicLink" ("submissionId")`);
    await db.query(`CREATE INDEX IF NOT EXISTS "ProjectFairPublicLink_event_idx" ON "ProjectFairPublicLink" ("eventId")`);

    await db.query(`
        CREATE TABLE IF NOT EXISTS "ProjectFairPublicVersion" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "linkId" TEXT NOT NULL,
            "submissionId" TEXT NOT NULL,
            "versionNumber" INT NOT NULL,
            content JSONB NOT NULL,
            fingerprint TEXT NOT NULL,
            note TEXT,
            "publishedBy" TEXT,
            "publishedById" TEXT,
            "publishedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "ProjectFairPublicVersion_num" ON "ProjectFairPublicVersion" ("submissionId", "versionNumber")`);

    await db.query(`
        CREATE TABLE IF NOT EXISTS "ProjectFairPublicEvent" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "linkId" TEXT NOT NULL,
            "submissionId" TEXT NOT NULL,
            "eventId" TEXT,
            kind TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT 'direct',
            lang TEXT,
            country TEXT,
            "visitorKey" TEXT,
            "newVisitor" BOOLEAN NOT NULL DEFAULT FALSE,
            "isBot" BOOLEAN NOT NULL DEFAULT FALSE,
            "botKind" TEXT,
            device TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await db.query(`CREATE INDEX IF NOT EXISTS "ProjectFairPublicEvent_sub_idx" ON "ProjectFairPublicEvent" ("submissionId", "createdAt" DESC)`);
    await db.query(`CREATE INDEX IF NOT EXISTS "ProjectFairPublicEvent_event_idx" ON "ProjectFairPublicEvent" ("eventId", "createdAt" DESC)`);

    await db.query(`
        CREATE TABLE IF NOT EXISTS "ProjectFairPublicVisitor" (
            "submissionId" TEXT NOT NULL,
            "visitorKey" TEXT NOT NULL,
            "firstAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "lastAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            views INT NOT NULL DEFAULT 1,
            PRIMARY KEY ("submissionId", "visitorKey")
        )
    `);

    await db.query(`
        CREATE TABLE IF NOT EXISTS "ProjectFairPublicAudit" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "submissionId" TEXT,
            "eventId" TEXT,
            action TEXT NOT NULL,
            detail JSONB NOT NULL DEFAULT '{}'::jsonb,
            "actorId" TEXT,
            "actorName" TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await db.query(`CREATE INDEX IF NOT EXISTS "ProjectFairPublicAudit_sub_idx" ON "ProjectFairPublicAudit" ("submissionId", "createdAt" DESC)`);

    _ready = true;
}

export default ensureProjectPublicSchema;
