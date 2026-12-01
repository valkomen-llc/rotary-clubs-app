// ════════════════════════════════════════════════════════════════════
// AI Canvas Expansion — adaptación de una fotografía a otro formato
// v4.665.0
//
// Convierte una fotografía horizontal o cuadrada al formato del Reel (9:16 por
// defecto) generando lo que falta arriba y abajo, en vez de recortar los lados.
//
// POR QUÉ HACE FALTA
//
// Los motores image-to-video HEREDAN la proporción de la imagen de entrada. Una
// foto apaisada produce un clip apaisado, y el montaje tenía que encuadrarlo con
// `crop` para meterlo en el vertical: se perdían los bordes, que es justo donde
// suelen estar las personas de los extremos. Expandir el lienzo ANTES de animar
// es lo único que evita esa pérdida.
//
// CÓMO, Y POR QUÉ ASÍ
//
// Misma filosofía que el Generador de Publicaciones (`buildSimplePrompt` en
// `contentStudioController.js`), que ya hace esto en producción: se le pide al
// modelo la fotografía REGENERADA en la nueva proporción, extendiendo el fondo,
// y se le enumera lo que debe conservar. SIN máscara y SIN composite.
//
// Las dos alternativas están descartadas por experiencia propia, anotada en
// CLAUDE.md — no reintroducirlas sin una razón muy fuerte:
//
//   · Outpainting CON MÁSCARA grande (v4.317-v4.320): `gpt-image-1` duplicaba
//     el contenido de forma intermitente, con efecto mosaico. El defecto no era
//     el prompt: era el tamaño de la banda enmascarada.
//   · COMPOSITE del original sobre el resultado (v4.323-v4.324, y de nuevo en
//     v4.324 como espejo sembrado): el equipo del cliente lo rechazó dos veces
//     con las mismas palabras — «se ve overlay / montaje».
//
// EL COSTE HONESTO DE ESTA DECISIÓN
//
// Sin composite no se puede GARANTIZAR que el píxel original quede idéntico:
// una regeneración semántica siempre deriva un poco. Lo que sí se puede es
// MEDIRLO. Por eso este módulo no promete preservación: la comprueba sobre la
// región donde vive la foto original y regenera cuando no llega al umbral
// (`verifyExpansion`). Un número comprobable vale más que una promesa.
// ════════════════════════════════════════════════════════════════════

import { createKieImageTask, getKieImageTask, fetchKieImageBuffer } from '../services/kieService.js';
import { generateCopy } from '../services/copywritingService.js';
import { filterProtectAgainstOverlays } from './reelEditRules.js';

// ─── Proveedores ───────────────────────────────────────────────────────────
//
// Registro desacoplado, mismo criterio que los motores de video y el de copy:
// agregar uno es una entrada acá más su `model`. El id del modelo es
// configurable por entorno porque las pasarelas los renombran.
//
// `preservation` es la nota de conservación del contenido de entrada, de 1 a 5.
// Es lo que decide el default: para una pieza institucional con logotipos
// importa más no redibujar la marca que tener el fondo más vistoso.
export const EXPANSION_PROVIDERS = {
    nano_banana: {
        id: 'nano_banana',
        label: 'Nano Banana (Gemini 2.5 Flash Image)',
        gateway: 'kie',
        model: process.env.EXPANSION_MODEL_NANO_BANANA || 'google/nano-banana-edit',
        preservation: 5,
        available: true,
        isDefault: true,
        note: 'El mismo motor que usa el Generador de Publicaciones. Conserva identidad y marca mejor que ningún otro.'
    },
    flux_fill: {
        id: 'flux_fill',
        label: 'Flux Fill (Black Forest Labs)',
        gateway: 'kie',
        model: process.env.EXPANSION_MODEL_FLUX_FILL || 'black-forest-labs/flux-kontext-max',
        preservation: 4,
        available: true,
        note: 'Buena continuidad de fondo y perspectiva. Algo más creativo en las zonas nuevas.'
    },
    seedream: {
        id: 'seedream',
        label: 'Seedream 4 Edit (ByteDance)',
        gateway: 'kie',
        model: process.env.EXPANSION_MODEL_SEEDREAM || 'bytedance/seedream-v4-edit',
        preservation: 4,
        available: process.env.EXPANSION_ENGINE_SEEDREAM_ENABLED === 'true',
        note: 'Cambio de relación de aspecto nativo. Verificar el id del modelo antes de habilitarlo.'
    },
    ideogram: {
        id: 'ideogram',
        label: 'Ideogram Fill',
        gateway: 'kie',
        model: process.env.EXPANSION_MODEL_IDEOGRAM || 'ideogram/edit',
        preservation: 4,
        available: process.env.EXPANSION_ENGINE_IDEOGRAM_ENABLED === 'true',
        note: 'Fuerte en tipografía. Verificar el id del modelo antes de habilitarlo.'
    },
    openai: {
        id: 'openai',
        label: 'OpenAI gpt-image-1',
        gateway: 'openai',
        model: 'gpt-image-1',
        preservation: 3,
        // Deshabilitado a propósito: con bandas grandes duplica en mosaico
        // (v4.317-v4.320). Queda declarado para que no se «redescubra» como
        // idea nueva sin leer por qué se descartó.
        available: false,
        note: 'Descartado: con máscaras grandes duplica el contenido en mosaico. Ver CLAUDE.md.'
    }
};

export const DEFAULT_EXPANSION_PROVIDER =
    (process.env.EXPANSION_PROVIDER && EXPANSION_PROVIDERS[process.env.EXPANSION_PROVIDER]?.available)
        ? process.env.EXPANSION_PROVIDER
        : (Object.values(EXPANSION_PROVIDERS).find(p => p.isDefault && p.available)?.id || 'nano_banana');

export const isExpansionProviderAvailable = (id) => {
    const p = EXPANSION_PROVIDERS[id];
    if (!p || !p.available) return false;
    if (p.gateway === 'kie') return Boolean(process.env.KIE_API_KEY);
    if (p.gateway === 'openai') return Boolean(process.env.OPENAI_API_KEY);
    return false;
};

