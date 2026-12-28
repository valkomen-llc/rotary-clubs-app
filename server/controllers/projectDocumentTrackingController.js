// ════════════════════════════════════════════════════════════════════
// Seguimiento documental de los proyectos de la Feria (v4.1332.0)
//
// Convierte «Proyectos postulados» en un centro de control del cumplimiento
// documental: indicadores, detalle por proyecto, revisión del comité,
// aplicabilidad por proyecto, recordatorios con vista previa y registro, la
// configuración (fecha límite y requisitos) y, del lado del club, la ENTREGA
// de la presentación y su propio avance documental.
//
// ⚠️ UNA SOLA CUENTA. Todo porcentaje sale de `trackingOf` (criterio puro) con
// `formProgressOf` (motor de formularios): el mismo número en el listado, el
// detalle, los indicadores, las exportaciones, el correo y «Mi Proyecto».
//
// ⚠️ EL COMITÉ NO EDITA LAS RESPUESTAS DEL CLUB DESDE AQUÍ. Revisar, pedir una
// corrección, marcar «No aplica» u observar escriben SÓLO en
// `ProjectDocumentReview` / el historial: ninguna ruta de este archivo hace
// UPDATE a los formularios, al pago ni al estado del proyecto.
// ════════════════════════════════════════════════════════════════════
import { publicOriginOf } from '../lib/publicOrigin.js';
import { mirrorReminderBatch, registerReminderRecipient, reminderCampaignId, reminderRecipientId } from '../lib/documentReminderCampaign.js';
import { normalizeCopies, buildCopyEmail, copyDedupeKey, COPY_CHANNEL } from '../lib/documentReminderCopies.js';
import { instrumentReminderHtml } from '../lib/documentReminderDelivery.js';
import { ensureEmailProviderSchema, recordSendResult } from '../lib/emailProviderStore.js';
import { randomUUID } from 'node:crypto';
import db from '../lib/db.js';
import { withAccess, actorFrom, buildFilters } from './projectFairAdminController.js';
import {
    readConfigForSubmission, logEvent, sendFairEmail, portalLinkFor, headerLogoHtml, footerBrandingHtml,
} from './projectFairController.js';
import { editability, readRecord, formIsAvailable } from './projectFormsController.js';
import { MASTER_FORM_KEY } from '../lib/projectFormsRegistry.js';
import { fairPostClosePolicyOf, fairFormEditVerdict } from '../lib/projectFairLifecycle.js';
import { ensureProjectDocumentSchema } from '../lib/ensureProjectDocumentSchema.js';
import { loadTracking } from '../lib/projectDocumentTrackingStore.js';
import {
    summarizeDelivery, groupClubs, clubsInView, deliveryViewOptions, deliveryUnitOf,
} from '../lib/projectDeliveryTracking.js';
import {
    normalizeTrackingConfig, compactTracking, summarizeTracking, matchesDocFilters, docViewOptions,
    REQUIREMENTS, REQUIREMENT_KEYS, requirementMeta, MODES, REVIEW_KEYS, REMINDER_SCOPES, REMINDER_SCOPE_KEYS,
    inReminderScope, documentReminderVerdict, groupByRecipient, reminderDedupeKey, fmtDateEs, deadlineOf,
    normalizeChannels, focusOf, reminderSubject,
} from '../lib/projectDocumentTracking.js';
import {
    docTemplateVariables, docTemplatePreview, pendingPhrase, docWhatsAppStatus,
    submitDocTemplate, syncDocTemplate, isOptedOut, sendDocTemplate, waSpecByName, waSpecForFocus,
} from '../lib/documentNotifyWhatsApp.js';
import {
    seedDocEmailTemplates, listSiteEmailTemplates, renderDocEmail, focusKeyOf, FAIR_SITE_CLUB_ID,
} from '../lib/documentNotifyTemplates.js';
import { getTemplate as getEmailTemplate } from '../lib/contentActivationTemplates.js';
import { resolvePlatformClubId } from '../lib/crmTenant.js';
import { validateForMeta } from '../lib/phone.js';
import { projectContactOf } from '../lib/projectContact.js';
import {
    checkUploadMeta, judgeUploadedFile, fmtBytes, RESOURCE_FORMATS, ACCEPTED_EXTENSIONS,
} from '../lib/projectFairResourceSpec.js';
import {
    presignResourceUpload, inspectResourceObject, resourceKeyBelongs, resourceObjectExists,
    signedResourceDownload, deleteRejectedObject,
} from '../lib/projectFairResourceStorage.js';

console.log('[projectDocumentTrackingController] v4.1484.0 cargado — Seguimiento documental de proyectos (contacto directo con el encargado por WhatsApp Web y correo, v4.1484; destinatarios adicionales que reciben copia, v4.1471; el intervalo mínimo entre recordatorios se mide por canal, v4.1467; cada envío de notificaciones queda como campaña en Marketing por Correo y los correos salen espaciados, v4.1466; + presentaciones y videos por clubes y por proyectos, v4.1455; cada indicador despliega sus clubes, v4.1456; notificaciones masivas por correo y WhatsApp, v4.1462; plantillas elegidas de Marketing por Correo y de Meta, v4.1463): avance real de Formulación y FDD con el motor de «Mi Proyecto», entrega y validación de la presentación, video, Video Pitch aparte, semáforo con fecha límite configurable y recordatorios con vista previa, tope y registro.');

const clean = (v, max = 250) => String(v ?? '').trim().slice(0, max);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// La presentación vive bajo el prefijo PRIVADO de los recursos de la Feria,
// en su propio ámbito por proyecto: private/project-fair-resources/club-presentations/{id}/
const PRESENTATION_SCOPE = 'club-presentations';
const MAX_BATCH = 300;

// ════════════════════════════════════════════════════════════════════
// Lectura común
// ════════════════════════════════════════════════════════════════════
const loadSubmission = async (id) => {
    const { rows } = await db.query('SELECT * FROM "ProjectFairSubmission" WHERE id = $1 LIMIT 1', [clean(id, 60)]);
    return rows[0] || null;
};

/** El seguimiento completo de UN proyecto, con la convocatoria de SU edición. */
const trackingFor = async (submission) => {
    const cfg = await readConfigForSubmission(submission.eventId || null);
    const map = await loadTracking([submission], cfg);
    return { cfg, config: normalizeTrackingConfig(cfg.documentTracking), tracking: map.get(submission.id) };
};

/** Lo que se sabe del cierre de la EDICIÓN de formularios (para avisar si choca con la fecha documental). */
const editingCloseOf = (cfg) => {
    const policy = fairPostClosePolicyOf(cfg);
    return {
        applicationsDeadline: cfg?.deadline || null,
        postCloseEnabled: policy.enabled !== false,
        validity: policy.validity,
        until: policy.validity === 'until' ? policy.until : null,
    };
};

const configWarnings = (config, cfg) => {
    const out = [];
    const close = editingCloseOf(cfg);
    const dates = [config.deadline, ...Object.values(config.requirements).map(r => r.deadline)].filter(Boolean);
    if (!close.postCloseEnabled && cfg?.deadline) {
        out.push('La edición posterior al cierre está desactivada: después del cierre de postulaciones los clubes no pueden actualizar sus formularios, aunque haya una fecha límite documental.');
    } else if (close.validity === 'individual') {
        out.push('La edición posterior al cierre es «solo con autorización individual»: los clubes necesitan que el comité les reabra la edición para cumplir la fecha documental.');
    } else if (close.until && dates.some(d => d > close.until)) {
        out.push(`Hay una fecha límite documental posterior al cierre de la edición de formularios (${fmtDateEs(close.until)}): después de ese día los clubes no podrán editar aunque la fecha documental siga vigente.`);
    }
    if (!dates.length) out.push('No hay fecha límite documental: el semáforo no puede priorizar por vencimiento.');
    return out;
};

// ════════════════════════════════════════════════════════════════════
// Comité
// ════════════════════════════════════════════════════════════════════

/**
 * GET /admin/seguimiento-documental?evento=…&<filtros del listado>
 * Indicadores sobre los proyectos que pasan los filtros activos (también los
 * rangos documentales), SIN la vista documental elegida: así cada tarjeta dice
 * cuántos hay en su grupo y sirve de filtro.
 */
export const getSummary = withAccess(async (req, res, { cfg }) => {
    await ensureProjectDocumentSchema();
    const { clause, params } = buildFilters(req.query);
    const { rows } = await db.query(`SELECT * FROM "ProjectFairSubmission" ${clause} ORDER BY "createdAt" DESC LIMIT 5000`, params);
    const tracking = await loadTracking(rows, cfg);
    const passing = rows.filter(r => tracking.get(r.id) && matchesDocFilters(tracking.get(r.id), { ...req.query, doc: undefined }));
    const list = passing.map(r => tracking.get(r.id));
    const config = normalizeTrackingConfig(cfg.documentTracking);
    res.json({
        kpis: summarizeTracking(list),
        // v4.1455 — Presentaciones y videos, por clubes y por proyectos, sobre
        // los MISMOS proyectos (sin la vista de entrega elegida: cada tarjeta
        // dice cuántos hay en su grupo y sirve de filtro).
        delivery: { ...summarizeDelivery(passing, tracking), views: deliveryViewOptions() },
        config,
        requirements: REQUIREMENTS,
        modes: MODES,
        views: docViewOptions(),
        reminderScopes: REMINDER_SCOPES,
        editingClose: editingCloseOf(cfg),
        warnings: configWarnings(config, cfg),
        generatedAt: new Date().toISOString(),
    });
});

/**
 * GET /admin/seguimiento-documental/clubes?evento=…&<filtros>&entrega=&entregaPor=
 * v4.1455 — El detalle de cumplimiento POR CLUB: cada club con sus proyectos
 * activos, el estado de la presentación y del video de cada uno, la última
 * carga y su validación. Mismos filtros y misma cuenta que las tarjetas; con
 * `entrega`, sólo los clubes (o proyectos) de esa vista.
 */
