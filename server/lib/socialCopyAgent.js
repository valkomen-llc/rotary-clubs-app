// ════════════════════════════════════════════════════════════════════════════
// Asistente Inteligente de Copies + Integración con el Centro de Inteligencia
// v4.1419.0
//
// Cumple estrictamente la política de proveedores de IA (v4.1417):
//   - OpenAI deshabilitado; texto y visión por Google Gemini (con respaldo KIE
//     Gemini 3.5 Flash) a través de `copywritingService.js` y `ai-router.js`.
//   - Registra el consumo real en `AiUsageEvent` / `AiUsageDaily` (`aiUsage.js`).
//   - Consulta automáticamente el Centro de Inteligencia (`Brain` + `BrainMemory`)
//     e información oficial de la entidad asociada (proyecto, evento, programa,
//     campaña, noticia, Rotary en Acción) con aislamiento absoluto por tenant.
//   - Nunca inventa fechas, precios, distancias, enlaces o cifras de impacto.
// ════════════════════════════════════════════════════════════════════════════

import prisma from './prisma.js';
import db from './db.js';
import {
    MASTER_COPY_SYSTEM_PROMPT,
    COPY_OBJECTIVES,
    COPY_TONES,
    COPY_LENGTHS,
    FORMAT_META,
    getEditorialRangeFor,
} from './socialComposerSpec.js';
import { generateCopy, DEFAULT_COPY_PROVIDER, isProviderAvailable } from '../services/copywritingService.js';
import { withAiContext, recordAiUsage, usageFromResponse } from './aiUsage.js';

const str = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * Carga la identidad institucional del club y memorias relevantes del
 * Centro de Inteligencia (Brain), estrictamente aislado a `clubId`.
 */
export const loadClubKnowledgeContext = async ({ clubId, topicHint = '' }) => {
    if (!clubId) return { club: null, brainDossier: null, memories: [] };

    const club = await prisma.club.findUnique({
        where: { id: clubId },
        select: {
            id: true,
            name: true,
            type: true,
            city: true,
            country: true,
            district: true,
            domain: true,
            subdomain: true,
            email: true,
            phone: true,
            description: true,
            settings: {
                where: { key: { in: ['site_name', 'tagline', 'website', 'contact_email', 'contact_phone', 'whatsapp', 'brand_voice', 'social_instagram', 'social_facebook'] } },
                select: { key: true, value: true },
            },
        },
    }).catch(() => null);

    let brainDossier = null;
    let memories = [];
    try {
        const brain = await prisma.brain.findFirst({
            where: { clubId },
            select: { id: true, name: true, identityPrompt: true, dossier: true },
        });
        if (brain) {
            brainDossier = brain.dossier ? String(brain.dossier).slice(0, 1800) : null;
            const hintWords = str(topicHint).toLowerCase().split(/\s+/).filter(w => w.length >= 4).slice(0, 5);
            const rawMems = await prisma.brainMemory.findMany({
                where: { brainId: brain.id },
                orderBy: { updatedAt: 'desc' },
                take: 30,
                select: { kind: true, title: true, content: true },
            });
            if (hintWords.length > 0) {
                const scored = rawMems.map(m => {
                    const hay = `${m.title || ''} ${m.content || ''}`.toLowerCase();
                    const score = hintWords.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
                    return { m, score };
                }).sort((a, b) => b.score - a.score);
                memories = scored.slice(0, 6).map(x => ({
                    kind: x.m.kind,
                    title: x.m.title,
                    excerpt: String(x.m.content || '').slice(0, 400),
                }));
            } else {
                memories = rawMems.slice(0, 5).map(m => ({
                    kind: m.kind,
                    title: m.title,
                    excerpt: String(m.content || '').slice(0, 400),
                }));
            }
        }
    } catch {
        // Brain dormant o no inicializado aún: continuamos con datos de Club
    }

    return { club, brainDossier, memories };
};

/**
 * Recupera los datos oficiales de la entidad asociada dentro de `clubId`.
 * Aislamiento absoluto: toda consulta filtra por `clubId`.
 */
