// ════════════════════════════════════════════════════════════════════
// CONTACTOS Y LISTADOS del Marketing por Correo, por sitio (v4.1472.0)
//
// NO es otra base de contactos: son las MISMAS tablas del Directorio CRM
// (`WhatsAppContact`, `WhatsAppContactList`, `WhatsAppListMember`), que es de
// donde las campañas ya toman su audiencia. Lo que faltaba era poder
// administrarlas desde el módulo y con el aislamiento por sitio garantizado.
//
//   · El sitio sale de la SESIÓN (`resolveMarketingClubId`) y va en el WHERE
//     de cada consulta: un id ajeno responde 404 o no toca nada.
//   · Importar NUNCA vuelve a suscribir a quien se dio de baja.
//   · Borrar a alguien dado de baja, o con mensajes de WhatsApp, lo ARCHIVA:
//     borrarlo perdería la constancia de la baja o el historial.
// ════════════════════════════════════════════════════════════════════
import { randomUUID } from 'crypto';
import db from '../lib/db.js';
import { resolveMarketingClubId } from '../lib/emailMarketingTenant.js';
import {
    MAX_IMPORT_ROWS, TEXT_FIELDS, sendableSql, normalizeEmail, normalizeContactRow,
    mergeDuplicates, cleanListName, splitCell, parseMeta, isListPublic,
} from '../lib/emailContactsSpec.js';

console.log('[emailContactsController] v4.1472.0 — contactos y listados por sitio en Marketing por Correo');

class HttpError extends Error {
    constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

/** Resuelve el sitio, ejecuta y traduce los errores a una respuesta. */
const handler = (name, fn) => async (req, res) => {
    try {
        const clubId = await resolveMarketingClubId(req, ['POST', 'PUT', 'PATCH'].includes(req.method));
        if (!clubId) throw new HttpError(400, 'No se pudo determinar el sitio de tu sesión.');
        res.json(await fn(clubId, req));
    } catch (e) {
        if (e instanceof HttpError) return res.status(e.status).json({ error: e.message, ...e.extra });
        console.error(`[emailContacts] ${name}:`, e);
        res.status(500).json({ error: 'No se pudo completar la operación. Inténtalo de nuevo.' });
    }
};

const inTransaction = async (fn) => {
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const out = await fn(client);
        await client.query('COMMIT');
        return out;
    } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
    } finally { client.release(); }
};

// El teléfono es opcional desde v4.570, pero la tabla original se creó con
// NOT NULL. Se comprueba una vez por arranque; sólo altera si hace falta.
let _phoneReady = null;
const ensurePhoneOptional = () => {
    _phoneReady = _phoneReady || (async () => {
        const r = await db.query(`SELECT is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'WhatsAppContact' AND column_name = 'phone'`);
        if (r.rows[0]?.is_nullable === 'NO') await db.query(`ALTER TABLE "WhatsAppContact" ALTER COLUMN "phone" DROP NOT NULL`);
    })().catch((e) => { _phoneReady = null; throw e; });
    return _phoneReady;
};

const clubCountry = async (clubId) => (await db.query(`SELECT country FROM "Club" WHERE id = $1`, [clubId])).rows[0]?.country || 'Colombia';
const strings = (v, max = 5000) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x))].slice(0, max) : []);

// ─── Listados ─────────────────────────────────────────────────────────

const LISTS_SQL = `
    SELECT l.id, l.name, l.description, l.color, l.metadata, l."createdAt", (l."clubId" <> $1) AS "isLinked",
           COALESCE(m.total, 0)::int AS total, COALESCE(m.subscribed, 0)::int AS subscribed,
           (SELECT MAX(e."sentAt") FROM "EmailCampaign" e WHERE e."clubId" = $1 AND (l.id = ANY(e."listIds") OR e."listId" = l.id)) AS "lastCampaignAt"
      FROM "WhatsAppContactList" l
      LEFT JOIN (
            SELECT lm."listId", COUNT(*) FILTER (WHERE c."archivedAt" IS NULL) AS total, COUNT(*) FILTER (WHERE ${sendableSql('c')}) AS subscribed
              FROM "WhatsAppListMember" lm JOIN "WhatsAppContact" c ON c.id = lm."contactId"
             WHERE lm."listId" IN (SELECT id FROM "WhatsAppContactList" WHERE "clubId" = $1 OR $1 = ANY("siteIds"))
             GROUP BY lm."listId") m ON m."listId" = l.id
     WHERE (l."clubId" = $1 OR $1 = ANY(l."siteIds"))`;

