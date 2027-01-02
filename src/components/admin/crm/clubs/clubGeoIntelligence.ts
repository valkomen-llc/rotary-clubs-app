// ════════════════════════════════════════════════════════════════════
// Inteligencia geográfica del directorio de clubes (v4.1493.0)
//
// - Clasificación de países por continente (español e inglés + fallback por coordenadas).
// - Proyección equirectangular 1000×500 y viewBoxes de zoom por continente.
// - Siluetas continentales SVG para el mapa dot-matrix (sin API keys externas).
// - Agregaciones en vivo: continentes, países, distritos, ciudades,
//   correo electrónico, WhatsApp válido y estado del período.
// ════════════════════════════════════════════════════════════════════
import { coordsOf, plain } from '../../../../../server/lib/rotaryClubCardSpec.js';
import type { ClubCard } from './clubsApi';

export type ContinentId =
    | 'north_america'
    | 'central_america'
    | 'south_america'
    | 'europe'
    | 'asia'
    | 'africa'
    | 'oceania';

export interface ContinentMeta {
    id: ContinentId;
    label: string;
    shortLabel: string;
    color: string;
    center: { lat: number; lng: number };
    viewBox: [number, number, number, number];
}

export const CONTINENTS: ContinentMeta[] = [
    { id: 'north_america', label: 'Norteamérica', shortLabel: 'Norteamérica', color: '#0067C8', center: { lat: 41, lng: -100 }, viewBox: [70, 35, 340, 200] },
    { id: 'central_america', label: 'Centroamérica y Caribe', shortLabel: 'Centroamérica', color: '#0EA5E9', center: { lat: 15, lng: -80 }, viewBox: [195, 165, 190, 115] },
    { id: 'south_america', label: 'Sudamérica', shortLabel: 'Sudamérica', color: '#7C3AED', center: { lat: -15, lng: -60 }, viewBox: [225, 215, 210, 225] },
    { id: 'europe', label: 'Europa', shortLabel: 'Europa', color: '#10B981', center: { lat: 50, lng: 14 }, viewBox: [445, 55, 200, 130] },
    { id: 'asia', label: 'Asia', shortLabel: 'Asia', color: '#F59E0B', center: { lat: 32, lng: 95 }, viewBox: [580, 65, 340, 235] },
    { id: 'africa', label: 'África', shortLabel: 'África', color: '#EC4899', center: { lat: 4, lng: 20 }, viewBox: [425, 165, 230, 220] },
    { id: 'oceania', label: 'Oceanía', shortLabel: 'Oceanía', color: '#14B8A6', center: { lat: -24, lng: 138 }, viewBox: [760, 255, 220, 165] },
];

export const CONTINENT_MAP: Record<ContinentId, ContinentMeta> = Object.fromEntries(
    CONTINENTS.map(c => [c.id, c]),
) as Record<ContinentId, ContinentMeta>;

export const GLOBAL_VIEWBOX: [number, number, number, number] = [20, 25, 960, 440];