export const loadAssociatedEntityFacts = async ({ clubId, entityType, entityId }) => {
    if (!clubId || !entityType || !entityId) return null;
    const type = str(entityType).toLowerCase();
    const id = str(entityId);

    try {
        if (type === 'project') {
            const p = await prisma.project.findFirst({
                where: { id, clubId },
                select: { id: true, title: true, description: true, category: true, location: true, status: true, meta: true, recaudado: true, beneficiarios: true, fechaEstimada: true },
            });
            if (!p) return null;
            return { type: 'project', label: p.title, facts: p };
        }
        if (type === 'event') {
            const ev = await prisma.calendarEvent.findFirst({
                where: { id, clubId },
                select: { id: true, title: true, description: true, startDate: true, endDate: true, location: true, type: true, htmlContent: true },
            });
            if (ev) {
                return {
                    type: 'event',
                    label: ev.title,
                    facts: {
                        id: ev.id,
                        title: ev.title,
                        description: ev.description,
                        startDate: ev.startDate,
                        endDate: ev.endDate,
                        location: ev.location,
                        category: ev.type,
                    },
                };
            }
            // También revisar EventEdition (eventos con inscripción/boletería)
            const { rows } = await db.query(
                `SELECT id, name, slug, "startDate", "endDate", venue, city, description
                   FROM "EventEdition"
                  WHERE id = $1 AND "clubId" = $2
                  LIMIT 1`,
                [id, clubId]
            ).catch(() => ({ rows: [] }));
            if (rows[0]) {
                return { type: 'event', label: rows[0].name, facts: rows[0] };
            }
            return null;
        }
        if (type === 'news') {
            const post = await prisma.post.findFirst({
                where: { id, clubId },
                select: { id: true, title: true, slug: true, category: true, content: true, publishedAt: true },
            });
            if (!post) return null;
            return {
                type: 'news',
                label: post.title,
                facts: {
                    id: post.id,
                    title: post.title,
                    slug: post.slug,
                    category: post.category,
                    excerpt: String(post.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 800),
                    publishedAt: post.publishedAt,
                },
            };
        }
        if (type === 'campaign' || type === 'fundraising') {
            const { rows } = await db.query(
                `SELECT id, title, slug, summary, description, "goalAmount", currency, status, "startDate", "endDate"
                   FROM "ContributionCampaign"
                  WHERE id = $1 AND "clubId" = $2
                  LIMIT 1`,
                [id, clubId]
            ).catch(() => ({ rows: [] }));
            if (rows[0]) return { type: 'campaign', label: rows[0].title, facts: rows[0] };
            return null;
        }
        if (type === 'program') {
            const { rows } = await db.query(
                `SELECT p.id, p.name, p.slug, p.summary, p.description
                   FROM "Program" p
                   LEFT JOIN "ProgramClubActivation" a ON a."programId" = p.id AND a."clubId" = $2
                  WHERE p.id = $1 AND (p."ownerClubId" = $2 OR a."clubId" = $2)
                  LIMIT 1`,
                [id, clubId]
            ).catch(() => ({ rows: [] }));
            if (rows[0]) return { type: 'program', label: rows[0].name, facts: rows[0] };
            return null;
        }
        if (type === 'rotary_in_action' || type === 'service_activity') {
            const { rows } = await db.query(
                `SELECT id, title, summary, description, category, "createdAt"
                   FROM "ContributionSubmission"
                  WHERE id = $1 AND "clubId" = $2
                  LIMIT 1`,
                [id, clubId]
            ).catch(() => ({ rows: [] }));
            if (rows[0]) return { type: 'rotary_in_action', label: rows[0].title, facts: rows[0] };
            return null;
        }
    } catch (e) {
        console.warn('[socialCopyAgent] loadAssociatedEntityFacts:', e.message);
    }
    return null;
};

/**
 * Selecciona proveedor de texto/visión cumpliendo la política v4.1417
 * (Gemini por defecto, KIE Gemini 3.5 Flash de respaldo, Anthropic si está disponible, nunca OpenAI).
 */
const resolveCopyProviderOrder = () => {
    const order = [];
    if (isProviderAvailable(DEFAULT_COPY_PROVIDER)) order.push(DEFAULT_COPY_PROVIDER);
    if (isProviderAvailable('kie') && !order.includes('kie')) order.push('kie');
    if (isProviderAvailable('anthropic') && !order.includes('anthropic')) order.push('anthropic');
    return order;
};