// ─── Ajustes ───────────────────────────────────────────────────────────────
//
// Todo configurable por entorno. `creativity` y `preservation` son los dos ejes
// que de verdad cambian el resultado; el resto acota cuándo actuar.
export const EXPANSION_SETTINGS = () => ({
    provider: DEFAULT_EXPANSION_PROVIDER,
    // 0 = sólo continuar lo que ya se ve; 1 = permitir inventar ambiente.
    // Bajo a propósito: una pieza institucional no quiere fondo inventado.
    creativity: numberEnv('EXPANSION_CREATIVITY', 0.25, 0, 1),
    // Nota mínima de conservación del original (0-1) para dar por buena la
    // expansión. Por debajo, se regenera.
    minPreservation: numberEnv('EXPANSION_MIN_PRESERVATION', 0.82, 0, 1),
    // Cuánto puede crecer el lienzo.
    //
    // Estuvo en 3,2 hasta v4.713 y ese número dejaba fuera justo el caso más
    // común del cliente. Medido con las tres fotos que se reportaron —2,2:1 a
    // 2,3:1, apaisadas de móvil— hacía falta crecer 3,95× / 4,04× / 4,09×: las
    // tres por encima del techo, las tres rechazadas, las tres recortadas al
    // centro por el montaje. Un 16:9 exacto daba 3,16 y pasaba por los pelos,
    // así que en la práctica cualquier foto más ancha que 16:9 se recortaba.
    //
    // A 4,5 entra todo hasta ~2,53:1, que cubre la foto apaisada de móvil y de
    // cámara. Por encima ya es una panorámica de verdad y se sigue rechazando:
    // el criterio de que a partir de cierto punto el modelo no sostiene la
    // coherencia no cambia, cambia dónde está el punto.
    //
    // EL COSTE, DICHO: a 2,3:1 el original ocupa el 24 % del alto final y el
    // 76 % restante es contenido generado. No es un detalle — es la mayor parte
    // del cuadro. Por eso `generatedFraction` se calcula y se muestra: la
    // decisión entre «perder a las personas de los bordes» y «generar tres
    // cuartos del cuadro» es del usuario, y no se puede tomar sin ver el número.
    maxGrowth: numberEnv('EXPANSION_MAX_GROWTH', 4.5, 1.1, 8),
    // Diferencia de proporción por debajo de la cual NO se toca la imagen.
    // 3 % absorbe redondeos de exportación sin dejar pasar una apaisada.
    tolerance: numberEnv('EXPANSION_TOLERANCE', 0.03, 0.005, 0.2),
    // Reintentos automáticos cuando la comprobación no llega al umbral.
    maxRetries: Math.round(numberEnv('EXPANSION_MAX_RETRIES', 2, 0, 4)),
    // Resolución objetivo del lienzo expandido. Se pide alta porque después la
    // anima un modelo de video: entrar blando es entrar mal.
    targetHeight: Math.round(numberEnv('EXPANSION_TARGET_HEIGHT', 1920, 1080, 3840)),
    autoRegenerate: process.env.EXPANSION_AUTO_REGENERATE !== 'false'
});

function numberEnv(key, dflt, min, max) {
    const raw = Number(process.env[key]);
    return Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : dflt;
}

// ─── Orientación ───────────────────────────────────────────────────────────

// Decide QUÉ hay que hacer con esta imagen. Es la puerta del módulo: una foto
// que ya está en el formato pedido no se toca, y eso es lo más importante que
// hace esta función — no gastar créditos ni arriesgar deriva sin motivo.
export const planExpansion = ({ width, height, targetWidth, targetHeight, settings = EXPANSION_SETTINGS() }) => {
    if (!width || !height) {
        return { action: 'skip', reason: 'No se pudo leer el tamaño de la imagen.', ok: false };
    }

    const sourceRatio = width / height;
    const targetRatio = targetWidth / targetHeight;
    const drift = Math.abs(sourceRatio - targetRatio) / targetRatio;

    if (drift <= settings.tolerance) {
        return {
            action: 'skip',
            reason: 'La imagen ya está en el formato del Reel.',
            ok: true, sourceRatio, targetRatio,
            orientation: 'ya-vertical'
        };
    }

    // Hacia dónde hay que crecer. Con la proporción de destino más estrecha que
    // la de origen (el caso apaisado → vertical), falta ALTURA.
    const grows = sourceRatio > targetRatio ? 'vertical' : 'horizontal';

    // Cuánto lienzo nuevo hace falta, en proporción al original.
    const growth = grows === 'vertical'
        ? (width / targetRatio) / height   // altura final / altura original
        : (height * targetRatio) / width;  // ancho final / ancho original

    const orientation = sourceRatio > 1.15 ? 'horizontal' : (drift <= 0.15 ? 'casi-cuadrada' : 'cuadrada');

    if (growth > settings.maxGrowth) {
        return {
            action: 'skip',
            ok: false,
            orientation, sourceRatio, targetRatio, growth: round(growth), grows,
            reason: `La imagen es demasiado apaisada (${width}×${height}): llegar a ${targetWidth}×${targetHeight} exigiría generar ${round(growth)}× su altura, y a partir de ${settings.maxGrowth}× ningún modelo sostiene la coherencia. Conviene una foto más cuadrada o ya vertical.`
        };
    }

    return {
        action: 'expand',
        ok: true,
        orientation,
        grows,
        sourceRatio: round(sourceRatio),
        targetRatio: round(targetRatio),
        growth: round(growth),
        // Fracción del lienzo final que va a ser contenido NUEVO. Es el número
        // que de verdad predice el riesgo, y el que se muestra.
        generatedFraction: round(1 - 1 / growth)
    };
};

const round = (n) => Number(n.toFixed(3));

// ─── Análisis de la fotografía ─────────────────────────────────────────────
//
// Antes de expandir se mira QUÉ es la foto, porque la continuación correcta
// depende del contexto: un cielo se continúa con cielo, una cocina con muebles
// y pared, una carretera con pavimento. Sin esto el modelo rellena con lo que
// le parece y se nota.
//
// También se identifican los elementos que NO puede tocar. No se le manda una
// máscara —eso duplicaba en mosaico— sino que se le NOMBRAN en el prompt, que
// es lo que este stack ya hace funcionar en el Generador de Publicaciones.
export const PHOTO_TYPES = {
    lifestyle:    { label: 'Lifestyle',    continues: 'the surrounding room or outdoor setting, with the same natural light' },
    producto:     { label: 'Producto',     continues: 'the surface the product rests on and the clean backdrop behind it' },
    food:         { label: 'Gastronomía',  continues: 'the table surface, linen and softly blurred kitchen or dining background' },
    corporativo:  { label: 'Corporativo',  continues: 'the office walls, ceiling and floor, with the same interior lighting' },
    evento:       { label: 'Evento',       continues: 'the venue: ceiling or sky above, floor and further guests below, same ambience' },
    deportivo:    { label: 'Deportivo',    continues: 'the field, court or track, with the same crowd and sky' },
    moda:         { label: 'Moda',         continues: 'the backdrop and floor, keeping the same studio or street setting' },
    retrato:      { label: 'Retrato',      continues: 'the background at the same depth of field, and the subject\'s surroundings' },
    arquitectura: { label: 'Arquitectura', continues: 'the building upward and the ground downward, keeping straight verticals' },
    paisaje:      { label: 'Paisaje',      continues: 'the sky above and the terrain below, with the same horizon and weather' },
    mascotas:     { label: 'Mascotas',     continues: 'the floor or grass and the surrounding home or park setting' },
    industrial:   { label: 'Industrial',   continues: 'the plant floor, machinery and ceiling structure' },
    marketplace:  { label: 'Marketplace',  continues: 'the plain studio backdrop and the surface below, evenly lit' },
    generico:     { label: 'General',      continues: 'the existing scene naturally in every direction' }
};

