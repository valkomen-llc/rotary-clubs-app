// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — detección y verificación de logotipos superpuestos
// v4.1407.0
//
// DOS PREGUNTAS DISTINTAS, DOS LLAMADAS DISTINTAS:
//
//  1. `detectOverlays` — ¿qué se AÑADIÓ encima de esta foto en edición, y
//     dónde? Hasta v4.1406 lo respondía el análisis general del director, que
//     pregunta otras quince cosas a la vez: en la foto de la escena 2 del
//     reporte no vio la franja de patrocinadores y la limpieza nunca se pidió.
//     Ahora es una llamada dedicada, con un único encargo.
//  2. `verifyOverlaysRemoved` — una vez limpia, ¿se sigue viendo alguno? Es
//     una inspección INDEPENDIENTE de la que generó la imagen, sobre el
//     recorte de la zona limpiada. Sin esta respuesta no se muestra «limpiado».
//
// Las dos degradan: si el modelo no responde, la detección cae al análisis del
// director y la verificación queda «no verificada» — que el control de calidad
// trata como no aprobada, nunca como aprobada.
// ════════════════════════════════════════════════════════════════════

import { generateCopy } from '../services/copywritingService.js';
import { sanitizeOverlays } from './reelEditRules.js';

const parseJsonObject = (result) => {
    const text = result == null ? '' : (typeof result === 'string' ? result : (result.content || ''));
    if (!text) return null;
    const cleaned = text.replace(/```json\s*|```/g, '').trim();
    try { return JSON.parse(cleaned); } catch { /* sigue */ }
    const s = cleaned.indexOf('{'), e = cleaned.lastIndexOf('}');
    if (s === -1 || e <= s) return null;
    try { return JSON.parse(cleaned.slice(s, e + 1)); } catch { return null; }
};

const DETECT_SYSTEM = `Eres un editor de fotografía. Miras UNA fotografía y encuentras SÓLO los elementos gráficos que se AÑADIERON ENCIMA de la foto en edición, que no existen en la escena real.

Respondes SIEMPRE con un único objeto JSON válido, sin texto alrededor:

{
  "overlays": [{ "label": "EN INGLÉS, qué es y dónde está", "kind": "logo" | "watermark" | "text" | "frame" | "sticker" | "other", "authorship": boolean, "x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0 }],
  "physicalLogos": ["EN INGLÉS, logotipos que SÍ son parte de la escena real: estampados en ropa, dorsales, pendones, vehículos, carteles"]
}

Qué SÍ es un superpuesto: franjas de logotipos de patrocinadores en un borde de la foto, el logotipo o la marca del evento pegados en una esquina, textos promocionales o titulares sobreimpresos, marcas de agua, marcos o bordes decorativos, pegatinas y emojis. Suelen estar perfectamente planos, sin perspectiva, sin sombras de la escena y alineados con el borde de la imagen.
Qué NO es un superpuesto: cualquier logotipo impreso en camisetas, chalecos, gorras, dorsales de corredores, banderas, pendones, carpas, vehículos, señalización o edificios. Eso es la realidad y va en "physicalLogos".

- Cada superpuesto con su recuadro en coordenadas NORMALIZADAS de 0 a 1 sobre la foto completa ("x","y" esquina superior izquierda, "w","h" ancho y alto). Sé generoso: es mejor que sobre margen a que se corte una letra.
- Si hay una FILA de logotipos (típicamente abajo), lista cada uno con su recuadro.
- "authorship" es true SÓLO para la firma o el crédito de un fotógrafo, agencia o medio.
- Si no hay nada añadido encima, "overlays" es una lista vacía.`;

/**
 * Detecta los superpuestos de una foto. `fallback` son los que vio el director
 * (análisis general): se usan si esta llamada falla.
 */
export const detectOverlays = async (imageUrl, { fallback = [] } = {}) => {
    const startedAt = Date.now();
    try {
        const result = await generateCopy({
            system: DETECT_SYSTEM,
            userText: 'Encuentra los elementos añadidos encima de esta fotografía y devuelve únicamente el JSON.',
            imageUrl, temperature: 0.1, maxTokens: 900, jsonMode: true
        });
        const raw = parseJsonObject(result);
        if (!raw) throw new Error('la respuesta no vino en JSON');
        return {
            overlays: sanitizeOverlays(raw.overlays),
            physicalLogos: Array.isArray(raw.physicalLogos) ? raw.physicalLogos.filter(s => typeof s === 'string').slice(0, 8).map(s => s.slice(0, 120)) : [],
            source: 'vision', failed: false,
            usage: { model: result?.model || null, raw: result?.raw || null, ms: Date.now() - startedAt }
        };
    } catch (e) {
        const fb = sanitizeOverlays(fallback);
        return {
            overlays: fb, physicalLogos: [],
            source: 'director', failed: true, reason: e.message,
            usage: { model: null, raw: null, ms: Date.now() - startedAt }
        };
    }
};

const VERIFY_SYSTEM = `Eres un control de calidad independiente. Miras el RECORTE de una fotografía donde se pidió eliminar unos elementos gráficos superpuestos. Dices, para cada uno, si todavía se ve algo de él: letras, contornos, siluetas o restos semitransparentes.

Respondes SIEMPRE con un único objeto JSON válido:
{ "remaining": ["las etiquetas, tal cual te las dieron, de lo que TODAVÍA se ve"], "artifacts": "en español, manchas, borrones o texturas raras que dejó la limpieza; cadena vacía si no hay" }

Sé estricto: si queda medio logotipo, cuenta como que se ve. Lo que esté impreso en ropa o en objetos reales no cuenta.`;

/**
 * Verifica, con un modelo de visión independiente, que los superpuestos ya no
 * se ven en `imageUrl` (el recorte de la zona limpiada). `verified:false` si el
 * modelo no responde: «no comprobado» no es «limpio».
 */
export const verifyOverlaysRemoved = async (imageUrl, labels = []) => {
    if (!labels.length) return { verified: true, remaining: [], artifacts: '' };
    try {
        const result = await generateCopy({
            system: VERIFY_SYSTEM,
            userText: `Elementos que se pidió eliminar: ${labels.map(l => `«${l}»`).join(', ')}. ¿Cuáles se siguen viendo? Devuelve únicamente el JSON.`,
            imageUrl, temperature: 0, maxTokens: 400, jsonMode: true
        });
        const raw = parseJsonObject(result);
        if (!raw || !Array.isArray(raw.remaining)) throw new Error('la respuesta no vino en JSON');
        const remaining = raw.remaining.filter(r => typeof r === 'string' && r.trim()).slice(0, 12).map(r => r.slice(0, 160));
        return {
            verified: true, remaining,
            artifacts: typeof raw.artifacts === 'string' ? raw.artifacts.slice(0, 240) : '',
            usage: { model: result?.model || null, raw: result?.raw || null }
        };
    } catch (e) {
        return { verified: false, remaining: [], artifacts: '', reason: e.message };
    }
};
