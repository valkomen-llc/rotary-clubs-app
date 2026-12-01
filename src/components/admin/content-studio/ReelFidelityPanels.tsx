// ─────────────────────────────────────────────────────────────────────────────
// FIDELIDAD VISUAL Y ANIMACIÓN (v4.1415)
//
// Dos piezas del Creador de Reels:
//
//   · `AnimationFidelityPanel` — la sección del formulario: estilo de
//     animación (Cinematográfico seguro / Movimiento natural / Animación
//     dinámica), intensidad, las cuatro preservaciones que NO se pueden apagar,
//     control automático y regeneración inteligente.
//   · `SceneFidelityPanel` — por escena, después de generar: original,
//     adaptada y video lado a lado, el control de calidad por criterio, el
//     estado de rostros y de anatomía, intentos, estrategia, avisos, y las
//     acciones (aprobar, regenerar con menos movimiento, modo seguro, sólo
//     cámara, reemplazar la foto, comparar).
//
// Lo que no se midió se dice («Sin comprobar»): nunca un ✓ por defecto.
// ─────────────────────────────────────────────────────────────────────────────
import React, { useState } from 'react';
import {
    ShieldCheck, ShieldAlert, ShieldX, ScanFace, PersonStanding, Camera, CheckCircle2,
    AlertTriangle, RefreshCw, Image as ImageIcon, Columns2, Lock, ChevronDown, Gauge,
    Clapperboard, CircleHelp, CircleMinus, Loader2, Sparkles
} from 'lucide-react';
import type {
    AnimationMode, AnimationModeOption, QaCriterion, QaState, ReelOptions, ReelScene, SceneStrategy
} from '../../../lib/reelSpec';

// Catálogo de respaldo: lo manda el servidor (`animationModes`), pero la
// pantalla no puede quedar vacía si llega un servidor anterior.
export const FALLBACK_ANIMATION_MODES: AnimationModeOption[] = [
    {
        id: 'seguro', label: 'Cinematográfico seguro', badge: 'Recomendado', risk: 'Muy bajo', isDefault: true, startStrategy: 'camara',
        description: 'Movimientos de cámara suaves, profundidad y paralaje. Las personas se conservan tal como aparecen: no se animan rostros ni cuerpos.',
        bullets: ['Movimientos de cámara suaves', 'Efecto de profundidad y paralaje', 'Animación mínima de personas', 'No modifica rostros ni anatomía']
    },
    {
        id: 'natural', label: 'Movimiento natural', badge: null, risk: 'Bajo', isDefault: false, startStrategy: 'conservador',
        description: 'Respiración sutil, parpadeo natural y expresiones suaves, con el entorno en movimiento. Las personas sostienen su pose.',
        bullets: ['Respiración sutil', 'Parpadeo natural', 'Expresiones suaves', 'Movimiento natural del entorno']
    },
    {
        id: 'dinamico', label: 'Animación dinámica', badge: null, risk: 'Moderado', isDefault: false, startStrategy: 'narrativo',
        description: 'Mayor movimiento corporal e interacción entre personas. Sólo para fotos con rostros grandes y nítidos: con riesgo alto se recomienda un modo más seguro.',
        bullets: ['Mayor movimiento corporal', 'Más interacción entre personas', 'Expresiones más visibles', 'Con control de calidad reforzado']
    }
];

const LOCKED_RULES = [
    { label: 'Preservación de rostros', detail: 'Rasgos, geometría facial, piel y edad aparente de cada persona.' },
    { label: 'Preservación anatómica', detail: 'Proporciones, manos, extremidades; también sillas de ruedas y equipo deportivo.' },
    { label: 'Consistencia temporal', detail: 'La misma persona del primer al último fotograma, sin saltos ni parpadeos.' },
    { label: 'Preservación del vestuario', detail: 'Ropa, accesorios y números de dorsal sin cambios.' }
];

export interface FidelitySettings {
    animationMode: AnimationMode;
    autoControl: boolean;
    smartRegeneration: boolean;
}

export const DEFAULT_FIDELITY_SETTINGS: FidelitySettings = {
    animationMode: 'seguro',
    autoControl: true,
    smartRegeneration: true
};