const ANALYSIS_SYSTEM = `Eres un director de fotografía. Miras UNA fotografía que hay que ampliar de lienzo (se va a generar el espacio que falta arriba y abajo, o a los lados) para llevarla a formato vertical, sin recortar nada de lo que ya se ve.

Respondes SIEMPRE con un único objeto JSON válido, sin texto alrededor y sin bloques de código:

{
  "photoType": "lifestyle|producto|food|corporativo|evento|deportivo|moda|retrato|arquitectura|paisaje|mascotas|industrial|marketplace|generico",
  "sceneAbove": "EN INGLÉS, qué habría de forma natural por encima del encuadre actual",
  "sceneBelow": "EN INGLÉS, qué habría de forma natural por debajo del encuadre actual",
  "sceneSides": "EN INGLÉS, qué habría a los lados; cadena vacía si no aplica",
  "lighting": "EN INGLÉS, dirección y calidad de la luz",
  "perspective": "EN INGLÉS, altura de cámara y punto de fuga",
  "depthOfField": "EN INGLÉS, si el fondo está enfocado o desenfocado y cuánto",
  "protect": ["EN INGLÉS, lista de los elementos concretos que no pueden cambiar: personas, rostros, logotipos, textos, productos, vehículos"],
  "hasBrand": boolean,
  "hasText": boolean,
  "hasPeople": boolean,
  "warnings": ["en español, qué es delicado al ampliar esta foto"]
}

Reglas:
- "sceneAbove" y "sceneBelow" son lo que MÁS importa: describí la continuación real y plausible de esa escena, no una idea genérica. Si hay cielo, decí qué cielo. Si hay césped, decí qué césped. Si es un salón, decí techo o pared.
- "protect" tiene que nombrar lo que se ve, no categorías: "the Rotary International wheel logo on the banner", "the woman in the red vest", "the text on the tablecloth".
- "warnings" en español: por ejemplo que el sujeto esté cortado por el borde, o que haya texto muy cerca del margen.`;

const parseJsonObject = (result) => {
    const text = result == null ? '' : (typeof result === 'string' ? result : (result.content || ''));
    if (!text) return null;
    const cleaned = text.replace(/```json\s*|```/g, '').trim();
    try { return JSON.parse(cleaned); } catch { /* sigue */ }
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s === -1 || e <= s) return null;
    try { return JSON.parse(cleaned.slice(s, e + 1)); } catch { return null; }
};

const str = (v, max = 220) => typeof v === 'string' ? v.slice(0, max) : '';

export const analyzeForExpansion = async (imageUrl) => {
    try {
        const result = await generateCopy({
            system: ANALYSIS_SYSTEM,
            userText: 'Analiza esta fotografía y devuelve únicamente el JSON.',
            imageUrl,
            temperature: 0.2,
            maxTokens: 800,
            jsonMode: true
        });
        const raw = parseJsonObject(result);
        if (!raw) return fallbackAnalysis('la respuesta no vino en JSON');

        return {
            photoType: PHOTO_TYPES[raw.photoType] ? raw.photoType : 'generico',
            sceneAbove: str(raw.sceneAbove),
            sceneBelow: str(raw.sceneBelow),
            sceneSides: str(raw.sceneSides),
            lighting: str(raw.lighting, 160),
            perspective: str(raw.perspective, 160),
            depthOfField: str(raw.depthOfField, 160),
            protect: Array.isArray(raw.protect)
                ? raw.protect.filter(p => typeof p === 'string').slice(0, 8).map(p => p.slice(0, 160))
                : [],
            hasBrand: raw.hasBrand === true,
            hasText: raw.hasText === true,
            hasPeople: raw.hasPeople === true,
            warnings: Array.isArray(raw.warnings)
                ? raw.warnings.filter(w => typeof w === 'string').slice(0, 4).map(w => w.slice(0, 200))
                : [],
            failed: false,
            // Lo que gastó esta llamada, para el registro de consumo. Va acá
            // porque es el único punto que ve la respuesta cruda del proveedor:
            // más arriba ya está descartada.
            usage: { provider: result.provider, model: result.model, raw: result.raw }
        };
    } catch (e) {
        console.error('[EXPANSION] análisis falló:', e.message);
        return fallbackAnalysis(e.message);
    }
};

// Sin análisis se expande igual, con una descripción genérica. Degrada la
// calidad de la continuación; no impide adaptar la imagen.
const fallbackAnalysis = (reason) => ({
    photoType: 'generico',
    sceneAbove: 'the natural continuation of the scene above the current frame',
    sceneBelow: 'the natural continuation of the surface below the current frame',
    sceneSides: '',
    lighting: 'the same light as the original',
    perspective: 'the same camera height and vanishing point',
    depthOfField: 'the same depth of field',
    protect: [],
    hasBrand: false, hasText: false, hasPeople: false,
    warnings: reason ? [`No se pudo analizar la fotografía antes de ampliarla: ${reason}`] : [],
    failed: true
});

// ─── Prompt ────────────────────────────────────────────────────────────────
//
// Corto y en positivo, igual que en el resto del sitio: se describe lo que se
// conserva y lo que se añade, nunca una lista de prohibiciones. Es literalmente
// la forma de `buildSimplePrompt` del Generador de Publicaciones, que es la que
// ya funciona en producción, más el contexto que aporta el análisis.
// `extras` (v4.1404): las cláusulas de limpieza de superpuestos, optimización
// e instrucciones del usuario (`buildExpansionExtras` en `reelEditRules.js`).
// Se SUMAN al encargo de expansión en una sola pasada —un crédito, una
// deriva—; `removing` son los superpuestos que se quitan, para no pedir a la
// vez que se conserven.
export const buildExpansionPrompt = ({ analysis, plan, targetLabel, extras = null, removing = [] }) => {
    const type = PHOTO_TYPES[analysis.photoType] || PHOTO_TYPES.generico;
    const parts = [];

    // «Extend the canvas», no «Regenerate this photograph» (v4.785). La
    // palabra inicial es la instrucción que más pesa, y «regenerate» invita a
    // REHACER la foto — que es lo contrario del encargo. Con bandas grandes
    // (~25 % de lienzo nuevo) el modelo resolvía «regenerar» duplicando la
    // fotografía entera en el área añadida: el mosaico de v4.317-v4.320,
    // reaparecido por la otra puerta y reportado con captura (la foto del
    // comedor comunitario repetida dos veces en vertical).
    parts.push(
        `Extend the canvas of this photograph to ${targetLabel} aspect ratio, ` +
        (plan.grows === 'vertical'
            ? 'adding new scenery above and below the original image only.'
            : 'adding new scenery to the left and right of the original image only.') +
        ' The photograph itself appears exactly once, untouched, in the middle of the new canvas.'
    );

    // Lo que se conserva. Va segundo porque en un prompt corto lo primero y lo
    // segundo son lo que más pesa.
    parts.push(
        'Everything already visible stays exactly as it is: the same people, the same faces and expressions, the same clothing, the same posture, the same products, packaging, labels, logos, wordmarks, signage and text, the same colours and the same framing of the existing content. Nothing that is already in the photograph moves, changes size, or is redrawn'
        + (removing.length ? ', apart from the added graphics described below.' : '.')
    );

    const protect = removing.length ? filterProtectAgainstOverlays(analysis.protect, removing) : analysis.protect;
    if (protect.length) {
        parts.push(`Keep these exactly as they appear: ${protect.join('; ')}.`);
    }

    // Lo que se añade, con el contexto real de la escena.
    const added = [];
    if (plan.grows === 'vertical') {
        if (analysis.sceneAbove) added.push(`Above, continue with ${analysis.sceneAbove}`);
        if (analysis.sceneBelow) added.push(`Below, continue with ${analysis.sceneBelow}`);
    } else if (analysis.sceneSides) {
        added.push(`On both sides, continue with ${analysis.sceneSides}`);
    }
    if (!added.length) added.push(`Continue ${type.continues}`);
    parts.push(`${added.join('. ')}.`);

    // Continuidad física: es lo que hace que no se vea dónde termina la foto.
    parts.push(
        `The new area is the same scene captured by the same camera with a wider frame: ${analysis.lighting}; ${analysis.perspective}; ${analysis.depthOfField}. ` +
        'Light, shadows, reflections, grain, colour temperature and focus fall-off run continuously across the whole image, with no visible seam or border.'
    );

    // El área nueva es PAISAJE, no protagonistas. Las reglas de expansión del
    // pedido (v4.785): se extiende cielo, suelo, paredes, vegetación y
    // texturas; no se pueblan las bandas con gente, vehículos ni edificios
    // protagonistas que la foto no muestra. Se dice en positivo — qué ES el
    // área nueva — y la lista de exclusiones va al campo negativo.
    parts.push(
        'The added area contains only the continuation of the ground, sky, walls, vegetation and ambient surroundings: it stays quieter and less detailed than the photograph, so the original remains the subject.'
    );
    if (extras) parts.push(extras);
    parts.push('Output a single coherent natural photograph, one continuous scene.');

    return parts.join(' ');
};

