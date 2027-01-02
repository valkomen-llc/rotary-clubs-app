// ════════════════════════════════════════════════════════════════════
// Conector del buscador público de clubes de My Rotary
//
// Utiliza el endpoint público de consulta del buscador oficial:
//   POST https://my-api.rotary.org/api/domui/organizationwf/findClubsSearch
//
// Reglas de seguridad y estabilidad:
// - Host fijo y autorizado (sin redirecciones, sin SSRF).
// - Sin credenciales personales de My Rotary.
// - Sin evasión de CAPTCHA, autenticación o límites de tasa.
// - Control de concurrencia, pausas razonables y reintentos acotados.
// ════════════════════════════════════════════════════════════════════
import { ClubReadError } from './rotaryClubReader.js';
import { kmBetween } from './rotaryClubCardSpec.js';
import {
    DEFAULT_PAGE_SIZE,
    MAX_SEARCH_PAGES,
    buildFindClubsPayload,
    buildMyRotarySearchUrl,
    deduplicateSearchResults,
    milesToKm,
    normalizeClubTypeParam,
    normalizeLanguageParam,
    normalizeMeetingFormatParam,
    normalizeSearchResultItem,
    normalizeWeekdayParam,
    parseMyRotarySearchUrl,
} from './myRotarySearchSpec.js';

const SEARCH_ENDPOINT = 'https://my-api.rotary.org/api/domui/organizationwf/findClubsSearch';
const GEOCODE_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_CONCURRENT_REQUESTS = 3;
const RETRY_DELAYS_MS = [500, 1200];

let _inFlight = 0;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const withConcurrencyGuard = async (fn) => {
    if (_inFlight >= MAX_CONCURRENT_REQUESTS) {
        throw new ClubReadError(429, 'Hay demasiadas consultas simultáneas a My Rotary en curso. Espera unos segundos e intenta de nuevo.');
    }
    _inFlight += 1;
    try {
        return await fn();
    } finally {
        _inFlight = Math.max(0, _inFlight - 1);
    }
};

/** Calcula un radio razonable (10–50 km) a partir del boundingbox de Nominatim. */
export const radiusFromBoundingBox = (bbox) => {
    if (!Array.isArray(bbox) || bbox.length < 4) return 25;
    const [south, north, west, east] = bbox.map(Number);
    if (![south, north, west, east].every(Number.isFinite)) return 25;
    const diagKm = kmBetween({ lat: south, lng: west }, { lat: north, lng: east });
    // Mitad de la diagonal con pequeño margen urbano, acotado entre 10 y 50 km.
    const half = Math.round((diagKm / 2) * 1.15);
    if (!Number.isFinite(half) || half <= 0) return 25;
    return Math.max(10, Math.min(50, half));
};

