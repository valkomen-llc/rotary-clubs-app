// ════════════════════════════════════════════════════════════════════
// Listas inteligentes del CRM (v4.1485)
//
// Una lista inteligente es una lista NORMAL del CRM («WhatsAppContactList»)
// cuyos miembros los decide el sistema: aquí, los encargados de los proyectos
// de una edición de la Feria que todavía deben el video (o la presentación).
// Cuando el club lo sube, su encargado sale solo.
//
// Los miembros se ESCRIBEN en «WhatsAppListMember», así que campañas de
// WhatsApp y correo, exportaciones y audiencias la usan sin saber que es
// inteligente. La regla vive en `metadata.smart`: sin tablas ni columnas nuevas.
//
// ⚠️ Quién debe el video lo dice el MISMO motor de «Seguimiento de
// presentaciones y videos» (`projectDeliveryOf`): esta lista y esa tarjeta
// cuentan lo mismo.
// ⚠️ Ante una lectura fallida NO se toca la lista. Una lectura parcial haría
// ver como pendientes a quienes ya entregaron, y se les escribiría.
// ⚠️ Salir de la lista no borra el contacto, y entrar no lo reactiva: quien
// pidió no recibir mensajes sigue sin recibirlos.
// ════════════════════════════════════════════════════════════════════
import crypto from 'node:crypto';
import db from './db.js';
import { projectContactOf } from './projectContact.js';
import { isActiveForDelivery, projectDeliveryOf } from './projectDeliveryTracking.js';
import { loadSources, loadTracking } from './projectDocumentTrackingStore.js';
import { ensurePhoneOptional } from './contactPhoneOptional.js';
import { parseMeta } from './emailContactsSpec.js';
import { clubsForFilter, contactIdsForCards } from './rotaryClubCards.js';
import { describeFilter, isEmptyFilter, shapeFilter } from './rotaryClubCardSpec.js';

export const SMART_KIND = 'fair_pending';
// v4.1486 — Clubes de My Rotary por ubicación, distrito, idioma o tipo.
export const CLUBS_KIND = 'rotary_clubs';

export const SMART_CRITERIA = [
    { key: 'video', label: 'No han subido el video', short: 'Video pendiente', test: (d) => d.video.state === 'pending' },
    { key: 'presentation', label: 'No han subido la presentación', short: 'Presentación pendiente', test: (d) => d.presentation.state === 'pending' },
    { key: 'any', label: 'Les falta el video o la presentación', short: 'Video o presentación pendiente', test: (d) => d.video.state === 'pending' || d.presentation.state === 'pending' },
];
const criterionOf = (key) => SMART_CRITERIA.find(c => c.key === key) || null;

export const smartRuleOf = (metadata) => {
    const s = parseMeta(metadata).smart;
    if (s?.kind === CLUBS_KIND) return isEmptyFilter(shapeFilter(s.filter)) ? null : s;
    return s && s.kind === SMART_KIND && s.eventId && criterionOf(s.criterion) ? s : null;
};

/** Lo que la pantalla necesita saber de la regla, o `null` si la lista es fija. */
export const smartSummary = (metadata) => {
    const s = smartRuleOf(metadata);
    if (!s) return null;
    if (s.kind === CLUBS_KIND) {
        return {
            kind: s.kind, filter: s.filter, criterionLabel: `Clubes · ${describeFilter(s.filter)}`, eventTitle: null,
            syncedAt: s.syncedAt || null, stats: s.stats || null, lastChange: s.lastChange || null, error: s.error || null,
        };
    }
    return {
        kind: s.kind, criterion: s.criterion, criterionLabel: criterionOf(s.criterion).short, eventId: s.eventId, eventTitle: s.eventTitle || null,
        syncedAt: s.syncedAt || null, stats: s.stats || null, lastChange: s.lastChange || null, error: s.error || null,
    };
};

export class SmartListError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

/**
 * Agrupa por PERSONA los proyectos pendientes. Quien lleva dos proyectos es un
 * solo contacto y sale cuando los dos cumplen. Puro: sin base ni red.
 */
