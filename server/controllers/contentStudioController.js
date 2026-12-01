import { isOpenAIAllowed } from '../lib/aiProviderPolicy.js';
import prisma from '../lib/prisma.js';
import sharp from 'sharp';
import { s3 } from '../lib/storage.js';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { createKieImageTask, pollKieImageTask, fetchKieImageBuffer } from '../services/kieService.js';
import { generateCopy, COPY_PROVIDERS, DEFAULT_COPY_PROVIDER, isProviderAvailable } from '../services/copywritingService.js';
// v4.666: las reglas editoriales viven en un solo sitio, compartidas con los
// copies del Creador de Reels. El texto es idéntico al que estaba acá inline.
import { INSTITUTIONAL_VOICE, dateClause, identityClause } from '../lib/institutionalVoice.js';
import { resolveContext } from '../lib/publicationContext.js';
// v4.967 — «Maneras de Contribuir»: el décimo tipo. Amplía ESTE flujo (misma
// imagen, mismos formatos, mismo autosave, mismo publicar) con el contexto de
// una campaña de contribución detrás del copy.
import { resolveWaysContext } from './waysToContributeController.js';
import { savePublicationOrigin } from '../lib/publicationOrigin.js';
import { validateEmergencyCopy, buildRetryInstruction } from '../lib/emergencySpec.js';
import { resolveTenantScope } from '../lib/contentStudioFeatures.js';

// Multi-engine registry. Each entry maps the public engine id (used by the UI) to its
// implementation metadata. Phase 1 (v4.326): KIE.AI via Nano Banana + OpenAI gpt-image-1.
// Future phases will fill in flux_kontext, nano_banana (standalone), higgsfield.
const ENGINES = {
    kie: {
        label: 'KIE.AI · Nano Banana (Gemini 2.5 Flash Image)',
        engineKey: 'kie+nano-banana-edit',
        available: true
    },
    openai: {
        label: 'OpenAI · gpt-image-1 (experimental)',
        engineKey: 'gpt-image-1+i2i-direct',
        // v4.1417: deshabilitado por política (la imagen va por KIE). Pedirlo
        // cae al motor por defecto. `OPENAI_ENABLED=true` lo devuelve.
        get available() { return isOpenAIAllowed() && Boolean(process.env.OPENAI_API_KEY); }
    },
    flux_kontext: { label: 'Flux Kontext', engineKey: 'flux-kontext', available: false },
    nano_banana: { label: 'Nano Banana (standalone)', engineKey: 'nano-banana-standalone', available: false },
    higgsfield: { label: 'Higgsfield', engineKey: 'higgsfield', available: false }
};
const DEFAULT_ENGINE = 'kie';

// ⚠️ EL CATÁLOGO DE TIPOS NO VIVE ACÁ, Y HASTA v4.966 SÍ VIVÍA — DOS VECES.
//
// La regla de v4.667 dice que el catálogo tiene UNA sola fuente
// (`lib/publicationContext.js`) «o el cliente ve dos personalidades distintas
// de la misma plataforma». La v4.833 resolvió la copia del navegador y dejó
// ÉSTA en pie: este controlador seguía con su propio `TYPE_PROMPTS` y su propio
// `INTEREST_AREAS`, idénticos por casualidad. No daba ningún error —los dos
// decían lo mismo— y por eso nadie lo notó; lo que hacía era que agregar un
// tipo al catálogo NO LLEGARA AL GENERADOR: el tipo aparecía en la pantalla, se
// mandaba en la petición, y acá caía a `standard` en silencio. Es la clase de
// fallo que este archivo documenta una y otra vez: no falla ruidosamente,
// entrega otra cosa. Se destapó al agregar el décimo tipo en v4.967.
//
// `resolveContext` normaliza además lo que llega del navegador: un tipo o un
// área inventados caen al default en vez de romper el prompt.

const PLATFORM_LIMITS = { facebook: 600, instagram: 2200, x: 280, linkedin: 1300 };

// Output dimensions per format.
//   portrait  → 4:5 (1080×1350)   FB / LinkedIn feed
//   instagram → 2:3 (1080×1620)   IG feed específicamente, más vertical (v4.381)
//   landscape → 3:2 (1536×1024)   X / Twitter
//
// IG acepta hasta 4:5 oficialmente, pero el equipo prefiere 2:3 (más alto sin
// llegar a 9:16 Stories) — más impacto visual en el feed sin entrar a Reels.
const FORMAT_SIZES = {
    portrait:  { width: 1080, height: 1350 },
    instagram: { width: 1080, height: 1620 },
    landscape: { width: 1536, height: 1024 }
};

// gpt-image-1 only supports three sizes (1024×1024 / 1024×1536 / 1536×1024).
// portrait  → 1024×1536 (2:3, cropeamos top/bottom para llegar a 4:5)
// instagram → 1024×1536 (¡es 2:3 exacto! sin crop, sólo resize → lossless)
// landscape → 1536×1024 (3:2 exacto)
const ENGINE_NATIVE_SIZES = {
    portrait:  '1024x1536',
    instagram: '1024x1536',
    landscape: '1536x1024'
};

const fetchImageBuffer = async (url) => {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`No se pudo descargar la imagen (${resp.status})`);
    return Buffer.from(await resp.arrayBuffer());
};

// Enhance the original photo without touching identity:
// cinematic color, sharpening and modest contrast — pure pixel-space ops, zero AI drift.
const enhanceOriginal = async (buffer) => {
    return sharp(buffer)
        .removeAlpha()
        .modulate({ brightness: 1.03, saturation: 1.08 })
        .linear(1.05, -3) // mild contrast boost
        .sharpen({ sigma: 1.0, m1: 0.5, m2: 2.0 })
        .toFormat('png')
        .toBuffer();
};

