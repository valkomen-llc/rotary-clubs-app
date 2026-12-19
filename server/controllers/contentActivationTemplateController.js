// Biblioteca de plantillas de mensajes (v4.1166). Ver contentActivationTemplates.js
// para la regla de separación plantilla/campaña.
import { getUserGrant } from '../lib/contentActivationScope.js';
import {
  listTemplates, getTemplate, getTemplateVersions,
  createTemplate, updateTemplate, duplicateTemplate,
  archiveTemplate, setTemplateStatus, removeTemplate, setDefaultTemplate,
  templateVisibleTo, templateWritableBy, TEMPLATE_STATUS_IDS,
  ensureSiteStarterTemplate,
} from '../lib/contentActivationTemplates.js';
import { resolveMarketingClubId, isPlatformAdmin } from '../lib/emailMarketingTenant.js';
import { renderDesignToHtml, createRotaryMasterDesign } from '../lib/emailBlocks.js';
import db from '../lib/db.js';
import { fetchReceiptFromUrl } from '../lib/receiptUrlFetch.js';
import { trimLogoBuffer, storeTrimmedCopy, ownS3KeyOf, readS3Object, imageMimeOf, LOGO_TRIM_MAX_BYTES } from '../lib/logoTrim.js';
import { assertEmailDesign, assertWhatsAppFields, DESIGN_BLOCKS_MAX } from '../lib/contentActivationMail.js';
import { findUnknownVars } from '../lib/contentActivationVariables.js';
import { ensureDocEmailTemplatesOnSite, syncFairTemplateStyle, withFairStyle, FAIR_SITE_CLUB_ID } from '../lib/documentNotifyTemplates.js';

console.log('[Plantillas] Controlador v4.1465.0 — el estilo de «Feria · Documentación pendiente» (cabecera, firma, pie y botón) en todas las plantillas de la Feria.');

const ok = (res, data) => res.json({ ok: true, ...data });
const fail = (res, e, code = 500) => res.status(code).json({ error: e?.message || 'Error' });
const grantOf = async (req) => getUserGrant(req).catch(() => ({ isGlobal: true, districtIds: [], clubIds: [] }));
// La ruta declara `:templateId` (ver routes/content-activation.js). Se acepta
// también `req.params.id` por compatibilidad con llamadas internas/tests viejos.
const tid = (req) => req.params.templateId ?? req.params.id;

const EMAIL_BLOCKS = ['heading', 'text', 'image', 'button', 'columns', 'divider', 'spacer', 'social', 'video', 'html', 'table', 'menu', 'global'];
// Exportada para la prueba de paridad editor↔validador (v4.1170): todo tipo
// que el modelo `emailBlocks` puede renderizar debe ser aceptado al guardar.
export { EMAIL_BLOCKS };

function validateTemplateBody(channel, { design = {}, html = '', subject = '', preheader = '' } = {}) {
  if (channel === 'email') {
    const blocks = Array.isArray(design?.blocks) ? design.blocks : null;
    if (design && Object.keys(design).length && !blocks) {
      const e = new Error('El diseño debe traer bloques.');
      e.status = 400;
      throw e;
    }
    if (blocks) {
      if (blocks.length > DESIGN_BLOCKS_MAX) {
        const e = new Error(`Máximo ${DESIGN_BLOCKS_MAX} bloques.`);
        e.status = 400;
        throw e;
      }
      for (let bi = 0; bi < blocks.length; bi++) {
        const b = blocks[bi];
        if (!b || !EMAIL_BLOCKS.includes(b.type)) {
          const e = new Error(`Bloque ${bi + 1}: tipo no permitido.`);
          e.status = 400;
          throw e;
        }
        if (!b?.id) {
          const e = new Error(`Bloque ${bi + 1}: sin identificador.`);
          e.status = 400;
          throw e;
        }
      }
    }
    assertEmailDesign({ subject, preheader, html });
  } else {
    assertWhatsAppFields(typeof design === 'object' && design !== null ? design : {});
  }
  return true;
}

