// ════════════════════════════════════════════════════════════════════
// Sesión del panel vencida — `npm run test:session-expiry`
// v4.1406.0
//
// Prueba el CRITERIO de `src/lib/sessionExpiry.ts` (qué 401 es una sesión
// vencida de la plataforma y cuál no) y el vigilante de `fetch` sobre un
// `window` simulado, más unas lecturas del código que fijan el cableado.
// Sin red ni navegador.
// ════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const raiz = process.cwd();
const read = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');
let ok = 0, ko = 0;
const check = (name, cond, extra = '') => {
    if (cond) { ok += 1; console.log(`  OK    ${name}`); }
    else { ko += 1; console.log(`  FALLA ${name}${extra ? ` — ${extra}` : ''}`); }
};

const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'session-expiry-')), 'mod.mjs');
await build({
    entryPoints: [path.join(raiz, 'src/lib/sessionExpiry.ts')], bundle: true, format: 'esm',
    outfile: out, platform: 'neutral', logLevel: 'error',
    define: { 'import.meta.env.VITE_API_URL': '"/api"' }
});

// `window` y `localStorage` simulados ANTES de cargar el módulo.
const store = new Map();
const events = [];
let nextResponse = null;
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
globalThis.window = {
    location: { origin: 'https://app.clubplatform.org', pathname: '/admin/content-studio' },
    fetch: async () => nextResponse,
    dispatchEvent: (e) => events.push(e.type),
    addEventListener: () => { }, removeEventListener: () => { }
};
globalThis.CustomEvent = class { constructor(type) { this.type = type; } };

const m = await import(pathToFileURL(out).href);

console.log('\n▸ QUÉ ES UNA PETICIÓN DE LA PLATAFORMA');
const tokens = { platform: 'AAA', others: ['PORTAL', null], hadSession: true };
check('Bearer con el token de la plataforma', m.isPlatformBearer('Bearer AAA', tokens));
check('Bearer null (otra pestaña borró el token)', m.isPlatformBearer('Bearer null', tokens));
check('v4.1443: Bearer null de un VISITANTE (la pestaña nunca tuvo sesión) no es una sesión vencida', !m.isPlatformBearer('Bearer null', { platform: null, others: [], hadSession: false }));
check('v4.1443: sólo el panel avisa', m.isPanelPath('/admin') && m.isPanelPath('/admin/email-marketing') && !m.isPanelPath('/') && !m.isPanelPath('/noticias/x') && !m.isPanelPath('/administracion'));
check('el token del portal de la Feria NO es de la plataforma', !m.isPlatformBearer('Bearer PORTAL', tokens));
check('un token viejo distinto del guardado no se acusa (lo actualiza `storage`)', !m.isPlatformBearer('Bearer VIEJO', tokens));
check('sin cabecera Authorization no cuenta', !m.isPlatformBearer(null, tokens));
check('/api relativo', m.isApiRequest('/api/media/presigned-url?x=1', 'https://a.org', '/api'));
check('/api absoluto del mismo origen', m.isApiRequest('https://a.org/api/x', 'https://a.org', '/api'));
check('S3 u otro dominio no', !m.isApiRequest('https://bucket.s3.amazonaws.com/x', 'https://a.org', '/api'));
check('el cuerpo del authMiddleware', m.isAuthFailureBody({ error: 'Invalid token' }) && m.isAuthFailureBody({ error: 'No token provided' }));
check('otro 401 (contraseña equivocada) no', !m.isAuthFailureBody({ error: 'Correo o contraseña incorrectos.' }));

console.log('\n▸ EL VIGILANTE');
store.set('rotary_token', 'AAA');
m.installSessionExpiryWatcher();
const resp = (status, body) => ({ status, clone: () => ({ json: async () => body }) });
const tick = () => new Promise(r => setTimeout(r, 0));

nextResponse = resp(401, { error: 'Correo o contraseña incorrectos.' });
await window.fetch('/api/auth/login', { method: 'POST' });
await tick();
check('un 401 sin token de la plataforma no avisa', events.length === 0);

nextResponse = resp(401, { error: 'Invalid token' });
const r = await window.fetch('/api/media/presigned-url', { headers: { Authorization: 'Bearer null' } });
await tick();
check('el vigilante devuelve la MISMA respuesta', r === nextResponse);
check('la subida con Bearer null avisa de la sesión vencida', events.filter(e => e === m.SESSION_EXPIRED_EVENT).length === 1);