export const getClubs = withAccess(async (req, res, { cfg, access }) => {
    await ensureProjectDocumentSchema();
    // v4.1484 — Teléfono y correo del encargado: sólo para quien ve datos personales.
    const canContact = access.viewPersonalData !== false;
    if (!clean(req.query?.evento, 60)) return res.status(400).json({ error: 'Abre una edición: sin ella se mezclarían ferias.' });
    const { clause, params } = buildFilters(req.query);
    const { rows } = await db.query(`SELECT * FROM "ProjectFairSubmission" ${clause} ORDER BY "createdAt" DESC LIMIT 5000`, params);
    const tracking = await loadTracking(rows, cfg);
    const passing = rows.filter(r => tracking.get(r.id) && matchesDocFilters(tracking.get(r.id), { ...req.query, doc: undefined }));
    const clubs = clubsInView(groupClubs(passing, tracking), req.query);
    res.json({
        unit: deliveryUnitOf(req.query),
        view: clean(req.query?.entrega, 40) || null,
        clubs: clubs.map(c => ({
            key: c.key, clubName: c.clubName, district: c.district, projectCount: c.projectCount,
            presentation: c.presentation, video: c.video, both: c.both, bothPending: c.bothPending, partial: c.partial,
            lastUploadAt: c.lastUploadAt,
            projects: c.projects.map(({ email, phone, ...p }) => ({ ...p, contact: canContact ? projectContactOf({ email, phone }) : null })),
        })),
        generatedAt: new Date().toISOString(),
    });
});

// ── Configuración ────────────────────────────────────────────────────
export const getConfig = withAccess(async (req, res, { cfg }) => {
    const config = normalizeTrackingConfig(cfg.documentTracking);
    res.json({
        config, requirements: REQUIREMENTS, modes: MODES,
        editingClose: editingCloseOf(cfg), warnings: configWarnings(config, cfg),
        history: Array.isArray(cfg.documentTrackingHistory) ? cfg.documentTrackingHistory.slice(0, 30) : [],
    });
});

/**
 * PUT /admin/seguimiento-documental/config?evento=… — sólo el perfil con
 * `config`. Se guarda SANEADA en la convocatoria de ESA edición, con una
 * línea de bitácora (quién, cuándo, qué cambió).
 */
export const saveConfig = withAccess(async (req, res, { cfg, access }) => {
    const eventId = clean(req.query?.evento, 60);
    if (!eventId) return res.status(400).json({ error: 'Abre una edición para configurar su seguimiento documental.' });
    const { rows } = await db.query('SELECT config FROM "ProjectFairConfig" WHERE "eventId" = $1 LIMIT 1', [eventId]);
    if (!rows[0]) return res.status(409).json({ error: 'Esta edición todavía no tiene Convocatoria guardada. Guárdala primero.' });
    const before = normalizeTrackingConfig(cfg.documentTracking);
    const next = normalizeTrackingConfig({ ...before, ...(req.body?.config || req.body || {}) });
    const changed = Object.keys(next).filter(k => JSON.stringify(next[k]) !== JSON.stringify(before[k]));
    const actor = actorFrom(req, access);
    const history = [{ at: new Date().toISOString(), by: actor.name, changed, deadline: next.deadline }, ...(Array.isArray(cfg.documentTrackingHistory) ? cfg.documentTrackingHistory : [])].slice(0, 30);
    await db.query(`UPDATE "ProjectFairConfig"
                    SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('documentTracking', $2::jsonb, 'documentTrackingHistory', $3::jsonb),
                        "updatedAt" = NOW()
                    WHERE "eventId" = $1`, [eventId, JSON.stringify(next), JSON.stringify(history)]);
    const merged = { ...cfg, documentTracking: next };
    res.json({ config: next, changed, history, editingClose: editingCloseOf(merged), warnings: configWarnings(next, merged) });
}, 'config');

// ── Detalle de un proyecto ───────────────────────────────────────────
const DOC_EVENT_TYPES = [
    'form_started', 'form_submitted_master', 'project_form_submitted', 'project_form_reviewed', 'form_reopened', 'form_locked',
    'document_review', 'document_applicability', 'document_observation', 'document_reminder',
    'presentation_uploaded', 'template_downloaded', 'project_video_received', 'project_video_approved',
    'video_pitch_requested', 'video_pitch_delivered', 'post_close_reviewed', 'edit_requested',
];

export const getDetail = withAccess(async (req, res, { access }) => {
    await ensureProjectDocumentSchema();
    const submission = await loadSubmission(req.params.id);
    if (!submission) return res.status(404).json({ error: 'Postulación no encontrada.' });
    const evento = clean(req.query?.evento, 60);
    if (evento && submission.eventId && evento !== submission.eventId) return res.status(404).json({ error: 'La postulación no pertenece a esta edición.' });
    const { config, tracking } = await trackingFor(submission);
    const [versions, events, reminders] = await Promise.all([
        db.query(`SELECT id, "versionNumber", "fileName", format, "sizeBytes", "uploadedByName", "uploadedByRole", note, "retiredAt", "createdAt"
                  FROM "ProjectPresentationFile" WHERE "submissionId" = $1 ORDER BY "versionNumber" DESC`, [submission.id]).then(r => r.rows),
        db.query(`SELECT id, type, title, detail, "actorName", "actorRole", metadata, "createdAt" FROM "ProjectFairEvent"
                  WHERE "submissionId" = $1 AND type = ANY($2::text[]) ORDER BY "createdAt" DESC LIMIT 80`, [submission.id, DOC_EVENT_TYPES]).then(r => r.rows).catch(() => []),
        db.query(`SELECT id, recipient, status, error, attempts, "sentAt", "createdAt", "actorName", snapshot
                  FROM "ProjectDocumentReminder" WHERE $1 = ANY("submissionIds") ORDER BY "createdAt" DESC LIMIT 30`, [submission.id]).then(r => r.rows),
    ]);
    res.json({
        submission: {
            id: submission.id, publicRef: submission.publicRef, projectName: submission.projectName,
            clubName: submission.clubName, district: submission.district, eventId: submission.eventId,
            responsible: [submission.firstName, submission.lastName].filter(Boolean).join(' '),
            email: submission.email, workflowStatus: submission.workflowStatus || 'received', paymentStatus: submission.status,
            archived: !!submission.archivedAt, updatedAt: submission.updatedAt,
        },
        tracking,
        compact: compactTracking(tracking),
        config,
        presentationVersions: versions.map(v => ({ ...v, sizeLabel: fmtBytes(v.sizeBytes) })),
        events,
        reminders,
        access: { review: !!access.changeStatus, comment: !!access.comment, remind: !!access.changeStatus, config: !!access.config },
    });
});

/** URL firmada (2 min) de una versión de la presentación, para el comité. */
export const adminPresentationUrl = withAccess(async (req, res, { access }) => {
    await ensureProjectDocumentSchema();
    const { rows } = await db.query('SELECT * FROM "ProjectPresentationFile" WHERE id = $1 AND "submissionId" = $2 LIMIT 1', [clean(req.params.fileId, 60), clean(req.params.id, 60)]);
    const file = rows[0];
    if (!file) return res.status(404).json({ error: 'Archivo no encontrado.' });
    if (!(await resourceObjectExists(file.storageKey))) return res.status(503).json({ error: 'El archivo no está disponible en el almacenamiento. Pide al club que lo vuelva a cargar.' });
    const url = await signedResourceDownload(file.storageKey, { fileName: file.fileName, contentType: file.contentType });
    await logEvent(file.submissionId, { type: 'document_observation', title: 'Presentación consultada por el comité', detail: `Versión ${file.versionNumber} · ${file.fileName}`, actor: actorFrom(req, access), metadata: { requirement: 'presentation', fileId: file.id, internal: true } });
    res.json({ url, fileName: file.fileName });
});

// ── Revisión del comité ──────────────────────────────────────────────
const REVIEW_LABEL = { in_review: 'En revisión', validated: 'Validado', changes_requested: 'Requiere corrección', clear: 'Sin revisión' };

const correctionHtml = (submission, cfg, reqLabel, note) => {
    const primary = '#17458F';
    const edition = cfg.edition?.name || 'Feria de Proyectos Rotary Colombia';
    return `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1f2937;max-width:620px;margin:0 auto;padding:24px 0">
  <div style="background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb">
    <div style="background:${primary};color:#fff;padding:26px 32px">${headerLogoHtml(cfg)}<div style="font-size:18px;font-weight:700">${esc(edition)}</div></div>
    <div style="padding:30px 32px">
      <p style="font-size:15px;line-height:1.6;margin:0 0 14px">Estimado equipo del club ${esc(submission.clubName)}:</p>
      <p style="font-size:15px;line-height:1.6;margin:0 0 14px">El comité organizador revisó <strong>${esc(reqLabel)}</strong> del proyecto <strong>«${esc(submission.projectName)}»</strong> (${esc(submission.publicRef)}) y necesita que hagan una corrección:</p>
      <div style="background:#fff7ed;border-left:3px solid #f97316;padding:14px 18px;border-radius:8px;margin:0 0 18px;font-size:14px;line-height:1.6;white-space:pre-line">${esc(note)}</div>
      <p style="margin:22px 0"><a href="${esc(portalLinkFor(submission, cfg))}" style="display:inline-block;background:${primary};color:#fff;padding:12px 26px;border-radius:8px;text-decoration:none;font-weight:bold">Acceder a Mi Proyecto</a></p>
      <p style="font-size:15px;line-height:1.6;margin:0">Cordialmente,<br>Equipo organizador<br>Feria de Proyectos Rotary Colombia</p>
    </div>
    ${footerBrandingHtml(cfg)}
  </div>
</div>`;
};