// Build a simple, direct portrait/landscape conversion prompt — the same kind of prompt
// ChatGPT uses internally when asked "regenera esta foto en formato portrait". We keep
// it short and direct because gpt-image-1 in maskless image-to-image mode handles the
// composition / extension reasoning itself; complex prompts with long blacklists were
// counterproductive in prior versions (the model fixated on the listed elements).
const buildSimplePrompt = ({ targetFormat }) => {
    let aspectLabel, extendDirection;
    if (targetFormat === 'landscape') {
        aspectLabel = 'landscape 3:2 (1536×1024)';
        extendDirection = 'extending the side scenery (left and right) naturally outward';
    } else if (targetFormat === 'instagram') {
        aspectLabel = 'vertical portrait 2:3 (1080×1620)';
        extendDirection = 'extending the upper background (sky, treetops, ceiling) upward and the lower surface (ground, grass, floor) downward, with more vertical depth than a standard 4:5 portrait';
    } else {
        aspectLabel = 'portrait 4:5 (1080×1350)';
        extendDirection = 'extending the upper background (sky, treetops, ceiling) upward and the lower surface (ground, grass, floor) downward';
    }
    return `Regenerate this photograph in higher quality and convert it to ${aspectLabel} aspect ratio, ${extendDirection}. Preserve all the people in the original, their faces, expressions, clothing, flags, banners, signs and objects. ${PHYSICAL_COHERENCE_CLAUSE} The extension must read as the same scene captured by the same camera with a different frame. Output a single coherent natural photograph.`;
};

// v4.988 — Coherencia física de los objetos, en POSITIVO (regla del sitio:
// nada de listas negras). Nació de una pieza real: una bolsa de maíz sellada
// de la que el producto salía por un BORDE lateral. Un empaque se abre por
// arriba y lo que se vierte sale por esa abertura; los sellos de los costados
// y del fondo quedan cerrados. Se dice cómo se comportan las cosas, no qué
// está prohibido.
export const PHYSICAL_COHERENCE_CLAUSE = 'Every object behaves the way it does in real life: a sealed package stays sealed along its side and bottom seams and opens only at the top, so anything poured or served comes out through that top opening; liquids and grains fall with gravity, and containers hold what they show.';

// Normalise the engine's output to the target dimensions. Most engines support
// a discrete set of aspect ratios that don't match 4:5 exactly, so we centre-crop
// & resize to the canonical FB/IG portrait size. This is geometry only — no
// composite / no mask / no blur — so it doesn't break the "no postprocess" rule.
const normaliseToTarget = async (buffer, { width, height }) => {
    return sharp(buffer)
        .resize(width, height, { fit: 'cover', position: 'center' })
        .png()
        .toBuffer();
};

// ENGINE: OpenAI gpt-image-1 (image-to-image, no mask).
// The model receives the original photo as a reference and regenerates it at the
// engine's nearest native size (1024x1536 for portrait, 1536x1024 for landscape).
// input_fidelity:"high" keeps people / faces close to the input. Output is then
// centre-cropped to the canonical 4:5 (1080×1350) — geometry only, no mask /
// composite / blur.
const generateWithOpenAI = async ({ originalBuffer, prompt, targetFormat }) => {
    const formData = new FormData();
    formData.append('model', 'gpt-image-1');
    formData.append('image', new Blob([originalBuffer], { type: 'image/png' }), 'image.png');
    formData.append('prompt', prompt);
    formData.append('size', ENGINE_NATIVE_SIZES[targetFormat]);
    formData.append('quality', 'high');
    formData.append('input_fidelity', 'high');
    formData.append('n', '1');

    const resp = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
        body: formData
    });

    const data = await resp.json();
    if (!resp.ok || !data?.data?.[0]?.b64_json) {
        const reason = data?.error?.message || `HTTP ${resp.status}`;
        throw new Error(`gpt-image-1 regeneration failed: ${reason}`);
    }
    return Buffer.from(data.data[0].b64_json, 'base64');
};

// ENGINE: KIE.AI via the Nano Banana (Gemini 2.5 Flash Image) model.
// KIE.AI is a gateway over many image models; we pick `google/nano-banana-edit` because
// it specialises in identity-preserving edits / outpainting. The call is async: we submit
// the task, poll until completion (~30-60s typical), then download the produced image
// and return its buffer so the standard upload flow can place it in our S3 bucket.
const generateWithKie = async ({ imageUrl, prompt, targetFormat }) => {
    // Aspect ratio nativo según target. KIE Nano Banana acepta strings tipo
    // '4:5', '2:3', '3:2'. normaliseToTarget se encarga del fit final.
    const aspectRatio = targetFormat === 'landscape'
        ? '3:2'
        : targetFormat === 'instagram'
            ? '2:3'
            : '4:5';
    const taskId = await createKieImageTask({
        model: 'google/nano-banana-edit',
        prompt,
        imageUrl,
        aspectRatio,
        outputFormat: 'png'
    });
    console.log(`[STUDIO] KIE image task created: ${taskId} (nano-banana-edit, ${aspectRatio})`);
    const resultUrl = await pollKieImageTask(taskId, { maxWaitMs: 100_000, intervalMs: 3000 });
    console.log(`[STUDIO] KIE image ready: ${resultUrl}`);
    return fetchKieImageBuffer(resultUrl);
};

// Compute the centered placement for the original inside the target canvas. Used only by
// the framed fallback path now that the AI output is returned as-is.
const computePlacement = (origW, origH, targetW, targetH) => {
    const origAspect = origW / origH;
    const targetAspect = targetW / targetH;

    let placedW, placedH;
    if (Math.abs(origAspect - targetAspect) < 0.04) {
        const scale = 0.94;
        if (origAspect > targetAspect) {
            placedW = Math.round(targetW * scale);
            placedH = Math.round(placedW / origAspect);
        } else {
            placedH = Math.round(targetH * scale);
            placedW = Math.round(placedH * origAspect);
        }
    } else if (origAspect > targetAspect) {
        placedW = targetW;
        placedH = Math.round(targetW / origAspect);
    } else {
        placedH = targetH;
        placedW = Math.round(targetH * origAspect);
    }

    const top = Math.floor((targetH - placedH) / 2);
    const left = Math.floor((targetW - placedW) / 2);

    return { placedW, placedH, top, left };
};

