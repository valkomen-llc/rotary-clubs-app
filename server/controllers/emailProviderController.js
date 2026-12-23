// ════════════════════════════════════════════════════════════════════
// PROVEEDOR DE CORREO POR SITIO — controlador (v4.1442.0)
//
// La pestaña «Proveedor» del Marketing por Correo Electrónico, ahora de cada
// sitio. Todas las rutas resuelven el sitio con `resolveMarketingClubId`:
// quien no es administrador de la plataforma sólo llega al suyo.
//
// Ninguna respuesta lleva una credencial: sólo «hay / no hay».
// ════════════════════════════════════════════════════════════════════
import { publicOriginOf } from '../lib/publicOrigin.js';
import db from '../lib/db.js';
import { resolveMarketingClubId, isPlatformAdmin } from '../lib/emailMarketingTenant.js';
import {
    ensureEmailProviderSchema, getProviderRow, saveProvider, disconnectProvider, setDelegation,
    listAudit, getSendState, publicState, getProviderByWebhookToken, loadSecrets, centralClubId, audit,
} from '../lib/emailProviderStore.js';
import {
    validateProviderInput, SMTP_PRESETS, isEmail, verifySvixSignature, mapProviderEvent, resolveSendMode,
} from '../lib/emailProviderSpec.js';
import { verifySiteProvider, sendProviderTest } from '../lib/siteEmailSender.js';

console.log('[emailProviderController] v4.1442.0 — proveedor de correo independiente por sitio');

const baseUrlOf = (req) => publicOriginOf(req);
const presetsView = Object.fromEntries(Object.entries(SMTP_PRESETS).map(([k, v]) => [k, { label: v.label, host: v.host, port: v.port, hint: v.hint }]));

// GET /provider — cómo envía este sitio y el estado de su proveedor.
export const getProvider = async (req, res) => {
    try {
        const clubId = await resolveMarketingClubId(req);
        if (!clubId) return res.status(400).json({ error: 'No hay un sitio asociado' });
        const state = await getSendState(clubId);
        res.json({ ...publicState(state, { baseUrl: baseUrlOf(req) }), presets: presetsView });
    } catch (error) {
        console.error('[emailProvider] getProvider:', error);
        res.status(500).json({ error: 'No se pudo cargar el proveedor de correo' });
    }
};

// PUT /provider — guarda proveedor, remitente y credencial (cifrada).
export const putProvider = async (req, res) => {
    try {
        const clubId = await resolveMarketingClubId(req, true);
        if (!clubId) return res.status(400).json({ error: 'No hay un sitio asociado' });
        const cur = await getProviderRow(clubId);
        // Cambiar de proveedor obliga a escribir la credencial del nuevo.
        const sameProvider = cur?.provider && cur.provider === req.body?.provider;
        const v = validateProviderInput(req.body || {}, { hasStoredSecret: !!cur?.hasSecret && !!sameProvider });
        if (!v.ok) return res.status(400).json({ error: v.errors[0], errors: v.errors });
        try {
            await saveProvider(clubId, v.value, { secret: v.secret, webhookSecret: v.webhookSecret, actor: req.user });
        } catch (e) {
            if (/TOKEN_ENCRYPTION_KEY/.test(e?.message || '')) {
                // Sin clave de cifrado NO se guarda en claro: se avisa.
                console.error('[emailProvider] falta TOKEN_ENCRYPTION_KEY: no se guardó la credencial');
                return res.status(503).json({ error: 'La plataforma no tiene configurado el cifrado de credenciales. Avisa al administrador de Club Platform.', code: 'ENCRYPTION_UNAVAILABLE' });
            }
            throw e;
        }
        const state = await getSendState(clubId);
        res.json(publicState(state, { baseUrl: baseUrlOf(req) }));
    } catch (error) {
        console.error('[emailProvider] putProvider:', error?.message);
        res.status(500).json({ error: 'No se pudo guardar el proveedor de correo' });
    }
};

