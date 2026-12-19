// ════════════════════════════════════════════════════════════════════
// Notificaciones de documentación por WhatsApp — v4.1462.0
//
// El segundo canal de los «Recordatorios de documentación» de la Feria
// (el primero es el correo). Sale por la LÍNEA de WhatsApp que el comité elige
// —la de la Feria, una conexión del CRM de la plataforma— con UNA plantilla
// fija que este archivo define y somete a Meta.
//
// ⚠️ LA PLANTILLA ES DE UTILIDAD, Y ES LA VERDAD: avisa a quien postuló un
// proyecto qué le falta de SU postulación. No es promoción. Eso además hace que
// llegue a los números de EE. UU. (+1), a los que Meta no entrega MARKETING
// (código 131049, ver `whatsappCampaignFailure.js`).
//
// ⚠️ NO SE REUSA `templates.controller.js` (exige ser operador de la
// plataforma y trabaja sobre la cuenta seleccionada en el CRM). Aquí la cuenta
// la decide la configuración de la edición (`documentTracking.whatsapp`) y el
// permiso lo da el perfil de la Feria. Se reutilizan las PIEZAS: las reglas de
// Meta (`validateTemplate`, `toMetaComponents`), la credencial por conexión
// (`openToken`), el registro de salida (`logOutbound`) y la exclusión
// (`WhatsAppContact.optedOutAt`).
//
// ⚠️ EN WHATSAPP NO VIAJA NINGÚN ENLACE CON TOKEN: la dirección es la de
// «Mi Proyecto» (`portalLinkFor`, sin credenciales). El cuerpo enviado queda en
// `CrmOutboundLog`.
// ════════════════════════════════════════════════════════════════════
import crypto from 'node:crypto';
import db from './db.js';
import { validateTemplate, toMetaComponents, renderPreview } from './templateSpec.js';
import { listConnections, getConnection, openToken } from './whatsappConnectionStore.js';
import { resolvePlatformClubId } from './crmTenant.js';
import { validateForMeta } from './phone.js';
import { logOutbound } from './crmWebhookAudit.js';

const WA_API_BASE = `https://graph.facebook.com/${process.env.WA_API_VERSION || 'v21.0'}`;
const META_TIMEOUT_MS = 15_000;

// ── Las plantillas (puras) ───────────────────────────────────────────
// v4.1463 — Cuatro formatos, uno por lo que se pide. La herramienta ELIGE una
// aprobada; administrarlas (crear, enviar a Meta, consultar) es el bloque
// «WhatsApp» de la configuración. Todas de UTILIDAD.
const SIGN = 'Feria de Proyectos Rotary Colombia';
export const DOC_WA_TEMPLATE = Object.freeze({
    focus: 'all',
    name: 'feria_documentacion_pendiente',
    displayName: 'Feria · Documentación pendiente del proyecto',
    category: 'UTILITY',
    language: 'es',
    headerType: 'NONE',
    headerContent: null,
    bodyText: 'Hola {{1}}, le escribimos del comité organizador de la Feria de Proyectos Rotary Colombia. '
        + 'Su proyecto {{2}} todavía tiene pendiente: {{3}}. '
        + 'Puede completarlo desde «Mi Proyecto» en {{4}}. Gracias por su colaboración.',
    footerText: 'Feria de Proyectos Rotary Colombia',
    buttons: [],
    variableTokens: ['contact.name', 'project.name', 'project.pending', 'portal.link'],
    variableSamples: ['María Pérez', 'Agua para comunidades indígenas', 'el video del proyecto', 'https://rotaryprojectfaircolombia.org/mi-proyecto'],
    folder: null,
});
const focused = (focus, name, displayName, what, how) => Object.freeze({
    focus, name, displayName, category: 'UTILITY', language: 'es', headerType: 'NONE', headerContent: null,
    bodyText: `Hola {{1}}, le escribimos del comité organizador de la Feria de Proyectos Rotary Colombia. Aún no hemos recibido ${what} de su proyecto {{2}}. ${how} desde «Mi Proyecto» en {{3}}. Gracias por su colaboración.`,
    footerText: SIGN, buttons: [],
    variableTokens: ['contact.name', 'project.name', 'portal.link'],
    variableSamples: ['María Pérez', 'Agua para comunidades indígenas', 'https://rotaryprojectfaircolombia.org/mi-proyecto'],
    folder: null,
});
export const DOC_WA_TEMPLATES = [
    focused('presentation', 'feria_presentacion_pendiente', 'Feria · Presentación pendiente', 'la presentación', 'Puede cargarla en PDF o PowerPoint'),
    focused('video', 'feria_video_pendiente', 'Feria · Video pendiente', 'el video', 'Puede cargarlo'),
    focused('both', 'feria_presentacion_video_pendientes', 'Feria · Presentación y video pendientes', 'la presentación ni el video', 'Puede cargarlos'),
    DOC_WA_TEMPLATE,
];
export const waSpecByName = (name) => DOC_WA_TEMPLATES.find(t => t.name === name) || null;
export const waSpecForFocus = (focus) => DOC_WA_TEMPLATES.find(t => t.focus === (['presentation', 'video', 'both'].includes(focus) ? focus : 'all'));

