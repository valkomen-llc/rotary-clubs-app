#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// Recuperación de acceso de la identidad única — barrera de prebuild (v4.1440)
// Sin base y sin red. El recorrido completo con Postgres real está en
// scripts/test-identity-recovery-e2e.mjs.
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const routes0 = () => read('server/routes/auth.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

const T = await import('../server/lib/authEmailTemplates.js');
const R = await import('../server/lib/identityRecovery.js');
const I = await import('../server/lib/siteIdentity.js');

// ── Plantilla maestra ──
const base = {
    site_name: 'Rotary Distrito 4281', site_domain: 'rotary4281.org', logo_url: 'https://cdn.example.org/logo.png',
    primary_color: '#0C3C7C', support_email: 'soporte@rotary4281.org', reset_url: 'https://rotary4281.org/restablecer?token=abc',
    expiration_minutes: 60, user_first_name: 'Daniela', privacy_policy_url: null, platform_branding: true,
};
const m = T.renderAuthPasswordReset(base);
ok(m.template === 'AUTH_PASSWORD_RESET', 'una sola plantilla: AUTH_PASSWORD_RESET');
ok(m.subject === 'Restablece tu contraseña — Rotary Distrito 4281', 'asunto estándar con el sitio');
ok(m.html.includes('Recupera el acceso a tu cuenta') && m.html.includes('Restablecer mi contraseña'), 'encabezado y botón');
ok(m.html.includes('Hola, Daniela:'), 'saludo con el nombre');
ok(/Este enlace estará disponible durante 1 hora y solo podrá utilizarse una vez/.test(m.text), 'vigencia y un solo uso');
ok(/Tecnología e identidad digital impulsadas por Club Platform\./.test(m.text) && m.text.includes('rotary4281.org'), 'pie institucional');
ok(/<meta name="color-scheme" content="light">/.test(m.html) && /bgcolor="#FFFFFF"/.test(m.html) && /bgcolor="#F3F4F6"/.test(m.html), 'fondos explícitos (modo oscuro de iCloud)');
ok(/alt="Rotary Distrito 4281"/.test(m.html), 'el logotipo tiene alt');
ok(!/alt="Club Platform"/.test(m.html), 'sin logotipo de la plataforma, el pie queda en texto');
const conPie = T.renderAuthPasswordReset({ ...base, platform_logo_url: 'https://cdn.example.org/cp.png' });
const pie = conPie.html.slice(conPie.html.indexOf('Tecnología e identidad digital'));
ok(/<img src="https:\/\/cdn\.example\.org\/cp\.png" alt="Club Platform" height="22"/.test(pie), 'v4.1441: logotipo de Club Platform PEQUEÑO en el pie');
ok(conPie.html.indexOf('src="https://cdn.example.org/logo.png"') < conPie.html.indexOf('<h1'), 'v4.1441: el logotipo del sitio en la CABECERA');
ok(!/alt="Club Platform"/.test(T.renderAuthPasswordReset({ ...base, platform_logo_url: 'https://cdn.example.org/cp.png', platform_branding: false }).html.slice(conPie.html.indexOf('<h1'))), 'correo de la propia plataforma: sin pie de «impulsado por»');
ok(!/<img/.test(T.renderAuthPasswordReset({ ...base, logo_url: 'javascript:alert(1)', platform_logo_url: 'http://x/y.png' }).html), 'sólo imágenes https');
ok(/>Rotary Distrito 4281</.test(m.html), 'el nombre del sitio va en TEXTO (imágenes bloqueadas)');
ok(m.text.includes(base.reset_url) && !/<[a-z]/i.test(m.text), 'versión en texto plano, sin HTML');
ok(!/Feria|proyecto|evento|inscripci/i.test(m.subject + m.text), 'sin referencias a módulos');
ok(!/(contraseña|clave) (temporal|provisional|asignada|es:)/i.test(m.html + m.text), 'nunca una contraseña');
const sinNombre = T.renderAuthPasswordReset({ ...base, user_first_name: null, logo_url: null, support_email: null });
ok(/Hola:/.test(sinNombre.text) && !/<img/.test(sinNombre.html) && !/Escríbenos/.test(sinNombre.text), 'sin nombre, logotipo ni soporte: degrada limpio');
const xss = T.renderAuthPasswordReset({ ...base, site_name: '<script>x</script>', user_first_name: '"><img src=x>' });
ok(!/<script>x/.test(xss.html) && !/"><img src=x>/.test(xss.html), 'las variables se escapan');
ok(T.humanDuration(30) === '30 minutos' && T.humanDuration(120) === '2 horas', 'duración legible');

// ── Identidad del sitio ──
ok(I.institutionalName('Distrito 4281', { district: true }) === 'Rotary Distrito 4281', '«Distrito 4281» → «Rotary Distrito 4281»');
ok(I.institutionalName('Rotary Distrito 4281', { district: true }) === 'Rotary Distrito 4281', 'no duplica «Rotary»');
ok(I.institutionalName('', { district: true, number: 4271 }) === 'Rotary Distrito 4271', 'multitenant: el número sale de la fila');
ok(I.senderFor({ siteName: 'Rotary "X" <evil@x.com>' }) === '"Rotary X evil@x.com" <noreply@clubplatform.org>', 'el remitente siempre en la dirección verificada');
ok(I.requestHost({ headers: { origin: 'https://www.Rotary4281.org/' } }) === 'rotary4281.org', 'el host se normaliza');
// v4.1441: el logotipo del sitio, genérico (nunca escrito para un sitio).
ok(I.pickEmailLogo(['https://s3.example.com/sitio.png', 'https://s3.example.com/distrito.svg'], { kind: 'district', id: 'd1' }) === 'https://s3.example.com/sitio.png', 'el primer logotipo que sirve tal cual');
ok(I.pickEmailLogo(['https://s3.example.com/a.svg', 'https://s3.example.com/b.jpg'], { kind: 'district', id: 'd1' }) === 'https://s3.example.com/b.jpg', 'un SVG primero no tapa al logotipo bueno');
ok(I.pickEmailLogo(['https://s3.example.com/a.svg'], { kind: 'district', id: 'd 1' }) === 'https://app.clubplatform.org/api/auth/email-logo/district/d%201.png', 'sólo SVG → PNG del servidor');
ok(I.pickEmailLogo(['/images/logo.png', 'http://s3.example.com/x.png'], { kind: 'club', id: 'c1' }) === 'https://app.clubplatform.org/api/auth/email-logo/club/c1.png', 'relativo o http → PNG del servidor');
ok(I.pickEmailLogo(['', null], { kind: 'club', id: 'c1' }) === null, 'sin logotipo guardado: sólo el nombre');
ok(I.absoluteLogoUrl('/images/x.svg') === 'https://app.clubplatform.org/images/x.svg' && I.absoluteLogoUrl('http://s3.example.com/x.png') === 'https://s3.example.com/x.png', 'rutas relativas y http se vuelven https absolutas');
ok(I.absoluteLogoUrl('https://127.0.0.1/x.png') === null && I.absoluteLogoUrl('https://localhost/x.png') === null && I.absoluteLogoUrl('data:image/svg+xml,<svg/>') === null, 'nunca una dirección interna');
ok(/^https:\/\/[^ ]+\.png$/.test(I.PLATFORM_LOGO_FALLBACK), 'el logotipo de Club Platform de respaldo es un PNG https');
const ctl = read('server/controllers/identityRecoveryController.js');
ok(/storedLogos\(kind, id\)/.test(ctl) && !/req\.query\.(url|src)/.test(ctl) && /\['district', 'club'\]\.includes\(kind\)/.test(ctl), 'el PNG sale del logotipo GUARDADO, nunca de una URL de la petición');
ok(/router\.get\('\/email-logo\/:kind\/:id', emailLogoHandler\)/.test(routes0()), 'ruta pública del logotipo en PNG');
const src = read('server/lib/siteIdentity.js');
ok(/baseUrl: `https:\/\/\$\{domain\}`/.test(src) && !/baseUrl:\s*req/.test(src), 'el dominio del enlace sale de la FILA, no del encabezado');
ok(!/4281/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'nada escrito para el 4281');

// ── Seguridad del flujo ──
for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', '/restablecer?token=x', '/login', ' ', '/a\u0000b']) {
    ok(R.safeReturnPath(bad) === '/mi-inscripcion', `ruta de vuelta rechazada: ${JSON.stringify(bad)}`);
}
ok(R.safeReturnPath('/clubes/registro?paso=2') === '/clubes/registro?paso=2', 'ruta propia aceptada');
ok(R.passwordProblems('corta1', 'corta1').length && R.passwordProblems('sinnumeros', 'sinnumeros').length && R.passwordProblems('Buena2026', 'Otra2026').length, 'requisitos de contraseña');
ok(R.passwordProblems('Buena2026', 'Buena2026').length === 0, 'contraseña válida');
ok(R.isRecoveryToken('A'.repeat(43)) && !R.isRecoveryToken('a.b.c') && !R.isRecoveryToken(''), 'formato del token');
ok(R.RECOVERY_TTL_MINUTES >= 15 && R.RECOVERY_TTL_MINUTES <= 120, `vigencia acotada (${R.RECOVERY_TTL_MINUTES} min)`);
const rec = read('server/lib/identityRecovery.js');
ok(/crypto\.randomBytes\(32\)/.test(rec) && /hashToken\(token\)/.test(rec), 'token de 256 bits; en la base sólo su hash');
ok(/pg_advisory_xact_lock/.test(rec) && /COOLDOWN_SECONDS/.test(rec) && /MAX_PER_HOUR_PER_EMAIL/.test(rec), 'candado, enfriamiento y tope en la base');
ok(/status = 'superseded'/.test(rec) && /invalidateModuleTokens\(email\)/.test(rec), 'pedir otro enlace invalida los anteriores');
ok(/WHERE id = \$1 AND "usedAt" IS NULL/.test(rec), 'el consumo es atómico (un solo uso)');
const logs = rec.match(/console\.(log|error|warn)\([^;]*;/g) || [];
ok(logs.length && logs.every(l => !/\btoken\b(?!Hash)|password\b|\blink\b/.test(l)), 'el registro nunca imprime el token, el enlace ni la contraseña');

// ── Causa raíz: UNA solicitud, UN correo ──
const nav = read('src/sections/Navbar.tsx');
ok(!/portal\/forgot|\/auth\/forgot/.test(nav), 'el encabezado ya no llama a las tres recuperaciones');
ok((nav.match(/requestAccessRecovery\(/g) || []).length === 1, 'el encabezado hace UNA sola solicitud');
ok(/Enviar enlace de recuperación/.test(nav) && /Introduce el correo electrónico asociado a tu cuenta/.test(nav), 'textos del modal');
const cli = read('src/lib/accessRecovery.ts');
ok((cli.match(/fetch\(/g) || []).length === 1 && /\/auth\/recover`/.test(cli) && /AbortController/.test(cli) && /leerJson/.test(cli), 'cliente: una llamada, con tope de tiempo y lectura segura');
ok(cli.includes(R.GENERIC_MESSAGE), 'la confirmación es la del servidor');
ok(/JSON\.stringify\(\{ email, next, notice, at: Date\.now\(\) \}\)/.test(cli), 'la intención de ingreso no guarda contraseña ni token');
for (const [file, via] of [
    ['server/controllers/projectFairPortalController.js', 'fair'],
    ['server/controllers/eventAttendeeController.js', 'attendee'],
    ['server/controllers/authController.js', 'platform'],
]) {
    const s = read(file);
    const fn = s.slice(s.indexOf('export const forgotPassword'), s.indexOf('\n};\n', s.indexOf('export const forgotPassword')));
    ok(new RegExp(`handleRecoveryRequest\\(req, res, \\{ via: '${via}'`).test(fn) && !/sendPlatformEmail|sendFairEmail|jwt\.sign/.test(fn), `${file.split('/').pop()}: «olvidé» delega, sin correo propio`);
}
const routes = read('server/routes/auth.js');
ok(/router\.post\('\/recover', /.test(routes) && /'\/recover\/check'/.test(routes) && /'\/recover\/complete'/.test(routes), 'rutas /api/auth/recover*');

// ── Página única de restablecimiento ──
const page = read('src/pages/RestablecerPassword.tsx');
ok(/\/auth\/recover\/check/.test(page) && /\/auth\/recover\/complete/.test(page), 'la página comprueba sin consumir y luego guarda');
ok(/Guardar nueva contraseña/.test(page) && /Solicitar un nuevo enlace/.test(page) && /Iniciar sesión/.test(page), 'textos de la página');
ok(/aria-label=\{show \? 'Ocultar contraseña' : 'Mostrar contraseña'\}/.test(page), 'mostrar u ocultar la contraseña');
ok(!/=> \{\s*\n\s*const [A-Z]\w+ = \(/.test(page), 'sin componentes declarados dentro de otros');

console.log(`✓ test:identity-recovery — ${n} comprobaciones.`);
process.exit(0);
