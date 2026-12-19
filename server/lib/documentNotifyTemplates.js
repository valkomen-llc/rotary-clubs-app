// ════════════════════════════════════════════════════════════════════
// Plantillas de CORREO de las notificaciones de documentación — v4.1463.0
//
// Las plantillas viven en el módulo que las administra: «Marketing por Correo
// Electrónico → Plantillas» (`ContentActivationTemplate`), en la biblioteca
// del SITIO de la Feria. Allí se editan con el editor visual (estilos, textos,
// bloques). La herramienta «Notificaciones de documentación» sólo las ELIGE.
//
// Este archivo:
//   · define las cuatro plantillas de fábrica (presentación, video, ambos y
//     todo lo pendiente), armadas sobre la Plantilla Maestra Institucional
//     (cabecera, firma y pie) con el cuerpo propio de la Feria;
//   · las crea UNA vez en la biblioteca del sitio (nunca pisa una editada ni
//     resucita una borrada: lo que se creó queda anotado en la configuración);
//   · rinde CUALQUIER plantilla de correo del sitio con los datos de un
//     destinatario (ámbito `project.*` del catálogo de variables).
//
// ⚠️ `{{project.details}}` es el bloque con las tarjetas de los proyectos.
// Lo arma ESTE archivo con datos escapados y se inserta ANTES del render de
// variables (que escaparía el HTML). Ninguna otra variable lleva HTML.
// ════════════════════════════════════════════════════════════════════
import crypto from 'node:crypto';
import db from './db.js';
import { createTemplate, getTemplate, listTemplates, setTemplateStatus, updateTemplate } from './contentActivationTemplates.js';
import { renderDesignToHtml, createRotaryMasterDesign, newId } from './emailBlocks.js';
import { buildFinalEmail } from './contentActivationMail.js';
import { PROJECT_FAIR_CLUB_ID } from './siteModulesSpec.js';
import { normalizeTrackingConfig } from './projectDocumentTracking.js';

export const FAIR_SITE_CLUB_ID = PROJECT_FAIR_CLUB_ID;
const MASTER_ID = 'tpl-rotary-en-accion-master';
const BLUE = '#17458F';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ── Las plantillas de fábrica (puras) ────────────────────────────────
export const DOC_EMAIL_TEMPLATES = [
    {
        focus: 'presentation',
        name: 'Feria · Presentación pendiente',
        subject: 'Presentación pendiente de su proyecto — Feria de Proyectos Rotary Colombia',
        preheader: 'Aún no hemos recibido la presentación de {{project.name}}.',
        heading: 'Su proyecto tiene pendiente la presentación',
        intro: 'Durante la revisión de los proyectos postulados a la Feria, identificamos que aún no hemos recibido la presentación de {{project.name}}.',
        how: 'La presentación se carga desde la tarjeta «Entrega de la presentación del proyecto» en «Mi Proyecto», en PDF o PowerPoint. Ingresen con el correo del responsable.',
    },
    {
        focus: 'video',
        name: 'Feria · Video pendiente',
        subject: 'Video pendiente de su proyecto — Feria de Proyectos Rotary Colombia',
        preheader: 'Aún no hemos recibido el video de {{project.name}}.',
        heading: 'Su proyecto tiene pendiente el video',
        intro: 'Durante la revisión de los proyectos postulados a la Feria, identificamos que aún no hemos recibido el video de {{project.name}}.',
        how: 'El video se carga desde la tarjeta «Video del proyecto» en «Mi Proyecto». Ingresen con el correo del responsable.',
    },
    {
        focus: 'both',
        name: 'Feria · Presentación y video pendientes',
        subject: 'Presentación y video pendientes de su proyecto — Feria de Proyectos Rotary Colombia',
        preheader: 'Aún no hemos recibido la presentación ni el video de {{project.name}}.',
        heading: 'Su proyecto tiene pendientes la presentación y el video',
        intro: 'Durante la revisión de los proyectos postulados a la Feria, identificamos que aún no hemos recibido la presentación ni el video de {{project.name}}.',
        how: 'La presentación (PDF o PowerPoint) y el video se cargan desde sus tarjetas en «Mi Proyecto». Ingresen con el correo del responsable.',
    },
    {
        focus: 'all',
        name: 'Feria · Documentación pendiente',
        subject: 'Actualización pendiente de documentación — Feria de Proyectos Rotary Colombia',
        preheader: '{{project.name}} todavía tiene información o documentos pendientes.',
        heading: 'Documentación pendiente de su proyecto',
        intro: 'Durante la revisión de los proyectos postulados a la Feria, identificamos que {{project.name}} todavía tiene campos o documentos pendientes de completar.',
        how: 'Abran cada formulario pendiente desde «Mi Proyecto» y guarden los cambios; las presentaciones y los videos se cargan desde sus tarjetas en la misma página. Ingresen con el correo del responsable.',
    },
];
export const DOC_EMAIL_FOCI = DOC_EMAIL_TEMPLATES.map(t => t.focus);
export const focusKeyOf = (focus) => (['presentation', 'video', 'both'].includes(focus) ? focus : 'all');

