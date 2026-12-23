// ════════════════════════════════════════════════════════════════════
// QUÉ HIZO CADA DESTINATARIO de una campaña — v4.1474.0
//
// Hasta esta versión "EmailLinkClick" guardaba el enlace pulsado sin decir
// QUIÉN lo pulsó, y de las aperturas sólo quedaban la primera fecha y el
// total. "EmailRecipientActivity" guarda cada apertura y cada clic con su
// destinatario (`rid` = "EmailCampaignRecipient".id). Es tabla LATERAL
// (ninguna columna nueva en una tabla de Prisma) y no guarda IP.
//
//   · Los totales siguen saliendo de "EmailCampaignRecipient": lo ocurrido
//     antes de esta versión cuenta, aunque no tenga el detalle del enlace.
//   · «Enviado» = lo aceptó el proveedor. «Entregado» sólo si el proveedor lo
//     confirmó. Lo que no se sabe se dice; nunca se supone.
// ════════════════════════════════════════════════════════════════════
import { randomUUID } from 'node:crypto';
import db from './db.js';
import { ensureEmailProviderSchema, loadSecrets } from './emailProviderStore.js';
import { deliveryStateOf, listProviderEmails, resendGet } from './documentReminderDelivery.js';

export const MAX_EVENTS_PER_RECIPIENT = 200;
export const RECIPIENT_FILTERS = ['all', 'opened', 'not_opened', 'clicked', 'failed', 'pending'];
const PAGE_MAX = 200;
const EXPORT_MAX = 50000;

let _ensured = null;
export const ensureRecipientActivitySchema = () => {
    if (!_ensured) {
        _ensured = (async () => {
            await ensureEmailProviderSchema();
            await db.query(`
                CREATE TABLE IF NOT EXISTS "EmailRecipientActivity" (
                    id TEXT PRIMARY KEY,
                    rid TEXT NOT NULL,
                    "clubId" TEXT NOT NULL,
                    "campaignId" TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    url TEXT,
                    device TEXT,
                    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`);
            await db.query(`CREATE INDEX IF NOT EXISTS "EmailRecipientActivity_rid_idx" ON "EmailRecipientActivity" (rid, "createdAt")`);
            await db.query(`CREATE INDEX IF NOT EXISTS "EmailRecipientActivity_campaign_idx" ON "EmailRecipientActivity" ("campaignId", kind)`);
        })().catch((e) => { _ensured = null; throw e; });
    }
    return _ensured;
};

/** El enlace tal como se agrupa: el de baja y el de preferencias llevan el
 *  contacto en la dirección y serían uno distinto por persona. */
export const linkKey = (url) => {
    const s = String(url || '').trim();
    return (/\/api\/public\/(unsubscribe|preferences)\b/i.test(s) ? s.split('?')[0] : s).slice(0, 500);
};

/** Registra una apertura o un clic. Nunca lanza: medir no puede romper el
 *  píxel ni la redirección. */
export const recordRecipientActivity = async ({ recipient, kind, url = null, device = null }) => {
    try {
        await ensureRecipientActivitySchema();
        await db.query(
            `INSERT INTO "EmailRecipientActivity" (id, rid, "clubId", "campaignId", kind, url, device)
             SELECT $1, $2, $3, $4, $5, $6, $7
              WHERE (SELECT COUNT(*) FROM "EmailRecipientActivity" WHERE rid = $2) < $8`,
            [randomUUID(), recipient.id, recipient.clubId, recipient.campaignId, kind, url ? linkKey(url) : null, device, MAX_EVENTS_PER_RECIPIENT]);
    } catch (e) {
        console.warn('[emailRecipients] no se registró la actividad:', e?.message);
    }
};

// Una sola definición de cada estado: los conteos, los filtros y las filas
// salen de aquí y no se pueden contradecir.
const BOUNCED = `(d."bouncedAt" IS NOT NULL)`;
const NOT_RECEIVED = `(r.status = 'failed' OR ${BOUNCED})`;
const RECEIVED = `(r.status = 'sent' AND NOT ${BOUNCED})`;
const OPENED = `(r."openedAt" IS NOT NULL)`;
const CLICKED = `(r."clickedAt" IS NOT NULL)`;
const FILTER_SQL = {
    all: 'TRUE',
    opened: OPENED,
    not_opened: `(${RECEIVED} AND NOT ${OPENED})`,
    clicked: CLICKED,
    failed: NOT_RECEIVED,
    pending: `(r.status IN ('queued', 'sending'))`,
};
const FROM = `FROM "EmailCampaignRecipient" r
    LEFT JOIN "EmailSendDelivery" d ON d.rid = r.id
    LEFT JOIN "WhatsAppContact" c ON c.id = r."contactId"`;