const publicList = ({ metadata, ...l }) => ({ ...l, visibleInPreferences: isListPublic({ metadata }) });

export const getLists = handler('getLists', async (clubId) => {
    const r = await db.query(`${LISTS_SQL} ORDER BY lower(l.name)`, [clubId]);
    return { lists: r.rows.map(publicList) };
});

const assertFreeName = async (q, clubId, name, exceptId = '') => {
    const r = await q.query(`SELECT 1 FROM "WhatsAppContactList" WHERE "clubId" = $1 AND lower(trim(name)) = lower($2) AND id <> $3 LIMIT 1`, [clubId, name, exceptId]);
    if (r.rows.length) throw new HttpError(409, `Ya existe un listado llamado «${name}».`);
};

const insertList = async (q, clubId, { name, description = null, visible = false }) => {
    const id = randomUUID();
    await q.query(
        `INSERT INTO "WhatsAppContactList" (id, "clubId", name, description, color, tags, "siteIds", metadata, "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, '#3B82F6', '{}', '{}', $5, NOW(), NOW())`,
        [id, clubId, name, description, JSON.stringify({ prefsHidden: !visible })]
    );
    return id;
};

const oneList = async (clubId, id) => publicList((await db.query(`${LISTS_SQL} AND l.id = $2`, [clubId, id])).rows[0] || {});

export const createList = handler('createList', async (clubId, req) => {
    const name = cleanListName(req.body?.name);
    if (!name) throw new HttpError(400, 'Escribe el nombre del listado.');
    await assertFreeName(db, clubId, name);
    const id = await insertList(db, clubId, { name, description: String(req.body?.description || '').trim().slice(0, 500) || null, visible: req.body?.visibleInPreferences === true });
    return { list: await oneList(clubId, id) };
});

export const updateList = handler('updateList', async (clubId, req) => {
    const { id } = req.params;
    const cur = (await db.query(`SELECT metadata FROM "WhatsAppContactList" WHERE id = $1 AND "clubId" = $2`, [id, clubId])).rows[0];
    if (!cur) throw new HttpError(404, 'Listado no encontrado.');
    const name = cleanListName(req.body?.name);
    if (!name) throw new HttpError(400, 'Escribe el nombre del listado.');
    await assertFreeName(db, clubId, name, id);
    const meta = { ...parseMeta(cur.metadata), prefsHidden: req.body?.visibleInPreferences !== true };
    await db.query(
        `UPDATE "WhatsAppContactList" SET name = $3, description = $4, metadata = $5, "updatedAt" = NOW() WHERE id = $1 AND "clubId" = $2`,
        [id, clubId, name, String(req.body?.description || '').trim().slice(0, 500) || null, JSON.stringify(meta)]
    );
    return { list: await oneList(clubId, id) };
});

/** Elimina el listado; los contactos se conservan. */
export const deleteList = handler('deleteList', async (clubId, req) => {
    const { id } = req.params;
    return inTransaction(async (q) => {
        const own = await q.query(`SELECT id FROM "WhatsAppContactList" WHERE id = $1 AND "clubId" = $2 FOR UPDATE`, [id, clubId]);
        if (!own.rows.length) throw new HttpError(404, 'Listado no encontrado.');
        // Una campaña en espera se quedaría sin destinatarios sin que nadie lo note.
        const busy = await q.query(
            `SELECT name FROM "EmailCampaign" WHERE status IN ('scheduled','sending') AND ($1 = ANY("listIds") OR "listId" = $1)
             UNION ALL SELECT name FROM "WhatsAppCampaign" WHERE status IN ('scheduled','sending') AND ($1 = ANY("listIds") OR "listId" = $1) LIMIT 3`, [id]);
        if (busy.rows.length) throw new HttpError(409, `Este listado lo usa una campaña programada o en envío: ${busy.rows.map((x) => `«${x.name}»`).join(', ')}. Cancélala o cámbiale la audiencia antes de eliminarlo.`);
        await q.query(`UPDATE "WhatsAppCampaign" SET "listId" = NULL WHERE "listId" = $1`, [id]);
        const m = await q.query(`DELETE FROM "WhatsAppListMember" WHERE "listId" = $1`, [id]);
        await q.query(`DELETE FROM "WhatsAppContactList" WHERE id = $1 AND "clubId" = $2`, [id, clubId]);
        return { success: true, contactsKept: m.rowCount };
    });
});

