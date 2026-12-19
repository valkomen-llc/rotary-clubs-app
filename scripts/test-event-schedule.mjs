// ════════════════════════════════════════════════════════════════════
// test:event-schedule — Programación del evento (v4.1457.0), sin red: el
// criterio de `src/lib/eventSchedule.ts` y su lugar en la ficha y el panel.
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const read = (p) => readFileSync(`${REPO}/${p}`, 'utf8');
const require = createRequire(`${REPO}/package.json`);
const { buildSync } = require('esbuild');
const dir = mkdtempSync(join(tmpdir(), 'sched-'));
// Empaquetado: el criterio importa `audienceAssets.ts` (nacional / internacional).
buildSync({ entryPoints: [`${REPO}/src/lib/eventSchedule.ts`], bundle: true, format: 'esm', platform: 'neutral', outfile: join(dir, 'm.mjs'), logLevel: 'silent' });
const S = await import(join(dir, 'm.mjs'));

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log(`  ✓ ${m}`); };

ok(S.publicScheduleView(undefined) === null && S.publicScheduleView({}) === null, 'sin programación o sin imágenes no se pinta nada');
ok(S.publicScheduleView({ enabled: false, images: ['https://x/a.jpg'] }) === null, 'apagada no se pinta');
const v = S.publicScheduleView({ images: ['https://x/a.jpg', '', 'javascript:alert(1)', 42, '/media/b.png'] });
ok(v && v.images.length === 2 && v.heading === S.SCHEDULE_DEFAULT_TITLE, 'sólo URLs válidas; título por defecto');
ok(S.publicScheduleView({ title: '  ', images: ['https://x/a.jpg'] }).heading === S.SCHEDULE_DEFAULT_TITLE, 'un título en blanco usa el de fábrica');
ok(S.publicScheduleView({ title: 'Programación de la Feria', images: ['https://x/a.jpg'] }).heading === 'Programación de la Feria', 'título propio');
ok(S.normalizeSchedule({ ratio: 'raro' }).ratio === 'horizontal' && S.normalizeSchedule({ ratio: 'vertical' }).ratio === 'vertical', 'proporción de lista cerrada');
ok(S.normalizeSchedule({ images: Array.from({ length: 60 }, (_, i) => `https://x/${i}.jpg`) }).images.length === S.SCHEDULE_MAX_IMAGES, 'tope de imágenes');

ok(S.normalizeSchedule({}).layout === 'single' && S.normalizeSchedule({ layout: 'mosaic' }).layout === 'mosaic' && S.normalizeSchedule({ layout: 'x' }).layout === 'single', 'v4.1458: una diapositiva a la vez de fábrica; mosaico opcional');
const slider = read('src/components/ScheduleSlider.tsx');
ok(/aspect-video/.test(slider) && /object-contain/.test(slider) && !/object-cover/.test(slider), 'marco fijo 16:9 y la imagen completa dentro (sin recortar)');
ok(/\{index \+ 1\} de \{total\}/.test(slider), 'debajo dice «1 de N»');
ok(/<ScheduleSlider/.test(read('src/components/EventScheduleSection.tsx')), 'la sección usa el carrusel de una diapositiva');
ok(S.publicScheduleView({ introImage: 'https://x/intro.png' })?.introImage === 'https://x/intro.png', 'v4.1459: la imagen de introducción sola ya muestra la sección');
ok(S.normalizeSchedule({ introImage: 'javascript:alert(1)' }).introImage === '', 'la introducción sólo acepta URLs válidas');
const secc = read('src/components/EventScheduleSection.tsx');
ok(secc.indexOf('view.introImage &&') > 0 && secc.indexOf('view.introImage &&') < secc.indexOf('<ScheduleSlider') && /h-auto w-full/.test(secc), 'la introducción va ARRIBA del carrusel, a todo el ancho y sin recortar');
// v4.1461 — Dos versiones de idioma: español (Colombia) e internacional.
const ES = ['https://x/es1.png', 'https://x/es2.png'];
const EN = ['https://x/en1.png'];
const both = { title: 'Programación de la Feria', introImage: 'https://x/intro-es.png', images: ES, intl: { title: 'Fair Program', introImage: 'https://x/intro-en.png', images: EN } };
let es = S.publicScheduleView(both, 'es');
ok(es.version === 'es' && es.images.join() === ES.join() && es.introImage.endsWith('intro-es.png') && es.heading === 'Programación de la Feria', 'en español: imágenes, introducción y título en español');
ok(S.publicScheduleView(both, 'es-CO').version === 'es', 'es-CO también es la versión en español');
for (const l of ['en', 'fr', 'pt', 'de', 'ja']) {
    const v = S.publicScheduleView(both, l);
    ok(v.version === 'intl' && v.images.join() === EN.join() && v.introImage.endsWith('intro-en.png') && v.heading === 'Fair Program', `en «${l}»: la versión internacional`);
}
const onlyEs = { title: 'Programación', images: ES, introImage: 'https://x/intro-es.png' };
ok(S.publicScheduleView(onlyEs, 'en').images.join() === ES.join() && S.publicScheduleView(onlyEs, 'en').heading === 'Programación', 'sin versión internacional, los demás idiomas ven la española (nunca un hueco)');
const partial = { images: ES, introImage: 'https://x/intro-es.png', intl: { images: EN } };
const pv = S.publicScheduleView(partial, 'en');
ok(pv.images.join() === EN.join() && pv.introImage.endsWith('intro-es.png') && pv.heading === S.SCHEDULE_DEFAULT_TITLE_INTL, 'internacional parcial: lo que falte (la introducción) se toma del español; título por defecto en inglés');
ok(S.publicScheduleView({ intl: { images: EN } }, 'es')?.images.join() === EN.join(), 'sólo la internacional: el español la muestra antes que dejar un hueco (regla de pickLocalizedAsset)');
ok(S.publicScheduleView(both, 'es').images.join() === ES.join(), 'con las dos versiones, el español NUNCA ve las imágenes en inglés');
ok(S.normalizeSchedule({ intl: { images: ['javascript:x', 'https://x/a.png'] } }).intl.images.length === 1, 'la internacional también filtra URLs inválidas');
ok(/useLang\(\)/.test(read('src/components/EventScheduleSection.tsx')) && /publicScheduleView\(schedule, lang\)/.test(read('src/components/EventScheduleSection.tsx')), 'la ficha elige la versión con el idioma ACTIVO');
const ficha = read('src/pages/EventoDetalle.tsx');
const iHot = ficha.indexOf('<EventHotelsSection'), iSch = ficha.indexOf('<EventScheduleSection'), iHtml = ficha.indexOf('dangerouslySetInnerHTML={{ __html: event.htmlContent }}');
ok(iHot > 0 && iSch > iHot && iHtml > iSch, 'en la ficha: galería → hoteles → programación → contenido HTML');
ok(/<MediaGallery/.test(read('src/components/EventScheduleSection.tsx')), 'usa el MISMO carrusel que la galería');
ok(/media: \[[^\]]*'schedule'[^\]]*\]/.test(read('server/routes/calendar.js')), '`schedule` lo escribe la capacidad Multimedia');
const panel = read('src/pages/admin/Events.tsx');
ok(panel.includes('<EventScheduleEditor') && panel.includes('{ ...event.metadata, schedule }'), 'panel: editor en Multimedia guardando metadata.schedule');

console.log(`\n✅ ${n} comprobaciones, todas en verde.`);
