// ════════════════════════════════════════════════════════════════════════════
// Controlador del Directorio Distrital de Clubes
// Rotary, Rotaract e Interact — Rotary Distrito 4281 & Multidistrito
// ════════════════════════════════════════════════════════════════════════════

import { randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../lib/db.js';
import {
  ensureDistrictClubDirectorySchema,
  slugifyClub,
  calculateProfileCompletion,
  calculateIGI
} from '../lib/ensureDistrictClubDirectorySchema.js';
import { CLUBS_4281, CLUBS_BY_DISTRICT_NUMBER, districtNumberOf } from '../lib/rotaryClubs.js';
import { norm, clubDisplayName } from '../lib/publicClubs.js';
import { catalogForForms, ensureClubCatalogSchema } from '../lib/clubCatalog.js';
// v4.1306 — los archivos del formulario (logo, portada, galería) tienen dueño,
// se vinculan al enviar y se publican al aprobar. Ver clubMediaStore.js.
import { bindToSubmission, publishMediaInPayload } from '../lib/clubMediaStore.js';
import { stripSecrets } from '../lib/clubMediaSpec.js';
// v4.1336 — El año de fundación y los socios llegan como TEXTO LIBRE: nunca
// `Number(texto)` (daba NaN y la columna INT rechazaba la aprobación entera).
import { foundationYearFrom, countFrom } from '../lib/clubProfileNumbers.js';
// v4.1438 — autogestión: la cuenta de Club Platform envía, el distrito decide.
import { submissionGate, afterSubmission, optionalAccount } from './clubSelfServiceController.js';
import SelfService from '../lib/clubSelfServiceStore.js';
import { diffClubVersions, staleBase } from '../lib/clubRepresentationSpec.js';

console.log('[districtClubsController] v4.1438.0 cargado — el formulario se envía con la cuenta de Club Platform (sin contraseñas propias del directorio), el borrador se convierte en la solicitud, la aprobación avisa si la versión publicada cambió y el portal anterior queda retirado.');
console.log('[districtClubsController] v4.1350.0 cargado — el Directorio público muestra primero los clubes que ya diligenciaron su información (y entre ellos, los que tienen portada); los perfiles sembrados van después.');
console.log('[districtClubsController] v4.1336.0 cargado — aprobar ya no falla con «sintaxis de entrada inválida para el tipo entero: NaN»: el año de fundación y los socios escritos como texto («15 de marzo de 1927», «35 socios») se leen sin inventar.');
console.log('[districtClubsController] v4.1306.0 cargado — archivos del formulario con dueño, vinculados al enviar y publicados al aprobar; sin contraseñas en los borradores');

const JWT_SECRET = process.env.JWT_SECRET || 'rotary_secret_key_2026';
const PORTAL_AUDIENCE = 'rotary-club-portal';
const TOKEN_TTL = '30d';

export const signPortalToken = (account, profile, { remember = true } = {}) => jwt.sign(
  {
    sub: account.id,
    email: account.email,
    profileId: account.clubProfileId || profile?.id,
    clubName: account.clubName || profile?.officialName,
    role: account.role || 'club_manager',
    aud: PORTAL_AUDIENCE
  },
  JWT_SECRET,
  { expiresIn: remember ? TOKEN_TTL : '24h' }
);

/** Middleware para rutas del portal de autogestión de club */
export const portalAuth = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Inicia sesión para continuar en el portal del club.' });
  try {
    const payload = jwt.verify(token, JWT_SECRET, { audience: PORTAL_AUDIENCE });
    req.portalUser = payload;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Tu sesión en el portal expiró. Vuelve a ingresar.' });
  }
};

/** Manejador genérico de errores */
const fail = (res, e, status = 500) => {
  console.error('[districtClubsController]', e);
  res.status(status).json({ error: e.message || 'Error en el módulo de directorio de clubes' });
};

/** Genera un código de seguimiento legible y seguro */
function generateTrackingNumber(districtNumber, clubName) {
  const year = new Date().getFullYear();
  const slugPart = slugifyClub(clubName).split('-')[0].toUpperCase().slice(0, 6) || 'CLUB';
  const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `DIR-${districtNumber}-${year}-${slugPart}-${randomSuffix}`;
}

// ─── 1. GET /api/district-clubs/config ───────────────────────────────────────
export const getDirectoryConfig = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const distNum = Number(req.query.district) || 4281;

    // Catálogo oficial curado
    // v4.1269 — El catálogo oficial es el Catálogo Maestro (clubes ACTIVOS),
    // con su id: la lista estática sólo responde si la base no contesta.
    const catalogNames = CLUBS_BY_DISTRICT_NUMBER[distNum] || CLUBS_4281;
    const maestro = await catalogForForms({ districts: [distNum] }).catch(() => []);
    const porNombre = new Map(maestro.map(c => [norm(c.shortName), c]));
    const officialCatalog = catalogNames.map(name => {
      const m = porNombre.get(norm(name));
      return {
        id: m?.id || null,
        name,
        display: m?.officialName || clubDisplayName(name),
        slug: m?.slug || slugifyClub(name),
        city: m?.city || null,
        state: m?.state || null,
        district: distNum
      };
    });

    // Métricas globales de perfiles para este distrito
    const { rows: statsRows } = await db.query(
      `SELECT 
        COUNT(*)::int as total,
        COUNT(CASE WHEN "organizationType" = 'rotary' THEN 1 END)::int as rotary,
        COUNT(CASE WHEN "organizationType" = 'rotaract' THEN 1 END)::int as rotaract,
        COUNT(CASE WHEN "organizationType" = 'interact' THEN 1 END)::int as interact,
        COUNT(CASE WHEN status = 'published' THEN 1 END)::int as published,
        COUNT(CASE WHEN status = 'draft' THEN 1 END)::int as drafts,
        ROUND(AVG("completionPercentage"))::int as "avgCompletion"
       FROM "DistrictClubProfile"
       WHERE "districtNumber" = $1`,
      [distNum]
    );

    const stats = statsRows[0] || {
      total: 0, rotary: 0, rotaract: 0, interact: 0, published: 0, drafts: 0, avgCompletion: 0
    };

    // Solicitudes pendientes de revisión
    const { rows: pendingRows } = await db.query(
      `SELECT COUNT(*)::int as pending 
       FROM "DistrictClubSubmission" 
       WHERE "districtNumber" = $1 AND status IN ('recibida', 'en_revision')`,
      [distNum]
    );
    const pendingSubmissions = pendingRows[0]?.pending || 0;

    res.json({
      ok: true,
      districtNumber: distNum,
      rotaryPeriod: '2026–2027',
      officialCatalog,
      stats,
      pendingSubmissions
    });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 2. GET /api/district-clubs/public ───────────────────────────────────────
