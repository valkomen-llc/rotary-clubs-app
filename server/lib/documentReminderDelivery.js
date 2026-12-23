// ════════════════════════════════════════════════════════════════════
// MEDICIÓN Y ENTREGA de las notificaciones de documentación — v4.1469.0
//
// Caso real (2026-12-19): dos lotes, 34 correos «enviados» y 0 aperturas. No
// era que no hubieran salido: estos correos no pasan por el envío de campañas
// (`emailMarketingController`), que es quien pone el píxel y los enlaces de
// seguimiento, así que NADIE podía contar una apertura; y el identificador que
// devolvía el proveedor se descartaba, así que tampoco se sabía si llegaron.
//
//   · `instrumentReminderHtml`: el mismo píxel (`/api/public/em/o/:rid`) y los
//     mismos enlaces (`/api/public/em/c/:rid`) de las campañas.
//   · `checkReminderDelivery`: le pregunta a Resend qué pasó con cada correo
//     del lote. Sirve también para los enviados ANTES de esta versión (sin
//     identificador guardado): se emparejan por destinatario, asunto y hora.
//     Resend conserva los correos 30 días. Sólo LEE: no envía nada.
//   · «No medido» y «0 aperturas» son cosas distintas y se dicen distinto.
// ════════════════════════════════════════════════════════════════════
import { safeOrigin } from './publicOrigin.js';
import dns from 'node:dns/promises';
import db from './db.js';
import { ensureEmailProviderSchema } from './emailProviderStore.js';

const MIN = 60000;
const PAGE_LIMIT = 100;
const MAX_PAGES = 40;
const MAX_DIRECT = 40;
const REQUEST_TIMEOUT_MS = 10000;
const BUDGET_MS = 25000;
const GAP_MS = 130; // Resend admite 10 solicitudes por segundo

const attrDecode = (s) => String(s).replace(/&amp;/g, '&');

/** El correo con seguimiento de aperturas y clics para ESE destinatario. */
export const instrumentReminderHtml = (html, rid, baseUrl) => {
    if (!html || !rid || !baseUrl) return html;
    const base = safeOrigin(baseUrl);
    const linked = String(html).replace(/href="(https?:\/\/[^"]+)"/gi, (_m, url) =>
        `href="${base}/api/public/em/c/${encodeURIComponent(rid)}?u=${encodeURIComponent(attrDecode(url))}"`);
    const pixel = `<img src="${base}/api/public/em/o/${encodeURIComponent(rid)}" width="1" height="1" alt="" style="display:none">`;
    return /<\/body>/i.test(linked) ? linked.replace(/<\/body>/i, `${pixel}</body>`) : `${linked}${pixel}`;
};

/** Qué significa el último evento de Resend para quien lee el reporte. */
export const deliveryStateOf = (lastEvent) => {
    const e = String(lastEvent || '').toLowerCase().replace(/^email\./, '');
    if (e === 'opened' || e === 'clicked') return 'opened';
    if (e === 'delivered') return 'delivered';
    if (e === 'complained') return 'complained';
    if (['bounced', 'suppressed', 'failed', 'canceled', 'cancelled'].includes(e)) return 'bounced';
    if (['sent', 'queued', 'scheduled', 'delivery_delayed'].includes(e)) return 'in_transit';
    return 'unknown';
};

// Resend entrega «2026-04-03 22:13:42.674981+00»: sin «T» y con la zona a medias.
export const parseProviderDate = (s) => {
    const iso = String(s || '').trim().replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d{2})$/, '$1:00');
    const t = Date.parse(iso);
    return Number.isNaN(t) ? null : t;
};

const lower = (s) => String(s || '').trim().toLowerCase();
const addressOf = (s) => lower(/<([^>]+)>/.exec(String(s || ''))?.[1] || s);
const FROM_MS = 10 * MIN;
const TO_MS = 2 * MIN;

/**
 * Empareja los envíos con los correos del proveedor: primero por identificador
 * y, si no lo hay, por destinatario + asunto + hora. Un correo del proveedor
 * se usa UNA sola vez.
 */