/**
 * POST /admin/seguimiento-documental/:id/revision
 * { requirement: 'master'|'fdd_…'|'presentation', status: 'in_review'|'validated'|'changes_requested'|'clear', note?, notify? }
 *
 * Guarda la decisión con la HUELLA de lo revisado. El video NO pasa por aquí:
 * su revisión es la de «Videos de proyectos» (`applyStatus`), con su historial.
 */
export const saveReview = withAccess(async (req, res, { access }) => {
    await ensureProjectDocumentSchema();
    const submission = await loadSubmission(req.params.id);
    if (!submission) return res.status(404).json({ error: 'Postulación no encontrada.' });
    const requirement = clean(req.body?.requirement, 40);
    const status = clean(req.body?.status, 30);
    const note = clean(req.body?.note, 2000) || null;
    if (!REQUIREMENT_KEYS.includes(requirement)) return res.status(400).json({ error: 'Requisito desconocido.' });
    if (requirement === 'video') return res.status(409).json({ error: 'La revisión del video se hace en «Videos de proyectos», que guarda su propio historial.', code: 'USE_VIDEO_MODULE' });
    if (![...REVIEW_KEYS, 'clear'].includes(status)) return res.status(400).json({ error: 'Estado de revisión no válido.' });
    if (status === 'changes_requested' && !note) return res.status(400).json({ error: 'Indica qué debe corregir el club: lo verá en «Mi Proyecto».' });

    const { cfg, tracking } = await trackingFor(submission);
    const req0 = tracking.requirements.find(r => r.key === requirement);
    if (!req0?.applies) return res.status(409).json({ error: 'Este requisito no aplica al proyecto.' });
    if (status === 'validated' && !req0.complete) {
        return res.status(409).json({ error: req0.kind === 'form'
            ? `No se puede validar un formulario al ${req0.pct} %: primero debe estar diligenciado por completo.`
            : 'No hay un archivo entregado que validar.' });
    }
    if (status !== 'clear' && req0.kind === 'file' && !req0.fingerprint && status !== 'changes_requested') {
        return res.status(409).json({ error: 'No hay un archivo entregado que revisar.' });
    }
    const actor = actorFrom(req, access);
    await db.query(`
        INSERT INTO "ProjectDocumentReview" ("submissionId", "requirementKey", status, note, fingerprint, "reviewedById", "reviewedBy", "reviewedAt", "updatedAt")
        VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
        ON CONFLICT ("submissionId", "requirementKey") DO UPDATE
        SET status = EXCLUDED.status, note = EXCLUDED.note, fingerprint = EXCLUDED.fingerprint,
            "reviewedById" = EXCLUDED."reviewedById", "reviewedBy" = EXCLUDED."reviewedBy", "reviewedAt" = NOW(), "updatedAt" = NOW()
    `, [submission.id, requirement, status === 'clear' ? null : status, note, req0.fingerprint || null, actor.id, actor.name]);
    const meta = requirementMeta(requirement);
    await logEvent(submission.id, {
        type: 'document_review',
        title: `${meta.label}: ${REVIEW_LABEL[status]}`,
        detail: note,
        actor,
        metadata: { requirement, status, fingerprint: req0.fingerprint || null },
    });
    let notified = null;
    if (status === 'changes_requested' && req.body?.notify !== false && submission.email) {
        const r = await sendFairEmail({ to: submission.email, subject: `Corrección solicitada — ${meta.label} — Feria de Proyectos Rotary Colombia`, html: correctionHtml(submission, cfg, meta.label, note), cfg });
        notified = !!r?.success;
        if (!notified) console.warn('[document-tracking] no se pudo avisar la corrección:', r?.error);
    }
    const fresh = await trackingFor(submission);
    res.json({ ok: true, notified, tracking: fresh.tracking, compact: compactTracking(fresh.tracking) });
}, 'changeStatus');

/**
 * POST /admin/seguimiento-documental/:id/aplicabilidad
 * { requirement, applicability: 'not_applicable'|'required'|null, reason }
 * «No aplica» para ESTE proyecto (p. ej. no solicita FDD). Con motivo y en el
 * historial: el 100 % sin ese requisito tiene que poder explicarse.
 */
export const saveApplicability = withAccess(async (req, res, { access }) => {
    await ensureProjectDocumentSchema();
    const submission = await loadSubmission(req.params.id);
    if (!submission) return res.status(404).json({ error: 'Postulación no encontrada.' });
    const requirement = clean(req.body?.requirement, 40);
    const raw = req.body?.applicability;
    const applicability = raw === 'not_applicable' || raw === 'required' ? raw : null;
    const reason = clean(req.body?.reason, 600) || null;
    if (!REQUIREMENT_KEYS.includes(requirement)) return res.status(400).json({ error: 'Requisito desconocido.' });
    if (applicability && !reason) return res.status(400).json({ error: 'Indica el motivo: queda en el historial del proyecto.' });
    const actor = actorFrom(req, access);
    await db.query(`
        INSERT INTO "ProjectDocumentReview" ("submissionId", "requirementKey", applicability, "applicabilityReason", "applicabilityBy", "applicabilityAt", "updatedAt")
        VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
        ON CONFLICT ("submissionId", "requirementKey") DO UPDATE
        SET applicability = EXCLUDED.applicability, "applicabilityReason" = EXCLUDED."applicabilityReason",
            "applicabilityBy" = EXCLUDED."applicabilityBy", "applicabilityAt" = NOW(), "updatedAt" = NOW()
    `, [submission.id, requirement, applicability, reason, actor.name]);
    const meta = requirementMeta(requirement);
    await logEvent(submission.id, {
        type: 'document_applicability',
        title: `${meta.label}: ${applicability === 'not_applicable' ? 'no aplica a este proyecto' : applicability === 'required' ? 'obligatorio para este proyecto' : 'vuelve a la regla de la Convocatoria'}`,
        detail: reason, actor, metadata: { requirement, applicability },
    });
    const fresh = await trackingFor(submission);
    res.json({ ok: true, tracking: fresh.tracking, compact: compactTracking(fresh.tracking) });
}, 'changeStatus');

/** POST /admin/seguimiento-documental/:id/observacion { requirement?, note } — nota INTERNA en el historial. */
export const addObservation = withAccess(async (req, res, { access }) => {
    const submission = await loadSubmission(req.params.id);
    if (!submission) return res.status(404).json({ error: 'Postulación no encontrada.' });
    const note = clean(req.body?.note, 2000);
    if (!note) return res.status(400).json({ error: 'Escribe la observación.' });
    const requirement = REQUIREMENT_KEYS.includes(clean(req.body?.requirement, 40)) ? clean(req.body.requirement, 40) : null;
    const ev = await logEvent(submission.id, {
        type: 'document_observation',
        title: requirement ? `Observación · ${requirementMeta(requirement).label}` : 'Observación documental',
        detail: note, actor: actorFrom(req, access), metadata: { requirement, internal: true },
    });
    res.json({ ok: true, event: ev });
}, 'comment');

// ── Recordatorios ────────────────────────────────────────────────────
const pct = (r) => (!r ? '—' : !r.applies ? 'No aplica' : `${r.pct} %`);

/** El correo para UN destinatario con uno o varios proyectos. */
/**
 * El correo de la notificación de documentación (v4.1462: diseño con la
 * estructura de la «Plantilla Maestra Institucional» de Email Marketing —
 * cabecera con logo, banda institucional con filete dorado, tarjetas por
 * proyecto, botón principal, firma y pie— con la marca de la Feria).
 *
 * `focus` (presentation | video | both | null) dice QUÉ se le pide: el asunto,
 * el titular y las tarjetas lo ponen primero. Sin foco, todo lo pendiente.
 * Sólo HTML con estilos en línea y tablas: los clientes de correo no leen hojas.
 */