/** El cuerpo de una plantilla de fábrica, en bloques del editor visual. */
export const docBodyBlocks = (spec) => [
    { id: newId(), type: 'heading', text: spec.heading, level: 2, align: 'left', color: '#0C3C7C' },
    { id: newId(), type: 'text', text: 'Estimado equipo del club {{project.club|participante}}:', align: 'left', color: '#1F2937', size: 15 },
    { id: newId(), type: 'text', text: spec.intro, align: 'left', color: '#1F2937', size: 15 },
    { id: newId(), type: 'html', html: '{{project.details}}' },
    { id: newId(), type: 'text', text: 'Les invitamos a completarlo antes del {{project.deadline|cierre que defina el comité}}.', align: 'left', color: '#1F2937', size: 15 },
    { id: newId(), type: 'text', text: spec.how, align: 'left', color: '#475569', size: 14 },
    { id: newId(), type: 'button', text: 'Completar en Mi Proyecto', href: '{{project.url}}', bg: BLUE, color: '#ffffff', align: 'center', radius: 8 },
    { id: newId(), type: 'text', text: 'Agradecemos su colaboración para que todos los proyectos lleguen completos a la Feria.', align: 'left', color: '#1F2937', size: 15 },
];

/**
 * El diseño completo: la Plantilla Maestra (su cabecera, su firma y su pie)
 * con el cuerpo de la Feria en medio. Sin la maestra en la base, la de
 * fábrica del editor. Los bloques quedan editables (la copia es del sitio).
 */
export const buildDocDesign = (spec, master) => {
    const base = master && Array.isArray(master.blocks) && master.blocks.length ? master : createRotaryMasterDesign();
    const keep = (k) => base.blocks.find(b => b?.type === 'global' && b.globalKey === k);
    const unlock = (b) => (b ? { ...b, id: newId(), isProtected: false, isLocked: false } : null);
    // La firma es del Comité Organizador de la Feria, no la del Distrito que
    // trae la maestra (se puede cambiar en el editor).
    const signature = keep('rotary_signature') ? { ...unlock(keep('rotary_signature')), title: 'Comité Organizador', subtitle: 'Feria de Proyectos Rotary Colombia' } : null;
    const blocks = [unlock(keep('rotary_header')), ...docBodyBlocks(spec), signature, unlock(keep('rotary_footer'))].filter(Boolean);
    return { ...base, blocks };
};

// ── Biblioteca del sitio ─────────────────────────────────────────────
const masterDesign = async () => {
    const { rows } = await db.query(`SELECT design FROM "ContentActivationTemplate" WHERE id = $1 AND channel = 'email' LIMIT 1`, [MASTER_ID]).catch(() => ({ rows: [] }));
    const d = rows[0]?.design;
    try { return typeof d === 'string' ? JSON.parse(d) : d; } catch { return null; }
};
const siteContextOf = async (clubId) => {
    const { rows } = await db.query(`SELECT name, logo, domain FROM "Club" WHERE id = $1 LIMIT 1`, [clubId]).catch(() => ({ rows: [] }));
    const c = rows[0] || {};
    const domain = c.domain || 'rotaryprojectfaircolombia.org';
    return { isMainPlatform: false, siteName: c.name || 'Feria de Proyectos Rotary Colombia', siteLogo: c.logo || null, domain, publicUrl: `https://${domain}` };
};

