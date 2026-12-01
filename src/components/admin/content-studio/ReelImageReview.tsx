// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — revisión de las fotografías y etapas del proceso
// v4.1404.0 — control de calidad y corrección por etapa: v4.1407.0
//
// `ImageReviewPanel` es la pantalla del estado `reviewing_images`: el Reel
// se detuvo DESPUÉS de procesar las fotos y ANTES de gastar los créditos de
// video. Por cada foto: la original y la procesada (o el candidato que NO pasó
// el control, con su advertencia), el resultado de cada comprobación, los
// intentos y el estado. «Aprobar» sólo se habilita con el control superado
// (v4.1407): la aprobación manual no sustituye a la verificación técnica.
// Cada acción toca SU escena; el servidor es quien decide y responde la ficha.
//
// `PipelineStages` pinta las ocho etapas con su propio estado. El estado lo
// calcula el servidor (`buildPipelineStages`); acá sólo se dibuja.
// ════════════════════════════════════════════════════════════════════

import React, { useState } from 'react';
import {
    CheckCircle2, Loader2, AlertTriangle, RefreshCw, Replace, Undo2, ArrowRight,
    SlidersHorizontal, ScanSearch, Wand2, ShieldCheck, Clapperboard, Video, Film, MonitorPlay,
    Recycle, Hourglass, CircleMinus, CircleX, EyeOff, History, Ban
} from 'lucide-react';
import type { PipelineStage, Reel, ReelScene } from '../../../lib/reelSpec';

// ─── Las ocho etapas ───────────────────────────────────────────────────────

const STAGE_ICONS: Record<PipelineStage['id'], React.ElementType> = {
    config: SlidersHorizontal, analysis: ScanSearch, adaptation: Wand2, validation: ShieldCheck,
    direction: Clapperboard, animation: Video, post: Film, render: MonitorPlay
};

const STATE_STYLE: Record<PipelineStage['state'], { chip: string; label: string; Icon: React.ElementType; spin?: boolean }> = {
    pending: { chip: 'bg-gray-100 text-gray-400', label: 'Pendiente', Icon: Hourglass },
    running: { chip: 'bg-indigo-600 text-white', label: 'En curso', Icon: Loader2, spin: true },
    waiting: { chip: 'bg-amber-500 text-white', label: 'Esperando tu aprobación', Icon: Hourglass },
    done: { chip: 'bg-emerald-50 text-emerald-600', label: 'Lista', Icon: CheckCircle2 },
    warning: { chip: 'bg-amber-50 text-amber-700', label: 'Lista con avisos', Icon: AlertTriangle },
    error: { chip: 'bg-red-50 text-red-600', label: 'Con error', Icon: CircleX },
    skipped: { chip: 'bg-gray-50 text-gray-400', label: 'No hizo falta', Icon: CircleMinus }
};

export const PipelineStages: React.FC<{ stages: PipelineStage[]; compact?: boolean }> = ({ stages, compact = false }) => (
    <ol className={compact ? 'grid grid-cols-2 md:grid-cols-4 gap-2' : 'space-y-2'}>
        {stages.map((stage, i) => {
            const Icon = STAGE_ICONS[stage.id] || SlidersHorizontal;
            const st = STATE_STYLE[stage.state] || STATE_STYLE.pending;
            const StIcon = st.Icon;
            return (
                <li key={stage.id} className={`flex items-start gap-3 ${compact ? 'bg-gray-50 rounded-2xl p-3' : ''}`}>
                    <div className="flex flex-col items-center">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${stage.state === 'running' || stage.state === 'waiting' ? 'bg-indigo-50 text-indigo-600' : 'bg-gray-900 text-white'}`}>
                            <Icon className="w-4 h-4" />
                        </div>
                        {!compact && i < stages.length - 1 && <div className="w-px flex-1 min-h-[10px] bg-gray-200 mt-1" />}
                    </div>
                    <div className="flex-1 min-w-0 pb-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-black text-gray-900">{stage.number}. {stage.label}</span>
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${st.chip}`}>
                                <StIcon className={`w-2.5 h-2.5 ${st.spin ? 'animate-spin' : ''}`} /> {st.label}
                            </span>
                        </div>
                        {!compact && <p className="text-[11px] text-gray-400 leading-snug">{stage.description}</p>}
                        {stage.detail && <p className="text-[11px] font-bold text-gray-500 leading-snug mt-0.5">{stage.detail}</p>}
                    </div>
                </li>
            );
        })}
    </ol>
);

