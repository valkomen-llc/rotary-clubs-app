import React, { useState } from 'react';
import {
    Sparkles,
    X,
    Loader2,
    Check,
    AlertCircle,
    Brain,
    Wand2,
    Facebook,
    Instagram,
} from 'lucide-react';
import { toast } from 'sonner';
import {
    COPY_OBJECTIVES,
    COPY_TONES,
    COPY_LENGTHS,
    FORMAT_META,
    EDITORIAL_COPY_RANGES,
    type SocialFormat,
    type SocialPlatform,
} from '../../../../lib/socialComposerSpec';
import { composerApi } from './composerApi';
import type { AssociableEntity, ComposerMediaItem } from './types';

interface AiCopyAssistantModalProps {
    isOpen: boolean;
    onClose: () => void;
    format: SocialFormat;
    platforms: SocialPlatform[];
    entity?: AssociableEntity | null;
    linkUrl?: string;
    media: ComposerMediaItem[];
    onApply: (result: {
        general: string;
        byPlatform?: { facebook: string; instagram: string };
        applyPerPlatform: boolean;
        aiMeta: Record<string, unknown>;
    }) => void;
}

export const AiCopyAssistantModal: React.FC<AiCopyAssistantModalProps> = ({
    isOpen,
    onClose,
    format,
    platforms,
    entity,
    linkUrl,
    media,
    onApply,
}) => {
    const [instructions, setInstructions] = useState('');
    const [audience, setAudience] = useState('');
    const [desiredAction, setDesiredAction] = useState('');
    const [mustInclude, setMustInclude] = useState('');
    const [mustAvoid, setMustAvoid] = useState('');
    const [angle, setAngle] = useState('');

    const [objective, setObjective] = useState('public_image');
    const [tone, setTone] = useState('institutional');
    const [length, setLength] = useState('auto');
    const [language, setLanguage] = useState('es');
    const [variationsCount, setVariationsCount] = useState(2);

    const [includeEmojis, setIncludeEmojis] = useState(true);
    const [includeHashtags, setIncludeHashtags] = useState(true);
    const [includeCta, setIncludeCta] = useState(true);
    const [includeLink, setIncludeLink] = useState(Boolean(linkUrl));
    const [includeEventData, setIncludeEventData] = useState(entity?.entityType === 'event');
    const [includeContactInfo, setIncludeContactInfo] = useState(false);
    const [generatePerPlatform, setGeneratePerPlatform] = useState(true);

    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<{
        general: string;
        byPlatform: { facebook: string; instagram: string };
        variations: string[];
        suggestedHashtags: string[];
        missingData: string[];
        contextUsed: { clubName?: string | null; brainMemoriesCount: number; entityLabel?: string | null; visionAnalyzed: boolean };
        usage: { provider: string; model: string; inputTokens?: number; outputTokens?: number; latencyMs?: number };
    } | null>(null);
    const [selectedText, setSelectedText] = useState('');

    if (!isOpen) return null;

    const editorialRange = EDITORIAL_COPY_RANGES[format] || EDITORIAL_COPY_RANGES.image;

    const handleGenerate = async () => {
        setLoading(true);
        try {
            const res = await composerApi.generateCopy({
                format,
                platforms: platforms.length ? platforms : ['facebook', 'instagram'],
                instructions,
                audience,
                desiredAction,
                mustInclude,
                mustAvoid,
                angle,
                objective,
                tone,
                length,
                includeEmojis,
                includeHashtags,
                includeCta,
                includeLink,
                linkUrl,
                includeEventData,
                includeContactInfo,
                generatePerPlatform,
                variationsCount,
                language,
                entityType: entity?.entityType || null,
                entityId: entity?.entityId || null,
                media: media.slice(0, 2).map(m => ({ url: m.url, mediaType: m.mediaType, filename: m.filename })),
            });
            setResult(res);
            setSelectedText(res.general);
            toast.success('Copy generado con IA usando el contexto del club');
        } catch (err: any) {
            toast.error(err.message || 'No se pudo generar el copy con IA');
        } finally {
            setLoading(false);
        }
    };

    const handleConfirmApply = (applyPerPlatform: boolean) => {
        if (!result) return;
        onApply({
            general: selectedText || result.general,
            byPlatform: result.byPlatform,
            applyPerPlatform,
            aiMeta: {
                objective,
                tone,
                length,
                language,
                provider: result.usage?.provider,
                model: result.usage?.model,
                inputTokens: result.usage?.inputTokens || 0,
                outputTokens: result.usage?.outputTokens || 0,
                contextUsed: result.contextUsed,
                generatedAt: new Date().toISOString(),
            },
        });
        onClose();
    };

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-[#013388] to-indigo-700 text-white">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                            <Sparkles className="w-5 h-5 text-amber-300" />
                        </div>
                        <div>
                            <h2 className="text-base font-bold">Asistente Inteligente de Copies IA</h2>
                            <p className="text-xs text-blue-100">
                                Conectado al Centro de Inteligencia del club · Formato {FORMAT_META[format].label} (recomendado {editorialRange.label})
                            </p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-6 space-y-5">
                    {entity && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-100 flex items-center gap-2.5 text-xs text-[#013388]">
                            <Brain className="w-4 h-4 shrink-0" />
                            <span>
                                Se consultará automáticamente la información oficial de <strong>{entity.label}</strong> y la base de conocimiento del club (sin inventar datos).
                            </span>
                        </div>
                    )}

                    {/* Contexto principal */}
                    <div className="space-y-3">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                            ¿Qué deseas comunicar? (Instrucciones personalizadas)
                        </label>
                        <textarea
                            rows={3}
                            value={instructions}
                            onChange={(e) => setInstructions(e.target.value)}
                            placeholder="Ej: Genera un copy corto, enérgico y atractivo para invitar a la comunidad de Tuluá a inscribirse en Rotary Run. Destaca las distancias de 5K y 10K e incluye una llamada a la acción para realizar la inscripción."
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#013388]/30 focus:border-[#013388]"
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                                type="text"
                                value={audience}
                                onChange={(e) => setAudience(e.target.value)}
                                placeholder="¿A quién está dirigido? (ej. familias, corredores, socios)"
                                className="rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-[#013388]"
                            />
                            <input
                                type="text"
                                value={desiredAction}
                                onChange={(e) => setDesiredAction(e.target.value)}
                                placeholder="¿Qué acción esperas generar? (ej. inscribirse, donar, compartir)"
                                className="rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-[#013388]"
                            />
                            <input
                                type="text"
                                value={mustInclude}
                                onChange={(e) => setMustInclude(e.target.value)}
                                placeholder="Información obligatoria a incluir (fechas, lugar, cifras)"
                                className="rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-[#013388]"
                            />
                            <input
                                type="text"
                                value={mustAvoid}
                                onChange={(e) => setMustAvoid(e.target.value)}
                                placeholder="Palabras o expresiones a evitar"
                                className="rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-[#013388]"
                            />
                        </div>
                        <input
                            type="text"
                            value={angle}
                            onChange={(e) => setAngle(e.target.value)}
                            placeholder="Enfoque deseado (opcional, ej. historia humana, urgencia por cupos, orgullo comunitario)"
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-[#013388]"
                        />
                    </div>

                    {/* Selectores de Objetivo, Tono, Extensión e Idioma */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Objetivo</label>
                            <select
                                value={objective}
                                onChange={(e) => setObjective(e.target.value)}
                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:border-[#013388]"
                            >
                                {COPY_OBJECTIVES.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Tono</label>
                            <select
                                value={tone}
                                onChange={(e) => setTone(e.target.value)}
                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:border-[#013388]"
                            >
                                {COPY_TONES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Extensión</label>
                            <select
                                value={length}
                                onChange={(e) => setLength(e.target.value)}
                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:border-[#013388]"
                            >
                                {COPY_LENGTHS.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Idioma / Variaciones</label>
                            <div className="flex gap-2">
                                <select
                                    value={language}
                                    onChange={(e) => setLanguage(e.target.value)}
                                    className="flex-1 rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white"
                                >
                                    <option value="es">Español</option>
                                    <option value="en">Inglés</option>
                                    <option value="pt">Portugués</option>
                                </select>
                                <select
                                    value={variationsCount}
                                    onChange={(e) => setVariationsCount(Number(e.target.value))}
                                    className="w-20 rounded-xl border border-slate-200 px-2 py-2 text-xs bg-white"
                                    title="Cantidad de opciones"
                                >
                                    <option value={1}>1 opc.</option>
                                    <option value={2}>2 opc.</option>
                                    <option value={3}>3 opc.</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* Configuraciones adicionales */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                        {[
                            { label: 'Incluir emojis', checked: includeEmojis, set: setIncludeEmojis },
                            { label: 'Incluir hashtags', checked: includeHashtags, set: setIncludeHashtags },
                            { label: 'Llamada a la acción', checked: includeCta, set: setIncludeCta },
                            { label: 'Incluir enlace', checked: includeLink, set: setIncludeLink },
                            { label: 'Datos del evento', checked: includeEventData, set: setIncludeEventData },
                            { label: 'Info de contacto', checked: includeContactInfo, set: setIncludeContactInfo },
                            { label: 'Versiones FB / IG', checked: generatePerPlatform, set: setGeneratePerPlatform },
                        ].map(opt => (
                            <label key={opt.label} className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 cursor-pointer hover:bg-slate-100/70">
                                <input
                                    type="checkbox"
                                    checked={opt.checked}
                                    onChange={(e) => opt.set(e.target.checked)}
                                    className="rounded border-slate-300 text-[#013388] focus:ring-[#013388]"
                                />
                                <span>{opt.label}</span>
                            </label>
                        ))}
                    </div>

                    <div className="flex items-center justify-between pt-2">
                        <span className="text-[11px] text-slate-500">
                            Se registrará el consumo real en Consumo de IA (Gemini). No se generan textos automáticamente al cambiar de pestaña.
                        </span>
                        <button
                            type="button"
                            onClick={handleGenerate}
                            disabled={loading}
                            className="px-5 py-2.5 rounded-xl bg-[#013388] hover:bg-[#00286d] text-white text-xs font-bold flex items-center gap-2 shadow-sm disabled:opacity-60"
                        >
                            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                            {loading ? 'Generando con IA…' : (result ? 'Regenerar copy' : 'Generar copy con IA')}
                        </button>
                    </div>

                    {/* Resultados */}
                    {result && (
                        <div className="space-y-4 pt-3 border-t border-slate-200">
                            {result.missingData.length > 0 && (
                                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                                    <div className="font-bold flex items-center gap-1.5">
                                        <AlertCircle className="w-4 h-4 text-amber-600" />
                                        Datos que faltan por confirmar (la IA no los inventó):
                                    </div>
                                    <ul className="list-disc pl-5 space-y-0.5">
                                        {result.missingData.map((d, idx) => <li key={idx}>{d}</li>)}
                                    </ul>
                                </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                                        Modelo: {result.usage.model}
                                    </span>
                                    {result.contextUsed.brainMemoriesCount > 0 && (
                                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#013388] font-semibold">
                                            Cerebro: {result.contextUsed.brainMemoriesCount} memorias consultadas
                                        </span>
                                    )}
                                    {result.contextUsed.visionAnalyzed && (
                                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                                            Imagen analizada por visión IA
                                        </span>
                                    )}
                                </div>
                                <span>{selectedText.length} caracteres</span>
                            </div>

                            {/* Selector de copy principal y variaciones */}
                            <div className="space-y-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <button
                                        type="button"
                                        onClick={() => setSelectedText(result.general)}
                                        className={`px-3 py-1 rounded-lg text-xs font-semibold border ${selectedText === result.general ? 'bg-[#013388] text-white border-[#013388]' : 'bg-white text-slate-700 border-slate-200'}`}
                                    >
                                        Propuesta principal
                                    </button>
                                    {result.variations.map((v, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => setSelectedText(v)}
                                            className={`px-3 py-1 rounded-lg text-xs font-semibold border ${selectedText === v ? 'bg-[#013388] text-white border-[#013388]' : 'bg-white text-slate-700 border-slate-200'}`}
                                        >
                                            Variación {idx + 1}
                                        </button>
                                    ))}
                                </div>
                                <textarea
                                    rows={5}
                                    value={selectedText}
                                    onChange={(e) => setSelectedText(e.target.value)}
                                    className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-800 focus:border-[#013388] focus:outline-none"
                                />
                            </div>

                            {/* Versiones independientes FB / IG */}
                            {generatePerPlatform && (result.byPlatform.facebook || result.byPlatform.instagram) && (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    <div className="p-3 rounded-xl border border-blue-100 bg-blue-50/40 space-y-1.5">
                                        <div className="text-xs font-bold text-[#1877F2] flex items-center gap-1.5">
                                            <Facebook className="w-3.5 h-3.5" /> Versión Facebook ({result.byPlatform.facebook.length} car.)
                                        </div>
                                        <p className="text-xs text-slate-700 whitespace-pre-wrap">{result.byPlatform.facebook}</p>
                                    </div>
                                    <div className="p-3 rounded-xl border border-pink-100 bg-pink-50/40 space-y-1.5">
                                        <div className="text-xs font-bold text-pink-700 flex items-center gap-1.5">
                                            <Instagram className="w-3.5 h-3.5" /> Versión Instagram ({result.byPlatform.instagram.length} car.)
                                        </div>
                                        <p className="text-xs text-slate-700 whitespace-pre-wrap">{result.byPlatform.instagram}</p>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                {result && (
                    <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => handleConfirmApply(false)}
                            className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold flex items-center gap-1.5"
                        >
                            <Check className="w-4 h-4" /> Usar como copy general
                        </button>
                        {generatePerPlatform && (
                            <button
                                type="button"
                                onClick={() => handleConfirmApply(true)}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                            >
                                <Sparkles className="w-4 h-4" /> Aplicar versiones independientes FB + IG
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default AiCopyAssistantModal;
