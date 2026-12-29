// ════════════════════════════════════════════════════════════════════
// Ficha de My Rotary de un club — el criterio puro — v4.1486
//
// Sin base ni red: lo usan el servidor y la pantalla (Comunicaciones CRM →
// Clubes). Dice qué campos tiene una ficha, cómo se limpian, qué cambió entre
// dos lecturas y qué clubes cumplen un filtro de ubicación.
//
// De My Rotary se guarda SÓLO lo que la ficha pública muestra. Su respuesta
// trae además correos no principales y los datos de acceso a la reunión
// virtual: `cardFromMyRotary` los descarta a propósito.
// ════════════════════════════════════════════════════════════════════
export const CARD_FIELDS = [
    { key: 'name', label: 'Nombre' },
    { key: 'type', label: 'Tipo de club' },
    { key: 'status', label: 'Estado' },
    { key: 'clubNumber', label: 'Nº de club' },
    { key: 'district', label: 'Distrito' },
    { key: 'foundedYear', label: 'Fundado en' },
    { key: 'country', label: 'País' },
    { key: 'state', label: 'Estado o departamento' },
    { key: 'city', label: 'Ciudad' },
    { key: 'email', label: 'Correo' },
    { key: 'phone', label: 'Teléfono' },
    { key: 'website', label: 'Sitio web' },
    { key: 'language', label: 'Idioma' },
    { key: 'meetings', label: 'Reuniones' },
    { key: 'sponsoredBy', label: 'Patrocinado por' },
    { key: 'sponsorOf', label: 'Patrocina a' },
];
export const FIELD_LABEL = Object.fromEntries(CARD_FIELDS.map(f => [f.key, f.label]));
export const CLUB_TYPES = { rotary: 'Club Rotario', rotaract: 'Club Rotaract', interact: 'Club Interact', satellite: 'Club satélite' };
export const CLUB_STATUS = { active: 'Activo', terminated: 'Dado de baja' };

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
export const isClubUuid = (v) => new RegExp(`^${UUID.source}$`, 'i').test(String(v || ''));
export const myRotaryUrl = (uuid) => (isClubUuid(uuid) ? `https://my.rotary.org/es/domui/club/${String(uuid).toLowerCase()}/details` : null);