export const getPublicDirectory = async (req, res) => {
  try {
    // v4.1269 — El Directorio público muestra sólo clubes ACTIVOS del Catálogo
    // Maestro (ni inactivos ni marcados como duplicado).
    await ensureClubCatalogSchema();
    const distNum = Number(req.query.district) || 4281;
    const type = req.query.type ? String(req.query.type).toLowerCase() : 'all';
    const q = req.query.q ? norm(req.query.q) : '';
    const city = req.query.city ? String(req.query.city).trim() : '';

    let whereClause = `WHERE "districtNumber" = $1 AND status = 'published' AND "catalogStatus" = 'activo' AND "mergedIntoId" IS NULL`;
    const params = [distNum];
    let pIdx = 2;

    if (type !== 'all' && ['rotary', 'rotaract', 'interact'].includes(type)) {
      whereClause += ` AND "organizationType" = $${pIdx}`;
      params.push(type);
      pIdx++;
    }

    if (city) {
      whereClause += ` AND LOWER(city) = LOWER($${pIdx})`;
      params.push(city);
      pIdx++;
    }

    // v4.1350 — Los clubes que YA DILIGENCIARON su información van primero, y
    // dentro de ellos los que tienen portada: son la cara del directorio. El
    // resto (los perfiles sembrados del catálogo, con la descripción genérica
    // y el degradado) sigue después. En cada grupo desempata la completitud y
    // luego el nombre.
    //
    // «Diligenciado» = el perfil lo llenó alguien, no la semilla:
    //   · una solicitud del formulario público aprobada para este perfil, o
    //   · el Distrito lo publicó o lo editó desde el panel ("publishedBy"), o
    //   · el club lo actualizó desde su portal de autogestión.
    // La semilla de ensureDistrictClubDirectorySchema no escribe ninguno de
    // los tres. El orden sale de aquí y la búsqueda en memoria lo conserva.
    const { rows: clubs } = await db.query(
      `SELECT 
        p.id, p."clubId", p."districtNumber", p."organizationType", p."officialName", p."shortName",
        p.slug, p.city, p.state, p.country, p."foundationYear", p.motto, p.description,
        p."currentPresident", p."rotaryPeriod", p."completionPercentage", p."lastUpdatedPeriod",
        p."logoUrl", p."coverImageUrl", p."meetingAddress", p."meetingSchedule", p."meetingCity",
        p."contactEmail", p."contactPhone", p."websiteUrl", p."socialMedia", p."serviceAreas",
        p."sponsorClubId", p."sponsorClubName", p."publishedAt",
        (
          p."publishedBy" IS NOT NULL
          OR COALESCE(p."auditLog", '[]'::jsonb) @> '[{"event":"actualizacion_portal_autogestion"}]'::jsonb
          OR EXISTS (
            SELECT 1 FROM "DistrictClubSubmission" s
             WHERE s."profileId" = p.id AND s.status = 'aprobada'
          )
        ) AS "profileCompleted"
       FROM "DistrictClubProfile" p
       ${whereClause}
       ORDER BY
         "profileCompleted" DESC,
         (COALESCE(p."coverImageUrl", '') <> '') DESC,
         COALESCE(p."completionPercentage", 0) DESC,
         p."officialName" ASC`,
      params
    );

    // Filtrar por término de búsqueda en memoria con algoritmo fonético/ortográfico `norm`
    let filteredClubs = clubs;
    if (q) {
      filteredClubs = clubs.filter(c => {
        const text = `${norm(c.officialName)} ${norm(c.shortName)} ${norm(c.city)} ${norm(c.state)} ${norm(c.currentPresident)} ${norm(c.description)} ${norm(c.sponsorClubName || '')}`;
        return text.includes(q);
      });
    }

    // Conteos globales para tabs
    const { rows: countRows } = await db.query(
      `SELECT 
        COUNT(*)::int as total,
        COUNT(CASE WHEN "organizationType" = 'rotary' THEN 1 END)::int as rotary,
        COUNT(CASE WHEN "organizationType" = 'rotaract' THEN 1 END)::int as rotaract,
        COUNT(CASE WHEN "organizationType" = 'interact' THEN 1 END)::int as interact
       FROM "DistrictClubProfile"
       WHERE "districtNumber" = $1 AND status = 'published' AND "catalogStatus" = 'activo' AND "mergedIntoId" IS NULL`,
      [distNum]
    );

    // Listado de ciudades únicas para selector
    const { rows: cityRows } = await db.query(
      `SELECT DISTINCT city FROM "DistrictClubProfile"
       WHERE "districtNumber" = $1 AND status = 'published' AND "catalogStatus" = 'activo' AND "mergedIntoId" IS NULL AND city IS NOT NULL AND city != ''
       ORDER BY city ASC`,
      [distNum]
    );

    res.json({
      ok: true,
      clubs: filteredClubs,
      total: filteredClubs.length,
      counts: countRows[0] || { total: 0, rotary: 0, rotaract: 0, interact: 0 },
      cities: cityRows.map(r => r.city)
    });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 3. GET /api/district-clubs/profile/:type/:slug ──────────────────────────
export const getPublicClubProfile = async (req, res) => {
  try {
    // v4.1269 — El Directorio público muestra sólo clubes ACTIVOS del Catálogo
    // Maestro (ni inactivos ni marcados como duplicado).
    await ensureClubCatalogSchema();
    const { type, slug } = req.params;
    const distNum = Number(req.query.district) || 4281;

    const cleanType = String(type || 'rotary').toLowerCase();
    const cleanSlug = String(slug || '').toLowerCase().trim();

    // 1. Buscar en DistrictClubProfile por tipo y slug
    let { rows } = await db.query(
      `SELECT * FROM "DistrictClubProfile"
       WHERE "districtNumber" = $1 
         AND "organizationType" = $2 
         AND slug = $3 
         AND status = 'published' AND "catalogStatus" = 'activo' AND "mergedIntoId" IS NULL`,
      [distNum, cleanType, cleanSlug]
    );

    // 2. Si no se encontró por slug exacto, intentar por coincidencia parcial de slug o nombre
    if (rows.length === 0) {
      const fallback = await db.query(
        `SELECT * FROM "DistrictClubProfile"
         WHERE "districtNumber" = $1 
           AND "organizationType" = $2 
           AND (slug LIKE $3 OR LOWER("shortName") = LOWER($4) OR LOWER("officialName") LIKE LOWER($5))
           AND status = 'published' AND "catalogStatus" = 'activo' AND "mergedIntoId" IS NULL
         LIMIT 1`,
        [distNum, cleanType, `%${cleanSlug}%`, cleanSlug.replace(/-/g, ' '), `%${cleanSlug.replace(/-/g, ' ')}%`]
      );
      rows = fallback.rows;
    }

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Club no encontrado en el directorio distrital' });
    }

    const club = rows[0];

    // Buscar clubes cercanos o del mismo distrito para recomendación "Otros clubes del distrito"
    const { rows: related } = await db.query(
      `SELECT id, "organizationType", "officialName", "shortName", slug, city, "logoUrl"
       FROM "DistrictClubProfile"
       WHERE "districtNumber" = $1 AND id != $2 AND status = 'published' AND "catalogStatus" = 'activo' AND "mergedIntoId" IS NULL
       ORDER BY RANDOM()
       LIMIT 3`,
      [distNum, club.id]
    );

    res.json({
      ok: true,
      club,
      related
    });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 4. POST /api/district-clubs/submit (PÚBLICO) ────────────────────────────
export const submitClubDirectoryRequest = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const data = req.body || {};

    const distNum = Number(data.districtNumber) || 4281;
    const orgType = ['rotary', 'rotaract', 'interact'].includes(data.organizationType)
      ? data.organizationType
      : 'rotary';
    const clubName = String(data.officialName || data.clubName || '').trim();

    if (!clubName) {
      return res.status(400).json({ error: 'El nombre del club es obligatorio.' });
    }

    // v4.1438 — ¿La política del distrito exige cuenta? ¿Quién envía?
    let gate;
    try { gate = await submissionGate(req, distNum); }
    catch (gateErr) { return res.status(gateErr.status || 401).json({ error: gateErr.message, code: gateErr.code }); }
    const account = gate.account;

    const applicantName = String(data.applicantName || '').trim()
      || (account ? [account.firstName, account.lastName].filter(Boolean).join(' ').trim() : '');
    const applicantEmail = (String(data.applicantEmail || '').trim() || account?.email || '').toLowerCase();
    const applicantPhone = String(data.applicantPhone || '').trim() || account?.phone || '';
    const applicantRole = String(data.applicantRole || 'Socio / Representante').trim();

    if (!applicantName || !applicantEmail) {
      return res.status(400).json({ error: 'El nombre y correo del solicitante son obligatorios.' });
    }

    const utmSource = data.utmSource || data.utm_source || null;
    const utmMedium = data.utmMedium || data.utm_medium || null;
    const utmCampaign = data.utmCampaign || data.utm_campaign || null;
    const utmContent = data.utmContent || data.utm_content || null;

    // v4.1438 — El borrador SE CONVIERTE en la solicitud (antes quedaba un
    // «borrador» huérfano al lado de cada envío). Una solicitud devuelta para
    // correcciones conserva su número de seguimiento.
    let draftRow = null;
    if (data.draftToken && typeof data.draftToken === 'string' && data.draftToken.length <= 120) {
      const { rows: dr } = await db.query(
        `SELECT id, "trackingNumber", "accountId", "baseProfileUpdatedAt", history FROM "DistrictClubSubmission"
          WHERE "draftToken" = $1 AND status = 'borrador' ORDER BY "updatedAt" DESC LIMIT 1`,
        [data.draftToken]
      ).catch(() => ({ rows: [] }));
      draftRow = dr[0] || null;
    }
    const resubmission = Boolean(draftRow && draftRow.trackingNumber && !String(draftRow.trackingNumber).startsWith('BORR-'));
    const trackingNumber = resubmission ? draftRow.trackingNumber : generateTrackingNumber(distNum, clubName);
    const submissionId = draftRow?.id || randomUUID();
    const ownerAccountId = account?.id || draftRow?.accountId || null;

    // v4.1306 — Los archivos que nombra el formulario tienen que ser de ESTE
    // borrador (o del perfil que se actualiza) y estar guardados; lo demás se
    // quita. La contraseña del portal NUNCA se copia al payload guardado.
    let storedPayload = stripSecrets(data);
    try {
      const bound = await bindToSubmission({
        payload: storedPayload,
        draftToken: data.draftToken || null,
        profileId: data.profileId || null,
        submissionId
      });
      storedPayload = bound.payload;
      if (bound.removed.length) {
        console.warn('[districtClubsController] archivos quitados del envío', submissionId, bound.removed);
      }
    } catch (mediaErr) {
      console.warn('[districtClubsController] no pude vincular los archivos del envío:', mediaErr.message);
    }

    // Si es una solicitud de actualización, buscar profileId correspondiente
    let targetProfileId = data.profileId || null;
    if (!targetProfileId) {
      const { rows: match } = await db.query(
        `SELECT id FROM "DistrictClubProfile" 
         WHERE "districtNumber" = $1 AND "organizationType" = $2 AND (LOWER("officialName") = LOWER($3) OR LOWER("shortName") = LOWER($3))
         LIMIT 1`,
        [distNum, orgType, clubName]
      );
      if (match.length > 0) targetProfileId = match[0].id;
    }

    // Vincular manager en el perfil si no tiene asignado
    if (targetProfileId) {
      await db.query(
        `UPDATE "DistrictClubProfile" SET
          "primaryManagerEmail" = COALESCE("primaryManagerEmail", $1),
          "primaryManagerName" = COALESCE("primaryManagerName", $2),
          "primaryManagerPhone" = COALESCE("primaryManagerPhone", $3)
         WHERE id = $4`,
        [applicantEmail, applicantName, applicantPhone || null, targetProfileId]
      );
    }

    // v4.1438 — Ya NO se crean cuentas propias del directorio con una
    // contraseña escrita en el paso 6: la identidad es la cuenta de Club
    // Platform (sección C del paso 1) y el acceso al club lo aprueba el distrito.
    const portalToken = null;

    const sponsorClubId = data.sponsorClubId || null;
    const sponsorClubName = (data.sponsorClubName === '__other__' ? data.sponsorClubOther : (data.sponsorClubName || data.sponsorClubOther)) || null;

    const previousHistory = resubmission && Array.isArray(draftRow.history) ? draftRow.history : [];
    const initialHistory = [...previousHistory, {
      event: resubmission ? 'reenviada' : 'solicitud_recibida',
      date: new Date().toISOString(),
      by: `${applicantName} (${applicantEmail})`,
      role: applicantRole,
      utmCampaign: utmCampaign || 'organico',
      note: resubmission ? 'Solicitud corregida y enviada de nuevo' : (data.submissionType === 'update' ? 'Solicitud de actualización de perfil' : 'Solicitud de registro inicial de club'),
      account: account ? 'cuenta de Club Platform' : null
    }];

    // El borrador y la solicitud son la MISMA fila (mismo id: sus archivos ya
    // quedaron vinculados a él). Se reemplaza en una transacción: si el envío
    // falla, el borrador sigue ahí.
    const txClient = await db.pool.connect();
    try {
    await txClient.query('BEGIN');
    if (draftRow) {
      await txClient.query(`DELETE FROM "DistrictClubSubmission" WHERE id = $1 AND status = 'borrador'`, [draftRow.id]);
    }
    await txClient.query(
      `INSERT INTO "DistrictClubSubmission" (
        id, "trackingNumber", "profileId", "districtNumber", "organizationType",
        "clubName", "submissionType", "applicantName", "applicantEmail", "applicantPhone",
        "applicantRole", "dataConsent", payload, status, history, "draftToken",
        "utmSource", "utmMedium", "utmCampaign", "utmContent", "sponsorClubId", "sponsorClubName",
        "stepReached", "formStartedAt", "lastActiveAt", "accountId", "baseProfileUpdatedAt"
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, 6, NOW(), NOW(), $23, $24)`,
      [
        submissionId,
        trackingNumber,
        targetProfileId,
        distNum,
        orgType,
        clubName,
        data.submissionType === 'update' ? 'update' : 'create',
        applicantName,
        applicantEmail,
        applicantPhone,
        applicantRole,
        data.dataConsent !== false,
        JSON.stringify(storedPayload),
        'recibida',
        JSON.stringify(initialHistory),
        data.draftToken || null,
        utmSource,
        utmMedium,
        utmCampaign,
        utmContent,
        sponsorClubId,
        sponsorClubName,
        ownerAccountId,
        draftRow?.baseProfileUpdatedAt || null
      ]
    );
    await txClient.query('COMMIT');
    } catch (txErr) {
      await txClient.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      txClient.release();
    }

    if (ownerAccountId) {
      SelfService.notifySubmissionStatus({ id: submissionId, accountId: ownerAccountId, clubName, profileId: targetProfileId }, 'recibida', { origin: req.headers?.origin || null })
        .catch(e => console.error('[districtClubsController] aviso de recibida:', e?.message));
    }
    // v4.1438 — Con cuenta: queda pedida la representación (pendiente; NO da permisos).
    const representation = account
      ? await afterSubmission({ account, config: gate.config, profileId: targetProfileId, payload: data }).catch(() => null)
      : null;

    res.json({
      ok: true,
      trackingNumber,
      submissionId,
      portalToken,
      portalPath: null,
      withAccount: Boolean(account),
      panelPath: account ? '/mi-inscripcion?seccion=mi-club' : null,
      representationStatus: representation?.status || null,
      message: account
        ? 'Hemos recibido la información de tu club. Podrás consultar su estado desde tu panel personal.'
        : 'Solicitud recibida exitosamente. Nuestro equipo distrital la revisará pronto.'
    });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 5. BORRADORES TEMPORALES (DRAFTS) ───────────────────────────────────────
export const saveFormDraft = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const { draftToken, stepReached, utmSource, utmMedium, utmCampaign, utmContent } = req.body || {};
    // v4.1306 — La contraseña del portal no se guarda en un borrador.
    const payload = stripSecrets(req.body?.payload || {});
    // v4.1306 — El token de un borrador NUEVO lo genera el servidor: es la
    // llave del borrador y de sus archivos, no puede ser adivinable (antes el
    // navegador mandaba `draft_<fecha>`). Un token que ya existe se respeta.
    let token = null;
    if (draftToken && typeof draftToken === 'string' && draftToken.length <= 120) {
      const { rows: known } = await db.query(
        `SELECT 1 FROM "DistrictClubSubmission" WHERE "draftToken" = $1 LIMIT 1`,
        [draftToken]
      );
      if (known.length) token = draftToken;
    }
    if (!token) token = `draft_${randomUUID()}`;

    // v4.1438 — Con la sesión de Club Platform el borrador queda en SU cuenta
    // (lo retoma desde «Mi Club» en cualquier dispositivo). Sin sesión, sigue
    // como siempre: el token secreto es la llave.
    await SelfService.ensureClubSelfServiceSchema();
    const account = await optionalAccount(req);
    let baseAt = null;
    if (payload?.profileId) {
      const { rows: bp } = await db.query(`SELECT "updatedAt" FROM "DistrictClubProfile" WHERE id = $1 LIMIT 1`, [String(payload.profileId)]).catch(() => ({ rows: [] }));
      baseAt = bp[0]?.updatedAt || null;
    }

    const applicantName = payload?.applicantName || null;
    const applicantEmail = payload?.applicantEmail || null;
    const applicantPhone = payload?.applicantPhone || null;
    const clubName = payload?.officialName || 'Borrador sin nombre';
    const step = Number(stepReached) || Number(payload?.currentStep) || 1;

    // Upsert borrador en submission con status 'borrador'
    const { rows: existing } = await db.query(
      `SELECT id FROM "DistrictClubSubmission" WHERE "draftToken" = $1 AND status = 'borrador' LIMIT 1`,
      [token]
    );

    if (existing.length > 0) {
      await db.query(
        `UPDATE "DistrictClubSubmission" SET
          payload = $1,
          "clubName" = COALESCE($2, "clubName"),
          "applicantName" = COALESCE($3, "applicantName"),
          "applicantEmail" = COALESCE($4, "applicantEmail"),
          "applicantPhone" = COALESCE($5, "applicantPhone"),
          "stepReached" = GREATEST("stepReached", $6),
          "utmSource" = COALESCE($7, "utmSource"),
          "utmCampaign" = COALESCE($8, "utmCampaign"),
          "accountId" = COALESCE("accountId", $10),
          "baseProfileUpdatedAt" = COALESCE("baseProfileUpdatedAt", $11),
          "lastActiveAt" = NOW(),
          "updatedAt" = NOW()
         WHERE "draftToken" = $9 AND status = 'borrador'`,
        [
          JSON.stringify(payload),
          clubName,
          applicantName,
          applicantEmail,
          applicantPhone,
          step,
          utmSource || null,
          utmCampaign || null,
          token,
          account?.id || null,
          baseAt
        ]
      );
    } else {
      const trackingNumber = `BORR-${Date.now().toString(36).toUpperCase()}`;
      await db.query(
        `INSERT INTO "DistrictClubSubmission" (
          id, "trackingNumber", "districtNumber", "organizationType", "clubName",
          "applicantName", "applicantEmail", "applicantPhone", payload, status, "draftToken",
          "utmSource", "utmMedium", "utmCampaign", "utmContent", "stepReached",
          "formStartedAt", "lastActiveAt", "accountId", "baseProfileUpdatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), NOW(), $17, $18)`,
        [
          randomUUID(),
          trackingNumber,
          Number(payload?.districtNumber) || 4281,
          payload?.organizationType || 'rotary',
          clubName,
          applicantName || 'Borrador en curso',
          applicantEmail || 'borrador@clubplatform.org',
          applicantPhone || null,
          JSON.stringify(payload),
          'borrador',
          token,
          utmSource || null,
          utmMedium || null,
          utmCampaign || null,
          utmContent || null,
          step,
          account?.id || null,
          baseAt
        ]
      );
    }

    res.json({ ok: true, draftToken: token, savedAt: new Date().toISOString(), withAccount: Boolean(account) });
  } catch (e) {
    fail(res, e);
  }
};

export const getFormDraft = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const { token } = req.params;
    const { rows } = await db.query(
      `SELECT payload, status, "updatedAt" FROM "DistrictClubSubmission" WHERE "draftToken" = $1
       ORDER BY (status = 'borrador') DESC, "updatedAt" DESC LIMIT 1`,
      [token]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Borrador no encontrado' });
    const draftPayload = typeof rows[0].payload === 'string' ? JSON.parse(rows[0].payload || '{}') : rows[0].payload;
    res.json({ ok: true, payload: stripSecrets(draftPayload), status: rows[0].status, updatedAt: rows[0].updatedAt });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 6. GET /api/district-clubs/admin/list (ADMIN) ──────────────────────────
export const getAdminClubList = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const distNum = Number(req.query.district) || 4281;
    const type = req.query.type || 'all';
    const status = req.query.status || 'all';
    const activity = req.query.activity || 'all';
    const q = req.query.q ? norm(req.query.q) : '';

    let where = `WHERE p."districtNumber" = $1`;
    const params = [distNum];
    let pIdx = 2;

    if (type !== 'all') {
      where += ` AND p."organizationType" = $${pIdx}`;
      params.push(type);
      pIdx++;
    }

    if (status !== 'all') {
      where += ` AND p.status = $${pIdx}`;
      params.push(status);
      pIdx++;
    }

    const { rows: clubs } = await db.query(
      `SELECT 
        p.id, p."clubId", p."districtNumber", p."organizationType", p."officialName", p."shortName",
        p.slug, p.city, p.state, p.country, p."foundationYear", p."currentPresident", p."rotaryPeriod",
        p."completionPercentage", p.status, p."lastUpdatedPeriod", p."logoUrl", p."coverImageUrl",
        p."contactEmail", p."contactPhone", p."websiteUrl", p."primaryManagerEmail", p."primaryManagerName",
        p."primaryManagerPhone", p."pendingProtectedChanges", p."publishedAt", p."updatedAt",
        COALESCE(SUM(CASE WHEN s.status != 'borrador' THEN 1 ELSE 0 END), 0)::int as "submissionsCount",
        COALESCE(SUM(CASE WHEN s.status IN ('recibida', 'en_revision', 'correcciones_solicitadas') THEN 1 ELSE 0 END), 0)::int as "pendingSubmissionsCount",
        COALESCE(SUM(CASE WHEN s.status = 'borrador' THEN 1 ELSE 0 END), 0)::int as "draftsCount",
        MAX(s."lastActiveAt") as "lastSubmissionActivity"
       FROM "DistrictClubProfile" p
       LEFT JOIN "DistrictClubSubmission" s ON s."profileId" = p.id OR lower(s."clubName") = lower(p."officialName")
       ${where}
       GROUP BY p.id
       ORDER BY p."officialName" ASC`,
      params
    );

    const enriched = clubs.map(c => {
      let rotaryActivityStatus = 'sin_iniciar';
      if (c.pendingSubmissionsCount > 0) rotaryActivityStatus = 'solicitud_pendiente';
      else if (c.draftsCount > 0) rotaryActivityStatus = 'borrador_en_curso';
      else if (c.submissionsCount > 0) rotaryActivityStatus = 'actualizado';

      const igi = calculateIGI(c);

      return {
        ...c,
        rotaryActivityStatus,
        igi: igi.score,
        igiLevel: igi.level,
        igiLevelLabel: igi.levelLabel,
        igiBadgeColor: igi.badgeColor,
        igiData: igi
      };
    });

    let filtered = enriched;
    if (activity !== 'all') {
      filtered = filtered.filter(c => c.rotaryActivityStatus === activity);
    }
    if (q) {
      filtered = filtered.filter(c => {
        const text = `${norm(c.officialName)} ${norm(c.shortName)} ${norm(c.city)} ${norm(c.state)} ${norm(c.currentPresident)} ${norm(c.primaryManagerName || '')}`;
        return text.includes(q);
      });
    }

    const total = enriched.length;
    const published = enriched.filter(c => c.status === 'published').length;
    const drafts = enriched.filter(c => c.status === 'draft').length;
    const incomplete = enriched.filter(c => (c.completionPercentage || 0) < 30).length;
    const completed = enriched.filter(c => (c.completionPercentage || 0) >= 80).length;
    const inProgress = enriched.filter(c => (c.completionPercentage || 0) >= 30 && (c.completionPercentage || 0) < 80).length;
    const withManager = enriched.filter(c => !!c.primaryManagerEmail).length;
    const pendingUpdates = enriched.filter(c => c.pendingSubmissionsCount > 0 || !!c.pendingProtectedChanges).length;
    const activeInRotary = enriched.filter(c => c.rotaryActivityStatus !== 'sin_iniciar').length;
    const avgCompletion = total > 0 ? Math.round(enriched.reduce((acc, c) => acc + (c.completionPercentage || 0), 0) / total) : 0;
    const avgIGI = total > 0 ? Math.round(enriched.reduce((acc, c) => acc + (c.igi || 0), 0) / total) : 0;
    const igiLideres = enriched.filter(c => (c.igi || 0) >= 80).length;
    const igiActivos = enriched.filter(c => (c.igi || 0) >= 60 && (c.igi || 0) < 80).length;
    const igiSeguimiento = enriched.filter(c => (c.igi || 0) >= 40 && (c.igi || 0) < 60).length;
    const igiCriticos = enriched.filter(c => (c.igi || 0) < 40).length;

    res.json({
      ok: true,
      clubs: filtered,
      total: filtered.length,
      stats: {
        total,
        published,
        drafts,
        incomplete,
        completed,
        inProgress,
        withManager,
        pendingUpdates,
        activeInRotary,
        avgCompletion,
        avgIGI,
        igiLideres,
        igiActivos,
        igiSeguimiento,
        igiCriticos
      }
    });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 7. GET /api/district-clubs/admin/submissions (ADMIN) ───────────────────
export const getAdminSubmissions = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    await SelfService.ensureClubSelfServiceSchema();
    const distNum = Number(req.query.district) || 4281;
    const status = req.query.status || 'all';
    const includeDrafts = req.query.includeDrafts === 'true';

    let where = `WHERE s."districtNumber" = $1`;
    const params = [distNum];
    let pIdx = 2;

    if (status === 'borrador') {
      where += ` AND s.status = 'borrador'`;
    } else if (status !== 'all') {
      where += ` AND s.status = $${pIdx}`;
      params.push(status);
      pIdx++;
    } else if (!includeDrafts) {
      where += ` AND s.status != 'borrador'`;
    }

    const { rows: submissions } = await db.query(
      `SELECT s.*, 
              p.slug as "profileSlug", 
              p.city as "profileCity", 
              p."completionPercentage" as "profileCompletionPercentage",
              p.status as "profileStatus",
              p."primaryManagerEmail",
              p."primaryManagerName",
              p."primaryManagerPhone",
              p."contactPhone",
              p."rotaryPeriod" as "profileRotaryPeriod",
              p."lastUpdatedPeriod" as "profileLastUpdatedPeriod",
              p."updatedAt" as "profileUpdatedAt",
              p."pendingProtectedChanges" as "profilePendingProtectedChanges",
              acc.email as "accountEmail",
              NULLIF(TRIM(CONCAT_WS(' ', acc."firstName", acc."lastName")), '') as "accountName",
              (acc."emailVerifiedAt" IS NOT NULL) as "accountEmailVerified",
              (SELECT r.status FROM "ClubRepresentation" r
                 WHERE r."accountId" = s."accountId" AND r."profileId" = s."profileId"
                 ORDER BY r."createdAt" DESC LIMIT 1) as "representationStatus",
              (SELECT r.id FROM "ClubRepresentation" r
                 WHERE r."accountId" = s."accountId" AND r."profileId" = s."profileId"
                 ORDER BY r."createdAt" DESC LIMIT 1) as "representationId",
              (p."updatedAt" IS NOT NULL AND s."baseProfileUpdatedAt" IS NOT NULL
                 AND p."updatedAt" > s."baseProfileUpdatedAt" + interval '1 second') as "staleBase"
       FROM "DistrictClubSubmission" s
       LEFT JOIN "DistrictClubProfile" p ON p.id = s."profileId" OR lower(p."officialName") = lower(s."clubName")
       LEFT JOIN "EventAttendeeAccount" acc ON acc.id = s."accountId"
       ${where}
       ORDER BY s."updatedAt" DESC, s."createdAt" DESC`,
      params
    );

    const enriched = submissions.map(s => {
      const pseudoClub = {
        completionPercentage: s.profileCompletionPercentage,
        rotaryPeriod: s.profileRotaryPeriod,
        lastUpdatedPeriod: s.profileLastUpdatedPeriod,
        updatedAt: s.profileUpdatedAt,
        primaryManagerEmail: s.primaryManagerEmail,
        primaryManagerName: s.primaryManagerName,
        primaryManagerPhone: s.primaryManagerPhone,
        contactPhone: s.contactPhone,
        submissionsCount: 1,
        pendingProtectedChanges: s.profilePendingProtectedChanges
      };
      const igi = calculateIGI(pseudoClub);
      return {
        ...s,
        clubIgi: igi.score,
        clubIgiLevel: igi.level,
        clubIgiLabel: igi.levelLabel,
        clubIgiBadgeColor: igi.badgeColor
      };
    });

    res.json({
      ok: true,
      submissions: enriched,
      total: enriched.length
    });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 7b. GET /api/district-clubs/admin/club/:id (ADMIN) ──────────────────────
export const getAdminClubDetail = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const { id } = req.params;

    const { rows: profiles } = await db.query(
      `SELECT * FROM "DistrictClubProfile" WHERE id = $1 LIMIT 1`,
      [id]
    );

    if (profiles.length === 0) {
      return res.status(404).json({ error: 'Club no encontrado' });
    }

    const club = profiles[0];

    const { rows: submissions } = await db.query(
      `SELECT * FROM "DistrictClubSubmission" 
       WHERE "profileId" = $1 OR lower("clubName") = lower($2)
       ORDER BY "updatedAt" DESC`,
      [club.id, club.officialName]
    );

    const { rows: accounts } = await db.query(
      `SELECT id, email, "fullName", phone, role, "isVerified", "lastLoginAt", "createdAt" 
       FROM "DistrictClubAccount" 
       WHERE "clubProfileId" = $1 OR lower(email) = lower($2)
       ORDER BY "createdAt" DESC`,
      [club.id, club.primaryManagerEmail || '']
    );

    const igi = calculateIGI(club, submissions);

    // v4.1438 — Los representantes autorizados del club (vínculo con su cuenta).
    const representations = (await SelfService.representationsForProfile(club.id).catch(() => []))
      .map(r => SelfService.adminRepresentationView(r));

    res.json({
      ok: true,
      representations,
      club: {
        ...club,
        igi: igi.score,
        igiLevel: igi.level,
        igiLevelLabel: igi.levelLabel,
        igiBadgeColor: igi.badgeColor,
        igiData: igi
      },
      submissions,
      accounts
    });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 8. POST /api/district-clubs/admin/submissions/:id/review (ADMIN) ───────
export const reviewSubmission = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const { id } = req.params;
    const { action, feedback } = req.body; // action: 'approve' | 'request_changes' | 'reject' | 'in_review'
    const reviewerName = req.user?.name || req.user?.email || 'Administrador Distrital';

    const { rows: subRows } = await db.query(
      `SELECT * FROM "DistrictClubSubmission" WHERE id = $1 LIMIT 1`,
      [id]
    );

    if (subRows.length === 0) {
      return res.status(404).json({ error: 'Solicitud no encontrada' });
    }

    const sub = subRows[0];
    let payload = typeof sub.payload === 'string' ? JSON.parse(sub.payload) : sub.payload;
    const currentHistory = Array.isArray(sub.history) ? sub.history : [];
    // El id del perfil que se va a crear, ANTES de publicar los archivos: la
    // carpeta pública de cada archivo es la de su perfil.
    const pendingNewProfileId = randomUUID();

    let newStatus = sub.status;
    let historyNote = '';
    let approvedDiff = null;

    // v4.1438 — No se aprueba sobre lo que no se revisó: un borrador o una
    // solicitud ya decidida no cambian de estado por un clic repetido.
    if (sub.status === 'borrador' || sub.status === 'descartado') {
      return res.status(409).json({ error: 'Esta solicitud todavía es un borrador: no se puede revisar.' });
    }
    if (action === 'approve' && sub.status === 'aprobada') {
      return res.status(409).json({ error: 'Esta solicitud ya fue aprobada.' });
    }

    if (action === 'approve' && sub.profileId) {
      await SelfService.ensureClubSelfServiceSchema();
      const { rows: pr } = await db.query(`SELECT * FROM "DistrictClubProfile" WHERE id = $1 LIMIT 1`, [sub.profileId]);
      const published = pr[0] || null;
      // Conflicto: la versión publicada cambió DESPUÉS de que se preparó esta
      // solicitud. Aprobarla en silencio pisaría ese cambio: se pide confirmar.
      if (published && staleBase(sub.baseProfileUpdatedAt, published.updatedAt) && req.body?.confirmStale !== true) {
        return res.status(409).json({
          code: 'STALE_BASE',
          error: 'La información publicada de este club cambió después de que se preparó esta solicitud. Revisa el comparador antes de aprobar: lo que la solicitud no toque se conserva, pero lo que sí toque reemplazará lo publicado.',
          baseProfileUpdatedAt: sub.baseProfileUpdatedAt, profileUpdatedAt: published.updatedAt
        });
      }
      try { approvedDiff = diffClubVersions(published || {}, payload || {}); } catch { approvedDiff = null; }
    }

    if (action === 'approve') {
      newStatus = 'aprobada';
      historyNote = 'Solicitud aprobada y publicada automáticamente en el directorio distrital';

      // v4.1306 — Publicar los archivos del formulario: pasan del prefijo
      // privado al público y su URL pública reemplaza a la estable. Si alguno
      // falla queda la estable (que sigue mostrándose) y se anota.
      try {
        const pub = await publishMediaInPayload({ payload, profileId: sub.profileId || pendingNewProfileId, by: reviewerName });
        payload = pub.payload;
        if (pub.published) historyNote += ` · ${pub.published} archivo(s) publicados`;
        if (pub.failed.length) historyNote += ` · ${pub.failed.length} archivo(s) no se pudieron publicar (siguen visibles por su dirección estable)`;
        await db.query(`UPDATE "DistrictClubSubmission" SET payload = $1 WHERE id = $2`, [JSON.stringify(payload), id]);
      } catch (mediaErr) {
        console.warn('[districtClubsController] no pude publicar los archivos de la solicitud', id, mediaErr.message);
      }

      // Actualizar o crear DistrictClubProfile con los datos del payload
      const completion = calculateProfileCompletion(payload);
      const cleanSlug = payload.slug || slugifyClub(payload.officialName || sub.clubName);
      const rotaryPeriod = payload.rotaryPeriod || '2026–2027';

      const sponsorClubId = payload.sponsorClubId || sub.sponsorClubId || null;
      const sponsorClubName = payload.sponsorClubName || payload.sponsorClubOther || sub.sponsorClubName || null;

      if (sub.profileId) {
        // Actualización de perfil existente
        await db.query(
          `UPDATE "DistrictClubProfile" SET
            "officialName" = COALESCE($1, "officialName"),
            "shortName" = COALESCE($2, "shortName"),
            slug = COALESCE($3, slug),
            city = COALESCE($4, city),
            state = COALESCE($5, state),
            "foundationYear" = COALESCE($6, "foundationYear"),
            motto = COALESCE($7, motto),
            description = COALESCE($8, description),
            history = COALESCE($9, history),
            mission = COALESCE($10, mission),
            vision = COALESCE($11, vision),
            "serviceAreas" = COALESCE($12, "serviceAreas"),
            "currentPresident" = COALESCE($13, "currentPresident"),
            "rotaryPeriod" = $14,
            "boardMembers" = COALESCE($15, "boardMembers"),
            "memberCount" = COALESCE($16, "memberCount"),
            "joinInfo" = COALESCE($17, "joinInfo"),
            "featuredProjects" = COALESCE($18, "featuredProjects"),
            "logoUrl" = COALESCE($19, "logoUrl"),
            "coverImageUrl" = COALESCE($20, "coverImageUrl"),
            gallery = COALESCE($21, gallery),
            "meetingAddress" = COALESCE($22, "meetingAddress"),
            "meetingSchedule" = COALESCE($23, "meetingSchedule"),
            "meetingCity" = COALESCE($24, "meetingCity"),
            "contactEmail" = COALESCE($25, "contactEmail"),
            "contactPhone" = COALESCE($26, "contactPhone"),
            "websiteUrl" = COALESCE($27, "websiteUrl"),
            "socialMedia" = COALESCE($28, "socialMedia"),
            "sponsorClubId" = COALESCE($29, "sponsorClubId"),
            "sponsorClubName" = COALESCE($30, "sponsorClubName"),
            status = 'published',
            "completionPercentage" = $31,
            "lastUpdatedPeriod" = $14,
            "publishedAt" = NOW(),
            "publishedBy" = $32,
            "updatedAt" = NOW()
          WHERE id = $33`,
          [
            payload.officialName || sub.clubName,
            payload.shortName || sub.clubName,
            cleanSlug,
            payload.city || null,
            payload.state || null,
            foundationYearFrom(payload.foundationYear),
            payload.motto || null,
            payload.description || null,
            payload.history || null,
            payload.mission || null,
            payload.vision || null,
            JSON.stringify(payload.serviceAreas || []),
            payload.currentPresident || null,
            rotaryPeriod,
            JSON.stringify(payload.boardMembers || []),
            countFrom(payload.memberCount),
            payload.joinInfo || null,
            JSON.stringify(payload.featuredProjects || []),
            payload.logoUrl || null,
            payload.coverImageUrl || null,
            JSON.stringify(payload.gallery || []),
            payload.meetingAddress || null,
            payload.meetingSchedule || null,
            payload.meetingCity || payload.city || null,
            payload.contactEmail || null,
            payload.contactPhone || null,
            payload.websiteUrl || null,
            JSON.stringify(payload.socialMedia || {}),
            sponsorClubId,
            sponsorClubName,
            completion,
            reviewerName,
            sub.profileId
          ]
        );
      } else {
        // Creación de nuevo perfil
        const newProfileId = pendingNewProfileId;
        await db.query(
          `INSERT INTO "DistrictClubProfile" (
            id, "districtNumber", "organizationType", "officialName", "shortName",
            slug, city, state, country, "foundationYear", motto, description, history,
            mission, vision, "serviceAreas", "currentPresident", "rotaryPeriod",
            "boardMembers", "memberCount", "joinInfo", "featuredProjects", "logoUrl",
            "coverImageUrl", gallery, "meetingAddress", "meetingSchedule", "meetingCity",
            "contactEmail", "contactPhone", "websiteUrl", "socialMedia", "sponsorClubId", "sponsorClubName",
            status, "completionPercentage", "lastUpdatedPeriod", "publishedAt", "publishedBy"
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, 'published', $35, $36, NOW(), $37)`,
          [
            newProfileId,
            sub.districtNumber,
            sub.organizationType,
            payload.officialName || sub.clubName,
            payload.shortName || sub.clubName,
            cleanSlug,
            payload.city || null,
            payload.state || null,
            payload.country || 'Colombia',
            foundationYearFrom(payload.foundationYear),
            payload.motto || null,
            payload.description || null,
            payload.history || null,
            payload.mission || null,
            payload.vision || null,
            JSON.stringify(payload.serviceAreas || []),
            payload.currentPresident || null,
            rotaryPeriod,
            JSON.stringify(payload.boardMembers || []),
            countFrom(payload.memberCount),
            payload.joinInfo || null,
            JSON.stringify(payload.featuredProjects || []),
            payload.logoUrl || null,
            payload.coverImageUrl || null,
            JSON.stringify(payload.gallery || []),
            payload.meetingAddress || null,
            payload.meetingSchedule || null,
            payload.meetingCity || payload.city || null,
            payload.contactEmail || null,
            payload.contactPhone || null,
            payload.websiteUrl || null,
            JSON.stringify(payload.socialMedia || {}),
            sponsorClubId,
            sponsorClubName,
            completion,
            rotaryPeriod,
            reviewerName
          ]
        );
        // Asociar la solicitud al perfil creado
        await db.query(
          `UPDATE "DistrictClubSubmission" SET "profileId" = $1 WHERE id = $2`,
          [newProfileId, id]
        );
      }
    } else if (action === 'request_changes') {
      newStatus = 'correcciones_solicitadas';
      historyNote = `Correcciones solicitadas: ${feedback || 'Revisar información enviada'}`;
    } else if (action === 'reject') {
      newStatus = 'rechazada';
      historyNote = `Solicitud rechazada: ${feedback || 'No cumple requisitos institucionales'}`;
    } else if (action === 'in_review') {
      newStatus = 'en_revision';
      historyNote = 'Solicitud puesta en revisión por el equipo distrital';
    }

    currentHistory.push({
      event: newStatus,
      date: new Date().toISOString(),
      by: reviewerName,
      feedback: feedback || null,
      note: historyNote
    });

    await db.query(
      `UPDATE "DistrictClubSubmission" SET
        status = $1,
        "adminFeedback" = $2,
        "reviewedBy" = $3,
        "reviewedAt" = NOW(),
        history = $4,
        "updatedAt" = NOW()
       WHERE id = $5`,
      [newStatus, feedback || null, reviewerName, JSON.stringify(currentHistory), id]
    );
    if (approvedDiff) {
      await db.query(`UPDATE "DistrictClubSubmission" SET "approvedDiff" = $1 WHERE id = $2`, [JSON.stringify(approvedDiff), id]).catch(() => {});
    }

    // v4.1438 — Aviso al responsable (sin duplicar) y bitácora.
    if (newStatus !== sub.status && sub.accountId) {
      SelfService.notifySubmissionStatus({ ...sub, status: newStatus }, newStatus, { feedback, origin: req.headers?.origin || null })
        .catch(e => console.error('[districtClubsController] aviso de estado:', e?.message));
      SelfService.recordEvent({ profileId: sub.profileId, accountId: sub.accountId, submissionId: sub.id, type: `submission_${newStatus}`, actor: reviewerName, actorKind: 'admin', detail: { feedback: feedback || null } }).catch(() => {});
    }

    res.json({
      ok: true,
      status: newStatus,
      message: `Solicitud marcada como ${newStatus} exitosamente.`
    });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 9. PUT /api/district-clubs/admin/profile/:id (ADMIN) ───────────────────
export const updateClubProfileDirect = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const { id } = req.params;
    let body = req.body || {};
    const reviewerName = req.user?.name || req.user?.email || 'Administrador Distrital';

    // v4.1306 — Un archivo del formulario que el panel guarda en el perfil se
    // publica (pasa al prefijo público).
    try {
      body = (await publishMediaInPayload({ payload: body, profileId: id, by: reviewerName })).payload;
    } catch (mediaErr) {
      console.warn('[districtClubsController] no pude publicar archivos del perfil', id, mediaErr.message);
    }

    const completion = calculateProfileCompletion(body);
    const rotaryPeriod = body.rotaryPeriod || '2026–2027';

    await db.query(
      `UPDATE "DistrictClubProfile" SET
        "officialName" = COALESCE($1, "officialName"),
        "shortName" = COALESCE($2, "shortName"),
        slug = COALESCE($3, slug),
        city = COALESCE($4, city),
        state = COALESCE($5, state),
        "foundationYear" = COALESCE($6, "foundationYear"),
        motto = COALESCE($7, motto),
        description = COALESCE($8, description),
        history = COALESCE($9, history),
        mission = COALESCE($10, mission),
        vision = COALESCE($11, vision),
        "serviceAreas" = COALESCE($12, "serviceAreas"),
        "currentPresident" = COALESCE($13, "currentPresident"),
        "rotaryPeriod" = $14,
        "boardMembers" = COALESCE($15, "boardMembers"),
        "memberCount" = COALESCE($16, "memberCount"),
        "joinInfo" = COALESCE($17, "joinInfo"),
        "featuredProjects" = COALESCE($18, "featuredProjects"),
        "logoUrl" = COALESCE($19, "logoUrl"),
        "coverImageUrl" = COALESCE($20, "coverImageUrl"),
        gallery = COALESCE($21, gallery),
        "meetingAddress" = COALESCE($22, "meetingAddress"),
        "meetingSchedule" = COALESCE($23, "meetingSchedule"),
        "meetingCity" = COALESCE($24, "meetingCity"),
        "contactEmail" = COALESCE($25, "contactEmail"),
        "contactPhone" = COALESCE($26, "contactPhone"),
        "websiteUrl" = COALESCE($27, "websiteUrl"),
        "socialMedia" = COALESCE($28, "socialMedia"),
        "sponsorClubId" = COALESCE($29, "sponsorClubId"),
        "sponsorClubName" = COALESCE($30, "sponsorClubName"),
        status = COALESCE($31, status),
        "completionPercentage" = $32,
        "lastUpdatedPeriod" = $14,
        "publishedBy" = $33,
        "updatedAt" = NOW()
      WHERE id = $34`,
      [
        body.officialName || null,
        body.shortName || null,
        body.slug || null,
        body.city || null,
        body.state || null,
        foundationYearFrom(body.foundationYear),
        body.motto || null,
        body.description || null,
        body.history || null,
        body.mission || null,
        body.vision || null,
        body.serviceAreas ? JSON.stringify(body.serviceAreas) : null,
        body.currentPresident || null,
        rotaryPeriod,
        body.boardMembers ? JSON.stringify(body.boardMembers) : null,
        countFrom(body.memberCount),
        body.joinInfo || null,
        body.featuredProjects ? JSON.stringify(body.featuredProjects) : null,
        body.logoUrl || null,
        body.coverImageUrl || null,
        body.gallery ? JSON.stringify(body.gallery) : null,
        body.meetingAddress || null,
        body.meetingSchedule || null,
        body.meetingCity || body.city || null,
        body.contactEmail || null,
        body.contactPhone || null,
        body.websiteUrl || null,
        body.socialMedia ? JSON.stringify(body.socialMedia) : null,
        body.sponsorClubId || null,
        body.sponsorClubName || null,
        body.status || null,
        completion,
        reviewerName,
        id
      ]
    );

    res.json({ ok: true, message: 'Perfil institucional actualizado exitosamente' });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 10. POST /api/district-clubs/admin/profile/:id/toggle-status (ADMIN) ───
export const toggleProfileStatus = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const { id } = req.params;
    const { status } = req.body; // 'published' | 'draft' | 'archived'

    await db.query(
      `UPDATE "DistrictClubProfile" SET
        status = $1,
        "updatedAt" = NOW()
       WHERE id = $2`,
      [status || 'published', id]
    );

    res.json({ ok: true, status });
  } catch (e) {
    fail(res, e);
  }
};

