// Biblioteca de plantillas de mensajes (v4.1166)
//
// Separa PLANTILLA de CAMPAÑA: la plantilla define diseño/contenido; la
// campaña COPIA una versión concreta al usarla (snapshot en su `contentDef`)
// y guarda `templateId/templateVersion` como referencia. Editar una plantilla
// NUNCA reescribe campañas: solo crea una versión nueva que cada campaña
// adopta explícitamente ("actualizar a la última").
//
// Tablas runtime (patrón idempotente del módulo, sin Prisma):
//   ContentActivationTemplate(id, scope, name, channel, design, html, subject,
//     preheader, isDefault, status, version, createdBy, createdAt, updatedAt)
//   ContentActivationTemplateVersion(id, templateId, version, design, html,
//     subject, preheader, note, createdBy, createdAt) — inmutable.
import db from './db.js';
import { nid } from './contentActivationStore.js';
import { sanitizeEmailHtml, EMAIL_HTML_MAX } from './contentActivationMail.js';
import { defaultContentDef } from './contentActivationSpec.js';

export async function ensureTemplateSchema() {
  await db.query(`CREATE TABLE IF NOT EXISTS "ContentActivationTemplate"(
    id TEXT PRIMARY KEY, scope TEXT DEFAULT 'global', name TEXT NOT NULL,
    channel TEXT DEFAULT 'email', design JSONB DEFAULT '{}', html TEXT DEFAULT '',
    subject TEXT DEFAULT '', preheader TEXT DEFAULT '',
    "isDefault" BOOLEAN DEFAULT FALSE, status TEXT DEFAULT 'activa',
    version INT DEFAULT 1, "createdBy" TEXT,
    "createdAt" TIMESTAMPTZ DEFAULT NOW(), "updatedAt" TIMESTAMPTZ DEFAULT NOW()
  )`).catch(() => {});
  await db.query(`CREATE TABLE IF NOT EXISTS "ContentActivationTemplateVersion"(
    id TEXT PRIMARY KEY, "templateId" TEXT NOT NULL, version INT NOT NULL,
    design JSONB DEFAULT '{}', html TEXT DEFAULT '',
    subject TEXT DEFAULT '', preheader TEXT DEFAULT '',
    note TEXT DEFAULT '', "createdBy" TEXT,
    "createdAt" TIMESTAMPTZ DEFAULT NOW()
  )`).catch(() => {});
}

const row = (r) => {
  if (!r) return null;
  const J = (v) => (typeof v === 'string' ? JSON.parse(v) : (v || {}));
  return { ...r, design: J(r.design) };
};

const scopeOf = (tpl) => String(tpl?.scope || 'global');

/** ¿Esta sesión alcanza esta plantilla? Global: solo operador; propia: su sitio. */
export function templateVisibleTo(tpl, { isGlobal = false, clubIds = [], districtIds = [] } = {}) {
  if (!tpl) return false;
  if (scopeOf(tpl) === 'global') return true; // ver: todas las globales se ofrecen
  if (isGlobal) return true;
  const s = scopeOf(tpl);
  if (s.startsWith('district:')) return (districtIds || []).includes(s.slice(9));
  return (clubIds || []).includes(s);
}

/** ¿Puede escribirla? Las globales, solo el operador; las propias, su sitio. */
export function templateWritableBy(tpl, grant = {}) {
  if (!tpl) return false;
  if (scopeOf(tpl) === 'global') return !!grant.isGlobal;
  if (grant.isGlobal) return true;
  const s = scopeOf(tpl);
  if (s.startsWith('district:')) return (grant.districtIds || []).includes(s.slice(9));
  return (grant.clubIds || []).includes(s);
}

