// ════════════════════════════════════════════════════════════════════
// Tarjeta «Video del proyecto» (video PROPIO del club) — v4.1298.0
//
// Va en la cuadrícula de «Mi proyecto» al lado de la del Video Pitch
// Profesional: dos caminos claramente distintos. Ésta es el video propio del club. Lo que muestra llega RESUELTO del servidor
// (`/portal/project-video`): estado, duración, fecha y los botones que tocan.
// No reutiliza la barra de pago del Video Pitch. Ámbito del MÓDULO (v4.971).
// ════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ChevronRight, Clock, Loader2, MessageSquare, PenLine, RefreshCw, Upload, UploadCloud } from 'lucide-react';
import { BLUE } from './FormFields';
import VideoOptionCard, { VideoBullets } from './VideoOptionCard';
import type { CardToggle } from './CollapsibleCard';
import { vpFetch, vpFmtDateTime, vpTone } from '../../lib/videoPitch';
import type { PvPortalView } from '../../lib/projectVideo';

const FEATURES = ['Producción autónoma del club.', 'Carga directa del archivo.', 'Entrega al comité organizador.'];
const ICONS = { open: ChevronRight, edit: PenLine, replace: Upload } as const;
export type PvCardAction = 'open' | 'edit' | 'replace';

export const ProjectVideoCard = ({ token, onSessionExpired, onOpen, refreshKey = 0, videoDelivered = false, open, onToggle }: { token: string; onSessionExpired: () => void; onOpen: (action: PvCardAction) => void; refreshKey?: number; videoDelivered?: boolean } & CardToggle) => {
    const [state, setState] = useState<PvPortalView | null>(null);
    const [loadError, setLoadError] = useState(false);

    const load = useCallback(async () => {
        setLoadError(false);
        try {
            const { res, data } = await vpFetch<PvPortalView>('/project-fair/portal/project-video', token);
            if (res.status === 401) { onSessionExpired(); return; }
            if (!res.ok || !data) throw new Error('load');
            setState(data);
        } catch { setLoadError(true); }
    }, [token, onSessionExpired]);
    useEffect(() => { load(); }, [load, refreshKey]);

    const main = state?.main || null;
    const tone = vpTone(state?.statusTone);
    const needsAttention = main && ['changes_requested', 'rejected'].includes(main.status);

    const recommendations = state?.config?.recommendations?.slice(0, 6) || [];

    return (
        <VideoOptionCard
            testId="project-video-card" open={open} onToggle={onToggle}
            icon={<UploadCloud size={20} />} iconBackground={`${BLUE}12`}
            title="Carga tu propio video" subtitle="Video del proyecto"
            badges={(
                <>
                    {/* v4.1480 — «Pendiente» mientras el proyecto no tenga video por ninguna de las dos vías. */}
                    {state?.status === 'none' && !videoDelivered && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Pendiente</span>
                    )}
                    {state && state.status !== 'none' && (
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${tone.badge}`}><span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} /> {state.statusLabel}</span>
                    )}
                </>
            )}
            details={recommendations.length > 0 && (
                /* Lo que pide el comité: configuración del módulo, no texto fijo. */
                <>
                    <h4 className="text-[14px] font-bold text-slate-900">Recomendaciones del comité</h4>
                    <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[13px] leading-relaxed text-slate-600">
                        {recommendations.map(r => <li key={r}>{r}</li>)}
                    </ul>
                </>
            )}
            summary={(
                <>
                    {main?.title && <p className="break-words text-[14px] font-bold text-slate-800">{main.title}</p>}
                    <p className="break-words text-[14px] leading-relaxed text-slate-600">
                        {state && state.status !== 'none'
                            ? `${state.identity.projectName}${main?.currentVersion?.durationLabel ? ` · Duración ${main.currentVersion.durationLabel}` : ''}${main?.currentVersion ? ` · ${main.currentVersion.formatLabel} · ${main.currentVersion.sizeLabel}` : ''}`
                            : 'Si tu club ya cuenta con un video de presentación, cárgalo directamente desde la plataforma.'}
                    </p>
                    {(!state || state.status === 'none') && <div className="mt-4"><VideoBullets items={FEATURES} /></div>}
                    {!state && !loadError && <p className="mt-3 flex items-center gap-1.5 text-[12px] text-slate-400"><Loader2 size={13} className="animate-spin" /> Consultando tu video…</p>}
                    {loadError && (
                        <p className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-red-700"><AlertCircle size={13} /> No pudimos consultar tu video.
                            <button type="button" onClick={load} className="inline-flex items-center gap-1 font-bold underline"><RefreshCw size={12} /> Reintentar</button></p>
                    )}
                    {state && !state.available && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-600">{state.reason}</p>}
                    {state?.available && state.status === 'none' && !state.canCreate && (
                        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-600">{state.config.deadlinePassed ? `La fecha límite de recepción (${state.config.deadline}) ya pasó.` : !state.config.enabled ? 'La recepción de videos no está habilitada por ahora.' : 'Ya tienes el máximo de videos activos.'}</p>
                    )}
                    {state?.card.headline && state.status !== 'none' && (
                        <p className={`mt-3 rounded-lg px-3 py-2 text-[12px] ${needsAttention ? 'bg-orange-50 text-orange-900' : main?.status === 'approved' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-slate-700'}`}>
                            {state.card.headline}
                            {needsAttention && main?.reviewNote && <span className="mt-1 block text-[11px] opacity-90"><MessageSquare size={11} className="mr-1 inline" />{main.reviewNote}</span>}
                        </p>
                    )}
                    {main?.updatedAt && <p className="mt-2 flex items-center gap-1 text-[12px] text-slate-400"><Clock size={11} /> Actualizado el {vpFmtDateTime(main.updatedAt)}</p>}
                </>
            )}
            actions={(
                <>
                        {state && state.card.actions.length > 0 ? state.card.actions.map((a, i) => {
                            const Icon = ICONS[a.key] || ChevronRight;
                            return (
                                <button key={a.key} type="button" onClick={() => onOpen(a.key)}
                                    className={i === 0
                                        ? 'inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 bg-white px-5 py-3 text-[15px] font-bold transition hover:bg-blue-50'
                                        : 'inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:underline'}
                                    style={i === 0 ? { color: BLUE, borderColor: BLUE } : undefined}>
                                    {i === 0 && state.status === 'none' ? <Upload size={17} aria-hidden /> : <Icon size={15} aria-hidden />} {a.label}
                                </button>
                            );
                        }) : (
                            <span className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border-2 border-slate-200 px-5 py-3 text-[15px] font-bold text-slate-400"><UploadCloud size={15} /> Subir video del proyecto</span>
                        )}
                </>
            )}
        />
    );
};

export default ProjectVideoCard;