export const buildDocumentReminderHtml = ({ recipient, items, cfg, config, focus = null }) => {
    const blue = '#17458F';
    const navy = '#0C3C7C';
    const gold = '#F7A81B';
    const font = "'Open Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
    const clubs = [...new Set(items.map(i => i.submission.clubName).filter(Boolean))].join(', ');
    const link = portalLinkFor(items[0].submission, cfg);
    const deadline = config.deadline ? fmtDateEs(config.deadline) : null;
    const many = items.length > 1;
    const focusKeys = focus === 'presentation' ? ['presentation'] : focus === 'video' ? ['video'] : focus === 'both' ? ['presentation', 'video'] : null;
    const headline = {
        presentation: `${many ? 'Sus proyectos tienen' : 'Su proyecto tiene'} pendiente la presentación`,
        video: `${many ? 'Sus proyectos tienen' : 'Su proyecto tiene'} pendiente el video`,
        both: `${many ? 'Sus proyectos tienen' : 'Su proyecto tiene'} pendientes la presentación y el video`,
    }[focus] || 'Documentación pendiente de su proyecto';
    const how = {
        presentation: 'La presentación se carga desde la tarjeta «Entrega de la presentación del proyecto» en «Mi Proyecto» (PDF o PowerPoint).',
        video: 'El video se carga desde la tarjeta «Video del proyecto» en «Mi Proyecto».',
        both: 'La presentación y el video se cargan desde sus tarjetas en «Mi Proyecto».',
    }[focus] || 'Abran cada formulario pendiente desde «Mi Proyecto» y guarden los cambios; las presentaciones y videos se cargan desde sus tarjetas en la misma página.';

    const chip = (label, tone) => {
        const c = { amber: ['#FEF3C7', '#92400E'], red: ['#FEE2E2', '#991B1B'], green: ['#D1FAE5', '#065F46'] }[tone] || ['#E2E8F0', '#334155'];
        return `<span style="display:inline-block;background:${c[0]};color:${c[1]};border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;margin:0 6px 6px 0">${esc(label)}</span>`;
    };
    const blocks = items.map(({ submission, tracking }) => {
        const pending = tracking.pending.filter(p => !focusKeys || focusKeys.includes(p.key));
        const others = focusKeys ? tracking.pending.filter(p => !focusKeys.includes(p.key)) : [];
        const rows = pending.map(p => {
            const req = tracking.requirements.find(r => r.key === p.key);
            const secciones = req?.kind === 'form' && req.sections ? req.sections.filter(sx => !sx.complete).map(sx => sx.title).slice(0, 6) : [];
            const correction = req?.status?.key === 'changes_requested' && req.reviewNote ? `<br><span style="color:#9A3412;font-size:13px">Corrección pedida por el comité: ${esc(req.reviewNote)}</span>` : '';
            return `<tr><td style="padding:8px 0;border-top:1px solid #EEF2F7;font-size:14px;line-height:1.5;color:#1F2937">
                <strong>${esc(p.label)}</strong> — ${esc(p.detail)}${correction}
                ${secciones.length ? `<br><span style="color:#64748B;font-size:13px">Secciones por completar: ${esc(secciones.join(' · '))}</span>` : ''}
                ${p.deadline ? `<br><span style="color:#B45309;font-size:13px">Fecha límite: ${esc(fmtDateEs(p.deadline))}</span>` : ''}
            </td></tr>`;
        }).join('');
        return `
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E2E8F0;border-radius:12px;margin:0 0 16px;border-collapse:separate">
          <tr><td style="padding:16px 18px">
            <div style="font-size:12px;color:#64748B;font-weight:700;letter-spacing:.04em;text-transform:uppercase">${esc(submission.publicRef || '')}</div>
            <div style="font-size:16px;font-weight:700;color:${navy};margin:2px 0 6px">${esc(submission.projectName)}</div>
            <div style="font-size:13px;color:#475569;margin:0 0 10px">Club ${esc(submission.clubName || '')} · Avance documental: <strong>${tracking.overallPct} %</strong></div>
            <div>${pending.map(p => chip(`Pendiente: ${p.short}`, 'amber')).join('') || chip('Sin pendientes de este tipo', 'green')}</div>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table>
            ${others.length ? `<div style="font-size:12px;color:#64748B;margin-top:8px">También pendiente: ${esc(others.map(o => o.short).join(', '))}.</div>` : ''}
          </td></tr>
        </table>`;
    }).join('');
    const note = config.reminderNote ? `<p style="font-size:14px;line-height:1.6;margin:0 0 14px;white-space:pre-line;color:#334155">${esc(config.reminderNote)}</p>` : '';
    return `
<div style="background:#F1F5F9;padding:24px 12px;font-family:${font};color:#1F2937">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0">
    <tr><td style="padding:22px 32px 14px;text-align:left;background:#FFFFFF">${headerLogoHtml(cfg) || `<div style="font-size:16px;font-weight:800;color:${navy}">${esc(cfg.edition?.name || 'Feria de Proyectos Rotary Colombia')}</div>`}</td></tr>
    <tr><td style="background:${blue};padding:22px 32px;color:#FFFFFF">
      <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.85">Comité Organizador · Notificación de documentación</div>
      <div style="font-size:21px;font-weight:800;line-height:1.3;margin-top:4px">${esc(headline)}</div>
    </td></tr>
    <tr><td style="height:4px;background:${gold};line-height:4px;font-size:0">&nbsp;</td></tr>
    <tr><td style="padding:28px 32px 8px">
      <p style="font-size:15px;line-height:1.6;margin:0 0 14px">Estimado equipo del club${clubs ? ` ${esc(clubs)}` : ''}${recipient?.name ? ` (${esc(recipient.name)})` : ''}:</p>
      <p style="font-size:15px;line-height:1.6;margin:0 0 18px">Durante la revisión del estado de ${many ? 'sus proyectos' : 'su proyecto'} en la Feria, identificamos que todavía ${focusKeys ? 'falta el material que se indica a continuación' : 'existen campos o documentos pendientes de completar'}.</p>
      ${blocks}
      <p style="font-size:15px;line-height:1.6;margin:6px 0 10px">Les invitamos a ingresar a «Mi Proyecto» para completarlo${deadline ? ` antes del <strong>${esc(deadline)}</strong>` : ' lo antes posible'}.</p>
      <p style="font-size:14px;line-height:1.6;margin:0 0 14px;color:#475569">${esc(how)} Ingresen con el correo del responsable${recipient?.email ? ` (${esc(recipient.email)})` : ''}.</p>
      ${note}
      <table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0"><tr><td style="background:${blue};border-radius:8px">
        <a href="${esc(link)}" style="display:inline-block;padding:13px 28px;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:15px">Completar en Mi Proyecto</a>
      </td></tr></table>
      <p style="font-size:15px;line-height:1.6;margin:0 0 6px">Agradecemos su colaboración para que todos los proyectos lleguen completos a la Feria.</p>
      <p style="font-size:15px;line-height:1.6;margin:0 0 24px"><strong>Comité Organizador</strong><br>Feria de Proyectos Rotary Colombia</p>
    </td></tr>
    <tr><td>${footerBrandingHtml(cfg)}</td></tr>
    <tr><td style="padding:14px 32px 22px;text-align:center;font-size:12px;color:#94A3B8">Recibe este mensaje porque es responsable de un proyecto postulado a la Feria. Si ya completó lo pendiente, puede ignorarlo.</td></tr>
  </table>
</div>`;
};

/** ¿Puede el club editar ahora sus formularios? (para no pedirle algo imposible). */
const formsOpenFor = (row, cfg) => {
    if (!formIsAvailable(row, cfg)) return false;
    return fairFormEditVerdict(row, cfg, MASTER_FORM_KEY, null).canEdit !== false;
};

/**
 * El PLAN de un envío: quién lo recibe, por qué canal, quién no y por qué. No
 * envía nada. v4.1462: con `focus` (presentación / video / ambos), un proyecto
 * seleccionado que ya entregó ESO no recibe nada (se dice por qué).
 */
const planReminders = async ({ cfg, eventId, scope, ids, focus = null, channels = ['email'] }) => {
    const config = normalizeTrackingConfig(cfg.documentTracking);
    let rows;
    if (scope === 'seleccion') {
        const q = await db.query(`SELECT * FROM "ProjectFairSubmission" WHERE id = ANY($1::text[]) AND "eventId" = $2`, [ids, eventId]);
        rows = q.rows;
    } else {
        const { clause, params } = buildFilters({ evento: eventId, archivadas: 'activas' });
        rows = (await db.query(`SELECT * FROM "ProjectFairSubmission" ${clause} ORDER BY "createdAt" ASC LIMIT 2000`, params)).rows;
    }
    const tracking = await loadTracking(rows, cfg);
    const focusScope = { presentation: 'presentacion', video: 'video', both: 'presentacion_video' }[focus] || null;
    const plan = [];
    for (const row of rows) {
        const t = tracking.get(row.id);
        if (!t) continue;
        if (scope !== 'seleccion' && !inReminderScope(t, scope)) continue;
        // La elegibilidad no depende del canal: se evalúa con un correo presente
        // y el correo se comprueba aparte (WhatsApp no lo necesita).
        // v4.1467 — Un veredicto POR CANAL (el intervalo mínimo es de cada
        // canal); el proyecto entra si sale por alguno de los elegidos.
        const verdictFor = (channel) => {
            let v = documentReminderVerdict({ submission: { ...row, email: row.email || 'sin-correo@canal' }, tracking: t, config, formsOpen: formsOpenFor(row, cfg), channel });
            if (v.ok && focusScope && !inReminderScope(t, focusScope)) {
                v = { ok: false, code: 'focus_done', reason: focus === 'video' ? 'Ya entregó el video.' : focus === 'presentation' ? 'Ya entregó la presentación.' : 'No tiene pendientes la presentación y el video a la vez.' };
            }
            return v;
        };
        const vEmail = channels.includes('email') ? verdictFor('email') : null;
        const vWa = channels.includes('whatsapp') ? verdictFor('whatsapp') : null;
        const okOnes = [vEmail, vWa].filter(x => x?.ok);
        const v = okOnes[0] || vEmail || vWa || { ok: false, code: 'no_channel', reason: 'Sin canal elegido.' };
        const pendingShorts = t.pending.map(p => p.short);
        plan.push({
            id: row.id, publicRef: row.publicRef, projectName: row.projectName, clubName: row.clubName, email: row.email,
            name: [row.firstName, row.lastName].filter(Boolean).join(' '),
            hasPhone: !!String(row.phone || '').replace(/\D/g, ''),
            overallPct: t.overallPct, pending: pendingShorts, reminderCount: t.reminderCount, lastReminderAt: t.lastReminderAt,
            send: v.ok, code: v.code, reason: v.reason,
            sendEmail: !!vEmail?.ok, sendWhatsApp: !!vWa?.ok,
            emailReason: vEmail && !vEmail.ok ? vEmail.reason : null, whatsappReason: vWa && !vWa.ok ? vWa.reason : null,
            _row: row, _t: t,
        });
    }
    const recipients = groupByRecipient(plan.filter(p => p.sendEmail && p.email)).slice(0, MAX_BATCH);
    return { config, plan, recipients };
};

/**
 * Los envíos de WhatsApp del plan: UNO por proyecto (la plantilla nombra un
 * proyecto). Sin teléfono válido o con la baja pedida, no sale (con motivo).
 */
const planWhatsApp = async ({ plan, cfg, focus, spec }) => {
    const clubId = await resolvePlatformClubId().catch(() => null);
    const out = [];
    for (const p of plan.filter(x => x.sendWhatsApp).slice(0, MAX_BATCH)) {
        const v = validateForMeta(p._row.phone);
        const base = { id: p.id, publicRef: p.publicRef, projectName: p.projectName, name: p.name };
        if (!v.ok) { out.push({ ...base, send: false, reason: p._row.phone ? 'El teléfono del responsable no es válido para WhatsApp.' : 'El proyecto no tiene teléfono del responsable.' }); continue; }
        if (clubId && await isOptedOut(clubId, v.e164)) { out.push({ ...base, phone: v.e164, send: false, reason: 'Pidió no recibir mensajes de WhatsApp.' }); continue; }
        const vars = docTemplateVariables({ name: p.name, projectName: p.projectName, pending: pendingPhrase(p.pending, focus), link: portalLinkFor(p._row, cfg) }, spec);
        out.push({ ...base, phone: v.e164, send: true, vars });
    }
    return out;
};