export async function listTemplates({ scope = null, channel = null, statuses = ['activa'], includeArchived = false } = {}) {
  await ensureTemplateSchema();
  await seedDefaults().catch(() => {});
  const params = [];
  const conds = [];
  // Por defecto solo activas (lo que se ofrece a campañas nuevas). El gestor
  // (`?all=1`) pide todo el ciclo de vida para administrar borradores e inactivas.
  let statusList = Array.isArray(statuses) ? statuses.filter(Boolean) : null;
  if (!statusList && !includeArchived) statusList = ['activa'];
  if (statusList) {
    params.push(statusList.map(String));
    conds.push(`status = ANY($${params.length})`);
  } else if (!includeArchived) {
    conds.push(`status='activa'`);
  }
  if (channel && ['email', 'whatsapp'].includes(String(channel))) {
    params.push(String(channel)); conds.push(`channel=$${params.length}`);
  }
  if (scope) { params.push(String(scope)); conds.push(`scope=$${params.length}`); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { rows } = await db.query(
    `SELECT id, scope, name, channel, subject, preheader, "isDefault", status, version, "createdBy", "createdAt", "updatedAt",
      (SELECT COUNT(*)::int FROM "ContentActivationTemplateVersion" v WHERE v."templateId"=t.id) AS versions
     FROM "ContentActivationTemplate" t ${where} ORDER BY "isDefault" DESC, "updatedAt" DESC LIMIT 100`, params);
  return rows;
}

export async function getTemplate(id, version = null) {
  await ensureTemplateSchema();
  const { rows } = await db.query(`SELECT * FROM "ContentActivationTemplate" WHERE id=$1`, [id]);
  const tpl = row(rows[0]);
  if (!tpl) return null;
  if (version != null && Number(version) !== Number(tpl.version)) {
    const { rows: vs } = await db.query(
      `SELECT * FROM "ContentActivationTemplateVersion" WHERE "templateId"=$1 AND version=$2`, [id, Number(version)]);
    if (!vs[0]) return { ...tpl, versionMissing: true };
    const v = row(vs[0]);
    return { ...tpl, design: v.design, html: v.html, subject: v.subject, preheader: v.preheader, version: v.version, pinned: true };
  }
  return tpl;
}

export async function getTemplateVersions(id) {
  await ensureTemplateSchema();
  const { rows } = await db.query(
    `SELECT id, version, subject, note, "createdBy", "createdAt", LENGTH(html) AS "htmlBytes" FROM "ContentActivationTemplateVersion" WHERE "templateId"=$1 ORDER BY version DESC`, [id]);
  return rows;
}

async function saveVersionRow(tpl, note = '', createdBy = null) {
  await db.query(
    `INSERT INTO "ContentActivationTemplateVersion"(id,"templateId",version,design,html,subject,preheader,note,"createdBy")
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [nid('tv_'), tpl.id, tpl.version, JSON.stringify(tpl.design || {}), tpl.html || '',
      tpl.subject || '', tpl.preheader || '', String(note || '').slice(0, 300), createdBy]);
}

const cleanHtml = (html) => {
  const s = sanitizeEmailHtml(html);
  if (Buffer.byteLength(s, 'utf8') > EMAIL_HTML_MAX) {
    const e = new Error(`El diseño supera los ${Math.round(EMAIL_HTML_MAX / 1024)} KB.`);
    e.status = 400;
    throw e;
  }
  return s;
};

export async function createTemplate({ scope = 'global', name, channel = 'email', design = {}, html = '', subject = '', preheader = '', createdBy = null }) {
  await ensureTemplateSchema();
  if (!String(name || '').trim()) { const e = new Error('El nombre de la plantilla es obligatorio.'); e.status = 400; throw e; }
  if (!['email', 'whatsapp'].includes(channel)) { const e = new Error('Canal inválido.'); e.status = 400; throw e; }
  const id = nid('ct_');
  const safeScope = String(scope || 'global');
  await db.query(
    `INSERT INTO "ContentActivationTemplate"(id,scope,name,channel,design,html,subject,preheader,"isDefault",status,version,"createdBy")
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,FALSE,'borrador',1,$9)`,
    [id, safeScope, String(name).slice(0, 160), channel, JSON.stringify(design || {}), channel === 'email' ? cleanHtml(html) : String(html || '').slice(0, 8000),
      String(subject || '').slice(0, 200), String(preheader || '').slice(0, 300), createdBy]);
  const tpl = await getTemplate(id);
  await saveVersionRow(tpl, 'Versión inicial', createdBy);
  return tpl;
}

export async function updateTemplate(id, { design, html, subject, preheader, name, note = '', createdBy = null }) {
  const cur = await getTemplate(id);
  if (!cur) { const e = new Error('Plantilla no encontrada.'); e.status = 404; throw e; }
  if (!['borrador', 'activa'].includes(cur.status)) { const e = new Error('Solo se editan plantillas en borrador o activas.'); e.status = 400; throw e; }
  const next = Number(cur.version) + 1;
  const htmlFinal = cur.channel === 'email' ? cleanHtml(html ?? cur.html) : String(html ?? cur.html ?? '').slice(0, 8000);
  await db.query(
    `UPDATE "ContentActivationTemplate" SET design=$2,html=$3,subject=$4,preheader=$5,name=$6,version=$7,"updatedAt"=NOW() WHERE id=$1`,
    [id, JSON.stringify(design ?? cur.design ?? {}), htmlFinal,
      subject !== undefined ? String(subject).slice(0, 200) : cur.subject,
      preheader !== undefined ? String(preheader).slice(0, 300) : cur.preheader,
      name !== undefined ? String(name).slice(0, 160) : cur.name, next]);
  const tpl = await getTemplate(id);
  await saveVersionRow(tpl, note || `Versión ${next}`, createdBy);
  // Las campañas NO se tocan: adoptan la nueva versión solo con "actualizar".
  return tpl;
}

export async function duplicateTemplate(id, { createdBy = null, scope = null } = {}) {
  const cur = await getTemplate(id);
  if (!cur) { const e = new Error('Plantilla no encontrada.'); e.status = 404; throw e; }
  const base = String(cur.name || 'Plantilla').replace(/\s\(copia(?:\s\d+)?\)$/, '');
  return createTemplate({
    scope: scope || cur.scope, name: `${base} (copia)`, channel: cur.channel,
    design: cur.design, html: cur.html, subject: cur.subject, preheader: cur.preheader, createdBy,
  });
}

export async function archiveTemplate(id, archived = true) {
  await ensureTemplateSchema();
  await db.query(`UPDATE "ContentActivationTemplate" SET status=$2,"updatedAt"=NOW() WHERE id=$1`, [id, archived ? 'archivada' : 'activa']);
  return getTemplate(id);
}

// ─── Ciclo de vida (v4.1167) ────────────────────────────────────────────
// borrador → activa ⇄ inactiva, archivada desde cualquiera (menos borrador,
// que se elimina directo). Archivada solo vuelve a activa.
// La predeterminada exige estar activa.
export const TEMPLATE_STATUS_FLOW = {
  borrador: ['activa', 'archivada'],
  activa: ['inactiva', 'archivada'],
  inactiva: ['activa', 'archivada'],
  archivada: ['activa'],
};
export const TEMPLATE_STATUS_IDS = Object.keys(TEMPLATE_STATUS_FLOW);

export const canTransitionTemplate = (from, to) =>
  Array.isArray(TEMPLATE_STATUS_FLOW[from]) && TEMPLATE_STATUS_FLOW[from].includes(to);

export async function setTemplateStatus(id, to) {
  const cur = await getTemplate(id);
  if (!cur) {
    const e = new Error('Plantilla no encontrada.');
    e.status = 404;
    throw e;
  }
  if (cur.status === to) return cur;
  if (!canTransitionTemplate(cur.status, to)) {
    const e = new Error(`Transición ${cur.status} → ${to} no permitida.`);
    e.status = 400;
    throw e;
  }
  await db.query(`UPDATE "ContentActivationTemplate" SET status=$2,"updatedAt"=NOW() WHERE id=$1`, [id, to]);
  return getTemplate(id);
}

export async function removeTemplate(id) {
  const cur = await getTemplate(id);
  if (!cur) { const e = new Error('Plantilla no encontrada.'); e.status = 404; throw e; }
  if (cur.status !== 'archivada') { const e = new Error('Archiva la plantilla antes de eliminarla.'); e.status = 400; throw e; }
  if (cur.isDefault) { const e = new Error('La plantilla predeterminada no se elimina: elige otra como predeterminada primero.'); e.status = 400; throw e; }
  await db.query(`DELETE FROM "ContentActivationTemplateVersion" WHERE "templateId"=$1`, [id]);
  await db.query(`DELETE FROM "ContentActivationTemplate" WHERE id=$1`, [id]);
  return true;
}

export async function setDefaultTemplate(id) {
  const cur = await getTemplate(id);
  if (!cur) { const e = new Error('Plantilla no encontrada.'); e.status = 404; throw e; }
  if (cur.status !== 'activa') { const e = new Error('Solo una plantilla activa puede ser predeterminada.'); e.status = 400; throw e; }
  await db.query(`UPDATE "ContentActivationTemplate" SET "isDefault"=FALSE WHERE channel=$1 AND scope=$2`, [cur.channel, cur.scope]);
  await db.query(`UPDATE "ContentActivationTemplate" SET "isDefault"=TRUE WHERE id=$1`, [id]);
  return getTemplate(id);
}

// ─── Plantillas del flujo Rotary en Acción (v4.1169) ───────────────────────
// Los pasos del flujo (invitacion/recordatorio/segundo_recordatorio/
// ultimo_llamado) referencian estas plantillas por `templateId` en
// `flowDef`. Se siembran UNA vez (por scope+canal+nombre: nunca duplican)
// y quedan administrables desde Email Marketing > Plantillas. NO son
// predeterminadas ni sustituyen a la institucional: son las 4 piezas del
// flujo, cada una con asunto y cuerpo propios.
const RA_FLOW_TEMPLATES = [
  {
    key: 'invitacion', name: 'Rotary en Acción — Invitación',
    subject: 'Comparte lo que está haciendo tu club en Rotary en Acción',
    preheader: 'Cuéntanos los proyectos y actividades de tu club para visibilizarlos.',
    heading: 'Lo que hace tu club merece ser compartido',
    intro: 'Hola {{contact.first_name|Amigo}},',
    body: `Queremos conocer y visibilizar las acciones que {{club.name}} está desarrollando y el impacto que está generando en su comunidad.\n\nComparte a través de Rotary en Acción los proyectos, actividades, jornadas, eventos, historias de servicio, respuestas humanitarias, campañas, alianzas, reconocimientos y actividades juveniles desarrolladas por tu club.`,
  },
  {
    key: 'recordatorio', name: 'Rotary en Acción — Recordatorio',
    subject: 'Recordatorio: tu club aún puede compartir su actividad',
    preheader: 'Solo toma unos minutos visibilizar el impacto de tu club.',
    heading: 'Tu club aún está a tiempo de participar',
    intro: 'Hola {{contact.first_name|Amigo}},',
    body: `Te recordamos que {{club.name}} puede compartir sus proyectos y actividades en Rotary en Acción.\n\nSi ya tienes material listo (fotos, fechas, resultados), envíalo hoy mismo y lo visibilizaremos en los canales del distrito.`,
  },
  {
    key: 'segundo_recordatorio', name: 'Rotary en Acción — Segundo recordatorio',
    subject: 'Segundo recordatorio: no dejes por fuera a tu club',
    preheader: 'Quedan pocos días en este ciclo para compartir tu actividad.',
    heading: 'No dejes por fuera las acciones de tu club',
    intro: 'Hola {{contact.first_name|Amigo}},',
    body: `Este es el segundo recordatorio del ciclo para {{club.name}}.\n\nCada historia de servicio cuenta: comparte aunque sea una sola actividad reciente y ayúdanos a mostrar el impacto rotario en la comunidad.`,
  },
  {
    key: 'ultimo_llamado', name: 'Rotary en Acción — Último llamado',
    subject: 'Último llamado del ciclo: comparte hoy tu actividad',
    preheader: 'Cierra el ciclo compartiendo al menos una actividad de tu club.',
    heading: 'Último llamado: el ciclo cierra pronto',
    intro: 'Hola {{contact.first_name|Amigo}},',
    body: `El ciclo actual está por cerrar y {{club.name}} aún no comparte su actividad.\n\nTómate unos minutos hoy: envía tu proyecto, jornada o evento y cerremos el ciclo con tu club participando.`,
  },
];

function raFlowDesign(t) {
  return {
    version: 1,
    settings: { bg: '#EEF1F5', contentBg: '#FFFFFF', font: 'Arial, Helvetica, sans-serif', textColor: '#333333', linkColor: '#0c3c7c', width: 600 },
    blocks: [
      { id: `ra-${t.key}-h`, type: 'heading', text: t.heading, level: 2, align: 'center', color: '#0c3c7c' },
      { id: `ra-${t.key}-intro`, type: 'text', text: t.intro, align: 'left', color: '#333333', size: 15 },
      ...String(t.body).split(/\n{2,}/).map((p, i) => ({ id: `ra-${t.key}-p${i}`, type: 'text', text: p.trim(), align: 'left', color: '#333333', size: 15 })),
      { id: `ra-${t.key}-cta`, type: 'button', text: 'Compartir una actividad →', href: '{{form_url}}', bg: '#0c3c7c', color: '#ffffff', align: 'center', radius: 8 },
      { id: `ra-${t.key}-div`, type: 'divider', color: '#e5e7eb', thickness: 1 },
      { id: `ra-${t.key}-cierre`, type: 'text', text: 'Rotary en Acción · {{district.name}}', align: 'center', color: '#6b7280', size: 13 },
    ],
  };
}

/** Siembra las 4 del flujo si faltan (idempotente; nunca duplica). */
export async function seedFlowTemplates() {
  await ensureTemplateSchema();
  let created = 0;
  for (const t of RA_FLOW_TEMPLATES) {
    const { rows } = await db.query(
      `SELECT id FROM "ContentActivationTemplate" WHERE scope='global' AND channel='email' AND name=$1 LIMIT 1`, [t.name]);
    if (rows[0]) continue;
    const tpl = await createTemplate({
      scope: 'global', name: t.name, channel: 'email',
      design: raFlowDesign(t), html: '', subject: t.subject, preheader: t.preheader, createdBy: 'system',
    });
    if (tpl.status !== 'activa') await setTemplateStatus(tpl.id, 'activa').catch(() => {});
    created++;
  }
  return created;
}

/** Mapa clave de paso → plantilla global (para vincular el flujo por defecto). */
export async function flowTemplateMap() {
  await seedFlowTemplates().catch(() => 0);
  const { rows } = await db.query(
    `SELECT id, name, version FROM "ContentActivationTemplate" WHERE scope='global' AND channel='email' AND status='activa'`);
  const byKey = {};
  for (const t of RA_FLOW_TEMPLATES) {
    const row = rows.find((r) => r.name === t.name);
    if (row) byKey[t.key] = { templateId: row.id, templateVersion: row.version };
  }
  return byKey;
}
// ─── Predeterminadas del sistema ─────────────────────────────────────────
// Primera visita sin plantillas: nacen "Rotary en Acción · Institucional" en
// ambos canales, editables como cualquier otra. Las 4 del flujo se siembran
// aparte (seedFlowTemplates) para no duplicar en instalaciones existentes.
function seedEmailDesign() {
  const d = defaultContentDef();
  const paras = String(d.email.bodyText || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return {
    version: 1,
    settings: { bg: '#EEF1F5', contentBg: '#FFFFFF', font: 'Arial, Helvetica, sans-serif', textColor: '#333333', linkColor: '#0c3c7c', width: 600 },
    blocks: [
      { id: 'seed-h1', type: 'heading', text: 'Lo que hace tu club merece ser compartido', level: 2, align: 'center', color: '#0c3c7c' },
      ...paras.map((p, i) => ({ id: `seed-p${i}`, type: 'text', text: p, align: 'left', color: '#333333', size: 15 })),
      { id: 'seed-cta', type: 'button', text: d.email.ctaText || 'Compartir una actividad →', href: '{{form_url}}', bg: '#0c3c7c', color: '#ffffff', align: 'center', radius: 8 },
      { id: 'seed-div', type: 'divider', color: '#e5e7eb', thickness: 1 },
      { id: 'seed-cierre', type: 'text', text: 'Te tomará solo unos minutos. Puedes regresar cada vez que tu club tenga una nueva actividad para compartir.', align: 'center', color: '#6b7280', size: 13 },
    ],
  };
}

export async function seedDefaults() {
  await ensureTemplateSchema();
  const { rows: pre } = await db.query(`SELECT COUNT(*)::int AS n FROM "ContentActivationTemplate"`);
  const fresh = (pre[0]?.n || 0) === 0;
  // Las 4 del flujo existen también en instalaciones previas (idempotente).
  await seedFlowTemplates().catch(() => 0);
  if (!fresh) return false;
  const { rows } = await db.query(`SELECT COUNT(*)::int AS n FROM "ContentActivationTemplate" WHERE name='Rotary en Acción · Institucional'`);
  if ((rows[0]?.n || 0) > 0) return false;
  const d = defaultContentDef();
  const email = await createTemplate({
    scope: 'global', name: 'Rotary en Acción · Institucional', channel: 'email',
    design: seedEmailDesign(), html: '', subject: d.email.subject, preheader: d.email.preheader, createdBy: 'system',
  });
  if (email.status !== 'activa') await setTemplateStatus(email.id, 'activa');
  await db.query(`UPDATE "ContentActivationTemplate" SET "isDefault"=TRUE WHERE id=$1`, [email.id]);
  const wa = await createTemplate({
    scope: 'global', name: 'Rotary en Acción · Institucional', channel: 'whatsapp',
    design: { headerType: 'none', headerText: '', body: d.whatsapp.body, footer: '', buttons: [] },
    html: '', subject: '', preheader: '', createdBy: 'system',
  });
  if ((await getTemplate(wa.id))?.status !== 'activa') await setTemplateStatus(wa.id, 'activa');
  await db.query(`UPDATE "ContentActivationTemplate" SET "isDefault"=TRUE WHERE id=$1`, [wa.id]);
  return true;
}

// ─── Plantilla inicial de un SITIO (v4.1444.0) ─────────────────────────────
// En el Marketing por Correo de un sitio, la pestaña «Plantillas» muestra sólo
// las plantillas PROPIAS del sitio (las globales de la plataforma y las del
// distrito no se ofrecen allí). Para que no quede vacía, un sitio sin ninguna
// plantilla de correo propia recibe UNA plantilla neutra, activa y editable,
// que el club renombra y personaliza (p. ej. para los envíos masivos de su
// evento). Id determinista por sitio + ON CONFLICT: dos pestañas abiertas a la
// vez no crean dos. Si el club borra todas las suyas, vuelve a nacer una.
export const siteStarterTemplateId = (clubId) => `ct_site_${String(clubId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)}`;

export function siteStarterDesign(clubName = '') {
  const club = String(clubName || '').trim() || 'nuestro club';
  return {
    version: 1,
    settings: { bg: '#EEF1F5', contentBg: '#FFFFFF', font: 'Arial, Helvetica, sans-serif', textColor: '#333333', linkColor: '#0c3c7c', width: 600 },
    blocks: [
      { id: 'site-h1', type: 'heading', text: 'Título del correo', level: 2, align: 'center', color: '#0c3c7c' },
      { id: 'site-p1', type: 'text', text: 'Hola,', align: 'left', color: '#333333', size: 15 },
      { id: 'site-p2', type: 'text', text: `Escribe aquí el mensaje de ${club}: qué ocurre, cuándo y dónde, y por qué vale la pena participar.`, align: 'left', color: '#333333', size: 15 },
      { id: 'site-cta', type: 'button', text: 'Más información', href: 'https://', bg: '#0c3c7c', color: '#ffffff', align: 'center', radius: 8 },
      { id: 'site-div', type: 'divider', color: '#e5e7eb', thickness: 1 },
      { id: 'site-cierre', type: 'text', text: `Gracias por acompañar a ${club}.`, align: 'center', color: '#6b7280', size: 13 },
    ],
  };
}

// La plantilla inicial es una COPIA de la «Plantilla Maestra Institucional ·
// Rotary en Acción» tal como está hoy en la biblioteca (cabecera con el logo
// del sitio, firma, pie y bloques globales configurados), para adaptarla al
// contexto del club sin partir de cero (v4.1445.0). La maestra no se toca: el
// club edita SU copia. Sin la maestra en la base, el diseño de respaldo que
// pase el llamador (`fallbackDesign`) y, en último caso, el neutro.
export const SITE_STARTER_SOURCE_ID = 'tpl-rotary-en-accion-master';
const STARTER_NAME = 'Plantilla del club · envíos masivos';

// La copia del club nace con TODOS sus bloques editables (v4.1446.0): en la
// maestra los bloques globales vienen «protegidos» para que nadie los cambie
// por accidente en la biblioteca central, pero en la copia del sitio el club
// tiene que poder cambiar el logo, la firma, el pie y todo lo demás.
export function unlockDesign(design) {
  if (!design || !Array.isArray(design.blocks)) return design;
  return { ...design, blocks: design.blocks.map((b) => ({ ...b, isProtected: false, isLocked: false })) };
}
const hasLockedBlocks = (design) => Array.isArray(design?.blocks) && design.blocks.some((b) => b?.isProtected || b?.isLocked);

async function starterSource(fallbackDesign, clubName) {
  const { rows } = await db.query(
    `SELECT design, subject, preheader FROM "ContentActivationTemplate" WHERE id=$1 AND channel='email' LIMIT 1`,
    [SITE_STARTER_SOURCE_ID]).catch(() => ({ rows: [] }));
  const src = row(rows[0]);
  const ok = (d) => d && Array.isArray(d.blocks) && d.blocks.length > 0;
  if (src && ok(src.design)) return { design: src.design, subject: src.subject || '', preheader: src.preheader || '' };
  if (ok(fallbackDesign)) return { design: fallbackDesign, subject: '', preheader: '' };
  return { design: siteStarterDesign(clubName), subject: '', preheader: '' };
}

/**
 * Garantiza al menos una plantilla de correo propia del sitio. Devuelve true si
 * la creó o la actualizó. La plantilla neutra que v4.1444.0 creó y nadie editó
 * (versión 1, su primer bloque `site-h1`) se reemplaza UNA vez por la copia de
 * la maestra; una plantilla ya editada por el club nunca se toca.
 */
export async function ensureSiteStarterTemplate(clubId, { clubName = '', renderHtml = null, fallbackDesign = null } = {}) {
  if (!clubId) return false;
  await ensureTemplateSchema();
  const id = siteStarterTemplateId(clubId);
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS n,
            COUNT(*) FILTER (WHERE id=$2 AND version=1 AND design->'blocks'->0->>'id'='site-h1')::int AS legacy
       FROM "ContentActivationTemplate" WHERE scope=$1 AND channel='email'`, [String(clubId), id]);
  const total = rows[0]?.n || 0;
  const legacy = (rows[0]?.legacy || 0) > 0;
  if (total > 0 && !legacy) {
    // La copia de v4.1445.0 nació con los bloques globales protegidos: se
    // desbloquean una vez mientras siga en su versión 1 (sólo cambian las
    // marcas de protección; el contenido no se toca).
    const cur = await getTemplate(id).catch(() => null);
    if (cur && Number(cur.version) === 1 && hasLockedBlocks(cur.design)) {
      const open = unlockDesign(cur.design);
      await db.query(`UPDATE "ContentActivationTemplate" SET design=$2, "updatedAt"=NOW() WHERE id=$1 AND version=1`, [id, JSON.stringify(open)]);
      await db.query(`UPDATE "ContentActivationTemplateVersion" SET design=$2 WHERE "templateId"=$1 AND version=1`, [id, JSON.stringify(open)]);
      return true;
    }
    return false;
  }

  const src = await starterSource(fallbackDesign, clubName);
  const design = unlockDesign(JSON.parse(JSON.stringify(src.design)));
  let html = '';
  try { html = typeof renderHtml === 'function' ? String(renderHtml(design) || '') : ''; } catch { html = ''; }
  const club = String(clubName || '').trim();
  const subject = (src.subject || (club ? `Novedades de ${club}` : 'Novedades del club')).slice(0, 200);
  const preheader = (src.preheader || 'Personaliza este texto de vista previa.').slice(0, 300);

  if (legacy) {
    // Sólo si sigue intacta: la condición va en el mismo UPDATE (sin carrera
    // con una edición que llegue a la vez).
    const up = await db.query(
      `UPDATE "ContentActivationTemplate" SET design=$2, html=$3, subject=$4, preheader=$5, "updatedAt"=NOW()
        WHERE id=$1 AND version=1 AND design->'blocks'->0->>'id'='site-h1' RETURNING id`,
      [id, JSON.stringify(design), cleanHtml(html), subject, preheader]);
    if (!up.rows[0]) return false;
    await db.query(
      `UPDATE "ContentActivationTemplateVersion" SET design=$2, html=$3, subject=$4, preheader=$5, note=$6
        WHERE "templateId"=$1 AND version=1`,
      [id, JSON.stringify(design), cleanHtml(html), subject, preheader, 'Copia de la Plantilla Maestra Institucional']);
    return true;
  }

  const ins = await db.query(
    `INSERT INTO "ContentActivationTemplate"(id,scope,name,channel,design,html,subject,preheader,"isDefault",status,version,"createdBy")
     VALUES($1,$2,$3,'email',$4,$5,$6,$7,FALSE,'activa',1,'system') ON CONFLICT (id) DO NOTHING RETURNING id`,
    [id, String(clubId), STARTER_NAME, JSON.stringify(design), cleanHtml(html), subject, preheader]);
  if (!ins.rows[0]) return false;
  const tpl = await getTemplate(id);
  await saveVersionRow(tpl, 'Copia de la Plantilla Maestra Institucional', 'system');
  return true;
}

export default {
  ensureTemplateSchema, templateVisibleTo, templateWritableBy,
  listTemplates, getTemplate, getTemplateVersions,
  createTemplate, updateTemplate, duplicateTemplate,
  archiveTemplate, setTemplateStatus, canTransitionTemplate, TEMPLATE_STATUS_IDS,
  removeTemplate, setDefaultTemplate, seedDefaults, seedFlowTemplates, flowTemplateMap,
  ensureSiteStarterTemplate, siteStarterDesign, siteStarterTemplateId, unlockDesign,
};