const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string; detail: string }> = ({ checked, onChange, disabled, label, detail }) => (
    <label className={`flex items-start gap-3 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
        <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={e => onChange(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
        />
        <span>
            <span className="block text-xs font-black text-gray-900">{label} · {checked ? 'Activado' : 'Desactivado'}</span>
            <span className="block text-[11px] text-gray-500 leading-relaxed mt-0.5">{detail}</span>
        </span>
    </label>
);

export const AnimationFidelityPanel: React.FC<{
    settings: FidelitySettings;
    onChange: (s: FidelitySettings) => void;
    intensity: string;
    onIntensityChange: (id: string) => void;
    options: ReelOptions | null;
    disabled?: boolean;
    /** Ninguna foto se anima con IA (modo «Fotográfico — sin IA»). */
    engineless?: boolean;
}> = ({ settings, onChange, intensity, onIntensityChange, options, disabled, engineless }) => {
    const modes = options?.animationModes?.length ? options.animationModes : FALLBACK_ANIMATION_MODES;
    const intensities = options?.motionIntensities?.length
        ? options.motionIntensities
        : [{ id: 'sutil', label: 'Muy sutil', description: '', isDefault: false }, { id: 'natural', label: 'Natural', description: '', isDefault: true }, { id: 'expresivo', label: 'Expresivo moderado', description: '', isDefault: false }];
    const current = modes.find(m => m.id === settings.animationMode) || modes[0];
    const stillFallback = options?.fidelityPolicy?.autoStillFallback !== false;

    return (
        <div className="bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
            <div className="flex items-center gap-3 mb-2">
                <ScanFace className="w-5 h-5 text-indigo-600" />
                <h3 className="font-black text-gray-900">Fidelidad visual y animación</h3>
            </div>
            <p className="text-[11px] text-gray-500 font-bold mb-6 leading-relaxed">
                Cómo cobran vida las fotos sin alterar a las personas. Las reglas de identidad se aplican en
                los tres estilos: ninguno las desactiva.
            </p>

            {engineless ? (
                <p className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-xl p-3 mb-6">
                    El modo «Fotográfico — sin IA» no pasa por un modelo de video: los rostros son los de la foto por construcción.
                </p>
            ) : (
                <>
                    <p className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest mb-2">Estilo de animación</p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3" role="radiogroup" aria-label="Estilo de animación">
                        {modes.map(m => {
                            const active = m.id === settings.animationMode;
                            return (
                                <button
                                    key={m.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    disabled={disabled}
                                    onClick={() => onChange({ ...settings, animationMode: m.id })}
                                    className={`text-left rounded-2xl border-2 p-4 transition-all disabled:opacity-50 ${active
                                        ? 'border-indigo-600 bg-indigo-50/60 shadow-sm'
                                        : 'border-gray-100 bg-gray-50 hover:border-indigo-200'}`}
                                >
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <span className="text-xs font-black text-gray-900">{m.label}</span>
                                        {m.badge && (
                                            <span className="text-[9px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                                                {m.badge}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[10px] font-bold text-gray-500 mb-2">Riesgo de alteración: {m.risk}</p>
                                    <ul className="space-y-0.5">
                                        {m.bullets.map(b => (
                                            <li key={b} className="text-[10px] text-gray-600 flex items-start gap-1">
                                                <CheckCircle2 className="w-3 h-3 text-indigo-500 flex-shrink-0 mt-px" />{b}
                                            </li>
                                        ))}
                                    </ul>
                                </button>
                            );
                        })}
                    </div>
                    <p className="text-[11px] text-gray-600 leading-relaxed mb-6">{current.description}</p>

                    {/* La intensidad sólo cuenta cuando las personas se animan
                        (estilos natural y dinámico): en el seguro no se mueven. */}
                    <div className="mb-6">
                        <label className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest block mb-2" htmlFor="fid-intensity">
                            Intensidad del movimiento
                        </label>
                        <select
                            id="fid-intensity"
                            value={intensity}
                            disabled={disabled || settings.animationMode === 'seguro'}
                            onChange={e => onIntensityChange(e.target.value)}
                            className="w-full bg-gray-50 border border-gray-100 rounded-xl px-3 py-2.5 text-sm font-bold text-gray-800 disabled:opacity-60"
                        >
                            {intensities.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}
                        </select>
                        <p className="text-[10px] text-gray-500 mt-1.5">
                            {settings.animationMode === 'seguro'
                                ? 'En el modo seguro las personas no se animan: se mueven la cámara y el entorno.'
                                : 'Se reduce sola en las fotos de riesgo (grupos, rostros pequeños, poca luz).'}
                        </p>
                    </div>
                </>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-6">
                {LOCKED_RULES.map(r => (
                    <div key={r.label} className="flex items-start gap-2 rounded-xl bg-gray-50 border border-gray-100 p-3" title="Política central: no se puede desactivar">
                        <Lock className="w-3.5 h-3.5 text-gray-400 flex-shrink-0 mt-0.5" />
                        <span>
                            <span className="block text-[11px] font-black text-gray-900">{r.label} · Siempre activo</span>
                            <span className="block text-[10px] text-gray-500 leading-relaxed">{r.detail}</span>
                        </span>
                    </div>
                ))}
            </div>

            {!engineless && (
                <div className="space-y-4">
                    <Toggle
                        checked={settings.autoControl}
                        disabled={disabled}
                        onChange={v => onChange({ ...settings, autoControl: v })}
                        label="Control automático"
                        detail="Analiza cada foto (cuántas personas, tamaño de los rostros, distancia, nitidez, luz) y la anima con un estilo más seguro si el riesgo es alto. Nunca anima más de lo que elegiste."
                    />
                    <Toggle
                        checked={settings.smartRegeneration}
                        disabled={disabled}
                        onChange={v => onChange({ ...settings, smartRegeneration: v })}
                        label="Regeneración inteligente"
                        detail={`Si el control de calidad rechaza una escena, se regenera con menos movimiento y más fidelidad; después, sólo la cámara${stillFallback ? '; y como último recurso, movimiento de cámara sin IA sobre la foto validada (sin créditos)' : ''}. Apagada, la escena espera tu decisión.`}
                    />
                </div>
            )}
        </div>
    );
};

// ─── Por escena ─────────────────────────────────────────────────────────────

const STATE_STYLE: Record<QaState, { label: string; cls: string; Icon: React.FC<{ className?: string }> }> = {
    ok: { label: 'Aprobado', cls: 'text-emerald-700 bg-emerald-50 border-emerald-200', Icon: CheckCircle2 },
    warning: { label: 'Aviso', cls: 'text-amber-700 bg-amber-50 border-amber-200', Icon: AlertTriangle },
    failed: { label: 'Rechazado', cls: 'text-red-700 bg-red-50 border-red-200', Icon: ShieldX },
    unmeasured: { label: 'Sin comprobar', cls: 'text-gray-500 bg-gray-50 border-gray-200', Icon: CircleHelp },
    not_applicable: { label: 'No aplica', cls: 'text-gray-400 bg-gray-50 border-gray-100', Icon: CircleMinus },
    by_construction: { label: 'Original (sin IA)', cls: 'text-sky-700 bg-sky-50 border-sky-200', Icon: ShieldCheck }
};

const StateChip: React.FC<{ state: QaState; prefix?: string }> = ({ state, prefix }) => {
    const st = STATE_STYLE[state] || STATE_STYLE.unmeasured;
    return (
        <span className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full border ${st.cls}`}>
            <st.Icon className="w-3 h-3" />{prefix ? `${prefix}: ` : ''}{st.label}
        </span>
    );
};