// ─── El prompt negativo de la expansión (v4.785) ───────────────────────────
//
// `createKieImageTask` acepta `negativePrompt` desde v4.734 —lo estrenó el
// Motor de Composición de Plantillas IA— y la expansión NUNCA lo usó: cero
// defensa contra el tiling y contra poblar las bandas. Es el mismo criterio
// del sitio: lo prohibido va en su campo, no dentro de la descripción, porque
// inline el modelo se obsesiona con ello y además consume el presupuesto del
// positivo.
//
// La lista ataca los DOS defectos medidos:
//   · el mosaico — la foto repetida dentro de su propio lienzo (la captura
//     del comedor comunitario, y v4.317-v4.320 antes);
//   · las bandas pobladas — gente, caras o vehículos inventados en el área
//     nueva, que después el motor de video anima como si fueran reales.
export const EXPANSION_NEGATIVE_TERMS = [
    'duplicated photo', 'repeated image', 'image tiling', 'mirrored copy',
    'picture-in-picture', 'photo collage', 'split screen', 'stacked copies',
    'second copy of the scene', 'visible seam', 'frame within frame',
    'new people', 'new person', 'human silhouette', 'crowd',
    // El duplicado del reporte (v4.799): la misma persona repetida en el lienzo
    // añadido, con otra ropa. No es «new person» para el modelo — la persona SÍ
    // está en la foto—, así que se nombra aparte.
    'duplicated person', 'same person twice', 'cloned person', 'repeated subject',
    'new vehicles', 'new buildings', 'invented signage', 'invented text', 'new logos'
];
export const EXPANSION_NEGATIVE_PROMPT = EXPANSION_NEGATIVE_TERMS.join(', ');

// Etiqueta de proporción tal como la entienden las pasarelas.
export const aspectLabelFor = (width, height) => {
    const r = width / height;
    const known = [
        { label: '9:16', v: 9 / 16 }, { label: '3:4', v: 3 / 4 }, { label: '4:5', v: 4 / 5 },
        { label: '1:1', v: 1 }, { label: '4:3', v: 4 / 3 }, { label: '3:2', v: 3 / 2 },
        { label: '16:9', v: 16 / 9 }
    ];
    return known.reduce((best, k) => Math.abs(k.v - r) < Math.abs(best.v - r) ? k : best, known[0]).label;
};

// ─── Ejecución ─────────────────────────────────────────────────────────────

// Lanza la expansión. Devuelve el id de la tarea: la espera la hace quien
// llama, igual que con el video y la música. Un job de imagen tarda 30-60 s y
// la función corta a los 120 s.
export const startExpansion = async ({ imageUrl, prompt, targetWidth, targetHeight, provider = null }) => {
    const chosen = provider && isExpansionProviderAvailable(provider) ? provider : DEFAULT_EXPANSION_PROVIDER;
    if (!isExpansionProviderAvailable(chosen)) {
        const err = new Error('No hay proveedor de expansión disponible. Revisar KIE_API_KEY.');
        err.code = 'NO_EXPANSION_PROVIDER';
        throw err;
    }
    const spec = EXPANSION_PROVIDERS[chosen];

    // El negativo de la expansión (v4.785): anti-tiling y bandas sin
    // protagonistas. Va en su campo, no pegado al positivo — regla del sitio.
    //
    // El REINTENTO SIN el campo vive acá y no en `createKieImageTask` porque el
    // modelo de expansión es configurable por entorno (`EXPANSION_MODEL_*`):
    // con el default (`nano-banana-edit`) el campo está probado en producción
    // desde v4.734 por el Motor de Composición, pero un modelo alternativo
    // puede no declararlo, y KIE rechaza el input entero con «This field is
    // required» sin decir cuál (v4.646). Perder la expansión por el negativo
    // sería perder lo principal por lo accesorio.
    const baseTask = {
        model: spec.model,
        prompt,
        imageUrl,
        aspectRatio: aspectLabelFor(targetWidth, targetHeight),
        // PNG sin pérdida: la imagen va a alimentar a un modelo de video y
        // entrar con artefactos de JPEG es entrar con ruido que el motor
        // amplifica.
        outputFormat: 'png'
    };
    let taskId;
    try {
        taskId = await createKieImageTask({ ...baseTask, negativePrompt: EXPANSION_NEGATIVE_PROMPT });
    } catch (e) {
        console.warn(`[EXPANSION] el modelo ${spec.model} rechazó la tarea con negative_prompt (${e.message}); se reintenta sin él.`);
        taskId = await createKieImageTask(baseTask);
    }

    return { provider: chosen, model: spec.model, taskId };
};

export const pollExpansion = async (taskId) => getKieImageTask(taskId);

export const fetchExpandedImage = async (url) => fetchKieImageBuffer(url);

