import { publicOriginOf, safeOrigin } from '../lib/publicOrigin.js';
import { backfillReminderCampaigns, isNotificationCampaign } from '../lib/documentReminderCampaign.js';
import { checkReminderDelivery, reminderDeliveryDetail } from '../lib/documentReminderDelivery.js';
import { PROJECT_FAIR_CLUB_ID } from '../lib/siteModulesSpec.js';
import { randomUUID } from 'crypto';
import prisma from '../lib/prisma.js';
import db from '../lib/db.js';
import { refreshSmartLists } from '../lib/crmSmartLists.js';
// v4.1442 — el sitio de la petición ya no cae al central para quien no es
// administrador de la plataforma (`emailMarketingTenant.js`).
import { recordRecipientActivity, checkCampaignDelivery, linkKey } from '../lib/emailRecipientActivity.js';
import { resolveMarketingClubId as resolveClubId } from '../lib/emailMarketingTenant.js';
import { getSiteSender } from '../lib/siteEmailSender.js';
import {
    ensureEmailProviderSchema, getSendState, markClaimed, recordSendResult, acceptedToday,
    deliveryTotals, setProviderStatus, audit as providerAudit,
} from '../lib/emailProviderStore.js';
import { buildCrmScopes, renderWithDefaults, findUnknownVars, fillLinkVars } from '../lib/contentActivationVariables.js';
import { resolveInstitutionalSegment } from '../lib/institutionalCrm.js';
import { SENDABLE_STATUSES } from '../lib/emailContactsSpec.js';

// v4.438 — Sistema de Email Marketing (campañas tipo Mailchimp).
// Reutiliza la audiencia del CRM (CrmContact/CrmList) y EmailService (Resend/SMTP)
// para enviar. Cada campaña queda scopeada a un sitio (clubId) y respeta el opt-out.
console.log('[emailMarketingController] v4.1475.0 — los enlaces de cada correo salen siempre con un dominio público, también desde la cola');

// resolveClubId se comparte con el CRM (crmController) para operar sobre el MISMO sitio
// que el Directorio CRM: admins sin clubId en el token caen al Platform Club (Origen).

const isValidEmail = (e) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

// ─── Variables por destinatario (v4.1167) ──────────────────────────────
// Catálogo centralizado (`contentActivationVariables`): `{{contact.first_name}}`,
// `{{club.name}}`, `{{campaign.name}}`, `|default`, etc. Sin variables no hay
// sustitución y el contenido sale idéntico que antes (compatibilidad total).

// Ámbitos para un contacto + campaña + sitio. El club se lee una vez por
// envío, no por contacto.
const scopesForSend = async (clubId, campaign) => {
  const club = await prisma.club.findUnique({
    where: { id: clubId }, select: { name: true, city: true, country: true, district: true },
  }).catch(() => null);
  return { club: club || {}, campaign: { name: campaign?.name || '', url: '' } };
};

const scopesForContact = (contact, ctx, campaign) => buildCrmScopes({
  contact,
  club: ctx.club || {},
  districtName: contact?.district || ctx.club?.district || '',
  campaign: { ...(ctx.campaign || {}), name: campaign?.name || ctx.campaign?.name || '' },
});

/** Sustituye asunto/contenido/preheader para UN destinatario (escapando). */
const personalizeEmail = (parts, scopes) => {
  const out = {};
  let missing = [];
  for (const k of ['subject', 'content', 'preheader']) {
    if (parts[k] === undefined || parts[k] === null) continue;
    const r = renderWithDefaults(String(parts[k]), scopes, { deferLinks: true });
    out[k] = r.text;
    missing = [...missing, ...r.missing];
  }
  return { ...out, missing: [...new Set(missing)] };
};

/** Variables desconocidas en toda la pieza (incluidas variantes A/B). */
export const unknownVarsInCampaign = (campaign) => {
  const textos = [
    campaign.subject, campaign.content, campaign.preheader,
    campaign.variantSubject, campaign.variantPreheader, campaign.variantContent,
  ].filter(Boolean).join('\n');
  return findUnknownVars(textos);
};

/** Nombre de la copia (duplicar): "X" → "X (copia)" → "X (copia 2)"… */
export const duplicateCampaignName = (base) => {
  const b = String(base || 'Campaña');
  return /\((copia)(?:\s(\d+))?\)$/.test(b)
    ? b.replace(/\((copia)(?:\s(\d+))?\)$/, (_, c, n) => `(${c} ${n ? Number(n) + 1 : 2})`)
    : `${b} (copia)`;
};

// Resuelve los destinatarios reales (contactos con email válido, activos y sin baja).
const resolveRecipients = async (clubId, audience, listId, tag, listIds, institutionalSegment = null) => {
    let contacts;
    if (audience === 'institutional') {
        // Segmento institucional dinámico: club confirmado, cargo, distrito,
        // estado de plataforma o completitud del Directorio. Se recalcula al
        // enviar; nunca se guarda una lista fija de contactos.
        if (!institutionalSegment) {
            contacts = [];
        } else {
            const segment = await resolveInstitutionalSegment(clubId, institutionalSegment);
            contacts = segment.error ? [] : segment.contacts;
        }
    } else if (audience === 'list') {
        // Acepta una o varias listas del CRM. Valida que sean propias o compartidas con
        // este sitio (siteIds), y toma sus miembros sin filtrar por el club del contacto
        // (para soportar listas vinculadas por otro sitio, ej. un distrito).
        const ids = [...new Set([...(Array.isArray(listIds) ? listIds : []), ...(listId ? [listId] : [])].filter(Boolean))];
        if (!ids.length) {
            contacts = [];
        } else {
            const accessible = await prisma.crmList.findMany({
                where: { id: { in: ids }, OR: [{ clubId }, { siteIds: { has: clubId } }] },
                select: { id: true },
            });
            const okIds = accessible.map((l) => l.id);
            if (!okIds.length) {
                contacts = [];
            } else {
                // v4.1485 — Lista inteligente: al día antes de contar o enviar.
                await refreshSmartLists({ listIds: okIds, strict: true });
                const members = await prisma.contactListMember.findMany({
                    where: { listId: { in: okIds } },
                    include: { contact: true },
                });
                const seenC = new Set();
                contacts = members
                    .map((m) => m.contact)
                    // v4.1472: estar en un listado no suscribe a nadie. Quien está
                    // pendiente de confirmar o desuscrito no recibe, igual que en
                    // «Todos los contactos» y «Por etiqueta».
                    .filter((c) => c && SENDABLE_STATUSES.includes(c.status))
                    .filter((c) => { if (!c || seenC.has(c.id)) return false; seenC.add(c.id); return true; });
            }
        }
    } else if (audience === 'tag' && tag) {
        contacts = await prisma.crmContact.findMany({
            // Incluye tanto 'active' como 'subscribed': el CRM crea contactos con
            // status 'subscribed' y antes quedaban excluidos del envío (v4.568).
            where: { clubId, status: { in: ['active', 'subscribed'] }, archivedAt: null, tags: { has: tag } },
        });
    } else {
        contacts = await prisma.crmContact.findMany({
            where: { clubId, status: { in: ['active', 'subscribed'] }, archivedAt: null },
        });
    }
    // La baja es de la PERSONA, no de la ficha: si el mismo correo está dos veces
    // en el sitio y una se dio de baja, no se le escribe por la otra (v4.1472).
    const optedOut = new Set((await db.query(
        `SELECT DISTINCT lower(trim(email)) AS e FROM "WhatsAppContact" WHERE "clubId" = $1 AND "optedOutAt" IS NOT NULL AND email IS NOT NULL`, [clubId]
    )).rows.map((r) => r.e));
    // Email válido, no archivado, no dado de baja. Deduplica por email.
    const seen = new Set();
    return contacts.filter((c) => {
        if (c.archivedAt) return false;
        if (c.optedOutAt) return false;
        if (!isValidEmail(c.email)) return false;
        const key = c.email.trim().toLowerCase();
        if (optedOut.has(key)) return false;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
};

// GET /  — lista de campañas del sitio (las archivadas solo con ?includeArchived=1)
export const listCampaigns = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        if (!clubId) return res.json([]);
        // Sitio de la Feria (v4.1466): los envíos de «Notificaciones de
        // documentación» que aún no tengan su campaña-registro se registran.
        if (clubId === PROJECT_FAIR_CLUB_ID) {
            await backfillReminderCampaigns().catch((e) => console.warn('[emailMarketing] registrar notificaciones de documentación:', e?.message));
        }
        const where = { clubId };
        if (req.query.includeArchived !== '1') {
            where.status = { not: 'archivada' };
        }
        const campaigns = await prisma.emailCampaign.findMany({
            where,
            orderBy: { createdAt: 'desc' },
        });
        res.json(campaigns);
    } catch (error) {
        console.error('[emailMarketing] listCampaigns:', error);
        res.status(500).json({ error: 'Error al cargar las campañas' });
    }
};

const AUDIENCE_PREVIEW_MAX = 200;

// GET /audience — conteo de destinatarios para una selección (preview)
export const previewAudience = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        if (!clubId) return res.json({ count: 0 });
        const { audience = 'all', listId, segmentTag, listIds, institutionalSegment } = req.query;
        const listIdsArr = typeof listIds === 'string' ? listIds.split(',').filter(Boolean) : (Array.isArray(listIds) ? listIds : []);
        const recipients = await resolveRecipients(clubId, audience, listId || null, segmentTag || null, listIdsArr, institutionalSegment || null);
        // De qué sitio son y quiénes (v4.1473): el envío usa esta misma función.
        const site = (await db.query('SELECT name FROM "Club" WHERE id = $1 LIMIT 1', [clubId])).rows[0];
        res.json({
            count: recipients.length,
            siteName: site?.name || '',
            recipients: recipients.slice(0, AUDIENCE_PREVIEW_MAX).map((c) => ({
                name: [c.name, c.lastName].filter(Boolean).join(' ').trim(),
                email: String(c.email).trim(),
            })),
        });
    } catch (error) {
        console.error('[emailMarketing] previewAudience:', error);
        res.status(500).json({ error: 'Error al calcular la audiencia' });
    }
};

// GET /:id
export const getCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const campaign = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!campaign || campaign.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        res.json(campaign);
    } catch (error) {
        console.error('[emailMarketing] getCampaign:', error);
        res.status(500).json({ error: 'Error al cargar la campaña' });
    }
};

// POST /
export const createCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        if (!clubId) return res.status(400).json({ error: 'No hay un sitio asociado a esta campaña' });
        const { name, subject, fromName, fromEmail, replyTo, senderIdentityId, preheader, content, design, audience, listId, listIds, segmentTag, institutionalSegment,
            abEnabled, variantSubject, variantPreheader, variantContent, abSamplePct, abWindowHours, abMetric } = req.body;
        if (!name || !subject || !content) {
            return res.status(400).json({ error: 'Nombre, asunto y contenido son obligatorios' });
        }
        const aud = ['list', 'tag', 'institutional'].includes(audience) ? audience : 'all';
        if (aud === 'institutional' && !institutionalSegment) {
            return res.status(400).json({ error: 'Elige un segmento institucional para la campaña.' });
        }
        const listIdsClean = aud === 'list'
            ? [...new Set([...(Array.isArray(listIds) ? listIds : []), ...(listId ? [listId] : [])].filter(Boolean))]
            : [];
        const ab = !!abEnabled;
        const campaign = await prisma.emailCampaign.create({
            data: {
                clubId,
                name,
                subject,
                fromName: fromName || null,
                fromEmail: fromEmail || null,
                replyTo: replyTo || null,
                senderIdentityId: senderIdentityId || null,
                preheader: preheader || null,
                content,
                design: design || null,
                audience: aud,
                listId: aud === 'list' ? (listIdsClean[0] || null) : null,
                listIds: listIdsClean,
                segmentTag: aud === 'tag' ? (segmentTag || null) : null,
                institutionalSegment: aud === 'institutional' ? (institutionalSegment || null) : null,
                abEnabled: ab,
                variantSubject: ab ? (variantSubject || null) : null,
                variantPreheader: ab ? (variantPreheader || null) : null,
                variantContent: ab ? (variantContent || null) : null,
                abSamplePct: ab ? (Number(abSamplePct) || 30) : null,
                abWindowHours: ab ? (Number(abWindowHours) || 4) : null,
                abMetric: ab ? (abMetric === 'clicks' ? 'clicks' : 'opens') : null,
                status: 'draft',
                createdById: req.user?.id || null,
            },
        });
        res.status(201).json(campaign);
    } catch (error) {
        console.error('[emailMarketing] createCampaign:', error);
        res.status(500).json({ error: 'Error al crear la campaña' });
    }
};