const VERDICT: Record<string, { label: string; cls: string; Icon: React.FC<{ className?: string }> }> = {
    passed: { label: 'Control de calidad aprobado', cls: 'text-emerald-700', Icon: ShieldCheck },
    passed_with_warnings: { label: 'Aprobado con avisos', cls: 'text-amber-700', Icon: ShieldAlert },
    failed: { label: 'Rechazado por el control de calidad', cls: 'text-red-700', Icon: ShieldX },
    unmeasured: { label: 'Sin control de calidad', cls: 'text-gray-500', Icon: CircleHelp }
};

/** El peldaño con menos movimiento que el actual (para «Regenerar con menor movimiento»). */
export const lowerStrategy = (s: SceneStrategy | null | undefined): SceneStrategy | null =>
    s === 'narrativo' ? 'conservador' : s === 'conservador' ? 'camara' : s === 'camara' ? 'fotografico' : null;

export const SceneFidelityPanel: React.FC<{
    scene: ReelScene;
    busy: boolean;
    onApprove?: (s: ReelScene) => void;
    onRegenerate: (s: ReelScene, body?: Record<string, unknown>) => void;
    onSwapImage: (s: ReelScene) => void;
}> = ({ scene, busy, onApprove, onRegenerate, onSwapImage }) => {
    const [open, setOpen] = useState(false);
    const [compare, setCompare] = useState(false);
    const qa = scene.qa || scene.fidelity?.qa || null;
    const verdict = VERDICT[qa?.verdict || 'unmeasured'] || VERDICT.unmeasured;
    const byId = Object.fromEntries((qa?.criteria || []).map(c => [c.id, c])) as Record<string, QaCriterion>;
    const faceState: QaState = byId.face?.state || 'unmeasured';
    const anatomyState: QaState = byId.anatomy?.state || 'unmeasured';
    const warnings = (qa?.criteria || []).filter(c => c.state === 'warning');
    const lower = lowerStrategy(scene.strategy);
    const terminal = ['ready', 'needs_review', 'fallback_ready', 'error'].includes(scene.status);
    const identityRejected = Boolean(qa?.identityFailed);
    const canApprove = Boolean(onApprove) && Boolean(scene.videoUrl) && scene.status === 'needs_review' && !identityRejected;
    const adapted = scene.expandedImageUrl || null;
    const peaks = (scene.fidelity?.frames || []).filter(f => f.peak);

    return (
        <div className="mt-2 rounded-xl border border-gray-200 bg-white">
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                aria-expanded={open}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left"
            >
                <span className={`flex items-center gap-1.5 text-[11px] font-black ${verdict.cls}`}>
                    <verdict.Icon className="w-3.5 h-3.5" />
                    {scene.status === 'fallback_ready' ? 'Movimiento de cámara sin IA (último recurso)' : verdict.label}
                </span>
                <span className="flex items-center gap-1.5 flex-wrap justify-end">
                    <StateChip state={faceState} prefix="Rostros" />
                    <StateChip state={anatomyState} prefix="Anatomía" />
                    <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                </span>
            </button>

            {open && (
                <div className="px-3 pb-3 space-y-3 border-t border-gray-100 pt-3">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[10px]">
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Estrategia</p><p className="font-black text-gray-800">{scene.strategyLabel || '—'}</p></div>
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Intentos</p><p className="font-black text-gray-800">{scene.paidGenerations ?? scene.attempts ?? 0} generación(es)</p></div>
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Riesgo de la foto</p><p className="font-black text-gray-800 capitalize">{scene.preflight?.level || 'sin analizar'}</p></div>
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Fotogramas revisados</p><p className="font-black text-gray-800">{scene.fidelity?.framesChecked ?? 0}{peaks.length ? ` (${peaks.length} en picos de movimiento)` : ''}</p></div>
                    </div>

                    {scene.startStrategy?.downgraded && scene.startStrategy.reason && (
                        <p className="text-[10px] font-bold text-indigo-700 flex items-start gap-1"><Gauge className="w-3 h-3 flex-shrink-0 mt-px" />{scene.startStrategy.reason}</p>
                    )}
                    {qa?.reason && qa.verdict === 'failed' && (
                        <p className="text-[10px] font-bold text-red-700 flex items-start gap-1"><ShieldX className="w-3 h-3 flex-shrink-0 mt-px" />{qa.reason}</p>
                    )}

                    {qa?.criteria?.length ? (
                        <ul className="space-y-1">
                            {qa.criteria.map(c => (
                                <li key={c.id} className="flex items-start gap-2">
                                    <StateChip state={c.state} />
                                    <span className="text-[10px] text-gray-700 leading-relaxed">
                                        <span className="font-black">{c.label}.</span> {c.detail}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-[10px] font-bold text-gray-500">
                            {scene.videoUrl
                                ? 'Esta escena se generó antes del control de calidad por criterios: no hay veredicto por criterio. Regenerala para obtenerlo.'
                                : 'El control de calidad corre cuando el clip esté listo.'}
                        </p>
                    )}
                    {warnings.length > 0 && (
                        <p className="text-[10px] font-bold text-amber-700">
                            {warnings.length} aviso(s) sin corroborar: un solo fotograma lo señala y ningún otro lo confirma.
                        </p>
                    )}

                    <div>
                        <button
                            type="button"
                            onClick={() => setCompare(c => !c)}
                            className="text-[10px] font-black text-indigo-700 flex items-center gap-1 hover:underline"
                        >
                            <Columns2 className="w-3 h-3" /> {compare ? 'Ocultar comparación' : 'Comparar con la original'}
                        </button>
                        {compare && (
                            <div className={`grid gap-2 mt-2 ${adapted ? 'grid-cols-3' : 'grid-cols-2'}`}>
                                <figure>
                                    <img src={scene.sourceImageUrl} alt={`Fotografía original de la escena ${scene.position + 1}`} className="w-full h-56 md:h-72 object-contain bg-gray-900 rounded-lg" />
                                    <figcaption className="text-[9px] font-black text-gray-500 mt-1 text-center">Original</figcaption>
                                </figure>
                                {adapted && (
                                    <figure>
                                        <img src={adapted} alt={`Imagen adaptada de la escena ${scene.position + 1}`} className="w-full h-56 md:h-72 object-contain bg-gray-900 rounded-lg" />
                                        <figcaption className="text-[9px] font-black text-gray-500 mt-1 text-center">Adaptada (validada)</figcaption>
                                    </figure>
                                )}
                                <figure>
                                    {scene.videoUrl
                                        ? <video src={scene.videoUrl} controls muted playsInline className="w-full h-56 md:h-72 object-contain bg-gray-900 rounded-lg" />
                                        : <div className="w-full h-56 md:h-72 bg-gray-100 rounded-lg flex items-center justify-center text-[10px] text-gray-400">Sin clip</div>}
                                    <figcaption className="text-[9px] font-black text-gray-500 mt-1 text-center">Video generado</figcaption>
                                </figure>
                                {Boolean(scene.fidelity?.frames?.length) && (
                                    <div className={`flex gap-1 flex-wrap ${adapted ? 'col-span-3' : 'col-span-2'}`}>
                                        {scene.fidelity!.frames!.map((f, i) => (
                                            <a key={i} href={f.comparisonUrl || f.frameUrl || undefined} target="_blank" rel="noreferrer"
                                                title={`${f.at}s${f.faceConsistency != null ? ` · rostros ${f.faceConsistency}/10` : ''}${f.peak ? ' · pico de movimiento' : ''}`}
                                                className={`w-10 h-10 rounded overflow-hidden border-2 flex-shrink-0 ${f.peak ? 'border-amber-400' : 'border-gray-200'} hover:border-indigo-400`}>
                                                {f.frameUrl ? <img src={f.frameUrl} alt="" className="w-full h-full object-cover" loading="lazy" /> : <span className="block w-full h-full bg-gray-100" />}
                                            </a>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {terminal && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                            {canApprove && (
                                <ActionButton onClick={() => onApprove!(scene)} disabled={busy} Icon={CheckCircle2} tone="emerald">Aprobar escena</ActionButton>
                            )}
                            {lower && lower !== 'fotografico' && (
                                <ActionButton onClick={() => onRegenerate(scene, { strategy: lower })} disabled={busy} Icon={RefreshCw}>Regenerar con menor movimiento</ActionButton>
                            )}
                            {scene.strategy !== 'camara' && (
                                <ActionButton onClick={() => onRegenerate(scene, { strategy: 'camara' })} disabled={busy} Icon={Clapperboard}>Regenerar en modo cinematográfico seguro</ActionButton>
                            )}
                            {scene.status !== 'fallback_ready' && (
                                <ActionButton onClick={() => onRegenerate(scene, { strategy: 'fotografico' })} disabled={busy} Icon={Camera} tone="sky"
                                    title="Movimiento de cámara sobre la foto validada, sin IA y sin créditos: los rostros son los originales.">
                                    Animar únicamente la cámara (sin IA)
                                </ActionButton>
                            )}
                            {scene.status === 'fallback_ready' && (
                                <ActionButton onClick={() => onRegenerate(scene, { strategy: 'camara' })} disabled={busy} Icon={Sparkles}>Volver a intentar con IA</ActionButton>
                            )}
                            <ActionButton onClick={() => onSwapImage(scene)} disabled={busy} Icon={ImageIcon}>Reemplazar fotografía</ActionButton>
                        </div>
                    )}
                    {busy && <p className="text-[10px] font-bold text-gray-400 flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Procesando…</p>}
                    {scene.analysis?.hasPeople === false && (
                        <p className="text-[10px] text-gray-400 flex items-center gap-1"><PersonStanding className="w-3 h-3" /> La fotografía no tiene personas: los criterios de rostro no aplican.</p>
                    )}
                </div>
            )}
        </div>
    );
};

const ActionButton: React.FC<{
    onClick: () => void; disabled?: boolean; Icon: React.FC<{ className?: string }>;
    tone?: 'indigo' | 'emerald' | 'sky'; title?: string; children: React.ReactNode;
}> = ({ onClick, disabled, Icon, tone = 'indigo', title, children }) => {
    const cls = tone === 'emerald'
        ? 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
        : tone === 'sky' ? 'text-sky-700 border-sky-200 hover:bg-sky-50' : 'text-indigo-700 border-indigo-200 hover:bg-indigo-50';
    return (
        <button type="button" onClick={onClick} disabled={disabled} title={title}
            className={`inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-1.5 rounded-lg border bg-white transition-all disabled:opacity-40 ${cls}`}>
            <Icon className="w-3 h-3" />{children}
        </button>
    );
};