// ─── Verificación ──────────────────────────────────────────────────────────
//
// La parte que hace honesto al módulo. No se promete preservación: se mide.
//
// CÓMO SE MIDE: la foto original ocupa una región conocida del lienzo nuevo
// (centrada, ocupando todo el ancho si se creció en vertical). Se recorta esa
// región del resultado y se compara contra el original con la misma señal
// determinista que usa el control de fidelidad del Reel: huella perceptual más
// distancia de color. Comparar las imágenes ENTERAS daría una nota baja siempre
// —el lienzo nuevo es contenido nuevo, y debe serlo—, así que la comparación
// tiene que ser sobre la región del original y sólo sobre ella.
// `opts.region` (v4.1407): la región REAL de la foto dentro del lienzo, hallada
// por `findPlacement`. Sin ella se supone centrada y a todo el ancho, que es lo
// que hacía caer la conservación cuando el modelo achicaba o corría la foto.
export const verifyExpansion = async (originalBuffer, expandedBuffer, plan, opts = {}) => {
    const report = {
        preservation: null, structure: null, colour: null,
        width: null, height: null,
        ok: false, warnings: [], method: 'estructural sobre la región original'
    };

    try {
        const sharp = (await import('sharp')).default;
        const [orig, exp] = await Promise.all([
            sharp(originalBuffer, { failOn: 'none' }).metadata(),
            sharp(expandedBuffer, { failOn: 'none' }).metadata()
        ]);
        report.width = exp.width || null;
        report.height = exp.height || null;

        if (!orig.width || !exp.width) {
            report.warnings.push('No se pudo leer el tamaño de una de las imágenes.');
            return report;
        }

        // Dónde quedó la foto original dentro del lienzo nuevo. El modelo la
        // centra: es lo que se le pide y lo que hacen todos estos motores.
        let region;
        if (opts.region && opts.region.width > 8 && opts.region.height > 8) {
            const r = opts.region;
            const left = Math.max(0, Math.round(r.left)), top = Math.max(0, Math.round(r.top));
            region = {
                left, top,
                width: Math.max(8, Math.min(Math.round(r.width) - Math.max(0, left - Math.round(r.left)), exp.width - left)),
                height: Math.max(8, Math.min(Math.round(r.height) - Math.max(0, top - Math.round(r.top)), exp.height - top))
            };
        } else if (plan.grows === 'vertical') {
            const h = Math.round(exp.width * (orig.height / orig.width));
            region = { left: 0, top: Math.max(0, Math.round((exp.height - h) / 2)), width: exp.width, height: Math.min(h, exp.height) };
        } else {
            const w = Math.round(exp.height * (orig.width / orig.height));
            region = { left: Math.max(0, Math.round((exp.width - w) / 2)), top: 0, width: Math.min(w, exp.width), height: exp.height };
        }

        const cropped = await sharp(expandedBuffer, { failOn: 'none' }).extract(region).toBuffer();

        const { structuralCompare } = await import('./reelQuality.js');
        const cmp = await structuralCompare(originalBuffer, cropped);

        report.structure = cmp.structure;
        report.colour = cmp.colour;
        report.preservation = cmp.score;
        report.region = region;
        report.ok = cmp.score != null;

        if (cmp.score == null) report.warnings.push('No se pudo comparar la región original con el resultado.');

        // ── Detección de MOSAICO en el área nueva (v4.785) ──
        //
        // La comprobación de arriba mira SÓLO la región central y responde «¿se
        // conservó la foto?». Con el defecto reportado —la fotografía duplicada
        // en la banda inferior— esa pregunta daba 91 % y el mosaico pasaba
        // invisible: la medición era correcta, la pregunta era incompleta.
        //
        // Acá se mira lo contrario: cada banda AÑADIDA se compara contra la
        // fotografía original. Una banda que se parece mucho al original no es
        // paisaje que continúa — es la foto repetida, y eso es exactamente lo
        // que hay que rehacer. El umbral es alto (0,75 de estructura) porque
        // una banda legítima COMPARTE paleta y grano con la foto: parecerse un
        // poco es continuidad; parecerse tanto es una copia.
        try {
            const bands = [];
            if (plan.grows === 'vertical') {
                if (region.top > 24) {
                    bands.push({ name: 'superior', left: 0, top: 0, width: exp.width, height: region.top });
                }
                const bottomTop = region.top + region.height;
                if (exp.height - bottomTop > 24) {
                    bands.push({ name: 'inferior', left: 0, top: bottomTop, width: exp.width, height: exp.height - bottomTop });
                }
            } else {
                if (region.left > 24) {
                    bands.push({ name: 'izquierda', left: 0, top: 0, width: region.left, height: exp.height });
                }
                const rightLeft = region.left + region.width;
                if (exp.width - rightLeft > 24) {
                    bands.push({ name: 'derecha', left: rightLeft, top: 0, width: exp.width - rightLeft, height: exp.height });
                }
            }

            report.tiling = { checked: bands.length > 0, bands: [], detected: false, empty: false, emptyEdge: false };
            for (const band of bands) {
                const cut = await sharp(expandedBuffer, { failOn: 'none' })
                    .extract({ left: band.left, top: band.top, width: band.width, height: band.height })
                    .toBuffer();
                const sim = await structuralCompare(originalBuffer, cut);
                // ── Copia PARCIAL (v4.797) ──
                //
                // Comparar la banda contra la foto ENTERA atrapa la foto
                // duplicada completa (v4.785), pero no un TROZO de ella —ni la
                // copia desenfocada o reescalada que algunos modelos ponen de
                // fondo—: la similitud global queda por debajo del umbral
                // aunque medio protagonista esté repetido en la banda. Se
                // compara además por VENTANAS: recortes de la banda contra
                // recortes del interior de la foto. Una ventana sin detalle no
                // vota —un cielo liso se parece a cualquier cielo y sólo daría
                // falsos positivos—; el umbral por ventana es MÁS ALTO que el
                // global porque una ventana chica coincide por azar más fácil.
                const partial = await detectPartialCopy(sharp, originalBuffer, cut);
                const duplicated = (sim.structure != null && sim.structure >= TILING_STRUCTURE_THRESHOLD)
                    || partial.detected;

                // ── ¿La banda tiene CONTENIDO? (v4.793) ──
                //
                // La comprobación de arriba pregunta «¿esta banda repite la
                // foto?». Le faltaba la pregunta opuesta y igual de importante:
                // «¿esta banda tiene algo?». Una franja NEGRA —el modelo
                // rellenando en vez de extender— se parece poquísimo al
                // original, así que pasaba la prueba del mosaico con nota
                // perfecta y la conservación del centro también, porque el
                // centro estaba intacto. Las dos mediciones eran correctas y
                // entre las dos dejaban pasar exactamente el defecto
                // reportado: el clip con bordes negros arriba y abajo.
                //
                // Se mide la desviación típica de la banda. Un relleno plano da
                // prácticamente cero; hasta un cielo despejado o una pared
                // lisa tienen grano y gradiente muy por encima del umbral.
                let detail = null;
                try {
                    const stats = await sharp(cut, { failOn: 'none' }).stats();
                    const canales = (stats.channels || []).slice(0, 3);
                    detail = canales.length
                        ? Number((canales.reduce((a, c) => a + (c.stdev || 0), 0) / canales.length).toFixed(2))
                        : null;
                } catch { /* sin medida no se acusa: `flat` queda en false */ }
                const flat = detail != null && detail < BAND_MIN_DETAIL;

                // ── ¿El BORDE exterior de la banda muere en NEGRO? (v4.799) ──
                //
                // La medición de arriba mira la banda ENTERA: una banda con
                // paisaje real que muere en una franja negra en el borde del
                // cuadro pasa con nota alta —el contenido levanta la
                // desviación— y el Reel sale con una línea negra arriba, que es
                // exactamente lo que se reportó con captura.
                //
                // El criterio es DOBLE a propósito —plano Y oscuro—, no sólo
                // plano: un cielo despejado o una pared lisa pueden dar poca
                // desviación en una franja de 32 px y descartarlos costaría una
                // regeneración por nada (la lección del umbral de v4.793). Lo
                // que ningún cielo fotografiado da es NEGRO PURO: hasta el
                // cielo nocturno de una foto real lleva contaminación lumínica
                // y grano; el relleno del modelo da desviación ~0 y luminancia
                // ~0. Un borde plano CLARO se deja pasar a sabiendas: el
                // defecto reportado es la línea negra, y hacia lo raro se
                // prefiere no acusar.
                let edgeDetail = null;
                let edgeLuma = null;
                try {
                    // 12 px: bastante para una estadística estable y bastante
                    // poco para que una línea de relleno visible en un móvil
                    // no se diluya entre filas con contenido.
                    const S = Math.min(12, plan.grows === 'vertical' ? band.height : band.width);
                    const strip = plan.grows === 'vertical'
                        ? {
                            left: band.left, width: band.width, height: S,
                            top: band.name === 'superior' ? 0 : band.top + band.height - S
                        }
                        : {
                            top: band.top, height: band.height, width: S,
                            left: band.name === 'izquierda' ? 0 : band.left + band.width - S
                        };
                    // El recorte se MATERIALIZA antes de medir: `stats()` opera
                    // sobre la imagen de entrada e ignora el `extract` en
                    // cadena — medido: devolvía la estadística de la imagen
                    // entera, idéntica para las dos franjas.
                    const stripBuf = await sharp(expandedBuffer, { failOn: 'none' }).extract(strip).toBuffer();
                    const stripStats = await sharp(stripBuf, { failOn: 'none' }).stats();
                    const ch = (stripStats.channels || []).slice(0, 3);
                    if (ch.length) {
                        edgeDetail = Number((ch.reduce((a, c) => a + (c.stdev || 0), 0) / ch.length).toFixed(2));
                        edgeLuma = Number((ch.reduce((a, c) => a + (c.mean || 0), 0) / ch.length).toFixed(1));
                    }
                } catch { /* sin medida no se acusa */ }
                const edgeFlat = edgeDetail != null && edgeLuma != null
                    && edgeDetail < BAND_MIN_DETAIL && edgeLuma < EDGE_MAX_BLACK_LUMA;

                report.tiling.bands.push({
                    name: band.name,
                    structure: sim.structure,
                    partialMatch: partial.best,
                    duplicated,
                    detail,
                    flat,
                    edgeDetail,
                    edgeLuma,
                    edgeFlat
                });
                if (duplicated) report.tiling.detected = true;
                if (flat) report.tiling.empty = true;
                if (edgeFlat) report.tiling.emptyEdge = true;
            }
        } catch (e) {
            // Sin la comprobación de mosaico la verificación principal sigue
            // valiendo; se anota para que «no se comprobó» no se lea como «no
            // hay mosaico».
            report.tiling = { checked: false, bands: [], detected: false, empty: false, emptyEdge: false };
            report.warnings.push(`No se pudo comprobar el área añadida: ${e.message}`);
        }

        // ── La COSTURA se mide, no sólo se pregunta (v4.1029) ──
        //
        // Hasta v4.1028 el collage —la foto con OTRA imagen pegada arriba o
        // abajo— sólo lo veía `judgeExpansionPeople` (visión), y sólo cuando el
        // modelo contestaba. Las tres mediciones deterministas miraban la banda
        // por dentro: ¿repite la foto?, ¿está vacía?, ¿su borde es negro? Una
        // banda con OTRA fotografía —detallada, distinta, con su propio cielo—
        // las pasaba todas. La pregunta que faltaba es la de la FRONTERA:
        // ¿la fila donde termina la foto continúa en la fila donde empieza la
        // banda? Un modelo que extiende funde; una imagen pegada deja un
        // escalón recto a lo ancho de todo el cuadro.
        try {
            // Una EDICIÓN sin cambio de proporción (v4.1404: limpieza de
            // superpuestos) no tiene banda añadida ni frontera que medir.
            report.seam = plan.grows === 'none'
                ? { checked: false, detected: false, boundaries: [], reason: 'edición sin lienzo añadido' }
                : await detectSeam(sharp, expandedBuffer, region, plan);
        } catch (e) {
            report.seam = { checked: false, detected: false, boundaries: [], error: e.message };
            report.warnings.push(`No se pudo medir la costura: ${e.message}`);
        }
    } catch (e) {
        report.warnings.push(`No se pudo verificar la expansión: ${e.message}`);
    }

    return report;
};

