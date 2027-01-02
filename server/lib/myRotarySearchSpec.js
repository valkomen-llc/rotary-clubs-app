// ════════════════════════════════════════════════════════════════════
// Extractor de enlaces de clubes de My Rotary — criterio puro
//
// Sin red ni base de datos: lo comparten el servidor y la pantalla.
// - Valida estrictamente URLs del dominio oficial autorizado (my.rotary.org).
// - Interpreta filtros de URL de club-search y criterios del formulario.
// - Normaliza resultados reales (nunca inventa identificadores ni URLs).
// - Elimina duplicados y compara contra el directorio existente del CRM.
// ════════════════════════════════════════════════════════════════════
import { isClubUuid, myRotaryUrl, plain } from './rotaryClubCardSpec.js';

export const ALLOWED_MY_ROTARY_HOST = 'my.rotary.org';
export const DEFAULT_PAGE_SIZE = 10;
export const MAX_SEARCH_PAGES = 100;

export const MY_ROTARY_CLUB_TYPES = [
    { value: '', label: 'Todos los tipos' },
    { value: 'Rotary Club', label: 'Club Rotario' },
    { value: 'Rotaract Club', label: 'Club Rotaract' },
    { value: 'Satellite Club', label: 'Club satélite' },
    { value: 'Rotaract Satellite Club', label: 'Club satélite Rotaract' },
];

export const MY_ROTARY_WEEKDAYS = [
    { value: '', label: 'Cualquier día' },
    { value: 'Monday', label: 'Lunes' },
    { value: 'Tuesday', label: 'Martes' },
    { value: 'Wednesday', label: 'Miércoles' },
    { value: 'Thursday', label: 'Jueves' },
    { value: 'Friday', label: 'Viernes' },
    { value: 'Saturday', label: 'Sábado' },
    { value: 'Sunday', label: 'Domingo' },
];

export const MY_ROTARY_MEETING_FORMATS = [
    { value: '', label: 'Cualquier formato' },
    { value: 'In Person', label: 'En persona' },
    { value: 'Online', label: 'Virtual (en línea)' },
    { value: 'Hybrid', label: 'Híbrido' },
];

export const MY_ROTARY_LANGUAGES = [
    { code: '', value: '', label: 'Cualquier idioma' },
    { code: 'esp', value: 'Spanish', label: 'Español' },
    { code: 'eng', value: 'English', label: 'Inglés' },
    { code: 'por', value: 'Portuguese', label: 'Portugués' },
    { code: 'fra', value: 'French', label: 'Francés' },
    { code: 'ita', value: 'Italian', label: 'Italiano' },
    { code: 'deu', value: 'German', label: 'Alemán' },
    { code: 'jpn', value: 'Japanese', label: 'Japonés' },
    { code: 'kor', value: 'Korean', label: 'Coreano' },
    { code: 'zho', value: 'Chinese', label: 'Chino' },
    { code: 'hin', value: 'Hindi', label: 'Hindi' },
    { code: 'ara', value: 'Arabic', label: 'Árabe' },
];

const LANG_BY_CODE = Object.fromEntries(
    MY_ROTARY_LANGUAGES.filter(l => l.code).flatMap(l => [
        [l.code.toLowerCase(), l.value],
        [plain(l.value), l.value],
        [plain(l.label), l.value],
    ]),
);

const CLUB_TYPE_MAP = {
    rotary: 'Rotary Club',
    'rotary club': 'Rotary Club',
    rotary_club: 'Rotary Club',
    'club rotario': 'Rotary Club',
    rotaract: 'Rotaract Club',
    'rotaract club': 'Rotaract Club',
    rotaract_club: 'Rotaract Club',
    'club rotaract': 'Rotaract Club',
    satellite: 'Satellite Club',
    'satellite club': 'Satellite Club',
    'rotary satellite club': 'Satellite Club',
    satellite_club: 'Satellite Club',
    'club satelite': 'Satellite Club',
    'rotaract satellite club': 'Rotaract Satellite Club',
    rotaract_satellite_club: 'Rotaract Satellite Club',
};