// PUT /:id — solo borradores
export const updateCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const existing = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!existing || existing.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        if (!['draft', 'scheduled', 'failed'].includes(existing.status)) {
            return res.status(400).json({ error: 'Solo se pueden editar campañas en borrador o programadas' });
        }
        const { name, subject, fromName, fromEmail, replyTo, senderIdentityId, preheader, content, design, audience, listId, listIds, segmentTag, institutionalSegment,
            abEnabled, variantSubject, variantPreheader, variantContent, abSamplePct, abWindowHours, abMetric } = req.body;
        const aud = audience !== undefined ? (['list', 'tag', 'institutional'].includes(audience) ? audience : 'all') : undefined;
        if (aud === 'institutional' && !institutionalSegment && !existing.institutionalSegment) {
            return res.status(400).json({ error: 'Elige un segmento institucional para la campaña.' });
        }
        const listIdsClean = aud === 'list'
            ? [...new Set([...(Array.isArray(listIds) ? listIds : []), ...(listId ? [listId] : [])].filter(Boolean))]
            : [];
        const campaign = await prisma.emailCampaign.update({
            where: { id: req.params.id },
            data: {
                ...(name !== undefined && { name }),
                ...(subject !== undefined && { subject }),
                ...(fromName !== undefined && { fromName: fromName || null }),
                ...(fromEmail !== undefined && { fromEmail: fromEmail || null }),
                ...(replyTo !== undefined && { replyTo: replyTo || null }),
                ...(senderIdentityId !== undefined && { senderIdentityId: senderIdentityId || null }),
                ...(preheader !== undefined && { preheader: preheader || null }),
                ...(content !== undefined && { content }),
                ...(design !== undefined && { design: design || null }),
                ...(aud !== undefined && { audience: aud }),
                ...(aud !== undefined && { listId: aud === 'list' ? (listIdsClean[0] || null) : null }),
                ...(aud !== undefined && { listIds: listIdsClean }),
                ...(aud !== undefined && { segmentTag: aud === 'tag' ? (segmentTag || null) : null }),
                ...(aud !== undefined && {
                    institutionalSegment: aud === 'institutional'
                        ? (institutionalSegment || existing.institutionalSegment || null)
                        : null
                }),
                ...(abEnabled !== undefined && {
                    abEnabled: !!abEnabled,
                    variantSubject: abEnabled ? (variantSubject || null) : null,
                    variantPreheader: abEnabled ? (variantPreheader || null) : null,
                    variantContent: abEnabled ? (variantContent || null) : null,
                    abSamplePct: abEnabled ? (Number(abSamplePct) || 30) : null,
                    abWindowHours: abEnabled ? (Number(abWindowHours) || 4) : null,
                    abMetric: abEnabled ? (abMetric === 'clicks' ? 'clicks' : 'opens') : null,
                }),
            },
        });
        res.json(campaign);
    } catch (error) {
        console.error('[emailMarketing] updateCampaign:', error);
        res.status(500).json({ error: 'Error al actualizar la campaña' });
    }
};

// DELETE /:id
export const deleteCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const existing = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!existing || existing.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        if (isNotificationCampaign(existing)) {
            return res.status(409).json({ error: 'Es el registro de una notificación de documentación: se conserva para la trazabilidad. Los envíos y reintentos se hacen desde Postulación de Proyectos → Notificaciones de documentación.' });
        }
        await prisma.emailCampaign.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (error) {
        console.error('[emailMarketing] deleteCampaign:', error);
        res.status(500).json({ error: 'Error al eliminar la campaña' });
    }
};

// Tope de seguridad para no exceder el límite de tiempo del serverless (Vercel 120s).
const MAX_RECIPIENTS_PER_SEND = 500;

// Reescribe los links del cuerpo para pasar por el endpoint de tracking de clics.
const wrapLinks = (html, rid, baseUrl) =>
    html.replace(/href="(https?:\/\/[^"]+)"/gi, (_m, url) =>
        `href="${baseUrl}/api/public/em/c/${rid}?u=${encodeURIComponent(url)}"`);

const buildEmailHtml = (contentHtml, preheaderText, rid, contact, origin) => {
    // Última puerta: ningún correo sale con la dirección interna del despliegue.
    const baseUrl = safeOrigin(origin);
    const unsubscribeUrl = `${baseUrl}/api/public/unsubscribe?cid=${contact.id}`;
    const preferencesUrl = `${baseUrl}/api/public/preferences?cid=${contact.id}`;
    // El pie de la plantilla trae {{unsubscribe_url}}: aquí recibe el enlace
    // real de ESTE contacto (v4.1451.0).
    const trackedContent = wrapLinks(fillLinkVars(contentHtml, { unsubscribeUrl, preferencesUrl }), rid, baseUrl);
    const pixel = `<img src="${baseUrl}/api/public/em/o/${rid}" width="1" height="1" alt="" style="display:none">`;
    const preheader = preheaderText
        ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${preheaderText}</div>`
        : '';
    const footer = `
        <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb;font-size:12px;color:#9ca3af;text-align:center;font-family:Arial,sans-serif">
            <p>Recibes este correo porque estás en la base de contactos de este sitio.</p>
            <p><a href="${preferencesUrl}" style="color:#9ca3af;text-decoration:underline">Gestionar preferencias</a> · <a href="${unsubscribeUrl}" style="color:#9ca3af;text-decoration:underline">Cancelar suscripción</a></p>
        </div>`;
    return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f3f4f6">
        ${preheader}
        <div style="max-width:600px;margin:0 auto;padding:24px;background:#ffffff">
            ${trackedContent}
            ${footer}
        </div>
        ${pixel}
    </body></html>`;
};