// POST /provider/verify — comprueba la credencial contra el proveedor.
export const verifyProvider = async (req, res) => {
    try {
        const clubId = await resolveMarketingClubId(req, true);
        if (!clubId) return res.status(400).json({ error: 'No hay un sitio asociado' });
        const result = await verifySiteProvider(clubId, { actor: req.user });
        const state = await getSendState(clubId);
        res.json({ result, ...publicState(state, { baseUrl: baseUrlOf(req) }) });
    } catch (error) {
        console.error('[emailProvider] verifyProvider:', error?.message);
        res.status(500).json({ error: 'No se pudo verificar el proveedor de correo' });
    }
};

// POST /provider/test — correo de prueba con la credencial del sitio.
export const testProvider = async (req, res) => {
    try {
        const clubId = await resolveMarketingClubId(req, true);
        if (!clubId) return res.status(400).json({ error: 'No hay un sitio asociado' });
        const to = String(req.body?.to || '').trim();
        if (!isEmail(to)) return res.status(400).json({ error: 'La dirección de prueba no es válida' });
        const result = await sendProviderTest(clubId, to, { actor: req.user });
        const state = await getSendState(clubId);
        if (!result.success) {
            return res.status(502).json({ error: result.error || 'El proveedor no pudo enviar la prueba', ...publicState(state, { baseUrl: baseUrlOf(req) }) });
        }
        res.json({ success: true, ...publicState(state, { baseUrl: baseUrlOf(req) }) });
    } catch (error) {
        console.error('[emailProvider] testProvider:', error?.message);
        res.status(500).json({ error: 'No se pudo enviar el correo de prueba' });
    }
};

// DELETE /provider — desconecta el proveedor propio del sitio.
export const deleteProvider = async (req, res) => {
    try {
        const clubId = await resolveMarketingClubId(req, true);
        if (!clubId) return res.status(400).json({ error: 'No hay un sitio asociado' });
        await disconnectProvider(clubId, req.user);
        const state = await getSendState(clubId);
        res.json(publicState(state, { baseUrl: baseUrlOf(req) }));
    } catch (error) {
        console.error('[emailProvider] deleteProvider:', error?.message);
        res.status(500).json({ error: 'No se pudo desconectar el proveedor' });
    }
};

// GET /provider/audit — registro de actividad del proveedor del sitio.
export const getProviderAudit = async (req, res) => {
    try {
        const clubId = await resolveMarketingClubId(req);
        if (!clubId) return res.json({ events: [] });
        res.json({ events: await listAudit(clubId, req.query.limit) });
    } catch (error) {
        console.error('[emailProvider] getProviderAudit:', error?.message);
        res.status(500).json({ error: 'No se pudo cargar el registro' });
    }
};

// ── Administración central ────────────────────────────────────────────