// ─── La revisión ───────────────────────────────────────────────────────────

const STAGE_TONE: Record<string, string> = {
    needs_correction: 'bg-amber-50 text-amber-700',
    ready: 'bg-indigo-50 text-indigo-600',
    approved: 'bg-emerald-50 text-emerald-600',
    untouched: 'bg-gray-100 text-gray-500',
    original: 'bg-gray-100 text-gray-600',
    declined: 'bg-gray-100 text-gray-600'
};

const FALLBACK_OPERATIONS = [
    { id: 'logos', label: 'Eliminar logotipos restantes' },
    { id: 'edge_top', label: 'Completar borde superior' },
    { id: 'edge_bottom', label: 'Completar borde inferior' },
    { id: 'edge_sides', label: 'Completar bordes laterales' },
    { id: 'preservation', label: 'Mejorar conservación del original' },
    { id: 'deformation', label: 'Corregir deformaciones' },
    { id: 'lighting', label: 'Mejorar iluminación y calidad visual' },
    { id: 'full', label: 'Regenerar completamente la adaptación' }
];

/** Una línea de estado: verde SÓLO si una comprobación lo confirmó. */
const Status: React.FC<{ ok: boolean | null; label: string; detail?: string | null }> = ({ ok, label, detail }) => (
    <p className="text-[11px] flex gap-1.5 leading-snug">
        {ok === true ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0 mt-px" />
            : ok === false ? <AlertTriangle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 mt-px" />
                : <CircleMinus className="w-3.5 h-3.5 text-gray-300 flex-shrink-0 mt-px" />}
        <span><b className="text-gray-700">{label}</b>{detail ? <span className="text-gray-500"> — {detail}</span> : null}</span>
    </p>
);

interface SceneReviewCardProps {
    scene: ReelScene;
    format: string;
    busy: boolean;
    operations: { id: string; label: string }[];
    canExclude: boolean;
    onApprove: (scene: ReelScene, approved: boolean) => void;
    onRegenerate: (scene: ReelScene, instructions: string, operations: string[]) => void;
    onReplace: (scene: ReelScene) => void;
    onUseOriginal: (scene: ReelScene) => void;
    onExclude: (scene: ReelScene) => void;
    onRestore: (scene: ReelScene, index: number) => void;
}