/** Lo que falta, en palabras, según el foco del envío. */
const FOCUS_TEXT = {
    presentation: 'la presentación del proyecto',
    video: 'el video del proyecto',
    both: 'la presentación y el video del proyecto',
};
const SHORT_TEXT = { Formulación: 'la Formulación', FDD: 'la solicitud FDD', Presentación: 'la presentación', Video: 'el video' };
export const pendingPhrase = (pendingShorts = [], focus = null) => {
    if (focus && FOCUS_TEXT[focus]) return FOCUS_TEXT[focus];
    const parts = pendingShorts.map(s => SHORT_TEXT[s] || s).filter(Boolean);
    if (!parts.length) return 'información del proyecto';
    if (parts.length === 1) return parts[0];
    return `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`;
};

// Meta rechaza parámetros con saltos de línea, tabulaciones o más de cuatro
// espacios seguidos, y vacíos.
const param = (v, max = 160) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, max) || '—';

/** Las variables de UNA plantilla, en el orden de sus `variableTokens`. */
export const docTemplateVariables = ({ name, projectName, pending, link }, spec = DOC_WA_TEMPLATE) => {
    const by = {
        'contact.name': param(String(name || '').split(/\s+/)[0] || 'equipo', 60),
        'project.name': param(projectName, 120),
        'project.pending': param(pending, 120),
        'portal.link': param(link, 200),
    };
    return spec.variableTokens.map(t => by[t] ?? '—');
};

export const docTemplatePreview = (vars, spec = DOC_WA_TEMPLATE) => renderPreview(spec, vars || spec.variableSamples);
export const docTemplateValidation = (spec = DOC_WA_TEMPLATE) => validateTemplate(spec);

// ── Lectura ──────────────────────────────────────────────────────────
const timed = (url, init = {}) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), META_TIMEOUT_MS);
    return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(t));
};

/** Las líneas de la plataforma que pueden INICIAR un envío (no las QR). */
export const listSendingLines = async () => {
    const clubId = await resolvePlatformClubId().catch(() => null);
    if (!clubId) return { clubId: null, lines: [] };
    const rows = await listConnections(clubId).catch(() => []);
    return {
        clubId,
        lines: rows
            .filter(c => c.webhookProvider !== 'evolution_qr' && c.phoneNumberId && c.wabaId)
            .map(c => ({ id: c.id, label: c.displayName || c.phoneNumber || c.id, phone: c.phoneNumber || null, status: c.status || null })),
    };
};

/** La fila de la plantilla de documentación en ESA línea (o null). */
const templateRow = async (clubId, connection, spec = DOC_WA_TEMPLATE) => {
    const { rows } = await db.query(
        `SELECT * FROM "WhatsAppTemplate" WHERE "clubId" = $1 AND name = $2 AND language = $3
           AND ("connectionId" = $4 OR (COALESCE("wabaId", '') = $5 AND "connectionId" IS NULL))
         ORDER BY "updatedAt" DESC LIMIT 1`,
        [clubId, spec.name, spec.language, connection.id, connection.wabaId || '']
    ).catch(() => ({ rows: [] }));
    return rows[0] || null;
};

