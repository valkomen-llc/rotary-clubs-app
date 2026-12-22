// ════════════════════════════════════════════════════════════════════
// Las notificaciones de documentación como CAMPAÑAS — v4.1466.0
//
// Cada envío de «Notificaciones de documentación» (un lote: `batchId` de
// `ProjectDocumentReminder`) queda registrado como una campaña de correo del
// sitio de la Feria en «Marketing por Correo → Campañas», con sus
// destinatarios y el estado de cada uno. Es el histórico: sirve para la
// trazabilidad de lo que se envió.
//
//   · id determinista `docrem-<batchId>` y destinatarios `docrem-<reminderId>`:
//     registrar dos veces el mismo lote no duplica nada (idempotente);
//   · audiencia `notification`: la campaña es un REGISTRO, no se vuelve a
//     enviar, editar ni borrar desde Marketing (el envío y el reintento viven
//     en la herramienta de notificaciones, que respeta intervalos y topes);
//   · los lotes enviados antes de v4.1466 se registran al abrir las campañas
//     del sitio de la Feria (`backfillReminderCampaigns`).
// Sólo el canal correo: WhatsApp queda en el registro de envíos de la
// herramienta.
// ════════════════════════════════════════════════════════════════════
import db from './db.js';
import { PROJECT_FAIR_CLUB_ID } from './siteModulesSpec.js';

export const NOTIFICATION_AUDIENCE = 'notification';
export const reminderCampaignId = (batchId) => `docrem-${String(batchId).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 80)}`;
export const reminderRecipientId = (reminderId) => `docrem-${String(reminderId).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 80)}`;

const FOCUS_LABEL = { presentation: 'Presentación pendiente', video: 'Video pendiente', both: 'Presentación y video pendientes' };
export const focusLabelOf = (focus) => FOCUS_LABEL[focus] || 'Documentación pendiente';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const dateBogota = (d) => {
    try {
        return new Date(d).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return ''; }
};

/** El nombre de la campaña: qué se pidió y cuándo (hora de Bogotá). */
export const reminderCampaignName = (focus, at) => `Notificación de documentación · ${focusLabelOf(focus)} · ${dateBogota(at)}`;

/**
 * Contenido para un lote del que no se guardó el HTML (los enviados antes de
 * v4.1466): un resumen fiel de lo registrado, sin inventar el correo.
 */
export const summaryHtmlOf = (rows) => {
    const items = rows.map(r => {
        const projects = (r.snapshot?.projects || []).map(p => `${esc(p.publicRef || '')} ${esc(p.projectName || '')}`.trim()).join('; ');
        return `<li><strong>${esc(r.recipient)}</strong>${r.recipientName ? ` · ${esc(r.recipientName)}` : ''} — ${projects || 'sin detalle'} (${r.status === 'sent' ? 'enviado' : r.status === 'failed' ? 'fallido' : esc(r.status)})</li>`;
    }).join('');
    return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1F2937"><p>Registro de la notificación de documentación enviada desde «Postulación de Proyectos → Notificaciones de documentación». El correo de cada responsable se armó con sus proyectos; aquí queda el detalle de a quién se envió.</p><ul>${items}</ul></div>`;
};

// `queued` = todavía saliendo: ni enviado ni fallido.
const recipientStatusOf = (s) => (s === 'sent' ? 'sent' : s === 'queued' ? 'sending' : 'failed');

/**
 * v4.1469 — Deja la fila del destinatario ANTES de enviar: el píxel y los
 * enlaces de seguimiento buscan ese registro, y sin él la apertura se pierde.
 * El primero del lote crea la campaña. Devuelve el id de seguimiento, o null.
 */
export const registerReminderRecipient = async ({ batchId, reminderId, email, first = false, clubId = PROJECT_FAIR_CLUB_ID }) => {
    const rid = reminderRecipientId(reminderId);
    if (first) return (await mirrorReminderBatch(batchId, { clubId })) ? rid : null;
    await db.query(
        `INSERT INTO "EmailCampaignRecipient" (id, "campaignId", "clubId", email, status, "createdAt")
         VALUES ($1, $2, $3, $4, 'sending', NOW()) ON CONFLICT (id) DO NOTHING`,
        [rid, reminderCampaignId(batchId), clubId, email]);
    return rid;
};

