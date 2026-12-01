// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — formato, reglas de edición y desglose previo
// v4.1404.0
//
// Tres tarjetas de la PREPARACIÓN que viven aparte de `VideoCreator.tsx`:
//
//   · «Formato del video» — vertical 9:16 u horizontal 16:9, con su dibujo.
//   · «Reglas de edición con IA» + «Instrucciones adicionales de edición».
//   · El desglose «Antes de gastar créditos» que devuelve la comprobación
//     previa: fotos, adaptaciones, escenas, duración, formato, créditos y costo.
//
// Los catálogos los sirve el servidor (`/reels/options`); acá sólo hay un
// respaldo para pintar la pantalla antes de la primera respuesta.
// ════════════════════════════════════════════════════════════════════

import React from 'react';
import { Lock, Wand2, Clock, Film, Coins, Info, RectangleVertical, RectangleHorizontal } from 'lucide-react';
import type { EditRules, PreflightBreakdown, ReelOptions } from '../../../lib/reelSpec';

export const DEFAULT_EDIT_RULES: EditRules = {
    adaptFormat: true,
    removeOverlays: true,
    removeAuthorship: false,
    preserveIdentity: true,
    enhanceQuality: true,
    autoOrder: false
};

const FALLBACK_RULES: NonNullable<ReelOptions['editRules']> = [
    { id: 'adaptFormat', label: 'Adaptar fotografías al formato seleccionado', description: 'Regenerar los espacios faltantes sin recortar ni deformar las fotografías.', default: true, locked: false },
    { id: 'removeOverlays', label: 'Eliminar logotipos superpuestos', description: 'Limpiar logotipos, marcas institucionales y elementos gráficos añadidos a las fotografías.', default: true, locked: false },
    { id: 'preserveIdentity', label: 'Preservar rostros e identidad de las personas', description: 'Mantener las características originales de los protagonistas.', default: true, locked: true },
    { id: 'enhanceQuality', label: 'Optimizar calidad visual', description: 'Mejorar iluminación, nitidez y composición sin alterar el contexto original.', default: true, locked: false },
    { id: 'autoOrder', label: 'Permitir que la IA ordene las escenas', description: 'Organizar las fotografías según una secuencia narrativa audiovisual.', default: false, locked: false }
];

const FALLBACK_FORMATS: NonNullable<ReelOptions['videoFormats']> = [
    { id: '9:16', label: 'Vertical (9:16)', width: 1080, height: 1920, uses: 'Reels, Stories, TikTok y YouTube Shorts.' },
    { id: '16:9', label: 'Horizontal (16:9)', width: 1920, height: 1080, uses: 'YouTube, sitios web, presentaciones y videos institucionales.' }
];

// ─── Dibujo de la relación de aspecto ──────────────────────────────────────

const AspectIllustration: React.FC<{ vertical: boolean; active: boolean }> = ({ vertical, active }) => (
    <svg viewBox="0 0 160 100" className="w-full h-24" aria-hidden="true">
        {vertical ? (
            <g>
                <rect x="58" y="6" width="44" height="88" rx="6" fill="#1e2a4a" stroke={active ? '#6366f1' : '#94a3b8'} strokeWidth="2" />
                <circle cx="90" cy="24" r="5" fill="#e3b341" />
                <path d="M60 78 L72 54 L80 66 L88 52 L100 70 L100 92 L60 92 Z" fill="#4b6aa1" />
                <path d="M60 84 L74 70 L86 80 L100 72 L100 92 L60 92 Z" fill="#8fa8cf" />
                <rect x="72" y="86" width="16" height="2" rx="1" fill="#fff" />
            </g>
        ) : (
            <g>
                <rect x="20" y="20" width="120" height="66" rx="6" fill="#1e2a4a" stroke={active ? '#6366f1' : '#94a3b8'} strokeWidth="2" />
                <circle cx="118" cy="36" r="6" fill="#e3b341" />
                <path d="M22 72 L52 40 L70 60 L92 42 L138 70 L138 84 L22 84 Z" fill="#4b6aa1" />
                <path d="M22 78 L60 62 L90 74 L138 64 L138 84 L22 84 Z" fill="#8fa8cf" />
                <rect x="70" y="78" width="20" height="2.5" rx="1" fill="#fff" />
            </g>
        )}
    </svg>
);

// ─── Formato del video ─────────────────────────────────────────────────────

