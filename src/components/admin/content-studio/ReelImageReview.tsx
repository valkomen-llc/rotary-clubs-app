// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — revisión de las fotografías y etapas del proceso
// v4.1404.0
//
// `ImageReviewPanel` es la pantalla del estado `reviewing_images`: el Reel
// se detuvo DESPUÉS de adaptar y limpiar las fotos y ANTES de gastar los
// créditos de video. Por cada foto: la original y la procesada lado a lado,
// qué se hizo, y cinco acciones — aprobar, rehacer con instrucciones propias,
// reemplazar la foto, quedarse con la original, o aprobar todas y continuar.
// Cada acción toca SU escena; el servidor es quien decide y responde la ficha.
//
// `PipelineStages` pinta las ocho etapas con su propio estado. El estado lo
// calcula el servidor (`buildPipelineStages`); acá sólo se dibuja.
// ════════════════════════════════════════════════════════════════════

import React, { useState } from 'react';
import {
    CheckCircle2, Loader2, AlertTriangle, RefreshCw, Replace, Undo2, ArrowRight,
    SlidersHorizontal, ScanSearch, Wand2, ShieldCheck, Clapperboard, Video, Film, MonitorPlay,
    Recycle, Hourglass, CircleMinus, CircleX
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

const STATE_LABEL: Record<string, string> = {
    processing: 'Procesando…',
    processed: 'Procesada con IA',
    reused: 'Reutilizada (sin créditos)',
    failed: 'No se pudo procesar',
    declined: 'Se usa la original',
    untouched: 'Ya cumplía: sin cambios'
};

const whatWasDone = (scene: ReelScene): string[] => {
    const r = scene.expansionReport || {};
    const out: string[] = [];
    if (scene.imageAction === 'expand') out.push('Lienzo ampliado al formato, sin recortar');
    if (r.overlaysRemoved?.length) out.push(`Logotipos superpuestos limpiados: ${r.overlaysRemoved.join('; ')}`);
    if (r.enhance && scene.imageAction) out.push('Calidad visual optimizada');
    if (r.instructions && scene.imageAction) out.push('Con tus instrucciones');
    if (r.authorshipKept?.length) out.push(`Se conservó la marca de autoría: ${r.authorshipKept.join('; ')}`);
    return out;
};

interface SceneReviewCardProps {
    scene: ReelScene;
    format: string;
    busy: boolean;
    onApprove: (scene: ReelScene, approved: boolean) => void;
    onRegenerate: (scene: ReelScene, instructions: string) => void;
    onReplace: (scene: ReelScene) => void;
    onUseOriginal: (scene: ReelScene) => void;
}

const SceneReviewCard: React.FC<SceneReviewCardProps> = ({ scene, format, busy, onApprove, onRegenerate, onReplace, onUseOriginal }) => {
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(scene.editInstructions || '');
    const vertical = format !== '16:9';
    const aspect = vertical ? 'aspect-[9/16]' : 'aspect-video';
    const processing = scene.imageState === 'processing';
    const r = scene.expansionReport || {};
    const verdict = r.judgement;
    const preservation = r.verification?.preservation;
    const original = scene.normalizedImageUrl || scene.sourceImageUrl;
    const processedUrl = scene.expandedImageUrl;
    const done = whatWasDone(scene);

    return (
        <div className={`bg-white rounded-3xl border p-5 shadow-sm ${scene.imageApproved ? 'border-emerald-200' : 'border-gray-100'}`}>
            <div className="flex items-center justify-between gap-3 mb-3">
                <span className="text-xs font-black uppercase tracking-widest text-gray-400">Escena {scene.position + 1}</span>
                <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    scene.imageApproved ? 'bg-emerald-50 text-emerald-600'
                        : scene.imageState === 'failed' ? 'bg-amber-50 text-amber-700'
                            : processing ? 'bg-indigo-50 text-indigo-600' : 'bg-gray-100 text-gray-500'
                }`}>
                    {scene.imageApproved ? 'Aprobada' : STATE_LABEL[scene.imageState || 'untouched']}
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
                    <div className={`${aspect} bg-gray-900 rounded-2xl overflow-hidden flex items-center justify-center`}>
                        {processing ? (
                            <div className="flex flex-col items-center gap-2 text-white/70">
                                <Loader2 className="w-6 h-6 animate-spin" />
                                <span className="text-[10px] font-black uppercase tracking-widest">Procesando</span>
                            </div>
                        ) : processedUrl ? (
                            <img src={processedUrl} alt={`Versión procesada de la escena ${scene.position + 1}`} className="w-full h-full object-cover" />
                        ) : scene.imageState === 'declined' || scene.imageState === 'untouched' ? (
                            // Sin versión procesada se anima la original: se muestra ESA.
                            <img src={original} alt={`Se anima la fotografía original de la escena ${scene.position + 1}`} className="max-w-full max-h-full object-contain" />
                        ) : (
                            <div className="text-center px-3 text-white/60 text-[11px] font-bold">
                                Sin versión procesada: se anima la original
                            </div>
                        )}
                    </div>
                    <figcaption className="text-[10px] font-black uppercase tracking-widest text-gray-400 mt-1.5 flex items-center gap-1">
                        {scene.imageState === 'reused' && <Recycle className="w-3 h-3" />} Para animar ({format})
                    </figcaption>
                </figure>
            </div>

            <div className="mt-3 space-y-1">
                {done.map((d, i) => (
                    <p key={i} className="text-[11px] font-bold text-gray-600 flex gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0 mt-px" />{d}</p>
                ))}
                {preservation != null && (
                    <p className="text-[11px] text-gray-500">Conservación medida del original: <b>{Math.round(preservation * 100)} %</b></p>
                )}
                {(scene.imageState === 'failed' || verdict?.verdict === 'failed') && r.reason && (
                    <p className="text-[11px] font-bold text-amber-700 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />{r.reason}</p>
                )}
                {r.consequence && (
                    <p className="text-[11px] text-amber-600">{r.consequence}</p>
                )}
            </div>

            {editing && (
                <div className="mt-3">
                    <textarea
                        value={text}
                        onChange={e => setText(e.target.value)}
                        maxLength={600}
                        rows={3}
                        placeholder="Qué cambiar en esta foto. Por ejemplo: extender más el cielo, quitar el texto blanco de abajo, conservar el pendón del club."
                        className="w-full rounded-2xl border border-gray-200 p-3 text-xs text-gray-700 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 outline-none"
                    />
                    <div className="flex gap-2 mt-2">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => { onRegenerate(scene, text); setEditing(false); }}
                            className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 text-white rounded-xl font-black text-[11px] hover:bg-indigo-700 disabled:opacity-40"
                        >
                            <RefreshCw className="w-3.5 h-3.5" /> Regenerar esta foto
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
                            disabled={busy}
                            onClick={() => onApprove(scene, !scene.imageApproved)}
                            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-black text-[11px] disabled:opacity-40 ${
                                scene.imageApproved ? 'bg-gray-100 text-gray-600 hover:bg-gray-200' : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                        >
                            <CheckCircle2 className="w-3.5 h-3.5" /> {scene.imageApproved ? 'Quitar aprobación' : 'Aprobar'}
                        </button>
                    )}
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => setEditing(true)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-indigo-50 text-indigo-600 rounded-xl font-black text-[11px] hover:bg-indigo-100 disabled:opacity-40"
                    >
                        <RefreshCw className="w-3.5 h-3.5" /> Regenerar con instrucciones
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => onReplace(scene)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-gray-50 text-gray-600 rounded-xl font-black text-[11px] hover:bg-gray-100 disabled:opacity-40"
                    >
                        <Replace className="w-3.5 h-3.5" /> Reemplazar foto
                    </button>
                    {processedUrl && (
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => onUseOriginal(scene)}
                            className="flex items-center gap-1.5 px-3 py-2 bg-gray-50 text-gray-600 rounded-xl font-black text-[11px] hover:bg-gray-100 disabled:opacity-40"
                        >
                            <Undo2 className="w-3.5 h-3.5" /> Usar la original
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
    onApprove: (scene: ReelScene, approved: boolean) => void;
    onRegenerate: (scene: ReelScene, instructions: string) => void;
    onReplace: (scene: ReelScene) => void;
    onUseOriginal: (scene: ReelScene) => void;
    onContinue: () => void;
}

export const ImageReviewPanel: React.FC<ImageReviewPanelProps> = ({
    reel, busyScene, continuing, onApprove, onRegenerate, onReplace, onUseOriginal, onContinue
}) => {
    const summary = reel.imageReview?.summary;
    const processing = (summary?.processing || 0) > 0 || reel.scenes.some(s => s.imageState === 'processing');
    const toReview = reel.scenes.filter(s => s.imageNeedsReview);
    const rest = reel.scenes.filter(s => !s.imageNeedsReview);
    return (
        <div className="space-y-6">
            <div className="bg-white rounded-3xl border border-amber-200 p-8 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <h3 className="text-lg font-black text-gray-900">Revisa las fotografías antes de animarlas</h3>
                        <p className="text-sm text-gray-500 font-medium mt-1 max-w-2xl">
                            Compara cada original con su versión procesada. Todavía no se gastó ningún crédito de video:
                            corrige aquí lo que no te convenza y continúa cuando todo esté bien.
                        </p>
                        {summary && (
                            <p className="text-xs font-black text-gray-500 mt-3">
                                {summary.approved} de {summary.toReview} aprobadas
                                {summary.reused ? ` · ${summary.reused} reutilizadas sin costo` : ''}
                                {summary.untouched ? ` · ${summary.untouched} sin cambios` : ''}
                            </p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onContinue}
                        disabled={processing || continuing}
                        className="flex items-center gap-2 px-5 py-3 bg-gray-900 text-white rounded-2xl font-black text-sm hover:bg-indigo-600 transition-all disabled:opacity-40"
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
            </div>

            <div className={`grid gap-4 ${reel.format === '16:9' ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2'}`}>
                {[...toReview, ...rest].map(scene => (
                    <SceneReviewCard
                        key={scene.id}
                        scene={scene}
                        format={reel.format}
                        busy={busyScene === scene.id || continuing}
                        onApprove={onApprove}
                        onRegenerate={onRegenerate}
                        onReplace={onReplace}
                        onUseOriginal={onUseOriginal}
                    />
                ))}
            </div>
        </div>
    );
};