// ─── Costura entre la fotografía y la banda añadida (v4.1029) ───────────────
//
// Se reduce la imagen a escala de grises con un ancho fijo (256 px de lado
// menor en la dirección de la frontera), se calcula la diferencia media entre
// filas consecutivas (o columnas, si la banda es lateral) y se compara la
// diferencia EN la frontera contra la distribución de diferencias del resto de
// la imagen. Una extensión legítima da en la frontera una diferencia del
// orden de la típica; una imagen pegada da un salto varias veces mayor, y ese
// salto aparece en la MAYORÍA de las columnas —no en un objeto suelto—.
//
// Calibrado con imágenes sintéticas (`test:reels:photo`): extensión fundida
// ~1-2× la mediana; collage 6-40×. `EXPANSION_SEAM_RATIO` (4) parte esa
// brecha; `EXPANSION_SEAM_COVERAGE` (0,6) exige que el salto atraviese el
// cuadro. El desenfoque previo quita el aliasing del reescalado (la lección de
// `compareAfterCameraShift`, v4.787).
export const EXPANSION_SEAM_RATIO = Number(process.env.EXPANSION_SEAM_RATIO) || 4;
export const EXPANSION_SEAM_COVERAGE = Number(process.env.EXPANSION_SEAM_COVERAGE) || 0.6;
export const detectSeam = async (sharp, expandedBuffer, region, plan) => {
    const vertical = plan.grows === 'vertical';
    const out = { checked: false, detected: false, boundaries: [], ratioThreshold: EXPANSION_SEAM_RATIO, coverageThreshold: EXPANSION_SEAM_COVERAGE };
    if (!region || !region.width || !region.height) return out;

    const meta = await sharp(expandedBuffer, { failOn: 'none' }).metadata();
    if (!meta.width || !meta.height) return out;
    // Reducción: 256 a lo ancho de la frontera, alto proporcional.
    const scale = 256 / (vertical ? meta.width : meta.height);
    const w = Math.max(8, Math.round(meta.width * scale));
    const h = Math.max(8, Math.round(meta.height * scale));
    const { data } = await sharp(expandedBuffer, { failOn: 'none' })
        .grayscale().resize(w, h, { fit: 'fill' }).blur(1).raw().toBuffer({ resolveWithObject: true });
    const px = (x, y) => data[y * w + x];

    // Diferencia por línea: filas si la banda es vertical, columnas si lateral.
    const lines = vertical ? h : w;
    const across = vertical ? w : h;
    const lineDiff = (i) => {
        // media de |p(i) - p(i-1)| a lo ancho, y en cuántas posiciones el salto es grande
        let sum = 0;
        for (let k = 0; k < across; k++) {
            const a = vertical ? px(k, i) : px(i, k);
            const b = vertical ? px(k, i - 1) : px(i - 1, k);
            sum += Math.abs(a - b);
        }
        return sum / across;
    };
    const diffs = [];
    for (let i = 1; i < lines; i++) diffs.push(lineDiff(i));
    const sorted = [...diffs].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] || 0;
    const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] || 0;
    // El piso evita dividir por casi cero en una imagen lisa.
    const baseline = Math.max(1.5, median, p90 * 0.5);

    // Las fronteras: donde empieza y donde termina la región original.
    const start = Math.round((vertical ? region.top : region.left) * scale);
    const end = Math.round((vertical ? region.top + region.height : region.left + region.width) * scale);
    const candidates = [];
    if (start > 2) candidates.push({ name: vertical ? 'superior' : 'izquierda', at: start });
    if (end < lines - 2) candidates.push({ name: vertical ? 'inferior' : 'derecha', at: end });

    for (const c of candidates) {
        // La frontera puede caer una línea arriba o abajo por el redondeo del
        // reescalado: se toma la más marcada en ±2.
        let best = { ratio: 0, coverage: 0, at: c.at };
        for (let i = Math.max(1, c.at - 2); i <= Math.min(lines - 1, c.at + 2); i++) {
            const d = lineDiff(i);
            let big = 0;
            for (let k = 0; k < across; k++) {
                const a = vertical ? px(k, i) : px(i, k);
                const b = vertical ? px(k, i - 1) : px(i - 1, k);
                if (Math.abs(a - b) > baseline * EXPANSION_SEAM_RATIO) big++;
            }
            const ratio = d / baseline;
            if (ratio > best.ratio) best = { ratio, coverage: big / across, at: i };
        }
        const seam = best.ratio >= EXPANSION_SEAM_RATIO && best.coverage >= EXPANSION_SEAM_COVERAGE;
        out.boundaries.push({ name: c.name, ratio: Number(best.ratio.toFixed(2)), coverage: Number(best.coverage.toFixed(2)), seam });
        if (seam) out.detected = true;
    }
    out.checked = candidates.length > 0;
    out.baseline = Number(baseline.toFixed(2));
    return out;
};