/** Sólo listados PROPIOS del sitio: los vinculados por otro sitio son de lectura. */
const ownListIds = async (q, clubId, ids) => {
    const want = strings(ids, 200);
    if (!want.length) return [];
    const r = await q.query(`SELECT id FROM "WhatsAppContactList" WHERE "clubId" = $1 AND id = ANY($2::text[])`, [clubId, want]);
    if (r.rows.length !== want.length) throw new HttpError(404, 'Uno de los listados no existe o no pertenece a tu sitio.');
    return want;
};

const addMembers = async (q, listIds, contactIds) => {
    if (!listIds.length || !contactIds.length) return 0;
    const r = await q.query(
        `INSERT INTO "WhatsAppListMember" (id, "listId", "contactId", "addedAt")
         SELECT gen_random_uuid()::text, l, c, NOW() FROM unnest($1::text[]) l CROSS JOIN unnest($2::text[]) c
          WHERE NOT EXISTS (SELECT 1 FROM "WhatsAppListMember" m WHERE m."listId" = l AND m."contactId" = c)
         ON CONFLICT DO NOTHING`, [listIds, contactIds]);
    return r.rowCount;
};

// ─── Contactos ────────────────────────────────────────────────────────

const STATUS_SQL = {
    sendable: sendableSql('c'),
    unsubscribed: `(c."optedOutAt" IS NOT NULL OR c.status = 'unsubscribed')`,
    noemail: `trim(coalesce(c.email,'')) = ''`,
    unlisted: `NOT EXISTS (SELECT 1 FROM "WhatsAppListMember" m0 WHERE m0."contactId" = c.id)`,
};

const contactFilter = (clubId, { search, listId, status, tag } = {}) => {
    const params = [clubId];
    const where = [`c."clubId" = $1`, `c."archivedAt" IS NULL`];
    const add = (v) => { params.push(v); return `$${params.length}`; };
    if (typeof search === 'string' && search.trim()) {
        const p = add(`%${search.trim().slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`);
        where.push(`(concat_ws(' ', c.name, c."lastName") ILIKE ${p} OR c.email ILIKE ${p} OR c.phone ILIKE ${p} OR c.company ILIKE ${p})`);
    }
    if (typeof listId === 'string' && listId) where.push(`EXISTS (SELECT 1 FROM "WhatsAppListMember" m1 WHERE m1."contactId" = c.id AND m1."listId" = ${add(listId)})`);
    if (typeof tag === 'string' && tag) where.push(`${add(tag)} = ANY(c.tags)`);
    if (Object.hasOwn(STATUS_SQL, String(status))) where.push(STATUS_SQL[status]);
    return { where: where.join(' AND '), params };
};

const CONTACT_COLUMNS = `
    c.id, c.name, c."lastName", c.email, c.phone, c.title, c.company, c.city, c.country, c.tags, c.status, c.source,
    c."optedOutAt", c."createdAt", ${sendableSql('c')} AS sendable,
    COALESCE((SELECT json_agg(json_build_object('id', l.id, 'name', l.name) ORDER BY lower(l.name))
        FROM "WhatsAppListMember" m JOIN "WhatsAppContactList" l ON l.id = m."listId"
       WHERE m."contactId" = c.id AND (l."clubId" = $1 OR $1 = ANY(l."siteIds"))), '[]'::json) AS lists`;