// ════════════════════════════════════════════════════════════════════
// LA PUERTA DE ENVÍO (v4.1442)
//
// Antes de mover una campaña se pregunta al sitio DUEÑO si puede enviar. Un
// sitio sin proveedor propio conectado (ni envío delegado por el
// administrador central) prepara sus campañas, pero no las ejecuta. No hay
// respaldo automático al proveedor central.
// ════════════════════════════════════════════════════════════════════
const assertCanSend = async (clubId) => {
    const sender = await getSiteSender(clubId);
    if (!sender.ok) {
        const err = new Error(sender.reason || 'El sitio no tiene un proveedor de correo listo para enviar.');
        err.code = 'PROVIDER_NOT_READY';
        err.providerCode = sender.code;
        throw err;
    }
    return sender;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Reclama la campaña de forma ATÓMICA: dos clics (o el clic y el cron a la
 *  vez) no producen dos envíos. Devuelve false si otro ya la tomó. */
const claimCampaign = async (id, fromStatuses) => {
    const r = await db.query(
        `UPDATE "EmailCampaign" SET status = 'sending', "updatedAt" = NOW() WHERE id = $1 AND status = ANY($2::text[]) RETURNING id`,
        [id, fromStatuses]
    );
    return r.rowCount === 1;
};

// Envía un asunto/contenido concreto a una lista de contactos, registrando un
// EmailCampaignRecipient por cada uno (con la variante indicada). Lo usan la
// fase de prueba A/B y el envío del ganador (muestras acotadas, síncronas).
// El emisor es el del sitio DUEÑO de la campaña.
const sendToContacts = async ({ clubId, campaignId, contacts, subject, content, preheader, variant, baseUrl, userId, campaign, scopesCtx, sender: givenSender }) => {
    let sent = 0;
    let failed = 0;
    const rows = [];
    const sender = givenSender || await assertCanSend(clubId);
    const gap = Math.ceil(1000 / (sender.ratePerSecond || 4));
    for (const contact of contacts) {
        const rid = randomUUID();
        const personal = personalizeEmail(
            { subject, content, preheader },
            scopesForContact(contact, scopesCtx || {}, campaign || {})
        );
        const html = buildEmailHtml(personal.content ?? content, personal.preheader ?? preheader, rid, contact, baseUrl);
        const started = Date.now();
        const result = await sender.send({
            to: contact.email.trim(),
            subject: personal.subject ?? subject,
            html,
            userId: userId || null,
            fromEmail: campaign?.fromEmail || undefined,
            fromName: campaign?.fromName || undefined,
            replyTo: campaign?.replyTo || undefined,
            idempotencyKey: `em-${rid}`,
        });
        const ok = !!result?.success;
        if (ok) sent += 1; else failed += 1;
        rows.push({
            id: rid, campaignId, clubId, contactId: contact.id,
            email: contact.email.trim(), status: ok ? 'sent' : 'failed', variant: variant || null,
        });
        await recordSendResult({ rid, clubId, campaignId, provider: sender.provider, mode: sender.mode, messageId: result?.messageId, ok, error: result?.error });
        // Credencial rechazada: seguir sería fallarle a todos.
        if (!ok && result?.kind === 'auth') {
            if (sender.mode === 'own') await setProviderStatus(clubId, { status: 'error', error: result.error, action: 'provider_rejected' });
            break;
        }
        const wait = gap - (Date.now() - started);
        if (wait > 0) await sleep(wait);
    }
    if (rows.length) await prisma.emailCampaignRecipient.createMany({ data: rows, skipDuplicates: true });
    if (!givenSender) await sender.close?.();
    return { sent, failed };
};

// ════════════════════════════════════════════════════════════════════
// LA COLA DE ENVÍO (v4.1442)
//
// Una campaña ya no se envía entera dentro de la petición del navegador.
// Al enviarla se MATERIALIZA su audiencia como filas «queued» de
// "EmailCampaignRecipient" (cada una con el `clubId` dueño) y la cola las va
// drenando:
//
//   · Reclamo por fila con `FOR UPDATE SKIP LOCKED`: dos procesos nunca
//     toman al mismo destinatario → no hay correos duplicados.
//   · Cada fila guarda su resultado: trazabilidad por destinatario.
//   · Si la función se corta, lo no reclamado sigue «queued» y el cron lo
//     retoma. Lo que quedó a medias («sending» viejo) se marca fallido con
//     «resultado incierto» y NO se reenvía.
//   · El emisor se resuelve por el `clubId` de la CAMPAÑA, nunca por el
//     sitio abierto en pantalla.
//   · Reparto por turnos entre campañas: una campaña grande de un sitio no
//     deja esperando a las de los demás.
//   · Ritmo y tope diario del proveedor de cada sitio.
// ════════════════════════════════════════════════════════════════════
const QUEUE_CLAIM_SIZE = 20;
const STALE_CLAIM_MINUTES = 15;

/** Recalcula los contadores de la campaña desde sus filas y, si ya no queda
 *  nada por enviar, la cierra. Idempotente. */
const settleCampaign = async (campaignId) => {
    const r = await db.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
                COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
                COUNT(*) FILTER (WHERE status IN ('queued', 'sending'))::int AS pending
         FROM "EmailCampaignRecipient" WHERE "campaignId" = $1`,
        [campaignId]
    );
    const c = r.rows[0] || { sent: 0, failed: 0, pending: 0 };
    if (c.pending > 0) {
        await db.query(`UPDATE "EmailCampaign" SET "sentCount" = $2, "failedCount" = $3, "updatedAt" = NOW() WHERE id = $1`, [campaignId, c.sent, c.failed]);
        return { ...c, done: false };
    }
    await db.query(
        `UPDATE "EmailCampaign" SET "sentCount" = $2, "failedCount" = $3,
            status = CASE WHEN status = 'sending' THEN $4 ELSE status END,
            "sentAt" = CASE WHEN status = 'sending' AND $2 > 0 THEN NOW() ELSE "sentAt" END,
            "scheduledAt" = NULL, "updatedAt" = NOW()
         WHERE id = $1`,
        [campaignId, c.sent, c.failed, c.sent > 0 ? 'sent' : 'failed']
    );
    return { ...c, done: true };
};

/** Detiene una campaña a mitad de camino (proveedor caído o credencial
 *  rechazada). Lo pendiente se conserva: «reintentar» la retoma sin repetir a
 *  quien ya la recibió. */
const pauseCampaign = async (campaign, reason) => {
    await db.query(`UPDATE "EmailCampaignRecipient" SET status = 'queued' WHERE "campaignId" = $1 AND status = 'sending'`, [campaign.id]);
    await db.query(`UPDATE "EmailCampaign" SET status = 'failed', "updatedAt" = NOW() WHERE id = $1 AND status = 'sending'`, [campaign.id]);
    await providerAudit(campaign.clubId, 'campaign_paused', null, { campaignId: campaign.id, name: campaign.name, reason: String(reason || '').slice(0, 300) });
    console.warn(`[emailMarketing] campaña ${campaign.id} detenida: ${reason}`);
};

/**
 * Drena la cola de UNA campaña hasta `deadline` o `maxRows`.
 * Devuelve { processed, sent, failed, pending, paused, deferred }.
 */
export const drainCampaign = async (campaignId, { baseUrl, deadline, maxRows = Infinity, userId = null } = {}) => {
    const out = { processed: 0, sent: 0, failed: 0, pending: 0, paused: false, deferred: null };
    const campaign = await prisma.emailCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.status !== 'sending') return out;
    const clubId = campaign.clubId; // el DUEÑO: de aquí sale el proveedor

    const sender = await getSiteSender(clubId);
    if (!sender.ok) {
        await pauseCampaign(campaign, sender.reason);
        return { ...out, paused: true, deferred: sender.reason };
    }
    const scopesCtx = await scopesForSend(clubId, campaign);
    const gap = Math.ceil(1000 / (sender.ratePerSecond || 4));
    let sentToday = sender.dailyLimit ? await acceptedToday(clubId) : 0;

    try {
        while (Date.now() < deadline && out.processed < maxRows) {
            if (sender.dailyLimit && sentToday >= sender.dailyLimit) {
                out.deferred = `Tope diario del sitio alcanzado (${sender.dailyLimit}). El resto sale mañana.`;
                break;
            }
            const room = Math.min(QUEUE_CLAIM_SIZE, maxRows - out.processed, sender.dailyLimit ? sender.dailyLimit - sentToday : QUEUE_CLAIM_SIZE);
            const claimed = await db.query(
                `WITH picked AS (
                    SELECT id FROM "EmailCampaignRecipient"
                    WHERE "campaignId" = $1 AND status = 'queued'
                    ORDER BY "createdAt", id LIMIT $2
                    FOR UPDATE SKIP LOCKED
                 )
                 UPDATE "EmailCampaignRecipient" r SET status = 'sending'
                 FROM picked WHERE r.id = picked.id
                 RETURNING r.id, r."contactId", r.email`,
                [campaignId, Math.max(1, room)]
            );
            if (!claimed.rows.length) break;
            await markClaimed(claimed.rows.map((x) => x.id), { clubId, campaignId });

            const ids = claimed.rows.map((x) => x.contactId).filter(Boolean);
            // (Una lista compartida entre sitios puede traer contactos de otro
            // sitio: por eso se leen por id, tal como los resolvió la audiencia.)
            const contacts = ids.length ? await prisma.crmContact.findMany({ where: { id: { in: ids } } }) : [];
            const byId = new Map(contacts.map((c) => [c.id, c]));

            for (let i = 0; i < claimed.rows.length; i++) {
                const row = claimed.rows[i];
                if (Date.now() >= deadline) {
                    // Sin tiempo: lo no enviado vuelve a la cola, intacto.
                    const rest = claimed.rows.slice(i).map((x) => x.id);
                    await db.query(`UPDATE "EmailCampaignRecipient" SET status = 'queued' WHERE id = ANY($1::text[]) AND status = 'sending'`, [rest]);
                    break;
                }
                const contact = byId.get(row.contactId) || { id: row.contactId || row.id, email: row.email, name: '' };
                // Se dio de baja (o se archivó) después de encolar: no se le envía.
                if (contact.optedOutAt || contact.archivedAt) {
                    await db.query(`UPDATE "EmailCampaignRecipient" SET status = 'cancelled' WHERE id = $1`, [row.id]);
                    out.processed += 1;
                    continue;
                }
                const personal = personalizeEmail(
                    { subject: campaign.subject, content: campaign.content, preheader: campaign.preheader },
                    scopesForContact(contact, scopesCtx, campaign)
                );
                const html = buildEmailHtml(personal.content ?? campaign.content, personal.preheader ?? campaign.preheader, row.id, contact, baseUrl);
                const started = Date.now();
                const result = await sender.send({
                    to: String(row.email).trim(),
                    subject: personal.subject ?? campaign.subject,
                    html,
                    userId: userId || campaign.createdById || null,
                    fromEmail: campaign.fromEmail || undefined,
                    fromName: campaign.fromName || undefined,
                    replyTo: campaign.replyTo || undefined,
                    idempotencyKey: `em-${row.id}`,
                });
                const ok = !!result?.success;

                if (!ok && result?.kind === 'auth') {
                    // La cuenta rechaza el envío: se detiene la campaña y el
                    // proveedor queda «con errores». Esta fila y las demás
                    // vuelven a la cola; sólo afecta a ESTE sitio.
                    if (sender.mode === 'own') await setProviderStatus(clubId, { status: 'error', error: result.error, action: 'provider_rejected' });
                    await pauseCampaign(campaign, result.error);
                    out.paused = true;
                    out.deferred = result.error;
                    const totals = await settleCampaign(campaignId);
                    return { ...out, pending: totals.pending };
                }

                await db.query(`UPDATE "EmailCampaignRecipient" SET status = $2 WHERE id = $1`, [row.id, ok ? 'sent' : 'failed']);
                await recordSendResult({ rid: row.id, clubId, campaignId, provider: sender.provider, mode: sender.mode, messageId: result?.messageId, ok, error: result?.error });
                out.processed += 1;
                if (ok) { out.sent += 1; sentToday += 1; } else out.failed += 1;
                const wait = gap - (Date.now() - started);
                if (wait > 0) await sleep(wait);
            }
        }
    } finally {
        await sender.close?.();
    }
    const totals = await settleCampaign(campaignId);
    return { ...out, pending: totals.pending };
};

/** Lo que quedó «sending» de una función que se cortó: no se sabe si salió.
 *  Se marca fallido con ese motivo y NO se reenvía (preferimos un correo de
 *  menos a un correo repetido). */
const recoverStaleClaims = async () => {
    const r = await db.query(
        `UPDATE "EmailCampaignRecipient" r SET status = 'failed'
         FROM "EmailSendDelivery" d
         WHERE d.rid = r.id AND r.status = 'sending'
           AND d."claimedAt" < NOW() - ($1 || ' minutes')::interval
         RETURNING r.id, r."campaignId"`,
        [String(STALE_CLAIM_MINUTES)]
    ).catch(() => ({ rows: [] }));
    if (r.rows.length) {
        await db.query(
            `UPDATE "EmailSendDelivery" SET error = 'Envío interrumpido: resultado incierto. No se reintenta para no duplicar.', "failedAt" = NOW()
             WHERE rid = ANY($1::text[])`,
            [r.rows.map((x) => x.id)]
        ).catch(() => {});
    }
    return [...new Set(r.rows.map((x) => x.campaignId))];
};

/**
 * Cron: drena las colas de TODAS las campañas en envío, por turnos.
 * Cada turno da a cada campaña un tramo corto; así ningún sitio acapara.
 */
export const processEmailQueue = async ({ baseUrl, budgetMs = 45000, now = Date.now() } = {}) => {
    await ensureEmailProviderSchema();
    const deadline = now + budgetMs;
    const recovered = await recoverStaleClaims();
    for (const id of recovered) await settleCampaign(id).catch(() => {});

    const active = await db.query(
        `SELECT c.id, c."clubId" FROM "EmailCampaign" c
         WHERE c.status = 'sending' AND c."abPhase" IS DISTINCT FROM 'testing'
           AND EXISTS (SELECT 1 FROM "EmailCampaignRecipient" r WHERE r."campaignId" = c.id AND r.status = 'queued')
         ORDER BY c."updatedAt" ASC LIMIT 40`
    );
    let live = active.rows.map((r) => r.id);
    const summary = { campaigns: live.length, sent: 0, failed: 0, paused: 0, recovered: recovered.length };
    while (live.length && Date.now() < deadline) {
        const next = [];
        for (const id of live) {
            if (Date.now() >= deadline) break;
            try {
                const r = await drainCampaign(id, { baseUrl, deadline: Math.min(deadline, Date.now() + 8000), maxRows: 30 });
                summary.sent += r.sent; summary.failed += r.failed;
                if (r.paused) summary.paused += 1;
                // Sigue en la ronda sólo si avanzó y le queda cola.
                if (!r.paused && !r.deferred && r.pending > 0 && r.processed > 0) next.push(id);
            } catch (e) {
                console.error(`[emailMarketing] cola: campaña ${id}:`, e?.message);
            }
        }
        live = next;
    }
    return summary;
};

// Tiempo que la petición «Enviar ahora» dedica a empezar el envío antes de
// contestar. Lo que no alcance queda en la cola (el cron sigue cada minuto).
const INLINE_BUDGET_MS = 40000;

// Despacho de una campaña (compartido por el envío manual y el de programadas).
// Lanza un Error con `code` si no se puede; el llamador decide cómo reportarlo.
const dispatchCampaign = async ({ campaign, baseUrl, userId, inlineBudgetMs = INLINE_BUDGET_MS }) => {
    const clubId = campaign.clubId;
    await ensureEmailProviderSchema();
    const gate = await assertCanSend(clubId);
    await gate.close?.();

    const recipients = await resolveRecipients(clubId, campaign.audience, campaign.listId, campaign.segmentTag, campaign.listIds, campaign.institutionalSegment);
    if (recipients.length === 0) {
        const err = new Error('No hay destinatarios con email válido para esta audiencia');
        err.code = 'NO_RECIPIENTS';
        throw err;
    }

    const desconocidas = unknownVarsInCampaign(campaign);
    if (desconocidas.length) {
        const err = new Error(`Variables desconocidas: ${desconocidas.map((v) => `{{${v}}}`).join(', ')}. Corrige la plantilla antes de enviar.`);
        err.code = 'UNKNOWN_VARS';
        throw err;
    }

    if (!(await claimCampaign(campaign.id, ['draft', 'scheduled', 'failed']))) {
        const err = new Error('La campaña ya se está enviando o ya fue enviada.');
        err.code = 'ALREADY_SENDING';
        throw err;
    }

    // Reintento de una campaña detenida o fallida: quien YA la recibió no la
    // recibe otra vez. Sólo se vuelve a encolar el resto.
    await prisma.emailCampaignRecipient.deleteMany({ where: { campaignId: campaign.id, status: { not: 'sent' } } });
    const already = await prisma.emailCampaignRecipient.findMany({ where: { campaignId: campaign.id }, select: { email: true } });
    const done = new Set(already.map((a) => a.email.trim().toLowerCase()));
    const pendingContacts = recipients.filter((c) => !done.has(c.email.trim().toLowerCase()));

    const rows = pendingContacts.map((c) => ({
        id: randomUUID(), campaignId: campaign.id, clubId, contactId: c.id,
        email: c.email.trim(), status: 'queued', variant: null,
    }));
    for (let i = 0; i < rows.length; i += 1000) {
        await prisma.emailCampaignRecipient.createMany({ data: rows.slice(i, i + 1000), skipDuplicates: true });
    }
    await prisma.emailCampaign.update({
        where: { id: campaign.id },
        data: {
            totalRecipients: done.size + rows.length,
            ...(done.size === 0 ? { openCount: 0, clickCount: 0 } : {}),
        },
    });

    const r = await drainCampaign(campaign.id, { baseUrl, deadline: Date.now() + inlineBudgetMs, userId });
    const updated = await prisma.emailCampaign.findUnique({ where: { id: campaign.id } });
    return { campaign: updated, sent: r.sent, failed: r.failed, queued: r.pending, paused: r.paused, deferred: r.deferred, skipped: 0 };
};

// Audiencia mínima para poder hacer una prueba A/B (al menos 2 por variante).
const AB_MIN_AUDIENCE = 4;

// Fase de prueba A/B: envía la variante A y la variante B a una muestra dividida.
// El ganador se decide y se envía al resto más tarde, vía processAbTests (cron).
const dispatchAbTest = async ({ campaign, baseUrl, userId }) => {
    const clubId = campaign.clubId;
    const recipients = await resolveRecipients(clubId, campaign.audience, campaign.listId, campaign.segmentTag, campaign.listIds, campaign.institutionalSegment);
    if (recipients.length < AB_MIN_AUDIENCE) {
        const err = new Error(`La audiencia (${recipients.length}) es muy pequeña para una prueba A/B (mínimo ${AB_MIN_AUDIENCE} contactos).`);
        err.code = 'AB_TOO_SMALL';
        throw err;
    }
    const pct = Math.min(90, Math.max(10, campaign.abSamplePct || 30));
    let sampleSize = Math.floor((recipients.length * pct) / 100);
    if (sampleSize < 2) sampleSize = 2;
    if (sampleSize % 2 !== 0) sampleSize -= 1;              // par, para dividir en dos mitades
    sampleSize = Math.min(sampleSize, MAX_RECIPIENTS_PER_SEND);
    const sample = recipients.slice(0, sampleSize);
    const half = sampleSize / 2;
    const groupA = sample.slice(0, half);
    const groupB = sample.slice(half);

    const desconocidasPrev = unknownVarsInCampaign(campaign);
    if (desconocidasPrev.length) {
        const err = new Error(`Variables desconocidas: ${desconocidasPrev.map((v) => `{{${v}}}`).join(', ')}. Corrige la plantilla antes de enviar.`);
        err.code = 'UNKNOWN_VARS';
        throw err;
    }
    // Puerta de envío del sitio dueño + reclamo atómico (v4.1442).
    await ensureEmailProviderSchema();
    const sender = await assertCanSend(clubId);
    if (!(await claimCampaign(campaign.id, ['draft', 'scheduled', 'failed']))) {
        await sender.close?.();
        const err = new Error('La campaña ya se está enviando o ya fue enviada.');
        err.code = 'ALREADY_SENDING';
        throw err;
    }

    await prisma.emailCampaignRecipient.deleteMany({ where: { campaignId: campaign.id } });
    await prisma.emailCampaign.update({
        where: { id: campaign.id },
        data: {
            status: 'sending', abPhase: 'testing', abTestStartedAt: new Date(), abWinner: null,
            totalRecipients: recipients.length, openCount: 0, clickCount: 0, scheduledAt: null,
        },
    });

    const desconocidasAB = unknownVarsInCampaign(campaign);
    if (desconocidasAB.length) {
        const err = new Error(`Variables desconocidas: ${desconocidasAB.map((v) => `{{${v}}}`).join(', ')}. Corrige la plantilla antes de enviar.`);
        err.code = 'UNKNOWN_VARS';
        throw err;
    }
    const scopesCtxAB = await scopesForSend(clubId, campaign);
    const rA = await sendToContacts({
        clubId, campaignId: campaign.id, contacts: groupA,
        subject: campaign.subject, content: campaign.content, preheader: campaign.preheader,
        variant: 'A', baseUrl, userId, campaign, scopesCtx: scopesCtxAB, sender,
    });
    const rB = await sendToContacts({
        clubId, campaignId: campaign.id, contacts: groupB,
        subject: campaign.variantSubject || campaign.subject,
        content: campaign.variantContent || campaign.content,
        preheader: campaign.variantPreheader || campaign.preheader,
        variant: 'B', baseUrl, userId, campaign, scopesCtx: scopesCtxAB, sender,
    });
    await sender.close?.();

    const sent = rA.sent + rB.sent;
    const failed = rA.failed + rB.failed;
    const updated = await prisma.emailCampaign.update({
        where: { id: campaign.id },
        data: { sentCount: sent, failedCount: failed },
    });
    return { campaign: updated, phase: 'testing', sent, failed, aSent: rA.sent, bSent: rB.sent, sampleSize, remainder: recipients.length - sampleSize };
};

// Cron: decide el ganador de las pruebas A/B cuya ventana ya venció y envía la
// variante ganadora al resto de la audiencia (excluyendo a quienes ya recibieron la muestra).
export const processAbTests = async ({ baseUrl, now = new Date() } = {}) => {
    const testing = await prisma.emailCampaign.findMany({
        where: { abEnabled: true, abPhase: 'testing', abTestStartedAt: { not: null } },
        take: 10,
    });
    let decided = 0;
    let remainderSent = 0;
    for (const campaign of testing) {
        const windowMs = (campaign.abWindowHours || 4) * 3600000;
        if (new Date(campaign.abTestStartedAt).getTime() + windowMs > now.getTime()) continue; // ventana aún no vence
        try {
            const stat = { A: { sent: 0, opens: 0, clicks: 0 }, B: { sent: 0, opens: 0, clicks: 0 } };
            const r = await db.query(
                `SELECT variant,
                    COUNT(*) FILTER (WHERE status='sent')::int AS sent,
                    COUNT(*) FILTER (WHERE "openedAt" IS NOT NULL)::int AS opens,
                    COUNT(*) FILTER (WHERE "clickedAt" IS NOT NULL)::int AS clicks
                 FROM "EmailCampaignRecipient"
                 WHERE "campaignId" = $1 AND variant IN ('A','B')
                 GROUP BY variant`,
                [campaign.id]
            );
            for (const row of r.rows) stat[row.variant] = { sent: row.sent, opens: row.opens, clicks: row.clicks };
            const metric = campaign.abMetric === 'clicks' ? 'clicks' : 'opens';
            const rateA = stat.A.sent ? stat.A[metric] / stat.A.sent : 0;
            const rateB = stat.B.sent ? stat.B[metric] / stat.B.sent : 0;
            const winner = rateB > rateA ? 'B' : 'A';

            // Resto de la audiencia: los que aún no recibieron la muestra.
            const all = await resolveRecipients(campaign.clubId, campaign.audience, campaign.listId, campaign.segmentTag, campaign.listIds, campaign.institutionalSegment);
            const already = await prisma.emailCampaignRecipient.findMany({ where: { campaignId: campaign.id }, select: { email: true } });
            const sentSet = new Set(already.map((a) => a.email.trim().toLowerCase()));
            const remainder = all
                .filter((c) => !sentSet.has(c.email.trim().toLowerCase()))
                .slice(0, MAX_RECIPIENTS_PER_SEND);

            const subject = winner === 'B' ? (campaign.variantSubject || campaign.subject) : campaign.subject;
            const content = winner === 'B' ? (campaign.variantContent || campaign.content) : campaign.content;
            const preheader = winner === 'B' ? (campaign.variantPreheader || campaign.preheader) : campaign.preheader;

            let res = { sent: 0, failed: 0 };
            if (remainder.length) {
                // Sin proveedor listo el ganador NO se envía ni se cierra la
                // prueba: se reintenta en la próxima corrida.
                const st = await getSendState(campaign.clubId);
                if (!st.canSend) { console.warn(`[emailMarketing] A/B ${campaign.id} en espera: ${st.reason}`); continue; }
                const scopesCtxW = await scopesForSend(campaign.clubId, campaign);
                res = await sendToContacts({
                    clubId: campaign.clubId, campaignId: campaign.id, contacts: remainder,
                    subject, content, preheader, variant: 'W', baseUrl, userId: campaign.createdById,
                    campaign, scopesCtx: scopesCtxW,
                });
            }

            await prisma.emailCampaign.update({
                where: { id: campaign.id },
                data: {
                    abPhase: 'completed', abWinner: winner, status: 'sent', sentAt: new Date(),
                    sentCount: { increment: res.sent }, failedCount: { increment: res.failed },
                },
            });
            decided += 1;
            remainderSent += res.sent;
        } catch (error) {
            console.error(`[emailMarketing] A/B decide failed ${campaign.id}:`, error.message);
        }
    }
    return { evaluated: testing.length, decided, remainderSent };
};

// POST /:id/send — envío inmediato de la campaña
export const sendCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const campaign = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!campaign || campaign.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        if (campaign.status === 'sending') {
            return res.status(400).json({ error: 'La campaña ya se está enviando' });
        }
        if (campaign.status === 'archivada') {
            return res.status(400).json({ error: 'Restaura la campaña antes de enviarla' });
        }
        if (campaign.status === 'sent') {
            return res.status(400).json({ error: 'Esta campaña ya fue enviada' });
        }

        const baseUrl = publicOriginOf(req);
        // Campaña con prueba A/B: dispara la fase de prueba (muestra dividida). El cron
        // decidirá el ganador y enviará al resto cuando venza la ventana.
        if (campaign.abEnabled && campaign.abPhase !== 'completed') {
            const abResult = await dispatchAbTest({ campaign, baseUrl, userId: req.user?.id });
            return res.json(abResult);
        }
        const result = await dispatchCampaign({ campaign, baseUrl, userId: req.user?.id });
        res.json(result);
    } catch (error) {
        if (error.code === 'NO_RECIPIENTS' || error.code === 'AB_TOO_SMALL' || error.code === 'UNKNOWN_VARS') {
            return res.status(400).json({ error: error.message });
        }
        // Sin proveedor listo la campaña NO cambia de estado: sigue preparada.
        if (error.code === 'PROVIDER_NOT_READY') {
            return res.status(409).json({ error: error.message, code: error.providerCode || 'PROVIDER_NOT_READY' });
        }
        if (error.code === 'ALREADY_SENDING') {
            return res.status(409).json({ error: error.message, code: 'ALREADY_SENDING' });
        }
        console.error('[emailMarketing] sendCampaign:', error);
        // Sólo se marca fallida si ESTA petición la tenía tomada y no quedó
        // cola: una campaña con destinatarios encolados la termina el cron.
        try {
            await db.query(
                `UPDATE "EmailCampaign" c SET status = 'failed' WHERE c.id = $1 AND c.status = 'sending'
                   AND NOT EXISTS (SELECT 1 FROM "EmailCampaignRecipient" r WHERE r."campaignId" = c.id AND r.status IN ('queued', 'sending'))`,
                [req.params.id]
            );
        } catch { /* noop */ }
        res.status(500).json({ error: 'Error al enviar la campaña' });
    }
};

// POST /test-send — envía un correo de prueba a una dirección arbitraria.
// No crea EmailCampaignRecipient ni afecta métricas; sirve para revisar el diseño.
// Resuelve variables con ámbitos vacíos y devuelve las faltantes como aviso.
export const sendTest = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        if (!clubId) return res.status(400).json({ error: 'No hay un sitio asociado a esta prueba' });
        const { to, subject, content, fromName, fromEmail, replyTo, preheader = '', source = '' } = req.body;
        if (!isValidEmail(to)) return res.status(400).json({ error: 'La dirección de prueba no es válida' });
        if (!subject || !content) return res.status(400).json({ error: 'Asunto y contenido son obligatorios' });
        if (Buffer.byteLength(String(content), 'utf8') > 900 * 1024) return res.status(413).json({ error: 'El contenido supera el tamaño permitido para una prueba' });
        // Prueba desde el EDITOR DE PLANTILLAS (v4.1452.0): sin nombre de
        // contacto, para que se vean los «|por defecto» tal como los recibirá
        // quien no tenga nombre, y con el nombre del sitio para {{club.name}}.
        const isTemplate = source === 'template';
        let clubScope = {};
        if (isTemplate) {
            try {
                const { rows } = await db.query('SELECT name, city, country FROM "Club" WHERE id = $1 LIMIT 1', [clubId]);
                if (rows[0]) clubScope = { name: rows[0].name || '', city: rows[0].city || '', country: rows[0].country || '' };
            } catch { /* sin datos del sitio: las variables usan su valor por defecto */ }
        }
        const personal = personalizeEmail(
            { subject, content, preheader: String(preheader || '') },
            buildCrmScopes({ contact: isTemplate ? { email: to } : { name: 'Contacto de prueba', email: to }, club: clubScope, campaign: {} })
        );
        // El enlace de baja de una prueba no da de baja a nadie: queda inerte.
        const body = fillLinkVars(personal.content ?? content, { unsubscribeUrl: '#', preferencesUrl: '#' });
        const pre = String(personal.preheader ?? preheader ?? '').trim();
        const preHidden = pre ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${pre.replace(/</g, '&lt;')}</div>` : '';
        const html = isTemplate
            ? `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0">
            ${preHidden}<div style="background:#fef3c7;color:#92400e;font-family:Arial,sans-serif;font-size:12px;padding:8px 12px;text-align:center">✉️ Correo de PRUEBA de la plantilla — los enlaces de baja no están activos.</div>
            ${body}
        </body></html>`
            : `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f3f4f6">
            ${preHidden}<div style="max-width:600px;margin:0 auto;padding:24px;background:#ffffff">
                <div style="background:#fef3c7;color:#92400e;font-family:Arial,sans-serif;font-size:12px;padding:8px 12px;border-radius:8px;margin-bottom:16px">✉️ Correo de PRUEBA — así se verá tu campaña (sin el pie de baja real).</div>
                ${body}
            </div>
        </body></html>`;
        const sender = await getSiteSender(clubId);
        if (!sender.ok) return res.status(409).json({ error: sender.reason, code: sender.code });
        const result = await sender.send({
            to: String(to).trim(),
            subject: `[PRUEBA] ${personal.subject ?? subject}`,
            html,
            userId: req.user?.id || null,
            fromEmail: fromEmail || undefined,
            fromName: fromName || undefined,
            replyTo: replyTo || undefined,
        });
        await sender.close?.();
        if (!result?.success) {
            return res.status(502).json({ error: result?.error || 'El proveedor no pudo enviar la prueba' });
        }
        res.json({ success: true, missing: personal.missing });
    } catch (error) {
        console.error('[emailMarketing] sendTest:', error);
        res.status(500).json({ error: 'Error al enviar la prueba' });
    }
};