// GET /provider/sites — estado del correo de cada organización. Sólo el
// administrador de la plataforma. Indicadores operativos; ninguna credencial
// y ningún contenido de campaña.
export const listSitesStatus = async (req, res) => {
    try {
        if (!isPlatformAdmin(req.user)) return res.status(403).json({ error: 'Access denied' });
        await ensureEmailProviderSchema();
        const { getClubSiteModules } = await import('../lib/siteModulesFeatures.js');
        const central = await centralClubId();
        const r = await db.query(`
            SELECT c.id, c.name, c.type, c.status AS "siteStatus", c.domain, c.subdomain,
                   p.provider, p.status, p."fromEmail", p."sendingDomain", p."domainStatus", p."lastVerifiedAt",
                   p."lastError", p."lastErrorAt", p.delegated, p."delegatedAt",
                   (p."secretEnc" IS NOT NULL) AS "hasSecret",
                   (p."webhookSecretEnc" IS NOT NULL) AS "hasWebhookSecret",
                   COALESCE(k.campaigns, 0)::int AS campaigns,
                   COALESCE(k.sending, 0)::int AS sending,
                   COALESCE(k.scheduled, 0)::int AS scheduled,
                   COALESCE(k.failed, 0)::int AS "failedCampaigns",
                   COALESCE(d.sent30, 0)::int AS "sent30d",
                   COALESCE(q.queued, 0)::int AS queued
            FROM "Club" c
            LEFT JOIN "EmailSiteProvider" p ON p."clubId" = c.id
            LEFT JOIN (
                SELECT "clubId", COUNT(*) AS campaigns,
                       COUNT(*) FILTER (WHERE status = 'sending') AS sending,
                       COUNT(*) FILTER (WHERE status = 'scheduled') AS scheduled,
                       COUNT(*) FILTER (WHERE status = 'failed') AS failed
                FROM "EmailCampaign" GROUP BY "clubId"
            ) k ON k."clubId" = c.id
            LEFT JOIN (
                SELECT "clubId", COUNT(*) AS sent30 FROM "EmailCampaignRecipient"
                WHERE status = 'sent' AND "createdAt" > NOW() - INTERVAL '30 days' GROUP BY "clubId"
            ) d ON d."clubId" = c.id
            LEFT JOIN (
                SELECT "clubId", COUNT(*) AS queued FROM "EmailCampaignRecipient"
                WHERE status IN ('queued', 'sending') GROUP BY "clubId"
            ) q ON q."clubId" = c.id
            ORDER BY c.name ASC`);
        const sites = [];
        for (const row of r.rows) {
            const isCentral = row.id === central;
            const mods = await getClubSiteModules(row.id).catch(() => null);
            const mode = resolveSendMode({ isCentral, row });
            sites.push({
                id: row.id, name: row.name, type: row.type, siteStatus: row.siteStatus,
                host: row.domain || (row.subdomain ? `${row.subdomain}.clubplatform.org` : null),
                isCentral,
                moduleEnabled: isCentral ? true : mods?.modules?.email_marketing !== false,
                mode: mode.mode, canSend: mode.canSend,
                provider: row.provider || null, status: row.status || 'unconfigured',
                fromEmail: row.fromEmail || null, sendingDomain: row.sendingDomain || null, domainStatus: row.domainStatus || null,
                lastVerifiedAt: row.lastVerifiedAt, lastError: row.lastError, lastErrorAt: row.lastErrorAt,
                delegated: !!row.delegated, delegatedAt: row.delegatedAt,
                webhookReady: !!row.hasWebhookSecret,
                campaigns: row.campaigns, sending: row.sending, scheduled: row.scheduled,
                failedCampaigns: row.failedCampaigns, sent30d: row.sent30d, queued: row.queued,
            });
        }
        const withModule = sites.filter((s) => s.moduleEnabled && !s.isCentral);
        res.json({
            sites,
            summary: {
                total: sites.length,
                moduleEnabled: withModule.length,
                ownProvider: sites.filter((s) => s.mode === 'own').length,
                delegated: sites.filter((s) => s.mode === 'delegated').length,
                withErrors: sites.filter((s) => s.status === 'error').length,
                pending: sites.filter((s) => s.status === 'pending').length,
                queued: sites.reduce((n, s) => n + s.queued, 0),
            },
        });
    } catch (error) {
        console.error('[emailProvider] listSitesStatus:', error?.message);
        res.status(500).json({ error: 'No se pudo cargar el estado de los sitios' });
    }
};

// POST /provider/sites/:clubId/delegation { enabled, note } — autoriza o
// retira el envío por la infraestructura central. Decisión EXPLÍCITA del
// administrador de la plataforma; queda en el registro del sitio.
export const setSiteDelegation = async (req, res) => {
    try {
        if (!isPlatformAdmin(req.user)) return res.status(403).json({ error: 'Access denied' });
        const clubId = String(req.params.clubId || '');
        const exists = await db.query(`SELECT 1 FROM "Club" WHERE id = $1`, [clubId]);
        if (!exists.rows.length) return res.status(404).json({ error: 'Sitio no encontrado' });
        await setDelegation(clubId, !!req.body?.enabled, { actor: req.user, note: req.body?.note });
        const state = await getSendState(clubId);
        res.json(publicState(state));
    } catch (error) {
        console.error('[emailProvider] setSiteDelegation:', error?.message);
        res.status(500).json({ error: 'No se pudo cambiar la delegación' });
    }
};

// GET /provider/sites/:clubId/audit — soporte: el registro de un sitio.
export const getSiteAudit = async (req, res) => {
    try {
        if (!isPlatformAdmin(req.user)) return res.status(403).json({ error: 'Access denied' });
        await audit(String(req.params.clubId), 'support_audit_viewed', req.user, {});
        res.json({ events: await listAudit(String(req.params.clubId), 50) });
    } catch (error) {
        console.error('[emailProvider] getSiteAudit:', error?.message);
        res.status(500).json({ error: 'No se pudo cargar el registro' });
    }
};

