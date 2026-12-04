// ════════════════════════════════════════════════════════════════════════════
// Google Drive como FUENTE de un canal de capacitación — v4.1423.0
//
// Lee METADATOS de carpetas y archivos (nombre, tipo, fecha de modificación);
// nunca descarga un archivo ni lo copia a nuestro almacenamiento, y jamás
// cambia un permiso en Drive: la plataforma sólo guarda la referencia y el
// público lo ve desde el visor del propio proveedor.
//
// Dos credenciales posibles, las dos de SÓLO LECTURA:
//   · OAuth del sitio (`MediaChannelDriveAuth`): la persona autoriza su cuenta
//     y se pueden listar carpetas compartidas con ella. El token de
//     actualización se guarda cifrado y no sale del servidor.
//   · Clave de API (`GOOGLE_DRIVE_API_KEY`): sólo lista carpetas visibles para
//     «cualquier persona con el enlace».
// Sin ninguna de las dos el canal sigue funcionando en modo MANUAL (enlaces
// pegados a mano); se dice con ese nombre, no se simula una sincronización.
//
// Sin SSRF: el host es fijo (googleapis.com) y el id se valida con la misma
// expresión del criterio (`externalContentSpec.js`) antes de ir a la URL.
// ════════════════════════════════════════════════════════════════════════════
import jwt from 'jsonwebtoken';
import db from './db.js';
import { encryptToken, decryptToken } from './tokenCrypto.js';
import { JWT_SECRET } from '../middleware/auth.js';

const ID = /^[A-Za-z0-9_-]{10,200}$/;
const KEY = /^[A-Za-z0-9_-]{1,120}$/;
const TIMEOUT_MS = 12000;
const FILES = 'https://www.googleapis.com/drive/v3/files';
const FIELDS = 'id,name,mimeType,modifiedTime,size,resourceKey,trashed';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const STATE_AUDIENCE = 'training-drive-oauth';