const publicPlan = (plan) => plan.map(({ _row, _t, ...rest }) => rest);

/**
 * POST /admin/seguimiento-documental/recordatorios?evento=…
 * { scope, ids?, confirm? }
 *
 * Sin `confirm: true` NO envía: devuelve el plan y la VISTA PREVIA del correo.
 * Con confirmación, un correo por DESTINATARIO (un responsable con dos
 * proyectos recibe uno con los dos), cada uno registrado antes de salir con
 * una huella única por día: un doble clic no manda dos correos.
 */
// ── Ritmo de envío (v4.1466) ─────────────────────────────────────────
// El proveedor de correo admite unas 10 solicitudes por segundo: un lote
// enviado de corrido dejaba los últimos en «Demasiadas solicitudes». Se
// espacian los envíos y, si el proveedor frena por frecuencia, se espera y se
// reintenta (sólo ese error: los demás se informan tal cual).
const EMAIL_GAP_MS = Number(process.env.DOC_REMINDER_EMAIL_GAP_MS) >= 0 ? Number(process.env.DOC_REMINDER_EMAIL_GAP_MS) : 250;
const RATE_LIMIT_RE = /demasiadas solicitudes|too many requests|rate.?limit|429/i;
let lastEmailAt = 0;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
export const sendPacedEmail = async (args, { send = sendFairEmail, retries = 3 } = {}) => {
    let r = null;
    for (let i = 0; i <= retries; i += 1) {
        const gap = EMAIL_GAP_MS - (Date.now() - lastEmailAt);
        if (gap > 0) await wait(gap);
        lastEmailAt = Date.now();
        r = await send(args);
        if (r?.success || !RATE_LIMIT_RE.test(String(r?.error || ''))) return r;
        if (i < retries) await wait(EMAIL_GAP_MS ? 1100 * (i + 1) : 0);
    }
    return r;
};

// ── Seguimiento del correo (v4.1469) ─────────────────────────────────
// Aperturas, clics e identificador del proveedor. Nada de esto puede impedir
// el envío: si el registro falla, el correo sale igual y queda «sin medir».
const trackingBaseUrl = (req) => publicOriginOf(req);
const recordReminderResult = async ({ reminderId, batchId, result }) => {
    await ensureEmailProviderSchema().catch(() => {});
    await recordSendResult({
        rid: reminderRecipientId(reminderId), clubId: FAIR_SITE_CLUB_ID, campaignId: reminderCampaignId(batchId),
        provider: 'platform', mode: 'central', messageId: result?.messageId || null, ok: !!result?.success, error: result?.success ? null : result?.error,
    });
};
const markReminder = (id, ok, error) => db.query(
    `UPDATE "ProjectDocumentReminder" SET status = $2, error = $3, attempts = attempts + 1, "sentAt" = CASE WHEN $2 = 'sent' THEN NOW() ELSE "sentAt" END, "updatedAt" = NOW() WHERE id = $1`,
    [id, ok ? 'sent' : 'failed', ok ? null : clean(error || 'No se pudo enviar', 500)]);
const markTracked = (id, tracked) => db.query(
    `UPDATE "ProjectDocumentReminder" SET snapshot = snapshot || jsonb_build_object('tracked', $2::boolean) WHERE id = $1`, [id, !!tracked]);