// Umbral de CORRELACIÓN de la copia parcial. Medido con imágenes sintéticas de
// estructura gruesa: una copia estirada del original correlaciona 0,95-1,0 en
// su posición —y la copia desenfocada también, porque la comparación ya reduce
// y desenfoca—; un paisaje nuevo con paleta parecida ronda 0,3-0,5. El 0,9
// parte esa brecha por el lado seguro: un falso positivo cuesta rehacer una
// adaptación; una copia sin detectar cuesta la pieza publicada con la foto
// repetida de fondo.
export const PARTIAL_COPY_THRESHOLD = Number(process.env.EXPANSION_PARTIAL_COPY_THRESHOLD) || 0.9;

// Una ventana sin detalle no vota: un parche liso se parece a cualquier parche
// liso. Mismo criterio (y misma escala) que `BAND_MIN_DETAIL`.
const WINDOW_MIN_DETAIL = 6;

/**
 * ¿La banda añadida es un TROZO reescalado de la fotografía original?
 *
 * La copia parcial que producen estos modelos casi nunca es a tamaño natural:
 * es un recorte ESTIRADO al ancho de la banda, o la foto entera desenfocada de
 * fondo. Una huella perceptual por recortes no la atrapa —es demasiado sensible
 * a la alineación y la rejilla nunca cae justo donde está el trozo—, así que se
 * hace CORRELACIÓN de verdad: la banda, reducida y en gris, se desliza sobre el
 * original píxel a píxel y a varias escalas independientes en X e Y (la copia
 * viene estirada), y se mide la correlación normalizada en la mejor posición.
 * Una copia correlaciona por encima de 0,9 aunque venga desenfocada; un paisaje
 * nuevo con la misma paleta ronda 0,3-0,5.
 *
 * El caso de la foto COMPLETA duplicada (v4.785) queda subsumido: es la escala
 * del 100 %. Vive aparte para poder probarla con imágenes sintéticas, y
 * cualquier fallo devuelve `detected: false`: sin medida no se acusa.
 */
export const detectPartialCopy = async (sharp, originalBuffer, bandBuffer) => {
    try {
        const gray = async (buf, width) => {
            const { data, info } = await sharp(buf, { failOn: 'none' })
                .greyscale().resize(width, null, { fit: 'inside' })
                .blur(1).raw().toBuffer({ resolveWithObject: true });
            return { d: data, w: info.width, h: info.height };
        };

        // Una banda sin detalle no se compara: de la banda VACÍA ya se ocupa
        // `BAND_MIN_DETAIL`, y un parche liso correlaciona con cualquier cosa.
        const st = await sharp(bandBuffer, { failOn: 'none' }).stats();
        const canales = (st.channels || []).slice(0, 3);
        const bandDetail = canales.length
            ? canales.reduce((a, c) => a + (c.stdev || 0), 0) / canales.length : 0;
        if (bandDetail < WINDOW_MIN_DETAIL) return { detected: false, best: null };

        const O = await gray(originalBuffer, 128);
        if (O.w < 40 || O.h < 40) return { detected: false, best: null };

        // Correlación normalizada (media cero) entre la plantilla T colocada en
        // (ox, oy) sobre O. Devuelve -1..1; 1 es la copia exacta.
        const ncc = (T, ox, oy) => {
            let sa = 0, sb = 0, n = 0;
            for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) {
                sa += O.d[(oy + y) * O.w + (ox + x)]; sb += T.d[y * T.w + x]; n++;
            }
            const ma = sa / n, mb = sb / n;
            let num = 0, da = 0, dbb = 0;
            for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) {
                const a = O.d[(oy + y) * O.w + (ox + x)] - ma;
                const b = T.d[y * T.w + x] - mb;
                num += a * b; da += a * a; dbb += b * b;
            }
            const den = Math.sqrt(da * dbb);
            return den > 0 ? num / den : 0;
        };

        let best = -1;
        // La plantilla es la BANDA reescalada, con estiramiento independiente en
        // X e Y: así una copia estirada casa con la región del original de la
        // que salió. La rejilla de escalas es FINA a propósito —un 10 % de error
        // de escala ya decorrelaciona una copia real, medido en la prueba— y el
        // barrido de posición va de a 3 px sobre 128 de ancho. Con el corte
        // temprano, una copia se encuentra en las primeras vueltas; el caso caro
        // es la banda LEGÍTIMA, que recorre todo sin encontrar nada (~4 s una
        // vez por adaptación, dentro de una función de 300).
        const probar = async (fw, fh, paso = 3) => {
            const tw = Math.round(O.w * fw);
            const th = Math.round(O.h * fh);
            if (tw < 16 || th < 12 || tw > O.w || th > O.h) return -1;
            const { data, info } = await sharp(bandBuffer, { failOn: 'none' })
                .greyscale().resize(tw, th, { fit: 'fill' })
                .blur(1).raw().toBuffer({ resolveWithObject: true });
            const T = { d: data, w: info.width, h: info.height };
            let mejor = -1;
            for (let oy = 0; oy + T.h <= O.h; oy += paso) {
                for (let ox = 0; ox + T.w <= O.w; ox += paso) {
                    const c = ncc(T, ox, oy);
                    if (c > mejor) mejor = c;
                }
            }
            return mejor;
        };

        // Gruesa (paso 0,065 ≈ la mitad del error que decorrelaciona), con
        // corte en cuanto algo supera el umbral. Arranca en 0,18 y no en 0,35
        // (v4.801): la banda del reporte era un trozo de la foto AMPLIADO —el
        // balde y los escombros a 3× con piernas gigantes en los bordes— y para
        // casar con su región de origen la plantilla tiene que encogerse por
        // debajo de 0,35. Sólo hacia abajo probaba escalas de reducción y el
        // zoom-in pasaba de largo.
        const FRACS = [];
        for (let f = 0.18; f <= 1.001; f += 0.065) FRACS.push(Number(f.toFixed(3)));
        let bestFw = null, bestFh = null;
        for (const fw of FRACS) {
            for (const fh of FRACS) {
                const c = await probar(fw, fh);
                if (c > best) { best = c; bestFw = fw; bestFh = fh; }
                if (best >= PARTIAL_COPY_THRESHOLD) {
                    return { detected: true, best: Number(best.toFixed(3)) };
                }
            }
        }
        // Refinamiento alrededor del mejor candidato. Una copia con la escala
        // 4 % corrida y la posición a medio paso puntúa ~0,7 en la gruesa
        // —medido—, así que el gatillo va bajo (0,6) y el refinamiento barre a
        // paso 1: es la pasada que decide si el 0,7 era una copia desalineada o
        // un parecido de paleta.
        if (best >= 0.6 && bestFw != null) {
            // Dos vueltas de ajuste, cada una más fina: la escala se acerca por
            // bisección al valor real y la posición se barre a paso 1.
            for (const delta of [0.03, 0.015]) {
                let vueltaFw = bestFw, vueltaFh = bestFh;
                for (const dfw of [-delta, 0, delta]) {
                    for (const dfh of [-delta, 0, delta]) {
                        const c = await probar(vueltaFw + dfw, vueltaFh + dfh, 1);
                        if (c > best) { best = c; bestFw = vueltaFw + dfw; bestFh = vueltaFh + dfh; }
                        if (best >= PARTIAL_COPY_THRESHOLD) {
                            return { detected: true, best: Number(best.toFixed(3)) };
                        }
                    }
                }
            }
        }
        return { detected: false, best: Number(best.toFixed(3)) };
    } catch {
        return { detected: false, best: null };
    }
};