// POST /:id/schedule — programa el envío para una fecha/hora futura
export const scheduleCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const campaign = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!campaign || campaign.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        if (!['draft', 'scheduled', 'failed'].includes(campaign.status)) {
            return res.status(400).json({ error: 'Solo se pueden programar campañas en borrador' });
        }
        const desconocidas = unknownVarsInCampaign(campaign);
        if (desconocidas.length) {
            return res.status(400).json({ error: `Variables desconocidas: ${desconocidas.map((v) => `{{${v}}}`).join(', ')}. Corrige la plantilla antes de programar.` });
        }
        const when = new Date(req.body.scheduledAt);
        if (isNaN(when.getTime()) || when.getTime() <= Date.now()) {
            return res.status(400).json({ error: 'La fecha de programación debe ser futura' });
        }
        const updated = await prisma.emailCampaign.update({
            where: { id: campaign.id },
            data: { status: 'scheduled', scheduledAt: when },
        });
        res.json(updated);
    } catch (error) {
        console.error('[emailMarketing] scheduleCampaign:', error);
        res.status(500).json({ error: 'Error al programar la campaña' });
    }
};

// POST /:id/unschedule — cancela la programación (vuelve a borrador)
export const unscheduleCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const campaign = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!campaign || campaign.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        if (campaign.status !== 'scheduled') {
            return res.status(400).json({ error: 'La campaña no está programada' });
        }
        const updated = await prisma.emailCampaign.update({
            where: { id: campaign.id },
            data: { status: 'draft', scheduledAt: null },
        });
        res.json(updated);
    } catch (error) {
        console.error('[emailMarketing] unscheduleCampaign:', error);
        res.status(500).json({ error: 'Error al cancelar la programación' });
    }
};

