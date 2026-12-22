// ════════════════════════════════════════════════════════════════════
// CONTACTOS Y LISTADOS del Marketing por Correo — reglas PURAS (v4.1472.0)
//
// Sin base ni red: qué es un correo válido, a quién se le puede escribir y
// cómo se limpia una fila importada. El servidor vuelve a validar TODO lo que
// mande el navegador: la vista previa de la pantalla es ayuda, no garantía.
// ════════════════════════════════════════════════════════════════════
import { validatePhoneNumber, sanitizeRawPhone } from './phone.js';

export const MAX_IMPORT_ROWS = 1000;   // filas por petición (la pantalla parte el archivo)
export const MAX_NAME = 120;
/** Estados del contacto que admiten envío. `pending` = doble opt-in sin confirmar. */
export const SENDABLE_STATUSES = ['active', 'subscribed'];

const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]{2,}$/;
/** El mismo criterio que usa el envío (`isValidEmail` del controlador), en SQL. */
export const SQL_EMAIL_RE = '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$';

/** Condición SQL: a este contacto (alias) se le puede enviar una campaña. */
export const sendableSql = (c) => `(${c}."archivedAt" IS NULL AND ${c}."optedOutAt" IS NULL AND ${c}.status IN ('active','subscribed') AND trim(coalesce(${c}.email,'')) ~ '${SQL_EMAIL_RE}')`;

const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f\u200b-\u200d\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** «Ana Pérez <ana@club.org>», «mailto:…», mayúsculas y espacios → ana@club.org */
export const normalizeEmail = (raw) => {
    let v = clean(raw, 320);
    const angle = /<([^<>]+)>/.exec(v);
    if (angle) v = angle[1];
    v = v.replace(/^mailto:/i, '').replace(/\s+/g, '').replace(/[.,;]+$/, '').toLowerCase();
    return EMAIL_RE.test(v) && v.length <= 254 ? v : '';
};

/** Nombre de listado: null si no sirve. */
export const cleanListName = (raw) => clean(raw, MAX_NAME) || null;

/** Una celda «Lista A; Lista B» puede llevar varios valores. */
export const splitCell = (raw, max = 20) => [...new Set(String(raw ?? '').split(/[;,|]/).map((s) => clean(s, MAX_NAME)).filter(Boolean))].slice(0, max);

/** Teléfono en E.164, o '' si no se entiende (nunca invalida al contacto). */
export const normalizePhone = (raw, country) => {
    const p = raw ? sanitizeRawPhone(raw) : '';
    if (!p) return '';
    const r = validatePhoneNumber(p, country || undefined);
    return r.ok ? r.e164Formatted : '';
};

export const TEXT_FIELDS = ['name', 'lastName', 'title', 'company', 'city', 'country'];

/**
 * Una fila importada → contacto limpio, o el motivo por el que no entra.
 * En este módulo el CORREO es obligatorio: sin él no hay a dónde enviar.
 */
export const normalizeContactRow = (row, { defaultCountry = '' } = {}) => {
    const rawEmail = clean(row?.email, 320);
    const email = normalizeEmail(rawEmail);
    if (!rawEmail) return { ok: false, reason: 'Sin correo electrónico', email: '' };
    if (!email) return { ok: false, reason: 'El correo no es válido', email: rawEmail };
    const contact = { email };
    for (const f of TEXT_FIELDS) contact[f] = clean(row?.[f]);
    contact.phone = normalizePhone(row?.phone, contact.country || defaultCountry);
    contact.tags = splitCell(row?.tags);
    contact.lists = splitCell(row?.lists);
    return { ok: true, contact, phoneIgnored: !!clean(row?.phone) && !contact.phone };
};

/** Mismo correo repetido en el archivo → una persona, sin perder datos ni listados. */
export const mergeDuplicates = (contacts) => {
    const byEmail = new Map();
    let duplicates = 0;
    for (const c of contacts) {
        const prev = byEmail.get(c.email);
        if (!prev) { byEmail.set(c.email, { ...c }); continue; }
        duplicates++;
        for (const f of [...TEXT_FIELDS, 'phone']) if (!prev[f] && c[f]) prev[f] = c[f];
        prev.tags = [...new Set([...prev.tags, ...c.tags])];
        prev.lists = [...new Set([...prev.lists, ...c.lists])];
    }
    return { contacts: [...byEmail.values()], duplicates };
};

/** `metadata` del listado es texto JSON y lo comparten otros módulos: se conserva lo ajeno. */
export const parseMeta = (raw) => {
    try { const m = JSON.parse(raw || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { return {}; }
};
/** ¿La persona ve este listado en su «centro de preferencias»? (oculto sólo si se marcó) */
export const isListPublic = (list) => parseMeta(list?.metadata).prefsHidden !== true;