// ── Webhook por sitio ─────────────────────────────────────────────────
//
// POST /api/public/em/webhook/:token
//
// Cada sitio tiene SU dirección (token aleatorio) y SU secreto de firma. El
// sitio se identifica por el token de la URL —no por nada que venga en el
// cuerpo— y el evento sólo se acepta con la firma Svix válida de ese sitio.
// Todo lo que se actualiza se filtra por ese `clubId`: un evento de una
// organización no puede tocar los datos de otra aunque conozca un id ajeno.
export const handleSiteWebhook = async (req, res) => {
    let eventKey = null;
    try {
        const row = await getProviderByWebhookToken(String(req.params.token || ''));
        if (!row) return res.status(404).json({ error: 'Not found' });
        const clubId = row.clubId;
        const { webhookSecret } = await loadSecrets(clubId);
        if (!webhookSecret) return res.status(401).json({ error: 'Webhook sin secreto de firma configurado' });

        const raw = req.rawBody;
        const svixId = req.headers['svix-id'];
        const valid = raw && verifySvixSignature({
            secret: webhookSecret, id: svixId, timestamp: req.headers['svix-timestamp'],
            signature: req.headers['svix-signature'], rawBody: raw,
        });
        if (!valid) return res.status(401).json({ error: 'Firma inválida' });

        // Idempotencia: el mismo evento no se aplica dos veces.
        const first = await db.query(
            `INSERT INTO "EmailProviderWebhookEvent" (id, "clubId", type) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING RETURNING id`,
            [`${clubId}:${svixId}`, clubId, String(req.body?.type || '').slice(0, 60)]
        );
        if (!first.rows.length) return res.json({ ok: true, duplicate: true });
        eventKey = `${clubId}:${svixId}`;

        const ev = mapProviderEvent(req.body || {});
        if (ev.field && ev.messageId) {
            const at = ev.at && !Number.isNaN(new Date(ev.at).getTime()) ? new Date(ev.at) : new Date();
            const sets = [`"${ev.field}" = COALESCE("${ev.field}", $3)`];
            const params = [clubId, ev.messageId, at];
            if (ev.bounceType) { params.push(ev.bounceType); sets.push(`"bounceType" = $${params.length}`); }
            if (ev.error) { params.push(ev.error); sets.push(`error = $${params.length}`); }
            const upd = await db.query(
                `UPDATE "EmailSendDelivery" SET ${sets.join(', ')} WHERE "clubId" = $1 AND "providerMessageId" = $2 RETURNING rid`,
                params
            );
            // Un fallo definitivo informado después corrige el estado del destinatario.
            if (upd.rows.length && (ev.field === 'failedAt' || (ev.field === 'bouncedAt' && ev.bounceType === 'permanent'))) {
                await db.query(
                    `UPDATE "EmailCampaignRecipient" SET status = 'failed' WHERE id = ANY($1::text[]) AND "clubId" = $2 AND status = 'sent'`,
                    [upd.rows.map((x) => x.rid), clubId]
                );
            }
        }
        // Rebote permanente o queja: baja del contacto, SÓLO en este sitio.
        if (ev.optOut && ev.to.length) {
            await db.query(
                `UPDATE "WhatsAppContact" SET "optedOutAt" = NOW(), "totalFailed" = COALESCE("totalFailed", 0) + 1
                 WHERE "clubId" = $1 AND lower(email) = ANY($2::text[]) AND "optedOutAt" IS NULL`,
                [clubId, ev.to]
            );
        }
        res.json({ ok: true });
    } catch (error) {
        console.error('[emailProvider] handleSiteWebhook:', error?.message);
        // 500 a propósito: el proveedor reintenta. Se libera la marca de
        // idempotencia para que ese reintento SÍ se aplique.
        if (eventKey) await db.query(`DELETE FROM "EmailProviderWebhookEvent" WHERE id = $1`, [eventKey]).catch(() => {});
        res.status(500).json({ error: 'error' });
    }
};