// POST /:id/cancel — cancela lo que queda por enviar de una campaña en curso.
// Lo ya enviado no se deshace; lo encolado pasa a «cancelled» y no sale.
export const cancelCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const campaign = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!campaign || campaign.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        if (campaign.status !== 'sending' || campaign.abPhase === 'testing') {
            return res.status(400).json({ error: 'Sólo se cancela una campaña que se está enviando' });
        }
        const r = await db.query(
            `UPDATE "EmailCampaignRecipient" SET status = 'cancelled' WHERE "campaignId" = $1 AND status = 'queued'`,
            [campaign.id]
        );
        const totals = await settleCampaign(campaign.id);
        // Nada salió: vuelve a borrador para poder corregirla y reenviarla.
        if (totals.done && totals.sent === 0) {
            await db.query(`UPDATE "EmailCampaign" SET status = 'draft', "sentAt" = NULL WHERE id = $1 AND status = 'failed'`, [campaign.id]);
        }
        await providerAudit(clubId, 'campaign_cancelled', req.user, { campaignId: campaign.id, name: campaign.name, cancelled: r.rowCount, sent: totals.sent });
        const updated = await prisma.emailCampaign.findUnique({ where: { id: campaign.id } });
        res.json({ campaign: updated, cancelled: r.rowCount, sent: totals.sent });
    } catch (error) {
        console.error('[emailMarketing] cancelCampaign:', error);
        res.status(500).json({ error: 'Error al cancelar el envío' });
    }
};

// POST /:id/duplicate — duplica como borrador (sin métricas ni programación).
// El historial de la original queda intacto; la copia empieza de cero.
export const duplicateCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const cur = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!cur || cur.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        if (isNotificationCampaign(cur)) {
            return res.status(409).json({ error: 'Es el registro de una notificación de documentación: se conserva para la trazabilidad. Los envíos y reintentos se hacen desde Postulación de Proyectos → Notificaciones de documentación.' });
        }
        const base = String(cur.name || 'Campaña');
        const name = duplicateCampaignName(base);
        const copy = await prisma.emailCampaign.create({
            data: {
                clubId,
                name: name.slice(0, 160),
                subject: cur.subject,
                fromName: cur.fromName,
                fromEmail: cur.fromEmail,
                replyTo: cur.replyTo,
                senderIdentityId: cur.senderIdentityId,
                preheader: cur.preheader,
                content: cur.content,
                design: cur.design ?? undefined,
                audience: cur.audience,
                listId: cur.listId,
                listIds: cur.listIds || [],
                segmentTag: cur.segmentTag,
                institutionalSegment: cur.institutionalSegment || null,
                status: 'draft',
                createdById: req.user?.id || null,
            },
        });
        res.status(201).json(copy);
    } catch (error) {
        console.error('[emailMarketing] duplicateCampaign:', error);
        res.status(500).json({ error: 'Error al duplicar la campaña' });
    }
};

// POST /:id/archive | POST /:id/restore — archivado lógico (conserva métricas).
const ARCHIVABLE = ['draft', 'scheduled', 'failed', 'sent'];
export const archiveCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const cur = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!cur || cur.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        if (!ARCHIVABLE.includes(cur.status)) {
            return res.status(400).json({ error: `No se puede archivar en estado ${cur.status}` });
        }
        const updated = await prisma.emailCampaign.update({
            where: { id: cur.id }, data: { status: 'archivada', scheduledAt: null },
        });
        res.json(updated);
    } catch (error) {
        console.error('[emailMarketing] archiveCampaign:', error);
        res.status(500).json({ error: 'Error al archivar la campaña' });
    }
};

export const restoreCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const cur = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!cur || cur.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        if (cur.status !== 'archivada') {
            return res.status(400).json({ error: 'Solo se restauran campañas archivadas' });
        }
        const updated = await prisma.emailCampaign.update({
            where: { id: cur.id }, data: { status: 'draft' },
        });
        res.json(updated);
    } catch (error) {
        console.error('[emailMarketing] restoreCampaign:', error);
        res.status(500).json({ error: 'Error al restaurar la campaña' });
    }
};

// GET /:id/preview — renderiza con un destinatario real o de prueba, sin enviar.
// Misma resolución de variables que el envío: lo que se ve es lo que llega.
export const previewCampaign = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const campaign = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!campaign || campaign.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        const scopesCtx = await scopesForSend(clubId, campaign);
        let contact = null;
        if (req.query.contactId) {
            contact = await prisma.crmContact.findFirst({
                where: { id: String(req.query.contactId), clubId },
            });
            if (!contact) return res.status(404).json({ error: 'Contacto no encontrado en este sitio' });
        }
        const demo = contact || {
            name: String(req.query.testName || 'Carolina'),
            firstName: String(req.query.testName || 'Carolina'),
            email: 'prueba@ejemplo.org',
        };
        const personal = personalizeEmail(
            { subject: campaign.subject, content: campaign.content, preheader: campaign.preheader },
            scopesForContact(demo, scopesCtx, campaign)
        );
        const rid = `preview-${Date.now().toString(36)}`;
        const html = buildEmailHtml(personal.content ?? campaign.content, personal.preheader ?? campaign.preheader, rid, { id: demo.id || 'preview' }, publicOriginOf(req));
        res.json({
            subject: personal.subject ?? campaign.subject,
            html, missing: personal.missing,
            contact: contact ? { id: contact.id, name: contact.name, email: contact.email } : null,
        });
    } catch (error) {
        console.error('[emailMarketing] previewCampaign:', error);
        res.status(500).json({ error: 'Error al generar la vista previa' });
    }
};

// Procesa las campañas programadas cuya hora ya llegó. Lo invoca el cron.
export const processScheduledCampaigns = async ({ baseUrl, now = new Date() } = {}) => {
    const due = await prisma.emailCampaign.findMany({
        where: { status: 'scheduled', scheduledAt: { not: null, lte: now } },
        orderBy: { scheduledAt: 'asc' },
        take: 100, // aquí sólo se encola (v4.1442): el envío lo hace la cola
    });
    let processed = 0;
    let failed = 0;
    let waiting = 0;
    for (const campaign of due) {
        try {
            // El sitio dueño es `campaign.clubId`: el cron no tiene «sitio
            // abierto». Aquí sólo se ENCOLA; la cola drena por turnos.
            if (campaign.abEnabled && campaign.abPhase !== 'completed') {
                await dispatchAbTest({ campaign, baseUrl, userId: campaign.createdById });
            } else {
                await dispatchCampaign({ campaign, baseUrl, userId: campaign.createdById, inlineBudgetMs: 0 });
            }
            processed += 1;
        } catch (error) {
            // Proveedor del sitio no listo: la campaña queda PROGRAMADA y sale
            // sola cuando el sitio lo corrija. No se marca fallida ni afecta
            // a las de otros sitios.
            if (error.code === 'PROVIDER_NOT_READY') {
                waiting += 1;
                // Una sola constancia por campaña y día (el cron pasa cada 5 min).
                const seen = await db.query(
                    `SELECT 1 FROM "EmailSiteProviderAudit" WHERE "clubId" = $1 AND action = 'scheduled_waiting_provider'
                       AND detail->>'campaignId' = $2 AND "createdAt" > NOW() - INTERVAL '1 day' LIMIT 1`,
                    [campaign.clubId, campaign.id]
                ).catch(() => ({ rows: [1] }));
                if (!seen.rows.length) {
                    await providerAudit(campaign.clubId, 'scheduled_waiting_provider', null, { campaignId: campaign.id, name: campaign.name, reason: error.message });
                }
                continue;
            }
            if (error.code === 'ALREADY_SENDING') continue;
            failed += 1;
            try {
                await db.query(`UPDATE "EmailCampaign" SET status = 'failed' WHERE id = $1 AND status IN ('scheduled', 'sending')`, [campaign.id]);
            } catch { /* noop */ }
            console.error(`[emailMarketing] scheduled dispatch failed for ${campaign.id}:`, error.message);
        }
    }
    return { evaluated: due.length, processed, failed, waiting };
};