export const VideoFormatPicker: React.FC<{
    value: string;
    onChange: (format: string) => void;
    options?: ReelOptions | null;
    disabled?: boolean;
}> = ({ value, onChange, options, disabled }) => {
    const formats = options?.videoFormats?.length ? options.videoFormats : FALLBACK_FORMATS;
    return (
        <div className="bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
            <h3 className="text-lg font-black text-gray-900 mb-1">Formato del video</h3>
            <p className="text-sm text-gray-500 font-medium mb-5">
                Es una regla para todo el proceso: las fotos se adaptan, las escenas se animan y el video se exporta en este formato.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {formats.map(f => {
                    const active = value === f.id;
                    const vertical = f.height > f.width;
                    return (
                        <button
                            key={f.id}
                            type="button"
                            disabled={disabled}
                            onClick={() => onChange(f.id)}
                            aria-pressed={active}
                            className={`text-left p-4 rounded-2xl border-2 transition-all disabled:opacity-50 ${
                                active ? 'border-indigo-500 bg-indigo-50/40' : 'border-gray-100 hover:border-indigo-200'
                            }`}
                        >
                            <div className="bg-gray-900 rounded-xl mb-3 px-4">
                                <AspectIllustration vertical={vertical} active={active} />
                            </div>
                            <span className="flex items-center gap-1.5 text-sm font-black text-gray-900">
                                {vertical ? <RectangleVertical className="w-4 h-4 text-indigo-500" /> : <RectangleHorizontal className="w-4 h-4 text-indigo-500" />}
                                {f.label}
                            </span>
                            <span className="block text-[11px] font-bold text-gray-400 mt-0.5">{f.width} × {f.height} px</span>
                            <span className="block text-[11px] text-gray-500 mt-1 leading-snug">{f.uses}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
};

// ─── Reglas de edición e instrucciones ─────────────────────────────────────

export const EditRulesPanel: React.FC<{
    rules: EditRules;
    onChange: (rules: EditRules) => void;
    instructions: string;
    onInstructionsChange: (text: string) => void;
    options?: ReelOptions | null;
    /** El preset obliga a adaptar (emergencia): la casilla queda fija. */
    adaptLocked?: boolean;
    disabled?: boolean;
}> = ({ rules, onChange, instructions, onInstructionsChange, options, adaptLocked = false, disabled = false }) => {
    const catalog = options?.editRules?.length ? options.editRules : FALLBACK_RULES;
    const maxChars = options?.editInstructionsMaxChars || 600;
    return (
        <div className="bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
            <div className="flex items-center gap-3 mb-1">
                <Wand2 className="w-5 h-5 text-indigo-600" />
                <h3 className="text-lg font-black text-gray-900">Reglas de edición con IA</h3>
            </div>
            <p className="text-sm text-gray-500 font-medium mb-5">
                Cómo se procesan las fotografías antes de animarlas. Las originales de la Biblioteca no se modifican.
            </p>

            <div className="divide-y divide-gray-100 border-y border-gray-100">
                {catalog.map(rule => {
                    const locked = rule.locked || (rule.id === 'adaptFormat' && adaptLocked);
                    const checked = locked ? true : Boolean(rules[rule.id]);
                    return (
                        <div key={rule.id} className="py-4">
                            <label className={`flex items-start gap-3 ${locked ? 'cursor-default' : 'cursor-pointer'}`}>
                                <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={disabled || locked}
                                    onChange={e => onChange({ ...rules, [rule.id]: e.target.checked })}
                                    className="mt-0.5 w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-60"
                                />
                                <span className="flex-1">
                                    <span className="flex items-center gap-1.5 text-sm font-black text-gray-900">
                                        {rule.label}
                                        {locked && (
                                            <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">
                                                <Lock className="w-2.5 h-2.5" /> Siempre activa
                                            </span>
                                        )}
                                    </span>
                                    <span className="block text-[12px] text-gray-500 mt-0.5 leading-snug">{rule.description}</span>
                                    {rule.id === 'adaptFormat' && !checked && (
                                        <span className="block text-[11px] font-bold text-amber-600 mt-1">
                                            Sin adaptar, el montaje encuadra al centro las fotos que no estén en el formato y se pierden sus bordes.
                                        </span>
                                    )}
                                    {rule.id === 'enhanceQuality' && checked && (
                                        <span className="block text-[11px] text-gray-400 mt-1">
                                            Se aplica en los píxeles de la foto, sin IA generativa y sin créditos: no redibuja rostros ni personas.
                                        </span>
                                    )}
                                </span>
                            </label>
                            {rule.id === 'removeOverlays' && checked && (
                                <div className="ml-7 mt-2 space-y-1.5">
                                    <p className="text-[11px] text-gray-400 leading-snug">
                                        Se detectan aparte y se borran sólo en su zona: el resto de la foto queda intacto. Un segundo control
                                        verifica que desaparecieron. Se conservan los logotipos que forman parte física de la foto (camisetas,
                                        uniformes, dorsales, pendones, instalaciones). La identidad institucional se agrega después, en la posproducción.
                                    </p>
                                    <label className="flex items-start gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={rules.removeAuthorship === true}
                                            disabled={disabled}
                                            onChange={e => onChange({ ...rules, removeAuthorship: e.target.checked })}
                                            className="mt-0.5 w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                                        />
                                        <span className="text-[11px] font-bold text-gray-500 leading-snug">
                                            Incluir marcas de autoría de terceros (firma del fotógrafo, marca de agua de una agencia). Sólo si tienes su autorización.
                                        </span>
                                    </label>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            <div className="mt-6">
                <label htmlFor="reel-edit-instructions" className="block text-xs font-black uppercase tracking-widest text-gray-400 mb-2">
                    Instrucciones adicionales de edición <span className="normal-case tracking-normal font-bold">(opcional)</span>
                </label>
                <textarea
                    id="reel-edit-instructions"
                    value={instructions}
                    maxLength={maxChars}
                    disabled={disabled}
                    onChange={e => onInstructionsChange(e.target.value)}
                    rows={3}
                    placeholder="Indica cómo deseas que la inteligencia artificial adapte, edite y anime las fotografías. Por ejemplo: conservar los rostros originales, eliminar los logotipos superpuestos, utilizar movimientos cinematográficos suaves y mantener una iluminación natural."
                    className="w-full rounded-2xl border border-gray-200 p-4 text-sm text-gray-700 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 outline-none resize-y"
                />
                <p className="flex justify-between text-[11px] text-gray-400 mt-1">
                    <span>Se suman a las reglas obligatorias de identidad, formato y calidad; no las reemplazan.</span>
                    <span>{instructions.length}/{maxChars}</span>
                </p>
            </div>
        </div>
    );
};

// ─── Desglose previo ───────────────────────────────────────────────────────

const Row: React.FC<{ label: React.ReactNode; value: React.ReactNode }> = ({ label, value }) => (
    <div className="flex justify-between items-baseline gap-3 text-[11px]">
        <span className="text-gray-400 font-medium">{label}</span>
        <span className="text-white/90 font-black text-right">{value}</span>
    </div>
);

export const PreflightBreakdownCard: React.FC<{
    breakdown: PreflightBreakdown;
    removeOverlays: boolean;
    usage?: ReelOptions['usage'] | null;
}> = ({ breakdown: b, removeOverlays, usage }) => {
    const range = (min: number, max: number) => min === max ? `${min}` : `${min}–${max}`;
    return (
        <div className="bg-gray-800/60 rounded-2xl p-4 border border-gray-700/50 space-y-1.5">
            <p className="text-[10px] font-black uppercase tracking-widest text-indigo-300 flex items-center gap-1.5 mb-2">
                <Coins className="w-3.5 h-3.5" /> Antes de gastar créditos
            </p>
            <Row label="Fotografías seleccionadas" value={b.photos} />
            <Row label="Requieren adaptación generativa" value={b.needAdaptation} />
            {removeOverlays && b.cleanupCandidates > 0 && (
                <Row label="Podrían requerir limpieza de logotipos" value={`hasta ${b.cleanupCandidates}`} />
            )}
            {b.refused > 0 && <Row label="Demasiado panorámicas para adaptar" value={b.refused} />}
            {b.declined > 0 && <Row label="Se encuadran al centro (adaptación apagada)" value={b.declined} />}
            <Row label="Escenas por animar" value={b.scenesToAnimate} />
            <Row label={<span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" />Duración estimada</span>} value={`~${Math.round(b.durationSec)} s`} />
            <Row label={<span className="inline-flex items-center gap-1"><Film className="w-3 h-3" />Formato y resolución</span>} value={`${b.format} · ${b.resolution.width}×${b.resolution.height}`} />
            <div className="pt-1.5 mt-1.5 border-t border-gray-700/50 space-y-1.5">
                <Row label="Créditos de video" value={b.credits.video} />
                <Row label="Créditos de imagen" value={range(b.credits.imageMin, b.credits.imageMax)} />
                <div className="flex justify-between items-baseline text-xs font-black text-emerald-400">
                    <span>Consumo estimado</span>
                    <span>{range(b.credits.totalMin, b.credits.totalMax)} créditos</span>
                </div>
                {b.costUsd && (
                    <Row label="Costo estimado" value={`USD ${b.costUsd.min === b.costUsd.max ? b.costUsd.min.toFixed(2) : `${b.costUsd.min.toFixed(2)}–${b.costUsd.max.toFixed(2)}`}`} />
                )}
                {usage?.limit ? <Row label="Disponibles este mes" value={usage.remaining ?? '—'} /> : null}
            </div>
            <p className="text-[10px] text-gray-400 leading-relaxed pt-1 flex gap-1.5">
                <Info className="w-3 h-3 flex-shrink-0 mt-px" />
                <span>
                    Antes de animar podrás revisar y aprobar cada foto procesada: los créditos de video sólo se gastan después.
                    Los reintentos automáticos de una foto tienen tope de créditos por escena.
                    {' '}{b.reuseNote}
                    {b.costNote ? ` ${b.costNote}` : ''}
                </span>
            </p>
            {/* El techo de la regeneración progresiva (v4.1415). */}
            {b.regeneration && (
                <p className="text-[10px] text-gray-400 leading-relaxed flex gap-1.5">
                    <Info className="w-3 h-3 flex-shrink-0 mt-px" />
                    <span>
                        {b.regeneration.modeLabel}: {b.regeneration.note}
                        {b.regeneration.paidGenerationsMaxPerScene > 1 ? ` Peor caso de video: ${b.regeneration.videoCreditsWorstCase} créditos.` : ''}
                    </span>
                </p>
            )}
        </div>
    );
};