export const pendingPeople = (rows, tracking, criterionKey) => {
    const crit = criterionOf(criterionKey);
    if (!crit) throw new SmartListError(400, 'Elige qué debe faltar para estar en la lista.');
    const people = [];
    const byKey = new Map();
    const unreachable = [];
    let projects = 0;
    for (const row of rows) {
        const t = tracking.get(row.id);
        if (!isActiveForDelivery(row) || !t || !crit.test(projectDeliveryOf(t))) continue;
        projects += 1;
        const c = projectContactOf(row);
        const email = c.email ? c.email.toLowerCase() : null;
        const project = { publicRef: row.publicRef || null, projectName: row.projectName || '(sin nombre)', clubName: row.clubName || null };
        const name = [row.firstName, row.lastName].map(v => String(v || '').trim()).filter(Boolean).join(' ');
        if (!c.whatsapp && !email) { unreachable.push({ name: name || null, phoneRaw: c.phoneRaw, ...project }); continue; }
        // Con teléfono, la persona ES su teléfono; el correo sólo decide si no hay.
        const key = c.whatsapp ? `t:${c.whatsapp}` : `e:${email}`;
        let p = byKey.get(key);
        if (!p) {
            p = {
                name: name || email || `+${c.whatsapp}`, firstName: String(row.firstName || '').trim(), lastName: String(row.lastName || '').trim(),
                phone: c.whatsapp, phoneRaw: c.phoneRaw, email, clubName: row.clubName || null, district: row.district || null, projects: [],
            };
            byKey.set(key, p);
            people.push(p);
        }
        if (!p.email && email) p.email = email;
        p.projects.push(project);
    }
    // El mismo encargado con teléfono en un proyecto y sólo correo en otro.
    const withPhone = new Map(people.filter(p => p.phone && p.email).map(p => [p.email, p]));
    const merged = people.filter((p) => {
        const twin = !p.phone && withPhone.get(p.email);
        if (twin) twin.projects.push(...p.projects);
        return !twin;
    });
    return {
        people: merged,
        unreachable,
        stats: { projects, people: merged.length, withWhatsapp: merged.filter(p => p.phone).length, unreachable: unreachable.length },
    };
};

/** Los encargados pendientes de una edición, leídos ahora. Lanza si algo no se pudo leer. */
export const loadPending = async (eventId, criterion) => {
    if (!criterionOf(criterion)) throw new SmartListError(400, 'Elige qué debe faltar para estar en la lista.');
    const { readConfigForSubmission } = await import('../controllers/projectFairController.js');
    const cfg = await readConfigForSubmission(eventId);
    const known = await db.query('SELECT 1 FROM "ProjectFairConfig" WHERE "eventId" = $1 LIMIT 1', [eventId]);
    if (!known.rows[0]) throw new SmartListError(404, 'Esa edición de la Feria de Proyectos ya no existe.');
    const { rows } = await db.query('SELECT * FROM "ProjectFairSubmission" WHERE "eventId" = $1 ORDER BY "createdAt" ASC', [eventId]);
    const active = rows.filter(isActiveForDelivery);
    const sources = await loadSources(active.map(r => r.id), { strict: true });
    return pendingPeople(active, await loadTracking(active, cfg, { sources }), criterion);
};

const digits = (v) => String(v || '').replace(/\D/g, '');
/** Las formas en que un mismo celular colombiano pudo quedar escrito en el CRM. */
const phoneForms = (e164) => (e164.length === 12 && e164.startsWith('57') ? [e164, e164.slice(2)] : [e164]);

