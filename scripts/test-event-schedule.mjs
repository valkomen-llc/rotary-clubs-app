// ════════════════════════════════════════════════════════════════════
// test:event-schedule — Programación del evento (v4.1457.0), sin red: el
// criterio de `src/lib/eventSchedule.ts` y su lugar en la ficha y el panel.
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const read = (p) => readFileSync(`${REPO}/${p}`, 'utf8');
const require = createRequire(`${REPO}/package.json`);
const { transformSync } = require('esbuild');
const dir = mkdtempSync(join(tmpdir(), 'sched-'));
writeFileSync(join(dir, 'm.mjs'), transformSync(read('src/lib/eventSchedule.ts'), { loader: 'ts', format: 'esm' }).code);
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
const ficha = read('src/pages/EventoDetalle.tsx');
const iHot = ficha.indexOf('<EventHotelsSection'), iSch = ficha.indexOf('<EventScheduleSection'), iHtml = ficha.indexOf('dangerouslySetInnerHTML={{ __html: event.htmlContent }}');
ok(iHot > 0 && iSch > iHot && iHtml > iSch, 'en la ficha: galería → hoteles → programación → contenido HTML');
ok(/<MediaGallery/.test(read('src/components/EventScheduleSection.tsx')), 'usa el MISMO carrusel que la galería');
ok(/media: \[[^\]]*'schedule'[^\]]*\]/.test(read('server/routes/calendar.js')), '`schedule` lo escribe la capacidad Multimedia');
const panel = read('src/pages/admin/Events.tsx');
ok(panel.includes('<EventScheduleEditor') && panel.includes('{ ...event.metadata, schedule }'), 'panel: editor en Multimedia guardando metadata.schedule');

console.log(`\n✅ ${n} comprobaciones, todas en verde.`);
