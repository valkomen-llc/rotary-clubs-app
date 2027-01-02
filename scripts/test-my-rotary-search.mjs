// ════════════════════════════════════════════════════════════════════
// test-my-rotary-search.mjs — Extractor de enlaces de clubes de My Rotary
//
// Modo por defecto: pruebas unitarias sin red (SSRF, URL parser,
// normalización, deduplicación, cruce con CRM, paginación parcial, diff).
// Con `--live`: valida en vivo Tuluá (4 clubes) y Bogotá (múltiples páginas).
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import {
    buildMyRotarySearchUrl,
    deduplicateSearchResults,
    diffSearchRuns,
    formatLinksForCopy,
    matchSearchItemsAgainstCrm,
    normalizeSearchResultItem,
    parseMultiCityInput,
    parseMyRotarySearchUrl,
} from '../server/lib/myRotarySearchSpec.js';
import {
    prepareSearchCriteria,
    radiusFromBoundingBox,
    runFullMyRotarySearch,
} from '../server/lib/myRotarySearchConnector.js';

let passed = 0;
let failed = 0;
const test = async (name, fn) => {
    try {
        await fn();
        passed += 1;
        console.log(`  ✓ ${name}`);
    } catch (e) {
        failed += 1;
        console.error(`  ✗ ${name}:`, e?.message || e);
    }
};

console.log('\n1. Validación de URL y prevención SSRF');
await test('acepta URL oficial de Tuluá con parámetros', () => {
    const r = parseMyRotarySearchUrl(
        'https://my.rotary.org/es/domui/club-search?meetingLocationRange=25&clubName=&distance=25&meetingLocation=Tulu%C3%A1%2C%20Valle%20del%20Cauca%2C%20Colombia&meetingLocationLatitude=4.08466&meetingLocationLongitude=-76.19536',
    );
    assert.equal(r.ok, true);
    assert.equal(r.criteria.city, 'Tuluá');
    assert.equal(r.criteria.country, 'Colombia');
    assert.equal(r.criteria.radiusKm, 25);
    assert.equal(r.criteria.latitude, 4.08466);
    assert.equal(r.criteria.longitude, -76.19536);
});

await test('convierte millas a km e interpreta filtros de idioma, tipo y día', () => {
    const r = parseMyRotarySearchUrl(
        'https://my.rotary.org/en/domui/club-search?distance=10&distanceUnits=mi&meetingLocation=Miami%2C%20FL%2C%20USA&meetingLocationLatitude=25.76&meetingLocationLongitude=-80.19&clubType=Rotaract_Club&weekday=Tuesday&meetingType=Hybrid&meetingLang=esp',
    );
    assert.equal(r.ok, true);
    assert.equal(r.criteria.distanceUnit, 'mi');
    assert.ok(Math.abs(r.criteria.radiusKm - 16.09) < 0.1);
    assert.equal(r.criteria.clubType, 'Rotaract Club');
    assert.equal(r.criteria.meetingDay, 'Tuesday');
    assert.equal(r.criteria.meetingFormat, 'Hybrid');
    assert.equal(r.criteria.meetingLanguage, 'Spanish');
});

await test('rechaza dominios no autorizados, IPs locales, credenciales y rutas ajenas', () => {
    for (const bad of [
        'https://my.rotary.org.evil.com/es/domui/club-search?clubName=test',
        'http://127.0.0.1/es/domui/club-search?clubName=test',
        'https://user:pass@my.rotary.org/es/domui/club-search?clubName=test',
        'https://my.rotary.org:8443/es/domui/club-search?clubName=test',
        'https://my.rotary.org/es/domui/club/1234/details',
        'https://my.rotary.org/es/domui/club-search',
        'javascript:alert(1)',
    ]) {
        const r = parseMyRotarySearchUrl(bad);
        assert.equal(r.ok, false, `debía rechazar: ${bad}`);
    }
});

console.log('\n2. Normalización, deduplicación, copia y cruce con CRM');
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

await test('normaliza club real sin inventar campos faltantes', () => {
    const item = normalizeSearchResultItem({
        id: U(1),
        name: 'Tuluá-El Lago',
        type: 'Rotary Club',
        clubNfid: '31619',
        physicalAddress: [{ country: 'Colombia', internationalProvince: 'Valle del Cauca' }],
        meetings: [{ city: 'Tuluá', country: 'Colombia', weekday: 'Tuesday', time: '19:00', languageName: 'Spanish', type: 'In Person' }],
    }, { pageFound: 2, searchUrl: 'https://my.rotary.org/es/domui/club-search?clubName=Tulua' });
    assert.equal(item.uuid, U(1));
    assert.equal(item.url, `https://my.rotary.org/es/domui/club/${U(1)}/details`);
    assert.equal(item.clubType, 'rotary');
    assert.equal(item.clubNumber, '31619');
    assert.equal(item.district, null);
    assert.equal(item.pageFound, 2);
});