// El sitio de la sesión cuando la petición viene del Marketing por Correo de
// un sitio (`site: true` en el cuerpo) y quien la hace no es administrador de
// la plataforma. Lo que mande el navegador como sitio no cuenta.
async function siteScopeOf(req) {
  if (!(req.body?.site === true || req.body?.site === '1') || isPlatformAdmin(req.user)) return null;
  return (await resolveMarketingClubId(req).catch(() => null)) || null;
}

export const list = async (req, res) => {
  try {
    const grant = await grantOf(req);
    // Filtros: `?channel=email|whatsapp`, `?status=borrador|activa|inactiva|archivada`
    // (o `?all=1` para gestionar todo el ciclo de vida). Sin filtros, solo
    // activas: lo que se ofrece a campañas nuevas.
    const channel = ['email', 'whatsapp'].includes(req.query.channel) ? req.query.channel : null;
    const all = req.query.all === '1' || req.query.includeArchived === '1';
    const status = TEMPLATE_STATUS_IDS.includes(req.query.status) ? req.query.status : null;
    // `?site=1` (v4.1444.0): lo pide el Marketing por Correo de un sitio. Para
    // quien NO es administrador de la plataforma, sólo las plantillas PROPIAS
    // de su sitio —el sitio sale de la sesión, nunca del navegador—: las
    // globales de la plataforma y las del distrito no se ofrecen allí. Si el
    // sitio no tiene ninguna de correo, nace una neutra y editable.
    // El administrador de la plataforma y Rotary en Acción (sin `site=1`)
    // siguen viendo la biblioteca completa.
    if (req.query.site === '1' && !isPlatformAdmin(req.user)) {
      const clubId = await resolveMarketingClubId(req);
      if (!clubId) return res.json({ templates: [], siteScope: null });
      if (!channel || channel === 'email') {
        const club = await db.query(`SELECT name, logo, domain, district FROM "Club" WHERE id=$1 LIMIT 1`, [clubId]).catch(() => ({ rows: [] }));
        // El HTML de la copia se pinta con la identidad del SITIO (su logo en
        // la cabecera), igual que el editor del navegador al guardar.
        const c = club.rows[0] || {};
        const is4281 = String(c.district || '') === '4281' || String(c.name || '').includes('4281');
        const siteContext = {
          isMainPlatform: false,
          siteName: c.name || 'Organización',
          siteLogo: c.logo || null,
          domain: c.domain || (is4281 ? 'rotary4281.org' : null),
        };
        siteContext.publicUrl = siteContext.domain ? `https://${siteContext.domain}` : null;
        await ensureSiteStarterTemplate(clubId, {
          clubName: c.name || '',
          renderHtml: (d) => renderDesignToHtml(d, { siteContext }),
          fallbackDesign: createRotaryMasterDesign(),
        })
          .catch((e) => { console.warn('[templates] plantilla inicial del sitio:', e?.message); return false; });
        // Sitio de la Feria: las cuatro plantillas de las notificaciones de
        // documentación (v4.1464), aunque nadie haya abierto aún la herramienta.
        await ensureDocEmailTemplatesOnSite(clubId)
          .catch((e) => { console.warn('[templates] plantillas de documentación de la Feria:', e?.message); return false; });
        // …y el estilo de «Feria · Documentación pendiente» en todas (v4.1464).
        await syncFairTemplateStyle(clubId)
          .catch((e) => { console.warn('[templates] estilo de las plantillas de la Feria:', e?.message); return 0; });
      }
      const own = await listTemplates({ channel, statuses: status ? [status] : (all ? null : ['activa']), includeArchived: all, scope: clubId });
      return res.json({ templates: own, siteScope: clubId });
    }
    const rows = await listTemplates({
      channel,
      statuses: status ? [status] : (all ? null : ['activa']),
      includeArchived: all,
    });
    const visibles = rows.filter((t) => templateVisibleTo(t, grant));
    return res.json({ templates: visibles });
  } catch (e) { return fail(res, e); }
};

export const detail = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const t = await getTemplate(tid(req), req.query.version ?? null);
    if (!t) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateVisibleTo(t, grant)) return res.status(403).json({ error: 'Fuera de tus permisos.' });
    return res.json({ template: t });
  } catch (e) { return fail(res, e); }
};