// GET /:id/report — métricas de una campaña enviada (aperturas/clics únicos)
export const getReport = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const campaign = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!campaign || campaign.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        const [sent, failed, uniqueOpens, uniqueClicks] = await Promise.all([
            prisma.emailCampaignRecipient.count({ where: { campaignId: campaign.id, status: 'sent' } }),
            prisma.emailCampaignRecipient.count({ where: { campaignId: campaign.id, status: 'failed' } }),
            prisma.emailCampaignRecipient.count({ where: { campaignId: campaign.id, openedAt: { not: null } } }),
            prisma.emailCampaignRecipient.count({ where: { campaignId: campaign.id, clickedAt: { not: null } } }),
        ]);
        // v4.1469 — Una notificación de documentación sólo mide lo que salió con
        // seguimiento; la tasa va sobre lo medido y sin medición no hay tasa.
        const notification = isNotificationCampaign(campaign) ? await reminderDeliveryDetail(campaign.id).catch(() => null) : null;
        const base = notification ? notification.measured : sent;
        const openRate = base ? Math.round((uniqueOpens / base) * 1000) / 10 : 0;
        const clickRate = base ? Math.round((uniqueClicks / base) * 1000) / 10 : 0;

        // Desglose A/B (si aplica): métricas únicas por variante.
        let ab = null;
        if (campaign.abEnabled) {
            try {
                const r = await db.query(
                    `SELECT variant,
                        COUNT(*) FILTER (WHERE status='sent')::int AS sent,
                        COUNT(*) FILTER (WHERE "openedAt" IS NOT NULL)::int AS opens,
                        COUNT(*) FILTER (WHERE "clickedAt" IS NOT NULL)::int AS clicks
                     FROM "EmailCampaignRecipient" WHERE "campaignId" = $1 GROUP BY variant`,
                    [campaign.id]
                );
                const v = { A: { sent: 0, opens: 0, clicks: 0 }, B: { sent: 0, opens: 0, clicks: 0 }, W: { sent: 0, opens: 0, clicks: 0 } };
                for (const row of r.rows) { if (row.variant && v[row.variant]) v[row.variant] = { sent: row.sent, opens: row.opens, clicks: row.clicks }; }
                const rateOf = (x, m) => (x.sent ? Math.round((x[m] / x.sent) * 1000) / 10 : 0);
                ab = {
                    metric: campaign.abMetric === 'clicks' ? 'clicks' : 'opens',
                    winner: campaign.abWinner,
                    phase: campaign.abPhase,
                    windowHours: campaign.abWindowHours,
                    samplePct: campaign.abSamplePct,
                    subjectA: campaign.subject,
                    subjectB: campaign.variantSubject || campaign.subject,
                    variants: {
                        A: { ...v.A, openRate: rateOf(v.A, 'opens'), clickRate: rateOf(v.A, 'clicks') },
                        B: { ...v.B, openRate: rateOf(v.B, 'opens'), clickRate: rateOf(v.B, 'clicks') },
                    },
                    winnerSend: { ...v.W },
                };
            } catch (e) { console.error('[emailMarketing] report ab:', e.message); }
        }

        res.json({
            campaign: { id: campaign.id, name: campaign.name, subject: campaign.subject, sentAt: campaign.sentAt, status: campaign.status },
            sent, failed,
            // v4.1442 — «enviado» = aceptado por el proveedor; «entregado» sólo
            // se conoce si el proveedor lo informó por webhook.
            queue: await db.query(
                `SELECT COUNT(*) FILTER (WHERE status IN ('queued','sending'))::int AS pending,
                        COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
                 FROM "EmailCampaignRecipient" WHERE "campaignId" = $1`, [campaign.id]
            ).then((q) => q.rows[0]).catch(() => ({ pending: 0, cancelled: 0 })),
            delivery: await deliveryTotals(clubId, { campaignId: campaign.id }).catch(() => null),
            totalOpens: campaign.openCount,
            totalClicks: campaign.clickCount,
            uniqueOpens, uniqueClicks,
            openRate, clickRate,
            ab,
            notification,
        });
    } catch (error) {
        console.error('[emailMarketing] getReport:', error);
        res.status(500).json({ error: 'Error al cargar el reporte' });
    }
};

// Ventana de atribución de conversiones (días desde el envío de la campaña).
const ATTRIBUTION_WINDOW_DAYS = 7;
// Estados de pedido que NO cuentan como conversión (no pagados).
const NON_PAID_STATUSES = "'pending','cancelled','canceled','failed','expired','refunded','draft'";

// Conversiones/ingresos atribuidos a una campaña: pedidos del ecommerce hechos por
// destinatarios de la campaña (match por email) dentro de la ventana de atribución.
export const getCampaignConversions = async (campaign) => {
    const result = { count: 0, revenue: 0, currency: 'USD', windowDays: ATTRIBUTION_WINDOW_DAYS };
    if (!campaign?.sentAt) return result;
    try {
        const recips = await prisma.emailCampaignRecipient.findMany({
            where: { campaignId: campaign.id, status: 'sent' }, select: { email: true },
        });
        const emails = [...new Set(recips.map((r) => (r.email || '').trim().toLowerCase()).filter(Boolean))];
        if (!emails.length) return result;
        const from = new Date(campaign.sentAt);
        const to = new Date(from.getTime() + ATTRIBUTION_WINDOW_DAYS * 86400000);
        const r = await db.query(
            `SELECT COUNT(*)::int AS c, COALESCE(SUM(total),0)::float AS revenue, MAX(currency) AS currency
             FROM "Order"
             WHERE "clubId" = $1 AND lower("customerEmail") = ANY($2)
               AND "createdAt" >= $3 AND "createdAt" <= $4
               AND lower(status) NOT IN (${NON_PAID_STATUSES})`,
            [campaign.clubId, emails, from, to]
        );
        const row = r.rows[0] || {};
        result.count = row.c || 0;
        result.revenue = Math.round((row.revenue || 0) * 100) / 100;
        result.currency = row.currency || 'USD';
    } catch (e) {
        console.error('[emailMarketing] getCampaignConversions:', e.message);
    }
    return result;
};

// POST /:id/verify-delivery — v4.1469. Pregunta al proveedor qué pasó con cada
// correo de una notificación de documentación. Sólo consulta: no envía nada.
export const verifyDelivery = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const campaign = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!campaign || campaign.clubId !== clubId) return res.status(404).json({ error: 'Campaña no encontrada' });
        if (!isNotificationCampaign(campaign)) return res.json(await checkCampaignDelivery(campaign)); // v4.1474
        res.json(await checkReminderDelivery(campaign.id));
    } catch (error) {
        console.error('[emailMarketing] verifyDelivery:', error);
        res.status(500).json({ error: 'No se pudo comprobar la entrega con el proveedor' });
    }
};

// GET /:id/analytics — analítica avanzada de una campaña enviada.
// Embudo, horarios de mayor interacción, dispositivos, enlaces más pulsados y conversiones.
export const getAnalytics = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const campaign = await prisma.emailCampaign.findUnique({ where: { id: req.params.id } });
        if (!campaign || campaign.clubId !== clubId) {
            return res.status(404).json({ error: 'Campaña no encontrada' });
        }
        const id = campaign.id;
        // La hora se cuenta en la zona de quien mira (las fechas se guardan en UTC).
        let tz = 'UTC';
        try { tz = new Intl.DateTimeFormat('en', { timeZone: String(req.query.tz || 'UTC') }).resolvedOptions().timeZone; } catch { /* zona desconocida */ }
        const [sent, failed, uniqueOpens, uniqueClicks, hourOpensQ, hourClicksQ, devicesQ, topLinksQ] = await Promise.all([
            prisma.emailCampaignRecipient.count({ where: { campaignId: id, status: 'sent' } }),
            prisma.emailCampaignRecipient.count({ where: { campaignId: id, status: 'failed' } }),
            prisma.emailCampaignRecipient.count({ where: { campaignId: id, openedAt: { not: null } } }),
            prisma.emailCampaignRecipient.count({ where: { campaignId: id, clickedAt: { not: null } } }),
            db.query(`SELECT EXTRACT(HOUR FROM "openedAt" AT TIME ZONE 'UTC' AT TIME ZONE $2)::int AS h, COUNT(*)::int AS c FROM "EmailCampaignRecipient" WHERE "campaignId"=$1 AND "openedAt" IS NOT NULL GROUP BY 1`, [id, tz]).catch(() => ({ rows: [] })),
            db.query(`SELECT EXTRACT(HOUR FROM "clickedAt" AT TIME ZONE 'UTC' AT TIME ZONE $2)::int AS h, COUNT(*)::int AS c FROM "EmailCampaignRecipient" WHERE "campaignId"=$1 AND "clickedAt" IS NOT NULL GROUP BY 1`, [id, tz]).catch(() => ({ rows: [] })),
            db.query(`SELECT COALESCE(device,'desconocido') AS d, COUNT(*)::int AS c FROM "EmailCampaignRecipient" WHERE "campaignId"=$1 AND "openedAt" IS NOT NULL GROUP BY 1`, [id]).catch(() => ({ rows: [] })),
            db.query(`SELECT CASE WHEN url ~ '/api/public/(unsubscribe|preferences)' THEN split_part(url, '?', 1) ELSE url END AS url, COUNT(*)::int AS c FROM "EmailLinkClick" WHERE "campaignId"=$1 GROUP BY 1 ORDER BY c DESC LIMIT 10`, [id]).catch(() => ({ rows: [] })),
        ]);

        const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, opens: 0, clicks: 0 }));
        for (const row of hourOpensQ.rows) { const h = Number(row.h); if (h >= 0 && h < 24) hourly[h].opens = row.c; }
        for (const row of hourClicksQ.rows) { const h = Number(row.h); if (h >= 0 && h < 24) hourly[h].clicks = row.c; }

        // v4.1469 — Una notificación de documentación sólo mide lo que salió con
        // seguimiento; la tasa va sobre lo medido y sin medición no hay tasa.
        const notification = isNotificationCampaign(campaign) ? await reminderDeliveryDetail(campaign.id).catch(() => null) : null;
        const base = notification ? notification.measured : sent;
        const openRate = base ? Math.round((uniqueOpens / base) * 1000) / 10 : 0;
        const clickRate = base ? Math.round((uniqueClicks / base) * 1000) / 10 : 0;
        const ctor = uniqueOpens ? Math.round((uniqueClicks / uniqueOpens) * 1000) / 10 : 0; // click-to-open

        // v4.1474 — «entregado» = confirmado por el proveedor. Sin confirmación es
        // null (se dice «Sin confirmar»); antes repetía los enviados.
        const provider = notification ? null : await deliveryTotals(clubId, { campaignId: id }).catch(() => null);
        const conversions = await getCampaignConversions(campaign);
        const convRate = sent ? Math.round((conversions.count / sent) * 1000) / 10 : 0;

        res.json({
            campaign: { id: campaign.id, name: campaign.name, subject: campaign.subject, sentAt: campaign.sentAt, status: campaign.status },
            notification,
            funnel: { sent, delivered: notification ? notification.recipients.filter((r) => ['delivered', 'opened', 'complained'].includes(r.state)).length : (provider?.deliveryTracked ? provider.delivered : null), uniqueOpens, uniqueClicks, openRate, clickRate, ctor },
            totals: { totalOpens: campaign.openCount, totalClicks: campaign.clickCount, failed },
            hourly,
            devices: devicesQ.rows.map((r) => ({ device: r.d, count: r.c })),
            topLinks: topLinksQ.rows.map((r) => ({ url: r.url, clicks: r.c })),
            conversions: { ...conversions, rate: convRate },
        });
    } catch (error) {
        console.error('[emailMarketing] getAnalytics:', error);
        res.status(500).json({ error: 'Error al cargar la analítica' });
    }
};