export const sendReminders = withAccess(async (req, res, { cfg, access }) => {
    await ensureProjectDocumentSchema();
    const eventId = clean(req.query?.evento, 60);
    if (!eventId) return res.status(400).json({ error: 'Abre una edición para enviar recordatorios: sin ella se mezclarían ferias.' });
    const scope = REMINDER_SCOPE_KEYS.includes(clean(req.body?.scope, 30)) ? clean(req.body.scope, 30) : 'incompletos';
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(x => clean(x, 60)).filter(Boolean).slice(0, 500) : [];
    if (scope === 'seleccion' && !ids.length) return res.status(400).json({ error: 'Selecciona al menos un proyecto.' });
    // v4.1462 — Canales (correo y/o WhatsApp) y foco (qué se le pide al club).
    const channels = normalizeChannels(req.body?.channels);
    const focus = focusOf(req.body?.focus, scope);
    // v4.1471 — Destinatarios adicionales: reciben copia del correo.
    const copies = channels.includes('email') ? normalizeCopies(req.body?.copies) : { list: [], error: null };
    if (copies.error) return res.status(400).json({ error: copies.error });

    const { config, plan, recipients } = await planReminders({ cfg, eventId, scope, ids, focus, channels });
    // v4.1463 — La plantilla de CORREO elegida (de Marketing por Correo →
    // Plantillas, sitio de la Feria). Sin elegir, el formato integrado.
    const emailTemplateId = clean(req.body?.emailTemplateId, 80) || null;
    let emailTpl = null;
    if (emailTemplateId && channels.includes('email')) {
        emailTpl = await getEmailTemplate(emailTemplateId).catch(() => null);
        if (!emailTpl || emailTpl.channel !== 'email' || String(emailTpl.scope) !== String(FAIR_SITE_CLUB_ID) || emailTpl.status !== 'activa') {
            return res.status(409).json({ error: 'La plantilla de correo elegida no existe, no es de la Feria o no está activa. Actívala en Marketing por Correo → Plantillas.' });
        }
    }
    const rendered = (rcp) => {
        const items = rcp.projects.map(p => ({ submission: p._row, tracking: p._t }));
        if (emailTpl) {
            const r = renderDocEmail({ template: emailTpl, recipient: rcp, items, focus, link: portalLinkFor(items[0].submission, cfg), deadline: config.deadline ? fmtDateEs(config.deadline) : '' });
            return { subject: r.subject, html: r.html };
        }
        return { subject: reminderSubject(focus), html: buildDocumentReminderHtml({ recipient: rcp, cfg, config, focus, items }) };
    };
    const htmlFor = (rcp) => rendered(rcp).html;
    const subjectFor = (rcp) => rendered(rcp).subject;
    const subject = emailTpl ? (emailTpl.subject || reminderSubject(focus)) : reminderSubject(focus);
    const useEmail = channels.includes('email');
    const emailRecipients = useEmail ? recipients : [];
    let wa = { requested: channels.includes('whatsapp'), status: null, items: [] };
    // v4.1463 — La plantilla de WhatsApp elegida (o la del foco), y APROBADA.
    const waSpec = waSpecByName(clean(req.body?.waTemplate, 80)) || waSpecForFocus(focus);
    let waTplReady = false;
    if (wa.requested) {
        wa.status = await docWhatsAppStatus(config.whatsapp.connectionId).catch(e => ({ status: { key: 'error', label: e.message, ready: false } }));
        waTplReady = !!(wa.status?.templates || []).find(t => t.name === waSpec.name)?.status?.ready;
        if (wa.status?.status?.ready && !waTplReady) wa.status = { ...wa.status, status: { key: 'template_not_ready', label: `La plantilla «${waSpec.displayName}» todavía no está aprobada por Meta.`, ready: false } };
        if (waTplReady) wa.items = await planWhatsApp({ plan, cfg, focus, spec: waSpec });
    }
    const waReady = wa.requested && waTplReady;
    const waToSend = waReady ? wa.items.filter(i => i.send) : [];
    const noEmail = useEmail ? plan.filter(p => p.sendEmail && !p.email).map(p => ({ id: p.id, publicRef: p.publicRef, projectName: p.projectName, reason: 'El proyecto no tiene correo del responsable.' })) : [];

    if (req.body?.confirm !== true) {
        const first = waToSend[0];
        return res.json({
            preview: true, scope, focus, channels, copies: emailRecipients.length ? copies.list : [],
            plan: publicPlan(plan),
            recipients: emailRecipients.map(r => ({ email: r.email, name: r.name, projects: r.projects.map(p => ({ id: p.id, publicRef: p.publicRef, projectName: p.projectName })) })),
            willSend: emailRecipients.length,
            projects: emailRecipients.reduce((a, r) => a + r.projects.length, 0),
            skipped: plan.filter(p => !p.send).length,
            noEmail,
            sample: emailRecipients[0] ? { to: emailRecipients[0].email, subject: subjectFor(emailRecipients[0]), html: htmlFor(emailRecipients[0]) } : null,
            emailTemplate: emailTpl ? { id: emailTpl.id, name: emailTpl.name } : null,
            whatsapp: wa.requested ? {
                ready: waReady,
                status: wa.status?.status || null,
                line: (wa.status?.lines || []).find(l => l.id === wa.status?.connectionId) || null,
                willSend: waToSend.length,
                template: { name: waSpec.name, displayName: waSpec.displayName },
                skipped: wa.items.filter(i => !i.send).map(({ vars, ...rest }) => rest),
                sample: first ? { to: first.phone, text: docTemplatePreview(first.vars, waSpec) } : null,
            } : null,
            deadline: config.deadline,
            limits: config.reminders,
        });
    }
    if (!emailRecipients.length && !waToSend.length) {
        return res.status(409).json({ error: wa.requested && !waReady ? `WhatsApp no está listo: ${wa.status?.status?.label || 'sin estado'}.` : 'No hay a quién enviar con los canales elegidos.' });
    }

    const actor = actorFrom(req, access);
    const batchId = randomUUID();
    const outcomes = [];
    let campaignSample = null;
    let campaignReady = false;
    for (const rcp of emailRecipients) {
        const subIds = rcp.projects.map(p => p.id);
        const snapshot = { projects: rcp.projects.map(p => ({ id: p.id, publicRef: p.publicRef, projectName: p.projectName, overallPct: p.overallPct, pending: p.pending })), deadline: config.deadline, focus, emailTemplateId: emailTpl?.id || null };
        const mail = rendered(rcp);
        const ins = await db.query(`
            INSERT INTO "ProjectDocumentReminder" ("batchId", "eventId", recipient, "recipientName", "submissionIds", subject, snapshot, status, "dedupeKey", "actorId", "actorName", channel)
            VALUES ($1, $2, $3, $4, $5::text[], $6, $7::jsonb, 'queued', $8, $9, $10, 'email')
            ON CONFLICT ("dedupeKey") DO NOTHING RETURNING id
        `, [batchId, eventId, rcp.email, rcp.name || null, subIds, mail.subject, JSON.stringify(snapshot), reminderDedupeKey(rcp.email, subIds), actor.id, actor.name]);
        if (!ins.rows[0]) { outcomes.push({ channel: 'email', email: rcp.email, status: 'duplicate', projects: subIds.length }); continue; }
        const id = ins.rows[0].id;
        const rid = await registerReminderRecipient({ batchId, reminderId: id, email: rcp.email, first: !campaignReady })
            .catch((e) => { console.warn('[seguimiento-documental] seguimiento del correo:', e?.message); return null; });
        if (rid) campaignReady = true;
        await markTracked(id, !!rid).catch(() => {});
        const r = await sendPacedEmail({ to: rcp.email, subject: mail.subject, html: rid ? instrumentReminderHtml(mail.html, rid, trackingBaseUrl(req)) : mail.html, cfg });
        await recordReminderResult({ reminderId: id, batchId, result: r });
        if (r?.success && !campaignSample) campaignSample = { subject: mail.subject, html: mail.html, to: rcp.email };
        await db.query(`UPDATE "ProjectDocumentReminder" SET status = $2, error = $3, attempts = attempts + 1, "sentAt" = CASE WHEN $2 = 'sent' THEN NOW() ELSE "sentAt" END, "updatedAt" = NOW() WHERE id = $1`,
            [id, r?.success ? 'sent' : 'failed', r?.success ? null : clean(r?.error || 'No se pudo enviar', 500)]);
        if (r?.success) {
            for (const p of rcp.projects) {
                await logEvent(p.id, { type: 'document_reminder', title: 'Recordatorio de documentación enviado', detail: `Correo a ${rcp.email} · avance ${p.overallPct} % · pendiente: ${p.pending.join(', ')}`, actor, metadata: { reminderId: id, batchId, channel: 'email', focus } });
            }
        }
        outcomes.push({ id, channel: 'email', email: rcp.email, status: r?.success ? 'sent' : 'failed', error: r?.success ? null : (r?.error || 'No se pudo enviar'), projects: subIds.length });
    }
    for (const item of waToSend) {
        const snapshot = { projects: [{ id: item.id, publicRef: item.publicRef, projectName: item.projectName }], focus, waTemplate: waSpec.name, text: docTemplatePreview(item.vars, waSpec) };
        const ins = await db.query(`
            INSERT INTO "ProjectDocumentReminder" ("batchId", "eventId", recipient, "recipientName", "submissionIds", subject, snapshot, status, "dedupeKey", "actorId", "actorName", channel)
            VALUES ($1, $2, $3, $4, $5::text[], $6, $7::jsonb, 'queued', $8, $9, $10, 'whatsapp')
            ON CONFLICT ("dedupeKey") DO NOTHING RETURNING id
        `, [batchId, eventId, item.phone, item.name || null, [item.id], `WhatsApp · ${waSpec.name}`, JSON.stringify(snapshot), reminderDedupeKey(item.phone, [item.id], Date.now(), 'whatsapp'), actor.id, actor.name]);
        if (!ins.rows[0]) { outcomes.push({ channel: 'whatsapp', phone: item.phone, status: 'duplicate', projects: 1 }); continue; }
        const id = ins.rows[0].id;
        const r = await sendDocTemplate({ connectionId: config.whatsapp.connectionId, phone: item.phone, variables: item.vars, spec: waSpec });
        await db.query(`UPDATE "ProjectDocumentReminder" SET status = $2, error = $3, attempts = attempts + 1, "sentAt" = CASE WHEN $2 = 'sent' THEN NOW() ELSE "sentAt" END, "updatedAt" = NOW() WHERE id = $1`,
            [id, r.ok ? 'sent' : 'failed', r.ok ? null : clean(r.error || 'No se pudo enviar', 500)]);
        if (r.ok) await logEvent(item.id, { type: 'document_reminder', title: 'Recordatorio de documentación enviado por WhatsApp', detail: `WhatsApp a ${item.phone}`, actor, metadata: { reminderId: id, batchId, channel: 'whatsapp', focus } });
        outcomes.push({ id, channel: 'whatsapp', phone: item.phone, status: r.ok ? 'sent' : 'failed', error: r.ok ? null : r.error, projects: 1 });
    }
    // El lote queda como campaña en Marketing por Correo → Campañas (v4.1466).
    let campaignId = null;
    if (outcomes.some(o => o.channel === 'email' && o.id)) {
        campaignId = await mirrorReminderBatch(batchId, { sample: campaignSample })
            .catch((e) => { console.warn('[seguimiento-documental] registrar la campaña del lote:', e?.message); return null; });
    }
    // Las copias salen al final, con el resultado real del lote (v4.1471).
    const copyOutcomes = [];
    if (campaignSample) {
        const mails = outcomes.filter(o => o.channel === 'email');
        const copy = buildCopyEmail({ ...campaignSample, originalTo: campaignSample.to, sent: mails.filter(o => o.status === 'sent').length, failed: mails.filter(o => o.status === 'failed').length });
        for (const email of copies.list) {
            // Lo de los clubes ya salió: una copia que falle se informa, no tumba la respuesta.
            try {
                const ins = await db.query(`
                    INSERT INTO "ProjectDocumentReminder" ("batchId", "eventId", recipient, subject, snapshot, status, "dedupeKey", "actorId", "actorName", channel)
                    VALUES ($1, $2, $3, $4, $5::jsonb, 'queued', $6, $7, $8, $9) RETURNING id
                `, [batchId, eventId, email, copy.subject, JSON.stringify({ copyOf: campaignSample.to, focus }), copyDedupeKey(batchId, email), actor.id, actor.name, COPY_CHANNEL]);
                const r = await sendPacedEmail({ to: email, ...copy, cfg });
                await markReminder(ins.rows[0].id, !!r?.success, r?.error);
                copyOutcomes.push({ email, status: r?.success ? 'sent' : 'failed', error: r?.success ? null : (r?.error || 'No se pudo enviar') });
            } catch (e) {
                console.error('[seguimiento-documental] copia del correo:', e?.message);
                copyOutcomes.push({ email, status: 'failed', error: 'No se pudo registrar la copia.' });
            }
        }
    } else {
        copyOutcomes.push(...copies.list.map(email => ({ email, status: 'skipped', error: 'No salió ningún correo en este envío, así que no hay copia.' })));
    }
    const by = (ch, st) => outcomes.filter(o => o.channel === ch && o.status === st).length;
    res.json({
        preview: false, batchId, campaignId,
        sent: outcomes.filter(o => o.status === 'sent').length,
        failed: outcomes.filter(o => o.status === 'failed').length,
        duplicates: outcomes.filter(o => o.status === 'duplicate').length,
        byChannel: {
            email: { sent: by('email', 'sent'), failed: by('email', 'failed'), duplicates: by('email', 'duplicate') },
            whatsapp: { sent: by('whatsapp', 'sent'), failed: by('whatsapp', 'failed'), duplicates: by('whatsapp', 'duplicate') },
        },
        skipped: publicPlan(plan.filter(p => !p.send)),
        outcomes, copies: copyOutcomes,
    });
}, 'changeStatus');

/** GET /admin/seguimiento-documental/recordatorios?evento=… — el registro de envíos. */
export const listReminders = withAccess(async (req, res) => {
    await ensureProjectDocumentSchema();
    const eventId = clean(req.query?.evento, 60);
    const { rows } = await db.query(`
        SELECT r.id, r."batchId", r.channel, r.recipient, r."recipientName", r."submissionIds", r.status, r.error, r.attempts, r."sentAt", r."createdAt", r."actorName", r.snapshot
        FROM "ProjectDocumentReminder" r WHERE ($1::text IS NULL OR r."eventId" = $1) ORDER BY r."createdAt" DESC LIMIT 300
    `, [eventId || null]);
    res.json({
        reminders: rows,
        totals: { sent: rows.filter(r => r.channel !== COPY_CHANNEL && r.status === 'sent').length, failed: rows.filter(r => r.channel !== COPY_CHANNEL && r.status === 'failed').length },
    });
});

