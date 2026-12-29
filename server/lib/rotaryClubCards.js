// ════════════════════════════════════════════════════════════════════
// Fichas de My Rotary: la base, los contactos y las listas — v4.1486
//
// El CLUB sigue viviendo una sola vez en el Catálogo Maestro
// ("DistrictClubProfile"). "RotaryClubCard" es LATERAL: la ficha de My Rotary
// de ese club, qué se corrigió a mano y cuándo se verificó. Un club que no
// estaba en el catálogo entra como `externo`: no se ofrece en ningún formulario
// ni sale en el Directorio público.
//
// El historial es la bitácora del catálogo ("ClubCatalogChange"), con las
// acciones `my_rotary_import`, `my_rotary_update`, `my_rotary_edit` y
// `my_rotary_remove`.
// ════════════════════════════════════════════════════════════════════
import crypto from 'node:crypto';
import db from './db.js';
import { ensureClubCatalogSchema, createClub, updateClub, allCatalogRows, invalidateClubCatalog } from './clubCatalog.js';
import { deriveOfficialName, namesOf, coreName } from './clubCatalogSpec.js';
import { parseMeta } from './emailContactsSpec.js';
import { ensurePhoneOptional } from './contactPhoneOptional.js';
import { CARD_FIELDS, coordsOf, diffCards, isClubUuid, matchesFilter, myRotaryUrl, periodOf, shapeCard } from './rotaryClubCardSpec.js';
import { ClubReadError, normalizeClubPhone } from './rotaryClubReader.js';

const ALL = { all: true };
const KEYS = CARD_FIELDS.map(f => f.key);
let _ready = null;

export const ensureRotaryClubCardSchema = () => {
    if (!_ready) {
        _ready = (async () => {
            await ensureClubCatalogSchema();
            await db.query(`CREATE TABLE IF NOT EXISTS "RotaryClubCard" (
                id TEXT PRIMARY KEY,
                "profileId" TEXT NOT NULL UNIQUE,
                uuid TEXT UNIQUE,
                data JSONB NOT NULL,
                locked JSONB NOT NULL DEFAULT '[]'::jsonb,
                contacts JSONB NOT NULL DEFAULT '{}'::jsonb,
                source TEXT NOT NULL,
                "verifiedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                "verifiedPeriod" TEXT NOT NULL,
                "createdBy" TEXT,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`);
        })().catch((e) => { _ready = null; throw e; });
    }
    return _ready;
};

const toCard = (r) => ({
    id: r.id, profileId: r.profileId, uuid: r.uuid, url: myRotaryUrl(r.uuid), data: r.data, locked: r.locked || [], source: r.source,
    verifiedAt: r.verifiedAt, verifiedPeriod: r.verifiedPeriod, needsCheck: r.verifiedPeriod !== periodOf(), external: r.catalogStatus === 'externo',
    coords: coordsOf(r.data),
});
const SELECT = `SELECT c.*, p."catalogStatus" FROM "RotaryClubCard" c LEFT JOIN "DistrictClubProfile" p ON p.id = c."profileId"`;

export const listCards = async () => {
    await ensureRotaryClubCardSchema();
    return (await db.query(`${SELECT} ORDER BY c.data->>'name'`)).rows.map(toCard);
};
const rowBy = async (column, value) => {
    await ensureRotaryClubCardSchema();
    return (await db.query(`${SELECT} WHERE c."${column}" = $1`, [value])).rows[0] || null;
};
const mustCard = async (id) => {
    const r = await rowBy('id', String(id || ''));
    if (!r) throw new ClubReadError(404, 'Ese club ya no está en la lista de clubes.');
    return toCard(r);
};

export const cardHistory = async (id) => {
    const card = await mustCard(id);
    const { rows } = await db.query(
        `SELECT action, changes, reason, "actorName", "createdAt" FROM "ClubCatalogChange"
          WHERE "clubProfileId" = $1 AND action LIKE 'my_rotary_%' ORDER BY "createdAt" DESC LIMIT 60`, [card.profileId]);
    return { card, history: rows.map(h => ({ ...h, period: periodOf(h.createdAt) })) };
};

const log = (profileId, action, changes, actor, reason = null) => db.query(
    `INSERT INTO "ClubCatalogChange" ("clubProfileId", action, changes, reason, "actorId", "actorName") VALUES ($1,$2,$3::jsonb,$4,$5,$6)`,
    [profileId, action, JSON.stringify(changes), reason, actor?.id || null, actor?.name || null]);