// GET /stats — métricas para el dashboard del módulo
export const getStats = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        if (!clubId) return res.json({ campaigns: 0, emailsSent: 0, opens: 0, clicks: 0, contacts: 0, tags: 0, templates: 0 });
        const [campaigns, sentAgg, opens, clicks, contacts, templates, tagRows] = await Promise.all([
            prisma.emailCampaign.count({ where: { clubId } }),
            prisma.emailCampaign.aggregate({ where: { clubId }, _sum: { sentCount: true } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, openedAt: { not: null } } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, clickedAt: { not: null } } }),
            prisma.crmContact.count({ where: { clubId, status: { in: ['active', 'subscribed'] }, archivedAt: null, optedOutAt: null, email: { not: null } } }),
            prisma.communicationTemplate.count({ where: { clubId, type: 'email' } }),
            db.query(`SELECT COUNT(DISTINCT t) AS c FROM "WhatsAppContact", unnest(tags) AS t WHERE "clubId" = $1`, [clubId]).catch(() => ({ rows: [{ c: 0 }] })),
        ]);
        res.json({
            campaigns,
            emailsSent: sentAgg._sum.sentCount || 0,
            opens,
            clicks,
            contacts,
            templates,
            tags: parseInt(tagRows.rows?.[0]?.c || 0, 10),
        });
    } catch (error) {
        console.error('[emailMarketing] getStats:', error);
        res.status(500).json({ error: 'Error al cargar las métricas' });
    }
};

// Períodos soportados por el panel unificado.
const DASHBOARD_PERIODS = {
    '7d': { days: 7, label: 'Últimos 7 días' },
    '30d': { days: 30, label: 'Últimos 30 días' },
    '90d': { days: 90, label: 'Últimos 90 días' },
};
const DAY_MS = 86400000;
const startOfUTCDay = (d) => { const x = new Date(d); x.setUTCHours(0, 0, 0, 0); return x; };
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
const rate = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);
const deltaPct = (current, previous) => {
    if (previous === 0) return current > 0 ? 100 : 0;
    return Math.round(((current - previous) / previous) * 1000) / 10;
};

// Cuenta filas agrupadas por día (columna de fecha configurable) para armar las series
// del panel. Devuelve un mapa { 'YYYY-MM-DD': n }. Tolerante a fallos (retorna {} si falla).
const dailyCounts = async (table, dateCol, clubId, from, extraWhere = '') => {
    try {
        const r = await db.query(
            `SELECT to_char(date_trunc('day', "${dateCol}"), 'YYYY-MM-DD') AS d, COUNT(*)::int AS c
             FROM "${table}"
             WHERE "clubId" = $1 AND "${dateCol}" IS NOT NULL AND "${dateCol}" >= $2 ${extraWhere}
             GROUP BY 1`,
            [clubId, from]
        );
        const map = {};
        for (const row of r.rows) map[row.d] = row.c;
        return map;
    } catch (e) {
        console.error(`[emailMarketing] dailyCounts ${table}.${dateCol}:`, e.message);
        return {};
    }
};

// GET /dashboard?period=30d — panel unificado del módulo.
// Agrega KPIs de audiencia, envíos, engagement y entregabilidad; series temporales por día;
// comparación con el período anterior; campañas recientes / top; y alertas de entregabilidad.
// 100% de solo lectura: no envía correos ni modifica datos.
export const getDashboard = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        const key = DASHBOARD_PERIODS[req.query.period] ? req.query.period : '30d';
        const { days, label } = DASHBOARD_PERIODS[key];
        const now = new Date();
        const today0 = startOfUTCDay(now);
        const from = new Date(today0.getTime() - (days - 1) * DAY_MS);
        const prevFrom = new Date(from.getTime() - days * DAY_MS);

        if (!clubId) {
            const zeroKpis = {
                contactsTotal: 0, subscribed: 0, unsubscribed: 0, noEmail: 0, pending: 0, withFailures: 0, reachable: 0,
                campaignsTotal: 0, campaignsSent: 0, campaignsActive: 0, campaignsSending: 0, campaignsScheduled: 0, campaignsFailed: 0,
                automationsTotal: 0, automationsActive: 0, emailsSentAllTime: 0,
                sentRecipients: 0, failedRecipients: 0, uniqueOpens: 0, uniqueClicks: 0,
                deliveryRate: 0, openRate: 0, clickRate: 0, unsubRate: 0,
                emailsSentPeriod: 0, opensPeriod: 0, clicksPeriod: 0, newContactsPeriod: 0,
            };
            const zeroDelta = { current: 0, previous: 0, deltaPct: 0 };
            return res.json({
                generatedAt: now.toISOString(),
                period: { key, label, days, from: from.toISOString(), to: now.toISOString() },
                kpis: zeroKpis,
                comparison: { emailsSent: zeroDelta, opens: zeroDelta, clicks: zeroDelta, newContacts: zeroDelta },
                series: [], recentCampaigns: [], topCampaigns: [],
                alerts: [{ level: 'info', title: 'Selecciona un sitio', message: 'Elige un sitio (club/evento) para ver sus métricas de email marketing.' }],
                empty: true,
            });
        }

        const [
            contactsTotal, subscribed, unsubscribed, noEmail, pending, withFailures,
            campaignsTotal, campaignsSent, campaignsSending, campaignsScheduled, campaignsFailed,
            automationsTotal, automationsActive,
            sentAgg, sentRecipients, failedRecipients, uniqueOpens, uniqueClicks,
            emailsSentPeriod, emailsSentPrev, opensPeriod, opensPrev, clicksPeriod, clicksPrev,
            newContactsPeriod, newContactsPrev, newUnsubsPeriod,
            campaigns,
        ] = await Promise.all([
            prisma.crmContact.count({ where: { clubId, archivedAt: null } }),
            prisma.crmContact.count({ where: { clubId, archivedAt: null, optedOutAt: null, status: { in: ['active', 'subscribed'] }, email: { not: null } } }),
            prisma.crmContact.count({ where: { clubId, archivedAt: null, optedOutAt: { not: null } } }),
            prisma.crmContact.count({ where: { clubId, archivedAt: null, email: null } }),
            prisma.crmContact.count({ where: { clubId, archivedAt: null, status: 'pending' } }),
            prisma.crmContact.count({ where: { clubId, archivedAt: null, totalFailed: { gt: 0 } } }),
            prisma.emailCampaign.count({ where: { clubId } }),
            prisma.emailCampaign.count({ where: { clubId, status: 'sent' } }),
            prisma.emailCampaign.count({ where: { clubId, status: 'sending' } }),
            prisma.emailCampaign.count({ where: { clubId, status: 'scheduled' } }),
            prisma.emailCampaign.count({ where: { clubId, status: 'failed' } }),
            prisma.emailAutomation.count({ where: { clubId } }).catch(() => 0),
            prisma.emailAutomation.count({ where: { clubId, status: 'active' } }).catch(() => 0),
            prisma.emailCampaign.aggregate({ where: { clubId }, _sum: { sentCount: true } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, status: 'sent' } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, status: 'failed' } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, openedAt: { not: null } } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, clickedAt: { not: null } } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, status: 'sent', createdAt: { gte: from } } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, status: 'sent', createdAt: { gte: prevFrom, lt: from } } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, openedAt: { gte: from } } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, openedAt: { gte: prevFrom, lt: from } } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, clickedAt: { gte: from } } }),
            prisma.emailCampaignRecipient.count({ where: { clubId, clickedAt: { gte: prevFrom, lt: from } } }),
            prisma.crmContact.count({ where: { clubId, archivedAt: null, createdAt: { gte: from } } }),
            prisma.crmContact.count({ where: { clubId, archivedAt: null, createdAt: { gte: prevFrom, lt: from } } }),
            prisma.crmContact.count({ where: { clubId, optedOutAt: { gte: from } } }),
            prisma.emailCampaign.findMany({ where: { clubId }, orderBy: { createdAt: 'desc' }, take: 50 }),
        ]);

        // Series por día (envíos, aperturas, clics, contactos nuevos).
        const [sentByDay, opensByDay, clicksByDay, contactsByDay] = await Promise.all([
            dailyCounts('EmailCampaignRecipient', 'createdAt', clubId, from, `AND status = 'sent'`),
            dailyCounts('EmailCampaignRecipient', 'openedAt', clubId, from),
            dailyCounts('EmailCampaignRecipient', 'clickedAt', clubId, from),
            dailyCounts('WhatsAppContact', 'createdAt', clubId, from, `AND "archivedAt" IS NULL`),
        ]);
        const series = [];
        let cumulativeContacts = 0;
        for (let i = 0; i < days; i++) {
            const k = dayKey(new Date(from.getTime() + i * DAY_MS));
            cumulativeContacts += contactsByDay[k] || 0;
            series.push({
                date: k,
                sent: sentByDay[k] || 0,
                opens: opensByDay[k] || 0,
                clicks: clicksByDay[k] || 0,
                contacts: contactsByDay[k] || 0,
                contactsCumulative: cumulativeContacts,
            });
        }

        // Métricas únicas por campaña (aperturas/clics reales por destinatario) para
        // "recientes" y "top", en una sola consulta agrupada.
        const sentCampaignIds = campaigns.filter((c) => ['sent', 'failed'].includes(c.status)).map((c) => c.id);
        const perCampaign = {};
        if (sentCampaignIds.length) {
            try {
                const r = await db.query(
                    `SELECT "campaignId",
                        COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
                        COUNT(*) FILTER (WHERE "openedAt" IS NOT NULL)::int AS opens,
                        COUNT(*) FILTER (WHERE "clickedAt" IS NOT NULL)::int AS clicks
                     FROM "EmailCampaignRecipient"
                     WHERE "clubId" = $1 AND "campaignId" = ANY($2)
                     GROUP BY "campaignId"`,
                    [clubId, sentCampaignIds]
                );
                for (const row of r.rows) perCampaign[row.campaignId] = row;
            } catch (e) {
                console.error('[emailMarketing] dashboard perCampaign:', e.message);
            }
        }
        const decorate = (c) => {
            const pc = perCampaign[c.id] || { sent: c.sentCount, opens: 0, clicks: 0 };
            return {
                id: c.id, name: c.name, subject: c.subject, status: c.status,
                audience: c.audience, segmentTag: c.segmentTag, institutionalSegment: c.institutionalSegment || null, listId: c.listId,
                sentAt: c.sentAt, createdAt: c.createdAt, scheduledAt: c.scheduledAt,
                totalRecipients: c.totalRecipients, sentCount: c.sentCount, failedCount: c.failedCount,
                openCount: c.openCount, clickCount: c.clickCount,
                uniqueOpens: pc.opens, uniqueClicks: pc.clicks,
                openRate: rate(pc.opens, pc.sent), clickRate: rate(pc.clicks, pc.sent),
            };
        };
        const recentCampaigns = campaigns.slice(0, 6).map(decorate);
        const topCampaigns = campaigns
            .filter((c) => c.status === 'sent' && c.sentCount > 0)
            .map(decorate)
            .sort((a, b) => b.openRate - a.openRate)
            .slice(0, 5);

        // Alertas de entregabilidad (solo lectura).
        const alerts = [];
        const emailsSentAllTime = sentAgg._sum.sentCount || 0;
        const openRate = rate(uniqueOpens, sentRecipients);
        const deliveryRate = rate(sentRecipients, sentRecipients + failedRecipients);
        if (campaignsFailed > 0) {
            alerts.push({ level: 'danger', title: 'Campañas con fallos de envío', message: `${campaignsFailed} campaña(s) quedaron en estado "fallida". Revisa la configuración del proveedor de correo (Resend/SMTP) y reintenta el envío.` });
        }
        if (subscribed > 0 && newUnsubsPeriod / subscribed > 0.02) {
            alerts.push({ level: 'warning', title: 'Pico de bajas', message: `${newUnsubsPeriod} baja(s) en ${label.toLowerCase()} (${rate(newUnsubsPeriod, subscribed)}% de tu base suscrita). Revisa la frecuencia y la relevancia del contenido.` });
        }
        if (sentRecipients >= 50 && openRate < 10) {
            alerts.push({ level: 'warning', title: 'Tasa de apertura baja', message: `Tu tasa de apertura histórica es ${openRate}%. Prueba asuntos más claros, mejora el remitente/preheader y depura contactos inactivos.` });
        }
        if (contactsTotal > 0 && noEmail / contactsTotal > 0.2) {
            alerts.push({ level: 'info', title: 'Contactos sin correo', message: `${noEmail} de ${contactsTotal} contactos (${rate(noEmail, contactsTotal)}%) no tienen email y no son alcanzables por campañas. Complétalos o impórtalos con correo.` });
        }
        if (deliveryRate > 0 && deliveryRate < 95 && sentRecipients + failedRecipients >= 20) {
            alerts.push({ level: 'warning', title: 'Entregabilidad reducida', message: `Tu tasa de entrega es ${deliveryRate}%. Verifica SPF/DKIM/DMARC del dominio remitente y la reputación del proveedor.` });
        }
        if (alerts.length === 0) {
            alerts.push({ level: 'success', title: 'Sin alertas', message: 'No detectamos problemas de entregabilidad. Todo en orden.' });
        }

        res.json({
            generatedAt: now.toISOString(),
            period: { key, label, days, from: from.toISOString(), to: now.toISOString() },
            kpis: {
                contactsTotal, subscribed, unsubscribed, noEmail, pending, withFailures,
                reachable: subscribed,
                campaignsTotal, campaignsSent, campaignsActive: campaignsSending + campaignsScheduled,
                campaignsSending, campaignsScheduled, campaignsFailed,
                automationsTotal, automationsActive,
                emailsSentAllTime,
                sentRecipients, failedRecipients, uniqueOpens, uniqueClicks,
                deliveryRate, openRate, clickRate: rate(uniqueClicks, sentRecipients),
                unsubRate: rate(unsubscribed, contactsTotal),
                emailsSentPeriod, opensPeriod, clicksPeriod, newContactsPeriod,
            },
            comparison: {
                emailsSent: { current: emailsSentPeriod, previous: emailsSentPrev, deltaPct: deltaPct(emailsSentPeriod, emailsSentPrev) },
                opens: { current: opensPeriod, previous: opensPrev, deltaPct: deltaPct(opensPeriod, opensPrev) },
                clicks: { current: clicksPeriod, previous: clicksPrev, deltaPct: deltaPct(clicksPeriod, clicksPrev) },
                newContacts: { current: newContactsPeriod, previous: newContactsPrev, deltaPct: deltaPct(newContactsPeriod, newContactsPrev) },
            },
            series,
            recentCampaigns,
            topCampaigns,
            alerts,
            // v4.1442 — lo que informó el proveedor DE ESTE SITIO y cómo envía.
            delivery: await deliveryTotals(clubId).catch(() => null),
            sending: await getSendState(clubId).then((st) => ({ mode: st.mode, canSend: st.canSend, reason: st.reason || null })).catch(() => null),
        });
    } catch (error) {
        console.error('[emailMarketing] getDashboard:', error);
        res.status(500).json({ error: 'Error al cargar el panel' });
    }
};