const utc = (col) => `(r."${col}" AT TIME ZONE 'UTC')`;
const COLUMNS = `r.id, r.email, NULLIF(TRIM(CONCAT_WS(' ', c.name, c."lastName")), '') AS name,
    CASE WHEN ${BOUNCED} THEN 'bounced' WHEN r.status = 'failed' THEN 'failed' WHEN r.status = 'cancelled' THEN 'cancelled'
         WHEN r.status IN ('queued', 'sending') THEN 'pending'
         WHEN d."complainedAt" IS NOT NULL THEN 'complained'
         WHEN ${CLICKED} THEN 'clicked' WHEN ${OPENED} THEN 'opened'
         WHEN d."deliveredAt" IS NOT NULL THEN 'delivered' ELSE 'sent' END AS state,
    CASE WHEN r.status = 'sent' THEN COALESCE(d."acceptedAt", ${utc('createdAt')}) END AS "sentAt",
    ${utc('openedAt')} AS "openedAt", ${utc('clickedAt')} AS "clickedAt", r."openCount", r."clickCount", r.device,
    CASE WHEN ${NOT_RECEIVED} THEN COALESCE(d.error, CASE WHEN ${BOUNCED} THEN 'El servidor del destinatario rechazó el correo.' END) END AS error,
    (c."optedOutAt" IS NOT NULL AND c."optedOutAt" >= r."createdAt") AS "optedOut"`;

const whereOf = (campaignId, { filter = 'all', q = '', link = '' }) => {
    const params = [campaignId];
    const where = [`r."campaignId" = $1`, FILTER_SQL[RECIPIENT_FILTERS.includes(filter) ? filter : 'all']];
    const text = String(q || '').trim().slice(0, 120);
    if (text) {
        params.push(`%${text.replace(/[\\%_]/g, '\\$&')}%`);
        where.push(`(r.email ILIKE $${params.length} OR CONCAT_WS(' ', c.name, c."lastName") ILIKE $${params.length})`);
    }
    if (link) {
        params.push(linkKey(link));
        where.push(`EXISTS (SELECT 1 FROM "EmailRecipientActivity" a WHERE a.rid = r.id AND a.kind = 'click' AND a.url = $${params.length})`);
    }
    return { where: where.join(' AND '), params };
};

const withLinks = async (rows) => {
    const ids = rows.filter((r) => r.clickCount > 0).map((r) => r.id);
    const byRid = new Map();
    if (ids.length) {
        const { rows: links } = await db.query(
            `SELECT rid, url, COUNT(*)::int AS clicks FROM "EmailRecipientActivity"
              WHERE rid = ANY($1::text[]) AND kind = 'click' GROUP BY rid, url ORDER BY clicks DESC, url`, [ids]);
        for (const l of links) byRid.set(l.rid, [...(byRid.get(l.rid) || []), { url: l.url, clicks: l.clicks }]);
    }
    return rows.map((r) => ({ ...r, links: byRid.get(r.id) || [] }));
};

export const listRecipients = async (campaignId, { filter, q, link, page = 1, pageSize = 50, all = false } = {}) => {
    await ensureRecipientActivitySchema();
    const { where, params } = whereOf(campaignId, { filter, q, link });
    const size = all ? EXPORT_MAX : Math.min(PAGE_MAX, Math.max(1, Number(pageSize) || 50));
    const at = all ? 0 : (Math.max(1, Math.floor(Number(page) || 1)) - 1) * size;
    // Con actividad primero: es lo que se viene a mirar.
    const rows = (await db.query(
        `SELECT ${COLUMNS} ${FROM} WHERE ${where}
          ORDER BY r."clickCount" DESC, r."openCount" DESC, lower(COALESCE(NULLIF(TRIM(CONCAT_WS(' ', c.name, c."lastName")), ''), r.email)), r.id
          LIMIT ${size} OFFSET ${at}`, params)).rows;
    const recipients = await withLinks(rows);
    if (all) return { recipients };
    const [total, counts, links] = await Promise.all([
        db.query(`SELECT COUNT(*)::int AS n ${FROM} WHERE ${where}`, params),
        db.query(
            `SELECT ${RECIPIENT_FILTERS.map((f) => `COUNT(*) FILTER (WHERE ${FILTER_SQL[f]})::int AS "${f}"`).join(', ')},
                    COUNT(*) FILTER (WHERE d."deliveredAt" IS NOT NULL AND NOT ${BOUNCED})::int AS delivered,
                    COUNT(*) FILTER (WHERE ${RECEIVED} AND d."deliveredAt" IS NULL)::int AS unconfirmed
             ${FROM} WHERE r."campaignId" = $1`, [campaignId]),
        db.query(
            `SELECT url, COUNT(*)::int AS clicks, COUNT(DISTINCT rid)::int AS people FROM "EmailRecipientActivity"
              WHERE "campaignId" = $1 AND kind = 'click' AND url IS NOT NULL GROUP BY url ORDER BY people DESC, clicks DESC LIMIT 50`, [campaignId]),
    ]);
    return { recipients, total: total.rows[0].n, page: Math.floor(at / size) + 1, pageSize: size, counts: counts.rows[0], links: links.rows };
};