await test('no inventa URL si el id no es UUID real', () => {
    const item = normalizeSearchResultItem({ id: 'invalido', name: 'Club Sin ID' });
    assert.equal(item.uuid, null);
    assert.equal(item.url, null);
});

await test('elimina duplicados por uuid, url y número oficial', () => {
    const a = normalizeSearchResultItem({ id: U(1), name: 'Club A', clubNfid: '1001' }, { pageFound: 1 });
    const aDup = normalizeSearchResultItem({ id: U(1).toUpperCase(), name: 'Club A', clubNfid: '1001' }, { pageFound: 2 });
    const b = normalizeSearchResultItem({ id: U(2), name: 'Club B', clubNfid: '1002' }, { pageFound: 2 });
    const { items, duplicatesRemoved } = deduplicateSearchResults([a, aDup, b]);
    assert.equal(items.length, 2);
    assert.equal(duplicatesRemoved, 1);
});

await test('cruza contra CRM respetando prioridad: número > uuid > url > nombre+ubicación', () => {
    const items = [
        normalizeSearchResultItem({ id: U(1), name: 'Existente Num', clubNfid: '31619', meetings: [{ city: 'Tuluá', country: 'Colombia' }] }),
        normalizeSearchResultItem({ id: U(2), name: 'Existente Sin Url', clubNfid: '88888', meetings: [{ city: 'Tuluá', country: 'Colombia' }] }),
        normalizeSearchResultItem({ id: U(3), name: 'Club Nuevo', clubNfid: '99999', meetings: [{ city: 'Buga', country: 'Colombia' }] }),
    ];
    const cards = [
        { id: 'c1', profileId: 'p1', uuid: U(1), url: `https://my.rotary.org/es/domui/club/${U(1)}/details`, data: { name: 'Existente Num', clubNumber: '31619', district: 4281, city: 'Tuluá', country: 'Colombia', type: 'rotary' } },
        { id: 'c2', profileId: 'p2', uuid: null, url: null, data: { name: 'Existente Sin Url', clubNumber: '88888', district: 4281, city: 'Tuluá', country: 'Colombia', type: 'rotary' } },
    ];
    const res = matchSearchItemsAgainstCrm(items, cards, []);
    assert.equal(res.existingCount, 2);
    assert.equal(res.newCount, 1);
    assert.equal(res.items[0].crmStatus, 'existing');
    assert.equal(res.items[0].district, 4281);
    assert.equal(res.items[1].crmStatus, 'existing_no_url');
    assert.equal(res.items[2].crmStatus, 'new');
});

await test('formatea copia de solo URLs y Nombre + URL', () => {
    const list = [
        normalizeSearchResultItem({ id: U(1), name: 'Club A' }),
        normalizeSearchResultItem({ id: U(2), name: 'Club B' }),
    ];
    const urlsOnly = formatLinksForCopy(list, { includeNames: false }).split('\n');
    assert.equal(urlsOnly.length, 2);
    assert.equal(urlsOnly[0], `https://my.rotary.org/es/domui/club/${U(1)}/details`);
    const withNames = formatLinksForCopy(list, { includeNames: true });
    assert.ok(withNames.includes('Club A — https://my.rotary.org/es/domui/club/'));
});

await test('compara resultados entre dos búsquedas del historial', () => {
    const prev = [normalizeSearchResultItem({ id: U(1), name: 'A' }), normalizeSearchResultItem({ id: U(2), name: 'B' })];
    const curr = [normalizeSearchResultItem({ id: U(2), name: 'B' }), normalizeSearchResultItem({ id: U(3), name: 'C' })];
    const d = diffSearchRuns(prev, curr);
    assert.equal(d.addedCount, 1);
    assert.equal(d.removedCount, 1);
    assert.equal(d.unchangedCount, 1);
});

console.log('\n3. Paginación completa y manejo de errores parciales (mock)');
await test('recorre todas las páginas y marca parcial si falla una página intermedia', async () => {
    const mockFetch = async (_url, opts) => {
        const body = JSON.parse(opts.body);
        const page = body.data.pageNumber;
        if (page === 2) return new Response('error', { status: 502 });
        const start = (page - 1) * 10;
        const count = page === 3 ? 5 : 10;
        const items = Array.from({ length: count }, (_, i) => ({
            id: U(start + i + 1),
            name: `Club ${start + i + 1}`,
            type: 'Rotary Club',
            clubNfid: String(50000 + start + i + 1),
            meetings: [{ city: 'Ciudad Demo', country: 'Colombia' }],
        }));
        return new Response(JSON.stringify({ wfRes: { totalCount: 25, findClubInfo: items } }), { status: 200 });
    };

    const criteria = { mode: 'form', searchUrl: buildMyRotarySearchUrl({ city: 'Ciudad Demo', country: 'Colombia', radiusKm: 25 }), latitude: 4.5, longitude: -74.1, radiusKm: 25 };
    const partialRun = await runFullMyRotarySearch(criteria, { delayMs: 0, fetchImpl: mockFetch });
    assert.equal(partialRun.status, 'partial');
    assert.equal(partialRun.pagesExpected, 3);
    assert.equal(partialRun.pagesProcessed, 2);
    assert.equal(partialRun.failedPages.length, 1);
    assert.equal(partialRun.failedPages[0].page, 2);
    assert.equal(partialRun.items.length, 15);
});