export const callAiCopyJson = async ({ system, userText, imageUrl = null, clubId = null, userId = null, feature = 'content_studio.copy_assistant', maxTokens = 1800 }) => {
    const providers = resolveCopyProviderOrder();
    if (!providers.length) {
        throw new Error('No hay proveedor de IA configurado (GEMINI_API_KEY o KIE_API_KEY).');
    }
    let lastError = null;
    for (const provider of providers) {
        const t0 = Date.now();
        try {
            const res = await withAiContext({ feature, siteId: clubId, userId }, () =>
                generateCopy({
                    provider,
                    system,
                    userText,
                    imageUrl,
                    temperature: 0.65,
                    maxTokens,
                    jsonMode: true,
                })
            );
            const usage = usageFromResponse(provider === 'gemini' ? 'google' : provider, res.raw);
            await recordAiUsage({
                provider: provider === 'gemini' ? 'google' : provider,
                model: res.model,
                feature,
                siteId: clubId,
                userId,
                inputTokens: usage.inputTokens || Math.ceil((system.length + userText.length) / 4),
                outputTokens: usage.outputTokens || Math.ceil((res.content || '').length / 4),
                latencyMs: Date.now() - t0,
                ok: true,
            });
            const cleaned = String(res.content || '')
                .replace(/^```json\s*/i, '')
                .replace(/^```\s*/i, '')
                .replace(/```$/i, '')
                .trim();
            const parsed = JSON.parse(cleaned);
            return {
                parsed,
                usage: {
                    provider: res.provider,
                    model: res.model,
                    inputTokens: usage.inputTokens,
                    outputTokens: usage.outputTokens,
                    latencyMs: Date.now() - t0,
                },
            };
        } catch (err) {
            lastError = err;
            await recordAiUsage({
                provider: provider === 'gemini' ? 'google' : provider,
                model: provider,
                feature,
                siteId: clubId,
                userId,
                latencyMs: Date.now() - t0,
                ok: false,
                error: err.message,
            });
        }
    }
    throw lastError || new Error('No se pudo generar el copy con IA.');
};

const lengthGuidanceOf = (lengthId, format, objective) => {
    if (lengthId === 'very_short') return 'Muy corto: entre 50 y 120 caracteres.';
    if (lengthId === 'short') return 'Corto: entre 120 y 260 caracteres.';
    if (lengthId === 'standard') return 'Estándar: entre 250 y 500 caracteres.';
    if (lengthId === 'extended') return 'Extendido: entre 500 y 900 caracteres.';
    const range = getEditorialRangeFor(format, objective);
    return `Automático según formato (${FORMAT_META[format]?.label || format}): extensión editorial recomendada de ${range.min} a ${range.max} caracteres.`;
};

/**
 * Genera copy principal, versiones por plataforma (Facebook / Instagram),
 * variaciones y detecta datos faltantes sin inventarlos.
 */
export const generateSocialCopiesWithAI = async ({
    clubId,
    userId,
    format = 'image',
    platforms = ['facebook', 'instagram'],
    instructions = '',
    audience = '',
    desiredAction = '',
    mustInclude = '',
    mustAvoid = '',
    angle = '',
    objective = 'public_image',
    tone = 'institutional',
    length = 'auto',
    includeEmojis = true,
    includeHashtags = true,
    includeCta = true,
    includeLink = false,
    linkUrl = '',
    includeEventData = false,
    includeContactInfo = false,
    generatePerPlatform = true,
    variationsCount = 1,
    language = 'es',
    entityType = null,
    entityId = null,
    media = [],
}) => {
    const [knowledge, entity] = await Promise.all([
        loadClubKnowledgeContext({ clubId, topicHint: `${instructions} ${mustInclude}` }),
        loadAssociatedEntityFacts({ clubId, entityType, entityId }),
    ]);

    const objLabel = COPY_OBJECTIVES.find(o => o.id === objective)?.label || objective;
    const toneLabel = COPY_TONES.find(t => t.id === tone)?.label || tone;
    const fmtLabel = FORMAT_META[format]?.label || format;
    const lengthGuidance = lengthGuidanceOf(length, format, objective);

    const club = knowledge.club;
    const clubSettings = Object.fromEntries((club?.settings || []).map(s => [s.key, s.value]));
    const siteUrl = club?.domain ? `https://${club.domain}` : (club?.subdomain ? `https://${club.subdomain}.clubplatform.org` : '');

    const contextLines = [
        club ? `ORGANIZACIÓN: ${club.name} (${club.type || 'Club Rotario'})` : null,
        club?.district ? `DISTRITO: ${club.district}` : null,
        (club?.city || club?.country) ? `UBICACIÓN: ${[club.city, club.country].filter(Boolean).join(', ')}` : null,
        siteUrl ? `SITIO WEB OFICIAL: ${siteUrl}` : null,
        includeContactInfo && (club?.email || clubSettings.contact_email) ? `CORREO: ${clubSettings.contact_email || club.email}` : null,
        includeContactInfo && (club?.phone || clubSettings.contact_phone) ? `TELÉFONO/WHATSAPP: ${clubSettings.contact_phone || club.phone}` : null,
        club?.description ? `DESCRIPCIÓN DEL CLUB: ${club.description.slice(0, 500)}` : null,
        knowledge.brainDossier ? `DOSSIER DEL CENTRO DE INTELIGENCIA:\n${knowledge.brainDossier}` : null,
        knowledge.memories.length ? `MEMORIAS VERIFICADAS DEL CLUB:\n${knowledge.memories.map(m => `- [${m.kind}] ${m.title}: ${m.excerpt}`).join('\n')}` : null,
        entity ? `ENTIDAD INSTITUCIONAL ASOCIADA (${entity.type} — ${entity.label}):\n${JSON.stringify(entity.facts)}` : null,
    ].filter(Boolean).join('\n\n');

    const formatStrategy = format === 'reel'
        ? 'ESTRATEGIA REEL: prioriza gancho inicial impactante en la primera línea, mensaje breve y dinámico, llamada a la acción clara y hashtags pertinentes.'
        : format === 'story'
        ? 'ESTRATEGIA HISTORIA: genera texto ultra breve pensado para superponerse visualmente en formato vertical 9:16 (recuerda que Meta Stories API no publica un pie separado).'
        : format === 'carousel'
        ? 'ESTRATEGIA CARRUSEL: complementa la narrativa visual de las diapositivas sin repetir lo que ya dice cada lámina; invita a deslizar.'
        : (objective === 'fundraising' || objective === 'crowdfunding' || objective === 'fundraising_campaign')
        ? 'ESTRATEGIA RECAUDACIÓN: explica claramente el propósito, el impacto social esperado y la manera concreta de contribuir.'
        : 'ESTRATEGIA FEED: gancho claro, valor institucional natural y cierre con llamada a la acción.';

    const userPrompt = `CONTEXTO INSTITUCIONAL VERIFICADO:
${contextLines || 'Sin datos adicionales en base de conocimiento.'}

PARÁMETROS DE LA PUBLICACIÓN:
- Formato: ${fmtLabel} (${format})
- Redes destino: ${platforms.join(', ')}
- Objetivo de comunicación: ${objLabel}
- Tono: ${toneLabel}
- Extensión: ${lengthGuidance}
- Idioma de salida: ${language === 'en' ? 'Inglés' : language === 'pt' ? 'Portugués' : 'Español'}
- ${formatStrategy}

INSTRUCCIONES DEL USUARIO:
- Qué comunicar: ${str(instructions) || 'Publicación institucional basada en el contexto y archivos multimedia.'}
${str(audience) ? `- Público objetivo: ${str(audience)}` : ''}
${str(desiredAction) ? `- Acción esperada: ${str(desiredAction)}` : ''}
${str(mustInclude) ? `- Información obligatoria a incluir: ${str(mustInclude)}` : ''}
${str(mustAvoid) ? `- Palabras o expresiones a EVITAR: ${str(mustAvoid)}` : ''}
${str(angle) ? `- Enfoque deseado: ${str(angle)}` : ''}

CONFIGURACIONES:
- Incluir emojis: ${includeEmojis ? 'Sí, con moderación profesional' : 'NO usar emojis'}
- Incluir hashtags: ${includeHashtags ? 'Sí, pertinentes y moderados' : 'NO incluir hashtags'}
- Incluir llamada a la acción: ${includeCta ? 'Sí' : 'No'}
- Incluir enlace: ${includeLink && linkUrl ? `Sí (${linkUrl})` : 'No'}
- Incluir datos del evento: ${includeEventData ? 'Sí, SÓLO los presentes en el contexto verificado' : 'Sólo si aplica'}
- Generar versiones independientes por red social (Facebook e Instagram): ${generatePerPlatform ? 'Sí (Facebook más informativo y con enlace clicable si aplica; Instagram más visual con CTA acorde a la plataforma)' : 'No'}
- Cantidad de variaciones adicionales solicitadas: ${Math.max(0, Math.min(3, Number(variationsCount || 1) - 1))}

REGLA ANTI-INVENTO:
Si el usuario pide mencionar datos concretos (fechas, horarios, precios, distancias, puntos de venta, enlaces o cifras de impacto) que NO están en las instrucciones ni en el contexto institucional verificado, NO los inventes ni pongas datos ficticios; lístalos en "missingData" para preguntárselos al usuario.

Devuelve EXCLUSIVAMENTE un objeto JSON válido con esta estructura exacta:
{
  "general": "Copy general listo para publicar",
  "byPlatform": {
    "facebook": "Versión optimizada para Facebook (o vacío si no aplica)",
    "instagram": "Versión optimizada para Instagram (o vacío si no aplica)"
  },
  "variations": ["Variación alternativa 1", "..."],
  "suggestedHashtags": ["#Rotary", "..."],
  "missingData": ["Dato faltante que el usuario debería confirmar (vacío si no falta nada)"]
}`;

    // Si hay una imagen en los archivos adjuntos, la pasamos a visión para enriquecer el copy
    const firstImage = (Array.isArray(media) ? media : []).find(
        m => m?.url && (m.mediaType === 'image' || m.type === 'image' || /\.(jpg|jpeg|png|webp)(\?|$)/i.test(m.url))
    );

    const { parsed, usage } = await callAiCopyJson({
        system: MASTER_COPY_SYSTEM_PROMPT,
        userText: userPrompt,
        imageUrl: firstImage?.url || null,
        clubId,
        userId,
        feature: 'content_studio.copy_assistant',
    });

    return {
        general: str(parsed.general),
        byPlatform: {
            facebook: str(parsed.byPlatform?.facebook || parsed.general),
            instagram: str(parsed.byPlatform?.instagram || parsed.general),
        },
        variations: Array.isArray(parsed.variations) ? parsed.variations.map(str).filter(Boolean) : [],
        suggestedHashtags: Array.isArray(parsed.suggestedHashtags) ? parsed.suggestedHashtags.map(str).filter(Boolean) : [],
        missingData: Array.isArray(parsed.missingData) ? parsed.missingData.map(str).filter(Boolean) : [],
        contextUsed: {
            clubName: club?.name || null,
            brainMemoriesCount: knowledge.memories.length,
            entityLabel: entity?.label || null,
            visionAnalyzed: !!firstImage?.url,
        },
        usage,
    };
};

/**
 * Transformaciones rápidas sobre un copy existente:
 *   - optimize (mejorar gancho, ritmo y claridad)
 *   - spellcheck (corrección ortográfica y gramatical sin cambiar significado)
 *   - translate (traducción natural al idioma destino)
 *   - shorten (recortar al rango editorial del formato)
 */
export const transformSocialCopyWithAI = async ({
    clubId,
    userId,
    text,
    action = 'optimize',
    targetLanguage = 'en',
    format = 'image',
    platform = 'facebook',
}) => {
    const cleanText = str(text);
    if (!cleanText) throw new Error('Escribe primero un texto para procesarlo.');

    const range = getEditorialRangeFor(format);
    const instructionsByAction = {
        optimize: `Mejora la claridad, el gancho inicial, el ritmo y la llamada a la acción para ${platform} (${FORMAT_META[format]?.label || format}, ideal ${range.min}–${range.max} caracteres), manteniendo todos los datos exactos sin inventar nada.`,
        spellcheck: 'Corrige exclusivamente ortografía, puntuación, tildes y redacción natural en español sin alterar el sentido, tono ni datos del texto original.',
        translate: `Traduce naturalmente al idioma «${targetLanguage}» respetando los nombres propios, terminología oficial de Rotary International, saltos de línea, emojis y hashtags relevantes.`,
        shorten: `Resume el texto para ajustarlo al rango editorial recomendado (${range.min}–${range.max} caracteres) conservando los datos esenciales y la llamada a la acción.`,
    };

    const userPrompt = `${instructionsByAction[action] || instructionsByAction.optimize}

TEXTO ORIGINAL:
${cleanText}

Devuelve EXCLUSIVAMENTE un JSON válido:
{
  "text": "Texto resultante listo para publicar",
  "notes": "Breve nota de los ajustes aplicados (máximo 1 frase)"
}`;

    const { parsed, usage } = await callAiCopyJson({
        system: MASTER_COPY_SYSTEM_PROMPT,
        userText: userPrompt,
        clubId,
        userId,
        feature: `content_studio.copy_${action}`,
        maxTokens: 1200,
    });

    return {
        text: str(parsed.text) || cleanText,
        notes: str(parsed.notes),
        usage,
    };
};

export default {
    loadClubKnowledgeContext,
    loadAssociatedEntityFacts,
    generateSocialCopiesWithAI,
    transformSocialCopyWithAI,
};