const ORDER = {
    recent: `c."createdAt" DESC, c.id`,
    name: `lower(concat_ws(' ', nullif(c.name,''), c."lastName")), c.id`,
    email: `lower(c.email) NULLS LAST, c.id`,
};

export const getContacts = handler('getContacts', async (clubId, req) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const { where, params } = contactFilter(clubId, req.query);
    const order = Object.hasOwn(ORDER, String(req.query.sort)) ? ORDER[req.query.sort] : ORDER.recent;
    const [rows, count, summary] = await Promise.all([
        db.query(`SELECT ${CONTACT_COLUMNS} FROM "WhatsAppContact" c WHERE ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params),
        db.query(`SELECT COUNT(*)::int AS n FROM "WhatsAppContact" c WHERE ${where}`, params),
        db.query(
            `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ${STATUS_SQL.sendable})::int AS sendable,
                    COUNT(*) FILTER (WHERE ${STATUS_SQL.unsubscribed})::int AS unsubscribed, COUNT(*) FILTER (WHERE ${STATUS_SQL.noemail})::int AS noemail
               FROM "WhatsAppContact" c WHERE c."clubId" = $1 AND c."archivedAt" IS NULL`, [clubId]),
    ]);
    return { contacts: rows.rows, total: count.rows[0].n, page, limit, summary: summary.rows[0] };
});

/** Todo lo filtrado, para descargarlo. */
export const exportContacts = handler('exportContacts', async (clubId, req) => {
    const { where, params } = contactFilter(clubId, req.query);
    const r = await db.query(`SELECT ${CONTACT_COLUMNS} FROM "WhatsAppContact" c WHERE ${where} ORDER BY ${ORDER.name} LIMIT 50000`, params);
    return { contacts: r.rows };
});

const byEmail = async (q, clubId, email, exceptId = '') => (await q.query(
    `SELECT id, name, "lastName", "archivedAt" FROM "WhatsAppContact" WHERE "clubId" = $1 AND lower(trim(email)) = $2 AND id <> $3 ORDER BY ("archivedAt" IS NULL) DESC, "createdAt" LIMIT 1`,
    [clubId, email, exceptId])).rows[0];

const byPhone = async (q, clubId, phone, exceptId = '') => (await q.query(
    `SELECT id, name, "lastName", email FROM "WhatsAppContact" WHERE "clubId" = $1 AND regexp_replace(coalesce(phone,''), '\\D', '', 'g') = $2 AND id <> $3 LIMIT 1`,
    [clubId, phone.replace(/\D/g, ''), exceptId])).rows[0];

const readContactForm = async (clubId, body) => {
    const email = normalizeEmail(body?.email);
    if (!email) throw new HttpError(400, String(body?.email || '').trim() ? 'El correo no es válido.' : 'El correo electrónico es obligatorio.');
    const r = normalizeContactRow({ ...body, tags: Array.isArray(body?.tags) ? body.tags.join(';') : body?.tags }, { defaultCountry: await clubCountry(clubId) });
    if (r.phoneIgnored) throw new HttpError(400, 'El teléfono no es válido. Escríbelo con el indicativo del país (ej. +57 300 123 4567) o déjalo vacío.');
    return r.contact;
};

const fullName = (c) => [c.name, c.lastName].filter(Boolean).join(' ') || c.email || 'sin nombre';

const setOwnLists = async (q, clubId, contactId, listIds) => {
    const ids = await ownListIds(q, clubId, listIds);
    await q.query(
        `DELETE FROM "WhatsAppListMember" m USING "WhatsAppContactList" l WHERE m."listId" = l.id AND l."clubId" = $1 AND m."contactId" = $2 AND NOT (l.id = ANY($3::text[]))`,
        [clubId, contactId, ids]);
    await addMembers(q, ids, [contactId]);
};

const lockSite = (q, clubId) => q.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`email-contacts:${clubId}`]);

export const createContact = handler('createContact', async (clubId, req) => {
    await ensurePhoneOptional();
    const c = await readContactForm(clubId, req.body);
    return inTransaction(async (q) => {
        await lockSite(q, clubId);
        const dup = await byEmail(q, clubId, c.email);
        if (dup && !dup.archivedAt) throw new HttpError(409, `${fullName({ ...dup, email: c.email })} ya está en tus contactos con ese correo.`, { contactId: dup.id });
        const samePhone = c.phone ? await byPhone(q, clubId, c.phone, dup?.id) : null;
        if (samePhone) throw new HttpError(409, `Ese teléfono ya es de ${fullName(samePhone)}.`, { contactId: samePhone.id });
        const id = dup?.id || randomUUID();
        const vals = [id, clubId, c.name, c.lastName || null, c.email, c.phone || null, c.title || null, c.company || null, c.city || null, c.country || null, c.tags];
        // Un contacto archivado con ese correo se recupera, con su baja intacta.
        if (dup) await q.query(`UPDATE "WhatsAppContact" SET name=$3,"lastName"=$4,email=$5,phone=COALESCE($6,phone),title=$7,company=$8,city=$9,country=$10,tags=$11,"archivedAt"=NULL,"updatedAt"=NOW() WHERE id=$1 AND "clubId"=$2`, vals);
        else await q.query(
            `INSERT INTO "WhatsAppContact" (id,"clubId",name,"lastName",email,phone,title,company,city,country,tags,status,source,"createdAt","updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'subscribed','manual',NOW(),NOW())`, vals);
        await addMembers(q, await ownListIds(q, clubId, req.body?.listIds), [id]);
        return { id, restored: !!dup };
    });
});