/** La ficha del catálogo que YA es este club: por nº de club o por nombre dentro de su distrito. */
const catalogMatch = async (data) => {
    const org = ['rotaract', 'interact'].includes(data.type) ? data.type : 'rotary';
    const rows = (await allCatalogRows()).filter(r => !r.mergedIntoId);
    return rows.find(r => data.clubNumber && r.rotaryInternationalId === data.clubNumber)
        || rows.find(r => Number(r.districtNumber) === data.district && (r.organizationType || 'rotary') === org
            // Dos números de club distintos nunca son el mismo club.
            && !(data.clubNumber && r.rotaryInternationalId) && namesOf(r).includes(coreName(data.name)))
        || null;
};

/** Si ya la tenemos, su tarjeta: sirve para que la vista previa diga «ya está». */
export const findCardFor = async ({ uuid, data }) => {
    const byUuid = uuid ? await rowBy('uuid', uuid) : null;
    if (byUuid) return toCard(byUuid);
    const profile = data?.name && data?.district ? await catalogMatch(data) : null;
    const r = profile ? await rowBy('profileId', profile.id) : null;
    return r ? toCard(r) : null;
};

const clean = (raw) => {
    const data = shapeCard(raw);
    data.phone = normalizeClubPhone(data.phone, data.country);
    return data;
};
const requireBasics = (data) => {
    if (!data.name) throw new ClubReadError(400, 'Falta el nombre del club.');
    if (!data.district) throw new ClubReadError(400, 'Falta el distrito del club (cuatro dígitos).');
    if (!data.country) throw new ClubReadError(400, 'Falta el país del club.');
};
const profileFields = (data) => ({
    officialName: deriveOfficialName(data.name, data.type), shortName: data.name, organizationType: ['rotaract', 'interact'].includes(data.type) ? data.type : 'rotary',
    districtNumber: data.district, city: data.city, state: data.state, country: data.country, contactEmail: data.email, websiteUrl: data.website, rotaryInternationalId: data.clubNumber,
});

/** Un externo refleja su ficha; un club propio del catálogo NO se toca: manda lo que el Distrito escribió. */
const syncProfile = async (card, data, actor) => {
    if (!card.external) return;
    await updateClub(card.profileId, { ...profileFields(data), reason: 'Actualizado desde su ficha de My Rotary' }, { scope: ALL, actor })
        .catch(e => console.warn('[my-rotary] el catálogo no se actualizó:', e?.message));
};

const writeCard = async (card, { data, locked, verified, source, uuid }) => {
    await db.query(
        `UPDATE "RotaryClubCard" SET data = $2::jsonb, locked = $3::jsonb, source = COALESCE($4, source), uuid = COALESCE(uuid, $5),
                "verifiedAt" = CASE WHEN $6 THEN NOW() ELSE "verifiedAt" END, "verifiedPeriod" = CASE WHEN $6 THEN $7 ELSE "verifiedPeriod" END, "updatedAt" = NOW()
          WHERE id = $1`,
        [card.id, JSON.stringify(data), JSON.stringify(locked), source || null, isClubUuid(uuid) ? uuid : null, !!verified, periodOf()]);
    return mustCard(card.id);
};

/**
 * Guarda lo que la persona revisó. `read` es lo que decía la fuente: lo que
 * ella cambió respecto de eso queda «corregido a mano» y no se pisa después.
 */