/** Los enlaces de ficha que hay en un texto pegado, sin repetir. `ignored` = direcciones que no son de una ficha. */
export const parseClubLinks = (text) => {
    const uuids = [];
    const ignored = [];
    for (const piece of String(text || '').split(/[\s,;|<>"']+|(?=https?:\/\/)/i).filter(Boolean)) {
        const m = piece.match(new RegExp(`^(?:https?://)?my\\.rotary\\.org/(?:[^?#]*/)?club/(${UUID.source})(?:[/?#].*)?$`, 'i'));
        if (!m) ignored.push(piece.slice(0, 120));
        else if (!uuids.includes(m[1].toLowerCase())) uuids.push(m[1].toLowerCase());
    }
    return { uuids, ignored };
};

const str = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max);
const line = (v, max = 200) => str(v, max).replace(/\s+/g, ' ');
const intIn = (v, min, max) => { const n = Number(String(v ?? '').replace(/\D/g, '')); return Number.isInteger(n) && n >= min && n <= max ? n : null; };
const coord = (v, max) => { const n = v === null || v === '' || v === undefined ? NaN : Number(v); return Number.isFinite(n) && n !== 0 && Math.abs(n) <= max ? n : null; };
export const plain = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const typeOf = (v) => { const t = plain(v); return /satel/.test(t) ? 'satellite' : /rotaract/.test(t) ? 'rotaract' : /interact/.test(t) ? 'interact' : 'rotary'; };
const statusOf = (v) => (/terminat|baja|inactiv/.test(plain(v)) ? 'terminated' : 'active');

const DAYS = { monday: 'Lunes', tuesday: 'Martes', wednesday: 'Miércoles', thursday: 'Jueves', friday: 'Viernes', saturday: 'Sábado', sunday: 'Domingo' };
const dayOf = (v) => DAYS[plain(v)] || line(v, 40);

const shapeWebsite = (v) => {
    const s = line(v, 300);
    if (!s || /\s/.test(s)) return '';
    const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    try { const u = new URL(url); return u.hostname.includes('.') ? url.replace(/\/+$/, '') : ''; } catch { return ''; }
};
const shapeEmail = (v) => { const s = line(v, 200).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : ''; };

const shapeMeeting = (m = {}) => ({
    name: line(m.name), weekday: dayOf(m.weekday), time: line(m.time, 40), language: line(m.language, 60), mode: line(m.mode, 40),
    place: line(m.place), address: line(m.address, 300), city: line(m.city, 100), postalCode: line(m.postalCode, 30),
    notes: str(m.notes, 2000), lat: coord(m.lat, 90), lng: coord(m.lng, 180),
});
const shapeSponsor = (s = {}) => ({ name: line(s.name), type: typeOf(s.type), status: statusOf(s.status), uuid: isClubUuid(s.uuid) ? String(s.uuid).toLowerCase() : null });
const listOf = (v, shape, keep, max = 40) => (Array.isArray(v) ? v : []).slice(0, max).map(x => shape(x || {})).filter(keep);

/** Deja una ficha en su forma única. El teléfono llega ya normalizado por quien la lee. */
export const shapeCard = (raw = {}) => ({
    name: line(raw.name).replace(/^(club rotario|rotary club of|rotary club|club rotaract|rotaract club of|rotaract club)\s+/i, ''),
    type: typeOf(raw.type),
    status: statusOf(raw.status),
    clubNumber: line(raw.clubNumber, 20).replace(/\D/g, ''),
    district: intIn(raw.district, 1000, 9999),
    foundedYear: intIn(raw.foundedYear, 1905, 2100),
    country: line(raw.country, 100), state: line(raw.state, 100), city: line(raw.city, 100),
    email: shapeEmail(raw.email), phone: line(raw.phone, 60), website: shapeWebsite(raw.website), language: line(raw.language, 60),
    meetings: listOf(raw.meetings, shapeMeeting, m => m.name || m.weekday || m.place || m.address || m.notes),
    sponsoredBy: listOf(raw.sponsoredBy, shapeSponsor, s => s.name),
    sponsorOf: listOf(raw.sponsorOf, shapeSponsor, s => s.name),
});

const primary = (arr) => (Array.isArray(arr) ? arr.find(x => x?.isPrimary) || (arr.length === 1 ? arr[0] : null) : null);

/** De la respuesta de My Rotary a la ficha. `null` si no es la de un club. */
export const cardFromMyRotary = (json) => {
    const o = json?.wfRes;
    if (!o || !o.name || !o.riClubId) return null;
    const home = primary(o.addresses) || {};
    const phone = primary(o.phones) || {};
    const meetings = (o.meetings || []).map((m) => {
        const a = m.address || {};
        return {
            name: m.name, weekday: m.weekday, time: m.time, language: m.language, notes: m.comment, place: m.locationNameOrDetail,
            mode: /online|virtual/i.test(m.type || '') ? 'Virtual' : 'En persona',
            address: [a.lineOne, a.lineTwo, a.lineThree].map(x => line(x)).filter(Boolean).join(', '), city: a.city, postalCode: a.postalCode,
            lat: m.latitude, lng: m.longitude,
        };
    });
    return {
        name: o.name, type: o.type, status: o.status, clubNumber: o.riClubId, district: o.district?.riDistrictId,
        foundedYear: String(o.charteredDate || '').slice(0, 4),
        country: home.country || o.meetings?.[0]?.address?.country, state: home.state || home.internationalProvince,
        // «Lugar» suele decir sólo el estado: la ciudad es la de la reunión.
        city: home.city || meetings.find(m => m.city)?.city,
        email: primary(o.emails)?.email, phone: [phone.areaCode, phone.number].filter(Boolean).join(' '), phoneCountry: phone.country || home.country,
        website: primary(o.websites)?.webUrlCode, language: o.officialLanguage?.language, meetings,
        sponsoredBy: (o.clubSponsoredBy || []).map(s => ({ name: s.clubName, type: s.type, status: s.status, uuid: s.parentClubId })),
        sponsorOf: (o.clubSponsorOf || []).map(s => ({ name: s.clubName, type: s.type, status: s.status, uuid: s.childClubId })),
    };
};

/** Un valor de la ficha, escrito para leerse. */
export const describeField = (key, value) => {
    if (key === 'type') return CLUB_TYPES[value] || '';
    if (key === 'status') return CLUB_STATUS[value] || '';
    if (key === 'meetings') {
        return (value || []).map(m => [m.name, [m.weekday, m.time].filter(Boolean).join(' '), m.mode, m.language, m.place, m.address, [m.city, m.postalCode].filter(Boolean).join(' '), m.notes].filter(Boolean).join(' · ')).join('\n');
    }
    if (key === 'sponsoredBy' || key === 'sponsorOf') {
        return (value || []).map(s => `${s.name} (${CLUB_TYPES[s.type]}${s.status === 'terminated' ? ', dado de baja' : ''})`).sort((a, b) => a.localeCompare(b)).join(', ');
    }
    return value === null || value === undefined ? '' : String(value);
};

/**
 * Qué cambió entre lo guardado y lo recién leído. `partial` (una captura): lo
 * que no vino NO es un cambio, porque la imagen pudo no mostrarlo.
 */
export const diffCards = (before = {}, after = {}, { locked = [], partial = false } = {}) => CARD_FIELDS
    .map(({ key, label }) => ({ field: key, label, from: describeField(key, before[key]), to: describeField(key, after[key]), locked: locked.includes(key) }))
    .filter(c => c.from !== c.to && !(partial && !c.to));

export const coordsOf = (card) => { const m = (card?.meetings || []).find(x => x.lat !== null && x.lng !== null && x.lat !== undefined); return m ? { lat: m.lat, lng: m.lng } : null; };

export const kmBetween = (a, b) => {
    const rad = (x) => x * Math.PI / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
};

export const FILTER_KEYS = [
    { key: 'countries', field: 'country' }, { key: 'states', field: 'state' }, { key: 'cities', field: 'city' },
    { key: 'districts', field: 'district' }, { key: 'languages', field: 'language' }, { key: 'types', field: 'type' },
];

export const shapeFilter = (raw = {}) => {
    const out = {};
    for (const { key } of FILTER_KEYS) {
        const vals = [...new Set((Array.isArray(raw?.[key]) ? raw[key] : []).map(v => line(v, 100)).filter(Boolean))].slice(0, 60);
        if (vals.length) out[key] = vals;
    }
    const n = raw?.near;
    const lat = coord(n?.lat, 90); const lng = coord(n?.lng, 180); const km = Number(n?.km);
    if (lat !== null && lng !== null && km >= 1 && km <= 1000) out.near = { lat, lng, km: Math.round(km), label: line(n.label, 100) };
    return out;
};
export const isEmptyFilter = (f) => !Object.keys(f || {}).length;

/** Dentro de un criterio basta uno; entre criterios se cumplen todos. */
export const matchesFilter = (card, filter = {}) => {
    for (const { key, field } of FILTER_KEYS) {
        if (filter[key]?.length && !filter[key].some(v => plain(v) === plain(card[field]))) return false;
    }
    if (filter.near) {
        const at = coordsOf(card);
        if (!at || kmBetween(filter.near, at) > filter.near.km) return false;
    }
    return true;
};

export const describeFilter = (f = {}) => [
    f.near && `A ${f.near.km} km de ${f.near.label || 'un punto'}`,
    f.cities?.join(', '), f.states?.join(', '), f.countries?.join(', '),
    f.districts?.length && `Distrito ${f.districts.join(', ')}`,
    f.languages?.join(', '), f.types?.map(t => CLUB_TYPES[t] || t).join(', '),
].filter(Boolean).join(' · ');

/** El período rotario («2026–2027»): va del 1 de julio al 30 de junio. */
export const periodOf = (date = new Date()) => { const d = new Date(date); const y = d.getUTCFullYear() - (d.getUTCMonth() >= 6 ? 0 : 1); return `${y}–${y + 1}`; };