/**
 * Crea en la biblioteca del sitio las plantillas de fábrica que FALTEN según
 * `known` ({ focus: templateId } ya creadas). Devuelve el mapa actualizado.
 * Una plantilla creada antes y borrada después no se recrea: está en `known`.
 */
export const seedDocEmailTemplates = async (clubId, known = {}) => {
    const out = { ...known };
    const missing = DOC_EMAIL_TEMPLATES.filter(t => !out[t.focus]);
    if (!missing.length) return out;
    // Una plantilla de fábrica que ya está en la biblioteca con su nombre (la
    // creó otra edición, o la herramienta y Marketing a la vez) se ADOPTA, no
    // se duplica.
    const existing = await db.query(`SELECT id, name FROM "ContentActivationTemplate" WHERE scope = $1 AND channel = 'email' AND status <> 'archivada'`, [String(clubId)]).catch(() => ({ rows: [] }));
    const byName = new Map(existing.rows.map(r => [r.name, r.id]));
    const master = await masterDesign();
    const siteContext = await siteContextOf(clubId);
    const style = await fairStyleOfSite(clubId);
    for (const spec of missing) {
        if (byName.has(spec.name)) { out[spec.focus] = byName.get(spec.name); continue; }
        const design = applyFairStyle(buildDocDesign(spec, master), style, { isDoc: true });
        const tpl = await createTemplate({
            scope: String(clubId), name: spec.name, channel: 'email', design,
            html: renderDesignToHtml(design, { siteContext }), subject: spec.subject, preheader: spec.preheader, createdBy: 'system',
        });
        await setTemplateStatus(tpl.id, 'activa').catch(() => {});
        out[spec.focus] = tpl.id;
    }
    return out;
};

/**
 * v4.1464 — Las plantillas de fábrica nacen también al abrir «Marketing por
 * Correo → Plantillas» del sitio de la Feria (hasta v4.1463 sólo nacían al
 * abrir «Notificaciones de documentación», y quien iba primero a Plantillas no
 * las veía). Se anotan en la configuración de la edición más reciente, la
 * misma marca que usa la herramienta: después no se vuelven a crear (una
 * borrada a propósito no reaparece). Sin edición de la Feria, no hace nada.
 */
export const ensureDocEmailTemplatesOnSite = async (clubId) => {
    if (String(clubId) !== String(FAIR_SITE_CLUB_ID)) return false;
    const { rows } = await db.query(`SELECT "eventId", config FROM "ProjectFairConfig" WHERE "eventId" IS NOT NULL ORDER BY "updatedAt" DESC NULLS LAST`).catch(() => ({ rows: [] }));
    if (!rows.length) return false;
    const cfgOf = (r) => { try { return typeof r.config === 'string' ? JSON.parse(r.config) : (r.config || {}); } catch { return {}; } };
    if (rows.some(r => cfgOf(r)?.documentTracking?.notify?.seededAt)) return false;
    const target = rows[0];
    const config = normalizeTrackingConfig(cfgOf(target).documentTracking);
    const ids = await seedDocEmailTemplates(FAIR_SITE_CLUB_ID, config.notify.emailTemplates);
    const next = { ...config, notify: { ...config.notify, emailTemplates: ids, seededAt: new Date().toISOString() } };
    await db.query(`UPDATE "ProjectFairConfig" SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('documentTracking', $2::jsonb), "updatedAt" = NOW() WHERE "eventId" = $1`, [target.eventId, JSON.stringify(next)]);
    return true;
};

