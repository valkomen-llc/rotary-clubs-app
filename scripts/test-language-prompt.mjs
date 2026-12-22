#!/usr/bin/env node
// Criterio de la ventana de idioma — v4.1468 ·  npm run test:language-prompt
import { readFileSync } from 'node:fs';
let P = null, L = null;
try {
    const { build } = await import('esbuild');
    const load = async f => {
        const o = await build({ entryPoints: [f], bundle: true, write: false, format: 'esm', platform: 'neutral', logLevel: 'silent' });
        return import(`data:text/javascript;base64,${Buffer.from(o.outputFiles[0].text).toString('base64')}`);
    };
    P = await load('src/lib/languagePrompt.ts'); L = await load('src/lib/locale.ts');
} catch { console.log('⚠ Se omite: falta esbuild.  npm i --no-save esbuild'); process.exit(0); }

let ok = 0; const malos = [];
const check = (n, c) => { if (c) { ok++; console.log(`  ✓ ${n}`); } else { malos.push(n); console.log(`  ✗ ${n}`); } };
const base = { mode: 'always', languageChosen: false, dismissed: false, path: '/', active: 'es', detected: 'en' };

check('en-GB se lee como inglés', P.detectBrowserLang(['en-GB']) === 'en');
check('es-MX se lee como español', P.detectBrowserLang(['es-MX', 'en']) === 'es');
check('se salta el idioma que el sitio no ofrece', P.detectBrowserLang(['nl-NL', 'de']) === 'de');
check('ningún idioma ofrecido → inglés', P.detectBrowserLang(['zh-CN']) === 'en');
check('sin datos del navegador → sin sugerencia', P.detectBrowserLang([]) === null);

check('la Feria la trae encendida', P.resolvePromptMode('', 'Feria de Proyectos') === 'always');
check('un club común no la trae', P.resolvePromptMode(undefined, 'club') === 'off');
check('lo configurado manda en la Feria', P.resolvePromptMode('off', 'Feria de Proyectos') === 'off');
check('lo configurado manda en un club', P.resolvePromptMode('mismatch', 'club') === 'mismatch');
check('un valor desconocido no la enciende', P.resolvePromptMode('zzz', 'club') === 'off');

check('internacional en sitio en español: se abre', P.shouldPrompt(base));
check('colombiano en sitio en inglés: se abre', P.shouldPrompt({ ...base, active: 'en', detected: 'es' }));
check('«siempre» también si coincide', P.shouldPrompt({ ...base, detected: 'es' }));
check('«sólo si difiere» no se abre si coincide', !P.shouldPrompt({ ...base, mode: 'mismatch', detected: 'es' }));
check('«sólo si difiere» se abre si difiere', P.shouldPrompt({ ...base, mode: 'mismatch' }));
check('quien ya eligió no la ve', !P.shouldPrompt({ ...base, languageChosen: true }));
check('quien la cerró no la ve', !P.shouldPrompt({ ...base, dismissed: true }));
check('no sale en el panel ni en el QR de un proyecto', !P.shouldPrompt({ ...base, path: '/admin/x' }) && !P.shouldPrompt({ ...base, path: '/p/FP-ABC' }));
check('/proyectos no es /p', P.shouldPrompt({ ...base, path: '/proyectos' }));

const o = P.promptOptions('es', 'en');
check('inglés sugerido primero, español después', o.primary.join() === 'en,es' && o.suggested === 'en');
check('navegador = sitio: la alternativa es el otro', P.promptOptions('es', 'es').primary.join() === 'es,en' && P.promptOptions('en', 'en').primary.join() === 'en,es');
check('cada idioma aparece una sola vez', L.LANG_CODES.every(a => L.LANG_CODES.every(d => { const r = P.promptOptions(a, d); const t = [...r.primary, ...r.others]; return r.primary.length === 2 && t.length === L.LANG_CODES.length && new Set(t).size === t.length; })));
check('hay textos en todos los idiomas', L.LANG_CODES.every(c => P.PROMPT_COPY[c]?.title));
check('un buscador no la recibe', P.isBot('Mozilla/5.0 (compatible; Googlebot/2.1)') && !P.isBot('Mozilla/5.0 (Macintosh) Chrome/140 Safari/537.36') && !P.isBot('Mozilla/5.0 (Linux; Android 13; CUBOT P80)'));

const read = f => readFileSync(f, 'utf8');
check('el ajuste se guarda y se sirve', read('server/controllers/clubController.js').includes("'language_prompt':") && read('server/routes/clubs.js').includes("settings['language_prompt']"));
check('está montada en la aplicación', read('src/App.tsx').includes('<LanguagePrompt />'));

console.log(`\n${ok} bien, ${malos.length} mal`);
if (malos.length) process.exit(1);