const statusOf = (row) => {
    const s = String(row?.status || '').toLowerCase();
    if (!row) return { key: 'missing', label: 'Sin crear', ready: false };
    if (s === 'approved') return { key: 'approved', label: 'Aprobada por Meta', ready: true };
    if (s === 'rejected') return { key: 'rejected', label: `Rechazada por Meta${row.rejectionReason ? `: ${row.rejectionReason}` : ''}`, ready: false };
    if (!row.metaTemplateId) return { key: 'draft', label: 'Creada, sin enviar a Meta', ready: false };
    return { key: 'pending', label: 'En revisión de Meta (de minutos a 24 h)', ready: false };
};

/** Estado del canal para ESTA edición: línea elegida, plantilla y si se puede enviar. */
export const docWhatsAppStatus = async (connectionId) => {
    const { clubId, lines } = await listSendingLines();
    const line = lines.find(l => l.id === connectionId) || null;
    const describe = (spec, st = { key: 'missing', label: 'Sin crear', ready: false }) => ({
        focus: spec.focus, name: spec.name, displayName: spec.displayName, category: spec.category, language: spec.language,
        body: spec.bodyText, footer: spec.footerText, preview: docTemplatePreview(null, spec), status: st,
    });
    const base = {
        lines, connectionId: line ? connectionId : null,
        template: describe(DOC_WA_TEMPLATE),
        templates: DOC_WA_TEMPLATES.map(t => describe(t)),
    };
    if (!clubId) return { ...base, status: { key: 'no_crm', label: 'La plataforma no tiene WhatsApp configurado.', ready: false } };
    if (!line) return { ...base, status: { key: 'no_line', label: connectionId ? 'La línea elegida ya no está conectada.' : 'Elige la línea de WhatsApp de la Feria.', ready: false } };
    const conn = await getConnection(connectionId, { clubId }).catch(() => null);
    if (!conn) return { ...base, status: { key: 'no_line', label: 'La línea elegida ya no está conectada.', ready: false } };
    const templates = [];
    for (const spec of DOC_WA_TEMPLATES) templates.push(describe(spec, statusOf(await templateRow(clubId, conn, spec))));
    const ready = templates.filter(t => t.status.ready);
    const pending = templates.filter(t => t.status.key === 'pending').length;
    const status = ready.length
        ? { key: 'approved', label: `${ready.length} de ${templates.length} plantillas aprobadas por Meta`, ready: true }
        : pending ? { key: 'pending', label: 'Plantillas en revisión de Meta (de minutos a 24 h)', ready: false }
            : { key: 'missing', label: 'Plantillas sin crear o rechazadas', ready: false };
    return { ...base, templates, template: templates.find(t => t.focus === 'all'), status };
};

// ── Escritura ────────────────────────────────────────────────────────
const lineCredentials = async (connectionId) => {
    const clubId = await resolvePlatformClubId().catch(() => null);
    if (!clubId) throw Object.assign(new Error('La plataforma no tiene WhatsApp configurado.'), { status: 409 });
    const conn = await getConnection(connectionId, { clubId }).catch(() => null);
    if (!conn || conn.webhookProvider === 'evolution_qr') throw Object.assign(new Error('La línea elegida no existe o no puede iniciar envíos.'), { status: 409 });
    const { token, detail } = openToken(conn.accessTokenEnc);
    if (!token) throw Object.assign(new Error(detail || 'La línea no tiene un token válido.'), { status: 409 });
    return { clubId, conn, token };
};

/**
 * Crea (si falta) la plantilla en la base, atada a la línea, y la SOMETE a
 * Meta. Idempotente: ya enviada, sólo devuelve su estado.
 */