// ─── 11. PORTAL DE AUTOGESTIÓN DEL CLUB ──────────────────────────────────────

/** POST /api/district-clubs/portal/register */
export const portalRegister = async (req, res) => {
  // v4.1438 — Portal anterior RETIRADO (ver docs/claude/autogestion-del-directorio-de-clubes.md).
  res.status(410).json({
    code: 'PORTAL_RETIRED',
    error: 'El portal anterior de clubes fue reemplazado por «Mi Club», en tu panel personal de Club Platform. Entra con tu correo y tu contraseña de siempre en /mi-inscripcion?seccion=mi-club: si ya tenías acceso al portal, tu solicitud de representación quedó pendiente de la aprobación del distrito.',
    panelPath: '/mi-inscripcion?seccion=mi-club'
  });
};

/** POST /api/district-clubs/portal/login */
export const portalLogin = async (req, res) => {
  // v4.1438 — Portal anterior RETIRADO (ver docs/claude/autogestion-del-directorio-de-clubes.md).
  res.status(410).json({
    code: 'PORTAL_RETIRED',
    error: 'El portal anterior de clubes fue reemplazado por «Mi Club», en tu panel personal de Club Platform. Entra con tu correo y tu contraseña de siempre en /mi-inscripcion?seccion=mi-club: si ya tenías acceso al portal, tu solicitud de representación quedó pendiente de la aprobación del distrito.',
    panelPath: '/mi-inscripcion?seccion=mi-club'
  });
};

