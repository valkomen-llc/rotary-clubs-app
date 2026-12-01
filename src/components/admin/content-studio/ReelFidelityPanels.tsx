// ─────────────────────────────────────────────────────────────────────────────
// FIDELIDAD VISUAL Y ANIMACIÓN — «Living Moment Animation» (v4.1418)
//
// Supersede la versión de v4.1415 (estilos cuyo predeterminado,
// «seguro», sólo movía la cámara). La regla del cliente: toda foto se vuelve una
// escena con movimiento INTERNO; la cámara complementa, nunca sustituye; una
// escena que no supera el control queda «Animación pendiente de resolución» y
// NUNCA se cambia sola por una foto estática.
//
//   · `AnimationFidelityPanel` — en el formulario: intensidad (automática de
//     fábrica), las preservaciones que no se apagan, control automático y
//     regeneración inteligente.
//   · `SceneFidelityPanel` — por escena: original, preparada y video; el
//     movimiento planificado, intensidad, modelo, estado, intentos, motivo de
//     rechazo y créditos; el control de calidad por criterio; y las acciones.
//
// Lo que no se midió se dice («Sin comprobar»): nunca un ✓ por defecto.
// ─────────────────────────────────────────────────────────────────────────────
import React, { useState } from 'react';
import {
    ShieldCheck, ShieldAlert, ShieldX, ScanFace, PersonStanding, Camera, CheckCircle2,
    AlertTriangle, RefreshCw, Image as ImageIcon, Columns2, Lock, ChevronDown, Gauge,
    CircleHelp, CircleMinus, Loader2, Sparkles, Wand2, Clapperboard
} from 'lucide-react';
import type {
    AnimationIntensity, AnimationIntensityOption, QaCriterion, QaState, ReelOptions, ReelScene
} from '../../../lib/reelSpec';

export const FALLBACK_ANIMATION_INTENSITIES: AnimationIntensityOption[] = [
    { id: 'auto', label: 'Automática', badge: 'Recomendado', recommended: true, description: 'Cada foto con la intensidad que admite: «Natural» de base, pequeña y segura en escenas complejas, deportiva en actividades deportivas.' },
    { id: 'sutil', label: 'Sutil', badge: null, recommended: false, description: 'Movimientos pequeños pero continuos: respiración, parpadeo, cabeza, cabello y entorno.' },
    { id: 'natural', label: 'Natural', badge: null, recommended: false, description: 'Gestos, miradas y posturas que cambian con naturalidad, con el fondo y el entorno vivos.' },
    { id: 'dinamica', label: 'Dinámica', badge: null, recommended: false, description: 'Más movimiento corporal e interacción entre personas, para fotos con pocas personas y rostros claros.' },
    { id: 'deportiva', label: 'Deportiva', badge: null, recommended: false, description: 'Continúa la acción deportiva: zancadas, brazos, ruedas y prendas en movimiento coherente.' },
    { id: 'cinematografica', label: 'Cinematográfica', badge: null, recommended: false, description: 'Movimiento natural de las personas con un movimiento de cámara suave que lo complementa.' }
];

const LOCKED_RULES = [
    { label: 'Movimiento interno obligatorio', detail: 'Las personas y el entorno se mueven; la cámara sólo complementa. Un zoom o un paneo sobre la foto no es una animación.' },
    { label: 'Preservación de rostros', detail: 'Rasgos, geometría facial, piel y edad aparente de cada persona.' },
    { label: 'Preservación anatómica', detail: 'Proporciones, manos y extremidades; sillas de ruedas y equipo deportivo sin deformarse.' },
    { label: 'Consistencia temporal y vestuario', detail: 'La misma persona del primer al último fotograma; ropa y dorsales sin cambios.' }
];

export interface FidelitySettings {
    animationIntensity: AnimationIntensity;
    autoControl: boolean;
    smartRegeneration: boolean;
}