/**
 * Registra (o actualiza) un lote como campaña del sitio de la Feria.
 * `sample` = { subject, html } del primer correo, cuando se conoce.
 * Devuelve el id de la campaña, o null si el lote no tiene correos.
 */
export const mirrorReminderBatch = async (batchId, { sample = null, clubId = PROJECT_FAIR_CLUB_ID } = {}) => {
    if (!batchId) return null;
    const { rows } = await db.query(
        `SELECT id, recipient, "recipientName", status, subject, snapshot, "actorId", "sentAt", "createdAt"
           FROM "ProjectDocumentReminder" WHERE "batchId" = $1 AND COALESCE(channel, 'email') = 'email' ORDER BY "createdAt" ASC`, [batchId]);
    if (!rows.length) return null;
    const id = reminderCampaignId(batchId);
    const focus = rows[0].snapshot?.focus || null;
    const sent = rows.filter(r => r.status === 'sent').length;
    const failed = rows.filter(r => r.status === 'failed').length;
    const firstAt = rows[0].createdAt;
    const sentAt = rows.map(r => r.sentAt).filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[0] || null;
    const subject = String(sample?.subject || rows[0].subject || focusLabelOf(focus)).slice(0, 200);
    const content = sample?.html ? String(sample.html) : null;
    await db.query(
        `INSERT INTO "EmailCampaign" (id, "clubId", name, subject, content, audience, status, "totalRecipients", "sentCount", "failedCount", "sentAt", "createdById", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, 'sent', $7, $8, $9, $10, $11, $12, NOW())
         ON CONFLICT (id) DO UPDATE SET
            "totalRecipients" = EXCLUDED."totalRecipients", "sentCount" = EXCLUDED."sentCount", "failedCount" = EXCLUDED."failedCount",
            "sentAt" = COALESCE("EmailCampaign"."sentAt", EXCLUDED."sentAt"),
            content = CASE WHEN $13::boolean THEN EXCLUDED.content ELSE "EmailCampaign".content END,
            subject = CASE WHEN $13::boolean THEN EXCLUDED.subject ELSE "EmailCampaign".subject END,
            "updatedAt" = NOW()`,
        [id, clubId, reminderCampaignName(focus, firstAt), subject, content || summaryHtmlOf(rows), NOTIFICATION_AUDIENCE,
            rows.length, sent, failed, sentAt, rows[0].actorId || null, firstAt, !!content]);
    for (const r of rows) {
        await db.query(
            `INSERT INTO "EmailCampaignRecipient" (id, "campaignId", "clubId", email, status, "createdAt")
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status`,
            [reminderRecipientId(r.id), id, clubId, r.recipient, recipientStatusOf(r.status), r.sentAt || r.createdAt]);
    }
    return id;
};

/**
 * Los lotes de correo que todavía no tienen su campaña (los anteriores a
 * v4.1466, o uno cuyo registro falló) se registran. Acotado por llamada.
 */
export const backfillReminderCampaigns = async ({ limit = 50 } = {}) => {
    const { rows } = await db.query(
        `SELECT r."batchId" FROM "ProjectDocumentReminder" r
          WHERE COALESCE(r.channel, 'email') = 'email'
            AND NOT EXISTS (SELECT 1 FROM "EmailCampaign" c WHERE c.id = 'docrem-' || r."batchId")
          GROUP BY r."batchId" ORDER BY MIN(r."createdAt") ASC LIMIT $1`, [limit]).catch(() => ({ rows: [] }));
    let n = 0;
    for (const { batchId } of rows) {
        if (await mirrorReminderBatch(batchId).catch((e) => { console.warn('[docrem-campaign] lote', batchId, e?.message); return null; })) n += 1;
    }
    return n;
};

/** ¿Es una campaña-registro de notificaciones? (no se envía, edita ni borra) */
export const isNotificationCampaign = (c) => c?.audience === NOTIFICATION_AUDIENCE;

export default { mirrorReminderBatch, backfillReminderCampaigns, reminderCampaignId, isNotificationCampaign, NOTIFICATION_AUDIENCE };