export const matchProviderEmails = (rows, emails) => {
    const used = new Set();
    const out = new Map();
    const byId = new Map(emails.map(e => [e.id, e]));
    for (const r of rows) {
        const hit = r.messageId ? byId.get(r.messageId) : null;
        if (hit) { used.add(hit.id); out.set(r.id, hit); }
    }
    for (const r of rows) {
        if (out.has(r.id) || r.messageId) continue;
        const at = new Date(r.sentAt || r.createdAt).getTime();
        const best = emails
            .filter(e => !used.has(e.id)
                && (Array.isArray(e.to) ? e.to : [e.to]).some(t => addressOf(t) === lower(r.recipient))
                && lower(e.subject) === lower(r.subject))
            .map(e => ({ e, t: parseProviderDate(e.created_at) }))
            .filter(x => x.t !== null && x.t >= at - FROM_MS && x.t <= at + TO_MS)
            .sort((a, b) => Math.abs(a.t - at) - Math.abs(b.t - at))[0];
        if (best) { used.add(best.e.id); out.set(r.id, best.e); }
    }
    return out;
};

const wait = (ms) => new Promise(r => setTimeout(r, ms));
export const resendGet = async (apiKey, path) => {
    try {
        const resp = await fetch(`https://api.resend.com${path}`, {
            headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const data = await resp.json().catch(() => ({}));
        return { ok: resp.ok, status: resp.status, data };
    } catch (e) {
        return { ok: false, status: 0, data: {}, error: e?.name === 'TimeoutError' ? 'El proveedor no contestó a tiempo.' : 'No se pudo hablar con el proveedor.' };
    }
};

/**
 * Los correos que Resend tiene enviados desde `oldest`, del más nuevo al más
 * viejo. `done(e)` permite parar antes. `{ emails, complete, error }`.
 */
export const listProviderEmails = async (apiKey, oldest, { get = resendGet, now = Date.now, done = null } = {}) => {
    const started = now();
    const emails = [];
    let after = null; let complete = false;
    for (let page = 0; page < MAX_PAGES && now() - started < BUDGET_MS; page += 1) {
        if (page) await wait(GAP_MS);
        const path = `/emails?limit=${PAGE_LIMIT}${after ? `&after=${encodeURIComponent(after)}` : ''}`;
        let r = await get(apiKey, path);
        if (r.status === 429) { await wait(1100); r = await get(apiKey, path); }
        if (!r.ok) {
            if (page) break; // lo leído hasta aquí sirve; no se afirma que falte nada
            if (r.status === 401 || r.status === 403) return { emails, complete, error: 'La credencial de Resend es de «sólo envío»: no permite consultar los correos enviados. En Resend → API Keys, usa una con «Full access».' };
            return { emails, complete, error: r.error || `Resend contestó ${r.status}${r.data?.message ? `: ${r.data.message}` : ''}.` };
        }
        const list = Array.isArray(r.data?.data) ? r.data.data : [];
        emails.push(...list);
        const last = list[list.length - 1];
        const lastAt = last ? parseProviderDate(last.created_at) : null;
        if (!last || !r.data?.has_more || (lastAt !== null && lastAt < oldest)) { complete = true; break; }
        if (done && list.filter(done).length) { complete = true; break; }
        after = last.id;
    }
    return { emails, complete, error: null };
};

const batchIdOf = (campaignId) => String(campaignId || '').replace(/^docrem-/, '');

const loadRows = async (campaignId) => (await db.query(
    `SELECT r.id, r.recipient, r."recipientName", r.subject, r.status, r.error, r."sentAt", r."createdAt",
            (r.snapshot->>'tracked') = 'true' AS tracked,
            r.snapshot->'projects' AS projects,
            d."providerMessageId" AS "messageId", d."deliveredAt", d."bouncedAt", d."complainedAt", d.error AS "deliveryError",
            c."openedAt", c."clickedAt"
       FROM "ProjectDocumentReminder" r
       LEFT JOIN "EmailSendDelivery" d ON d.rid = 'docrem-' || r.id
       LEFT JOIN "EmailCampaignRecipient" c ON c.id = 'docrem-' || r.id
      WHERE r."batchId" = $1 AND COALESCE(r.channel, 'email') = 'email'
      ORDER BY r."createdAt" ASC`, [batchIdOf(campaignId)])).rows;

const stateOfRow = (r) => {
    if (r.status !== 'sent') return r.status === 'failed' ? 'failed' : 'unknown';
    if (r.complainedAt) return 'complained';
    if (r.bouncedAt) return 'bounced';
    if (r.openedAt || r.clickedAt) return 'opened';
    if (r.deliveredAt) return 'delivered';
    return 'unknown';
};

/** El detalle del lote para el reporte: medición y entrega por destinatario. */
export const reminderDeliveryDetail = async (campaignId) => {
    await ensureEmailProviderSchema();
    const rows = await loadRows(campaignId);
    return {
        measured: rows.filter(r => r.status === 'sent' && r.tracked).length,
        recipients: rows.map(r => ({
            id: r.id, email: r.recipient, name: r.recipientName || null, state: stateOfRow(r),
            tracked: !!r.tracked, openedAt: r.openedAt, clickedAt: r.clickedAt,
            projects: (r.projects || []).map(p => p.publicRef).filter(Boolean),
            error: r.status === 'failed' ? r.error : (r.bouncedAt ? r.deliveryError : null),
        })),
    };
};

const dmarcOf = async (domain) => {
    const parts = domain.split('.');
    const names = [...new Set([domain, parts.slice(-2).join('.')])];
    for (const n of names) {
        const txt = await Promise.race([dns.resolveTxt(`_dmarc.${n}`), wait(4000).then(() => null)])
            .catch((e) => (['ENOTFOUND', 'ENODATA'].includes(e?.code) ? [] : null));
        if (txt === null) return 'unknown';
        const rec = txt.map(x => x.join('')).find(x => /^v=DMARC1/i.test(x));
        if (rec) return /p=\s*(\w+)/i.exec(rec)?.[1]?.toLowerCase() || 'none';
    }
    return 'missing';
};

/**
 * v4.1470 — Con qué remitente salió el lote y si su dominio está en regla: es
 * lo que decide si un correo aceptado llega a la bandeja o al spam.
 */
export const senderDiagnosis = async (froms, apiKey, { get = resendGet, dmarc = dmarcOf } = {}) => {
    const senders = [...new Set(froms.map(addressOf).filter(x => x.includes('@')))].slice(0, 3);
    if (!senders.length) return [];
    const r = await get(apiKey, '/domains');
    const domains = r.ok && Array.isArray(r.data?.data) ? r.data.data : null;
    return Promise.all(senders.map(async (address) => {
        const domain = address.split('@')[1];
        const hit = (domains || []).find(d => lower(d.name) === domain) || (domains || []).find(d => domain.endsWith(`.${lower(d.name)}`));
        return { address, domain, domainStatus: !domains ? 'unknown' : hit ? lower(hit.status) : 'missing', dmarc: await dmarc(domain) };
    }));
};

/**
 * Pregunta a Resend por cada correo del lote y guarda lo que contestó.
 * `{ available, reason, checked, complete, summary, recipients }`
 */
export const checkReminderDelivery = async (campaignId, { get = resendGet, now = Date.now, dmarc } = {}) => {
    await ensureEmailProviderSchema();
    const off = async (reason) => ({ available: false, reason, ...(await reminderDeliveryDetail(campaignId)) });
    const provider = (await db.query(`SELECT value FROM "PlatformConfig" WHERE key = 'email_provider' LIMIT 1`).catch(() => ({ rows: [] }))).rows[0]?.value;
    if (provider === 'smtp') return off('La plataforma envía por SMTP: ese servidor no permite consultar la entrega de cada correo.');
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return off('La plataforma no tiene configurada la credencial de Resend.');

    const rows = (await loadRows(campaignId)).filter(r => r.status === 'sent');
    if (!rows.length) return off('Este lote no tiene correos enviados.');
    const oldest = Math.min(...rows.map(r => new Date(r.sentAt || r.createdAt).getTime())) - FROM_MS;

    const started = now();
    const { emails, complete, error } = await listProviderEmails(apiKey, oldest, { get, now });
    if (error) return off(error);
    const matches = matchProviderEmails(rows, emails);
    let direct = 0;
    for (const r of rows) {
        if (matches.has(r.id) || !r.messageId || direct >= MAX_DIRECT || now() - started > BUDGET_MS) continue;
        direct += 1;
        await wait(GAP_MS);
        const one = await get(apiKey, `/emails/${encodeURIComponent(r.messageId)}`);
        if (one.ok && one.data?.id) matches.set(r.id, one.data);
    }

    const states = new Map();
    for (const r of rows) {
        const e = matches.get(r.id);
        if (!e) { states.set(r.id, complete ? 'not_found' : 'unknown'); continue; }
        const state = deliveryStateOf(e.last_event);
        states.set(r.id, state);
        const arrived = ['delivered', 'opened', 'complained'].includes(state);
        await db.query(
            `INSERT INTO "EmailSendDelivery" (rid, "clubId", "campaignId", provider, mode, "providerMessageId", "acceptedAt", "deliveredAt", "bouncedAt", "bounceType", "complainedAt", error, attempts)
             SELECT $1, c."clubId", c.id, 'platform', 'central', $3, $4::timestamptz,
                    CASE WHEN $5::boolean THEN NOW() END, CASE WHEN $6::boolean THEN NOW() END, CASE WHEN $6::boolean THEN 'permanent' END,
                    CASE WHEN $7::boolean THEN NOW() END, $8, 1
               FROM "EmailCampaign" c WHERE c.id = $2
             ON CONFLICT (rid) DO UPDATE SET "providerMessageId" = EXCLUDED."providerMessageId",
                "acceptedAt" = COALESCE("EmailSendDelivery"."acceptedAt", EXCLUDED."acceptedAt"),
                "deliveredAt" = COALESCE("EmailSendDelivery"."deliveredAt", EXCLUDED."deliveredAt"),
                "bouncedAt" = COALESCE("EmailSendDelivery"."bouncedAt", EXCLUDED."bouncedAt"),
                "bounceType" = COALESCE("EmailSendDelivery"."bounceType", EXCLUDED."bounceType"),
                "complainedAt" = COALESCE("EmailSendDelivery"."complainedAt", EXCLUDED."complainedAt"),
                error = COALESCE(EXCLUDED.error, "EmailSendDelivery".error)`,
            [`docrem-${r.id}`, campaignId, e.id, new Date(parseProviderDate(e.created_at) ?? (r.sentAt || r.createdAt)),
                arrived, state === 'bounced', state === 'complained',
                state === 'bounced' ? `El proveedor informó «${e.last_event}»: la dirección no recibió el correo.` : null]);
    }
    const detail = await reminderDeliveryDetail(campaignId);
    const recipients = detail.recipients.map(x => {
        const s = states.get(x.id);
        // Lo guardado (una apertura medida, un rebote por webhook) manda; lo que
        // sólo sabe esta consulta completa lo desconocido.
        return x.state === 'unknown' && s ? { ...x, state: s } : (x.state === 'delivered' && s === 'opened' ? { ...x, state: s } : x);
    });
    const senders = await senderDiagnosis([...matches.values()].map(e => e.from || ''), apiKey, { get, ...(dmarc ? { dmarc } : {}) }).catch(() => []);
    const count = (...ss) => recipients.filter(x => ss.includes(x.state)).length;
    return {
        available: true, reason: null, senders, complete, checked: rows.length, measured: detail.measured, recipients,
        summary: {
            delivered: count('delivered', 'opened', 'complained'), opened: count('opened'), bounced: count('bounced'),
            complained: count('complained'), inTransit: count('in_transit'), notFound: count('not_found'), unknown: count('unknown'),
        },
    };
};

export default { instrumentReminderHtml, checkReminderDelivery, reminderDeliveryDetail, deliveryStateOf, matchProviderEmails, parseProviderDate };