export const submitDocTemplate = async (connectionId, only = null) => {
    const { clubId, conn, token } = await lineCredentials(connectionId);
    const specs = DOC_WA_TEMPLATES.filter(t => !only || t.focus === only || t.name === only);
    const results = [];
    for (const t of specs) {
        const v = docTemplateValidation(t);
        if (!v.ok) throw Object.assign(new Error(`La plantilla ${t.name} no cumple las reglas de Meta: ${v.errors.join(' ')}`), { status: 500 });
        let row = await templateRow(clubId, conn, t);
        if (row?.metaTemplateId && row.status !== 'rejected') { results.push({ name: t.name, status: statusOf(row) }); continue; }
        if (!row) {
            const ins = await db.query(
                `INSERT INTO "WhatsAppTemplate"
                   (id,"clubId",name,"displayName",category,folder,language,status,"headerType","headerContent",
                    "bodyText","footerText",buttons,"variableTokens","variableSamples","connectionId","wabaId","createdAt","updatedAt")
                 VALUES ($1,$2,$3,$4,$5,NULL,$6,'draft',$7,NULL,$8,$9,'[]',$10,$11,$12,$13,NOW(),NOW()) RETURNING *`,
                [crypto.randomUUID(), clubId, t.name, t.displayName, t.category, t.language, t.headerType, t.bodyText, t.footerText,
                 JSON.stringify(t.variableTokens), JSON.stringify(t.variableSamples), conn.id, conn.wabaId]
            );
            row = ins.rows[0];
        }
        const payload = { name: t.name, language: t.language, category: t.category, components: toMetaComponents(t) };
        const res = await timed(`${WA_API_BASE}/${conn.wabaId}/message_templates`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) {
            const detail = data.error?.error_user_msg || data.error?.message || `Meta respondió ${res.status}`;
            if (/already exists|ya existe/i.test(detail)) { results.push({ name: t.name, adopted: true }); continue; }
            await db.query(`UPDATE "WhatsAppTemplate" SET status='rejected',"rejectionReason"=$1,"updatedAt"=NOW() WHERE id=$2`, [String(detail).slice(0, 500), row.id]).catch(() => {});
            results.push({ name: t.name, error: `Meta rechazó la plantilla: ${detail}` });
            continue;
        }
        const up = await db.query(
            `UPDATE "WhatsAppTemplate" SET "metaTemplateId"=$1, status=$2, "rejectionReason"=NULL, "submittedAt"=NOW(), "updatedAt"=NOW() WHERE id=$3 RETURNING *`,
            [data.id || null, String(data.status || 'pending').toLowerCase(), row.id]
        );
        results.push({ name: t.name, status: statusOf(up.rows[0]) });
    }
    if (results.some(r => r.adopted)) await syncDocTemplate(connectionId);
    const errors = results.filter(r => r.error);
    if (errors.length === results.length && errors.length) throw Object.assign(new Error(errors.map(e => `${e.name}: ${e.error}`).join(' · ')), { status: 400 });
    return { results, errors: errors.map(e => `${e.name}: ${e.error}`) };
};

