// Pruebas de la política de proveedores de IA (v4.1417): OpenAI deshabilitado,
// texto y visión por Gemini, imagen y video por KIE.
//
//   npm run test:ai:policy
import { readFileSync } from 'node:fs';

let ok = 0, ko = 0;
const check = (name, cond, extra = '') => {
    if (cond) { ok++; console.log(`  OK    ${name}`); }
    else { ko++; console.log(`  FALLA ${name}${extra ? ` — ${extra}` : ''}`); }
};
const quiet = async (fn) => { const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; console.error = e; } };

delete process.env.OPENAI_ENABLED;
delete process.env.DATABASE_URL;
process.env.OPENAI_API_KEY = 'sk-que-no-debe-usarse';
process.env.GEMINI_API_KEY = 'g-test';

console.log('\n▸ El interruptor central');
const policy = await quiet(() => import('../server/lib/aiProviderPolicy.js'));
{
    check('OpenAI deshabilitado por defecto', policy.isOpenAIAllowed() === false);
    check('al importarse, la credencial de OpenAI se RETIRA del entorno', process.env.OPENAI_API_KEY === undefined);
    check('el estado lo dice sin exponer la credencial',
        policy.aiProviderPolicyState().openaiKeyWithheld === true && !JSON.stringify(policy.aiProviderPolicyState()).includes('sk-'));
    process.env.OPENAI_API_KEY = 'sk-cargada-despues';
    await quiet(() => policy.applyAiProviderPolicy());
    check('volver a aplicarla tras cargar el .env también la retira (idempotente)', process.env.OPENAI_API_KEY === undefined);
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'sk-habilitada';
    await quiet(() => policy.applyAiProviderPolicy());
    check('OPENAI_ENABLED=true la vuelve a habilitar sin desplegar', policy.isOpenAIAllowed() === true && process.env.OPENAI_API_KEY === 'sk-habilitada');
    delete process.env.OPENAI_ENABLED;
    await quiet(() => policy.applyAiProviderPolicy());
    check('...y quitarla la deshabilita otra vez', process.env.OPENAI_API_KEY === undefined);
}

console.log('\n▸ Los modelos de texto (ai-router)');
{
    const router = await quiet(() => import('../server/lib/ai-router.js'));
    check('reconoce los modelos de OpenAI por catálogo y por forma',
        router.isOpenAISlug('gpt-4o') && router.isOpenAISlug('gpt-4o-mini') && router.isOpenAISlug('o3-mini') && router.isOpenAISlug('gpt-4.1-custom')
        && !router.isOpenAISlug('gemini-2.5-flash') && !router.isOpenAISlug('claude-3-haiku'));
    check('sin credencial de OpenAI no entra en la cadena de respaldo', !router.buildFallbackChain('gemini-2.5-flash').some(s => router.isOpenAISlug(s)));
    check('el predeterminado (sin base) es Gemini', (await quiet(() => router.getDefaultModel())) === 'gemini-2.5-flash');

    // Un modelo de OpenAI pedido EXPLÍCITAMENTE se reemplaza por Gemini.
    const real = globalThis.fetch;
    const urls = [];
    globalThis.fetch = async (url) => {
        urls.push(String(url));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hola desde gemini' }] }, finishReason: 'STOP' }], usageMetadata: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const notes = [];
    let out = null, err = null;
    try { out = await quiet(() => router.routeToModel('gpt-4o', 'S', 'U', [], { explicit: true, notes })); } catch (e) { err = e.message; }
    globalThis.fetch = real;
    check('«gpt-4o» elegido a mano responde Gemini, no OpenAI',
        out === 'hola desde gemini' && urls.length > 0 && urls.every(u => !u.includes('openai.com')) && urls.some(u => u.includes('generativelanguage')), err || urls.join(' | '));
    check('el reemplazo queda anotado', notes.some(n => /OpenAI está deshabilitado/.test(n)));
}

console.log('\n▸ Cableado (leído de los archivos)');
{
    const api = readFileSync('api/index.js', 'utf8');
    const srv = readFileSync('server/server.js', 'utf8');
    check('producción (api/index.js) aplica la política antes de cargar módulos del servidor',
        api.indexOf("import { applyAiProviderPolicy } from '../server/lib/aiProviderPolicy.js'") > 0
        && api.indexOf('applyAiProviderPolicy') < api.indexOf("from '../server/lib/staticAssets.js'")
        && /dotenv\.config\(\);\s*\napplyAiProviderPolicy\(\);/.test(api));
    check('el servidor local también', /dotenv\.config\(\);\s*\napplyAiProviderPolicy\(\);/.test(srv));
    const router = readFileSync('server/lib/ai-router.js', 'utf8');
    check('un modelo de OpenAI guardado en la base con SU credencial también se bloquea',
        /config\.provider === 'openai' && !isOpenAIAllowed\(\)/.test(router));
    const gw = readFileSync('server/lib/agentGateway.js', 'utf8');
    check('los agentes con modelo de OpenAI trabajan con Gemini', /config\.provider === 'openai' && !isOpenAIAllowed\(\) && slug !== POLICY_TEXT_MODEL/.test(gw));
    const cs = readFileSync('server/controllers/contentStudioController.js', 'utf8');
    check('el motor de imagen de OpenAI no está disponible (cae a KIE)', /get available\(\) \{ return isOpenAIAllowed\(\) && Boolean\(process\.env\.OPENAI_API_KEY\); \}/.test(cs));
    const ai = readFileSync('server/routes/ai.js', 'utf8');
    const suggest = ai.slice(ai.indexOf("router.post('/suggest',"), ai.indexOf("router.post('/suggest-seo'"));
    check('las sugerencias del calendario van por el enrutador (Gemini), no por OpenAI',
        /routeToModel\(slug/.test(suggest) && !/api\.openai\.com/.test(suggest) && !/OPENAI_API_KEY/.test(suggest));
    const pg = readFileSync('src/components/admin/content-studio/PostGenerator.tsx', 'utf8');
    check('el Generador de Publicaciones muestra OpenAI deshabilitado', /id: 'openai',[^\n]*available: false/.test(pg));
    const vr = readFileSync('src/components/admin/content-studio/VideoReportWorkflow.tsx', 'utf8');
    check('el Video Informe ya no ofrece la voz de OpenAI', !/>\s*OpenAI TTS\s*</.test(vr));
    const cw = readFileSync('server/services/copywritingService.js', 'utf8');
    check('copys y visión: Gemini por defecto, con Gemini por KIE de respaldo',
        /DEFAULT_COPY_PROVIDER = 'gemini'/.test(cw) && /label: 'KIE\.AI · Gemini 3\.5 Flash'/.test(cw));
}

console.log(`\n${ok} correctas, ${ko} fallidas`);
process.exit(ko ? 1 : 0);