export const versions = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const t = await getTemplate(tid(req));
    if (!t) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateVisibleTo(t, grant)) return res.status(403).json({ error: 'Fuera de tus permisos.' });
    return res.json({ versions: await getTemplateVersions(tid(req)) });
  } catch (e) { return fail(res, e); }
};

export const create = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const channel = req.body.channel === 'whatsapp' ? 'whatsapp' : 'email';
    let scope = String(req.body.scope || 'global');
    // Desde el Marketing por Correo de un sitio (v4.1444.0): la plantilla nace
    // en el sitio de la SESIÓN, el mismo que lista la pestaña (un
    // administrador de distrito tiene varios clubes en `grant.clubIds`).
    const siteScope = await siteScopeOf(req);
    if (siteScope) scope = siteScope;
    else if (scope === 'global' && !grant.isGlobal) {
      scope = grant.clubIds?.[0] || (grant.districtIds?.[0] ? `district:${grant.districtIds[0]}` : '');
      if (!scope) return res.status(403).json({ error: 'Tu rol no puede crear plantillas globales.' });
    }
    validateTemplateBody(channel, req.body);
    let body = req.body;
    // Sitio de la Feria (v4.1464): la plantilla nueva nace con su cabecera,
    // firma, pie y botón de «Mi Proyecto».
    if (channel === 'email' && scope === String(FAIR_SITE_CLUB_ID)) {
      const styled = await withFairStyle(scope, { design: body.design, html: body.html, name: body.name })
        .catch((e) => { console.warn('[templates] estilo de la Feria en una plantilla nueva:', e?.message); return null; });
      if (styled) body = { ...body, design: styled.design, html: styled.html };
    }
    const tpl = await createTemplate({ ...body, channel, scope, createdBy: req.user?.id || null });
    return res.status(201).json({ template: tpl });
  } catch (e) { return fail(res, e, e.status || 500); }
};

export const update = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const cur = await getTemplate(tid(req));
    if (!cur) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateWritableBy(cur, grant)) return res.status(403).json({ error: 'No tienes permiso para modificar esta plantilla.' });
    const channel = cur.channel;
    validateTemplateBody(channel, {
      design: req.body.design ?? cur.design,
      html: req.body.html ?? cur.html,
      subject: req.body.subject ?? cur.subject,
      preheader: req.body.preheader ?? cur.preheader,
    });
    // Nueva versión: las campañas que usan la anterior NO se tocan.
    const tpl = await updateTemplate(tid(req), { ...req.body, createdBy: req.user?.id || null });
    // Guardar la referencia de la Feria lleva su estilo a las demás (v4.1464).
    let styleApplied = 0;
    if (cur.channel === 'email' && cur.scope === String(FAIR_SITE_CLUB_ID)) {
      styleApplied = await syncFairTemplateStyle(cur.scope, { by: req.user?.id || 'system' })
        .catch((e) => { console.warn('[templates] estilo de las plantillas de la Feria:', e?.message); return 0; });
    }
    return ok(res, { template: tpl, styleApplied });
  } catch (e) { return fail(res, e, e.status || 500); }
};

export const duplicate = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const cur = await getTemplate(tid(req));
    if (!cur) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateVisibleTo(cur, grant)) return res.status(403).json({ error: 'Fuera de tus permisos.' });
    const siteScope = await siteScopeOf(req);
    const scope = siteScope || (grant.isGlobal ? (req.body.scope || cur.scope) : (grant.clubIds?.[0] || cur.scope));
    const tpl = await duplicateTemplate(tid(req), { createdBy: req.user?.id || null, scope });
    return res.status(201).json({ template: tpl });
  } catch (e) { return fail(res, e, e.status || 500); }
};

export const archive = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const cur = await getTemplate(tid(req));
    if (!cur) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateWritableBy(cur, grant)) return res.status(403).json({ error: 'No tienes permiso para modificar esta plantilla.' });
    const tpl = await archiveTemplate(tid(req), req.body?.archived !== false);
    return ok(res, { template: tpl });
  } catch (e) { return fail(res, e, e.status || 500); }
};

// POST /templates/:id/status — transiciones del ciclo de vida.
export const transition = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const cur = await getTemplate(tid(req));
    if (!cur) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateWritableBy(cur, grant)) return res.status(403).json({ error: 'No tienes permiso para modificar esta plantilla.' });
    const tpl = await setTemplateStatus(tid(req), String(req.body.status || ''));
    return ok(res, { template: tpl });
  } catch (e) { return fail(res, e, e.status || 500); }
};

