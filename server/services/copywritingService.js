/**
 * Copywriting Service — multi-model adapter (v4.343).
 *
 * Abstracts the differences between OpenAI, Anthropic and Google Gemini behind a
 * single `generateCopy({ system, userText, imageUrl, ... })` call. All adapters
 * return the same shape so callers (Content Studio, future bulk-tag job, etc.)
 * don't care which provider actually ran.
 *
 * Phase 1 providers:
 *   - openai   → GPT-4o     (https://api.openai.com/v1/chat/completions)
 *   - anthropic → Claude Sonnet 4.6 (https://api.anthropic.com/v1/messages)
 *   - gemini   → Gemini 2.5 Flash    (generativelanguage.googleapis.com)
 *
 * Each is vision-capable (the image is part of the user message). For
 * text-only providers (Perplexity Sonar, DeepSeek) we'll add them in
 * Phase 2 alongside text-only use cases like hashtag-only generation
 * or news-grounded copy.
 *
 * Output contract: every adapter returns
 *   { content: string, raw: object, provider: string, model: string }
 * `content` is the raw response text. If `jsonMode: true`, the caller should
 * JSON.parse(content) — all three providers reliably emit valid JSON when
 * asked.
 */

const OPENAI_MODEL  = 'gpt-4o';
const ANTHROPIC_MODEL = 'claude-sonnet-4-6';
const GEMINI_MODEL  = 'gemini-2.5-flash';

// ─── Registry ──────────────────────────────────────────────────────────────

export const COPY_PROVIDERS = {
    openai: {
        id: 'openai',
        label: 'OpenAI · GPT-4o',
        envKey: 'OPENAI_API_KEY',
        vision: true,
        defaultModel: OPENAI_MODEL
    },
    anthropic: {
        id: 'anthropic',
        label: 'Anthropic · Claude Sonnet 4.6',
        envKey: 'ANTHROPIC_API_KEY',
        vision: true,
        defaultModel: ANTHROPIC_MODEL
    },
    gemini: {
        id: 'gemini',
        label: 'Google · Gemini 2.5 Flash',
        envKey: 'GEMINI_API_KEY',
        vision: true,
        defaultModel: GEMINI_MODEL
    },
    // ── KIE.AI como RESPALDO de visión y texto (v4.1416) ──
    //
    // El 2026-12-01 los Reels se quedaban en «Revisión de fotografías» con los
    // logotipos intactos: OpenAI respondía «You have no credits remaining» y
    // Gemini «prepayment credits are depleted», y TODA la visión del pipeline
    // (análisis, detección de logotipos, segunda inspección, control de
    // calidad) dependía de esos dos. La cuenta de KIE —la misma que paga las
    // imágenes y los videos— sí tenía saldo. KIE expone sus modelos de chat
    // con la forma de OpenAI (docs.kie.ai/market/gemini/gemini-3-5-flash-openai):
    // POST https://api.kie.ai/<modelo>/v1/chat/completions con `messages` cuyo
    // `content` es un arreglo de partes `text` / `image_url`. Sólo se envía lo
    // documentado: `messages` y `stream:false`.
    kie: {
        id: 'kie',
        label: 'KIE.AI · Gemini 3.5 Flash',
        envKey: 'KIE_API_KEY',
        vision: true,
        defaultModel: 'gemini-3-5-flash-openai'
    }
};

export const DEFAULT_COPY_PROVIDER = 'gemini';

export const isProviderAvailable = (providerId) => {
    const p = COPY_PROVIDERS[providerId];
    if (!p) return false;
    return !!process.env[p.envKey];
};

// ─── Per-provider adapters ─────────────────────────────────────────────────