const COUNTRY_CONTINENT_RULES: Array<[ContinentId, string[]]> = [
    ['north_america', ['united states', 'estados unidos', 'usa', 'us', 'canada', 'mexico', 'bermuda', 'greenland', 'groenlandia']],
    ['central_america', [
        'guatemala', 'belize', 'belice', 'honduras', 'el salvador', 'nicaragua', 'costa rica', 'panama',
        'cuba', 'jamaica', 'haiti', 'dominican republic', 'republica dominicana', 'puerto rico', 'bahamas',
        'barbados', 'trinidad and tobago', 'trinidad y tobago', 'aruba', 'curacao', 'curazao', 'cayman',
        'saint lucia', 'santa lucia', 'antigua', 'grenada', 'granada', 'dominica', 'martinique', 'guadeloupe', 'virgin islands',
    ]],
    ['south_america', [
        'colombia', 'brazil', 'brasil', 'argentina', 'chile', 'peru', 'ecuador', 'venezuela',
        'bolivia', 'paraguay', 'uruguay', 'guyana', 'suriname', 'surinam', 'french guiana',
    ]],
    ['europe', [
        'spain', 'espana', 'france', 'francia', 'italy', 'italia', 'germany', 'alemania', 'united kingdom', 'reino unido',
        'england', 'scotland', 'wales', 'ireland', 'irlanda', 'portugal', 'netherlands', 'paises bajos', 'belgium', 'belgica',
        'switzerland', 'suiza', 'austria', 'sweden', 'suecia', 'norway', 'noruega', 'denmark', 'dinamarca', 'finland', 'finlandia',
        'poland', 'polonia', 'czech', 'chequia', 'hungary', 'hungria', 'romania', 'rumania', 'greece', 'grecia', 'ukraine', 'ucrania',
        'croatia', 'croacia', 'serbia', 'bulgaria', 'slovakia', 'slovenia', 'lithuania', 'latvia', 'estonia', 'iceland', 'islandia',
        'luxembourg', 'malta', 'cyprus', 'chipre', 'russia', 'rusia',
    ]],
    ['asia', [
        'japan', 'japon', 'india', 'south korea', 'korea', 'corea', 'philippines', 'filipinas', 'taiwan', 'thailand', 'tailandia',
        'china', 'hong kong', 'singapore', 'singapur', 'malaysia', 'malasia', 'indonesia', 'vietnam', 'pakistan', 'bangladesh',
        'sri lanka', 'nepal', 'turkey', 'turquia', 'israel', 'united arab emirates', 'emiratos', 'saudi', 'lebanon', 'libano',
        'jordan', 'jordania', 'kazakhstan', 'mongolia', 'cambodia', 'myanmar',
    ]],
    ['africa', [
        'south africa', 'sudafrica', 'nigeria', 'kenya', 'kenia', 'egypt', 'egipto', 'morocco', 'marruecos', 'ghana',
        'uganda', 'tanzania', 'ethiopia', 'etiopia', 'tunisia', 'tunez', 'algeria', 'argelia', 'senegal', 'cameroon',
        'zimbabwe', 'zambia', 'namibia', 'botswana', 'angola', 'mozambique', 'madagascar', 'mauritius', 'rwanda', 'ivory coast',
    ]],
    ['oceania', [
        'australia', 'new zealand', 'nueva zelanda', 'fiji', 'fiyi', 'papua new guinea', 'samoa', 'tonga', 'vanuatu', 'guam', 'new caledonia',
    ]],
];

const COUNTRY_LOOKUP = new Map<string, ContinentId>();
for (const [continent, names] of COUNTRY_CONTINENT_RULES) {
    for (const n of names) COUNTRY_LOOKUP.set(plain(n), continent);
}

/** Clasifica un país (o coordenadas) en su continente. */
export const continentOf = (country?: string | null, coords?: { lat: number; lng: number } | null): ContinentId => {
    const norm = plain(country);
    if (norm) {
        if (COUNTRY_LOOKUP.has(norm)) return COUNTRY_LOOKUP.get(norm)!;
        for (const [k, v] of COUNTRY_LOOKUP.entries()) {
            if (norm.includes(k) || k.includes(norm)) return v;
        }
    }
    if (coords) {
        const { lat, lng } = coords;
        if (lng < -30) {
            if (lat > 23) return 'north_america';
            if (lat >= 7) return 'central_america';
            return 'south_america';
        }
        if (lng >= -25 && lng <= 50 && lat >= 35) return 'europe';
        if (lng >= -20 && lng <= 55 && lat < 35) return 'africa';
        if (lng > 110 && lat < -8) return 'oceania';
        return 'asia';
    }
    return 'north_america';
};

/** Coordenadas aproximadas de respaldo para países cuando un club no trae lat/lng de reunión. */
const COUNTRY_FALLBACK_COORDS: Record<string, { lat: number; lng: number }> = {
    'estados unidos': { lat: 39.5, lng: -98.35 },
    'united states': { lat: 39.5, lng: -98.35 },
    canada: { lat: 54.0, lng: -102.0 },
    mexico: { lat: 23.6, lng: -102.5 },
    guatemala: { lat: 15.6, lng: -90.3 },
    belice: { lat: 17.2, lng: -88.5 },
    belize: { lat: 17.2, lng: -88.5 },
    honduras: { lat: 14.8, lng: -86.5 },
    'el salvador': { lat: 13.8, lng: -88.9 },
    nicaragua: { lat: 12.8, lng: -85.2 },
    'costa rica': { lat: 9.9, lng: -84.1 },
    panama: { lat: 8.6, lng: -80.2 },
    colombia: { lat: 4.6, lng: -74.1 },
    ecuador: { lat: -1.8, lng: -78.2 },
    peru: { lat: -9.2, lng: -75.0 },
    brasil: { lat: -14.2, lng: -51.9 },
    brazil: { lat: -14.2, lng: -51.9 },
    argentina: { lat: -35.4, lng: -64.0 },
    chile: { lat: -33.4, lng: -70.6 },
    venezuela: { lat: 6.4, lng: -66.6 },
    uruguay: { lat: -32.5, lng: -55.8 },
    paraguay: { lat: -23.4, lng: -58.4 },
    bolivia: { lat: -16.3, lng: -63.6 },
    espana: { lat: 40.4, lng: -3.7 },
    spain: { lat: 40.4, lng: -3.7 },
};