// Pure-pixel fallback when the AI call fails: scale the original to fit the target canvas
// and center it on a neutral grey backdrop. Used only on hard errors / timeouts.
const buildFramedFallback = async (originalBuffer, targetW, targetH) => {
    const meta = await sharp(originalBuffer).metadata();
    const { placedW, placedH, top, left } = computePlacement(meta.width, meta.height, targetW, targetH);

    const resized = await sharp(originalBuffer)
        .resize(placedW, placedH, { fit: 'fill' })
        .png()
        .toBuffer();

    return sharp({
        create: { width: targetW, height: targetH, channels: 3, background: { r: 245, g: 245, b: 245 } }
    })
        .composite([{ input: resized, top, left }])
        .png()
        .toBuffer();
};

const uploadGeneratedImage = async ({ buffer, clubId, variant }) => {
    const bucket = process.env.AWS_BUCKET_NAME || 'rotary-platform-assets';
    const key = `clubs/${clubId || 'global'}/content-studio/ai-post-${Date.now()}-${variant}.png`;
    await s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: buffer,
        ContentType: 'image/png'
    }));
    const encodedKey = key.split('/').map(seg => encodeURIComponent(seg)).join('/');
    return `https://${bucket}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${encodedKey}`;
};

export const generatePost = async (req, res) => {
    try {
        console.log('--- START GENERATE POST (v4.393 — nuevos presets de tipo: networking + endpolio + crowdfunding) ---');
        const { imageUrl, config = {} } = req.body;
        if (!imageUrl) return res.status(400).json({ error: 'Falta la URL de la imagen.' });

        // Resolve clubId from MULTIPLE sources in priority order, BEFORE generating
        // copy. La biblioteca permite a system admins generar para clubes que ellos
        // no tienen asignados — el clubId real viene en req.body.imageId (UUID de
        // Media) o se puede inferir del path del imageUrl. ANTES (v4.387) esta
        // resolución corría sólo en el bloque de autosave, por lo que el copy ya
        // se había generado sin el nombre del club (resultado: "En el Club Rotario"
        // genérico aunque la imagen perteneciera a Club Rotario Buga). Fix v4.388.
        let clubId = req.user.role === 'administrator'
            ? (req.body.clubId || req.user.clubId || null)
            : (req.user.clubId || null);

        // Fallback A: imageId apunta a un Media row. Tomar Media.clubId o
        // Media.sourceId cuando sourceType='club'. Aceptamos cualquier formato
        // UUID (no sólo v4) — la regex estricta de antes filtraba casos válidos.
        if (!clubId && req.body.imageId && req.body.imageId !== 'uploaded') {
            const anyUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
            if (anyUuid.test(req.body.imageId)) {
                try {
                    const m = await prisma.media.findUnique({
                        where: { id: req.body.imageId },
                        select: { clubId: true, sourceId: true, sourceType: true }
                    });
                    if (m?.clubId) clubId = m.clubId;
                    else if (m?.sourceType === 'club' && m?.sourceId) clubId = m.sourceId;
                } catch { /* ignore, sigue intentando los otros fallbacks */ }
            }
        }

        // Fallback B: el imageUrl tiene path tipo "clubs/<uuid>/..." (S3 key).
        if (!clubId && imageUrl) {
            const pathMatch = imageUrl.match(/\/clubs\/([0-9a-f-]{36})\//i);
            if (pathMatch) {
                try {
                    const c = await prisma.club.findUnique({ where: { id: pathMatch[1] }, select: { id: true } });
                    if (c) clubId = c.id;
                } catch { /* ignore */ }
            }
        }
        if (clubId) console.log(`[STUDIO] ClubId resuelto: ${clubId} (req.user=${req.user.clubId || 'null'}, body=${req.body.clubId || 'null'}, imageId=${req.body.imageId || 'null'})`);
        else console.log(`[STUDIO] ClubId NO resuelto — el copy usará fallback genérico y el autosave se skippeará.`);

        const targetFormat = config.targetFormat === 'landscape' ? 'landscape' : 'portrait';
        const ctx = resolveContext({ type: config.type, interestArea: config.interestArea });
        const typeMeta = { tone: ctx.tone, focus: ctx.focus };
        const areaMeta = ctx.areaDescription;

        // Resolve the engine: validate the requested id against the registry, fall back
        // to the default if missing or not yet available. Phase 1 only ships `kie` and
        // `openai`; other entries in ENGINES are placeholders for future phases.
        const requestedEngine = ENGINES[config.engine] && ENGINES[config.engine].available
            ? config.engine
            : DEFAULT_ENGINE;
        console.log(`[STUDIO] Engine resolved: ${requestedEngine} (${ENGINES[requestedEngine].label})`);

        // Resolve club identity. We need the full institutional context (name + category
        // + city) so the copy generator can: (a) always use the SPECIFIC club name
        // instead of a generic "El Club Rotario", and (b) normalize "Rotary X" → "Club
        // Rotario X" when the entity is actually a Club (category='club'). Other
        // categories (association, exchange_program, event, conference, project_fair,
        // foundation) keep their original wording because "Asociación Rotaria" /
        // "Programa de Intercambio Rotary" / "Fundación Rotaria" are valid as-is.
        let clubName = null;
        let clubCategory = null;
        let clubCity = null;
        if (clubId) {
            const club = await prisma.club.findUnique({
                where: { id: clubId },
                select: { name: true, category: true, city: true }
            });
            if (club?.name) {
                clubName = club.name;
                clubCategory = club.category || null;
                clubCity = club.city || null;
                // Normalización institucional: en clubes rotarios, "Rotary Bogotá Usaquén"
                // se escribe en español como "Club Rotario Bogotá Usaquén". Aplica solo
                // a category='club' para no corromper nombres de eventos, fundaciones, etc.
                if (clubCategory === 'club' && /^rotary\b/i.test(clubName)) {
                    clubName = `Club Rotario${clubName.slice('Rotary'.length)}`;
                }
            }
        }
        // Fallback solo si no hay club asociado en absoluto. NO genérico — pedimos al
        // modelo que evite frasear "El Club Rotario" si no hay nombre real disponible.
        const hasSpecificClubName = !!clubName;
        if (!clubName) clubName = 'Club Rotario';

        // Fecha real del evento (opcional). Solo se inyecta al prompt si el caller
        // la suministra explícitamente — NUNCA se autogenera ni se infiere de "hoy".
        // El equipo cliente reportó que inyectar "fecha de hoy" hacía que el modelo
        // inventara fechas relativas ("el próximo sábado 24 de mayo"), lo cual es
        // institucionalmente inaceptable (v4.387).
        const eventDateRaw = typeof config.eventDate === 'string' && config.eventDate.trim()
            ? config.eventDate.trim()
            : null;
        let eventDateHuman = null;
        if (eventDateRaw) {
            const d = new Date(eventDateRaw);
            if (!isNaN(d.getTime())) {
                eventDateHuman = d.toLocaleDateString('es-ES', {
                    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
                });
            }
        }

        // ── El contexto de la campaña, cuando el tipo lo exige (v4.967) ──
        //
        // Se resuelve ANTES de gastar una sola llamada al modelo ni de tocar el
        // motor de imagen: si la campaña no se puede resolver, no se genera una
        // publicación genérica y se la presenta como si tuviera su contexto —
        // quien la pidió creería que salió con los datos de la campaña.
        //
        // Para los otros nueve tipos `ways` queda en null y el flujo de siempre
        // no cambia ni una línea.
        let ways = null;
        if (ctx.needsCampaign) {
            ways = await resolveWaysContext(req, config, { imageUrl, clubName: hasSpecificClubName ? clubName : '' });
            if (ways?.error) return res.status(400).json({ error: ways.error });
            console.log(`[STUDIO] Maneras de Contribuir · campaña «${ways.campaign.name}» · objetivo ${ways.objective} · contexto adicional ${ways.additionalContext ? `${ways.additionalContext.length} chars` : 'VACÍO (se genera igual)'}`);
        }

        // 1) Fetch + enhance the original (no AI in this step — preserves identity 100%).
        const originalBuffer = await fetchImageBuffer(imageUrl);
        const enhancedBuffer = await enhanceOriginal(originalBuffer);

        // 2) GPT-4o copywriter + scene analyst (multimodal). Generates social copy + an
        //    English visual_prompt describing the surrounding scene for outpainting context.
        let parsed = {
            facebook: { copy: '', hashtags: '', cta: '' },
            instagram: { copy: '', hashtags: '', cta: '' },
            x: { copy: '', hashtags: '', cta: '' },
            linkedin: { copy: '', hashtags: '', cta: '' },
            visual_prompt: ''
        };
        let copyError = null;
        let copyProvider = null;
        let copyModel = null;
        // Los avisos de veracidad que sobrevivieron a los reintentos. Se
        // DEVUELVEN: un copy que no cumple se entrega, pero callar que no
        // cumple sería el defecto opuesto al de descartarlo.
        let copyIssues = [];
        try {
            // Resolve the copy provider: caller-supplied (config.copyEngine) or
            // platform default. The service handles fallback if the requested
            // one fails or has no env key configured.
            const requestedCopyEngine = config.copyEngine && COPY_PROVIDERS[config.copyEngine]
                ? config.copyEngine
                : DEFAULT_COPY_PROVIDER;

            // La cláusula de veracidad se SUMA a la voz institucional cuando
            // hay campaña detrás. Es la capa 2 de las tres que impiden inventar
            // (la 1 es el brief, que declara lo que NO se sabe; la 3 es
            // `validateEmergencyCopy`, más abajo, que es la que lo hace cierto).
            const systemPrompt = ways
                ? `${INSTITUTIONAL_VOICE}\n\n${ways.factClause}`
                : INSTITUTIONAL_VOICE;

            const userPrompt = `Entidad: "${clubName}"${clubCategory ? ` (categoría: ${clubCategory})` : ''}${clubCity ? ` — ciudad: ${clubCity}` : ''}.
${identityClause(hasSpecificClubName)}
${dateClause(eventDateHuman)}
Tipo de publicación: ${ctx.typeLabel} — tono ${typeMeta.tone}, foco ${typeMeta.focus}.
Área de enfoque Rotary: ${areaMeta}.
${ways ? `\n${ways.brief}\n` : ''}
Devuelve este JSON exacto:
{
  "facebook":  { "copy": "...", "hashtags": "#... #...", "cta": "..." },
  "instagram": { "copy": "...", "hashtags": "#... #...", "cta": "..." },
  "x":         { "copy": "...", "hashtags": "#... #...", "cta": "..." },
  "linkedin":  { "copy": "...", "hashtags": "#... #...", "cta": "..." },
  "visual_prompt": "..."
}

Reglas de copy:
- facebook hasta ~600 caracteres, instagram hasta ~2200, x máx 260 (deja aire para hashtags), linkedin hasta ~1300.
- Hashtags: 5-8 relevantes y específicos al área Rotary + club + temática (sin #rotaryclub genérico repetido en todas).
- CTA: una sola frase concreta y accionable (ej: "Sumate a esta iniciativa", "Conocé más en nuestras redes", "Doná en el link de la bio"). NO menciones días específicos en el CTA si no te fueron provistos.
- No describas la imagen literalmente; conecta con el propósito y la comunidad.
- Sin emojis si es linkedin; máx 2 emojis sutiles en las otras.
- Las cuatro redes NO llevan el mismo texto: los HECHOS son idénticos, pero cambian la extensión, la estructura, el CTA, los hashtags y la densidad de información. Instagram narra, X sintetiza, LinkedIn contextualiza para pares institucionales, Facebook conversa.${ways ? `
- Esta publicación es de «Maneras de Contribuir». El CTA nombra una manera CONCRETA de las que la campaña ofrece; si el objetivo no es recaudar, no pidas dinero.${ways.url ? ` El único enlace que podés mencionar es ${ways.url}.` : ' No menciones ningún enlace: la campaña no tiene una dirección publicada.'}` : ''}

visual_prompt (en INGLÉS, 2-4 frases muy específicas): describe SOLAMENTE el entorno físico VACÍO de la foto, como si las personas no estuvieran. Incluí TODOS estos elementos con colores y matices precisos:
  - Cielo o techo (color exacto: ej "pale grey-blue with warm haze near the horizon, scattered cirrus clouds", NO "blue sky with clouds")
  - Piso/superficie (textura y color: ej "wet darker tan sand with visible footprints and scattered seaweed", NO "sandy beach")
  - Iluminación (dirección, calidez, intensidad: ej "soft morning sunlight from the upper right, slightly hazy, low-contrast")
  - Atmósfera general (humedad, polvo, niebla si aplica)
  - Distant background elements (vegetación, agua, paredes, ventanas)
NO menciones personas, rostros, ropa, banderas, logos, banners, texto, ni elementos institucionales.`;

            // ── El modelo ESCRIBE, el código DECIDE ──────────────────────
            //
            // Con campaña detrás hay hasta tres intentos y cada uno se
            // comprueba contra los datos suministrados; el reintento le
            // devuelve al modelo LA REGLA CONCRETA que rompió, que es lo único
            // que corrige de verdad — pedirle «revisá los datos» no corrige
            // nada (regla de `templateComposer.js` y de `seoAI.js`).
            //
            // Sin campaña se hace UNA sola pasada y todo se comporta como
            // siempre: los otros nueve tipos no pagan ni una llamada de más.
            const MAX_TRIES = ways ? 3 : 1;
            let userTextActual = userPrompt;
            let result = null;
            for (let intento = 1; intento <= MAX_TRIES; intento++) {
                result = await generateCopy({
                    provider: requestedCopyEngine,
                    system: systemPrompt,
                    userText: userTextActual,
                    imageUrl,
                    temperature: typeof config.temperature === 'number' ? config.temperature : 0.6,
                    // v4.392: bump a 4000 (antes 2400). El prompt institucional v4.387 + 4
                    // plataformas con copy completo (~2200 chars IG) + hashtags + cta +
                    // visual_prompt rebasaba el límite anterior. Gemini ahora arranca en
                    // 8000 internamente; OpenAI/Anthropic usan este valor.
                    maxTokens: 4000,
                    jsonMode: true
                    // Sin fallbackChain custom — usamos el default del service que prueba
                    // requested → DEFAULT → todos los otros configurados como safety net.
                });
                copyProvider = result.provider;
                copyModel = result.model;
                let parsedRaw;
                try {
                    parsedRaw = JSON.parse(result.content);
                } catch (parseErr) {
                    throw new Error(`${result.provider} (${result.model}) devolvió JSON inválido: ${parseErr.message}. Primeros 200 chars: ${result.content.slice(0, 200)}`);
                }
                parsed = { ...parsed, ...parsedRaw };

                if (!ways) break;

                // Se valida TODO lo que se va a publicar. Un copy de Facebook
                // limpio con uno de Instagram inventando una cifra es el mismo
                // defecto por la otra puerta.
                copyIssues = [];
                for (const red of ['facebook', 'instagram', 'x', 'linkedin']) {
                    const texto = [parsed[red]?.copy, parsed[red]?.cta].filter(Boolean).join(' ');
                    if (!texto) continue;
                    const check = validateEmergencyCopy(texto, ways.factCtx, { field: `texto de ${red}` });
                    if (!check.ok) copyIssues.push(...check.issues.map(i => `[${red}] ${i}`));
                }
                if (!copyIssues.length) break;
                if (intento < MAX_TRIES) userTextActual = `${userPrompt}\n\n${buildRetryInstruction(copyIssues)}`;
            }
            // AGOTADOS LOS INTENTOS EL TRABAJO NO SE TIRA: se entrega CON SUS
            // AVISOS y el usuario, que puede editar el copy en la pantalla,
            // decide. Quitarlo lo dejaría sin ninguno — misma decisión que el
            // guion de la Campaña de Emergencia (v4.783).
            if (copyIssues.length) {
                console.warn(`[STUDIO] Copy entregado con ${copyIssues.length} aviso(s) de veracidad: ${copyIssues.slice(0, 3).join(' | ')}`);
            }
            console.log(`[STUDIO] Copy generado por ${result.provider} (${result.model})`);
        } catch (e) {
            copyError = e.message;
            console.error('[STUDIO] Copy generation failed:', e.message);
            // Continue with empty copy rather than failing the whole pipeline.
        }

        // 3) Image regeneration. Generamos los TRES formatos en paralelo:
        //    - portrait  (4:5)   FB + LinkedIn
        //    - instagram (2:3)   IG específicamente (más vertical, v4.381)
        //    - landscape (3:2)   X / Twitter
        //    El legacy `targetFormat` field se mantiene por compat — si se manda
        //    solo se genera ese formato.
        const VALID_FORMATS = ['portrait', 'instagram', 'landscape'];
        const requestedFormats = Array.isArray(config.formats) && config.formats.length
            ? config.formats.filter(f => VALID_FORMATS.includes(f))
            : VALID_FORMATS;
        // If the caller explicitly asked for a single format via `targetFormat`,
        // honour that. Otherwise default to both.
        const formatsToGenerate = requestedFormats;

        const generateOneFormat = async (format) => {
            const { width: w, height: h } = FORMAT_SIZES[format];
            const prompt = buildSimplePrompt({ targetFormat: format });
            try {
                let aiBuffer;
                if (requestedEngine === 'kie') {
                    aiBuffer = await generateWithKie({ imageUrl, prompt, targetFormat: format });
                } else if (requestedEngine === 'openai') {
                    aiBuffer = await generateWithOpenAI({
                        originalBuffer: enhancedBuffer,
                        prompt,
                        targetFormat: format
                    });
                } else {
                    throw new Error(`Engine '${requestedEngine}' marcado como available pero sin implementación`);
                }
                // Engines return whatever native aspect they support; centre-crop to the
                // canonical FB/IG dimensions before uploading. Geometry only — no AI,
                // no overlays, no masks. Preserves identity intact.
                aiBuffer = await normaliseToTarget(aiBuffer, { width: w, height: h });
                const url = await uploadGeneratedImage({ buffer: aiBuffer, clubId, variant: `${format}-${requestedEngine}` });
                return { format, url, engine: ENGINES[requestedEngine].engineKey, error: null, width: w, height: h };
            } catch (e) {
                console.warn(`[STUDIO] Engine '${requestedEngine}' falló para ${format}, fallback a framed original:`, e.message);
                try {
                    const framedFallback = await buildFramedFallback(enhancedBuffer, w, h);
                    const url = await uploadGeneratedImage({ buffer: framedFallback, clubId, variant: `${format}-fallback` });
                    return { format, url, engine: 'sharp-framed-only', error: e.message, width: w, height: h };
                } catch (fallbackErr) {
                    return { format, url: null, engine: null, error: `${e.message} | fallback: ${fallbackErr.message}`, width: w, height: h };
                }
            }
        };

        // Run all requested formats in parallel — both KIE.AI calls go out at the
        // same time, halving the wait compared to sequential generation.
        const formatResults = await Promise.all(formatsToGenerate.map(generateOneFormat));

        // Build the response: a map { portrait: {...}, landscape: {...} } plus
        // top-level legacy fields (generatedImageUrl, format, engine) pointing at
        // the primary format (the one the caller explicitly asked for, or portrait
        // by default) so existing frontend code keeps working unchanged.
        const primaryFormat = VALID_FORMATS.includes(config.targetFormat) ? config.targetFormat : 'portrait';
        const generatedImages = {};
        let imageError = null;
        let usedEngine = null;
        for (const r of formatResults) {
            if (r.url) {
                generatedImages[r.format] = {
                    url: r.url,
                    engine: r.engine,
                    dimensions: `${r.width}x${r.height}`,
                    error: r.error
                };
            }
            if (r.format === primaryFormat) {
                imageError = r.error;
                usedEngine = r.engine;
            }
        }
        const primary = generatedImages[primaryFormat] || generatedImages.portrait || generatedImages.instagram || generatedImages.landscape;
        const finalUrl = primary?.url || null;
        if (!usedEngine && primary?.engine) usedEngine = primary.engine;

        // ─── Autosave en la Biblioteca de Publicaciones (v4.345) ─────────────
        // Toda generación queda guardada en SocialPublication para historial /
        // reuso / re-publicación, independientemente de si el usuario después
        // publica o no. El clubId YA fue resuelto al inicio del handler (v4.388),
        // así que acá lo usamos directamente — antes la resolución corría dos
        // veces (una vacía para el copy y otra completa para el autosave), por
        // lo que el copy salía con nombre genérico.
        let draftId = null;

        // Estado para la biblioteca: 'draft' cuando todo OK, 'error' si la
        // generación de imagen falló total o parcialmente. Así toda intención
        // de generar queda capturada en el historial (v4.387).
        // v4.389: SIEMPRE intentamos guardar, aunque clubId sea null (system admin
        // generando sin contexto de club). Requiere migración SQL:
        //   ALTER TABLE "SocialPublication" ALTER COLUMN "clubId" DROP NOT NULL;
        const hasAnyImage = !!finalUrl;
        const autoStatus = hasAnyImage ? 'draft' : 'error';
        let autosaveError = null; // se devuelve al frontend para que muestre un toast si falló
        // Helper defensivo: si la columna imageUrlInstagram todavía no existe
        // en la DB (migración v4.381 pendiente), reintentamos sin ese campo
        // para no romper el autosave. La columna se agrega corriendo:
        //   ALTER TABLE "SocialPublication" ADD COLUMN IF NOT EXISTS "imageUrlInstagram" TEXT;
        const buildBaseDraftData = (includeInstagram) => ({
            clubId: clubId || null,
            userId: req.user.id || null,
            imageUrl: finalUrl,
            ...(includeInstagram ? { imageUrlInstagram: generatedImages.instagram?.url || null } : {}),
            imageUrlLandscape: generatedImages.landscape?.url || null,
            platformCopies: {
                facebook: parsed.facebook,
                instagram: parsed.instagram,
                x: parsed.x,
                linkedin: parsed.linkedin
            },
            targetAccounts: [], // se completa cuando el user publica/programa
            status: autoStatus,
            sourceImageId: req.body.imageId && req.body.imageId !== 'uploaded' ? req.body.imageId : null,
            generatedBy: usedEngine ? `ai-${usedEngine.split('+')[0]}` : 'ai',
            aiModelImage: usedEngine,
            aiModelCopy: copyProvider && copyModel ? `${copyProvider}/${copyModel}` : null
        });
        try {
            let draft;
            try {
                draft = await prisma.socialPublication.create({ data: buildBaseDraftData(true) });
            } catch (innerErr) {
                if (/imageUrlInstagram|column .* does not exist|Unknown arg/i.test(innerErr.message)) {
                    console.warn('[STUDIO] Reintentando autosave SIN imageUrlInstagram — la migración SQL v4.381 está pendiente en la DB.');
                    // v4.391: usamos `select` para que Prisma NO haga RETURNING * (que
                    // intentaría leer imageUrlInstagram y fallar). Con select explícito
                    // sólo se devuelve el id, evitando el bug de "column does not exist".
                    draft = await prisma.socialPublication.create({
                        data: buildBaseDraftData(false),
                        select: { id: true, clubId: true, status: true }
                    });
                } else {
                    throw innerErr;
                }
            }
            draftId = draft.id;
            console.log(`[STUDIO] Publicación guardada en biblioteca: ${draftId} (club ${clubId || 'NULL'}, status=${autoStatus})`);
            // ── De dónde salió esta publicación (v4.967, punto 12) ────────
            //
            // Vive en `SocialPublicationOrigin`, tabla propia FUERA de Prisma:
            // una columna nueva en `SocialPublication` es el riesgo de
            // despliegue de la regla de `logo_intl` sobre el listado de la
            // Biblioteca y el cron de programadas. Ver la cabecera de
            // `ensurePublicationOriginSchema.js`.
            //
            // NUNCA revierte la publicación: la publicación ya está guardada y
            // perderla por no poder anotar su procedencia sería cambiar un
            // problema de trazabilidad por uno de contenido.
            const mediaIdFoto = req.body.imageId && req.body.imageId !== 'uploaded' ? req.body.imageId : null;
            await savePublicationOrigin({
                publicationId: draftId,
                clubId: clubId || null,
                publicationType: ctx.type,
                ...(ways ? ways.origin : {}),
                mediaIds: [...(ways?.origin?.mediaIds || []), mediaIdFoto].filter(Boolean),
                mediaUrls: [...(ways?.origin?.mediaUrls || []), imageUrl].filter(Boolean),
                platforms: ['facebook', 'instagram', 'x', 'linkedin'],
                config: {
                    interestArea: ctx.interestArea,
                    engine: usedEngine,
                    copyProvider, copyModel,
                    formats: Object.keys(generatedImages),
                },
                issues: copyIssues,
            });
        } catch (e) {
            // Pattern matching para casos conocidos de migración pendiente:
            //   - clubId null & schema todavía NOT NULL → migración v4.389
            //   - imageUrlInstagram missing → migración v4.381
            if (!clubId && /null value in column "clubId"|violates not-null|NOT NULL constraint failed/i.test(e.message)) {
                autosaveError = 'La migración SQL v4.389 está pendiente en la DB. Ejecutá: ALTER TABLE "SocialPublication" ALTER COLUMN "clubId" DROP NOT NULL;';
            } else if (/imageUrlInstagram|column .* does not exist/i.test(e.message)) {
                autosaveError = 'La migración SQL v4.381 está pendiente en la DB. Ejecutá: ALTER TABLE "SocialPublication" ADD COLUMN IF NOT EXISTS "imageUrlInstagram" TEXT;';
            } else {
                autosaveError = e.message;
            }
            console.error(`[STUDIO] ⚠ Autosave falló: ${autosaveError}`);
        }

        res.json({
            success: true,
            content: {
                facebook: parsed.facebook,
                instagram: parsed.instagram,
                x: parsed.x,
                linkedin: parsed.linkedin
            },
            // Legacy: single primary image (kept for backward compat with older callers).
            generatedImageUrl: finalUrl,
            // New (v4.338+): all generated formats in a map.
            generatedImages,
            // New (v4.345): id del draft creado en la Biblioteca para que el
            // publish/schedule subsiguiente pueda referenciarlo en vez de
            // duplicar la row.
            publicationId: draftId,
            // v4.390: outcome explícito del autosave para que el frontend muestre
            // toast si falló, en vez de descubrirlo recién al refrescar la biblioteca.
            autosave: {
                ok: !!draftId,
                publicationId: draftId,
                error: autosaveError,
                clubId: clubId || null,
                status: autoStatus
            },
            metadata: {
                engine: usedEngine,
                format: primaryFormat,
                formats: Object.keys(generatedImages),
                dimensions: primary ? `${primary.dimensions}` : null,
                limits: PLATFORM_LIMITS,
                copyProvider,
                copyModel,
                publicationId: draftId,
                publicationType: ctx.type,
                // v4.967 — qué campaña alimentó el copy y qué avisos de
                // veracidad quedaron. La pantalla los muestra: un copy que no
                // cumple entregado en silencio se publica creyendo que sí.
                ...(ways ? {
                    campaign: {
                        id: ways.campaign.id,
                        name: ways.campaign.name,
                        objective: ways.objective,
                        url: ways.url,
                        assetUsed: ways.asset ? ways.asset.originLabel : null,
                        contextProvided: !!ways.additionalContext,
                    }
                } : {}),
                ...(copyIssues.length ? { copyIssues } : {}),
                ...(imageError ? { imageError } : {}),
                ...(copyError ? { copyError } : {}),
                ...(autosaveError ? { autosaveError } : {})
            }
        });
    } catch (error) {
        console.error('[CRITICAL STUDIO ERROR]:', error);
        res.status(500).json({ error: error.message });
    }
};

// Proxy de descarga: fuerza el "Guardar como" para archivos que viven en S3 o
// en el proveedor, donde el atributo `download` del navegador no aplica por ser
// otro origen.
//
// v4.645: respeta el tipo real del archivo. Antes forzaba image/png, lo que
// dejaba los outros descargados como .png ilegibles. El default sigue siendo png
// para no cambiarle el comportamiento a quien ya lo usaba con imágenes.
export const downloadProxy = async (req, res) => {
    try {
        const { url, filename } = req.query;
        const response = await fetch(url);
        if (!response.ok) return res.status(502).send('No se pudo descargar el archivo');
        const buffer = Buffer.from(await response.arrayBuffer());

        const upstreamType = response.headers.get('content-type') || '';
        const isVideo = upstreamType.startsWith('video/');
        const contentType = isVideo ? upstreamType : 'image/png';
        const extension = isVideo ? 'mp4' : 'png';
        const safeName = String(filename || `rotary-ai-${Date.now()}`)
            .replace(/[^a-zA-Z0-9._-]/g, '-')
            .replace(/\.(png|mp4)$/i, '');

        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', `attachment; filename=${safeName}.${extension}`);
        res.send(buffer);
    } catch (e) { res.status(500).send('Error'); }
};

// v4.645: `config.outro` puede traer un clip de cierre ya renderizado por el
// Generador de Outros IA. Se guarda con el proyecto pero NO entra en las
// imágenes que se le mandan al motor: el outro ya está hecho y debe conservar su
// duración, su resolución y su voz. Si algún día se le pasa a la IA, se pierde
// justamente lo que lo hacía servible.
export const createVideoProject = async (req, res) => {
    try {
        const { images, config } = req.body;
        const project = await prisma.videoProject.create({ data: { title: config.title || `Video ${new Date().toLocaleDateString()}`, sourceImages: images, config, status: 'processing', clubId: req.user.clubId } });
        const { triggerVideoGeneration } = await import('../services/kieService.js');
        const kieTask = await triggerVideoGeneration(project.id, images.map(i => i.url), config);
        await prisma.videoProject.update({ where: { id: project.id }, data: { kieJobId: kieTask.taskId } });
        res.status(201).json(project);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

export const getVideoProjects = async (req, res) => {
    try {
        const tenantScope = await resolveTenantScope(req);
        const where = tenantScope.isGlobal
            ? (req.query?.clubId ? { clubId: String(req.query.clubId).trim() } : {})
            : { clubId: { in: tenantScope.clubIds } };
        const projects = await prisma.videoProject.findMany({ where, orderBy: { createdAt: 'desc' } });
        res.json(projects);
    } catch (e) { res.status(500).json({ error: 'Error' }); }
};

export const connectSocialAccount = async (req, res) => {
    try {
        const account = await prisma.socialAccount.create({ data: { ...req.body, clubId: req.user.clubId } });
        res.status(201).json(account);
    } catch (e) { res.status(500).json({ error: 'Error' }); }
};

export const getSocialAccounts = async (req, res) => {
    try {
        const accounts = await prisma.socialAccount.findMany({ where: { clubId: req.user.clubId } });
        res.json(accounts);
    } catch (e) { res.status(500).json({ error: 'Error' }); }
};

export const schedulePost = async (req, res) => {
    try {
        const post = await prisma.scheduledPost.create({ data: { ...req.body, status: req.body.scheduledFor ? 'scheduled' : 'pending' } });
        res.status(201).json(post);
    } catch (e) { res.status(500).json({ error: 'Error' }); }
};

export const getScheduledPosts = async (req, res) => {
    try {
        const posts = await prisma.scheduledPost.findMany({ include: { video: true, account: true }, orderBy: { createdAt: 'desc' } });
        res.json(posts);
    } catch (e) { res.status(500).json({ error: 'Error' }); }
};

// Webhook único de KIE.AI para todo Content Studio. Un mismo task_id puede ser
// de un video del Creador de Video o de un outro (v4.645), así que se busca en
// los dos lados: primero VideoProject, y si no aparece, OutroProject.
//
// KIE reintenta el webhook si no recibe 2xx, y sus payloads varían entre
// modelos; por eso el task id se lee de varias claves posibles.
export const handleKieWebhook = async (req, res) => {
    try {
        const payload = req.body || {};
        const taskId = payload.task_id || payload.taskId || payload.data?.taskId || payload.data?.task_id;
        const status = payload.status || payload.state || payload.data?.state;
        const output = payload.output || payload.data?.output;

        if (!taskId) return res.status(400).json({ error: 'Webhook sin task_id' });

        const project = await prisma.videoProject.findFirst({ where: { kieJobId: taskId } });
        if (project) {
            const done = String(status).toUpperCase() === 'COMPLETED' || String(status).toLowerCase() === 'success';
            await prisma.videoProject.update({
                where: { id: project.id },
                data: { status: done ? 'ready' : 'failed', videoUrl: output?.video_url }
            });
            return res.json({ success: true, kind: 'video-project' });
        }

        const { handleOutroWebhook } = await import('./outroController.js');
        const handled = await handleOutroWebhook(taskId, payload);
        if (handled) return res.json({ success: true, kind: 'outro' });

        // Escenas del Creador de Reels (v4.663). Van al final porque son las
        // más nuevas y las otras dos búsquedas ya descartaron lo suyo.
        const { handleReelSceneWebhook } = await import('./reelController.js');
        const isReelScene = await handleReelSceneWebhook(taskId, payload);
        if (isReelScene) return res.json({ success: true, kind: 'reel-scene' });

        // 200 a propósito: si el task no es nuestro, un 404 haría que KIE
        // reintentara el webhook indefinidamente.
        console.warn(`[STUDIO] Webhook de KIE con task_id desconocido: ${taskId}`);
        res.json({ success: true, ignored: true });
    } catch (e) {
        console.error('[STUDIO] Webhook error:', e);
        res.status(500).json({ error: e.message });
    }
};

export const syncProjectStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const project = await prisma.videoProject.findUnique({ where: { id } });
        const { checkTaskStatus } = await import('../services/kieService.js');
        const updatedStatus = await checkTaskStatus(project.kieJobId);
        const updated = await prisma.videoProject.update({ where: { id }, data: { status: updatedStatus.status, videoUrl: updatedStatus.videoUrl } });
        res.json(updated);
    } catch (e) { res.status(500).json({ error: 'Error' }); }
};

export const deleteVideoProject = async (req, res) => {
    try {
        await prisma.videoProject.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Error' }); }
};

export const getOAuthUrl = async (req, res) => {
    try {
        const { platform } = req.params;
        const REDIRECT_URI = `${process.env.VITE_API_URL || 'https://app.clubplatform.org/api'}/social/callback/${platform}`;
        let url = '';
        if (platform === 'facebook' || platform === 'instagram') {
            url = `https://www.facebook.com/v18.0/dialog/oauth?client_id=${process.env.META_APP_ID || '2190338908168499'}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement,pages_manage_posts&response_type=code&state=${req.query.clubId}`;
        }
        res.redirect(url);
    } catch (e) { res.status(500).json({ error: 'Error' }); }
};