const contactIdsFor = async (client, clubId, people) => {
    const phones = people.filter(p => p.phone).flatMap(p => phoneForms(p.phone));
    const emails = people.map(p => p.email).filter(Boolean);
    const { rows } = await client.query(
        `SELECT id, phone, lower(trim(email)) AS email FROM "WhatsAppContact"
          WHERE "clubId" = $1 AND (regexp_replace(coalesce(phone,''), '[^0-9]', '', 'g') = ANY($2::text[]) OR lower(trim(email)) = ANY($3::text[]))
          ORDER BY ("archivedAt" IS NULL) DESC, "createdAt" ASC`,
        [clubId, phones, emails]);
    const byPhone = new Map();
    const byEmail = new Map();
    for (const r of rows) {
        const d = digits(r.phone);
        if (d && !byPhone.has(d)) byPhone.set(d, r);
        // Por correo sólo vale quien no tiene OTRO teléfono: con teléfono
        // distinto, el número que hay que usar es el que dio en la Feria.
        if (r.email && !byEmail.has(r.email)) byEmail.set(r.email, r);
    }
    const ids = [];
    for (const p of people) {
        let hit = p.phone ? phoneForms(p.phone).map(f => byPhone.get(f)).find(Boolean) : null;
        if (!hit && p.email) {
            const e = byEmail.get(p.email);
            if (e && (!p.phone || !digits(e.phone))) hit = e;
        }
        if (hit) {
            // Sólo se completa lo vacío: el nombre y los datos del CRM no se pisan.
            if ((!hit.email && p.email) || (!digits(hit.phone) && p.phone)) {
                await client.query(
                    `UPDATE "WhatsAppContact" SET email = COALESCE(NULLIF(trim(email), ''), $2), phone = COALESCE(NULLIF(trim(phone), ''), $3), "updatedAt" = NOW() WHERE id = $1`,
                    [hit.id, p.email, p.phone ? `+${p.phone}` : null]);
            }
            ids.push(hit.id);
            continue;
        }
        const ins = await client.query(
            `INSERT INTO "WhatsAppContact" (id, "clubId", name, "lastName", email, phone, company, district, tags, source, status, metadata, "createdAt", "updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'project_fair','subscribed',$10,NOW(),NOW())
             ON CONFLICT (phone, "clubId") DO UPDATE SET "updatedAt" = NOW() RETURNING id`,
            [crypto.randomUUID(), clubId, p.firstName || p.name, p.firstName ? (p.lastName || null) : null, p.email, p.phone ? `+${p.phone}` : null, p.clubName, p.district ? String(p.district) : null, [], '{}']);
        ids.push(ins.rows[0].id);
    }
    return [...new Set(ids)];
};

/** Deja los miembros de UNA lista igual a la regla. En una transacción, con la fila bloqueada. */
const applySync = async (listId, pending) => {
    if (pending.people?.some(p => !p.phone)) await ensurePhoneOptional();
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const list = (await client.query('SELECT id, "clubId", metadata FROM "WhatsAppContactList" WHERE id = $1 FOR UPDATE', [listId])).rows[0];
        const rule = list && smartRuleOf(list.metadata);
        if (!rule) { await client.query('ROLLBACK'); return null; }
        const ids = pending.cards ? await contactIdsForCards(client, list.clubId, pending.cards) : await contactIdsFor(client, list.clubId, pending.people);
        const out = await client.query('DELETE FROM "WhatsAppListMember" WHERE "listId" = $1 AND NOT ("contactId" = ANY($2::text[]))', [listId, ids]);
        const inn = await client.query(
            `INSERT INTO "WhatsAppListMember" (id, "listId", "contactId", "addedAt")
             SELECT gen_random_uuid()::text, $1, x, NOW() FROM unnest($2::text[]) AS x
              WHERE NOT EXISTS (SELECT 1 FROM "WhatsAppListMember" m WHERE m."listId" = $1 AND m."contactId" = x)`, [listId, ids]);
        const now = new Date().toISOString();
        const smart = { ...rule, syncedAt: now, error: null, stats: pending.stats };
        // La carga inicial no es un cambio: lo que interesa es quién entró o salió después.
        if (rule.syncedAt && (out.rowCount || inn.rowCount)) smart.lastChange = { at: now, added: inn.rowCount, removed: out.rowCount };
        await client.query('UPDATE "WhatsAppContactList" SET metadata = $2 WHERE id = $1', [listId, JSON.stringify({ ...parseMeta(list.metadata), smart })]);
        await client.query('COMMIT');
        return { added: inn.rowCount, removed: out.rowCount, members: ids.length };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
};

/**
 * Pone al día las listas inteligentes indicadas (las demás se ignoran).
 *
 * - `maxAgeMs`: no repite lo actualizado hace menos de ese tiempo.
 * - `strict`: al ENVIAR. Si no se pudo actualizar, lanza: es preferible no
 *   enviar que escribirle a quien ya entregó.
 */