// GET /tags — etiquetas distintas del CRM del sitio (para segmentar)
export const getTags = async (req, res) => {
    try {
        const clubId = await resolveClubId(req);
        if (!clubId) return res.json([]);
        const r = await db.query(
            `SELECT DISTINCT t AS tag FROM "WhatsAppContact", unnest(tags) AS t WHERE "clubId" = $1 ORDER BY t ASC`,
            [clubId]
        );
        res.json(r.rows.map((row) => row.tag).filter(Boolean));
    } catch (error) {
        console.error('[emailMarketing] getTags:', error);
        res.json([]);
    }
};

// POST /api/public/resend-webhook — eventos de Resend.
//
// Hace DOS cosas independientes y ninguna puede tumbar a la otra:
//
//   1. Da de baja al contacto del CRM ante un rebote duro o una queja, para no
//      volver a escribirle. Es lo que hacía desde siempre.
//   2. v4.859 — Actualiza el estado de la entrega en la bitácora de
//      Notificaciones de Contribuciones, si el mensaje es de ahí.
//
// Se amplió en vez de crear un segundo endpoint: Resend manda TODOS sus
// eventos a la misma dirección, y con dos habría que configurar dos —y una se
// quedaría sin configurar—.
//
// Protección opcional por secreto compartido en ?secret=.
export const handleResendWebhook = async (req, res) => {
    try {
        if (process.env.RESEND_WEBHOOK_SECRET) {
            const provided = req.query.secret || req.headers['x-webhook-secret'];
            if (provided !== process.env.RESEND_WEBHOOK_SECRET) {
                return res.status(401).json({ error: 'Unauthorized webhook' });
            }
        }
        const event = req.body || {};
        const type = event.type || event.event;

        // ── La bitácora de notificaciones ─────────────────────────────
        //
        // Va PRIMERO y en su propio `try`: es lectura y escritura de otra
        // tabla, y un fallo acá no puede impedir la baja del contacto, que es
        // lo que protege a la plataforma de seguir escribiéndole a quien dijo
        // que no.
        //
        // El estado NUEVO no pisa al que hay: lo decide `mergeDeliveryState`,
        // porque los eventos de Resend llegan DESORDENADOS —es normal recibir
        // `delivered` después de `opened`, son dos peticiones compitiendo—.
        try {
            const estado = ESTADO_RESEND[type];
            const messageId = event?.data?.email_id || event?.data?.id || null;
            if (estado && messageId) {
                const { applyProviderEvent } = await import('../lib/notificationLog.js');
                const r = await applyProviderEvent({
                    providerMessageId: messageId,
                    state: estado,
                    at: event?.created_at || event?.data?.created_at || null,
                });
                if (r.ok) console.log(`[resend-webhook] ${type} → ${r.updated} entrega(s) actualizada(s)`);
            }
        } catch (e) {
            console.warn('[resend-webhook] no se pudo actualizar la entrega:', e?.message);
        }
        // v4.1442 — la misma cuenta central informa la entrega de las campañas
        // que salieron por ella (sitio central y envíos delegados). Los sitios
        // con proveedor propio tienen SU webhook; aquí sólo se tocan filas
        // enviadas por la infraestructura central.
        try {
            const messageId = event?.data?.email_id || event?.data?.id || null;
            const campo = { 'email.delivered': 'deliveredAt', 'email.bounced': 'bouncedAt', 'email.complained': 'complainedAt' }[type];
            if (campo && messageId) {
                await db.query(
                    `UPDATE "EmailSendDelivery" SET "${campo}" = COALESCE("${campo}", NOW())
                        ${campo === 'bouncedAt' ? `, "bounceType" = 'permanent'` : ''}
                     WHERE "providerMessageId" = $1 AND mode IN ('central', 'delegated')`,
                    [messageId]
                );
            }
        } catch { /* la tabla lateral es opcional para este webhook */ }
        const optOutTypes = ['email.bounced', 'email.complained', 'bounced', 'complained', 'spam'];
        if (optOutTypes.includes(type)) {
            const data = event.data || {};
            const rawTo = data.to || data.email || data.recipient;
            const emails = (Array.isArray(rawTo) ? rawTo : [rawTo])
                .filter(Boolean)
                .map((e) => String(e).trim().toLowerCase());
            for (const email of emails) {
                try {
                    await prisma.crmContact.updateMany({
                        where: { email: { equals: email, mode: 'insensitive' }, optedOutAt: null },
                        data: { optedOutAt: new Date(), totalFailed: { increment: 1 } },
                    });
                } catch (e) {
                    console.error('[emailMarketing] webhook opt-out error:', e.message);
                }
            }
            console.log(`[emailMarketing] webhook ${type} → baja de ${emails.length} email(s)`);
        }
        // Siempre responder 200 para que Resend no reintente innecesariamente.
        res.json({ ok: true });
    } catch (error) {
        console.error('[emailMarketing] handleResendWebhook:', error);
        res.json({ ok: true });
    }
};

/** Qué estado nuestro le corresponde a cada evento de Resend.
 *
 * `email.complained` se registra como `blocked` y no como `bounced`: una queja
 * de spam no es que la dirección rechazara el correo, es que la persona pidió
 * no recibirlo. Confundirlos haría creer que hay un problema de entrega donde
 * hay una decisión de quien lo recibió.
 *
 * `email.delivery_delayed` NO se traduce: un retraso no es un desenlace y
 * marcarlo como fallo mandaría a reintentar algo que todavía va en camino. */
const ESTADO_RESEND = {
    'email.sent': 'sent',
    'email.delivered': 'delivered',
    'email.opened': 'opened',
    'email.bounced': 'bounced',
    'email.complained': 'blocked',
    'email.failed': 'failed',
};

// Pixel transparente 1x1 (GIF) para el tracking de aperturas.
const TRACKING_PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

// Deriva un tipo de dispositivo grueso del user-agent (para analítica).
const deviceFromUA = (ua) => {
    const s = String(ua || '').toLowerCase();
    if (!s) return null;
    if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(s)) return 'tablet';
    if (/mobi|iphone|ipod|android.*mobile|windows phone/.test(s)) return 'mobile';
    return 'desktop';
};

// GET /api/public/em/o/:rid — apertura
export const trackOpen = async (req, res) => {
    try {
        const { rid } = req.params;
        const recipient = await prisma.emailCampaignRecipient.findUnique({ where: { id: rid } });
        if (recipient) {
            const device = recipient.device || deviceFromUA(req.headers['user-agent']);
            await prisma.emailCampaignRecipient.update({
                where: { id: rid },
                data: { openedAt: recipient.openedAt || new Date(), openCount: { increment: 1 }, device },
            });
            await prisma.emailCampaign.update({ where: { id: recipient.campaignId }, data: { openCount: { increment: 1 } } });
            await recordRecipientActivity({ recipient, kind: 'open', device: deviceFromUA(req.headers['user-agent']) });
        }
    } catch (error) {
        console.error('[emailMarketing] trackOpen:', error);
    }
    res.set('Content-Type', 'image/gif');
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.send(TRACKING_PIXEL);
};

// GET /api/public/em/c/:rid?u=URL — clic (registra y redirige)
export const trackClick = async (req, res) => {
    const { rid } = req.params;
    // El HTML escribe «&» como «&amp;»: así salía en los enlaces con parámetros.
    const target = typeof req.query.u === 'string' ? req.query.u.replace(/&amp;/g, '&') : '';
    const safeTarget = /^https?:\/\//i.test(target) ? target : null;
    try {
        const recipient = await prisma.emailCampaignRecipient.findUnique({ where: { id: rid } });
        if (recipient) {
            await prisma.emailCampaignRecipient.update({
                where: { id: rid },
                data: {
                    clickedAt: recipient.clickedAt || new Date(),
                    clickCount: { increment: 1 },
                    // un clic implica apertura
                    openedAt: recipient.openedAt || new Date(),
                    device: recipient.device || deviceFromUA(req.headers['user-agent']),
                },
            });
            await prisma.emailCampaign.update({ where: { id: recipient.campaignId }, data: { clickCount: { increment: 1 } } });
            await recordRecipientActivity({ recipient, kind: 'click', url: safeTarget, device: deviceFromUA(req.headers['user-agent']) });
            // Registra el enlace pulsado (para "enlaces más pulsados").
            if (safeTarget) {
                try {
                    await prisma.emailLinkClick.create({ data: { campaignId: recipient.campaignId, clubId: recipient.clubId, url: linkKey(safeTarget) } });
                } catch { /* noop */ }
            }
        }
    } catch (error) {
        console.error('[emailMarketing] trackClick:', error);
    }
    if (safeTarget) return res.redirect(safeTarget);
    res.status(400).send('Enlace inválido');
};