export const saveCard = async ({ data: rawData, read, uuid = null, source = 'link', actor }) => {
    await ensureRotaryClubCardSchema();
    const data = clean(rawData);
    requireBasics(data);
    const id = isClubUuid(uuid) ? String(uuid).toLowerCase() : null;
    const locked = read ? diffCards(clean(read), data).map(c => c.field) : [];
    const existing = await findCardFor({ uuid: id, data });
    if (existing) {
        // Se conserva lo corregido a mano antes (si no se volvió a tocar ahora) y
        // lo que una captura no muestra.
        const keep = KEYS.filter(k => (existing.locked.includes(k) && !locked.includes(k)) || (source === 'capture' && (!data[k] || data[k].length === 0)));
        const merged = { ...data, ...Object.fromEntries(keep.map(k => [k, existing.data[k]])) };
        const changes = diffCards(existing.data, merged);
        const card = await writeCard(existing, { data: merged, locked: [...new Set([...existing.locked, ...locked])], verified: true, source, uuid: id });
        if (changes.length) { await log(card.profileId, 'my_rotary_update', changes, actor); await syncProfile(card, merged, actor); }
        return { card, created: false };
    }
    let profile = await catalogMatch(data);
    if (!profile) {
        profile = await createClub({ ...profileFields(data), catalogStatus: 'externo', reason: 'Importado de My Rotary para las listas del CRM' }, { scope: ALL, actor, source: 'my_rotary' });
    } else if (profile.catalogSource === 'my_rotary' && profile.status === 'archived') {
        await db.query(`UPDATE "DistrictClubProfile" SET status = 'draft', "catalogStatus" = 'externo', "updatedAt" = NOW() WHERE id = $1`, [profile.id]);
        await invalidateClubCatalog();
    } else if (!profile.rotaryInternationalId && data.clubNumber) {
        await db.query(`UPDATE "DistrictClubProfile" SET "rotaryInternationalId" = $2 WHERE id = $1`, [profile.id, data.clubNumber]);
    }
    const { rows } = await db.query(
        `INSERT INTO "RotaryClubCard" (id, "profileId", uuid, data, locked, source, "verifiedPeriod", "createdBy")
         VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
        [crypto.randomUUID(), profile.id, id, JSON.stringify(data), JSON.stringify(locked), source, periodOf(), actor?.name || null]);
    if (!rows[0]) throw new ClubReadError(409, 'Ese club se acaba de agregar. Actualiza la página.');
    await log(profile.id, 'my_rotary_import', diffCards({}, data), actor);
    return { card: await mustCard(rows[0].id), created: true };
};

/** Compara lo guardado con una lectura nueva. Sin diferencias, la ficha queda verificada en este período. */
export const compareCard = async (id, fresh, { partial = false } = {}) => {
    const card = await mustCard(id);
    const next = clean(fresh);
    if (card.data.clubNumber && next.clubNumber && card.data.clubNumber !== next.clubNumber) {
        throw new ClubReadError(409, `Esa ficha es de otro club: «${next.name}» (nº ${next.clubNumber}).`);
    }
    const changes = diffCards(card.data, next, { locked: card.locked, partial });
    // Lo corregido a mano seguirá distinto siempre: eso no deja la ficha «por verificar».
    const pending = changes.filter(c => !c.locked);
    const saved = pending.length ? card : await writeCard(card, { data: card.data, locked: card.locked, verified: true });
    return { card: saved, fresh: next, changes };
};

/** Aplica los campos que la persona aprobó. Aprobar uno corregido a mano lo devuelve a My Rotary. */
export const applyCard = async (id, { fields = [], fresh, uuid = null, source = 'link', actor }) => {
    const card = await mustCard(id);
    const next = clean(fresh);
    if (card.data.clubNumber && next.clubNumber && card.data.clubNumber !== next.clubNumber) throw new ClubReadError(409, 'Esa ficha es de otro club.');
    const chosen = KEYS.filter(k => fields.includes(k));
    const data = { ...card.data, ...Object.fromEntries(chosen.map(k => [k, next[k]])) };
    requireBasics(data);
    const changes = diffCards(card.data, data);
    const saved = await writeCard(card, { data, locked: card.locked.filter(k => !chosen.includes(k)), verified: true, source, uuid });
    if (changes.length) { await log(card.profileId, 'my_rotary_update', changes, actor); await syncProfile(saved, data, actor); }
    return { card: saved, applied: changes.length };
};

export const editCard = async (id, rawData, actor) => {
    const card = await mustCard(id);
    const data = clean({ ...card.data, ...rawData });
    requireBasics(data);
    const changes = diffCards(card.data, data);
    if (!changes.length) return card;
    const saved = await writeCard(card, { data, locked: [...new Set([...card.locked, ...changes.map(c => c.field)])], verified: false });
    await log(card.profileId, 'my_rotary_edit', changes, actor);
    await syncProfile(saved, data, actor);
    return saved;
};

/** Sale de la lista de clubes. El catálogo no borra: un externo queda archivado. */
export const removeCard = async (id, actor) => {
    const card = await mustCard(id);
    await db.query('DELETE FROM "RotaryClubCard" WHERE id = $1', [card.id]);
    if (card.external) {
        await db.query(`UPDATE "DistrictClubProfile" SET status = 'archived', "catalogStatus" = 'inactivo', "updatedAt" = NOW() WHERE id = $1 AND "catalogStatus" = 'externo'`, [card.profileId]);
        await invalidateClubCatalog();
    }
    await log(card.profileId, 'my_rotary_remove', [], actor);
};

// ─── De clubes a contactos del CRM ───────────────────────────────────
const digits = (v) => String(v || '').replace(/\D/g, '');
const e164 = (v) => (/^\+\d{8,15}$/.test(String(v || '')) ? v : null);

export const clubsForFilter = async (filter) => {
    const cards = (await listCards()).filter(c => c.data.status === 'active' && matchesFilter(c.data, filter));
    const reachable = cards.filter(c => c.data.email || e164(c.data.phone));
    return {
        cards: reachable,
        stats: {
            clubs: cards.length, people: reachable.length, withEmail: reachable.filter(c => c.data.email).length,
            withWhatsapp: reachable.filter(c => e164(c.data.phone)).length, unreachable: cards.length - reachable.length,
        },
    };
};

/**
 * El contacto de cada club en el CRM de un sitio. El que creó la ficha
 * (`metadata.rotaryCardId`) se mantiene al día con ella; el que ya existía —una
 * persona con ese mismo correo o teléfono— se reutiliza SIN cambiarle nada.
 */
export const contactIdsForCards = async (client, clubId, cards) => {
    if (cards.some(c => !e164(c.data.phone))) await ensurePhoneOptional();
    const ids = [];
    for (const card of cards) {
        const d = card.data;
        const phone = e164(d.phone);
        const name = deriveOfficialName(d.name, d.type);
        const known = (await client.query('SELECT contacts FROM "RotaryClubCard" WHERE id = $1 FOR UPDATE', [card.id])).rows[0];
        if (!known) continue;
        const linked = known.contacts?.[clubId]
            ? (await client.query('SELECT id, email, phone, metadata FROM "WhatsAppContact" WHERE id = $1 AND "clubId" = $2', [known.contacts[clubId], clubId])).rows[0] : null;
        const own = linked && parseMeta(linked.metadata).rotaryCardId === card.id;
        let id = null;
        if (own) {
            const taken = phone && (await client.query('SELECT 1 FROM "WhatsAppContact" WHERE "clubId" = $1 AND phone = $2 AND id <> $3', [clubId, phone, linked.id])).rows[0];
            await client.query(
                `UPDATE "WhatsAppContact" SET name = $2, company = $2, email = $3, phone = $4, website = $5, city = $6, district = $7, country = $8, "updatedAt" = NOW()
                  WHERE id = $1 AND (name, coalesce(email,''), coalesce(phone,''), coalesce(website,''), coalesce(city,''), coalesce(district,''), coalesce(country,''))
                        IS DISTINCT FROM ($2, coalesce($3,''), coalesce($4,''), coalesce($5,''), coalesce($6,''), coalesce($7,''), coalesce($8,''))`,
                [linked.id, name, d.email || null, taken ? null : phone, d.website || null, d.city || null, String(d.district), d.country || null]);
            id = linked.id;
        } else {
            const same = (await client.query(
                `SELECT id FROM "WhatsAppContact" WHERE "clubId" = $1
                    AND (($2 <> '' AND regexp_replace(coalesce(phone,''), '[^0-9]', '', 'g') = $2) OR ($3 <> '' AND lower(trim(email)) = $3))
                  ORDER BY ("archivedAt" IS NULL) DESC, (regexp_replace(coalesce(phone,''), '[^0-9]', '', 'g') = $2) DESC, "createdAt" ASC LIMIT 1`,
                [clubId, digits(phone), d.email || ''])).rows[0];
            id = same?.id || null;
        }
        if (!id) {
            id = (await client.query(
                `INSERT INTO "WhatsAppContact" (id, "clubId", name, company, email, phone, website, city, district, country, tags, source, status, metadata, "createdAt", "updatedAt")
                 VALUES ($1,$2,$3,$3,$4,$5,$6,$7,$8,$9,'{}','my_rotary','subscribed',$10,NOW(),NOW()) RETURNING id`,
                [crypto.randomUUID(), clubId, name, d.email || null, phone, d.website || null, d.city || null, String(d.district), d.country || null, JSON.stringify({ rotaryCardId: card.id })])).rows[0].id;
        }
        if (known.contacts?.[clubId] !== id) {
            await client.query('UPDATE "RotaryClubCard" SET contacts = contacts || $2::jsonb WHERE id = $1', [card.id, JSON.stringify({ [clubId]: id })]);
        }
        ids.push(id);
    }
    return [...new Set(ids)];
};