/** GET /api/district-clubs/portal/link (Requiere token de sesión Club Platform) */
export const linkPlatformUser = async (req, res) => {
  // v4.1438 — Portal anterior RETIRADO (ver docs/claude/autogestion-del-directorio-de-clubes.md).
  // Ya no se entrega un acceso al club por coincidir el correo con el que
  // alguien escribió en un formulario: el acceso lo aprueba el distrito.
  res.json({ hasClub: false, email: null, retired: true, panelPath: '/mi-inscripcion?seccion=mi-club' });
};

/** GET /api/district-clubs/portal/me (Requiere token portal) */
export const getPortalMe = async (req, res) => {
  // v4.1438 — Portal anterior RETIRADO (ver docs/claude/autogestion-del-directorio-de-clubes.md).
  res.status(410).json({
    code: 'PORTAL_RETIRED',
    error: 'El portal anterior de clubes fue reemplazado por «Mi Club», en tu panel personal de Club Platform. Entra con tu correo y tu contraseña de siempre en /mi-inscripcion?seccion=mi-club: si ya tenías acceso al portal, tu solicitud de representación quedó pendiente de la aprobación del distrito.',
    panelPath: '/mi-inscripcion?seccion=mi-club'
  });
};

/** PUT /api/district-clubs/portal/profile (Requiere token portal) */
export const updatePortalProfile = async (req, res) => {
  // v4.1438 — Portal anterior RETIRADO (ver docs/claude/autogestion-del-directorio-de-clubes.md).
  res.status(410).json({
    code: 'PORTAL_RETIRED',
    error: 'El portal anterior de clubes fue reemplazado por «Mi Club», en tu panel personal de Club Platform. Entra con tu correo y tu contraseña de siempre en /mi-inscripcion?seccion=mi-club: si ya tenías acceso al portal, tu solicitud de representación quedó pendiente de la aprobación del distrito.',
    panelPath: '/mi-inscripcion?seccion=mi-club'
  });
};