// OpenAI GPT-4o via /chat/completions with native JSON mode and image_url.
const generateWithOpenAI = async ({ system, userText, imageUrl, temperature, maxTokens, jsonMode, model }) => {
    const messages = [];
    if (system && String(system).trim()) {
        messages.push({ role: 'system', content: String(system) });
    }
    const safeUserText = (userText && String(userText).trim()) ? String(userText) : 'Generar contenido';
    messages.push({
        role: 'user',
        content: imageUrl
            ? [{ type: 'text', text: safeUserText }, { type: 'image_url', image_url: { url: imageUrl } }]
            : safeUserText
    });

    const body = {
        model: model || OPENAI_MODEL,
        temperature: temperature ?? 0.6,
        max_tokens: maxTokens ?? 1400,
        messages
    };
    if (jsonMode) body.response_format = { type: 'json_object' };

    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
        },
        body: JSON.stringify(body)
    });
    const data = await resp.json();
    if (!resp.ok) {
        const reason = data?.error?.message || `HTTP ${resp.status}`;
        throw new Error(`OpenAI ${OPENAI_MODEL}: ${reason}`);
    }
    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
        const finish = data?.choices?.[0]?.finish_reason || 'unknown';
        throw new Error(`OpenAI ${OPENAI_MODEL} sin contenido (finish_reason: ${finish})`);
    }
    return { content, raw: data, provider: 'openai', model: body.model };
};

// Anthropic Claude via /v1/messages with native vision (image URL or base64).
// JSON mode is prompt-engineered — Claude reliably returns JSON when system
// prompt says "responde SIEMPRE con JSON válido y nada más".
const generateWithAnthropic = async ({ system, userText, imageUrl, temperature, maxTokens, jsonMode, model }) => {
    const safeUserText = (userText && String(userText).trim()) ? String(userText) : 'Generar contenido';
    const userContent = [{ type: 'text', text: safeUserText }];
    if (imageUrl) {
        userContent.push({
            type: 'image',
            source: { type: 'url', url: imageUrl }
        });
    }
    const finalSystem = jsonMode
        ? `${system || ''}\n\nResponde SIEMPRE con JSON válido y nada más. No incluyas texto antes ni después del JSON, ni bloques de código markdown. Solo el objeto JSON.`.trim()
        : (system || '').trim();

    const requestBody = {
        model: model || ANTHROPIC_MODEL,
        max_tokens: maxTokens ?? 1400,
        temperature: temperature ?? 0.6,
        messages: [{ role: 'user', content: userContent }]
    };
    if (finalSystem) {
        requestBody.system = finalSystem;
    }

    const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-api-key': process.env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify(requestBody)
    });
    const data = await resp.json();
    if (!resp.ok) {
        const reason = data?.error?.message || data?.message || `HTTP ${resp.status}`;
        throw new Error(`Anthropic ${ANTHROPIC_MODEL}: ${reason}`);
    }
    const content = (data?.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
    if (!content) {
        throw new Error(`Anthropic ${ANTHROPIC_MODEL} sin contenido (stop_reason: ${data?.stop_reason || 'unknown'})`);
    }
    // Defensive: si vino con bloque ```json``` por algún motivo, lo limpiamos.
    const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    return { content: cleaned, raw: data, provider: 'anthropic', model: model || ANTHROPIC_MODEL };
};