// ── El ESTILO de las plantillas de la Feria (v4.1464) ────────────────
// Pedido del comité: el pie de página, la firma, la cabecera (con el tamaño
// del logo) y el botón «Completar en Mi Proyecto» tal como están guardados en
// «Feria · Documentación pendiente» son los de TODAS las plantillas de correo
// de la Feria. Esa plantilla es la REFERENCIA:
//   · al cambiar su estilo (o la primera vez), se copia a las demás plantillas
//     del sitio —una versión nueva de cada una, las campañas no se tocan—;
//   · las plantillas nuevas del sitio nacen con él.
// Una plantilla editada aparte conserva su cambio hasta que el estilo de la
// referencia vuelva a cambiar (la huella aplicada queda en la edición). Sólo
// el sitio de la Feria: ningún otro sitio se toca.
export const FAIR_STYLE_REFERENCE_NAME = 'Feria · Documentación pendiente';
const STYLE_GLOBALS = ['rotary_header', 'rotary_signature', 'rotary_footer'];
const DOC_NAMES = new Set(DOC_EMAIL_TEMPLATES.map(t => t.name));
const strip = (b) => { if (!b) return null; const { id, ...rest } = b; return rest; };
const isProjectButton = (b) => b?.type === 'button' && /project\.url/.test(String(b.href || ''));

/** Lo que se hereda de un diseño de referencia (o null si no sirve). */
export const fairStyleOf = (design) => {
    const blocks = Array.isArray(design?.blocks) ? design.blocks : [];
    if (!blocks.length) return null;
    const globals = {};
    for (const k of STYLE_GLOBALS) {
        const b = blocks.find(x => x?.type === 'global' && x.globalKey === k);
        if (b) globals[k] = strip(b);
    }
    const btn = blocks.find(isProjectButton) || blocks.find(b => b?.type === 'button');
    const button = btn ? (() => { const { text, ...rest } = strip(btn); return rest; })() : null;
    if (!Object.keys(globals).length && !button) return null;
    return { globals, button };
};
export const fairStyleHash = (style) => (style ? crypto.createHash('sha256').update(JSON.stringify(style)).digest('hex').slice(0, 40) : null);

/**
 * Aplica el estilo a un diseño: reemplaza cabecera, firma y pie (conserva el
 * id del bloque y su lugar; si falta la cabecera va arriba y el pie abajo) y
 * la configuración del botón del proyecto (el texto de cada botón se queda).
 * En las plantillas de documentación, el primer botón; en las demás, sólo los
 * botones que llevan a «Mi Proyecto» (`{{project.url}}`).
 */
export const applyFairStyle = (design, style, { isDoc = false } = {}) => {
    if (!style || !design || !Array.isArray(design.blocks)) return design;
    let blocks = design.blocks.map(b => ({ ...b }));
    for (const [k, ref] of Object.entries(style.globals || {})) {
        const i = blocks.findIndex(x => x?.type === 'global' && x.globalKey === k);
        if (i >= 0) blocks[i] = { ...ref, id: blocks[i].id };
        else if (k === 'rotary_header') blocks = [{ ...ref, id: newId() }, ...blocks];
        else if (k === 'rotary_footer') blocks = [...blocks, { ...ref, id: newId() }];
        else {
            const f = blocks.findIndex(x => x?.type === 'global' && x.globalKey === 'rotary_footer');
            const sig = { ...ref, id: newId() };
            blocks = f >= 0 ? [...blocks.slice(0, f), sig, ...blocks.slice(f)] : [...blocks, sig];
        }
    }
    if (style.button) {
        let firstDone = false;
        blocks = blocks.map(b => {
            if (b?.type !== 'button') return b;
            const take = isProjectButton(b) || (isDoc && !firstDone);
            if (!take) return b;
            firstDone = true;
            return { ...b, ...style.button, id: b.id, text: b.text };
        });
    }
    return { ...design, blocks };
};

const referenceOf = async (clubId) => {
    const { rows } = await db.query(`SELECT id FROM "ContentActivationTemplate" WHERE scope = $1 AND channel = 'email' AND name = $2 AND status IN ('activa','borrador') ORDER BY "updatedAt" DESC NULLS LAST LIMIT 1`, [String(clubId), FAIR_STYLE_REFERENCE_NAME]).catch(() => ({ rows: [] }));
    return rows[0] ? getTemplate(rows[0].id).catch(() => null) : null;
};
/** El estilo vigente del sitio de la Feria (null en otro sitio o sin referencia). */
export const fairStyleOfSite = async (clubId) => {
    if (String(clubId) !== String(FAIR_SITE_CLUB_ID)) return null;
    const ref = await referenceOf(clubId);
    return ref ? fairStyleOf(ref.design) : null;
};