export const remove = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const cur = await getTemplate(tid(req));
    if (!cur) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateWritableBy(cur, grant)) return res.status(403).json({ error: 'No tienes permiso para modificar esta plantilla.' });
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'Confirma la eliminación enviando { confirm: true }.' });
    await removeTemplate(tid(req));
    return ok(res, { deleted: true });
  } catch (e) { return fail(res, e, e.status || 500); }
};

export const setDefault = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const cur = await getTemplate(tid(req));
    if (!cur) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateWritableBy(cur, grant)) return res.status(403).json({ error: 'No tienes permiso para modificar esta plantilla.' });
    const tpl = await setDefaultTemplate(tid(req));
    return ok(res, { template: tpl });
  } catch (e) { return fail(res, e, e.status || 500); }
};

// GET /templates/:id/usage — campañas que usan esta plantilla + último uso.
// La asociación vive como snapshot en cada campaña (nunca como referencia
// viva), así que editar la plantilla no altera este listado retroactivamente.
export const usage = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const cur = await getTemplate(tid(req));
    if (!cur) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateVisibleTo(cur, grant)) return res.status(403).json({ error: 'Fuera de tus permisos.' });
    const id = String(tid(req));
    const { default: db } = await import('../lib/db.js');
    const { rows: activaciones } = await db.query(
      `SELECT id, name, status, "updatedAt",
              "contentDef"->'email'->>'templateVersion' AS "emailVersion",
              "contentDef"->'whatsapp'->>'templateVersion' AS "waVersion"
         FROM "ContentActivationCampaign"
        WHERE "contentDef"->'email'->>'templateId' = $1 OR "contentDef"->'whatsapp'->>'templateId' = $1
        ORDER BY "updatedAt" DESC LIMIT 100`,
      [id]
    ).catch(() => ({ rows: [] }));
    const { default: prisma } = await import('../lib/prisma.js');
    const emails = await prisma.emailCampaign.findMany({
      where: { design: { path: ['_template', 'id'], equals: id } },
      select: { id: true, name: true, status: true, sentAt: true, updatedAt: true, sentCount: true, openCount: true, clickCount: true },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    }).catch(() => []);
    const fechas = [
      ...activaciones.map((c) => c.updatedAt),
      ...emails.map((c) => c.sentAt || c.updatedAt),
    ].filter(Boolean).map((d) => new Date(d).getTime());
    return res.json({
      activationCampaigns: activaciones,
      emailCampaigns: emails,
      total: activaciones.length + emails.length,
      lastUsedAt: fechas.length ? new Date(Math.max(...fechas)).toISOString() : null,
    });
  } catch (e) { return fail(res, e); }
};

// GET /templates/:id/metrics — agregados de las campañas asociadas.
// Las métricas pertenecen a cada ejecución y sobreviven a ediciones futuras.
export const metrics = async (req, res) => {
  try {
    const grant = await grantOf(req);
    const cur = await getTemplate(tid(req));
    if (!cur) return res.status(404).json({ error: 'Plantilla no encontrada' });
    if (!templateVisibleTo(cur, grant)) return res.status(403).json({ error: 'Fuera de tus permisos.' });
    const id = String(tid(req));
    const { default: db } = await import('../lib/db.js');
    const { default: prisma } = await import('../lib/prisma.js');
    const emails = await prisma.emailCampaign.findMany({
      where: { design: { path: ['_template', 'id'], equals: id } },
      select: { id: true, name: true, status: true, sentCount: true, openCount: true, clickCount: true },
    }).catch(() => []);
    const sum = (k) => emails.reduce((a, c) => a + (Number(c[k]) || 0), 0);
    const sent = sum('sentCount');
    const { rows: act } = await db.query(
      `SELECT COUNT(DISTINCT e.id)::int AS ejecuciones,
              COUNT(n.id)::int AS inscripciones
         FROM "ContentActivationExecution" e
         LEFT JOIN "ContentActivationEnrollment" n ON n."executionId" = e.id
         JOIN "ContentActivationCampaign" c ON c.id = e."campaignId"
        WHERE c."contentDef"->'email'->>'templateId' = $1 OR c."contentDef"->'whatsapp'->>'templateId' = $1`,
      [id]
    ).catch(() => ({ rows: [{}] }));
    return res.json({
      email: {
        campanas: emails.length, enviados: sent,
        aperturas: sum('openCount'), clics: sum('clickCount'),
        tasaApertura: sent ? +(100 * sum('openCount') / sent).toFixed(1) : 0,
        tasaClic: sent ? +(100 * sum('clickCount') / sent).toFixed(1) : 0,
        porCampana: emails,
      },
      activacion: {
        ejecuciones: Number(act[0]?.ejecuciones) || 0,
        inscripciones: Number(act[0]?.inscripciones) || 0,
      },
    });
  } catch (e) { return fail(res, e); }
};