/** Proyección equirectangular a lienzo 1000×500. */
export const projectLatLng = (lat: number, lng: number): { x: number; y: number } => ({
    x: ((lng + 180) / 360) * 1000,
    y: ((90 - lat) / 180) * 500,
});

/**
 * Siluetas continentales simplificadas (proyección equirectangular 1000×500)
 * usadas como clipPath del patrón dot-matrix y contorno sutil de continentes.
 */
export const WORLD_CONTINENT_PATHS: Array<{ id: ContinentId; d: string }> = [
    // Norteamérica + Groenlandia
    {
        id: 'north_america',
        d: 'M 42,68 L 78,52 L 138,48 L 195,55 L 258,48 L 315,62 L 330,85 L 308,112 L 320,126 L 305,148 L 288,162 L 274,185 L 266,184 L 256,166 L 234,174 L 222,196 L 204,195 L 185,176 L 166,158 L 146,144 L 132,126 L 108,104 L 74,98 L 46,84 Z M 332,28 L 388,24 L 414,44 L 392,78 L 352,82 L 330,58 Z',
    },
    // Centroamérica y Caribe
    {
        id: 'central_america',
        d: 'M 222,196 L 240,196 L 252,208 L 268,218 L 282,226 L 275,232 L 256,226 L 240,214 L 225,204 Z M 262,190 L 296,192 L 304,200 L 274,200 Z M 306,198 L 326,200 L 322,208 L 304,206 Z',
    },
    // Sudamérica
    {
        id: 'south_america',
        d: 'M 282,226 L 316,222 L 354,238 L 396,262 L 408,292 L 390,334 L 362,374 L 332,418 L 312,434 L 302,418 L 298,374 L 286,334 L 272,292 L 272,256 Z',
    },
    // Europa + Reino Unido + Escandinavia
    {
        id: 'europe',
        d: 'M 468,142 L 484,122 L 504,114 L 520,104 L 530,82 L 556,64 L 584,68 L 578,94 L 598,96 L 616,112 L 604,136 L 576,144 L 556,154 L 542,148 L 528,158 L 516,146 L 494,152 L 474,156 Z M 474,104 L 492,102 L 496,120 L 478,122 Z',
    },
    // África + Madagascar
    {
        id: 'africa',
        d: 'M 464,174 L 516,166 L 566,174 L 596,192 L 616,228 L 634,242 L 618,284 L 604,322 L 578,358 L 550,372 L 532,344 L 522,302 L 502,268 L 468,254 L 452,224 L 454,196 Z M 628,312 L 640,308 L 636,342 L 624,338 Z',
    },
    // Asia + Japón + Sudeste Asiático
    {
        id: 'asia',
        d: 'M 604,136 L 616,112 L 624,78 L 686,62 L 764,60 L 848,70 L 908,82 L 892,114 L 866,136 L 856,164 L 832,188 L 806,208 L 788,236 L 768,224 L 752,202 L 732,218 L 714,234 L 694,202 L 672,188 L 648,208 L 622,206 L 606,184 L 598,162 Z M 876,142 L 894,136 L 898,166 L 880,174 Z M 788,248 L 826,252 L 856,264 L 848,274 L 806,266 L 782,258 Z',
    },
    // Oceanía (Australia + Nueva Zelanda)
    {
        id: 'oceania',
        d: 'M 812,312 L 864,296 L 906,314 L 916,354 L 892,384 L 848,376 L 814,362 L 804,336 Z M 942,386 L 958,378 L 964,404 L 946,412 Z',
    },
];

export interface ContinentStat {
    id: ContinentId;
    label: string;
    shortLabel: string;
    color: string;
    clubs: number;
    countries: number;
    districts: number;
    cities: number;
    withEmail: number;
    withWhatsapp: number;
    pct: number;
    lat: number;
    lng: number;
}

export interface CountryStat {
    name: string;
    continent: ContinentId;
    clubs: number;
    districts: number;
    cities: number;
    withEmail: number;
    withWhatsapp: number;
    pct: number;
    lat: number;
    lng: number;
}

export interface DistrictStat {
    district: number;
    country: string;
    continent: ContinentId;
    clubs: number;
    withEmail: number;
    withWhatsapp: number;
    pct: number;
}

export interface CityStat {
    key: string;
    city: string;
    state: string;
    country: string;
    continent: ContinentId;
    clubs: number;
    districts: number[];
    withEmail: number;
    withWhatsapp: number;
    lat: number;
    lng: number;
}