/** Una plantilla NUEVA del sitio de la Feria nace con el estilo. */
export const withFairStyle = async (clubId, { design, html, name }) => {
    if (name === FAIR_STYLE_REFERENCE_NAME) return { design, html };
    const style = await fairStyleOfSite(clubId);
    if (!style || !design || !Array.isArray(design.blocks)) return { design, html };
    const next = applyFairStyle(design, style, { isDoc: DOC_NAMES.has(name) });
    if (JSON.stringify(next) === JSON.stringify(design)) return { design, html };
    return { design: next, html: renderDesignToHtml(next, { siteContext: await siteContextOf(clubId) }) };
};

/**
 * Lleva el estilo de la referencia a las demás plantillas de la Feria cuando
 * cambió desde la última vez (o nunca se aplicó). Devuelve cuántas cambió.
 */
export const syncFairTemplateStyle = async (clubId, { by = 'system' } = {}) => {
    if (String(clubId) !== String(FAIR_SITE_CLUB_ID)) return 0;
    const ref = await referenceOf(clubId);
    const style = ref ? fairStyleOf(ref.design) : null;
    if (!style) return 0;
    const hash = fairStyleHash(style);
    const { rows: cfgRows } = await db.query(`SELECT "eventId", config FROM "ProjectFairConfig" WHERE "eventId" IS NOT NULL ORDER BY "updatedAt" DESC NULLS LAST LIMIT 1`).catch(() => ({ rows: [] }));
    const cfgRaw = (() => { try { const c = cfgRows[0]?.config; return typeof c === 'string' ? JSON.parse(c) : (c || {}); } catch { return {}; } })();
    const config = normalizeTrackingConfig(cfgRaw.documentTracking);
    if (config.notify.styleHash === hash) return 0;
    const { rows } = await db.query(`SELECT id FROM "ContentActivationTemplate" WHERE scope = $1 AND channel = 'email' AND status IN ('activa','borrador') AND id <> $2`, [String(clubId), ref.id]);
    const siteContext = await siteContextOf(clubId);
    let changed = 0;
    for (const { id } of rows) {
        const tpl = await getTemplate(id).catch(() => null);
        if (!tpl || !Array.isArray(tpl.design?.blocks)) continue;
        const next = applyFairStyle(tpl.design, style, { isDoc: DOC_NAMES.has(tpl.name) });
        if (JSON.stringify(next) === JSON.stringify(tpl.design)) continue;
        await updateTemplate(id, {
            design: next, html: renderDesignToHtml(next, { siteContext }),
            note: `Estilo de la Feria (cabecera, firma, pie y botón) desde «${FAIR_STYLE_REFERENCE_NAME}»`, createdBy: by,
        });
        changed += 1;
    }
    if (cfgRows[0]) {
        const nextCfg = { ...config, notify: { ...config.notify, styleHash: hash } };
        await db.query(`UPDATE "ProjectFairConfig" SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('documentTracking', $2::jsonb), "updatedAt" = NOW() WHERE "eventId" = $1`, [cfgRows[0].eventId, JSON.stringify(nextCfg)]);
    }
    return changed;
};

/** Las plantillas de correo del sitio (las que se pueden elegir). */
export const listSiteEmailTemplates = async (clubId) => {
    // Sólo las ACTIVAS: una plantilla en borrador o inactiva todavía se está
    // trabajando en Marketing por Correo y no se ofrece para enviar.
    const rows = await listTemplates({ channel: 'email', scope: String(clubId), statuses: ['activa'] }).catch(() => []);
    return rows.map(t => ({ id: t.id, name: t.name, status: t.status, subject: t.subject || '', updatedAt: t.updatedAt || null }));
};