const shapeNominatimPlace = (item, fallbackCity = '', fallbackCountry = '') => {
    const lat = Number(item?.lat);
    const lng = Number(item?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const addr = item.address || {};
    const city = String(addr.city || addr.town || addr.village || addr.municipality || addr.county || fallbackCity || '').trim();
    const state = String(addr.state || addr.region || addr.province || '').trim();
    const country = String(addr.country || fallbackCountry || '').trim();
    const countryCode = String(addr.country_code || '').toUpperCase();
    const label = [city, state && state !== city ? state : '', country].filter(Boolean).join(', ') || String(item.display_name || '');
    return {
        label,
        displayName: String(item.display_name || label),
        city: city || fallbackCity || '',
        state,
        country,
        countryCode,
        latitude: lat,
        longitude: lng,
        suggestedRadiusKm: radiusFromBoundingBox(item.boundingbox),
    };
};

/**
 * Sugerencias de ciudades/lugares para autocompletado en Modalidad B.
 * Permite escribir sólo la ciudad y detectar automáticamente el país y el radio.
 */
export const suggestLocations = async ({ query = '', country = '' }, { fetchImpl = fetch } = {}) => {
    const q = String([query, country].filter(Boolean).join(', ')).trim();
    if (q.length < 2) return [];

    const url = new URL(GEOCODE_ENDPOINT);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '6');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', 'es,en');
    url.searchParams.set('q', q);

    let res;
    try {
        res = await fetchImpl(url.toString(), {
            headers: {
                Accept: 'application/json',
                'User-Agent': 'ClubPlatformForRotary/1.0 (CRM Directory Search)',
            },
            redirect: 'error',
            signal: AbortSignal.timeout(8_000),
        });
    } catch {
        return [];
    }

    if (!res.ok) return [];
    let list = [];
    try { list = JSON.parse(await res.text()); } catch { list = []; }
    if (!Array.isArray(list)) return [];

    const seen = new Set();
    const out = [];
    for (const raw of list) {
        const shaped = shapeNominatimPlace(raw, '', country);
        if (!shaped) continue;
        const key = `${shaped.label.toLowerCase()}|${shaped.countryCode}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(shaped);
    }
    return out;
};

/**
 * Resuelve coordenadas públicas (lat/lng) para una ciudad y país cuando la
 * búsqueda se inicia desde el formulario de Club Platform (Modalidad B) o
 * cuando una URL trae `meetingLocation` sin lat/lng.
 */
export const geocodeLocation = async ({ city = '', country = '', query = '' }, { fetchImpl = fetch } = {}) => {
    const q = String(query || [city, country].filter(Boolean).join(', ')).trim();
    if (!q) return null;

    const url = new URL(GEOCODE_ENDPOINT);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '1');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', 'es,en');
    url.searchParams.set('q', q);

    let res;
    try {
        res = await fetchImpl(url.toString(), {
            headers: {
                Accept: 'application/json',
                'User-Agent': 'ClubPlatformForRotary/1.0 (CRM Directory Search)',
            },
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
        });
    } catch (e) {
        console.warn('[my-rotary-search] geocode error:', e?.message);
        throw new ClubReadError(503, 'No fue posible resolver la ubicación solicitada en este momento. Intenta de nuevo o pega la URL directa de My Rotary.');
    }

    if (!res.ok) {
        throw new ClubReadError(503, 'El servicio de geolocalización no respondió correctamente. Intenta de nuevo o usa la modalidad por URL.');
    }

    let list = [];
    try { list = JSON.parse(await res.text()); } catch { list = []; }
    const first = Array.isArray(list) ? list[0] : null;
    if (!first) return null;

    return shapeNominatimPlace(first, city, country);
};

/**
 * Prepara y valida los criterios para Modalidad A (URL) o Modalidad B (Formulario).
 */
export const prepareSearchCriteria = async (input = {}, { fetchImpl = fetch } = {}) => {
    const mode = input.mode === 'form' ? 'form' : 'url';

    if (mode === 'url') {
        const parsed = parseMyRotarySearchUrl(input.url);
        if (!parsed.ok) throw new ClubReadError(400, parsed.error);
        const c = { ...parsed.criteria };

        if ((c.latitude === null || c.longitude === null) && c.meetingLocation) {
            const geo = await geocodeLocation({ query: c.meetingLocation }, { fetchImpl });
            if (!geo) {
                throw new ClubReadError(422, `No se encontraron coordenadas para «${c.meetingLocation}». Copia la URL después de ejecutar la búsqueda en My Rotary.`);
            }
            c.latitude = geo.latitude;
            c.longitude = geo.longitude;
            if (!c.city && geo.city) c.city = geo.city;
            if (!c.country && geo.country) c.country = geo.country;
        }
        return c;
    }

    // Modalidad B — Búsqueda desde Club Platform
    let country = String(input.country || '').trim();
    let city = String(input.city || '').trim();
    const clubName = String(input.clubName || '').trim();
    const clubType = normalizeClubTypeParam(input.clubType);
    const meetingDay = normalizeWeekdayParam(input.meetingDay);
    const meetingFormat = normalizeMeetingFormatParam(input.meetingFormat);
    const meetingLanguage = normalizeLanguageParam(input.meetingLanguage);
    const distanceUnit = input.distanceUnit === 'mi' ? 'mi' : 'km';
    const isAutoDistance = input.distanceMode === 'auto';
    const rawDist = Number(input.distance || 25);
    let distance = Number.isFinite(rawDist) && rawDist > 0 ? Math.min(500, Math.max(1, rawDist)) : 25;
    let radiusKm = distanceUnit === 'mi' ? Math.min(1000, milesToKm(distance)) : distance;

    if (!city && !country && !clubName && !clubType && !meetingDay && !meetingFormat && !meetingLanguage) {
        throw new ClubReadError(400, 'Ingresa al menos una ubicación (ciudad/país) o un criterio de búsqueda.');
    }

    const passedLat = input.latitude !== null && input.latitude !== undefined && input.latitude !== '' ? Number(input.latitude) : null;
    const passedLng = input.longitude !== null && input.longitude !== undefined && input.longitude !== '' ? Number(input.longitude) : null;
    const hasPassedCoords = passedLat !== null && passedLng !== null && Number.isFinite(passedLat) && Number.isFinite(passedLng) && Math.abs(passedLat) <= 90 && Math.abs(passedLng) <= 180;

    let latitude = hasPassedCoords ? passedLat : null;
    let longitude = hasPassedCoords ? passedLng : null;
    let suggestedRadiusKm = Number.isFinite(Number(input.suggestedRadiusKm)) && Number(input.suggestedRadiusKm) > 0 ? Number(input.suggestedRadiusKm) : null;
    let meetingLocation = [city, country].filter(Boolean).join(', ');

    if ((city || country) && (!hasPassedCoords || !country || (isAutoDistance && !suggestedRadiusKm))) {
        const geo = await geocodeLocation({ city, country }, { fetchImpl });
        if (!geo && !hasPassedCoords) {
            throw new ClubReadError(422, `No se pudo ubicar «${meetingLocation}». Verifica el nombre de la ciudad y país o usa la modalidad por URL.`);
        }
        if (geo) {
            if (!hasPassedCoords) {
                latitude = geo.latitude;
                longitude = geo.longitude;
            }
            if (!country && geo.country) country = geo.country;
            if (!city && geo.city) city = geo.city;
            if (!suggestedRadiusKm) suggestedRadiusKm = geo.suggestedRadiusKm;
            meetingLocation = [city, country].filter(Boolean).join(', ') || geo.displayName;
        }
    }

    if (isAutoDistance && suggestedRadiusKm) {
        radiusKm = suggestedRadiusKm;
        distance = distanceUnit === 'mi' ? Math.max(1, Math.round(suggestedRadiusKm / 1.60934)) : suggestedRadiusKm;
    }

    const criteria = {
        mode: 'form',
        clubName,
        meetingLocation,
        city,
        country,
        latitude,
        longitude,
        radiusKm: latitude !== null ? radiusKm : 0,
        distance: latitude !== null ? distance : 0,
        distanceUnit,
        clubType,
        rotaractType: '',
        meetingDay,
        meetingFormat,
        meetingLanguage,
        searchUrl: '',
    };
    criteria.searchUrl = buildMyRotarySearchUrl(criteria);
    return criteria;
};

/**
 * Consulta una página específica del buscador público de My Rotary.
 * Incluye reintentos acotados para fallos transitorios y respeta bloqueos/límites.
 */
export const fetchMyRotarySearchPage = async (criteria, pageNumber = 1, { pageSize = DEFAULT_PAGE_SIZE, fetchImpl = fetch } = {}) => {
    const page = Math.max(1, Math.min(MAX_SEARCH_PAGES, Number(pageNumber) || 1));
    const size = Math.max(1, Math.min(25, Number(pageSize) || DEFAULT_PAGE_SIZE));
    const putData = buildFindClubsPayload(criteria);
    const extractedAt = new Date().toISOString();

    return withConcurrencyGuard(async () => {
        let lastError = null;
        for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
            if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1]);
            let res;
            try {
                res = await fetchImpl(SEARCH_ENDPOINT, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                    },
                    redirect: 'error',
                    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                    body: JSON.stringify({
                        data: {
                            pageNumber: page,
                            pageSize: size,
                            putData,
                            apiMethod: 'post',
                        },
                    }),
                });
            } catch (e) {
                lastError = new ClubReadError(503, `My Rotary no respondió en la página ${page}. Intenta reintentar esa página.`);
                console.warn(`[my-rotary-search] page ${page} attempt ${attempt + 1} network error:`, e?.message);
                continue;
            }

            if ([401, 403, 429].includes(res.status)) {
                throw new ClubReadError(
                    503,
                    'My Rotary limitó o no permitió la consulta automática en este momento. No se intenta evadir restricciones; espera unos minutos o usa la carga manual de enlaces.',
                );
            }

            if (res.status >= 500) {
                lastError = new ClubReadError(503, `My Rotary devolvió error temporal (${res.status}) en la página ${page}.`);
                continue;
            }

            if (!res.ok) {
                throw new ClubReadError(422, `My Rotary rechazó los criterios de consulta (HTTP ${res.status}).`);
            }

            let json = null;
            try {
                json = JSON.parse(await res.text());
            } catch {
                lastError = new ClubReadError(503, `Respuesta inesperada de My Rotary en la página ${page}.`);
                continue;
            }

            const wf = json?.wfRes || json || {};
            const totalCount = Math.max(0, Number(wf.totalCount) || 0);
            const rawList = Array.isArray(wf.findClubInfo) ? wf.findClubInfo : [];
            const totalPages = totalCount > 0 ? Math.min(MAX_SEARCH_PAGES, Math.ceil(totalCount / size)) : 0;

            const items = rawList.map(raw => normalizeSearchResultItem(raw, {
                pageFound: page,
                searchUrl: criteria.searchUrl || buildMyRotarySearchUrl(criteria),
                extractedAt,
            }));

            return {
                pageNumber: page,
                pageSize: size,
                totalCount,
                totalPages,
                rawCount: rawList.length,
                items,
            };
        }

        throw lastError || new ClubReadError(503, `No se pudo leer la página ${page} en My Rotary.`);
    });
};

/**
 * Ejecuta la extracción paginada completa (útil para pruebas, CLI y consultas por lote).
 * Nunca marca `status = 'completed'` si faltó alguna página por error.
 */
export const runFullMyRotarySearch = async (criteria, { pageSize = DEFAULT_PAGE_SIZE, delayMs = 250, fetchImpl = fetch, onProgress = null } = {}) => {
    const allRaw = [];
    const failedPages = [];
    let pagesProcessed = 0;

    const first = await fetchMyRotarySearchPage(criteria, 1, { pageSize, fetchImpl });
    pagesProcessed = 1;
    allRaw.push(...first.items);

    const pagesExpected = first.totalPages;
    if (onProgress) onProgress({ page: 1, pagesExpected, totalCount: first.totalCount, collected: allRaw.length });

    for (let p = 2; p <= pagesExpected; p += 1) {
        if (delayMs > 0) await sleep(delayMs);
        try {
            const pageRes = await fetchMyRotarySearchPage(criteria, p, { pageSize, fetchImpl });
            pagesProcessed += 1;
            allRaw.push(...pageRes.items);
            if (onProgress) onProgress({ page: p, pagesExpected, totalCount: first.totalCount, collected: allRaw.length });
        } catch (err) {
            failedPages.push({ page: p, error: err?.message || 'Error al leer la página' });
        }
    }

    const { items, duplicatesRemoved } = deduplicateSearchResults(allRaw);
    const status = failedPages.length > 0 ? 'partial' : 'completed';

    return {
        status,
        totalCount: first.totalCount,
        pagesExpected,
        pagesProcessed,
        failedPages,
        duplicatesRemoved,
        items,
    };
};
