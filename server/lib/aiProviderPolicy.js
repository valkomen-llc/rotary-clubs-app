// ─────────────────────────────────────────────────────────────────────────────
// POLÍTICA DE PROVEEDORES DE IA (v4.1417)
//
// Decisión del cliente (2026-12-01): OpenAI queda DESHABILITADO. Todo el texto
// —lecturas de imágenes (visión), generación de textos, copys, traducciones,
// asistentes— va por GEMINI; imagen y video, por KIE.
//
// POR QUÉ UN INTERRUPTOR CENTRAL Y NO UN CAMBIO POR MÓDULO. OpenAI se usaba en
// 19 archivos (copys, visión de los Reels, traducción del sitio, transcripción,
// voz, asistentes, agentes, Aniversarios, imagen del Generador de
// Publicaciones…), y casi todos deciden «¿hay OpenAI?» leyendo
// `process.env.OPENAI_API_KEY` en el momento de llamar. Retirar esa variable al
// arrancar hace que TODOS lo vean como «no configurado» y usen la alternativa
// que ya tenían (Gemini), sin tocar diecinueve cadenas de respaldo a mano —y sin
// que el día de mañana un módulo nuevo se salte la decisión—.
//
// Lo que NO cubre el entorno lo cubre `isOpenAIAllowed()`:
//   · modelos de OpenAI guardados en «Integraciones → Modelos IA» con su propia
//     credencial cifrada en la base (`ai_model_configs`): `ai-router.js` y
//     `agentGateway.js` los reemplazan por Gemini;
//   · catálogos que se muestran en pantalla (motores de imagen, voces).
//
// Reversible sin desplegar: `OPENAI_ENABLED=true` en el entorno vuelve a
// habilitarlo (la credencial nunca se borra del despliegue, sólo no se usa).
// ─────────────────────────────────────────────────────────────────────────────

/** ¿Se permite usar OpenAI? Deshabilitado salvo `OPENAI_ENABLED=true`. */
export const isOpenAIAllowed = () => String(process.env.OPENAI_ENABLED || '').trim().toLowerCase() === 'true';

/** El modelo de texto que reemplaza a uno de OpenAI. */
export const POLICY_TEXT_MODEL = 'gemini-2.5-flash';

let applied = false;
let withheld = false;

/**
 * Aplica la política: con OpenAI deshabilitado, retira `OPENAI_API_KEY` del
 * entorno del proceso. Idempotente; se llama al importar este módulo y otra vez
 * después de `dotenv.config()` (en local el `.env` se carga después de los
 * imports).
 */
export const applyAiProviderPolicy = () => {
    if (!isOpenAIAllowed() && process.env.OPENAI_API_KEY) {
        delete process.env.OPENAI_API_KEY;
        withheld = true;
    }
    if (!applied) {
        applied = true;
        console.log(isOpenAIAllowed()
            ? '[ai-policy] OpenAI HABILITADO (OPENAI_ENABLED=true).'
            : '[ai-policy] OpenAI DESHABILITADO: texto y visión por Gemini, imagen y video por KIE. OPENAI_ENABLED=true lo vuelve a habilitar.');
    }
    return { openai: isOpenAIAllowed(), withheld };
};

/** Estado para diagnóstico (nunca expone la credencial). */
export const aiProviderPolicyState = () => ({
    openaiEnabled: isOpenAIAllowed(),
    openaiKeyWithheld: withheld,
    textProvider: 'gemini',
    mediaProvider: 'kie'
});

applyAiProviderPolicy();