// ── Render de UNA plantilla para UN destinatario ────────────────────
const projectCards = (items, focusKeys) => items.map(({ submission, tracking }) => {
    const pending = tracking.pending.filter(p => !focusKeys || focusKeys.includes(p.key));
    const others = focusKeys ? tracking.pending.filter(p => !focusKeys.includes(p.key)) : [];
    const chips = pending.map(p => `<span style="display:inline-block;background:#FEF3C7;color:#92400E;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;margin:0 6px 6px 0">Pendiente: ${esc(p.short)}</span>`).join('');
    const rows = pending.map(p => {
        const req = tracking.requirements.find(r => r.key === p.key);
        const corr = req?.status?.key === 'changes_requested' && req.reviewNote ? `<br><span style="color:#9A3412;font-size:13px">Corrección pedida por el comité: ${esc(req.reviewNote)}</span>` : '';
        return `<tr><td style="padding:8px 0;border-top:1px solid #EEF2F7;font-size:14px;line-height:1.5;color:#1F2937"><strong>${esc(p.label)}</strong> — ${esc(p.detail)}${corr}</td></tr>`;
    }).join('');
    return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E2E8F0;border-radius:12px;margin:0 0 14px;border-collapse:separate"><tr><td style="padding:14px 16px">
      <div style="font-size:12px;color:#64748B;font-weight:700;text-transform:uppercase">${esc(submission.publicRef || '')}</div>
      <div style="font-size:16px;font-weight:700;color:#0C3C7C;margin:2px 0 6px">${esc(submission.projectName)}</div>
      <div style="font-size:13px;color:#475569;margin:0 0 8px">Club ${esc(submission.clubName || '')} · Avance documental: <strong>${tracking.overallPct} %</strong></div>
      <div>${chips}</div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table>
      ${others.length ? `<div style="font-size:12px;color:#64748B;margin-top:6px">También pendiente: ${esc(others.map(o => o.short).join(', '))}.</div>` : ''}
    </td></tr></table>`;
}).join('');

/**
 * Rinde una plantilla del sitio para un destinatario. Devuelve
 * `{ subject, html, text, missing }` (el mismo `buildFinalEmail` de las
 * campañas: lo que se ve en la vista previa es lo que sale).
 */
export const renderDocEmail = ({ template, recipient, items, focus, link, deadline, footer }) => {
    const focusKeys = focus === 'presentation' ? ['presentation'] : focus === 'video' ? ['video'] : focus === 'both' ? ['presentation', 'video'] : null;
    const names = items.map(i => i.submission.projectName).filter(Boolean);
    const projectName = names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : (names[0] || 'su proyecto');
    const clubs = [...new Set(items.map(i => i.submission.clubName).filter(Boolean))].join(', ');
    const body = String(template.html || '')
        .split('https://{{project.url}}').join(esc(link))
        .replace(/\{\{\s*project\.url\s*\}\}/g, esc(link))
        .replace(/\{\{\s*project\.details\s*\}\}/g, projectCards(items, focusKeys));
    const first = String(recipient?.name || '').trim().split(/\s+/)[0] || '';
    const out = buildFinalEmail({
        subject: template.subject || 'Notificación de documentación — Feria de Proyectos Rotary Colombia',
        preheader: template.preheader || '',
        htmlBody: body,
        footer: footer || '',
        vars: {
            recipient_name: first, club_name: clubs, site_name: 'Feria de Proyectos Rotary Colombia', email: recipient?.email || '',
            project: { name: projectName, ref: items.map(i => i.submission.publicRef).filter(Boolean).join(', '), club: clubs, url: link, deadline: deadline || '', pending: '' },
        },
    });
    // El asunto es TEXTO, no HTML: el render lo escapó (como el cuerpo).
    const unescape = (t) => String(t || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    return { ...out, subject: unescape(out.subject) };
};

export default { DOC_EMAIL_TEMPLATES, buildDocDesign, seedDocEmailTemplates, ensureDocEmailTemplatesOnSite, syncFairTemplateStyle, withFairStyle, fairStyleOf, applyFairStyle, listSiteEmailTemplates, renderDocEmail, focusKeyOf, FAIR_SITE_CLUB_ID };