export const updateContact = handler('updateContact', async (clubId, req) => {
    const { contactId } = req.params;
    await ensurePhoneOptional();
    const c = await readContactForm(clubId, req.body);
    return inTransaction(async (q) => {
        await lockSite(q, clubId);
        const cur = await q.query(`SELECT id FROM "WhatsAppContact" WHERE id = $1 AND "clubId" = $2`, [contactId, clubId]);
        if (!cur.rows.length) throw new HttpError(404, 'Contacto no encontrado.');
        const dup = await byEmail(q, clubId, c.email, contactId);
        if (dup) throw new HttpError(409, dup.archivedAt ? 'Ese correo es de un contacto archivado de tu sitio. Créalo de nuevo para recuperarlo.' : `Ese correo ya es de ${fullName({ ...dup, email: c.email })}.`);
        const samePhone = c.phone ? await byPhone(q, clubId, c.phone, contactId) : null;
        if (samePhone) throw new HttpError(409, `Ese teléfono ya es de ${fullName(samePhone)}.`);
        await q.query(
            `UPDATE "WhatsAppContact" SET name=$3,"lastName"=$4,email=$5,phone=$6,title=$7,company=$8,city=$9,country=$10,tags=$11,"updatedAt"=NOW() WHERE id=$1 AND "clubId"=$2`,
            [contactId, clubId, c.name, c.lastName || null, c.email, c.phone || null, c.title || null, c.company || null, c.city || null, c.country || null, c.tags]);
        if (Array.isArray(req.body?.listIds)) await setOwnLists(q, clubId, contactId, req.body.listIds);
        return { id: contactId };
    });
});

/** Dar de baja o volver a suscribir a UNA persona (volver exige confirmar que lo pidió). */
export const setSubscription = handler('setSubscription', async (clubId, req) => {
    const on = req.body?.subscribed === true;
    if (on && req.body?.confirmed !== true) throw new HttpError(400, 'Confirma que la persona pidió volver a recibir correos.');
    // Vale para TODAS las fichas de ese correo en el sitio: el envío mira el
    // correo, y una ficha repetida (o archivada) de baja lo dejaría sin recibir.
    const same = `"clubId" = $2 AND (id = $1 OR lower(trim(email)) = (SELECT lower(trim(email)) FROM "WhatsAppContact" WHERE id = $1 AND "clubId" = $2 AND trim(email) <> ''))`;
    const r = await db.query(on
        ? `UPDATE "WhatsAppContact" SET "optedOutAt"=NULL, status='subscribed', "consentState"='granted', "consentSource"='Reactivado desde Marketing por Correo', "consentAt"=NOW(), "updatedAt"=NOW() WHERE ${same}`
        : `UPDATE "WhatsAppContact" SET "optedOutAt"=COALESCE("optedOutAt",NOW()), "updatedAt"=NOW() WHERE ${same}`, [req.params.contactId, clubId]);
    if (!r.rowCount) throw new HttpError(404, 'Contacto no encontrado.');
    return { success: true };
});