await test('calcula radio automático razonable desde boundingbox y aplica distanceMode=auto', async () => {
    const smallCity = radiusFromBoundingBox(['4.06', '4.11', '-76.22', '-76.17']);
    assert.ok(smallCity >= 10 && smallCity <= 20, `radio ciudad pequeña: ${smallCity}`);
    const bigCity = radiusFromBoundingBox(['43.58', '43.86', '-79.64', '-79.11']);
    assert.ok(bigCity >= 20 && bigCity <= 50, `radio ciudad grande: ${bigCity}`);

    const c = await prepareSearchCriteria({
        mode: 'form',
        city: 'Toronto',
        country: 'Canadá',
        latitude: 43.6532,
        longitude: -79.3832,
        suggestedRadiusKm: 28,
        distanceMode: 'auto',
        distanceUnit: 'km',
    });
    assert.equal(c.radiusKm, 28);
    assert.equal(c.distance, 28);
});

await test('parseMultiCityInput detecta país, limpia viñetas/encabezados y deduplica ciudades', () => {
    const pasted = `
Norteamérica
Canadá: 665 clubes (marzo de 2026)
• Toronto
• Montreal
• Vancouver
• Calgary
• Toronto
- Ottawa
1. Halifax
`;
    const parsed = parseMultiCityInput(pasted, ['Canadá', 'Colombia', 'Estados Unidos', 'México']);
    assert.equal(parsed.detectedCountry, 'Canadá');
    assert.deepEqual(parsed.cities, ['Toronto', 'Montreal', 'Vancouver', 'Calgary', 'Ottawa', 'Halifax']);
});

if (process.argv.includes('--live')) {
    console.log('\n4. Validación EN VIVO contra My Rotary');
    await test('Prueba 1: Tuluá, Valle del Cauca, Colombia (25 km) — Modalidad B', async () => {
        const criteria = await prepareSearchCriteria({ mode: 'form', country: 'Colombia', city: 'Tuluá', distance: 25, distanceUnit: 'km' });
        const run = await runFullMyRotarySearch(criteria, { delayMs: 200 });
        console.log('     Tuluá resultados:', run.items.map(i => `${i.name} (${i.clubType}) -> ${i.url}`));
        assert.equal(run.status, 'completed');
        assert.equal(run.items.length, 4);
        assert.equal(run.duplicatesRemoved, 0);
        assert.ok(run.items.every(i => i.url && i.url.startsWith('https://my.rotary.org/es/domui/club/')));
        const names = run.items.map(i => i.name.toLowerCase());
        assert.ok(names.some(n => n.includes('lago')), 'debe incluir Tuluá-El Lago');
        assert.ok(names.some(n => n.includes('buga')), 'debe incluir Buga');
        assert.ok(run.items.some(i => i.clubType === 'rotaract'), 'debe reconocer Club Rotaract');
        assert.ok(run.items.some(i => i.clubType === 'rotary'), 'debe reconocer Club Rotario');
    });

    await test('Prueba 2: Bogotá, Colombia (25 km) — Paginación completa multipágina', async () => {
        const criteria = await prepareSearchCriteria({ mode: 'form', country: 'Colombia', city: 'Bogotá', distance: 25, distanceUnit: 'km' });
        const run = await runFullMyRotarySearch(criteria, { delayMs: 200 });
        console.log(`     Bogotá: status=${run.status}, páginas=${run.pagesProcessed}/${run.pagesExpected}, total=${run.totalCount}, únicos=${run.items.length}, dup=${run.duplicatesRemoved}`);
        assert.equal(run.status, 'completed');
        assert.ok(run.pagesExpected >= 2, 'Bogotá debe tener múltiples páginas');
        assert.equal(run.pagesProcessed, run.pagesExpected);
        assert.equal(run.items.length, run.totalCount);
        assert.ok(run.items.every(i => i.url && i.url.startsWith('https://my.rotary.org/es/domui/club/')));
    });
}

console.log(`\n${passed} ✅ · ${failed} ❌`);
process.exit(failed ? 1 : 0);