const WEEKDAY_MAP = {
    monday: 'Monday', lunes: 'Monday',
    tuesday: 'Tuesday', martes: 'Tuesday',
    wednesday: 'Wednesday', miercoles: 'Wednesday',
    thursday: 'Thursday', jueves: 'Thursday',
    friday: 'Friday', viernes: 'Friday',
    saturday: 'Saturday', sabado: 'Saturday',
    sunday: 'Sunday', domingo: 'Sunday',
};

const FORMAT_MAP = {
    'in person': 'In Person',
    inperson: 'In Person',
    physical: 'In Person',
    'en persona': 'In Person',
    presencial: 'In Person',
    online: 'Online',
    virtual: 'Online',
    hybrid: 'Hybrid',
    hibrido: 'Hybrid',
};

const cleanStr = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const numOrNull = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};

export const normalizeClubTypeParam = (raw) => {
    const key = plain(raw);
    if (!key) return '';
    return CLUB_TYPE_MAP[key] || cleanStr(raw, 60);
};

export const normalizeClubTypeKey = (raw) => {
    const t = plain(raw);
    if (/rotaract.*satel|satel.*rotaract/.test(t)) return 'satellite';
    if (/satel/.test(t)) return 'satellite';
    if (/rotaract/.test(t)) return 'rotaract';
    if (/interact/.test(t)) return 'interact';
    if (/rotary|rotario/.test(t)) return 'rotary';
    return 'other';
};

export const normalizeWeekdayParam = (raw) => {
    const key = plain(raw);
    if (!key) return '';
    return WEEKDAY_MAP[key] || '';
};

export const normalizeMeetingFormatParam = (raw) => {
    const key = plain(raw);
    if (!key) return '';
    return FORMAT_MAP[key] || '';
};

export const normalizeLanguageParam = (raw) => {
    const key = plain(raw);
    if (!key) return '';
    return LANG_BY_CODE[key] || cleanStr(raw, 60);
};

export const milesToKm = (mi) => Math.round(Number(mi) * 1.60934 * 100) / 100;

/**
 * Valida y analiza una URL de resultados del buscador oficial de My Rotary.
 * Sólo acepta https://my.rotary.org/.../domui/club-search (previene SSRF).
 */
