// Crea en runtime, de forma perezosa e idempotente, las tablas del
// Canal de Capacitaciones (v4.954; nueve desde v4.1423).
//
// POR QUÉ RUNTIME: tras el incidente del 2026-07-13 el build ya NO ejecuta
// `prisma db push`, así que una tabla nueva no se crea sola en producción.
// Mismo patrón que SpotlightSlide y las seis de Campañas de Contribución:
// CREATE TABLE IF NOT EXISTS + ADD COLUMN IF NOT EXISTS. Nunca DROP.
//
// NINGÚN cambio en schema.prisma: un modelo declarado ahí y todavía
// inexistente deja en 500 a todo consumidor Prisma desde el primer despliegue
// (regla de `logo_intl`, v4.699). Fuera del schema, las tablas quedan
// protegidas solas por scripts/db-push-guard.mjs (comparación dinámica).
//
// SIN clave foránea a `Media` ni a `MediaFolder`, a propósito: el destino no
// es un modelo de Prisma, así que una restricción declarada sólo acá sería
// otra cosa que `db push` podría quitar en silencio (regla de MediaFolder,
// v4.738). La integridad la sostienen las consultas, que unen por id.
//
// La comprobación previa es la regla de rendimiento de v4.659. La lista de
// objetos comprobados NO es un número de versión: enumera los objetos reales
// del archivo — al agregar una columna hay que agregarla acá, o la
// comprobación rápida la da por presente y no se crea nunca (la trampa de
// v4.908, pagada el mismo día de su estreno).
import db from './db.js';

let _ready = false;

// Tablas del módulo. Se usa también para la comprobación rápida.
const OWNED_TABLES = [
    'MediaChannel', 'MediaChannelVideo', 'MediaChannelComment',
    'MediaChannelProgress', 'MediaChannelMetric',
    // v4.1423 — cursos, materiales (internos y externos), fuentes y la
    // conexión autorizada de Google Drive de cada sitio.
    'MediaChannelCourse', 'MediaChannelItem', 'MediaChannelSource', 'MediaChannelDriveAuth',
];

/**
 * v4.1425 — Los títulos importados de la Biblioteca conservaban el «_» final
 * del nombre del archivo («Módulo 1_»). Se limpia lo que TERMINA en «_» o en
 * espacios; nada más. Idempotente: una segunda pasada no encuentra filas.
 */
let _titlesCleaned = false;
async function cleanLibraryTitlesOnce() {
    if (_titlesCleaned) return;
    _titlesCleaned = true;
    try {
        await db.query(`UPDATE "MediaChannelItem" SET title = regexp_replace(title, '[[:space:]_]+$', ''), "updatedAt" = NOW()
                         WHERE provider = 'library' AND title ~ '[[:space:]_]+$' AND regexp_replace(title, '[[:space:]_]+$', '') <> ''`);
        await db.query(`UPDATE "MediaChannelCourse" SET title = regexp_replace(title, '[[:space:]_]+$', ''), "updatedAt" = NOW()
                         WHERE "externalId" LIKE 'mediafolder:%' AND title ~ '[[:space:]_]+$' AND regexp_replace(title, '[[:space:]_]+$', '') <> ''`);
    } catch (e) { console.warn('[trainings] limpieza de títulos:', e?.message); }
}

