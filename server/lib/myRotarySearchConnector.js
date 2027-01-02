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

    const lat = Number(first.lat);
    const lng = Number(first.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    return {
        latitude: lat,
        longitude: lng,
        displayName: String(first.display_name || q),
        city: first.address?.city || first.address?.town || first.address?.village || first.address?.municipality || city || '',
        country: first.address?.country || country || '',
    };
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
    const country = String(input.country || '').trim();
    const city = String(input.city || '').trim();
    const clubName = String(input.clubName || '').trim();
    const clubType = normalizeClubTypeParam(input.clubType);
    const meetingDay = normalizeWeekdayParam(input.meetingDay);
    const meetingFormat = normalizeMeetingFormatParam(input.meetingFormat);
    const meetingLanguage = normalizeLanguageParam(input.meetingLanguage);
    const distanceUnit = input.distanceUnit === 'mi' ? 'mi' : 'km';
    const rawDist = Number(input.distance || 25);
    const distance = Number.isFinite(rawDist) && rawDist > 0 ? Math.min(500, Math.max(1, rawDist)) : 25;
    const radiusKm = distanceUnit === 'mi' ? Math.min(1000, milesToKm(distance)) : distance;

    if (!city && !country && !clubName && !clubType && !meetingDay && !meetingFormat && !meetingLanguage) {
        throw new ClubReadError(400, 'Ingresa al menos una ubicación (ciudad/país) o un criterio de búsqueda.');
    }

    let latitude = null;
    let longitude = null;
    let meetingLocation = [city, country].filter(Boolean).join(', ');

    if (city || country) {
        const geo = await geocodeLocation({ city, country }, { fetchImpl });
        if (!geo) {
            throw new ClubReadError(422, `No se pudo ubicar «${meetingLocation}». Verifica el nombre de la ciudad y país o usa la modalidad por URL.`);
        }
        latitude = geo.latitude;
        longitude = geo.longitude;
        if (!meetingLocation) meetingLocation = geo.displayName;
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
