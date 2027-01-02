// ════════════════════════════════════════════════════════════════════
// Controlador del Extractor de Enlaces de Clubes de My Rotary
//
// Rutas protegidas por `platformAdminOnly` (administrador / superadmin).
// Separa preparación/validación, consulta paginada, comparación contra CRM,
// vinculación segura y persistencia de historial.
// ════════════════════════════════════════════════════════════════════
import db from '../../lib/db.js';
import { allCatalogRows } from '../../lib/clubCatalog.js';
import { listCards, saveCard, ensureRotaryClubCardSchema } from '../../lib/rotaryClubCards.js';
import { ClubReadError, readFromMyRotary } from '../../lib/rotaryClubReader.js';
import { isClubUuid, myRotaryUrl } from '../../lib/rotaryClubCardSpec.js';
import { fetchMyRotarySearchPage, prepareSearchCriteria, suggestLocations } from '../../lib/myRotarySearchConnector.js';
import { deduplicateSearchResults, diffSearchRuns, matchSearchItemsAgainstCrm } from '../../lib/myRotarySearchSpec.js';
import { deleteSearchRun, getSearchRun, listSearchRuns, saveSearchRun, updateSearchRun } from '../../lib/myRotarySearchHistory.js';

const actorOf = (req) => ({ id: req.user?.id || null, name: req.user?.name || req.user?.email || null });

const wrap = (fn) => async (req, res) => {
    try {
        await fn(req, res);
    } catch (e) {
        if (!e.status) console.error('[rotary-search]', e);
        res.status(e.status || 500).json({ error: e.status ? e.message : 'No se pudo completar la consulta. Intenta de nuevo.' });
    }
};

/** Sugerencias de ciudades/lugares para autocompletado y detección automática de país y radio. */
export const suggestMyRotaryLocations = wrap(async (req, res) => {
    const q = String(req.query?.q || '').trim();
    const country = String(req.query?.country || '').trim();
    const locations = q.length >= 2 ? await suggestLocations({ query: q, country }) : [];
    res.json({ locations });
});

/** Modalidad A (URL) o Modalidad B (Formulario): valida, interpreta filtros y resuelve coordenadas. */
export const prepareMyRotarySearch = wrap(async (req, res) => {
    const criteria = await prepareSearchCriteria(req.body || {});
    res.json({ criteria });
});

/** Consulta una página específica del buscador de My Rotary (10 resultados por página). */
export const fetchMyRotaryPage = wrap(async (req, res) => {
    const b = req.body || {};
    if (!b.criteria || typeof b.criteria !== 'object') {
        throw new ClubReadError(400, 'Faltan los criterios de búsqueda.');
    }
    const pageNumber = Math.max(1, Number(b.pageNumber) || 1);
    const pageSize = Math.max(1, Math.min(25, Number(b.pageSize) || 10));
    const page = await fetchMyRotarySearchPage(b.criteria, pageNumber, { pageSize });
    res.json(page);
});

/** Consolida, elimina duplicados y compara los clubes extraídos contra el Directorio CRM actual. */
export const matchMyRotaryResults = wrap(async (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const { items: uniqueItems, duplicatesRemoved } = deduplicateSearchResults(rawItems);
    const [cards, catalog] = await Promise.all([listCards(), allCatalogRows()]);
    const matched = matchSearchItemsAgainstCrm(uniqueItems, cards, catalog);

    let comparison = null;
    if (req.body?.compareWithRunId) {
        const prev = await getSearchRun(req.body.compareWithRunId).catch(() => null);
        if (prev) comparison = { previousRunId: prev.id, previousDate: prev.createdAt, ...diffSearchRuns(prev.items, matched.items) };
    }

    res.json({
        items: matched.items,
        duplicatesRemoved,
        newCount: matched.newCount,
        existingCount: matched.existingCount,
        uniqueLinks: matched.items.filter(i => i.url).length,
        comparison,
    });
});

