// ════════════════════════════════════════════════════════════════════
// REENVIAR A LOS AFECTADOS por los enlaces de v4.1475 — v4.1476.0
//
// Hasta v4.1475 lo que enviaba la COLA salía con enlaces hacia la dirección
// interna del despliegue (pide iniciar sesión en Vercel); lo que alcanzaba a
// salir dentro de la petición del panel, no. Aquí se dice QUIÉN recibió cada
// cosa y se prepara una campaña de corrección sólo para los afectados.
//
//   1. Quien abrió o hizo clic recibió enlaces buenos: se midió con ellos.
//   2. Del resto se lee el correo que guarda Resend y se mira su enlace. Es
//      la prueba exacta; el resultado queda en "EmailSendDelivery"."linkState".
//   3. Si no se puede leer (SMTP, credencial de sólo envío, correo ya borrado)
//      se ESTIMA por la hora: lo reclamado después del tramo del panel.
//
// Una sola corrección por campaña: su id es `linkfix-<campaña>`.
// Analizar sólo LEE del proveedor. Aquí nada se envía: eso lo hace el envío
// normal de campañas, con sus bajas, su cola y su proveedor.
// ════════════════════════════════════════════════════════════════════
import { randomUUID } from 'node:crypto';
import db from './db.js';
import prisma from './prisma.js';
import { deliveryKeyOf, ensureRecipientActivitySchema } from './emailRecipientActivity.js';
import { resendGet } from './documentReminderDelivery.js';
import { isInternalHost } from './publicOrigin.js';

/** Lo enviado después de esto ya salió corregido (v4.1475 en producción). */
export const LINKS_FIXED_AT = '2026-12-23T19:05:00Z';
/** Lo que dura el tramo que se envía dentro de la petición del panel. */
const INLINE_SECONDS = 41;
const PARALLEL = 4;
const ROUND_MS = 500; // 8 consultas por segundo como mucho
const BUDGET_MS = 25000;
const NOTICE_MAX = 400;

export const repairIdOf = (campaignId) => `linkfix-${campaignId}`;
const excluded = (id) => /^(docrem|linkfix)-/.test(String(id));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let _ensured = null;
const ensure = () => {
    if (!_ensured) {
        _ensured = (async () => {
            await ensureRecipientActivitySchema();
            await db.query(`ALTER TABLE "EmailSendDelivery" ADD COLUMN IF NOT EXISTS "linkState" TEXT`);
        })().catch((e) => { _ensured = null; throw e; });
    }
    return _ensured;
};