/** POST /admin/seguimiento-documental/recordatorios/:id/reintentar — sólo un envío FALLIDO, con los datos de hoy. */
export const retryReminder = withAccess(async (req, res, { cfg, access }) => {
    await ensureProjectDocumentSchema();
    const { rows } = await db.query('SELECT * FROM "ProjectDocumentReminder" WHERE id = $1 LIMIT 1', [clean(req.params.reminderId, 60)]);
    const rem = rows[0];
    if (!rem) return res.status(404).json({ error: 'Envío no encontrado.' });
    if (rem.status !== 'failed') return res.status(409).json({ error: 'Sólo se reintenta un envío fallido.' });
    // v4.1471 — Una copia no tiene proyectos: se rehace con el correo guardado en la campaña del lote.
    if (rem.channel === COPY_CHANNEL) {
        const c = (await db.query('SELECT subject, content, "sentCount", "failedCount" FROM "EmailCampaign" WHERE id = $1', [reminderCampaignId(rem.batchId)]).catch(() => ({ rows: [] }))).rows[0];
        if (!c?.content) return res.status(409).json({ error: 'Ya no está guardado el correo de este envío: no se puede rehacer la copia.' });
        const copy = buildCopyEmail({ subject: c.subject, html: c.content, originalTo: rem.snapshot?.copyOf || 'el responsable', sent: c.sentCount, failed: c.failedCount });
        const editionCfg = await readConfigForSubmission(rem.eventId || null);
        const r = await sendPacedEmail({ to: rem.recipient, ...copy, cfg: editionCfg });
        await markReminder(rem.id, !!r?.success, r?.error);
        return res.json({ ok: !!r?.success, status: r?.success ? 'sent' : 'failed', error: r?.success ? null : (r?.error || 'No se pudo enviar') });
    }
    const subs = (await db.query('SELECT * FROM "ProjectFairSubmission" WHERE id = ANY($1::text[])', [rem.submissionIds])).rows;
    const editionCfg = subs[0] ? await readConfigForSubmission(subs[0].eventId || null) : cfg;
    const config = normalizeTrackingConfig(editionCfg.documentTracking);
    const tracking = await loadTracking(subs, editionCfg);
    const items = subs.map(s => ({ submission: s, tracking: tracking.get(s.id) })).filter(i => i.tracking && !i.tracking.complete);
    if (!items.length) {
        await db.query(`UPDATE "ProjectDocumentReminder" SET status = 'cancelled', error = 'La documentación ya está completa: no se reintenta.', "updatedAt" = NOW() WHERE id = $1`, [rem.id]);
        return res.json({ ok: true, status: 'cancelled' });
    }
    // v4.1462 — Se reintenta por el MISMO canal y con el MISMO foco, con los
    // datos de hoy.
    const focus = rem.snapshot?.focus || null;
    let ok; let error;
    if ((rem.channel || 'email') === 'whatsapp') {
        const i = items[0];
        const pendingShorts = i.tracking.pending.map(p => p.short);
        const name = [i.submission.firstName, i.submission.lastName].filter(Boolean).join(' ');
        const spec = waSpecByName(rem.snapshot?.waTemplate) || waSpecForFocus(focus);
        const vars = docTemplateVariables({ name, projectName: i.submission.projectName, pending: pendingPhrase(pendingShorts, focus), link: portalLinkFor(i.submission, editionCfg) }, spec);
        const st = await docWhatsAppStatus(config.whatsapp.connectionId).catch(() => null);
        if (!(st?.templates || []).find(t => t.name === spec.name)?.status?.ready) return res.status(409).json({ error: `WhatsApp no está listo: la plantilla «${spec.displayName}» no está aprobada.` });
        const r = await sendDocTemplate({ connectionId: config.whatsapp.connectionId, phone: rem.recipient, variables: vars, spec });
        ok = r.ok; error = r.ok ? null : r.error;
    } else {
        const tpl = rem.snapshot?.emailTemplateId ? await getEmailTemplate(rem.snapshot.emailTemplateId).catch(() => null) : null;
        const recipient = { email: rem.recipient, name: rem.recipientName };
        const mail = tpl && tpl.status === 'activa'
            ? renderDocEmail({ template: tpl, recipient, items, focus, link: portalLinkFor(items[0].submission, editionCfg), deadline: config.deadline ? fmtDateEs(config.deadline) : '' })
            : { subject: reminderSubject(focus), html: buildDocumentReminderHtml({ recipient, items, cfg: editionCfg, config, focus }) };
        const rid = await mirrorReminderBatch(rem.batchId).then(c => (c ? reminderRecipientId(rem.id) : null)).catch(() => null);
        await markTracked(rem.id, !!rid).catch(() => {});
        const r = await sendPacedEmail({ to: rem.recipient, subject: mail.subject, html: rid ? instrumentReminderHtml(mail.html, rid, trackingBaseUrl(req)) : mail.html, cfg: editionCfg });
        await recordReminderResult({ reminderId: rem.id, batchId: rem.batchId, result: r });
        ok = !!r?.success; error = ok ? null : (r?.error || 'No se pudo enviar');
    }
    await db.query(`UPDATE "ProjectDocumentReminder" SET status = $2, error = $3, attempts = attempts + 1, "sentAt" = CASE WHEN $2 = 'sent' THEN NOW() ELSE "sentAt" END, "updatedAt" = NOW() WHERE id = $1`,
        [rem.id, ok ? 'sent' : 'failed', ok ? null : clean(error, 500)]);
    // La campaña del lote refleja el reintento (v4.1466).
    if ((rem.channel || 'email') === 'email') await mirrorReminderBatch(rem.batchId).catch((e) => console.warn('[seguimiento-documental] actualizar la campaña del lote:', e?.message));
    if (ok) {
        const actor = actorFrom(req, access);
        for (const i of items) await logEvent(i.submission.id, { type: 'document_reminder', title: 'Recordatorio de documentación enviado (reintento)', detail: `Enviado a ${rem.recipient}`, actor, metadata: { reminderId: rem.id, channel: rem.channel || 'email' } });
    }
    res.json({ ok, status: ok ? 'sent' : 'failed', error });
}, 'changeStatus');

// ── Plantillas que se pueden ELEGIR (v4.1463) ────────────────────────
/**
 * GET /admin/seguimiento-documental/plantillas?evento=…
 * Correo: las plantillas ACTIVAS de la biblioteca del sitio de la Feria
 * (Marketing por Correo → Plantillas) y cuál es la de cada foco. La primera
 * vez crea allí las cuatro de fábrica y lo anota en la edición; después no
 * vuelve a crear (una borrada a propósito no reaparece).
 * WhatsApp: las cuatro de la línea elegida, con su estado en Meta.
 */
export const listNotifyTemplates = withAccess(async (req, res, { cfg }) => {
    const eventId = clean(req.query?.evento, 60);
    let config = normalizeTrackingConfig(cfg.documentTracking);
    let seedError = null;
    if (!config.notify.seededAt && eventId) {
        try {
            const ids = await seedDocEmailTemplates(FAIR_SITE_CLUB_ID, config.notify.emailTemplates);
            const next = { ...config, notify: { ...config.notify, emailTemplates: ids, seededAt: new Date().toISOString() } };
            await db.query(`UPDATE "ProjectFairConfig" SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('documentTracking', $2::jsonb), "updatedAt" = NOW() WHERE "eventId" = $1`, [eventId, JSON.stringify(next)]);
            config = next;
        } catch (err) {
            seedError = `No se pudieron crear las plantillas de correo sugeridas: ${err.message}`;
        }
    }
    const email = await listSiteEmailTemplates(FAIR_SITE_CLUB_ID);
    const byFocus = Object.fromEntries(['presentation', 'video', 'both', 'all'].map(k => [k, email.find(t => t.id === config.notify.emailTemplates[k])?.id || null]));
    const wa = await docWhatsAppStatus(config.whatsapp.connectionId).catch(e => ({ templates: [], status: { key: 'error', label: e.message, ready: false } }));
    res.json({
        email: { templates: email, byFocus, siteClubId: FAIR_SITE_CLUB_ID, manageUrl: '/admin/email-marketing?tab=plantillas' },
        whatsapp: { status: wa.status, line: (wa.lines || []).find(l => l.id === wa.connectionId) || null, templates: (wa.templates || []).map(t => ({ name: t.name, displayName: t.displayName, focus: t.focus, status: t.status, preview: t.preview })) },
        seedError,
    });
});

// ── WhatsApp de los recordatorios (v4.1462) ──────────────────────────
/** GET /admin/seguimiento-documental/whatsapp — línea elegida, plantilla y estado. */
export const getWhatsAppChannel = withAccess(async (req, res, { cfg }) => {
    const config = normalizeTrackingConfig(cfg.documentTracking);
    res.json(await docWhatsAppStatus(config.whatsapp.connectionId));
});