await window.fetch('/api/leads', { headers: { Authorization: 'Bearer AAA' } });
await tick();
check('avisa UNA sola vez por vencimiento', events.filter(e => e === m.SESSION_EXPIRED_EVENT).length === 1);

m.resetSessionExpiryNotice();
await window.fetch('/api/leads', { headers: { Authorization: 'Bearer AAA' } });
await tick();
check('tras renovar, el próximo vencimiento vuelve a avisar', events.filter(e => e === m.SESSION_EXPIRED_EVENT).length === 2);

m.resetSessionExpiryNotice();
await window.fetch('/api/portal/x', { headers: { Authorization: 'Bearer PORTAL' } });
store.set('feria_portal_token', 'PORTAL');
await window.fetch('/api/portal/x', { headers: { Authorization: 'Bearer PORTAL' } });
await tick();
check('un 401 del portal de la Feria no se toma por la sesión del panel', events.filter(e => e === m.SESSION_EXPIRED_EVENT).length === 2);

nextResponse = resp(200, {});
await window.fetch('/api/x', { headers: { Authorization: 'Bearer null' } });
await tick();
check('una respuesta correcta no avisa', events.filter(e => e === m.SESSION_EXPIRED_EVENT).length === 2);

console.log('\n▸ v4.1443 — LOS FALSOS POSITIVOS');
m.resetSessionExpiryNotice();
nextResponse = resp(401, { error: 'Invalid token' });
const antes = events.filter(e => e === m.SESSION_EXPIRED_EVENT).length;
await window.fetch('/api/admin/stats', { headers: { Authorization: 'Bearer AAA', [m.SESSION_PROBE_HEADER]: '1' } });
await tick();
check('la comprobación de arranque de useAuth no avisa (cierra en silencio)', events.filter(e => e === m.SESSION_EXPIRED_EVENT).length === antes);
window.location.pathname = '/noticias';
await window.fetch('/api/leads', { headers: { Authorization: 'Bearer AAA' } });
await tick();
check('en una página pública no avisa', events.filter(e => e === m.SESSION_EXPIRED_EVENT).length === antes);
window.location.pathname = '/admin/email-marketing';
m.clearSessionExpiryState();
store.delete('rotary_token');
await window.fetch('/api/clubs/x', { headers: { Authorization: 'Bearer null' } });
await tick();
check('sin sesión en la pestaña, Bearer null no avisa', events.filter(e => e === m.SESSION_EXPIRED_EVENT).length === antes);
store.set('rotary_token', 'AAA');
m.resetSessionExpiryNotice();
await window.fetch('/api/leads', { headers: { Authorization: 'Bearer AAA' } });
await tick();
check('con sesión en el panel, un vencimiento real SÍ avisa', events.filter(e => e === m.SESSION_EXPIRED_EVENT).length === antes + 1);

console.log('\n▸ EL CABLEADO (se lee el código)');
const auth = read('src/hooks/useAuth.tsx');
check('el vigilante se instala con el módulo de sesión', /installSessionExpiryWatcher\(\);/.test(auth));
check('v4.1443: la comprobación de arranque va marcada', /\[SESSION_PROBE_HEADER\]: '1'/.test(auth));
check('v4.1443: cerrar sesión limpia el estado del vigilante', /const logout = \(\) => \{\s*clearSessionExpiryState\(\);/.test(auth));
check('el aviso NO cierra la sesión: ofrece ingresar en otra pestaña', /window\.open\('\/login\?reauth=1'/.test(auth) && !/onSessionExpired\(\(\) => \{[^}]*logout\(/.test(auth));
check('el token renovado en otra pestaña llega por `storage`', /addEventListener\('storage'/.test(auth) && /!e\.newValue/.test(auth));
const login = read('src/pages/AppLogin.tsx');
check('el ingreso con ?reauth=1 no navega al panel', /if \(reauth\) \{/.test(login));
const upload = read('src/lib/mediaUpload.ts');
check('la subida dice «tu sesión venció» en vez de «(401)»', /presignRes\.status === 401/.test(upload) && /tu sesión venció/.test(upload));

console.log(`\n${ko ? '✗' : '✓'} ${ok} pruebas pasan, ${ko} fallan\n`);
process.exit(ko ? 1 : 0);