export const DEFAULT_FIDELITY_SETTINGS: FidelitySettings = {
    animationIntensity: 'auto',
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
    options: ReelOptions | null;
    disabled?: boolean;
    /** Ninguna foto se anima con IA (modo «Fotográfico — sin IA»). */
    engineless?: boolean;
}> = ({ settings, onChange, options, disabled, engineless }) => {
    const levels = options?.animationIntensities?.length ? options.animationIntensities : FALLBACK_ANIMATION_INTENSITIES;
    const current = levels.find(m => m.id === settings.animationIntensity) || levels[0];
    const alt = options?.fidelityPolicy?.alternativeEngine || null;

    return (
        <div className="bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
            <div className="flex items-center gap-3 mb-2">
                <ScanFace className="w-5 h-5 text-indigo-600" />
                <h3 className="font-black text-gray-900">Fidelidad visual y animación</h3>
            </div>
            <p className="text-[11px] text-gray-500 font-bold mb-6 leading-relaxed">
                Cada foto se convierte en un momento con vida: las personas y el entorno se mueven como si una cámara
                hubiera grabado ese instante, sin cambiar a nadie. La cámara sólo complementa.
            </p>

            {engineless ? (
                <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 mb-6">
                    El modo «Fotográfico — sin IA» no anima las fotos: es un recurso editorial (la foto con un movimiento de encuadre), no una animación.
                </p>
            ) : (
                <>
                    <p className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest mb-2">Intensidad de la animación</p>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 mb-3" role="radiogroup" aria-label="Intensidad de la animación">
                        {levels.map(m => {
                            const active = m.id === settings.animationIntensity;
                            return (
                                <button
                                    key={m.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    disabled={disabled}
                                    onClick={() => onChange({ ...settings, animationIntensity: m.id })}
                                    className={`text-left rounded-2xl border-2 p-3 transition-all disabled:opacity-50 ${active
                                        ? 'border-indigo-600 bg-indigo-50/60 shadow-sm'
                                        : 'border-gray-100 bg-gray-50 hover:border-indigo-200'}`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-black text-gray-900">{m.label}</span>
                                        {m.badge && (
                                            <span className="text-[9px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                                                {m.badge}
                                            </span>
                                        )}
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                    <p className="text-[11px] text-gray-600 leading-relaxed mb-6">{current.description} «Sutil» no es ausencia de animación.</p>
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
                        detail="Analiza cada foto (personas, tamaño de los rostros, nitidez, luz, equipo) y reduce la amplitud del movimiento en las escenas complejas. Nunca la deja sin movimiento ni anima más de lo que elegiste."
                    />
                    <Toggle
                        checked={settings.smartRegeneration}
                        disabled={disabled}
                        onChange={v => onChange({ ...settings, smartRegeneration: v })}
                        label="Regeneración inteligente"
                        detail={`Si el control de calidad rechaza una escena, se regenera corrigiendo el motivo (rostros, anatomía, personas, objetos o falta de movimiento)${alt ? `; el último intento puede usar ${alt.label}` : ''}. Si ninguna supera el control, queda «Animación pendiente de resolución»: nunca se sustituye sola por una foto estática.`}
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
    by_construction: { label: 'Sin IA', cls: 'text-sky-700 bg-sky-50 border-sky-200', Icon: ShieldCheck }
};

const StateChip: React.FC<{ state: QaState; prefix?: string }> = ({ state, prefix }) => {
    const st = STATE_STYLE[state] || STATE_STYLE.unmeasured;
    return (
        <span className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full border ${st.cls}`}>
            <st.Icon className="w-3 h-3" />{prefix ? `${prefix}: ` : ''}{st.label}
        </span>
    );
};

/** El estado de la escena dicho como etapa del proceso (v4.1418). */
export const scenePhaseLabel = (scene: ReelScene): { label: string; tone: 'run' | 'ok' | 'warn' | 'bad' | 'info' } => {
    const s = scene.status;
    if (s === 'expanding') return { label: 'Preparando la fotografía', tone: 'run' };
    if (s === 'pending') return { label: 'Planificando el movimiento', tone: 'run' };
    if (s === 'generating' || s === 'rendering') {
        return { label: (scene.paidGenerations ?? scene.attempts ?? 0) > 1 ? 'Regenerando la escena' : 'Generando la animación', tone: 'run' };
    }
    if (s === 'validating') return { label: 'Validando movimiento interno y fidelidad', tone: 'run' };
    if (s === 'ready') return { label: 'Animación validada', tone: 'ok' };
    if (s === 'needs_review') return { label: 'Requiere revisión', tone: 'warn' };
    if (s === 'fallback_ready') return { label: 'Fotografía estática (recurso editorial)', tone: 'info' };
    if (s === 'error' && scene.errorCode === 'exhausted') return { label: 'Animación pendiente de resolución', tone: 'bad' };
    if (s === 'error') return { label: scene.errorLabel || 'Error', tone: 'bad' };
    return { label: scene.statusLabel || s, tone: 'info' };
};
const TONE_CLS = {
    run: 'text-sky-700 bg-sky-50 border-sky-200', ok: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    warn: 'text-amber-700 bg-amber-50 border-amber-200', bad: 'text-red-700 bg-red-50 border-red-200',
    info: 'text-gray-600 bg-gray-50 border-gray-200'
};

const COMPLEXITY_LABEL: Record<string, string> = { baja: 'Baja', media: 'Media', alta: 'Alta' };

export const SceneFidelityPanel: React.FC<{
    scene: ReelScene;
    busy: boolean;
    options?: ReelOptions | null;
    onApprove?: (s: ReelScene) => void;
    onRegenerate: (s: ReelScene, body?: Record<string, unknown>) => void;
    onSwapImage: (s: ReelScene) => void;
}> = ({ scene, busy, options = null, onApprove, onRegenerate, onSwapImage }) => {
    const [open, setOpen] = useState(scene.status === 'error' || scene.status === 'needs_review');
    const [compare, setCompare] = useState(false);
    const [instructions, setInstructions] = useState('');
    const [confirmStill, setConfirmStill] = useState(false);
    const qa = scene.qa || scene.fidelity?.qa || null;
    const byId = Object.fromEntries((qa?.criteria || []).map(c => [c.id, c])) as Record<string, QaCriterion>;
    const faceState: QaState = byId.face?.state || 'unmeasured';
    const anatomyState: QaState = byId.anatomy?.state || 'unmeasured';
    const motionState: QaState = byId.motion?.state || 'unmeasured';
    const warnings = (qa?.criteria || []).filter(c => c.state === 'warning');
    const phase = scenePhaseLabel(scene);
    const anim = scene.animation || null;
    const plan = anim?.plannedMotion || null;
    const terminal = ['ready', 'needs_review', 'fallback_ready', 'error'].includes(scene.status);
    const rejected = Boolean(qa?.identityFailed || qa?.motionFailed);
    const canApprove = Boolean(onApprove) && Boolean(scene.videoUrl) && scene.status === 'needs_review' && !rejected;
    const adapted = scene.expandedImageUrl || null;
    const peaks = (scene.fidelity?.frames || []).filter(f => f.peak);
    const alt = options?.fidelityPolicy?.alternativeEngine || null;
    const clipToShow = scene.videoUrl || anim?.rejectedClipUrl || null;
    const rejectionReason = scene.status === 'error' || scene.status === 'needs_review'
        ? (qa?.reason || scene.fidelity?.reason || scene.statusDetail || null) : null;

    return (
        <div className="mt-2 rounded-xl border border-gray-200 bg-white">
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                aria-expanded={open}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left"
            >
                <span className={`inline-flex items-center gap-1.5 text-[10px] font-black px-2 py-0.5 rounded-full border ${TONE_CLS[phase.tone]}`}>
                    {phase.tone === 'run' ? <Loader2 className="w-3 h-3 animate-spin" /> : phase.tone === 'ok' ? <ShieldCheck className="w-3 h-3" /> : phase.tone === 'bad' ? <ShieldX className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
                    {phase.label}
                </span>
                <span className="flex items-center gap-1.5 flex-wrap justify-end">
                    <StateChip state={motionState} prefix="Movimiento" />
                    <StateChip state={faceState} prefix="Rostros" />
                    <StateChip state={anatomyState} prefix="Anatomía" />
                    <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                </span>
            </button>

            {open && (
                <div className="px-3 pb-3 space-y-3 border-t border-gray-100 pt-3">
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-[10px]">
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Animación</p><p className="font-black text-gray-800">{scene.strategyLabel || '—'}</p></div>
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Intensidad</p><p className="font-black text-gray-800">{anim?.intensityLabel || '—'}</p></div>
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Complejidad</p><p className="font-black text-gray-800">{anim?.complexity ? COMPLEXITY_LABEL[anim.complexity] : 'sin analizar'}</p></div>
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Duración</p><p className="font-black text-gray-800">{scene.durationSec ?? '—'} s</p></div>
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Modelo</p><p className="font-black text-gray-800 truncate" title={anim?.model || scene.engineLabel || ''}>{scene.engineLabel?.split('—')[0].trim() || anim?.model || '—'}</p></div>
                        <div><p className="font-extrabold text-gray-400 uppercase tracking-wider">Intentos · créditos</p><p className="font-black text-gray-800">{scene.paidGenerations ?? scene.attempts ?? 0} · ~{scene.creditsEstimated || 0}</p></div>
                    </div>

                    {plan && (plan.primary || plan.secondary || plan.environment || plan.objects) && (
                        <div className="rounded-lg bg-indigo-50/50 border border-indigo-100 p-2.5">
                            <p className="text-[10px] font-black text-indigo-800 uppercase tracking-wider mb-1 flex items-center gap-1"><Wand2 className="w-3 h-3" />Movimiento planificado{anim?.activity ? ` · ${anim.activity}` : ''}</p>
                            <ul className="text-[10px] text-gray-700 space-y-0.5 leading-relaxed">
                                {plan.primary && <li><span className="font-black">Personas principales:</span> {plan.primary}</li>}
                                {plan.secondary && <li><span className="font-black">Fondo:</span> {plan.secondary}</li>}
                                {plan.environment && <li><span className="font-black">Entorno:</span> {plan.environment}</li>}
                                {plan.objects && <li><span className="font-black">Objetos:</span> {plan.objects}</li>}
                            </ul>
                            <p className="text-[9px] text-gray-400 mt-1">Descrito en inglés para el modelo de video.</p>
                        </div>
                    )}
                    {anim?.reason && (
                        <p className="text-[10px] font-bold text-indigo-700 flex items-start gap-1"><Gauge className="w-3 h-3 flex-shrink-0 mt-px" />{anim.reason}</p>
                    )}
                    {anim?.sceneNote && (
                        <p className="text-[10px] text-gray-600">Instrucciones de esta escena: «{anim.sceneNote}»</p>
                    )}
                    {anim?.lastDiagnosis?.causes?.length ? (
                        <p className="text-[10px] font-bold text-amber-800">Último ajuste por diagnóstico: {anim.lastDiagnosis.summary || anim.lastDiagnosis.causes.join(', ')}</p>
                    ) : null}
                    {rejectionReason && (
                        <p className="text-[10px] font-bold text-red-700 flex items-start gap-1"><ShieldX className="w-3 h-3 flex-shrink-0 mt-px" />{rejectionReason}</p>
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
                                ? 'Esta escena se generó antes del control de calidad por criterios: no hay veredicto por criterio.'
                                : 'El control de calidad corre cuando el clip esté listo.'}
                        </p>
                    )}
                    {warnings.length > 0 && (
                        <p className="text-[10px] font-bold text-amber-700">
                            {warnings.length} aviso(s) sin corroborar: un solo fotograma lo señala y ningún otro lo confirma.
                        </p>
                    )}
                    {Boolean(scene.fidelity?.framesChecked) && (
                        <p className="text-[10px] text-gray-500">{scene.fidelity?.framesChecked} fotogramas revisados{peaks.length ? `, ${peaks.length} en los momentos de más movimiento` : ''}.</p>
                    )}

                    <div>
                        <button type="button" onClick={() => setCompare(c => !c)} className="text-[10px] font-black text-indigo-700 flex items-center gap-1 hover:underline">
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
                                        <img src={adapted} alt={`Fotografía preparada de la escena ${scene.position + 1}`} className="w-full h-56 md:h-72 object-contain bg-gray-900 rounded-lg" />
                                        <figcaption className="text-[9px] font-black text-gray-500 mt-1 text-center">Preparada para animar</figcaption>
                                    </figure>
                                )}
                                <figure>
                                    {clipToShow
                                        ? <video src={clipToShow} controls muted playsInline className="w-full h-56 md:h-72 object-contain bg-gray-900 rounded-lg" />
                                        : <div className="w-full h-56 md:h-72 bg-gray-100 rounded-lg flex items-center justify-center text-[10px] text-gray-400">Sin clip</div>}
                                    <figcaption className="text-[9px] font-black text-gray-500 mt-1 text-center">{scene.videoUrl ? 'Video generado' : clipToShow ? 'Último clip rechazado (no entra al montaje)' : 'Video generado'}</figcaption>
                                </figure>
                            </div>
                        )}
                    </div>

                    {terminal && (
                        <div className="space-y-2 pt-1">
                            <div className="flex flex-wrap gap-1.5">
                                {canApprove && (
                                    <ActionButton onClick={() => onApprove!(scene)} disabled={busy} Icon={CheckCircle2} tone="emerald">Aprobar escena</ActionButton>
                                )}
                                <ActionButton onClick={() => onRegenerate(scene, { lessMotion: true })} disabled={busy} Icon={RefreshCw}
                                    title="Regenera con un nivel menos de amplitud; sigue siendo una animación.">
                                    Regenerar con menos movimiento
                                </ActionButton>
                                {alt && scene.engine !== alt.id && (
                                    <ActionButton onClick={() => onRegenerate(scene, { engine: alt.id })} disabled={busy} Icon={Clapperboard}
                                        title={`Regenera con ${alt.label}.`}>
                                        Probar con el modelo alternativo
                                    </ActionButton>
                                )}
                                <ActionButton onClick={() => onSwapImage(scene)} disabled={busy} Icon={ImageIcon}>Reemplazar fotografía</ActionButton>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-1.5">
                                <label className="sr-only" htmlFor={`instr-${scene.id}`}>Instrucciones para regenerar la escena {scene.position + 1}</label>
                                <input
                                    id={`instr-${scene.id}`}
                                    value={instructions}
                                    onChange={e => setInstructions(e.target.value.slice(0, 400))}
                                    placeholder="Ej.: «Anima el cabello y las personas del fondo» o «Mantén la sonrisa y mueve un poco la cabeza»"
                                    className="flex-1 text-[11px] bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5"
                                />
                                <ActionButton onClick={() => { onRegenerate(scene, { instructions }); setInstructions(''); }} disabled={busy || !instructions.trim()} Icon={Sparkles}>
                                    Regenerar escena con estas instrucciones
                                </ActionButton>
                            </div>
                            {scene.status !== 'fallback_ready' && (scene.status === 'error' || scene.status === 'needs_review') && (
                                <div className="rounded-lg border border-dashed border-gray-300 p-2">
                                    {!confirmStill ? (
                                        <button type="button" onClick={() => setConfirmStill(true)} disabled={busy} className="text-[10px] font-bold text-gray-500 hover:text-gray-700 flex items-center gap-1">
                                            <Camera className="w-3 h-3" /> Recurso editorial: usar la fotografía estática en esta escena…
                                        </button>
                                    ) : (
                                        <div className="space-y-1.5">
                                            <p className="text-[10px] text-gray-600">La fotografía con un movimiento de encuadre, sin IA. <span className="font-black">No es una animación</span> y así se mostrará; sólo úsala como excepción editorial.</p>
                                            <div className="flex gap-1.5">
                                                <ActionButton onClick={() => { onRegenerate(scene, { strategy: 'fotografico' }); setConfirmStill(false); }} disabled={busy} Icon={Camera} tone="sky">Usar la fotografía estática</ActionButton>
                                                <ActionButton onClick={() => setConfirmStill(false)} disabled={busy} Icon={CircleMinus}>Cancelar</ActionButton>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                    {busy && <p className="text-[10px] font-bold text-gray-400 flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Procesando…</p>}
                    {scene.analysis?.hasPeople === false && (
                        <p className="text-[10px] text-gray-400 flex items-center gap-1"><PersonStanding className="w-3 h-3" /> La fotografía no tiene personas: los criterios de rostro no aplican; el entorno igual tiene que moverse.</p>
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
            className={`inline-flex items-center justify-center gap-1 text-[10px] font-black px-2.5 py-1.5 rounded-lg border bg-white transition-all disabled:opacity-40 ${cls}`}>
            <Icon className="w-3 h-3" />{children}
        </button>
    );
};