export interface ClubGeoStats {
    totalClubs: number;
    activeClubs: number;
    withEmail: number;
    emailPct: number;
    withWhatsapp: number;
    whatsappPct: number;
    withBoth: number;
    reachable: number;
    reachablePct: number;
    unreachable: number;
    upToDate: number;
    upToDatePct: number;
    byType: Record<'rotary' | 'rotaract' | 'satellite' | 'interact', number>;
    continents: ContinentStat[];
    countries: CountryStat[];
    districts: DistrictStat[];
    cities: CityStat[];
}

const isValidWhatsapp = (phone?: string | null) => /^\+\d{8,15}$/.test(String(phone || '').trim());

const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

/** Calcula todas las métricas geográficas y de contactabilidad en tiempo real. */
export const computeClubGeoStats = (cards: ClubCard[]): ClubGeoStats => {
    const totalClubs = cards.length;
    let activeClubs = 0;
    let withEmail = 0;
    let withWhatsapp = 0;
    let withBoth = 0;
    let reachable = 0;
    let upToDate = 0;
    const byType = { rotary: 0, rotaract: 0, satellite: 0, interact: 0 };

    const continentAcc = new Map<ContinentId, {
        clubs: number; countries: Set<string>; districts: Set<number>; cities: Set<string>;
        withEmail: number; withWhatsapp: number; latSum: number; lngSum: number; geoCount: number;
    }>();
    const countryAcc = new Map<string, {
        name: string; continent: ContinentId; clubs: number; districts: Set<number>; cities: Set<string>;
        withEmail: number; withWhatsapp: number; latSum: number; lngSum: number; geoCount: number;
    }>();
    const districtAcc = new Map<number, {
        district: number; countryCounts: Map<string, number>; continent: ContinentId;
        clubs: number; withEmail: number; withWhatsapp: number;
    }>();
    const cityAcc = new Map<string, {
        city: string; state: string; country: string; continent: ContinentId;
        clubs: number; districts: Set<number>; withEmail: number; withWhatsapp: number;
        latSum: number; lngSum: number; geoCount: number;
    }>();

    for (const card of cards) {
        const d = card.data;
        const hasEmail = Boolean(d.email && d.email.trim());
        const hasWa = isValidWhatsapp(d.phone);
        if (d.status === 'active') activeClubs += 1;
        if (hasEmail) withEmail += 1;
        if (hasWa) withWhatsapp += 1;
        if (hasEmail && hasWa) withBoth += 1;
        if (hasEmail || hasWa) reachable += 1;
        if (!card.needsCheck) upToDate += 1;
        if (d.type in byType) byType[d.type as keyof typeof byType] += 1;

        const pt = coordsOf(d);
        const cont = continentOf(d.country, pt);
        const countryName = String(d.country || 'Sin país').trim();
        const cityName = String(d.city || '').trim();
        const districtNum = d.district ? Number(d.district) : null;

        // Continente
        let ca = continentAcc.get(cont);
        if (!ca) {
            ca = { clubs: 0, countries: new Set(), districts: new Set(), cities: new Set(), withEmail: 0, withWhatsapp: 0, latSum: 0, lngSum: 0, geoCount: 0 };
            continentAcc.set(cont, ca);
        }
        ca.clubs += 1;
        if (countryName && countryName !== 'Sin país') ca.countries.add(plain(countryName));
        if (districtNum) ca.districts.add(districtNum);
        if (cityName) ca.cities.add(`${plain(cityName)}|${plain(countryName)}`);
        if (hasEmail) ca.withEmail += 1;
        if (hasWa) ca.withWhatsapp += 1;
        if (pt) { ca.latSum += pt.lat; ca.lngSum += pt.lng; ca.geoCount += 1; }

        // País
        const cKey = plain(countryName) || 'sin-pais';
        let co = countryAcc.get(cKey);
        if (!co) {
            co = { name: countryName, continent: cont, clubs: 0, districts: new Set(), cities: new Set(), withEmail: 0, withWhatsapp: 0, latSum: 0, lngSum: 0, geoCount: 0 };
            countryAcc.set(cKey, co);
        }
        co.clubs += 1;
        if (districtNum) co.districts.add(districtNum);
        if (cityName) co.cities.add(plain(cityName));
        if (hasEmail) co.withEmail += 1;
        if (hasWa) co.withWhatsapp += 1;
        if (pt) { co.latSum += pt.lat; co.lngSum += pt.lng; co.geoCount += 1; }

        // Distrito
        if (districtNum) {
            let di = districtAcc.get(districtNum);
            if (!di) {
                di = { district: districtNum, countryCounts: new Map(), continent: cont, clubs: 0, withEmail: 0, withWhatsapp: 0 };
                districtAcc.set(districtNum, di);
            }
            di.clubs += 1;
            di.countryCounts.set(countryName, (di.countryCounts.get(countryName) || 0) + 1);
            if (hasEmail) di.withEmail += 1;
            if (hasWa) di.withWhatsapp += 1;
        }

        // Ciudad
        if (cityName) {
            const ciKey = `${plain(cityName)}|${plain(countryName)}`;
            let ci = cityAcc.get(ciKey);
            if (!ci) {
                ci = { city: cityName, state: String(d.state || '').trim(), country: countryName, continent: cont, clubs: 0, districts: new Set(), withEmail: 0, withWhatsapp: 0, latSum: 0, lngSum: 0, geoCount: 0 };
                cityAcc.set(ciKey, ci);
            }
            ci.clubs += 1;
            if (districtNum) ci.districts.add(districtNum);
            if (hasEmail) ci.withEmail += 1;
            if (hasWa) ci.withWhatsapp += 1;
            if (pt) { ci.latSum += pt.lat; ci.lngSum += pt.lng; ci.geoCount += 1; }
        }
    }

    const continents: ContinentStat[] = CONTINENTS
        .map(meta => {
            const a = continentAcc.get(meta.id);
            if (!a) return null;
            return {
                id: meta.id,
                label: meta.label,
                shortLabel: meta.shortLabel,
                color: meta.color,
                clubs: a.clubs,
                countries: a.countries.size,
                districts: a.districts.size,
                cities: a.cities.size,
                withEmail: a.withEmail,
                withWhatsapp: a.withWhatsapp,
                pct: pct(a.clubs, totalClubs),
                lat: a.geoCount > 0 ? a.latSum / a.geoCount : meta.center.lat,
                lng: a.geoCount > 0 ? a.lngSum / a.geoCount : meta.center.lng,
            };
        })
        .filter((x): x is ContinentStat => x !== null)
        .sort((a, b) => b.clubs - a.clubs);

    const countries: CountryStat[] = [...countryAcc.values()]
        .map(co => {
            const fallback = COUNTRY_FALLBACK_COORDS[plain(co.name)] || CONTINENT_MAP[co.continent].center;
            return {
                name: co.name,
                continent: co.continent,
                clubs: co.clubs,
                districts: co.districts.size,
                cities: co.cities.size,
                withEmail: co.withEmail,
                withWhatsapp: co.withWhatsapp,
                pct: pct(co.clubs, totalClubs),
                lat: co.geoCount > 0 ? co.latSum / co.geoCount : fallback.lat,
                lng: co.geoCount > 0 ? co.lngSum / co.geoCount : fallback.lng,
            };
        })
        .sort((a, b) => b.clubs - a.clubs);

    const districts: DistrictStat[] = [...districtAcc.values()]
        .map(di => {
            const mainCountry = [...di.countryCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
            return {
                district: di.district,
                country: mainCountry,
                continent: di.continent,
                clubs: di.clubs,
                withEmail: di.withEmail,
                withWhatsapp: di.withWhatsapp,
                pct: pct(di.clubs, totalClubs),
            };
        })
        .sort((a, b) => b.clubs - a.clubs);

    const cities: CityStat[] = [...cityAcc.entries()]
        .map(([key, ci]) => {
            const fallback = COUNTRY_FALLBACK_COORDS[plain(ci.country)] || CONTINENT_MAP[ci.continent].center;
            return {
                key,
                city: ci.city,
                state: ci.state,
                country: ci.country,
                continent: ci.continent,
                clubs: ci.clubs,
                districts: [...ci.districts].sort((a, b) => a - b),
                withEmail: ci.withEmail,
                withWhatsapp: ci.withWhatsapp,
                lat: ci.geoCount > 0 ? ci.latSum / ci.geoCount : fallback.lat,
                lng: ci.geoCount > 0 ? ci.lngSum / ci.geoCount : fallback.lng,
            };
        })
        .sort((a, b) => b.clubs - a.clubs);

    return {
        totalClubs,
        activeClubs,
        withEmail,
        emailPct: pct(withEmail, totalClubs),
        withWhatsapp,
        whatsappPct: pct(withWhatsapp, totalClubs),
        withBoth,
        reachable,
        reachablePct: pct(reachable, totalClubs),
        unreachable: totalClubs - reachable,
        upToDate,
        upToDatePct: pct(upToDate, totalClubs),
        byType,
        continents,
        countries,
        districts,
        cities,
    };
};