/** POST /api/district-clubs/admin/profile/:id/approve-protected (ADMIN) */
export const approveProtectedChanges = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const { id } = req.params;
    const reviewerName = req.user?.name || req.user?.email || 'Administrador Distrital';

    const { rows } = await db.query(`SELECT * FROM "DistrictClubProfile" WHERE id = $1 LIMIT 1`, [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Club no encontrado' });
    const profile = rows[0];

    if (!profile.pendingProtectedChanges) {
      return res.status(400).json({ error: 'No hay cambios protegidos pendientes para este club.' });
    }

    const pending = typeof profile.pendingProtectedChanges === 'string'
      ? JSON.parse(profile.pendingProtectedChanges)
      : profile.pendingProtectedChanges;
    const changes = pending.changes || {};

    const auditLog = Array.isArray(profile.auditLog) ? profile.auditLog : [];
    auditLog.push({
      date: new Date().toISOString(),
      by: reviewerName,
      event: 'aprobacion_cambios_protegidos',
      approvedChanges: changes
    });

    let newSlug = profile.slug;
    if (changes.officialName) {
      newSlug = slugifyClub(changes.officialName);
    }

    await db.query(
      `UPDATE "DistrictClubProfile" SET
        "officialName" = COALESCE($1, "officialName"),
        "districtNumber" = COALESCE($2, "districtNumber"),
        "organizationType" = COALESCE($3, "organizationType"),
        slug = $4,
        "pendingProtectedChanges" = NULL,
        "auditLog" = $5,
        "updatedAt" = NOW()
       WHERE id = $6`,
      [
        changes.officialName || null,
        changes.districtNumber ? Number(changes.districtNumber) : null,
        changes.organizationType || null,
        newSlug,
        JSON.stringify(auditLog),
        id
      ]
    );

    res.json({ ok: true, message: 'Cambios institucionales protegidos aprobados exitosamente.' });
  } catch (e) {
    fail(res, e);
  }
};