// Por encima de esta similitud estructural, una banda añadida no es paisaje
// que continúa: es la fotografía repetida. Medido con la huella perceptual
// 16×16 de `reelQuality.js`: dos fotos distintas de la misma escena rondan
// 0,55-0,65; una copia reencuadrada de la misma imagen supera 0,8. El 0,75
// parte esa brecha dejando margen hacia el lado seguro — un falso «mosaico»
// cuesta una regeneración; un mosaico sin detectar cuesta la pieza publicada.
export const TILING_STRUCTURE_THRESHOLD = Number(process.env.EXPANSION_TILING_THRESHOLD) || 0.75;

// Por debajo de esta desviación típica, una banda añadida no es paisaje: es
// relleno plano —una franja negra, el borde que el modelo no extendió—.
//
// Medido sobre bandas sintéticas: un negro puro da **0,00**, un gris plano
// también; el degradado más pobre que se puede llamar cielo da 4,0 y un
// recorte de fotografía real, 10 o más. El umbral va en 2 —en medio de esa
// brecha— y no en 4: pegado al primer contenido real, un cielo despejado o una
// pared lisa se leerían como banda vacía y costarían una regeneración por
// nada. El relleno da cero exacto, así que hacia ese lado sobra margen.
export const BAND_MIN_DETAIL = Number(process.env.EXPANSION_MIN_BAND_DETAIL) || 2;

// Luminancia máxima para acusar un borde de banda como «línea negra» (v4.799).
// El relleno del modelo da ~0; el cielo nocturno de una fotografía real lleva
// contaminación lumínica y grano y queda muy por encima. Va junto con la
// desviación (< BAND_MIN_DETAIL): plano Y oscuro, nunca uno solo.
export const EDGE_MAX_BLACK_LUMA = Number(process.env.EXPANSION_EDGE_MAX_LUMA) || 18;

// Veredicto final: junta la medición con el umbral configurado.
export const judgeExpansion = (verification, settings = EXPANSION_SETTINGS()) => {
    // El mosaico se juzga PRIMERO y reprueba por sí solo (v4.785). Es el orden
    // que importa: una expansión con la foto duplicada en la banda añadida
    // conserva la región central intacta —91 % medido en el caso reportado—,
    // así que el umbral de preservación la daba por BUENA. Preguntar primero
    // por la conservación taparía justamente el defecto que esta comprobación
    // existe para atrapar.
    // La banda VACÍA se juzga junto al mosaico y antes que la conservación, por
    // el mismo motivo: con el centro intacto, la conservación da nota alta y
    // tapa el defecto. Son los dos modos de fallar de una expansión —repetir la
    // foto o no poner nada— y ninguno se ve mirando la región central.
    if (verification.tiling?.empty) {
        const vacias = (verification.tiling.bands || []).filter(b => b.flat).map(b => b.name).join(' y ');
        return {
            verdict: 'failed',
            // Con su CONSECUENCIA, no sólo con el motivo: «banda plana» no le
            // explica a nadie que el Reel va a salir con franjas negras.
            reason: `El área añadida (banda ${vacias}) quedó vacía: el modelo rellenó en vez de extender la fotografía. La escena saldría con franjas negras arriba y abajo en vez de ocupar el formato vertical. Se rehace la adaptación.`
        };
    }
    // El borde plano se juzga con la banda vacía y por el mismo motivo: la
    // banda entera tiene contenido y toda medición global la aprueba, pero el
    // Reel sale con una línea negra en el borde del cuadro (v4.799, reportado
    // con captura: «una línea negra en la parte superior»).
    if (verification.tiling?.emptyEdge) {
        const bordes = (verification.tiling.bands || []).filter(b => b.edgeFlat).map(b => b.name).join(' y ');
        return {
            verdict: 'failed',
            reason: `El borde exterior del área añadida (banda ${bordes}) quedó plano: el modelo dejó de extender antes de llegar al borde del cuadro y la escena saldría con una línea negra en ese borde. Se rehace la adaptación.`
        };
    }
    if (verification.tiling?.detected) {
        const dup = verification.tiling.bands.filter(b => b.duplicated).map(b => b.name).join(' y ');
        return {
            verdict: 'failed',
            reason: `El área añadida (banda ${dup}) repite la fotografía en vez de continuar el paisaje: la pieza se vería con la imagen duplicada. Se rehace la adaptación.`
        };
    }
    // La costura (v4.1029) va después del mosaico —que es más específico y
    // ya la implica— y ANTES de la conservación, por el mismo motivo que los
    // otros dos: con el centro intacto la conservación da nota alta y tapa el
    // collage.
    if (verification.seam?.detected) {
        const cos = (verification.seam.boundaries || []).filter(b => b.seam).map(b => b.name).join(' y ');
        return {
            verdict: 'failed',
            reason: `El área añadida (banda ${cos}) NO continúa la fotografía: hay una costura recta a lo ancho del cuadro, como dos imágenes pegadas. La escena se vería como un collage. Se rehace la adaptación.`
        };
    }
    if (!verification.ok || verification.preservation == null) {
        return {
            verdict: 'unverified',
            reason: 'La adaptación se hizo pero no se pudo comprobar cuánto se conservó del original.'
        };
    }
    if (verification.preservation < settings.minPreservation) {
        return {
            verdict: 'failed',
            reason: `La adaptación conservó ${Math.round(verification.preservation * 100)} % del original, por debajo del ${Math.round(settings.minPreservation * 100)} % exigido.`
        };
    }
    return {
        verdict: 'ok',
        reason: `Conservación del original: ${Math.round(verification.preservation * 100)} %.`
    };
};
