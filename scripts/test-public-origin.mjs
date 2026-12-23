// Ningún enlace que reciba otra persona sale con la dirección interna de un
// despliegue (`*.vercel.app`): pide iniciar sesión en Vercel (v4.1475).
import fs from 'node:fs';
import path from 'node:path';
delete process.env.PUBLIC_BASE_URL;
const { isInternalHost, publicOriginOf, safeOrigin, PLATFORM_ORIGIN } = await import('../server/lib/publicOrigin.js');
const { instrumentReminderHtml } = await import('../server/lib/documentReminderDelivery.js');

let bad = 0; let good = 0;
const ok = (n, c, x = '') => { if (c) good++; else { bad++; console.error(`  ✗ ${n} ${JSON.stringify(x)}`); } };
const from = (host, extra = {}) => publicOriginOf({ headers: { host, ...extra } });

ok('el cron entra por la dirección del despliegue → dominio público', from('rotary-clubs-website-abc123-valkomen.vercel.app') === PLATFORM_ORIGIN);
ok('también si llega en x-forwarded-host', from('app.clubplatform.org', { 'x-forwarded-host': 'x.vercel.app, otro' }) === PLATFORM_ORIGIN);
ok('sin host → dominio público', from('') === PLATFORM_ORIGIN && publicOriginOf(null) === PLATFORM_ORIGIN);
ok('el dominio de un sitio se conserva, siempre https', from('www.rotary4281.org') === 'https://www.rotary4281.org' && safeOrigin('http://rotary4281.org/') === 'https://rotary4281.org');
ok('en local se conserva', from('localhost:5001') === 'http://localhost:5001' && safeOrigin('http://127.0.0.1:5190') === 'http://127.0.0.1:5190');
ok('un dominio que sólo lo parece no es interno', !isInternalHost('novercel.app') && !isInternalHost('vercel.app.club.org') && isInternalHost('HTTPS://A.VERCEL.APP/x'));
ok('un host malformado no llega al enlace', from('a.org"><script>') === PLATFORM_ORIGIN);
process.env.PUBLIC_BASE_URL = 'https://otro.vercel.app';
ok('una variable mal puesta tampoco lo devuelve', from('x.vercel.app') === PLATFORM_ORIGIN);
delete process.env.PUBLIC_BASE_URL;
const html = instrumentReminderHtml('<body><a href="https://a.org/x">a</a></body>', 'r1', 'https://x.vercel.app');
ok('el correo instrumentado no la contiene', !html.includes('vercel.app') && html.includes(`${PLATFORM_ORIGIN}/api/public/em/c/r1`) && html.includes(`${PLATFORM_ORIGIN}/api/public/em/o/r1`), html);

// Barrera: nadie vuelve a armar un origen con el encabezado a secas.
const RAW = /:\/\/\$\{\s*(req\.get\??\.?\(\s*['"](x-forwarded-)?host['"]\s*\)|req\.headers(\.host|\[['"]x-forwarded-host['"]\]))/;
const allowed = new Set(['server/controllers/socialPublishingController.js']); // sólo fuera de producción
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
for (const f of [...walk('server'), ...walk('api')]) {
    if (allowed.has(f)) continue;
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (RAW.test(l)) ok(`${f}:${i + 1} arma un enlace con el host de la petición: usar publicOriginOf(req)`, false); });
}
console.log(`[public-origin] ${good} correctas, ${bad} con fallas`);
process.exit(bad ? 1 : 0);