/**
 * Vincula la URL real de My Rotary a un club existente en el CRM sin sobrescribir
 * datos corregidos manualmente (`locked`). Si el club existe sólo en el catálogo
 * maestro (sin RotaryClubCard), lee su ficha pública y crea la tarjeta vinculada.
 */
export const linkExistingMyRotaryClub = wrap(async (req, res) => {
    const { cardId = null, uuid = null } = req.body || {};
    if (!isClubUuid(uuid)) throw new ClubReadError(400, 'Identificador de My Rotary no válido.');
    const normUuid = String(uuid).toLowerCase();

    if (cardId) {
        await ensureRotaryClubCardSchema();
        const existing = (await db.query('SELECT id, uuid, "profileId" FROM "RotaryClubCard" WHERE id = $1', [String(cardId)])).rows[0];
        if (!existing) throw new ClubReadError(404, 'Ese club ya no está en el directorio.');
        if (existing.uuid && existing.uuid.toLowerCase() !== normUuid) {
            throw new ClubReadError(409, 'Ese club ya tiene vinculado otro enlace distinto de My Rotary.');
        }
        await db.query(
            `UPDATE "RotaryClubCard" SET uuid = COALESCE(uuid, $2), "updatedAt" = NOW() WHERE id = $1`,
            [existing.id, normUuid],
        );
        await db.query(
            `INSERT INTO "ClubCatalogChange" ("clubProfileId", action, changes, reason, "actorId", "actorName")
             VALUES ($1, 'my_rotary_link', $2::jsonb, $3, $4, $5)`,
            [
                existing.profileId,
                JSON.stringify([{ field: 'url', label: 'Enlace My Rotary', from: '', to: myRotaryUrl(normUuid) }]),
                'Enlace vinculado desde el extractor de búsquedas de My Rotary',
                actorOf(req).id,
                actorOf(req).name,
            ],
        );
        return res.json({ ok: true, linked: true, cardId: existing.id, uuid: normUuid, url: myRotaryUrl(normUuid) });
    }

    // Club existente en catálogo maestro o nuevo: lee ficha oficial y guarda preservando locked.
    const fresh = await readFromMyRotary(normUuid);
    const saved = await saveCard({ data: fresh, read: fresh, uuid: normUuid, source: 'link', actor: actorOf(req) });
    res.json({ ok: true, linked: true, created: saved.created, card: saved.card, url: myRotaryUrl(normUuid) });
});

/** Guarda una ejecución de búsqueda en el historial. */
export const createSearchHistory = wrap(async (req, res) => {
    const run = await saveSearchRun(req.body || {}, actorOf(req));
    res.status(201).json({ run });
});

/** Lista el historial de búsquedas realizadas. */
export const listSearchHistory = wrap(async (req, res) => {
    const runs = await listSearchRuns({ limit: req.query?.limit });
    res.json({ runs });
});

/** Recupera una búsqueda del historial y actualiza el estado de coincidencia contra el CRM actual. */
export const getSearchHistoryDetail = wrap(async (req, res) => {
    const run = await getSearchRun(req.params.runId);
    const [cards, catalog] = await Promise.all([listCards(), allCatalogRows()]);
    const matched = matchSearchItemsAgainstCrm(run.items, cards, catalog);
    res.json({
        run: {
            ...run,
            items: matched.items,
            newClubsCount: matched.newCount,
            existingClubsCount: matched.existingCount,
        },
    });
});

/** Actualiza el nombre/etiqueta o marca como listado guardado una búsqueda del historial. */
export const updateSearchHistory = wrap(async (req, res) => {
    const b = req.body || {};
    const run = await updateSearchRun(req.params.runId, { label: b.label, saved: b.saved });
    res.json({ run });
});

/** Elimina una entrada del historial de búsquedas. */
export const removeSearchHistory = wrap(async (req, res) => {
    res.json(await deleteSearchRun(req.params.runId));
});