const removeContacts = async (q, clubId, ids) => {
    await q.query(
        `DELETE FROM "WhatsAppListMember" m USING "WhatsAppContact" c WHERE c.id = m."contactId" AND c."clubId" = $1 AND c.id = ANY($2::text[])`, [clubId, ids]);
    const del = await q.query(
        `DELETE FROM "WhatsAppContact" c WHERE c."clubId" = $1 AND c.id = ANY($2::text[]) AND c."optedOutAt" IS NULL AND c.status IN ('active','subscribed')
            AND NOT EXISTS (SELECT 1 FROM "WhatsAppMessageLog" w WHERE w."contactId" = c.id)`, [clubId, ids]);
    const arch = await q.query(`UPDATE "WhatsAppContact" SET "archivedAt" = NOW(), "updatedAt" = NOW() WHERE "clubId" = $1 AND id = ANY($2::text[]) AND "archivedAt" IS NULL`, [clubId, ids]);
    return { deleted: del.rowCount, archived: arch.rowCount };
};

export const deleteContact = handler('deleteContact', async (clubId, req) => inTransaction(async (q) => {
    const r = await removeContacts(q, clubId, [req.params.contactId]);
    if (!r.deleted && !r.archived) throw new HttpError(404, 'Contacto no encontrado.');
    return r;
}));

/**
 * Acciones sobre muchos contactos: los marcados (`ids`) o TODOS los que
 * cumplen el filtro (`filter`), aunque no quepan en la página.
 */
export const bulkContacts = handler('bulkContacts', async (clubId, req) => {
    const { action, filter } = req.body || {};
    return inTransaction(async (q) => {
        let ids;
        if (filter && typeof filter === 'object') {
            const f = contactFilter(clubId, filter);
            ids = (await q.query(`SELECT c.id FROM "WhatsAppContact" c WHERE ${f.where}`, f.params)).rows.map((x) => x.id);
        } else {
            ids = (await q.query(`SELECT id FROM "WhatsAppContact" WHERE "clubId" = $1 AND "archivedAt" IS NULL AND id = ANY($2::text[])`, [clubId, strings(req.body?.ids)])).rows.map((x) => x.id);
        }
        if (!ids.length) throw new HttpError(400, 'No hay contactos seleccionados.');
        if (action === 'addToLists' || action === 'removeFromLists') {
            const listIds = await ownListIds(q, clubId, req.body?.listIds);
            if (!listIds.length) throw new HttpError(400, 'Elige al menos un listado.');
            if (action === 'addToLists') return { contacts: ids.length, changed: await addMembers(q, listIds, ids) };
            const r = await q.query(`DELETE FROM "WhatsAppListMember" WHERE "listId" = ANY($1::text[]) AND "contactId" = ANY($2::text[])`, [listIds, ids]);
            return { contacts: ids.length, changed: r.rowCount };
        }
        if (action === 'addTag') {
            const tags = splitCell(req.body?.tag, 5);
            if (!tags.length) throw new HttpError(400, 'Escribe la etiqueta.');
            const r = await q.query(
                `UPDATE "WhatsAppContact" SET tags = ARRAY(SELECT DISTINCT t FROM unnest(coalesce(tags,'{}') || $3::text[]) t), "updatedAt" = NOW()
                  WHERE "clubId" = $1 AND id = ANY($2::text[]) AND NOT (coalesce(tags,'{}') @> $3::text[])`, [clubId, ids, tags]);
            return { contacts: ids.length, changed: r.rowCount };
        }
        if (action === 'unsubscribe') {
            const r = await q.query(`UPDATE "WhatsAppContact" SET "optedOutAt" = NOW(), "updatedAt" = NOW() WHERE "clubId" = $1 AND id = ANY($2::text[]) AND "optedOutAt" IS NULL`, [clubId, ids]);
            return { contacts: ids.length, changed: r.rowCount };
        }
        if (action === 'delete') { const r = await removeContacts(q, clubId, ids); return { contacts: ids.length, changed: r.deleted + r.archived, ...r }; }
        throw new HttpError(400, 'Acción desconocida.');
    });
});