/** 'internal' | 'public' | 'unknown', según los enlaces de seguimiento. */
export const linkStateOf = (html) => {
    const hosts = [...String(html || '').matchAll(/https?:\/\/([^/"'\s]+)\/api\/public\/(?:em\/[co]\/|unsubscribe|preferences)/gi)].map((m) => m[1]);
    if (!hosts.length) return 'unknown';
    return hosts.some(isInternalHost) ? 'internal' : 'public';
};

const SENT_AT = `COALESCE(d."acceptedAt", r."createdAt" AT TIME ZONE 'UTC')`;
const loadRows = async (campaign) => {
    const { rows } = await db.query(
        `SELECT r.id, lower(trim(r.email)) AS email, r."contactId", d."providerMessageId" AS "messageId", d.provider, d.mode, d."linkState",
                d."claimedAt", (r."openedAt" IS NOT NULL OR r."clickedAt" IS NOT NULL) AS measured,
                (c.id IS NOT NULL AND c.status IN ('active', 'subscribed') AND c."archivedAt" IS NULL AND NOT EXISTS (
                    SELECT 1 FROM "WhatsAppContact" o WHERE o."clubId" = r."clubId" AND o."optedOutAt" IS NOT NULL AND lower(trim(o.email)) = lower(trim(r.email))
                ) AND c."optedOutAt" IS NULL AND lower(trim(c.email)) = lower(trim(r.email))) AS reachable
           FROM "EmailCampaignRecipient" r
           LEFT JOIN "EmailSendDelivery" d ON d.rid = r.id
           LEFT JOIN "WhatsAppContact" c ON c.id = r."contactId"
          WHERE r."campaignId" = $1 AND r."clubId" = $2 AND r.status = 'sent' AND d."bouncedAt" IS NULL AND ${SENT_AT} < $3::timestamptz
          ORDER BY d."claimedAt", r.id`, [campaign.id, campaign.clubId, LINKS_FIXED_AT]);
    return rows;
};

const verdict = (rows) => {
    const times = rows.map((r) => (r.claimedAt ? new Date(r.claimedAt).getTime() : NaN)).filter(Number.isFinite);
    const first = times.length ? Math.min(...times) : NaN;
    const late = (r) => !!r.claimedAt && new Date(r.claimedAt).getTime() > first + INLINE_SECONDS * 1000;
    const open = rows.filter((r) => !r.measured && !['internal', 'public'].includes(r.linkState));
    const affected = rows.filter((r) => !r.measured && (r.linkState === 'internal' || (r.linkState !== 'public' && late(r))));
    const contacts = new Map(affected.filter((r) => r.reachable).map((r) => [r.email, r.contactId]));
    return {
        affected: affected.length,
        willReceive: contacts.size,
        contactIds: [...contacts.values()],
        // Sin leer todavía, y cuántos de los afectados salen de la hora.
        unread: open.filter((r) => r.linkState !== 'unknown').length,
        estimated: affected.filter((r) => r.linkState !== 'internal').length,
    };
};

const existingOf = async (campaign) => {
    const c = await prisma.emailCampaign.findUnique({ where: { id: repairIdOf(campaign.id) }, select: { id: true, name: true, status: true, clubId: true, sentCount: true } });
    return c && c.clubId === campaign.clubId ? { id: c.id, name: c.name, status: c.status, sentCount: c.sentCount } : null;
};

const view = (campaign, rows, existing, extra = {}) => {
    const { contactIds: _ids, ...v } = verdict(rows);
    return { applicable: rows.length > 0 && (v.unread > 0 || v.affected > 0 || !!existing), total: rows.length, ...v, existing, subject: campaign.subject, ...extra };
};

/** Lo que ya se sabe, sin preguntarle nada al proveedor. */
export const repairStatus = async (campaign) => {
    if (excluded(campaign.id)) return { applicable: false };
    await ensure();
    return view(campaign, await loadRows(campaign), await existingOf(campaign));
};

/** Lee un tramo de los correos pendientes. `unread > 0` = llamar otra vez,
 *  salvo que `stopped` diga por qué no se puede seguir. */
export const checkLinks = async (campaign, { get = resendGet, now = Date.now, budgetMs = BUDGET_MS, roundMs = ROUND_MS } = {}) => {
    if (excluded(campaign.id)) return { applicable: false };
    await ensure();
    const started = now();
    const rows = await loadRows(campaign);
    const todo = rows.filter((r) => !r.measured && !r.linkState);
    let stopped = null;
    if (todo.length) {
        const noId = todo.filter((r) => !r.messageId);
        const key = await deliveryKeyOf(campaign.clubId, todo);
        const save = async (list) => {
            if (!list.length) return;
            await db.query(`UPDATE "EmailSendDelivery" d SET "linkState" = x.state FROM unnest($1::text[], $2::text[]) AS x(rid, state) WHERE d.rid = x.rid`,
                [list.map(([r]) => r.id), list.map(([, s]) => s)]);
            for (const [r, s] of list) r.linkState = s;
        };
        if (key.reason) stopped = key.reason;
        else {
            await save(noId.map((r) => [r, 'unknown']));
            for (const r of noId) r.linkState = 'unknown';
            const queue = todo.filter((r) => r.messageId);
            let misses = 0;
            while (queue.length && !stopped && now() - started < budgetMs) {
                const turn = now();
                const batch = queue.splice(0, PARALLEL);
                const answers = await Promise.all(batch.map(async (r) => [r, await get(key.apiKey, `/emails/${encodeURIComponent(r.messageId)}`)]));
                const done = []; let slow = false;
                for (const [r, a] of answers) {
                    if (a.ok) done.push([r, linkStateOf(a.data?.html)]);
                    else if (a.status === 404) done.push([r, 'unknown']);
                    else if (a.status === 401 || a.status === 403) stopped = 'La credencial de Resend es de «sólo envío» y no permite leer los correos enviados.';
                    else { queue.push(r); slow = true; }
                }
                await save(done);
                misses = done.length ? 0 : misses + 1;
                if (misses >= 4 && !stopped) stopped = 'El proveedor no contestó.';
                await wait(slow ? roundMs * 2.4 : Math.max(0, roundMs - (now() - turn)));
            }
        }
    }
    return view(campaign, rows, await existingOf(campaign), { stopped });
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** El aviso va arriba de todo, en el correo y en el diseño del editor visual. */
export const withNotice = ({ content, design }, notice) => {
    const text = String(notice || '').trim().slice(0, NOTICE_MAX);
    if (!text) return { content, design };
    const html = `<div style="max-width:600px;margin:0 auto 16px;padding:14px 18px;background:#EEF4FB;border-radius:8px;font-family:'Open Sans',Arial,sans-serif;font-size:15px;line-height:1.5;color:#17458F;text-align:center">${esc(text).replace(/\n/g, '<br>')}</div>`;
    const body = /<body[^>]*>/i.exec(String(content));
    const at = body ? body.index + body[0].length : 0;
    let next = design;
    try {
        const d = JSON.parse(design);
        if (Array.isArray(d?.blocks)) next = JSON.stringify({ ...d, blocks: [{ id: randomUUID(), type: 'text', text, align: 'center', color: '#17458F', size: 15 }, ...d.blocks] });
    } catch { /* sin diseño visual: sólo el HTML */ }
    return { content: content.slice(0, at) + html + content.slice(at), design: next };
};

const fail = (status, message, extra) => Object.assign(new Error(message), { status, extra });

/** Deja lista (en borrador) la campaña de corrección con su listado interno. */
export const prepareRepair = async (campaignId, clubId, { subject, notice, userId = null } = {}) => {
    await ensure();
    const campaign = await prisma.emailCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.clubId !== clubId || excluded(campaign.id)) throw fail(404, 'Campaña no encontrada');
    const existing = await existingOf(campaign);
    if (existing && existing.status !== 'draft') throw fail(409, 'La corrección de esta campaña ya se preparó y no está en borrador. Búscala en la lista de campañas.', { existing });
    const { contactIds } = verdict(await loadRows(campaign));
    if (!contactIds.length) throw fail(409, 'No hay destinatarios afectados a quienes escribirles.');

    const id = repairIdOf(campaign.id);
    const name = `${campaign.name} · enlaces corregidos`.slice(0, 160);
    const useB = campaign.abWinner === 'B';
    const mail = withNotice({ content: (useB && campaign.variantContent) || campaign.content, design: useB && campaign.variantContent ? null : campaign.design }, notice);
    const data = {
        name, subject: String(subject || '').trim().slice(0, 250) || (useB && campaign.variantSubject) || campaign.subject,
        preheader: (useB && campaign.variantPreheader) || campaign.preheader, content: mail.content, design: mail.design || null,
        fromName: campaign.fromName, fromEmail: campaign.fromEmail, replyTo: campaign.replyTo, senderIdentityId: campaign.senderIdentityId,
        audience: 'list', listId: id, listIds: [id],
    };
    await prisma.$transaction(async (tx) => {
        await tx.crmList.upsert({
            where: { id },
            create: { id, clubId, name, description: 'Recibieron la campaña con el enlace dañado.', tags: [], siteIds: [], metadata: JSON.stringify({ prefsHidden: true }) },
            update: { name },
        });
        await tx.contactListMember.deleteMany({ where: { listId: id } });
        await tx.contactListMember.createMany({ data: contactIds.map((contactId) => ({ listId: id, contactId })), skipDuplicates: true });
        if (existing) {
            const r = await tx.emailCampaign.updateMany({ where: { id, clubId, status: 'draft' }, data });
            if (!r.count) throw fail(409, 'La corrección de esta campaña ya se está enviando.');
        } else await tx.emailCampaign.create({ data: { ...data, id, clubId, status: 'draft', createdById: userId } });
    }, { timeout: 30000 });
    return { id, name, recipients: contactIds.length };
};