// Google Gemini via generateContent endpoint. Image must be inline base64
// (Gemini's Files API would need pre-upload — simpler to encode here).
//
// Note on maxOutputTokens: Gemini cuts the response hard at the limit and
// produces unterminated JSON. v4.392: bump del default a 8000 porque con
// las reglas institucionales largas (v4.387) los copies generados también
// se alargaron (4 plataformas × ~2200 chars máx + hashtags + cta +
// visual_prompt + thinking del modelo) y 4000 tokens se quedaba corto
// — Gemini 2.5 Flash soporta hasta ~65K en output.
const generateWithGemini = async ({ system, userText, imageUrl, temperature, maxTokens, jsonMode, model }) => {
    const safeUserText = (userText && String(userText).trim()) ? String(userText) : 'Generar contenido';
    const parts = [{ text: safeUserText }];
    if (imageUrl) {
        const imgResp = await fetch(imageUrl);
        if (!imgResp.ok) throw new Error(`Gemini: no pudo descargar imagen (${imgResp.status})`);
        const buf = Buffer.from(await imgResp.arrayBuffer());
        const mime = imgResp.headers.get('content-type') || 'image/jpeg';
        parts.push({ inline_data: { mime_type: mime, data: buf.toString('base64') } });
    }
    const m = model || GEMINI_MODEL;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
    const body = {
        ...(system && String(system).trim() ? { systemInstruction: { parts: [{ text: String(system) }] } } : {}),
        contents: [{ role: 'user', parts }],
        generationConfig: {
            temperature: temperature ?? 0.6,
            // v4.392: default 8000 (antes 4000). Truncated output produce
            // unterminated JSON y rompe el parser. Gemini 2.5 Flash soporta
            // mucho más output, así que dejamos margen amplio.
            maxOutputTokens: maxTokens ? Math.max(maxTokens, 8000) : 8000,
            ...(jsonMode ? { responseMimeType: 'application/json' } : {})
        }
    };
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const data = await resp.json();
    if (!resp.ok) {
        const reason = data?.error?.message || `HTTP ${resp.status}`;
        throw new Error(`Gemini ${m}: ${reason}`);
    }
    const cand = data?.candidates?.[0];
    const finishReason = cand?.finishReason;
    let content = (cand?.content?.parts || []).map(p => p.text).filter(Boolean).join('').trim();
    if (!content) {
        throw new Error(`Gemini ${m} sin contenido (finish_reason: ${finishReason || 'unknown'})`);
    }
    // Si finishReason == MAX_TOKENS y pedimos JSON, el output está truncado
    // y JSON.parse va a fallar. Reportamos un error claro en vez de devolver
    // string roto.
    if (jsonMode && finishReason === 'MAX_TOKENS') {
        throw new Error(`Gemini ${m} truncado por MAX_TOKENS (output incompleto, no JSON válido). Bump maxOutputTokens en la llamada.`);
    }
    // Strip markdown code fences defensivamente — pueden aparecer incluso con
    // responseMimeType:application/json en algunos casos edge.
    content = content
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
    return { content, raw: data, provider: 'gemini', model: m };
};

// KIE.AI con la forma de OpenAI. El modelo va en la RUTA, no en el cuerpo.
// `KIE_CHAT_MODEL` lo cambia sin desplegar (otro modelo de chat de KIE con la
// misma forma, p. ej. `gemini-3-8-flash-openai`).
const KIE_CHAT_TIMEOUT_MS = 60_000;
const kieChatModel = (model) => {
    const m = String(model || process.env.KIE_CHAT_MODEL || COPY_PROVIDERS.kie.defaultModel).trim();
    return /^[a-z0-9][a-z0-9.-]{2,80}$/i.test(m) ? m : COPY_PROVIDERS.kie.defaultModel;
};
const generateWithKie = async ({ system, userText, imageUrl, jsonMode, model }) => {
    const path = kieChatModel(model && /-openai$/.test(model) ? model : null);
    const safeUserText = (userText && String(userText).trim()) ? String(userText) : 'Generar contenido';
    // Sin `response_format` documentado: el modo JSON se pide en el texto, y
    // quien llama ya parsea con tolerancia (bloques de código, texto alrededor).
    const text = jsonMode
        ? `${safeUserText}\n\nResponde ÚNICAMENTE con un objeto JSON válido, sin texto alrededor ni bloques de código.`
        : safeUserText;
    const messages = [];
    if (system && String(system).trim()) messages.push({ role: 'system', content: [{ type: 'text', text: String(system) }] });
    messages.push({
        role: 'user',
        content: imageUrl
            ? [{ type: 'text', text }, { type: 'image_url', image_url: { url: imageUrl } }]
            : [{ type: 'text', text }]
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), KIE_CHAT_TIMEOUT_MS);
    let resp, raw;
    try {
        resp = await fetch(`https://api.kie.ai/${path}/v1/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.KIE_API_KEY}` },
            body: JSON.stringify({ messages, stream: false }),
            signal: ctrl.signal
        });
        raw = await resp.text();
    } catch (e) {
        throw new Error(`KIE ${path}: ${e.name === 'AbortError' ? `sin respuesta en ${KIE_CHAT_TIMEOUT_MS / 1000} s` : e.message}`);
    } finally {
        clearTimeout(timer);
    }
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { /* no era JSON */ }
    // KIE contesta HTTP 200 con `code` distinto de 200 cuando falla.
    if (!resp.ok || !data || (data.code && Number(data.code) !== 200)) {
        const reason = data?.msg || data?.error?.message || data?.message || `HTTP ${resp.status}${raw && !data ? `: ${raw.slice(0, 160)}` : ''}`;
        throw new Error(`KIE ${path}: ${reason}`);
    }
    const msg = data?.choices?.[0]?.message?.content;
    const content = Array.isArray(msg)
        ? msg.map(p => (typeof p === 'string' ? p : p?.text || '')).join('')
        : (typeof msg === 'string' ? msg : '');
    if (!content.trim()) {
        throw new Error(`KIE ${path} sin contenido (finish_reason: ${data?.choices?.[0]?.finish_reason || 'unknown'})`);
    }
    return { content, raw: data, provider: 'kie', model: path };
};