export const refreshSmartLists = async ({ listIds = null, clubId = null, maxAgeMs = 0, strict = false } = {}) => {
    const done = { checked: 0, updated: 0, failed: 0 };
    let rows;
    try {
        const where = [`(metadata LIKE '%"${SMART_KIND}"%' OR metadata LIKE '%"${CLUBS_KIND}"%')`];
        const params = [];
        if (listIds) {
            const ids = listIds.map(String).filter(Boolean);
            if (!ids.length) return done;
            params.push(ids); where.push(`id::text = ANY($${params.length}::text[])`);
        }
        if (clubId) { params.push(clubId); where.push(`("clubId" = $${params.length} OR $${params.length} = ANY("siteIds"))`); }
        rows = (await db.query(`SELECT id, name, metadata FROM "WhatsAppContactList" WHERE ${where.join(' AND ')}`, params)).rows;
    } catch (err) {
        if (strict) throw err;
        console.warn('[smart-lists] no pude leer las listas:', err?.message);
        return done;
    }
    const cache = new Map();
    for (const l of rows) {
        const rule = smartRuleOf(l.metadata);
        if (!rule) continue;
        done.checked += 1;
        if (!rule.error && maxAgeMs && rule.syncedAt && Date.now() - new Date(rule.syncedAt).getTime() < maxAgeMs) continue;
        try {
            const clubs = rule.kind === CLUBS_KIND;
            const key = clubs ? JSON.stringify(rule.filter) : `${rule.eventId}|${rule.criterion}`;
            if (!cache.has(key)) cache.set(key, clubs ? await clubsForFilter(rule.filter) : await loadPending(rule.eventId, rule.criterion));
            await applySync(l.id, cache.get(key));
            done.updated += 1;
        } catch (err) {
            done.failed += 1;
            console.error(`[smart-lists] «${l.name}» no se actualizó:`, err?.message);
            const message = err instanceof SmartListError ? err.message : rule.kind === CLUBS_KIND ? 'No se pudieron leer los clubes.' : 'No se pudo leer la Feria de Proyectos.';
            await db.query(
                `UPDATE "WhatsAppContactList" SET metadata = jsonb_set(metadata::jsonb, '{smart,error}', to_jsonb($2::text))::text WHERE id = $1`, [l.id, message]).catch(() => {});
            if (strict) throw new SmartListError(503, `No se pudo actualizar la lista inteligente «${l.name}», así que no se envió nada. Intenta de nuevo en un momento.`);
        }
    }
    return done;
};

/** La regla ya validada, lista para guardarse en `metadata`. */
export const buildSmartMetadata = async ({ kind, filter, eventId, criterion } = {}) => {
    if (kind === CLUBS_KIND) {
        const f = shapeFilter(filter);
        if (isEmptyFilter(f)) throw new SmartListError(400, 'Elige al menos un criterio: ubicación, distrito, idioma o tipo de club.');
        return JSON.stringify({ prefsHidden: true, smart: { kind: CLUBS_KIND, filter: f } });
    }
    const id = String(eventId || '').trim().slice(0, 60);
    if (!id) throw new SmartListError(400, 'Elige la edición de la Feria de Proyectos.');
    if (!criterionOf(criterion)) throw new SmartListError(400, 'Elige qué debe faltar para estar en la lista.');
    const { listEditions } = await import('../controllers/projectFairController.js');
    const ed = (await listEditions()).find(e => e.eventId === id);
    if (!ed) throw new SmartListError(404, 'Esa edición de la Feria de Proyectos ya no existe.');
    // Fuera del «centro de preferencias»: no es una suscripción que la persona elija.
    return JSON.stringify({ prefsHidden: true, smart: { kind: SMART_KIND, eventId: id, criterion, eventTitle: ed.title } });
};

export const smartOptions = async () => {
    const { listEditions } = await import('../controllers/projectFairController.js');
    const editions = (await listEditions()).filter(e => e.eventId);
    return {
        editions: editions.map(e => ({ eventId: e.eventId, title: e.title, startDate: e.startDate, location: e.location, submissions: e.submissions })),
        criteria: SMART_CRITERIA.map(({ key, label, short }) => ({ key, label, short })),
    };
};