export const parseMyRotarySearchUrl = (rawUrl) => {
    const input = String(rawUrl || '').trim();
    if (!input) return { ok: false, error: 'Pega la URL de resultados de My Rotary.' };
    if (input.length > 2048) return { ok: false, error: 'La URL es demasiado larga.' };

    let parsed;
    try {
        parsed = new URL(input);
    } catch {
        return { ok: false, error: 'La dirección ingresada no es una URL válida.' };
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, error: 'Sólo se permiten URLs HTTPS del buscador oficial de My Rotary.' };
    }
    if (parsed.username || parsed.password || parsed.port) {
        return { ok: false, error: 'La URL contiene credenciales o puertos no permitidos.' };
    }
    if (parsed.hostname.toLowerCase() !== ALLOWED_MY_ROTARY_HOST) {
        return { ok: false, error: `Sólo se aceptan URLs del dominio oficial ${ALLOWED_MY_ROTARY_HOST}.` };
    }
    if (!/\/domui\/club-search\/?$/i.test(parsed.pathname)) {
        return { ok: false, error: 'La URL debe corresponder al buscador de clubes de My Rotary (/domui/club-search).' };
    }

    const q = parsed.searchParams;
    const clubName = cleanStr(q.get('clubName'), 120);
    const meetingLocation = cleanStr(q.get('meetingLocation'), 180);
    const lat = numOrNull(q.get('meetingLocationLatitude'));
    const lng = numOrNull(q.get('meetingLocationLongitude'));
    const rangeParam = numOrNull(q.get('meetingLocationRange'));
    const distanceParam = numOrNull(q.get('distance'));
    const rawUnits = plain(q.get('distanceUnits'));
    const distanceUnit = rawUnits === 'mi' || rawUnits === 'miles' || rawUnits === 'millas' ? 'mi' : 'km';

    let radiusKm = 0;
    if (rangeParam !== null && rangeParam > 0) {
        radiusKm = Math.min(1000, Math.max(1, rangeParam));
    } else if (distanceParam !== null && distanceParam > 0) {
        const converted = distanceUnit === 'mi' ? milesToKm(distanceParam) : distanceParam;
        radiusKm = Math.min(1000, Math.max(1, converted));
    } else if (meetingLocation || (lat !== null && lng !== null)) {
        radiusKm = 25;
    }

    const clubType = normalizeClubTypeParam(q.get('clubType'));
    const rotaractType = cleanStr(q.get('organizationBase'), 40);
    const meetingDay = normalizeWeekdayParam(q.get('weekday'));
    const meetingFormat = normalizeMeetingFormatParam(q.get('meetingType'));
    const meetingLanguage = normalizeLanguageParam(q.get('meetingLang'));

    // Extraer ciudad / país referenciales desde meetingLocation ("Tuluá, Valle del Cauca, Colombia")
    const locParts = meetingLocation ? meetingLocation.split(',').map(s => s.trim()).filter(Boolean) : [];
    const city = locParts.length >= 1 ? locParts[0] : '';
    const country = locParts.length >= 2 ? locParts[locParts.length - 1] : '';

    const hasValidCoords = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
    const hasAnyFilter = Boolean(clubName || meetingLocation || hasValidCoords || clubType || meetingDay || meetingFormat || meetingLanguage);

    if (!hasAnyFilter) {
        return {
            ok: false,
            error: 'La URL no incluye filtros de búsqueda. Realiza la búsqueda en My Rotary y copia la URL completa con los resultados.',
        };
    }

    const canonicalUrl = `https://${ALLOWED_MY_ROTARY_HOST}${parsed.pathname}${parsed.search}`;

    return {
        ok: true,
        criteria: {
            mode: 'url',
            searchUrl: canonicalUrl,
            clubName,
            meetingLocation,
            city,
            country,
            latitude: hasValidCoords ? lat : null,
            longitude: hasValidCoords ? lng : null,
            radiusKm,
            distance: distanceParam || radiusKm || 25,
            distanceUnit,
            clubType,
            rotaractType,
            meetingDay,
            meetingFormat,
            meetingLanguage,
        },
    };
};

/** Construye una URL oficial reproducible de My Rotary para una búsqueda por formulario. */
export const buildMyRotarySearchUrl = (criteria = {}) => {
    const params = new URLSearchParams();
    if (criteria.radiusKm) params.set('meetingLocationRange', String(Math.round(criteria.radiusKm)));
    params.set('clubName', criteria.clubName || '');
    if (criteria.distance) params.set('distance', String(criteria.distance));
    if (criteria.distanceUnit === 'mi') params.set('distanceUnits', 'mi');
    if (criteria.meetingLocation) params.set('meetingLocation', criteria.meetingLocation);
    if (criteria.latitude !== null && criteria.latitude !== undefined) params.set('meetingLocationLatitude', String(criteria.latitude));
    if (criteria.longitude !== null && criteria.longitude !== undefined) params.set('meetingLocationLongitude', String(criteria.longitude));
    if (criteria.clubType) params.set('clubType', criteria.clubType);
    if (criteria.rotaractType) params.set('organizationBase', criteria.rotaractType);
    if (criteria.meetingDay) params.set('weekday', criteria.meetingDay);
    if (criteria.meetingFormat) params.set('meetingType', criteria.meetingFormat);
    if (criteria.meetingLanguage) params.set('meetingLang', criteria.meetingLanguage);
    return `https://${ALLOWED_MY_ROTARY_HOST}/es/domui/club-search?${params.toString()}`;
};

/** Construye el payload `putData` exacto que espera `findClubsSearch` en My Rotary. */
export const buildFindClubsPayload = (criteria = {}) => ({
    clubName: cleanStr(criteria.clubName, 120),
    meetingLocation: {
        latitude: Number.isFinite(Number(criteria.latitude)) ? Number(criteria.latitude) : 0,
        longitude: Number.isFinite(Number(criteria.longitude)) ? Number(criteria.longitude) : 0,
    },
    unit: 1,
    distance: criteria.latitude || criteria.longitude ? Number(criteria.radiusKm || 25) : 0,
    clubTypes: criteria.clubType ? [criteria.clubType] : [],
    rotaractType: cleanStr(criteria.rotaractType, 40),
    meetingDay: cleanStr(criteria.meetingDay, 30),
    meetingFormat: cleanStr(criteria.meetingFormat, 30),
    meetingLanguage: cleanStr(criteria.meetingLanguage, 60),
});