const ADAPTERS = {
    openai: generateWithOpenAI,
    anthropic: generateWithAnthropic,
    gemini: generateWithGemini,
    kie: generateWithKie
};

// ── Proveedores SIN SALDO se apartan un rato (v4.1416) ──
//
// Un proveedor que contesta «sin créditos» va a contestar lo mismo en la
// llamada siguiente: insistir sólo suma segundos a cada análisis (un Reel de
// seis fotos hace decenas de llamadas de visión). Se aparta 10 minutos y la
// cadena pasa directo al siguiente. Si TODOS están apartados se prueban igual:
// nunca se falla sin intentar.
const QUOTA_COOLDOWN_MS = 10 * 60 * 1000;
const quotaCooldown = new Map();
export const isQuotaError = (message) =>
    /no credits remaining|credits are depleted|insufficient[_ ]quota|exceeded your current quota|billing|HTTP 402|\b402\b|insufficient (balance|credits)|credit balance is too low/i.test(String(message || ''));
const coolingDown = (p) => (quotaCooldown.get(p) || 0) > Date.now();

// ─── Public API ────────────────────────────────────────────────────────────

// Generate copy with the requested provider. Falls back automatically through
// every available provider so a transient Gemini hiccup doesn't leave the copy
// empty — order: requested first, then DEFAULT_COPY_PROVIDER, then any other
// configured provider as last resort. Throws only when ALL of them fail.
export const generateCopy = async ({
    provider = DEFAULT_COPY_PROVIDER,
    system,
    systemPrompt,
    userText,
    prompt,
    imageUrl = null,
    temperature = 0.6,
    maxTokens = 1400,
    jsonMode = false,
    format = null,
    model = null,
    fallbackChain = null
}) => {
    const finalSystem = (system || systemPrompt || '').trim();
    const finalUserText = (userText || prompt || '').trim();
    const finalJsonMode = Boolean(jsonMode || format === 'json');

    // Build the providers to try: requested first, then platform default, then
    // every other configured provider as a safety net. Dedup keeps order.
    const allAvailable = Object.keys(COPY_PROVIDERS).filter(isProviderAvailable);
    const fullChain = (fallbackChain || [provider, DEFAULT_COPY_PROVIDER, ...allAvailable])
        .filter((p, i, a) => p && a.indexOf(p) === i)
        .filter(p => COPY_PROVIDERS[p] && isProviderAvailable(p));
    const warm = fullChain.filter(p => !coolingDown(p));
    const chain = warm.length ? warm : fullChain;

    if (chain.length === 0) {
        throw new Error(`Ningún proveedor de copy disponible (revisar env vars: ${Object.values(COPY_PROVIDERS).map(p => p.envKey).join(', ')})`);
    }

    const errors = [];
    for (const p of chain) {
        try {
            const result = await ADAPTERS[p]({
                system: finalSystem,
                userText: finalUserText,
                imageUrl,
                temperature,
                maxTokens,
                jsonMode: finalJsonMode,
                model
            });
            if (p !== provider) {
                console.warn(`[copywriting] fallback usado: ${provider} → ${p} (fallos previos: ${errors.join(' | ')})`);
            }
            return {
                ...result,
                text: result.content
            };
        } catch (e) {
            console.error(`[copywriting] ${p} falló:`, e.message);
            errors.push(`${p}: ${e.message}`);
            if (isQuotaError(e.message)) {
                quotaCooldown.set(p, Date.now() + QUOTA_COOLDOWN_MS);
                console.warn(`[copywriting] ${p} sin saldo: se aparta ${QUOTA_COOLDOWN_MS / 60000} min.`);
            }
        }
    }
    throw new Error(`Todos los proveedores de copy fallaron — ${errors.join(' | ')}`);
};
