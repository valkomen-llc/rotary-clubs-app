// ════════════════════════════════════════════════════════════════════
// Persistencia del historial de búsquedas en My Rotary
//
// Tabla aditiva `MyRotarySearchRun`: guarda criterios, URL original, páginas
// procesadas, totales, enlaces únicos, nuevos vs existentes, estado y listado
// consolidado para reabrir, exportar o comparar búsquedas posteriores.
// ════════════════════════════════════════════════════════════════════
import crypto from 'node:crypto';
import db from './db.js';
import { ClubReadError } from './rotaryClubReader.js';

let _ready = null;

export const ensureMyRotarySearchSchema = () => {
    if (!_ready) {
        _ready = (async () => {
            await db.query(`CREATE TABLE IF NOT EXISTS "MyRotarySearchRun" (
                id TEXT PRIMARY KEY,
                mode TEXT NOT NULL DEFAULT 'url',
                city TEXT NOT NULL DEFAULT '',
                country TEXT NOT NULL DEFAULT '',
                "radiusKm" DOUBLE PRECISION NOT NULL DEFAULT 0,
                "distanceUnit" TEXT NOT NULL DEFAULT 'km',
                filters JSONB NOT NULL DEFAULT '{}'::jsonb,
                "searchUrl" TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'completed',
                "pagesExpected" INTEGER NOT NULL DEFAULT 0,
                "pagesProcessed" INTEGER NOT NULL DEFAULT 0,
                "failedPages" JSONB NOT NULL DEFAULT '[]'::jsonb,
                "totalResults" INTEGER NOT NULL DEFAULT 0,
                "uniqueLinks" INTEGER NOT NULL DEFAULT 0,
                "duplicatesRemoved" INTEGER NOT NULL DEFAULT 0,
                "newClubsCount" INTEGER NOT NULL DEFAULT 0,
                "existingClubsCount" INTEGER NOT NULL DEFAULT 0,
                items JSONB NOT NULL DEFAULT '[]'::jsonb,
                "actorId" TEXT,
                "actorName" TEXT,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`);
            await db.query(`CREATE INDEX IF NOT EXISTS "MyRotarySearchRun_createdAt_idx" ON "MyRotarySearchRun" ("createdAt" DESC)`);
        })().catch((e) => { _ready = null; throw e; });
    }
    return _ready;
};

const toSummary = (r) => ({
    id: r.id,
    mode: r.mode,
    city: r.city,
    country: r.country,
    radiusKm: Number(r.radiusKm) || 0,
    distanceUnit: r.distanceUnit || 'km',
    filters: r.filters || {},
    searchUrl: r.searchUrl || '',
    status: r.status || 'completed',
    pagesExpected: Number(r.pagesExpected) || 0,
    pagesProcessed: Number(r.pagesProcessed) || 0,
    failedPages: Array.isArray(r.failedPages) ? r.failedPages : [],
    totalResults: Number(r.totalResults) || 0,
    uniqueLinks: Number(r.uniqueLinks) || 0,
    duplicatesRemoved: Number(r.duplicatesRemoved) || 0,
    newClubsCount: Number(r.newClubsCount) || 0,
    existingClubsCount: Number(r.existingClubsCount) || 0,
    actorName: r.actorName || null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
});

export const saveSearchRun = async (payload = {}, actor = {}) => {
    await ensureMyRotarySearchSchema();
    const id = crypto.randomUUID();
    const items = Array.isArray(payload.items) ? payload.items.slice(0, 1500) : [];
    const failedPages = Array.isArray(payload.failedPages) ? payload.failedPages : [];
    const pagesExpected = Math.max(0, Number(payload.pagesExpected) || 0);
    const pagesProcessed = Math.max(0, Number(payload.pagesProcessed) || 0);

    // Regla estricta: no declarar completa una extracción si faltaron páginas o hubo fallos.
    const rawStatus = payload.status === 'failed' ? 'failed' : payload.status === 'partial' ? 'partial' : 'completed';
    const status = (failedPages.length > 0 || (pagesExpected > 0 && pagesProcessed < pagesExpected))
        ? (pagesProcessed === 0 ? 'failed' : 'partial')
        : rawStatus;

    const uniqueLinks = items.filter(i => i?.url).length;
    const { rows } = await db.query(
        `INSERT INTO "MyRotarySearchRun" (
            id, mode, city, country, "radiusKm", "distanceUnit", filters, "searchUrl",
            status, "pagesExpected", "pagesProcessed", "failedPages",
            "totalResults", "uniqueLinks", "duplicatesRemoved",
            "newClubsCount", "existingClubsCount", items, "actorId", "actorName"
        ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18::jsonb,$19,$20)
        RETURNING *`,
        [
            id,
            payload.mode === 'form' ? 'form' : 'url',
            String(payload.city || '').slice(0, 120),
            String(payload.country || '').slice(0, 120),
            Number(payload.radiusKm) || 0,
            payload.distanceUnit === 'mi' ? 'mi' : 'km',
            JSON.stringify(payload.filters || {}),
            String(payload.searchUrl || '').slice(0, 2048),
            status,
            pagesExpected,
            pagesProcessed,
            JSON.stringify(failedPages),
            Math.max(0, Number(payload.totalResults) || items.length),
            uniqueLinks,
            Math.max(0, Number(payload.duplicatesRemoved) || 0),
            Math.max(0, Number(payload.newClubsCount) || 0),
            Math.max(0, Number(payload.existingClubsCount) || 0),
            JSON.stringify(items),
            actor?.id || null,
            actor?.name || null,
        ],
    );
    return { ...toSummary(rows[0]), items: rows[0].items || [] };
};

export const listSearchRuns = async ({ limit = 40 } = {}) => {
    await ensureMyRotarySearchSchema();
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 40));
    const { rows } = await db.query(
        `SELECT id, mode, city, country, "radiusKm", "distanceUnit", filters, "searchUrl",
                status, "pagesExpected", "pagesProcessed", "failedPages",
                "totalResults", "uniqueLinks", "duplicatesRemoved",
                "newClubsCount", "existingClubsCount", "actorName", "createdAt", "updatedAt"
           FROM "MyRotarySearchRun"
          ORDER BY "createdAt" DESC
          LIMIT $1`,
        [safeLimit],
    );
    return rows.map(toSummary);
};

export const getSearchRun = async (id) => {
    await ensureMyRotarySearchSchema();
    const { rows } = await db.query(`SELECT * FROM "MyRotarySearchRun" WHERE id = $1`, [String(id || '')]);
    if (!rows[0]) throw new ClubReadError(404, 'Esa consulta ya no existe en el historial.');
    return { ...toSummary(rows[0]), items: Array.isArray(rows[0].items) ? rows[0].items : [] };
};

export const deleteSearchRun = async (id) => {
    await ensureMyRotarySearchSchema();
    const { rowCount } = await db.query(`DELETE FROM "MyRotarySearchRun" WHERE id = $1`, [String(id || '')]);
    if (!rowCount) throw new ClubReadError(404, 'Esa consulta ya no existe en el historial.');
    return { ok: true };
};