/**
 * Normaliza un club individual devuelto por el buscador de My Rotary.
 * Nunca inventa identificadores, enlaces ni campos no disponibles.
 */
export const normalizeSearchResultItem = (raw = {}, { pageFound = 1, searchUrl = '', extractedAt = new Date().toISOString() } = {}) => {
    const uuid = isClubUuid(raw.id) ? String(raw.id).toLowerCase() : null;
    const url = uuid ? myRotaryUrl(uuid) : null;
    const meetings = Array.isArray(raw.meetings) ? raw.meetings : [];
    const primaryMeeting = meetings[0] || {};
    const phys = Array.isArray(raw.physicalAddress) ? raw.physicalAddress[0] || {} : {};

    const city = cleanStr(primaryMeeting.city || phys.city, 100);
    const state = cleanStr(primaryMeeting.state || phys.state || phys.internationalProvince, 100);
    const country = cleanStr(primaryMeeting.country || phys.country, 100);
    const clubNumber = cleanStr(raw.clubNfid || raw.riClubId, 20).replace(/\D/g, '');
    const districtRaw = raw.district?.riDistrictId ?? raw.districtNumber ?? raw.district ?? null;
    const districtNum = districtRaw !== null && districtRaw !== '' ? Number(String(districtRaw).replace(/\D/g, '')) : null;
    const district = Number.isInteger(districtNum) && districtNum >= 1000 && districtNum <= 9999 ? districtNum : null;

    const rawType = cleanStr(raw.type, 80);
    const clubType = normalizeClubTypeKey(rawType);

    return {
        uuid,
        url,
        name: cleanStr(raw.name, 160),
        fullName: cleanStr(raw.fullName, 220),
        clubType,
        clubTypeLabel: rawType || (clubType === 'rotaract' ? 'Rotaract Club' : clubType === 'satellite' ? 'Satellite Club' : 'Rotary Club'),
        city,
        state,
        country,
        district,
        clubNumber,
        meetingDay: cleanStr(primaryMeeting.weekday, 30),
        meetingTime: cleanStr(primaryMeeting.time, 30),
        meetingFormat: cleanStr(primaryMeeting.type, 40),
        language: cleanStr(primaryMeeting.languageName, 60),
        latitude: numOrNull(primaryMeeting.latitude),
        longitude: numOrNull(primaryMeeting.longitude),
        searchUrl: cleanStr(searchUrl, 2048),
        extractedAt,
        pageFound: Number(pageFound) || 1,
    };
};

/**
 * Elimina duplicados conservando la primera aparición.
 * Claves: uuid → URL normalizada → número oficial de club → nombre+ciudad+tipo.
 */
export const deduplicateSearchResults = (items = []) => {
    const seen = new Set();
    const unique = [];
    let duplicatesRemoved = 0;

    for (const item of items) {
        if (!item || (!item.uuid && !item.name)) continue;
        const keys = [];
        if (item.uuid) keys.push(`uuid:${item.uuid.toLowerCase()}`);
        if (item.url) keys.push(`url:${item.url.toLowerCase().replace(/\/+$/, '')}`);
        if (item.clubNumber) keys.push(`num:${item.clubNumber}`);
        if (!keys.length) keys.push(`name:${plain(item.name)}|${plain(item.city)}|${item.clubType}`);

        if (keys.some(k => seen.has(k))) {
            duplicatesRemoved += 1;
            continue;
        }
        for (const k of keys) seen.add(k);
        unique.push(item);
    }

    return { items: unique, duplicatesRemoved };
};

const stripClubPrefix = (name) => plain(name)
    .replace(/^(club rotario|rotary club of|rotary club|club rotaract|rotaract club of|rotaract club|club satelite|satellite club of|satellite club)\s+/i, '')
    .trim();

