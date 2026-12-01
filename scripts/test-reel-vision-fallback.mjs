// Pruebas de v4.1416: los Reels no gastan créditos de KIE sin visión, la
// visión tiene respaldo por KIE y un Reel que espera la revisión de sus fotos
// se ve como tal y se puede reabrir.
//
//   npm run test:reels:vision
import { readFileSync } from 'node:fs';

let ok = 0, ko = 0;
const check = (name, cond, extra = '') => {
    if (cond) { ok++; console.log(`  OK    ${name}`); }
    else { ko++; console.log(`  FALLA ${name}${extra ? ` — ${extra}` : ''}`); }
};
const quiet = async (fn) => {
    const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {};
    try { return await fn(); } finally { console.error = e; console.warn = w; }
};

// Entorno controlado: sólo estas tres credenciales existen.
for (const k of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'KIE_API_KEY', 'KIE_CHAT_MODEL']) delete process.env[k];
process.env.OPENAI_API_KEY = 'sk-test';
process.env.GEMINI_API_KEY = 'g-test';
process.env.KIE_API_KEY = 'kie-test';

const realFetch = globalThis.fetch;
const calls = [];
let script = {};
globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, body: init.body ? JSON.parse(init.body) : null, headers: init.headers || {} });
    const host = u.includes('openai.com') ? 'openai' : u.includes('generativelanguage') ? 'gemini' : u.includes('api.kie.ai') ? 'kie' : 'other';
    // Gemini descarga la imagen antes de llamar: se le sirve una.
    if (host === 'other') return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    const r = script[host] || { status: 500, body: { error: { message: 'sin guion' } } };
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
};

const cw = await import('../server/services/copywritingService.js');

console.log('\n▸ Respaldo de visión por KIE (contrato documentado)');
{
    check('KIE está en el registro de proveedores, con visión y su propia credencial',
        cw.COPY_PROVIDERS.kie?.vision === true && cw.COPY_PROVIDERS.kie.envKey === 'KIE_API_KEY');
    script = { kie: { status: 200, body: { choices: [{ message: { content: '{"overlays":[]}' }, finish_reason: 'stop' }] } } };
    calls.length = 0;
    const r = await quiet(() => cw.generateCopy({ system: 'S', userText: 'U', imageUrl: 'https://x/y.jpg', jsonMode: true, fallbackChain: ['kie'] }));
    const c = calls[0];
    check('POST a https://api.kie.ai/gemini-3-5-flash-openai/v1/chat/completions', c?.url === 'https://api.kie.ai/gemini-3-5-flash-openai/v1/chat/completions');
    check('con la credencial de KIE', c?.headers?.Authorization === 'Bearer kie-test');
    check('el cuerpo lleva SÓLO lo documentado: messages y stream:false', c && JSON.stringify(Object.keys(c.body).sort()) === '["messages","stream"]' && c.body.stream === false);
    check('la imagen va como parte image_url dentro de un content en arreglo',
        c?.body.messages[1].content.some(p => p.type === 'image_url' && p.image_url.url === 'https://x/y.jpg')
        && Array.isArray(c?.body.messages[0].content));
    check('el modo JSON se pide en el texto (no hay response_format documentado)', /ÚNICAMENTE con un objeto JSON/.test(c?.body.messages[1].content[0].text));
    check('devuelve el contenido y dice qué proveedor respondió', r.content === '{"overlays":[]}' && r.provider === 'kie');

    script = { kie: { status: 200, body: { code: 402, msg: 'Credits insufficient' } } };
    let err = null;
    try { await quiet(() => cw.generateCopy({ userText: 'U', fallbackChain: ['kie'] })); } catch (e) { err = e.message; }
    check('KIE con HTTP 200 y code ≠ 200 es un error con su motivo', /Credits insufficient/.test(err || ''));
    script = { kie: { status: 502, body: '<html>bad gateway</html>' } };
    err = null;
    try { await quiet(() => cw.generateCopy({ userText: 'U', fallbackChain: ['kie'] })); } catch (e) { err = e.message; }
    check('una respuesta que no es JSON no rompe: error legible', /HTTP 502/.test(err || ''));
    process.env.KIE_CHAT_MODEL = 'gemini-3-8-flash-openai';
    script = { kie: { status: 200, body: { choices: [{ message: { content: [{ type: 'text', text: 'hola' }] } }] } } };
    calls.length = 0;
    const r2 = await quiet(() => cw.generateCopy({ userText: 'U', fallbackChain: ['kie'] }));
    check('KIE_CHAT_MODEL cambia el modelo de la ruta y el contenido en partes se une',
        calls[0].url.includes('/gemini-3-8-flash-openai/') && r2.content === 'hola');
    process.env.KIE_CHAT_MODEL = '../evil';
    calls.length = 0;
    await quiet(() => cw.generateCopy({ userText: 'U', fallbackChain: ['kie'] }));
    check('un modelo con caracteres raros no entra en la URL', calls[0].url.includes('/gemini-3-5-flash-openai/'));
    delete process.env.KIE_CHAT_MODEL;
}