export async function ensureTrainingChannelSchema() {
    if (_ready) return;

    // Las columnas agregadas DESPUÉS del estreno van enumeradas acá — la
    // trampa de v4.908: con el atajo mirando sólo las tablas, una base que ya
    // las tiene daría la columna por presente y el ALTER no correría nunca.
    const OWNED_COLUMNS = [
        ['MediaChannelProgress', 'likedAt'],
        // v4.1423 — el canal deja de depender de una carpeta y gana identidad
        // institucional. `status` es la ÚLTIMA que se agrega: su presencia
        // garantiza que el resto de la migración (incluido el DROP NOT NULL
        // de "folderId") ya corrió.
        ['MediaChannel', 'ownerClubProfileId'], ['MediaChannel', 'participantClubIds'],
        ['MediaChannel', 'partners'], ['MediaChannel', 'logoUrl'], ['MediaChannel', 'credits'],
        ['MediaChannel', 'categories'], ['MediaChannel', 'tags'], ['MediaChannel', 'sortOrder'],
        ['MediaChannel', 'status'],
        // v4.1424 — cursos desde las SUBCARPETAS de la Biblioteca: módulos
        // (curso padre), el nombre de la carpeta de origen, el historial de
        // sincronización y la modalidad del canal.
        ['MediaChannelCourse', 'parentId'], ['MediaChannelCourse', 'sourceName'],
        ['MediaChannelItem', 'moduleId'], ['MediaChannelSource', 'syncHistory'],
        ['MediaChannel', 'mode'],
    ];
    const { rows } = await db.query(
        `SELECT ${OWNED_TABLES.map((t, i) => `to_regclass('public."${t}"') IS NOT NULL AS t${i}`).join(', ')},
                ${OWNED_COLUMNS.map(([t, c], i) => `EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_name = '${t}' AND column_name = '${c}') AS c${i}`).join(', ')}`
    );
    if (rows[0]
        && OWNED_TABLES.every((_, i) => rows[0][`t${i}`])
        && OWNED_COLUMNS.every((_, i) => rows[0][`c${i}`])) { await cleanLibraryTitlesOnce(); _ready = true; return; }

    // El CANAL: una carpeta de la Biblioteca convertida en canal público.
    // Conceptualmente es un modulo de "canales multimedia" — Capacitaciones es
    // el primero, y por eso nada acá se llama "training" en la base: un canal
    // futuro es otra fila, no otra infraestructura.
    await db.query(`
        CREATE TABLE IF NOT EXISTS "MediaChannel" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "clubId" TEXT NOT NULL,
            "folderId" TEXT NOT NULL,

            -- El slug es UNICO POR SITIO: la URL publica es /capacitaciones
            -- (u otra futura) sobre el dominio del sitio.
            slug TEXT NOT NULL DEFAULT 'capacitaciones',
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            "bannerUrl" TEXT,

            active BOOLEAN NOT NULL DEFAULT false,
            "defaultPreviewSec" INTEGER NOT NULL DEFAULT 60,
            "completionPct" INTEGER NOT NULL DEFAULT 90,
            "commentsEnabled" BOOLEAN NOT NULL DEFAULT true,
            "seoTitle" TEXT,
            "seoDescription" TEXT,

            "createdBy" TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);
    // Un canal por carpeta, y un slug por sitio. Ninguno es parcial: las
    // columnas son NOT NULL, asi que no hay predicado que repetir en un
    // ON CONFLICT (la trampa de v4.648).
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "MediaChannel_folder_key" ON "MediaChannel" ("clubId", "folderId");`);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "MediaChannel_slug_key" ON "MediaChannel" ("clubId", slug);`);

    // La FICHA de cada video: la capacitacion LOGICA, relacionada con el
    // archivo fisico (`mediaId` → Media.id). El archivo no gana ni una
    // columna nueva y no se mueve: cero enlaces rotos por construccion.
    await db.query(`
        CREATE TABLE IF NOT EXISTS "MediaChannelVideo" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "channelId" TEXT NOT NULL,
            "mediaId" TEXT NOT NULL,

            slug TEXT NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            "thumbUrl" TEXT,
            "durationSec" INTEGER,
            category TEXT,
            tags TEXT[] NOT NULL DEFAULT '{}',
            instructor TEXT,
            "publishedAt" TIMESTAMPTZ,

            -- NULL hereda del canal; un numero (incluido 0) es decision propia.
            "previewSec" INTEGER,
            "accessMode" TEXT NOT NULL DEFAULT 'publico',
            "allowedRoles" TEXT[] NOT NULL DEFAULT '{}',
            "commentsEnabled" BOOLEAN,

            status TEXT NOT NULL DEFAULT 'borrador',
            "sortOrder" INTEGER,

            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "MediaChannelVideo_slug_key" ON "MediaChannelVideo" ("channelId", slug);`);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "MediaChannelVideo_media_key" ON "MediaChannelVideo" ("channelId", "mediaId");`);
    await db.query(`CREATE INDEX IF NOT EXISTS "MediaChannelVideo_list_idx" ON "MediaChannelVideo" ("channelId", status, "sortOrder");`);

    // Comentarios: cuelgan de la capacitacion LOGICA, no del archivo — un
    // recorte o un reemplazo del archivo no se lleva la conversacion.
    await db.query(`
        CREATE TABLE IF NOT EXISTS "MediaChannelComment" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "videoId" TEXT NOT NULL,
            "parentId" TEXT,
            "authorRealm" TEXT NOT NULL,
            "authorId" TEXT NOT NULL,
            "authorName" TEXT NOT NULL,
            body TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'visible',
            pinned BOOLEAN NOT NULL DEFAULT false,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);
    await db.query(`CREATE INDEX IF NOT EXISTS "MediaChannelComment_video_idx" ON "MediaChannelComment" ("videoId", "createdAt" DESC);`);

    // Progreso POR ESPECTADOR: `viewerKey` es `realm:id` con sesion y
    // `anon:<uuid>` sin ella. La misma fila sirve para reanudar, para marcar
    // la completitud, para deduplicar vistas unicas y para que la vista
    // previa no se reinicie con un refresh.
    await db.query(`
        CREATE TABLE IF NOT EXISTS "MediaChannelProgress" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "videoId" TEXT NOT NULL,
            "viewerKey" TEXT NOT NULL,
            "secondsWatched" INTEGER NOT NULL DEFAULT 0,
            "maxPositionSec" INTEGER NOT NULL DEFAULT 0,
            "pctWatched" INTEGER NOT NULL DEFAULT 0,
            "completedAt" TIMESTAMPTZ,
            "lockedAtSec" INTEGER,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "MediaChannelProgress_key" ON "MediaChannelProgress" ("videoId", "viewerKey");`);
    // v4.956 — «Me gusta»: una reacción por espectador, en la MISMA fila del
    // progreso (una segunda tabla para un timestamp sería una verdad más que
    // mantener). NULL = no le gustó; el contador es COUNT(likedAt IS NOT NULL).
    await db.query(`ALTER TABLE "MediaChannelProgress" ADD COLUMN IF NOT EXISTS "likedAt" TIMESTAMPTZ;`);

    // Contadores DIARIOS agregados, como ContributionCampaignMetric (v4.807):
    // sin cookies de rastreo y sin una fila por visita. `videoId` es '' para
    // los eventos del canal — NOT NULL a proposito, para que el indice unico
    // no sea parcial y el ON CONFLICT no tenga predicado que repetir (v4.648).
    await db.query(`
        CREATE TABLE IF NOT EXISTS "MediaChannelMetric" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "channelId" TEXT NOT NULL,
            "videoId" TEXT NOT NULL DEFAULT '',
            date DATE NOT NULL DEFAULT CURRENT_DATE,
            type TEXT NOT NULL,
            count INTEGER NOT NULL DEFAULT 0
        );
    `);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "MediaChannelMetric_key" ON "MediaChannelMetric" ("channelId", "videoId", date, type);`);

    // ── v4.1423 — VARIOS canales por sitio, sin carpeta obligatoria ─────────
    //
    // Un canal ya no exige una carpeta de la Biblioteca: "folderId" pasa a
    // ser opcional (el índice único ("clubId","folderId") sigue impidiendo dos
    // canales sobre la MISMA carpeta; con NULL no choca, que es lo buscado).
    await db.query(`ALTER TABLE "MediaChannel" ALTER COLUMN "folderId" DROP NOT NULL;`);
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS "ownerClubProfileId" TEXT;`);
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS "participantClubIds" TEXT[] NOT NULL DEFAULT '{}';`);
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS partners JSONB NOT NULL DEFAULT '[]'::jsonb;`);
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS "logoUrl" TEXT;`);
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS credits TEXT NOT NULL DEFAULT '';`);
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS categories TEXT[] NOT NULL DEFAULT '{}';`);
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';`);
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER;`);

    // El CURSO: una unidad educativa del canal. `externalId` es el id de la
    // carpeta del proveedor de la que nació (vacío si se creó a mano): es lo
    // que hace que sincronizar dos veces no duplique el curso.
    await db.query(`
        CREATE TABLE IF NOT EXISTS "MediaChannelCourse" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "channelId" TEXT NOT NULL,
            "sourceId" TEXT,
            "externalId" TEXT NOT NULL DEFAULT '',
            slug TEXT NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            "coverUrl" TEXT,
            kind TEXT NOT NULL DEFAULT 'curso',
            status TEXT NOT NULL DEFAULT 'borrador',
            category TEXT,
            tags TEXT[] NOT NULL DEFAULT '{}',
            "sortOrder" INTEGER,
            "syncState" TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "MediaChannelCourse_slug_key" ON "MediaChannelCourse" ("channelId", slug);`);
    await db.query(`CREATE INDEX IF NOT EXISTS "MediaChannelCourse_ext_idx" ON "MediaChannelCourse" ("channelId", "externalId");`);

    // El MATERIAL: una REFERENCIA a un archivo que vive donde vive —en la
    // Biblioteca (`mediaId`), en Google Drive, YouTube o Vimeo (`externalId`)
    // o en un enlace educativo cualquiera—. Nada se copia a nuestro
    // almacenamiento. `externalKey` NUNCA es vacío (`drive:<id>`,
    // `media:<id>`, `url:<hash>`…), así el índice único no es parcial y el
    // mismo archivo no puede entrar dos veces al mismo canal.
    await db.query(`
        CREATE TABLE IF NOT EXISTS "MediaChannelItem" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "channelId" TEXT NOT NULL,
            "courseId" TEXT,
            "sourceId" TEXT,
            kind TEXT NOT NULL DEFAULT 'documento',
            provider TEXT NOT NULL,
            "externalKey" TEXT NOT NULL,
            "externalId" TEXT,
            "mediaId" TEXT,
            url TEXT,
            "mimeType" TEXT,
            title TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            "thumbUrl" TEXT,
            complementary BOOLEAN NOT NULL DEFAULT false,
            status TEXT NOT NULL DEFAULT 'borrador',
            "sortOrder" INTEGER,
            external JSONB,
            "externalModifiedAt" TIMESTAMPTZ,
            "syncState" TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "MediaChannelItem_key" ON "MediaChannelItem" ("channelId", "externalKey");`);
    await db.query(`CREATE INDEX IF NOT EXISTS "MediaChannelItem_course_idx" ON "MediaChannelItem" ("channelId", "courseId", status);`);

    // La FUENTE externa de un canal: una carpeta o un archivo del proveedor.
    await db.query(`
        CREATE TABLE IF NOT EXISTS "MediaChannelSource" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "channelId" TEXT NOT NULL,
            provider TEXT NOT NULL DEFAULT 'google_drive',
            kind TEXT NOT NULL DEFAULT 'folder',
            "externalId" TEXT NOT NULL,
            "resourceKey" TEXT NOT NULL DEFAULT '',
            url TEXT NOT NULL,
            label TEXT NOT NULL DEFAULT '',
            mode TEXT NOT NULL DEFAULT 'manual',
            "autoSync" BOOLEAN NOT NULL DEFAULT false,
            "lastSyncAt" TIMESTAMPTZ,
            "lastSyncStatus" TEXT,
            "lastSyncDetail" TEXT,
            "lastSyncStats" JSONB,
            "createdBy" TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);
    await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "MediaChannelSource_key" ON "MediaChannelSource" ("channelId", provider, "externalId");`);

    // La conexión AUTORIZADA de Google Drive de un sitio (OAuth). El token de
    // actualización se guarda CIFRADO (tokenCrypto, AES-256-GCM) y no viaja
    // jamás al navegador. Una fila por sitio: otro sitio no la ve ni la usa.
    await db.query(`
        CREATE TABLE IF NOT EXISTS "MediaChannelDriveAuth" (
            "clubId" TEXT PRIMARY KEY,
            "refreshTokenEnc" TEXT NOT NULL,
            email TEXT,
            scope TEXT,
            "connectedBy" TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);

    // `status` del canal: se agrega AL FINAL (ver OWNED_COLUMNS) y se rellena
    // desde `active`, que era la única verdad hasta v4.1422.
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS status TEXT;`);
    await db.query(`UPDATE "MediaChannel" SET status = CASE WHEN active THEN 'publicado' ELSE 'borrador' END WHERE status IS NULL;`);

    // v4.1424 — un módulo es un curso con `parentId` (kind = 'modulo'); un
    // material de un módulo guarda su curso en "courseId" y el módulo en
    // "moduleId". `sourceName` es el nombre de la carpeta al importarla: el
    // título público puede cambiar sin renombrar la carpeta.
    await db.query(`ALTER TABLE "MediaChannelCourse" ADD COLUMN IF NOT EXISTS "parentId" TEXT;`);
    await db.query(`ALTER TABLE "MediaChannelCourse" ADD COLUMN IF NOT EXISTS "sourceName" TEXT;`);
    await db.query(`ALTER TABLE "MediaChannelItem" ADD COLUMN IF NOT EXISTS "moduleId" TEXT;`);
    await db.query(`ALTER TABLE "MediaChannelSource" ADD COLUMN IF NOT EXISTS "syncHistory" JSONB NOT NULL DEFAULT '[]'::jsonb;`);
    await db.query(`ALTER TABLE "MediaChannel" ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'videos';`);
    await db.query(`UPDATE "MediaChannel" c SET mode = 'cursos' WHERE mode = 'videos' AND EXISTS (SELECT 1 FROM "MediaChannelCourse" k WHERE k."channelId" = c.id AND k.kind = 'curso');`);

    await cleanLibraryTitlesOnce();

    // Corre UNA vez, con la migración de arriba. Nunca tumba el ensure.
    await seedInstitutionalChannel().catch(e => console.warn('[trainings] canal institucional inicial:', e?.message));

    _ready = true;
}


// ── Primer canal institucional, en BORRADOR (v4.1423) ────────────────────────
//
// «Club Rotario Cali Pance y Fundación Zoológico de Cali». Sólo se usa lo que
// YA existe en la base: la carpeta de la Biblioteca con ese nombre (que da el
// sitio) y la ficha del club en el directorio, si hay UNA sola coincidencia.
// No se inventan cursos, títulos, descripciones ni direcciones web: el canal
// nace vacío y sin publicar, y la fuente de Google Drive la agrega una persona
// con el enlace autorizado. Si la carpeta no existe, no se crea nada.
const SEED_CHANNEL = {
    name: 'Club Rotario Cali Pance y Fundación Zoológico de Cali',
    slug: 'club-rotario-cali-pance-zoologico-de-cali',
    partner: 'Fundación Zoológico de Cali',
    clubLike: '%Cali Pance%',
};

export async function seedInstitutionalChannel() {
    const { rows: folders } = await db.query(
        `SELECT id, "clubId" FROM "MediaFolder" WHERE lower(name) = lower($1) AND "clubId" IS NOT NULL ORDER BY "createdAt" ASC LIMIT 1`,
        [SEED_CHANNEL.name]
    );
    const folder = folders[0];
    if (!folder) return null;
    const { rows: taken } = await db.query(
        `SELECT id FROM "MediaChannel" WHERE "clubId" = $1 AND ("folderId" = $2 OR slug = $3) LIMIT 1`,
        [folder.clubId, folder.id, SEED_CHANNEL.slug]
    );
    if (taken[0]) return null;
    let ownerId = null;
    try {
        const { rows: clubs } = await db.query(
            `SELECT id FROM "DistrictClubProfile"
              WHERE status = 'published' AND "organizationType" = 'rotary' AND ("officialName" ILIKE $1 OR "shortName" ILIKE $1) LIMIT 2`,
            [SEED_CHANNEL.clubLike]
        );
        if (clubs.length === 1) ownerId = clubs[0].id;
    } catch { /* sin directorio: el club responsable se elige a mano */ }
    const { rows } = await db.query(
        `INSERT INTO "MediaChannel" ("clubId", "folderId", slug, name, "ownerClubProfileId", partners, status, active, "createdBy")
         VALUES ($1,$2,$3,$4,$5,$6,'borrador',false,'sistema v4.1423')
         ON CONFLICT DO NOTHING RETURNING id`,
        [folder.clubId, folder.id, SEED_CHANNEL.slug, SEED_CHANNEL.name, ownerId, JSON.stringify([{ name: SEED_CHANNEL.partner, url: null, logoUrl: null }])]
    );
    return rows[0]?.id || null;
}

export default ensureTrainingChannelSchema;