/**
 * Compara resultados extraídos contra el directorio CRM existente (RotaryClubCard + DistrictClubProfile).
 * Orden de prioridad:
 * 1. Número oficial de club
 * 2. Identificador de My Rotary (uuid)
 * 3. URL normalizada
 * 4. Nombre + ubicación como señal adicional (coincidencia posible)
 */
export const matchSearchItemsAgainstCrm = (items = [], existingCards = [], catalogRows = []) => {
    const cardByNumber = new Map();
    const cardByUuid = new Map();
    const cardByUrl = new Map();
    const cardByNameLoc = new Map();

    for (const c of existingCards) {
        const num = String(c.data?.clubNumber || '').replace(/\D/g, '');
        if (num) cardByNumber.set(num, c);
        if (c.uuid) cardByUuid.set(String(c.uuid).toLowerCase(), c);
        const u = (c.url || myRotaryUrl(c.uuid) || '').toLowerCase().replace(/\/+$/, '');
        if (u) cardByUrl.set(u, c);
        const key = `${stripClubPrefix(c.data?.name)}|${plain(c.data?.city)}|${plain(c.data?.country)}|${c.data?.type || 'rotary'}`;
        if (stripClubPrefix(c.data?.name)) cardByNameLoc.set(key, c);
    }

    const catByNumber = new Map();
    const catByNameLoc = new Map();
    for (const r of catalogRows) {
        if (r.mergedIntoId) continue;
        const num = String(r.rotaryInternationalId || '').replace(/\D/g, '');
        if (num) catByNumber.set(num, r);
        const key = `${stripClubPrefix(r.shortName || r.officialName)}|${plain(r.city)}|${plain(r.country)}|${r.organizationType || 'rotary'}`;
        if (stripClubPrefix(r.shortName || r.officialName)) catByNameLoc.set(key, r);
    }

    let newCount = 0;
    let existingCount = 0;

    const matched = items.map((item) => {
        const normUrl = (item.url || '').toLowerCase().replace(/\/+$/, '');
        const normNameKey = `${stripClubPrefix(item.name)}|${plain(item.city)}|${plain(item.country)}|${item.clubType}`;

        let card = null;
        let matchReason = null;

        if (item.clubNumber && cardByNumber.has(item.clubNumber)) {
            card = cardByNumber.get(item.clubNumber);
            matchReason = 'club_number';
        } else if (item.uuid && cardByUuid.has(item.uuid.toLowerCase())) {
            card = cardByUuid.get(item.uuid.toLowerCase());
            matchReason = 'my_rotary_uuid';
        } else if (normUrl && cardByUrl.has(normUrl)) {
            card = cardByUrl.get(normUrl);
            matchReason = 'normalized_url';
        } else if (cardByNameLoc.has(normNameKey)) {
            card = cardByNameLoc.get(normNameKey);
            matchReason = 'name_location';
        }

        if (card) {
            existingCount += 1;
            const hasUrl = Boolean(card.uuid || card.url);
            const crmStatus = matchReason === 'name_location' && !hasUrl
                ? 'possible_match'
                : !hasUrl
                    ? 'existing_no_url'
                    : 'existing';
            return {
                ...item,
                district: item.district || card.data?.district || null,
                crmStatus,
                matchReason,
                matchedCardId: card.id,
                matchedProfileId: card.profileId || null,
                matchedClubName: card.data?.name || '',
                matchedUrl: card.url || myRotaryUrl(card.uuid),
            };
        }

        const cat = (item.clubNumber && catByNumber.get(item.clubNumber)) || catByNameLoc.get(normNameKey) || null;
        if (cat) {
            existingCount += 1;
            const isExact = Boolean(item.clubNumber && catByNumber.has(item.clubNumber));
            return {
                ...item,
                district: item.district || (cat.districtNumber ? Number(cat.districtNumber) : null),
                crmStatus: isExact ? 'existing_no_url' : 'possible_match',
                matchReason: isExact ? 'catalog_club_number' : 'catalog_name_location',
                matchedCardId: null,
                matchedProfileId: cat.id,
                matchedClubName: cat.shortName || cat.officialName || '',
                matchedUrl: null,
            };
        }

        newCount += 1;
        return {
            ...item,
            crmStatus: 'new',
            matchReason: null,
            matchedCardId: null,
            matchedProfileId: null,
            matchedClubName: null,
            matchedUrl: null,
        };
    });

    return { items: matched, newCount, existingCount };
};