/** POST /admin/seguimiento-documental/whatsapp/plantilla { action: 'submit' | 'sync' } */
export const manageWhatsAppTemplate = withAccess(async (req, res, { cfg }) => {
    const config = normalizeTrackingConfig(cfg.documentTracking);
    if (!config.whatsapp.connectionId) return res.status(409).json({ error: 'Primero elige y guarda la línea de WhatsApp de la Feria.' });
    try {
        const action = clean(req.body?.action, 10) === 'sync' ? 'sync' : 'submit';
        const result = action === 'sync' ? await syncDocTemplate(config.whatsapp.connectionId) : await submitDocTemplate(config.whatsapp.connectionId, clean(req.body?.only, 80) || null);
        res.json({ ok: true, result, ...(await docWhatsAppStatus(config.whatsapp.connectionId)) });
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
}, 'config');

// ════════════════════════════════════════════════════════════════════
// Club («Mi Proyecto»)
// ════════════════════════════════════════════════════════════════════
const portalCtx = async (req, res) => {
    await ensureProjectDocumentSchema();
    const submission = await loadSubmission(req.portal?.submissionId);
    if (!submission) { res.status(404).json({ error: 'No encontramos tu inscripción.' }); return null; }
    const cfg = await readConfigForSubmission(submission.eventId || null);
    const { rows } = await db.query('SELECT * FROM "ProjectFairAccount" WHERE "submissionId" = $1 LIMIT 1', [submission.id]);
    return { submission, cfg, account: rows[0] || null };
};

/**
 * La presentación sigue la MISMA regla de edición que la Formulación
 * (`editability`): si el club puede editar su proyecto —antes del cierre, en
 * el período posterior autorizado o con «Reabrir edición»—, puede entregarla.
 * Además: no se reemplaza una presentación EN REVISIÓN o VALIDADA (está en
 * manos del comité); una corrección pedida sí se atiende con un archivo nuevo.
 */
const presentationVerdict = async (ctx, tracking) => {
    const master = await readRecord(ctx.submission.id, MASTER_FORM_KEY).catch(() => null);
    const edit = editability(ctx.submission, master, ctx.cfg, ctx.account, MASTER_FORM_KEY);
    const req0 = tracking.requirements.find(r => r.key === 'presentation');
    if (!req0?.applies) return { canUpload: false, reason: 'La presentación no aplica a este proyecto.' };
    if (!edit.canEdit) return { canUpload: false, reason: edit.reason || 'La edición del proyecto está cerrada.' };
    if (req0.status?.key === 'validated') return { canUpload: false, reason: 'El comité ya validó tu presentación. Si necesitas cambiarla, escríbele al comité organizador.' };
    if (req0.status?.key === 'in_review') return { canUpload: false, reason: 'El comité está revisando tu presentación. Podrás reemplazarla si te pide una corrección.' };
    return { canUpload: true, reason: null };
};

/** Lo que el club ve de su seguimiento: sin notas internas ni datos del comité. */
const clubView = (t, config) => ({
    overallPct: t.overallPct,
    docStatus: t.docStatus,
    complete: t.complete,
    risk: t.risk,
    deadline: config.deadline,
    pending: t.pending,
    requirements: t.requirements.map(r => ({
        key: r.key, kind: r.kind, label: r.label, short: r.short, applies: r.applies, counts: r.counts,
        pct: r.pct, complete: r.complete, status: r.status, deadline: r.deadline,
        // La corrección pedida es para el club: la ve con su texto.
        correction: r.review === 'changes_requested' || r.status?.key === 'changes_requested' ? (r.reviewNote || null) : null,
        validated: r.review === 'validated',
        sections: r.kind === 'form' ? (r.sections || []).map(s => ({ title: s.title, pct: s.pct, complete: s.complete })) : undefined,
        missingCount: r.kind === 'form' ? (r.missing?.length || 0) : undefined,
        invalidCount: r.kind === 'form' ? (r.invalid?.length || 0) : undefined,
    })),
});

/** GET /portal/document-status — el avance documental del PROPIO proyecto (sale del token). */
export const portalStatus = async (req, res) => {
    try {
        const ctx = await portalCtx(req, res); if (!ctx) return;
        const config = normalizeTrackingConfig(ctx.cfg.documentTracking);
        const t = (await loadTracking([ctx.submission], ctx.cfg)).get(ctx.submission.id);
        res.json({ enabled: config.enabled, tracking: clubView(t, config) });
    } catch (error) {
        console.error('[document-tracking] portalStatus:', error);
        res.status(500).json({ error: 'No pudimos cargar el avance documental.' });
    }
};

const presentationPayload = async (ctx) => {
    const config = normalizeTrackingConfig(ctx.cfg.documentTracking);
    const t = (await loadTracking([ctx.submission], ctx.cfg)).get(ctx.submission.id);
    const req0 = t.requirements.find(r => r.key === 'presentation');
    const verdict = await presentationVerdict(ctx, t);
    const { rows } = await db.query(`SELECT id, "versionNumber", "fileName", format, "sizeBytes", "createdAt" FROM "ProjectPresentationFile"
                                     WHERE "submissionId" = $1 ORDER BY "versionNumber" DESC LIMIT 20`, [ctx.submission.id]);
    return {
        requirement: { applies: req0.applies, mode: req0.mode, status: req0.status, deadline: deadlineOf(config, 'presentation'), correction: req0.review === 'changes_requested' || req0.status?.key === 'changes_requested' ? req0.reviewNote : null },
        current: req0.file,
        versions: rows.map(v => ({ ...v, sizeLabel: fmtBytes(v.sizeBytes) })),
        canUpload: verdict.canUpload,
        reason: verdict.reason,
        maxMb: config.presentationMaxMb,
        accept: ACCEPTED_EXTENSIONS,
        formats: Object.values(RESOURCE_FORMATS).map(f => f.short),
    };
};

/** GET /portal/presentation */
export const portalPresentation = async (req, res) => {
    try {
        const ctx = await portalCtx(req, res); if (!ctx) return;
        res.json(await presentationPayload(ctx));
    } catch (error) {
        console.error('[document-tracking] portalPresentation:', error);
        res.status(500).json({ error: 'No pudimos cargar la presentación.' });
    }
};

/** POST /portal/presentation/presign { fileName, size } — URL de subida directa a S3. */
export const portalPresentationPresign = async (req, res) => {
    try {
        const ctx = await portalCtx(req, res); if (!ctx) return;
        const t = (await loadTracking([ctx.submission], ctx.cfg)).get(ctx.submission.id);
        const v = await presentationVerdict(ctx, t);
        if (!v.canUpload) return res.status(403).json({ error: v.reason });
        const config = normalizeTrackingConfig(ctx.cfg.documentTracking);
        const meta = checkUploadMeta({ filename: clean(req.body?.fileName, 200), size: req.body?.size, maxMb: config.presentationMaxMb });
        if (!meta.ok) return res.status(400).json({ error: meta.errores.join(' ') });
        const up = await presignResourceUpload({ scope: PRESENTATION_SCOPE, key: ctx.submission.id, filename: clean(req.body?.fileName, 200) });
        res.json(up);
    } catch (error) {
        console.error('[document-tracking] portalPresentationPresign:', error);
        res.status(500).json({ error: 'No pudimos preparar la carga. Inténtalo de nuevo.' });
    }
};

/**
 * POST /portal/presentation { storageKey, fileName, note? }
 * Registra la versión SÓLO después de mirar el objeto real (peso de S3 y
 * bytes): «Cargada» es lo que el servidor puede afirmar. Un objeto rechazado
 * se borra.
 */
export const portalPresentationRegister = async (req, res) => {
    try {
        const ctx = await portalCtx(req, res); if (!ctx) return;
        const t = (await loadTracking([ctx.submission], ctx.cfg)).get(ctx.submission.id);
        const v = await presentationVerdict(ctx, t);
        if (!v.canUpload) return res.status(403).json({ error: v.reason });
        const storageKey = clean(req.body?.storageKey, 400);
        const fileName = clean(req.body?.fileName, 200);
        if (!resourceKeyBelongs(storageKey, PRESENTATION_SCOPE, ctx.submission.id)) return res.status(400).json({ error: 'El archivo no corresponde a tu proyecto.' });
        const config = normalizeTrackingConfig(ctx.cfg.documentTracking);
        let obj;
        try { obj = await inspectResourceObject(storageKey); }
        catch { return res.status(422).json({ error: 'El archivo no llegó al almacenamiento. Vuelve a intentarlo.' }); }
        const verdict = judgeUploadedFile({ filename: fileName, bytes: obj.bytes, head: obj.head, tail: obj.tail, maxMb: config.presentationMaxMb });
        if (!verdict.ok) { await deleteRejectedObject(storageKey); return res.status(400).json({ error: verdict.error }); }
        const note = clean(req.body?.note, 600) || null;
        let row = null;
        for (let i = 0; i < 3 && !row; i++) {
            const ins = await db.query(`
                INSERT INTO "ProjectPresentationFile" ("submissionId", "eventId", "versionNumber", "storageKey", "fileName", format, "contentType", "sizeBytes", note, "uploadedById", "uploadedByName", "uploadedByRole")
                SELECT $1, $2, COALESCE(MAX("versionNumber"), 0) + 1, $3, $4, $5, $6, $7, $8, $9, $10, 'club'
                FROM "ProjectPresentationFile" WHERE "submissionId" = $1
                ON CONFLICT DO NOTHING RETURNING *
            `, [ctx.submission.id, ctx.submission.eventId || null, storageKey, fileName, verdict.format, verdict.contentType, obj.bytes, note, ctx.account?.id || null, ctx.submission.email]);
            row = ins.rows[0] || null;
            if (!row) {
                const dup = await db.query('SELECT * FROM "ProjectPresentationFile" WHERE "storageKey" = $1 LIMIT 1', [storageKey]);
                if (dup.rows[0]) row = dup.rows[0];
            }
        }
        if (!row) return res.status(409).json({ error: 'No pudimos registrar la versión. Vuelve a intentarlo.' });
        await logEvent(ctx.submission.id, {
            type: 'presentation_uploaded',
            title: `Presentación del proyecto: versión ${row.versionNumber} cargada`,
            detail: `${row.fileName} · ${fmtBytes(row.sizeBytes)}`,
            actor: { name: ctx.submission.email, role: 'club' },
            metadata: { fileId: row.id, versionNumber: row.versionNumber },
        });
        await db.query(`UPDATE "ProjectFairSubmission" SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('lastClubEditAt', NOW()::text) WHERE id = $1`, [ctx.submission.id]).catch(() => {});
        res.status(201).json(await presentationPayload(ctx));
    } catch (error) {
        console.error('[document-tracking] portalPresentationRegister:', error);
        res.status(500).json({ error: 'No pudimos registrar la presentación.' });
    }
};

/** GET /portal/presentation/:fileId/url — el club descarga SU archivo. */
export const portalPresentationUrl = async (req, res) => {
    try {
        const ctx = await portalCtx(req, res); if (!ctx) return;
        const { rows } = await db.query('SELECT * FROM "ProjectPresentationFile" WHERE id = $1 AND "submissionId" = $2 LIMIT 1', [clean(req.params.fileId, 60), ctx.submission.id]);
        if (!rows[0]) return res.status(404).json({ error: 'Archivo no encontrado.' });
        if (!(await resourceObjectExists(rows[0].storageKey))) return res.status(503).json({ error: 'El archivo no está disponible. Vuelve a cargarlo.' });
        res.json({ url: await signedResourceDownload(rows[0].storageKey, { fileName: rows[0].fileName, contentType: rows[0].contentType }) });
    } catch (error) {
        console.error('[document-tracking] portalPresentationUrl:', error);
        res.status(500).json({ error: 'No pudimos preparar la descarga.' });
    }
};

export default {
    getSummary, getClubs, getConfig, saveConfig, getWhatsAppChannel, manageWhatsAppTemplate, listNotifyTemplates, getDetail, adminPresentationUrl, saveReview, saveApplicability, addObservation,
    sendReminders, listReminders, retryReminder, buildDocumentReminderHtml,
    portalStatus, portalPresentation, portalPresentationPresign, portalPresentationRegister, portalPresentationUrl,
};