const SceneReviewCard: React.FC<SceneReviewCardProps> = ({ scene, format, busy, operations, canExclude, onApprove, onRegenerate, onReplace, onUseOriginal, onExclude, onRestore }) => {
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(scene.editInstructions || '');
    const [ops, setOps] = useState<string[]>([]);
    const vertical = format !== '16:9';
    const aspect = vertical ? 'aspect-[9/16]' : 'aspect-video';
    const processing = scene.imageState === 'processing';
    const r = scene.expansionReport || {};
    const gate = r.gate || null;
    const needsCorrection = scene.imageState === 'needs_correction';
    const original = scene.normalizedImageUrl || scene.sourceImageUrl;
    const processedUrl = scene.expandedImageUrl || null;
    const candidateUrl = scene.candidateImageUrl || r.candidateUrl || null;
    const shownUrl = processedUrl || candidateUrl;
    const stage = scene.imageStage || 'untouched';
    const stageLabel = scene.imageStageLabel || (processing ? 'Procesando…' : 'Cumple sin cambios');
    const gateOk = scene.imageGatePassed !== false;
    const cleanup = r.cleanup || null;
    const expansion = r.expansion || null;
    const attempts = (cleanup?.attempts || 0) + (expansion?.attempts || 0);
    const pres = r.preservation?.score ?? r.verification?.preservation ?? null;
    const target = r.targetWidth ? `${r.targetWidth}×${r.targetHeight}` : (vertical ? '1080×1920' : '1920×1080');
    const finalRes = r.finalWidth ? `${r.finalWidth}×${r.finalHeight}` : null;
    const history = (r.history || []).map((h, i) => ({ ...h, i })).filter(h => h.url && h.url !== processedUrl);

    // Estado de los logotipos, sin verde que nadie comprobó.
    const logos = !r.rules?.removeOverlays && !cleanup?.enabled
        ? { ok: null as boolean | null, detail: 'Regla desactivada.' }
        : processing ? { ok: null, detail: 'En proceso.' }
            : cleanup?.required
                ? (cleanup.verified && !(cleanup.remaining || []).length
                    ? { ok: true, detail: `Verificado: ${(cleanup.removed || []).length} elemento(s) eliminados.` }
                    : { ok: false, detail: (cleanup.remaining || []).length ? `Siguen visibles: ${cleanup.remaining!.join('; ')}` : 'La eliminación no está verificada.' })
                : r.detection?.failed && !r.detection?.overlays?.length
                    ? { ok: false, detail: 'No se pudo inspeccionar la fotografía.' }
                    : cleanup?.verified ? { ok: true, detail: 'No se detectaron logotipos superpuestos.' } : { ok: null, detail: null };
    const canvas = !expansion?.required
        ? { ok: null as boolean | null, detail: r.declined ? 'Adaptación desactivada: el montaje encuadra al centro.' : 'La foto ya estaba en el formato.' }
        : processing ? { ok: null, detail: 'En proceso.' }
            : gate ? (() => {
                const bad = gate.checks.filter(c => ['coverage', 'tiling', 'seam', 'alignment', 'dimensions'].includes(c.id) && !c.ok);
                return bad.length ? { ok: false, detail: bad.map(c => c.detail).join(' ') } : { ok: true, detail: 'Lienzo completo hasta los cuatro bordes.' };
            })() : { ok: false, detail: r.reason || null };

    return (
        <div className={`bg-white rounded-3xl border p-5 shadow-sm ${scene.imageApproved ? 'border-emerald-200' : needsCorrection ? 'border-amber-300' : 'border-gray-100'}`}>
            <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                <span className="text-xs font-black uppercase tracking-widest text-gray-400">Escena {scene.position + 1}</span>
                <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${processing ? 'bg-indigo-50 text-indigo-600' : (STAGE_TONE[stage] || 'bg-gray-100 text-gray-500')}`}>
                    {processing && <Loader2 className="w-3 h-3 animate-spin" />}{stageLabel}
                </span>
            </div>

            <div className={`grid ${vertical ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'} gap-3`}>
                <figure>
                    <div className={`${aspect} bg-gray-900 rounded-2xl overflow-hidden flex items-center justify-center`}>
                        <img src={original} alt={`Fotografía original de la escena ${scene.position + 1}`} className="max-w-full max-h-full object-contain" />
                    </div>
                    <figcaption className="text-[10px] font-black uppercase tracking-widest text-gray-400 mt-1.5">Original</figcaption>
                </figure>
                <figure>
                    <div className={`${aspect} bg-gray-900 rounded-2xl overflow-hidden flex items-center justify-center relative`}>
                        {processing ? (
                            <div className="flex flex-col items-center gap-2 text-white/70">
                                <Loader2 className="w-6 h-6 animate-spin" />
                                <span className="text-[10px] font-black uppercase tracking-widest">{stageLabel}</span>
                            </div>
                        ) : shownUrl ? (
                            <>
                                <img src={shownUrl} alt={`Versión procesada de la escena ${scene.position + 1}`} className="w-full h-full object-cover" />
                                {!processedUrl && (
                                    <span className="absolute inset-x-2 top-2 text-[10px] font-black uppercase tracking-wider bg-amber-500 text-white rounded-lg px-2 py-1 text-center">
                                        No superó el control — no se animará
                                    </span>
                                )}
                            </>
                        ) : scene.imageState === 'declined' || scene.imageState === 'untouched' ? (
                            <img src={original} alt={`Se anima la fotografía original de la escena ${scene.position + 1}`} className="max-w-full max-h-full object-contain" />
                        ) : (
                            <div className="text-center px-3 text-white/70 text-[11px] font-bold">Todavía no hay una versión procesada.</div>
                        )}
                    </div>
                    <figcaption className="text-[10px] font-black uppercase tracking-widest text-gray-400 mt-1.5 flex items-center gap-1">
                        {scene.imageState === 'reused' && <Recycle className="w-3 h-3" />}
                        Para animar · {format} · {finalRes || target}
                    </figcaption>
                </figure>
            </div>

            <div className="mt-3 space-y-1">
                <Status ok={logos.ok} label="Logotipos superpuestos" detail={logos.detail} />
                <Status ok={canvas.ok} label="Ampliación del lienzo" detail={canvas.detail} />
                <Status
                    ok={pres == null ? null : pres >= 0.82}
                    label="Conservación del original"
                    detail={pres == null ? null : `${Math.round(pres * 100)} % sobre la región de la foto${expansion?.protected ? ' (protegida)' : ''}${expansion?.modelPreservation?.score != null ? ` · el modelo solo: ${Math.round(expansion.modelPreservation.score * 100)} %` : ''}`}
                />
                <Status
                    ok={processing ? null : gate ? gate.passed : (scene.imageNeedsReview ? null : true)}
                    label="Control de calidad"
                    detail={processing ? 'Pendiente.' : gate ? (gate.passed ? 'Superado.' : `${gate.checks.filter(c => c.required && !c.ok).length} comprobación(es) sin superar.`) : (scene.imageNeedsReview ? 'Sin control registrado.' : 'No hizo falta procesar.')}
                />
                <p className="text-[11px] text-gray-500">
                    Intentos: <b>{attempts}</b>{r.credits ? <> · créditos de imagen: <b>{r.credits}</b></> : null}
                    {' · '}Aprobación: <b>{scene.imageApproved ? 'aprobada' : 'pendiente'}</b>
                </p>
                {gate && !gate.passed && (
                    <ul className="mt-1 space-y-0.5">
                        {gate.checks.filter(c => c.required && !c.ok).map(c => (
                            <li key={c.id} className="text-[11px] text-amber-700">• {c.label}: {c.detail}</li>
                        ))}
                    </ul>
                )}
                {needsCorrection && r.reason && !gate && (
                    <p className="text-[11px] font-bold text-amber-700 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />{r.reason}</p>
                )}
                {needsCorrection && (
                    <p className="text-[11px] text-amber-600">La fotografía requiere ajustes adicionales antes de ser animada.</p>
                )}
                {(r.ruleOverrides || []).length > 0 && (
                    <p className="text-[11px] text-gray-500">Reglas desactivadas para esta escena: {r.ruleOverrides!.map(o => o === 'adaptFormat' ? 'adaptar al formato' : 'eliminar logotipos').join(', ')}.</p>
                )}
            </div>

            {history.length > 0 && (
                <div className="mt-3">
                    <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 flex items-center gap-1 mb-1.5"><History className="w-3 h-3" /> Versiones anteriores</p>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                        {history.map(h => (
                            <div key={h.i} className="flex-shrink-0 w-16">
                                <a href={h.url} target="_blank" rel="noopener noreferrer" title={h.reason || 'Versión anterior'}>
                                    <img src={h.url} alt="" className={`w-16 ${vertical ? 'h-28' : 'h-9'} object-cover rounded-lg border ${h.gatePassed ? 'border-emerald-300' : 'border-amber-300'}`} />
                                </a>
                                {h.gatePassed && (
                                    <button type="button" disabled={busy} onClick={() => onRestore(scene, h.i)} className="mt-1 w-full text-[9px] font-black text-indigo-600 hover:underline disabled:opacity-40">
                                        Recuperar
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {editing && (
                <div className="mt-3 space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">¿Qué hay que corregir?</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {operations.map(o => (
                            <label key={o.id} className="flex items-start gap-2 text-[11px] font-bold text-gray-600 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={ops.includes(o.id)}
                                    onChange={e => setOps(cur => e.target.checked ? [...cur, o.id] : cur.filter(x => x !== o.id))}
                                    className="mt-0.5 w-3.5 h-3.5 rounded border-gray-300 text-indigo-600"
                                />
                                {o.label}
                            </label>
                        ))}
                    </div>
                    <textarea
                        value={text}
                        onChange={e => setText(e.target.value)}
                        maxLength={600}
                        rows={3}
                        placeholder="Instrucciones para esta foto (se suman a las reglas del proyecto). Por ejemplo: quitar la franja de patrocinadores de abajo, extender más el cielo."
                        className="w-full rounded-2xl border border-gray-200 p-3 text-xs text-gray-700 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 outline-none"
                    />
                    <p className="text-[10px] text-gray-400">Sólo se rehace lo marcado; sin marcar nada, se regenera la adaptación completa. Las demás escenas no se tocan.</p>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => { onRegenerate(scene, text, ops); setEditing(false); setOps([]); }}
                            className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 text-white rounded-xl font-black text-[11px] hover:bg-indigo-700 disabled:opacity-40"
                        >
                            <RefreshCw className="w-3.5 h-3.5" /> Corregir esta foto
                        </button>
                        <button type="button" onClick={() => setEditing(false)} className="px-3 py-2 text-gray-500 font-black text-[11px] hover:bg-gray-50 rounded-xl">
                            Cancelar
                        </button>
                    </div>
                </div>
            )}

            {!processing && !editing && (
                <div className="flex flex-wrap gap-2 mt-4">
                    {scene.imageNeedsReview && (
                        <button
                            type="button"
                            disabled={busy || (!scene.imageApproved && !gateOk)}
                            title={!gateOk ? 'La aprobación se habilita cuando la foto supera el control de calidad.' : undefined}
                            onClick={() => onApprove(scene, !scene.imageApproved)}
                            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-black text-[11px] disabled:opacity-40 disabled:cursor-not-allowed ${
                                scene.imageApproved ? 'bg-gray-100 text-gray-600 hover:bg-gray-200' : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                        >
                            <CheckCircle2 className="w-3.5 h-3.5" /> {scene.imageApproved ? 'Quitar aprobación' : 'Aprobar'}
                        </button>
                    )}
                    <button type="button" disabled={busy} onClick={() => setEditing(true)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-indigo-50 text-indigo-600 rounded-xl font-black text-[11px] hover:bg-indigo-100 disabled:opacity-40">
                        <RefreshCw className="w-3.5 h-3.5" /> {needsCorrection ? 'Reintentar / corregir' : 'Regenerar con instrucciones'}
                    </button>
                    <button type="button" disabled={busy} onClick={() => onReplace(scene)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-gray-50 text-gray-600 rounded-xl font-black text-[11px] hover:bg-gray-100 disabled:opacity-40">
                        <Replace className="w-3.5 h-3.5" /> Reemplazar foto
                    </button>
                    {scene.imageState !== 'declined' && scene.imageNeedsReview && (
                        <button type="button" disabled={busy} onClick={() => onUseOriginal(scene)}
                            className="flex items-center gap-1.5 px-3 py-2 bg-gray-50 text-gray-600 rounded-xl font-black text-[11px] hover:bg-gray-100 disabled:opacity-40">
                            <Undo2 className="w-3.5 h-3.5" /> Usar la original
                        </button>
                    )}
                    {canExclude && (
                        <button type="button" disabled={busy} onClick={() => onExclude(scene)}
                            className="flex items-center gap-1.5 px-3 py-2 text-red-500 rounded-xl font-black text-[11px] hover:bg-red-50 disabled:opacity-40">
                            <Ban className="w-3.5 h-3.5" /> Excluir del video
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

export interface ImageReviewPanelProps {
    reel: Reel;
    busyScene: string | null;
    continuing: boolean;
    operations?: { id: string; label: string }[];
    minScenes?: number;
    onApprove: (scene: ReelScene, approved: boolean) => void;
    onRegenerate: (scene: ReelScene, instructions: string, operations: string[]) => void;
    onReplace: (scene: ReelScene) => void;
    onUseOriginal: (scene: ReelScene) => void;
    onExclude: (scene: ReelScene) => void;
    onRestore: (scene: ReelScene, index: number) => void;
    onContinue: () => void;
}

export const ImageReviewPanel: React.FC<ImageReviewPanelProps> = ({
    reel, busyScene, continuing, operations, minScenes = 3, onApprove, onRegenerate, onReplace, onUseOriginal, onExclude, onRestore, onContinue
}) => {
    const summary = reel.imageReview?.summary;
    const processing = (summary?.processing || 0) > 0 || reel.scenes.some(s => s.imageState === 'processing');
    const corrections = reel.scenes.filter(s => s.imageState === 'needs_correction' || (s.imageNeedsReview && s.imageGatePassed === false && s.imageState !== 'processing')).length;
    const toReview = reel.scenes.filter(s => s.imageNeedsReview);
    const rest = reel.scenes.filter(s => !s.imageNeedsReview);
    const ops = operations?.length ? operations : FALLBACK_OPERATIONS;
    const blocked = processing || corrections > 0;
    return (
        <div className="space-y-6">
            <div className={`bg-white rounded-3xl border p-8 shadow-sm ${corrections ? 'border-amber-300' : 'border-amber-200'}`}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <h3 className="text-lg font-black text-gray-900">Revisa las fotografías antes de animarlas</h3>
                        <p className="text-sm text-gray-500 font-medium mt-1 max-w-2xl">
                            Cada foto pasó por un control de calidad independiente de la IA que la procesó. Todavía no se gastó
                            ningún crédito de video: sólo se animan las fotos que superan el control.
                        </p>
                        {summary && (
                            <p className="text-xs font-black text-gray-500 mt-3">
                                {summary.approved} de {summary.toReview} aprobadas
                                {summary.reused ? ` · ${summary.reused} reutilizadas sin costo` : ''}
                                {summary.untouched ? ` · ${summary.untouched} sin cambios` : ''}
                                {corrections ? ` · ${corrections} requieren corrección` : ''}
                            </p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onContinue}
                        disabled={blocked || continuing}
                        title={corrections ? 'Hay fotos que requieren corrección: corrígelas, reemplázalas, exclúyelas o usa la original cambiando las reglas.' : undefined}
                        className="flex items-center gap-2 px-5 py-3 bg-gray-900 text-white rounded-2xl font-black text-sm hover:bg-indigo-600 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        {continuing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                        Aprobar todas y continuar
                    </button>
                </div>
                {processing && (
                    <p className="text-[11px] font-bold text-indigo-500 mt-3 flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Hay fotografías procesándose: podrás continuar cuando terminen.
                    </p>
                )}
                {!processing && corrections > 0 && (
                    <p className="text-[11px] font-bold text-amber-700 mt-3 flex items-center gap-1.5">
                        <EyeOff className="w-3.5 h-3.5" /> {corrections} foto(s) no superaron el control: ninguna se anima en su estado actual ni se reemplaza en silencio por la original.
                    </p>
                )}
            </div>

            <div className={`grid gap-4 ${reel.format === '16:9' ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2'}`}>
                {[...toReview, ...rest].map(scene => (
                    <SceneReviewCard
                        key={scene.id}
                        scene={scene}
                        format={reel.format}
                        busy={busyScene === scene.id || continuing}
                        operations={ops}
                        canExclude={reel.scenes.length > minScenes}
                        onApprove={onApprove}
                        onRegenerate={onRegenerate}
                        onReplace={onReplace}
                        onUseOriginal={onUseOriginal}
                        onExclude={onExclude}
                        onRestore={onRestore}
                    />
                ))}
            </div>
        </div>
    );
};