export default { list, detail, versions, create, update, duplicate, archive, transition, remove, setDefault, usage, metrics };


// ── Recortar los espacios vacíos de un logo (v4.1449.0; reparado v4.1450.0) ─
// POST /content-activation/templates/trim-logo  { url }
// Un logo del bucket propio se lee directo de S3; uno de otro sitio web se
// descarga con la guarda contra SSRF de «Importar comprobante desde URL». La
// copia recortada se sube SIN ACL (el bucket no admite ACL: ésa era la falla
// de v4.1449) y queda en la Biblioteca del sitio de la SESIÓN, en la misma
// carpeta que el original cuando éste es del mismo sitio. El original no se toca.
const LOGO_TRIM_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const trimLogo = async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    if (!url) return res.status(400).json({ error: 'Falta la dirección del logo.' });
    const clubId = isPlatformAdmin(req.user) ? (req.user?.clubId || null) : await resolveMarketingClubId(req).catch(() => null);
    if (!clubId && !isPlatformAdmin(req.user)) return res.status(403).json({ error: 'No se pudo identificar tu sitio.' });

    let buffer; let baseName = 'logo'; let folderId = null;
    const own = ownS3KeyOf(url);
    if (own) {
      try { buffer = await readS3Object(own.bucket, own.key, LOGO_TRIM_MAX_BYTES); }
      catch (e) { return res.status(e?.status || 422).json({ error: e?.status ? e.message : 'No se encontró el logo en el almacenamiento. Elígelo de nuevo desde la Biblioteca.', details: e?.name || e?.message }); }
      baseName = own.key.split('/').pop() || 'logo';
      try {
        const { rows } = await db.query('SELECT "clubId", "folderId", filename FROM "Media" WHERE "s3Key" = $1 OR url = $2 LIMIT 1', [own.key, url]);
        if (rows[0]) { baseName = rows[0].filename || baseName; if (rows[0].clubId && rows[0].clubId === clubId) folderId = rows[0].folderId || null; }
      } catch { /* sin carpeta: la copia va a la raíz */ }
    } else {
      const got = await fetchReceiptFromUrl(url, { maxBytes: LOGO_TRIM_MAX_BYTES });
      if (!got.ok) return res.status(422).json({ error: got.error || 'No se pudo descargar el logo.', code: got.code });
      buffer = got.buffer;
      try { baseName = new URL(url).pathname.split('/').pop() || 'logo'; } catch { /* nombre por defecto */ }
    }
    if (!LOGO_TRIM_IMAGE_MIME.has(imageMimeOf(buffer))) {
      return res.status(415).json({ error: 'El recorte funciona con logos PNG, JPG o WebP. Sube el logo en uno de esos formatos.' });
    }
    const r = await trimLogoBuffer(buffer);
    if (!r.changed) return res.json({ ok: true, changed: false, url, before: r.before, after: r.after });
    const stored = await storeTrimmedCopy({ db, buffer: r.buffer, clubId, baseName, folderId });
    return res.json({ ok: true, changed: true, url: stored.url, mediaId: stored.media?.id || null, before: r.before, after: r.after });
  } catch (e) {
    console.error('[Plantillas] trim-logo:', e?.name, e?.message);
    return res.status(e?.status || 500).json({ error: e?.status ? e.message : 'No se pudo recortar el logo.', details: e?.name || e?.message });
  }
};