/** POST /api/district-clubs/admin/profile/:id/reject-protected (ADMIN) */
export const rejectProtectedChanges = async (req, res) => {
  try {
    await ensureDistrictClubDirectorySchema();
    const { id } = req.params;
    const { reason } = req.body || {};
    const reviewerName = req.user?.name || req.user?.email || 'Administrador Distrital';

    const { rows } = await db.query(`SELECT * FROM "DistrictClubProfile" WHERE id = $1 LIMIT 1`, [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Club no encontrado' });
    const profile = rows[0];

    const auditLog = Array.isArray(profile.auditLog) ? profile.auditLog : [];
    auditLog.push({
      date: new Date().toISOString(),
      by: reviewerName,
      event: 'rechazo_cambios_protegidos',
      reason: reason || 'No cumple requisitos institucionales'
    });

    await db.query(
      `UPDATE "DistrictClubProfile" SET
        "pendingProtectedChanges" = NULL,
        "auditLog" = $1,
        "updatedAt" = NOW()
       WHERE id = $2`,
      [JSON.stringify(auditLog), id]
    );

    res.json({ ok: true, message: 'Cambios protegidos rechazados.' });
  } catch (e) {
    fail(res, e);
  }
};

/** POST /api/district-clubs/portal/forgot-password */
export const portalForgotPassword = async (req, res) => {
  // v4.1438 — Portal anterior RETIRADO (ver docs/claude/autogestion-del-directorio-de-clubes.md).
  // Sin pistas: ni si el correo existía ni un token en la respuesta (hasta
  // v4.1437 devolvía `resetToken` y con él cualquiera tomaba la cuenta).
  res.json({
    ok: true,
    message: 'El portal anterior fue reemplazado por «Mi Club». Para recuperar tu acceso usa «Olvidé mi contraseña» en «Iniciar sesión» del sitio: si tu correo tenía acceso al portal anterior, crearás allí tu contraseña de Club Platform.',
    panelPath: '/mi-inscripcion?seccion=mi-club'
  });
};

/** POST /api/district-clubs/portal/reset-password */
export const portalResetPassword = async (req, res) => {
  // v4.1438 — Portal anterior RETIRADO (ver docs/claude/autogestion-del-directorio-de-clubes.md).
  res.status(410).json({
    code: 'PORTAL_RETIRED',
    error: 'El portal anterior de clubes fue reemplazado por «Mi Club», en tu panel personal de Club Platform. Entra con tu correo y tu contraseña de siempre en /mi-inscripcion?seccion=mi-club: si ya tenías acceso al portal, tu solicitud de representación quedó pendiente de la aprobación del distrito.',
    panelPath: '/mi-inscripcion?seccion=mi-club'
  });
};
