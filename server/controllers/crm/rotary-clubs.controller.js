// Clubes de My Rotary en el CRM (v4.1486). Sólo la administración de la
// plataforma: escribe en el Catálogo Maestro, que es de todos los sitios.
import { ClubReadError, readFromCapture, readFromMyRotary } from '../../lib/rotaryClubReader.js';
import { applyCard, cardHistory, compareCard, editCard, findCardFor, listCards, removeCard, saveCard } from '../../lib/rotaryClubCards.js';
import { diffCards, parseClubLinks, periodOf } from '../../lib/rotaryClubCardSpec.js';

const actorOf = (req) => ({ id: req.user?.id || null, name: req.user?.name || req.user?.email || null });

export const platformAdminOnly = (req, res, next) => (['administrator', 'superadmin'].includes(req.user?.role)
    ? next() : res.status(403).json({ error: 'Sólo la administración de la plataforma puede gestionar los clubes de otras ubicaciones.' }));

const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
        if (!e.status) console.error('[rotary-clubs]', e);
        res.status(e.status || 500).json({ error: e.status ? e.message : 'No se pudo completar. Intenta de nuevo.' });
    }
};

const preview = async ({ data, uuid, source }) => {
    const existing = await findCardFor({ uuid, data });
    return {
        data, uuid, source, existing: existing ? { id: existing.id, name: existing.data.name } : null,
        changes: existing ? diffCards(existing.data, data, { locked: existing.locked, partial: source === 'capture' }) : [],
    };
};

export const getRotaryClubs = wrap(async (req, res) => res.json({ clubs: await listCards(), period: periodOf() }));
export const getRotaryClub = wrap(async (req, res) => res.json(await cardHistory(req.params.id)));

export const readRotaryLink = wrap(async (req, res) => {
    const uuid = parseClubLinks(req.body?.link).uuids[0];
    if (!uuid) throw new ClubReadError(400, 'Ese enlace no es el de la ficha de un club en My Rotary.');
    res.json(await preview({ data: await readFromMyRotary(uuid), uuid, source: 'link' }));
});

export const readRotaryCapture = wrap(async (req, res) => {
    const r = await readFromCapture(req.body?.images, { userId: req.user?.id || null });
    res.json(await preview({ data: r.card, uuid: r.uuid, source: r.verified ? 'link' : 'capture' }));
});

export const saveRotaryClub = wrap(async (req, res) => {
    const b = req.body || {};
    const r = await saveCard({ data: b.data, read: b.read, uuid: b.uuid, source: b.source === 'capture' ? 'capture' : 'link', actor: actorOf(req) });
    res.status(r.created ? 201 : 200).json(r);
});

/** Lee de nuevo la ficha y dice qué cambió, sin aplicar nada. */
export const checkRotaryClub = wrap(async (req, res) => {
    const { card } = await cardHistory(req.params.id);
    if (req.body?.images) {
        const r = await readFromCapture(req.body.images, { userId: req.user?.id || null });
        return res.json({ ...(await compareCard(card.id, r.card, { partial: !r.verified })), source: r.verified ? 'link' : 'capture', uuid: r.uuid });
    }
    if (!card.uuid) throw new ClubReadError(409, 'Este club no tiene guardado su enlace de My Rotary. Agrégalo con «Agregar clubes» y se unirá a su ficha.');
    return res.json({ ...(await compareCard(card.id, await readFromMyRotary(card.uuid))), source: 'link', uuid: card.uuid });
});

export const applyRotaryClub = wrap(async (req, res) => {
    const b = req.body || {};
    res.json(await applyCard(req.params.id, { fields: Array.isArray(b.fields) ? b.fields : [], fresh: b.fresh, uuid: b.uuid, source: b.source === 'capture' ? 'capture' : 'link', actor: actorOf(req) }));
});

export const editRotaryClub = wrap(async (req, res) => res.json({ card: await editCard(req.params.id, req.body?.data || {}, actorOf(req)) }));
export const removeRotaryClub = wrap(async (req, res) => { await removeCard(req.params.id, actorOf(req)); res.json({ ok: true }); });
