#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// check:fonts — la tipografía del proyecto es Open Sans (v4.1381)
//
// Regla: todo lo que sea texto en los sitios y el panel va en la familia
// Open Sans, la tipografía de Rotary. Hasta v4.1380, la clase `font-sans` de
// Tailwind apuntaba a la fuente del sistema y le ganaba al `body`: el sitio de
// Club Platform (que envuelve todo en `font-sans`) salía en otra letra. Esta
// barrera corre en `prebuild` y comprueba:
//   1. index.html carga Open Sans;
//   2. el `body` y los títulos de src/index.css son Open Sans;
//   3. la familia `sans` de Tailwind EMPIEZA por Open Sans;
//   4. ninguna hoja de estilos del sitio público (CSS modules de
//      src/components/platform-site) declara otra familia.
// Los editores de diseño, video y correo que dejan ELEGIR fuente no entran:
// allí la fuente es un dato del usuario, no la del sitio.
// ════════════════════════════════════════════════════════════════════
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

ok(/fonts\.googleapis\.com\/css2\?family=Open\+Sans/.test(read('index.html')), 'index.html no carga Open Sans de Google Fonts.');
const css = read('src/index.css');
ok(/body\s*\{[^}]*font-family:\s*'Open Sans'/.test(css), "src/index.css: el body no está en 'Open Sans'.");
ok(/h6\s*\{[^}]*font-family:\s*'Open Sans'/.test(css), "src/index.css: los títulos h1–h6 no están en 'Open Sans'.");
// tailwind.config.js es CommonJS dentro de un paquete ESM (Tailwind lo carga con jiti): se lee como texto.
const sans = read('tailwind.config.js').match(/fontFamily:\s*\{[^}]*?\bsans:\s*\[\s*(['"`])(.+?)\1/);
ok(sans && /^"?Open Sans"?$/.test(sans[2]), `tailwind.config.js: la familia «sans» debe empezar por Open Sans (hoy: ${sans ? sans[2] : 'la del sistema'}).`);

const walk = (dir) => readdirSync(join(root, dir)).flatMap(f => { const p = join(dir, f); return statSync(join(root, p)).isDirectory() ? walk(p) : [p]; });
for (const f of walk('src/components/platform-site').filter(f => f.endsWith('.css'))) {
    for (const m of read(f).matchAll(/font-family:\s*([^;]+);/g)) {
        const v = m[1].trim();
        if (/^(inherit|var\(--site-(body|heading)-font(,\s*inherit)?\))$/.test(v) || /^'Open Sans'/.test(v) || /^var\(--site-body-font\)$/.test(v)) continue;
        fails.push(`${f}: font-family «${v}» — el sitio público va en Open Sans.`);
    }
    for (const m of read(f).matchAll(/--site-(body|heading)-font:\s*([^;]+);/g)) ok(/^'Open Sans'/.test(m[2].trim()), `${f}: --site-${m[1]}-font debe empezar por 'Open Sans'.`);
}

if (fails.length) { console.error('✗ check:fonts — la tipografía del proyecto es Open Sans:\n  · ' + fails.join('\n  · ')); process.exit(1); }
console.log('✅ check:fonts — Open Sans en index.html, body, títulos, Tailwind (font-sans) y el sitio público.');