/** Compara una consulta nueva contra una búsqueda anterior del historial. */
export const diffSearchRuns = (previousItems = [], currentItems = []) => {
    const keyOf = (x) => (x.uuid ? `u:${x.uuid}` : x.clubNumber ? `n:${x.clubNumber}` : `k:${plain(x.name)}|${plain(x.city)}`);
    const prevMap = new Map(previousItems.map(x => [keyOf(x), x]));
    const currMap = new Map(currentItems.map(x => [keyOf(x), x]));

    const added = currentItems.filter(x => !prevMap.has(keyOf(x)));
    const removed = previousItems.filter(x => !currMap.has(keyOf(x)));
    const unchanged = currentItems.filter(x => prevMap.has(keyOf(x)));

    return {
        addedCount: added.length,
        removedCount: removed.length,
        unchangedCount: unchanged.length,
        added,
        removed,
    };
};

/** Genera texto plano de enlaces (una URL por línea) o nombre + URL. */
export const formatLinksForCopy = (items = [], { includeNames = false } = {}) => {
    const valid = items.filter(i => i?.url);
    if (!includeNames) return valid.map(i => i.url).join('\n');
    return valid.map(i => `${i.name || 'Club'} — ${i.url}`).join('\n');
};

const REGION_HEADERS = new Set([
    'norteamerica', 'centroamerica', 'sudamerica', 'suramerica', 'latinoamerica',
    'america del norte', 'america central', 'america del sur', 'america latina',
    'caribe', 'el caribe', 'europa', 'asia', 'africa', 'oceania',
]);

/**
 * Interpreta un listado pegado de múltiples ciudades (con viñetas, numeración,
 * saltos de línea o comas). Ignora encabezados de región y detecta si una línea
 * trae un encabezado de país (ej. "Canadá: 665 clubes (marzo de 2026)").
 */
export const parseMultiCityInput = (rawText = '', countryNames = []) => {
    const text = String(rawText || '');
    if (!text.trim()) return { cities: [], detectedCountry: null };

    const countryLookup = new Map();
    for (const c of countryNames) {
        const norm = plain(c);
        if (norm) countryLookup.set(norm, c);
    }

    const rawLines = text.includes('\n')
        ? text.split(/\r?\n/)
        : text.split(/[;,]+/);

    let detectedCountry = null;
    const seen = new Set();
    const cities = [];

    for (const rawLine of rawLines) {
        // Quitar viñetas, numeración inicial y espacios extra
        let line = rawLine
            .replace(/^[\s•·▪▫◦‣⁃\-–—*✓✔→]+/, '')
            .replace(/^\d+[.)]\s+/, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (!line || line.length < 2) continue;

        const normFull = plain(line);
        if (REGION_HEADERS.has(normFull)) continue;

        // Detectar encabezado de país tipo "Canadá: 665 clubes (marzo de 2026)" o "Canadá"
        const beforeColon = line.includes(':') ? line.split(':')[0].trim() : line;
        const normBeforeColon = plain(beforeColon);
        if (countryLookup.has(normBeforeColon)) {
            if (!detectedCountry) detectedCountry = countryLookup.get(normBeforeColon);
            continue;
        }
        // También ignorar líneas tipo "665 clubes (marzo de 2026)" si tienen conteo de clubes
        if (/\b\d+\s+club(es)?\b/i.test(line)) continue;

        // Limpiar paréntesis informativos finales (ej. "Toronto (39 clubes)")
        line = line.replace(/\s*\([^)]*\)\s*$/, '').trim();
        if (!line || line.length < 2) continue;

        const key = plain(line);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        cities.push(line.slice(0, 100));
    }

    return { cities: cities.slice(0, 80), detectedCountry };
};