/** Un destinatario con todo lo que hizo, en orden. */
export const recipientDetail = async (campaignId, rid) => {
    await ensureRecipientActivitySchema();
    const { rows } = await db.query(`SELECT ${COLUMNS} ${FROM} WHERE r."campaignId" = $1 AND r.id = $2`, [campaignId, rid]);
    if (!rows[0]) return null;
    const [recipient] = await withLinks(rows);
    const { rows: events } = await db.query(
        `SELECT kind, url, device, "createdAt" AS at FROM "EmailRecipientActivity" WHERE rid = $1 AND "campaignId" = $2 ORDER BY "createdAt", id`, [rid, campaignId]);
    const n = (k) => events.filter((e) => e.kind === k).length;
    return {
        recipient, events,
        // Lo contado antes de que existiera el detalle (o pasado el tope).
        undetailed: { opens: Math.max(0, recipient.openCount - n('open')), clicks: Math.max(0, recipient.clickCount - n('click')) },
    };
};

/** La credencial con la que salieron estos correos, para CONSULTARLOS; o por
 *  qué no se puede. */
export const deliveryKeyOf = async (clubId, rows) => {
    const own = rows.some((r) => r.mode === 'own');
    let apiKey;
    if (own) {
        if (rows.some((r) => r.provider !== 'resend')) return { reason: 'Este sitio envía por SMTP: ese servidor no permite consultar la entrega de cada correo.' };
        apiKey = (await loadSecrets(clubId)).secret;
    } else {
        const provider = (await db.query(`SELECT value FROM "PlatformConfig" WHERE key = 'email_provider' LIMIT 1`).catch(() => ({ rows: [] }))).rows[0]?.value;
        if (provider === 'smtp') return { reason: 'La plataforma envía por SMTP: ese servidor no permite consultar la entrega de cada correo.' };
        apiKey = process.env.RESEND_API_KEY;
    }
    if (!apiKey) return { reason: 'No hay una credencial de Resend para consultar la entrega.' };
    return { apiKey };
};

/**
 * Le pregunta al proveedor qué pasó con cada correo aceptado y sin confirmar.
 * Sólo LEE del proveedor: no envía nada. Resend conserva los correos 30 días.
 */
export const checkCampaignDelivery = async (campaign, { get = resendGet, now = Date.now } = {}) => {
    await ensureRecipientActivitySchema();
    const off = (reason) => ({ available: false, reason });
    const { rows } = await db.query(
        `SELECT d.rid, d."providerMessageId" AS "messageId", d.provider, d.mode, d."acceptedAt"
           FROM "EmailSendDelivery" d JOIN "EmailCampaignRecipient" r ON r.id = d.rid
          WHERE r."campaignId" = $1 AND r."clubId" = $2 AND r.status = 'sent' AND d."deliveredAt" IS NULL AND d."bouncedAt" IS NULL`,
        [campaign.id, campaign.clubId]);
    if (!rows.length) return { available: true, checked: 0, updated: 0 };

    const { apiKey, reason } = await deliveryKeyOf(campaign.clubId, rows);
    if (reason) return off(reason);

    const pending = new Map(rows.filter((r) => r.messageId).map((r) => [r.messageId, r.rid]));
    if (!pending.size) return off('El proveedor no dejó un identificador de estos correos.');
    const oldest = Math.min(...rows.map((r) => new Date(r.acceptedAt || now()).getTime())) - 10 * 60000;
    const wanted = new Set(pending.keys());
    const list = await listProviderEmails(apiKey, oldest, { get, now, done: (e) => { wanted.delete(e.id); return wanted.size === 0; } });
    if (list.error) return off(list.error);

    const delivered = []; const bounced = []; const complained = []; const reasons = [];
    for (const e of list.emails) {
        const rid = pending.get(e.id);
        if (!rid) continue;
        const state = deliveryStateOf(e.last_event);
        if (state === 'bounced') { bounced.push(rid); reasons.push(`El proveedor informó «${e.last_event}»: la dirección no recibió el correo.`); }
        else if (['delivered', 'opened', 'complained'].includes(state)) { delivered.push(rid); if (state === 'complained') complained.push(rid); }
    }
    if (delivered.length) await db.query(`UPDATE "EmailSendDelivery" SET "deliveredAt" = COALESCE("deliveredAt", NOW()) WHERE rid = ANY($1::text[])`, [delivered]);
    if (complained.length) await db.query(`UPDATE "EmailSendDelivery" SET "complainedAt" = COALESCE("complainedAt", NOW()) WHERE rid = ANY($1::text[])`, [complained]);
    if (bounced.length) {
        await db.query(
            `UPDATE "EmailSendDelivery" d SET "bouncedAt" = COALESCE(d."bouncedAt", NOW()), "bounceType" = COALESCE(d."bounceType", 'permanent'), error = COALESCE(d.error, x.reason)
               FROM unnest($1::text[], $2::text[]) AS x(rid, reason) WHERE d.rid = x.rid`, [bounced, reasons]);
    }
    return { available: true, checked: rows.length, updated: delivered.length + bounced.length, complete: list.complete };
};