console.log('\n▸ El caso del reporte: OpenAI y Gemini sin saldo');
{
    check('«You have no credits remaining» es falta de saldo', cw.isQuotaError('OpenAI gpt-4o: You have no credits remaining. Add credits'));
    check('«prepayment credits are depleted» (HTTP 402) es falta de saldo', cw.isQuotaError('Gemini: HTTP 402: Your prepayment credits are depleted'));
    check('un tiempo agotado NO es falta de saldo', !cw.isQuotaError('KIE: sin respuesta en 60 s'));
    script = {
        openai: { status: 429, body: { error: { message: 'You have no credits remaining. Add credits to continue using the API.' } } },
        gemini: { status: 402, body: { error: { code: 402, message: 'Your prepayment credits are depleted.' } } },
        kie: { status: 200, body: { choices: [{ message: { content: '{"ok":true}' } }] } }
    };
    calls.length = 0;
    const r = await quiet(() => cw.generateCopy({ userText: 'U', imageUrl: 'https://x/y.jpg', jsonMode: true }));
    check('con los dos sin saldo, la visión responde por KIE', r.provider === 'kie' && r.content === '{"ok":true}');
    calls.length = 0;
    await quiet(() => cw.generateCopy({ userText: 'U', imageUrl: 'https://x/y.jpg' }));
    const apiCalls = calls.filter(c => !c.url.startsWith('https://x/'));
    check('la llamada siguiente ya no insiste con los que no tienen saldo (se apartan 10 min)',
        apiCalls.length === 1 && apiCalls[0].url.includes('api.kie.ai'), apiCalls.map(c => c.url).join(' | '));
}
globalThis.fetch = realFetch;

console.log('\n▸ Un Reel que espera la revisión no promete un tiempo');
{
    const spec = await import('../server/lib/reelSpec.js');
    check('«Revisión de fotografías» no estima tiempo restante (espera a una persona)', spec.estimateRemainingSec('reviewing_images') === null);
    check('las etapas que sí procesan siguen estimando', spec.estimateRemainingSec('generating', { scenesReady: 0, scenesTotal: 3 }) > 0);
}

console.log('\n▸ Sin visión no se gasta un crédito de KIE (leído de los archivos)');
{
    const ctrl = readFileSync('server/controllers/reelController.js', 'utf8');
    check('al crear: si ninguna foto se pudo analizar, el Reel se detiene ANTES de procesar (503, sin créditos)',
        /REEL_REQUIRE_VISION/.test(ctrl) && /no se gastaron créditos de imagen ni de video/.test(ctrl)
        && /return \{ ok: false, status: 503, project: rows\[0\], error: detail \}/.test(ctrl));
    const iGuard = ctrl.indexOf('if (report.cleanup.enabled && report.detection?.failed && !removable.length)');
    const iSpend = ctrl.indexOf('// 2. ¿Hace falta algo?');
    check('por foto: sin detección de logotipos se detiene ANTES de ampliar (no se paga una ampliación inútil)',
        iGuard > 0 && iGuard < iSpend && /No se gastaron créditos de imagen en esta foto/.test(ctrl));
    check('el motivo del 503 llega a la pantalla en `error`', /r\.ok === false && r\.error \? \{ error: r\.error \} : null/.test(ctrl));
}

console.log('\n▸ Volver a la revisión desde la Biblioteca (leído de los archivos)');
{
    const lib = readFileSync('src/components/admin/content-studio/ReelLibrary.tsx', 'utf8');
    const vc = readFileSync('src/components/admin/content-studio/VideoCreator.tsx', 'utf8');
    const cs = readFileSync('src/pages/admin/ContentStudio.tsx', 'utf8');
    const ucl = readFileSync('src/components/admin/content-studio/UnifiedContentLibrary.tsx', 'utf8');
    check('la tarjeta dice «Esperando tu revisión de las fotos», sin spinner', /Esperando tu revisión de las fotos/.test(lib) && /reel\.status === 'reviewing_images'/.test(lib));
    check('la tarjeta tiene «Revisar fotografías»', /onOpenInCreator\(reel\.id\)/.test(lib) && /Revisar fotografías/.test(lib));
    check('la Biblioteca → Estudio → creador abre ese Reel',
        /onOpenInCreator=\{onOpenReelInCreator\}/.test(ucl) && /onOpenReelInCreator=\{\(id\) => \{/.test(cs) && /openReel=\{openReel\}/.test(cs));
    check('el creador carga el Reel por su id', /content-studio\/reels\/\$\{id\}`/.test(vc) && /if \(openReel\?\.id\) openExistingReel\(openReel\.id\)/.test(vc));
    check('el aviso de Reels en curso también ofrece «Revisar fotografías»', /<ActiveReelsBanner onOpen=\{openExistingReel\} \/>/.test(vc));
}

console.log(`\n${ok} correctas, ${ko} fallidas`);
process.exit(ko ? 1 : 0);