export class DriveError extends Error {
    constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

const clientId = () => process.env.GOOGLE_DRIVE_CLIENT_ID || '';
const clientSecret = () => process.env.GOOGLE_DRIVE_CLIENT_SECRET || '';
const apiKey = () => process.env.GOOGLE_DRIVE_API_KEY || '';

export const driveOAuthConfigured = () => Boolean(clientId() && clientSecret() && process.env.TOKEN_ENCRYPTION_KEY);
export const driveApiKeyConfigured = () => Boolean(apiKey());

/** Lee una respuesta de Google sin `.json()` a ciegas. */
const readJson = async (res) => {
    const text = await res.text();
    try { return text ? JSON.parse(text) : {}; } catch { return { _raw: text.slice(0, 200) }; }
};

/** Traduce el rechazo de Google a un motivo que el administrador pueda resolver. */
const explain = (status, body) => {
    const reason = body?.error?.errors?.[0]?.reason || body?.error?.status || '';
    const msg = String(body?.error?.message || '').slice(0, 160);
    if (status === 404) return new DriveError('not_found', 'Google Drive no encuentra esa carpeta o archivo con la credencial actual: fue eliminado, o no está compartido con la cuenta conectada ni con «cualquier persona con el enlace».', 404);
    if (status === 401) return new DriveError('auth_expired', 'La autorización de Google Drive venció o fue revocada. Vuelve a conectar la cuenta.', 401);
    if (status === 403 && /accessNotConfigured|SERVICE_DISABLED/i.test(reason + msg)) return new DriveError('api_disabled', 'La API de Google Drive no está habilitada en el proyecto de Google de esta credencial.', 403);
    if (status === 403 && /rateLimit|quota/i.test(reason)) return new DriveError('rate_limited', 'Google Drive limitó las consultas. Inténtalo de nuevo en unos minutos.', 429);
    if (status === 403) return new DriveError('forbidden', 'Google Drive negó el acceso: el archivo no está compartido con la cuenta conectada.', 403);
    return new DriveError('provider_error', `Google Drive respondió ${status}${msg ? `: ${msg}` : ''}.`, 502);
};

// ── La conexión del sitio ────────────────────────────────────────────────────

export const driveConnectionOf = async (clubId) => {
    if (!clubId) return null;
    const { rows } = await db.query(
        'SELECT "clubId", email, scope, "connectedBy", "updatedAt" FROM "MediaChannelDriveAuth" WHERE "clubId" = $1 LIMIT 1', [clubId]);
    return rows[0] || null;
};

export const removeDriveConnection = async (clubId) => {
    await db.query('DELETE FROM "MediaChannelDriveAuth" WHERE "clubId" = $1', [clubId]);
};

/** La URL de consentimiento. El `state` va FIRMADO: el retorno sólo puede conectar el sitio de quien inició. */
export const driveConsentUrl = ({ clubId, userId, redirectUri, returnTo }) => {
    if (!driveOAuthConfigured()) throw new DriveError('oauth_not_configured', 'La conexión con Google Drive no está configurada en la plataforma (faltan GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET o TOKEN_ENCRYPTION_KEY).', 409);
    const state = jwt.sign({ clubId, userId: userId || null, returnTo: returnTo || '' }, JWT_SECRET, { audience: STATE_AUDIENCE, expiresIn: '15m' });
    const qs = new URLSearchParams({
        client_id: clientId(), redirect_uri: redirectUri, response_type: 'code', scope: `${DRIVE_SCOPE} email`,
        access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${qs.toString()}`;
};

/** Cierra el flujo: cambia el código por tokens y guarda el de actualización CIFRADO para ese sitio. */
export const completeDriveOAuth = async ({ code, state, redirectUri }) => {
    let claims;
    try { claims = jwt.verify(String(state || ''), JWT_SECRET, { audience: STATE_AUDIENCE }); }
    catch { throw new DriveError('bad_state', 'La autorización venció o no fue iniciada desde este panel. Vuelve a intentarlo.', 400); }
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: String(code || ''), client_id: clientId(), client_secret: clientSecret(), redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    });
    const body = await readJson(res);
    if (!res.ok || !body.refresh_token) throw new DriveError('oauth_failed', 'Google no entregó la autorización. Vuelve a conectar y acepta el permiso de lectura.', 400);
    let email = null;
    try { email = JSON.parse(Buffer.from(String(body.id_token || '').split('.')[1] || '', 'base64url').toString('utf8')).email || null; } catch { /* sin correo legible */ }
    await db.query(
        `INSERT INTO "MediaChannelDriveAuth" ("clubId", "refreshTokenEnc", email, scope, "connectedBy")
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT ("clubId") DO UPDATE SET "refreshTokenEnc" = EXCLUDED."refreshTokenEnc", email = EXCLUDED.email,
               scope = EXCLUDED.scope, "connectedBy" = EXCLUDED."connectedBy", "updatedAt" = NOW()`,
        [claims.clubId, encryptToken(body.refresh_token), email, String(body.scope || '').slice(0, 400), claims.userId || null]
    );
    return { clubId: claims.clubId, email, returnTo: claims.returnTo || '' };
};

const accessTokenFor = async (clubId) => {
    const { rows } = await db.query('SELECT "refreshTokenEnc" FROM "MediaChannelDriveAuth" WHERE "clubId" = $1 LIMIT 1', [clubId]);
    if (!rows[0] || !driveOAuthConfigured()) return null;
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ refresh_token: decryptToken(rows[0].refreshTokenEnc), client_id: clientId(), client_secret: clientSecret(), grant_type: 'refresh_token' }),
    });
    const body = await readJson(res);
    if (!res.ok || !body.access_token) throw new DriveError('auth_expired', 'La autorización de Google Drive venció o fue revocada. Vuelve a conectar la cuenta.', 401);
    return body.access_token;
};

/**
 * Con qué credencial se va a leer para ESTE sitio: su conexión OAuth si la
 * tiene; si no, la clave de API de la plataforma; si no, ninguna (modo manual).
 */
export const driveCredentialFor = async (clubId, { fetchImpl } = {}) => {
    if (fetchImpl) return { mode: 'test', fetchImpl };
    const token = await accessTokenFor(clubId);
    if (token) return { mode: 'oauth', token };
    if (driveApiKeyConfigured()) return { mode: 'api_key', key: apiKey() };
    return null;
};

const call = async (cred, url, resourceKeys = []) => {
    const u = new URL(url);
    const headers = { Accept: 'application/json' };
    if (cred.mode === 'oauth') headers.Authorization = `Bearer ${cred.token}`;
    if (cred.mode === 'api_key') u.searchParams.set('key', cred.key);
    const rk = resourceKeys.filter(([id, key]) => ID.test(id) && KEY.test(key)).map(([id, key]) => `${id}/${key}`).join(',');
    if (rk) headers['X-Goog-Drive-Resource-Keys'] = rk;
    const res = await (cred.fetchImpl || fetch)(u.toString(), { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = await readJson(res);
    if (!res.ok) throw explain(res.status, body);
    return body;
};

/** Metadatos de UN archivo o carpeta. */
export const driveGet = async (cred, id, resourceKey = '') => {
    if (!ID.test(String(id || ''))) throw new DriveError('invalid', 'Identificador de Google Drive inválido.', 400);
    return call(cred, `${FILES}/${id}?fields=${encodeURIComponent(FIELDS)}&supportsAllDrives=true`, [[id, resourceKey]]);
};

/** Los hijos directos de una carpeta (paginado, con tope). No recorre subcarpetas. */
export const driveList = async (cred, folderId, { resourceKey = '', max = 1000 } = {}) => {
    if (!ID.test(String(folderId || ''))) throw new DriveError('invalid', 'Identificador de Google Drive inválido.', 400);
    const out = [];
    let pageToken = '';
    do {
        const qs = new URLSearchParams({
            q: `'${folderId}' in parents and trashed = false`,
            fields: `nextPageToken,files(${FIELDS})`,
            pageSize: '200', orderBy: 'name_natural',
            supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
        });
        if (pageToken) qs.set('pageToken', pageToken);
        const body = await call(cred, `${FILES}?${qs.toString()}`, [[folderId, resourceKey]]);
        for (const f of (body.files || [])) if (f?.id && ID.test(f.id)) out.push(f);
        pageToken = body.nextPageToken || '';
    } while (pageToken && out.length < max);
    return out.slice(0, max);
};

export default {
    DriveError, DRIVE_SCOPE, driveOAuthConfigured, driveApiKeyConfigured, driveConnectionOf,
    removeDriveConnection, driveConsentUrl, completeDriveOAuth, driveCredentialFor, driveGet, driveList,
};