// ─── Importación ──────────────────────────────────────────────────────

/**
 * Un lote de filas ya interpretadas (la pantalla parte el archivo en lotes).
 * Repetir un lote no duplica nada: se empareja por correo dentro del sitio.
 */
export const importContacts = handler('importContacts', async (clubId, req) => {
    const { rows, listIds, mode = 'fill', consent } = req.body || {};
    if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'No hay filas para importar.');
    if (rows.length > MAX_IMPORT_ROWS) throw new HttpError(413, `Envía máximo ${MAX_IMPORT_ROWS} filas por lote.`);
    if (consent !== true) throw new HttpError(400, 'Confirma que estas personas autorizaron recibir correos de tu organización.');
    await ensurePhoneOptional();

    const defaultCountry = await clubCountry(clubId);
    const errors = [];
    const good = [];
    let phonesIgnored = 0;
    rows.forEach((row, i) => {
        const r = normalizeContactRow(row, { defaultCountry });
        const line = Number(row?.row) || i + 1;
        if (!r.ok) { errors.push({ row: line, email: r.email, error: r.reason }); return; }
        if (r.phoneIgnored) phonesIgnored++;
        good.push(r.contact);
    });
    const { contacts, duplicates } = mergeDuplicates(good);
    const out = { received: rows.length, created: 0, updated: 0, unchanged: 0, duplicates, optedOut: 0, notSubscribed: 0, phonesIgnored, listsCreated: 0, added: 0, errors };
    if (!contacts.length) return out;

    return inTransaction(async (q) => {
        await lockSite(q, clubId);
        const globalLists = await ownListIds(q, clubId, listIds);

        const found = await q.query(
            `SELECT DISTINCT ON (lower(trim(email))) id, lower(trim(email)) AS email, status, "optedOutAt" FROM "WhatsAppContact"
              WHERE "clubId" = $1 AND lower(trim(email)) = ANY($2::text[]) ORDER BY lower(trim(email)), ("archivedAt" IS NULL) DESC, "createdAt"`,
            [clubId, contacts.map((c) => c.email)]);
        const existing = new Map(found.rows.map((x) => [x.email, x]));

        // Teléfonos ya usados: (teléfono, sitio) es único. El de otra persona se
        // omite; el de un contacto SIN correo es la misma persona y se completa.
        const digits = (p) => String(p || '').replace(/\D/g, '');
        const phones = await q.query(
            `SELECT id, email, status, "optedOutAt", regexp_replace(coalesce(phone,''), '\\D', '', 'g') AS d FROM "WhatsAppContact"
              WHERE "clubId" = $1 AND regexp_replace(coalesce(phone,''), '\\D', '', 'g') = ANY($2::text[])`,
            [clubId, contacts.map((c) => digits(c.phone)).filter(Boolean)]);
        const phoneOwner = new Map(phones.rows.map((x) => [x.d, x]));
        for (const c of contacts) {
            const d = digits(c.phone);
            const cur = existing.get(c.email);
            c.id = cur?.id || null;
            if (!d) continue;
            const owner = phoneOwner.get(d);
            if (owner && !c.id && !String(owner.email || '').trim()) { c.id = owner.id; owner.email = c.email; existing.set(c.email, owner); }
            else if (owner && owner.id !== c.id) { c.phone = ''; out.phonesIgnored++; }
            else if (!owner) phoneOwner.set(d, { id: c.id || `nuevo:${c.email}`, email: c.email });
        }

        const cols = `id text, email text, name text, "lastName" text, phone text, title text, company text, city text, country text, tags jsonb`;
        const fresh = contacts.filter((c) => !c.id).map((c) => { c.id = randomUUID(); return c; });
        if (fresh.length) {
            const r = await q.query(
                `INSERT INTO "WhatsAppContact" (id,"clubId",name,"lastName",email,phone,title,company,city,country,tags,status,source,"consentState","consentSource","consentAt","createdAt","updatedAt")
                 SELECT x.id, $1, coalesce(x.name,''), nullif(x."lastName",''), x.email, nullif(x.phone,''), nullif(x.title,''), nullif(x.company,''), nullif(x.city,''), nullif(x.country,''),
                        ARRAY(SELECT jsonb_array_elements_text(x.tags)), 'subscribed', 'import', 'granted', 'Declarado al importar en Marketing por Correo', NOW(), NOW(), NOW()
                   FROM jsonb_to_recordset($2::jsonb) AS x(${cols})`, [clubId, JSON.stringify(fresh)]);
            out.created = r.rowCount;
        }

        const freshIds = new Set(fresh.map((c) => c.id));
        const old = contacts.filter((c) => !freshIds.has(c.id));
        if (old.length) {
            // «fill»: sólo lo vacío. «update»: lo que trae el archivo manda, pero
            // una celda vacía nunca borra lo que ya había. La baja no se toca.
            const pick = (f) => (mode === 'update'
                ? `coalesce(nullif(x."${f}",''), c."${f}")`
                : `coalesce(nullif(${f === 'name' ? `nullif(c.name,'Sin nombre')` : `c."${f}"`},''), nullif(x."${f}",''), c."${f}")`);
            const set = [...TEXT_FIELDS, 'phone'];
            const r = await q.query(
                `UPDATE "WhatsAppContact" c SET ${set.map((f) => `"${f}" = ${pick(f)}`).join(', ')}, email = coalesce(nullif(trim(c.email),''), x.email),
                        tags = ARRAY(SELECT DISTINCT t FROM unnest(coalesce(c.tags,'{}') || ARRAY(SELECT jsonb_array_elements_text(x.tags))) t), "archivedAt" = NULL, "updatedAt" = NOW()
                   FROM jsonb_to_recordset($2::jsonb) AS x(${cols})
                  WHERE c.id = x.id AND c."clubId" = $1 AND (c."archivedAt" IS NOT NULL OR coalesce(c.email,'') = ''
                        OR ${set.map((f) => `c."${f}" IS DISTINCT FROM ${pick(f)}`).join(' OR ')}
                        OR NOT (coalesce(c.tags,'{}') @> ARRAY(SELECT jsonb_array_elements_text(x.tags))))`, [clubId, JSON.stringify(old)]);
            out.updated = r.rowCount;
            out.unchanged = old.length - r.rowCount;
            for (const c of old) {
                const cur = existing.get(c.email);
                if (cur?.optedOutAt || cur?.status === 'unsubscribed') out.optedOut++;
                else if (cur && !['active', 'subscribed'].includes(cur.status)) out.notSubscribed++;
            }
        }

        // Listados: los elegidos para todo el archivo + los de la columna «Listado».
        const names = [...new Map(contacts.flatMap((c) => c.lists).map((n) => [n.toLowerCase(), n])).values()].slice(0, 100);
        const byName = new Map();
        if (names.length) {
            const r = await q.query(`SELECT id, lower(trim(name)) AS k FROM "WhatsAppContactList" WHERE "clubId" = $1 AND lower(trim(name)) = ANY($2::text[])`, [clubId, names.map((n) => n.toLowerCase())]);
            r.rows.forEach((x) => byName.set(x.k, x.id));
            for (const n of names) if (!byName.has(n.toLowerCase())) { byName.set(n.toLowerCase(), await insertList(q, clubId, { name: n })); out.listsCreated++; }
        }
        out.added += await addMembers(q, globalLists, contacts.map((c) => c.id));
        const perList = new Map();
        for (const c of contacts) for (const n of c.lists) {
            const id = byName.get(n.toLowerCase());
            if (id) perList.set(id, [...(perList.get(id) || []), c.id]);
        }
        for (const [id, members] of perList) out.added += await addMembers(q, [id], members);
        return out;
    });
});