/** Pregunta a Meta el estado de las plantillas en esa línea y lo guarda. */
export const syncDocTemplate = async (connectionId) => {
    const { clubId, conn, token } = await lineCredentials(connectionId);
    const res = await timed(`${WA_API_BASE}/${conn.wabaId}/message_templates?fields=id,name,language,status,category,rejected_reason&limit=200`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw Object.assign(new Error(`Meta respondió: ${data.error?.message || res.status}`), { status: 502 });
    const out = [];
    for (const t of DOC_WA_TEMPLATES) {
        const remote = (data.data || []).find(x => x.name === t.name && String(x.language).toLowerCase().startsWith('es'));
        let row = await templateRow(clubId, conn, t);
        if (!remote) { out.push({ name: t.name, status: statusOf(row && !row.metaTemplateId ? row : null) }); continue; }
        const status = String(remote.status || '').toLowerCase();
        const reason = remote.rejected_reason && remote.rejected_reason !== 'NONE' ? String(remote.rejected_reason) : null;
        if (row) {
            const up = await db.query(
                `UPDATE "WhatsAppTemplate" SET "metaTemplateId"=$1, status=$2, "rejectionReason"=$3, category=$4, "updatedAt"=NOW() WHERE id=$5 RETURNING *`,
                [remote.id, status, reason, remote.category || t.category, row.id]
            );
            row = up.rows[0];
        } else {
            const ins = await db.query(
                `INSERT INTO "WhatsAppTemplate"
                   (id,"clubId",name,"displayName",category,folder,language,status,"headerType","headerContent",
                    "bodyText","footerText",buttons,"variableTokens","variableSamples","connectionId","wabaId","metaTemplateId","rejectionReason","createdAt","updatedAt")
                 VALUES ($1,$2,$3,$4,$5,NULL,$6,$7,$8,NULL,$9,$10,'[]',$11,$12,$13,$14,$15,$16,NOW(),NOW()) RETURNING *`,
                [crypto.randomUUID(), clubId, t.name, t.displayName, remote.category || t.category, t.language, status, t.headerType, t.bodyText, t.footerText,
                 JSON.stringify(t.variableTokens), JSON.stringify(t.variableSamples), conn.id, conn.wabaId, remote.id, reason]
            );
            row = ins.rows[0];
        }
        out.push({ name: t.name, status: statusOf(row) });
    }
    return { results: out };
};

/** ¿Pidió la baja ese número en el CRM? (no se le escribe). */
export const isOptedOut = async (clubId, e164) => {
    const digits = String(e164 || '').replace(/\D/g, '');
    if (!digits) return false;
    const { rows } = await db.query(
        `SELECT 1 FROM "WhatsAppContact" WHERE "clubId" = $1 AND regexp_replace(COALESCE(phone,''), '\\D', '', 'g') = $2
           AND ("optedOutAt" IS NOT NULL OR lower(COALESCE(status,'')) IN ('unsubscribed','blocked')) LIMIT 1`,
        [clubId, digits]
    ).catch(() => ({ rows: [] }));
    return rows.length > 0;
};

/** Manda la plantilla a UN número por la línea elegida. Nunca lanza: devuelve el resultado. */
export const sendDocTemplate = async ({ connectionId, phone, variables, spec = DOC_WA_TEMPLATE }) => {
    let ctx;
    try { ctx = await lineCredentials(connectionId); } catch (e) { return { ok: false, error: e.message }; }
    const v = validateForMeta(phone);
    if (!v.ok) return { ok: false, error: `Número inválido: ${v.reason || 'formato'}` };
    const body = {
        messaging_product: 'whatsapp', to: v.e164, type: 'template',
        template: {
            name: spec.name, language: { code: spec.language },
            components: [{ type: 'body', parameters: variables.map(x => ({ type: 'text', text: String(x) })) }],
        },
    };
    const url = `${WA_API_BASE}/${ctx.conn.phoneNumberId}/messages`;
    const started = Date.now();
    let status = null; let data = null; let thrown = null;
    try {
        const res = await timed(url, { method: 'POST', headers: { Authorization: `Bearer ${ctx.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        status = res.status;
        data = await res.json().catch(() => ({}));
    } catch (e) { thrown = e; }
    const err = data?.error || null;
    const ok = !thrown && !err && status !== null && status < 400;
    await logOutbound({
        clubId: ctx.clubId, operation: 'document_reminder', endpoint: url, requestBody: body, httpStatus: status, responseBody: data,
        messageId: data?.messages?.[0]?.id || null, errorCode: err?.code ?? (thrown ? 'network' : (ok ? null : status)),
        errorMessage: err?.message || thrown?.message || null, durationMs: Date.now() - started, ok,
        phone: v.e164, templateName: spec.name,
    }).catch(() => {});
    if (ok) return { ok: true, messageId: data?.messages?.[0]?.id || null, e164: v.e164 };
    const code = err?.code ? ` (código ${err.code})` : '';
    return { ok: false, error: `${err?.error_data?.details || err?.message || thrown?.message || `Meta respondió ${status}`}${code}`, e164: v.e164 };
};

export default {
    DOC_WA_TEMPLATE, DOC_WA_TEMPLATES, waSpecByName, waSpecForFocus, pendingPhrase, docTemplateVariables, docTemplatePreview, docTemplateValidation,
    listSendingLines, docWhatsAppStatus, submitDocTemplate, syncDocTemplate, isOptedOut, sendDocTemplate,
};
