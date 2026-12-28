// ════════════════════════════════════════════════════════════════════
// Tarjeta «Video Pitch Profesional» del panel «Mi proyecto» — v4.1293.0
//
// Va en la sección audiovisual (v4.1477), al lado de la del video propio.
// Precio, duración y características salen del plan ACTIVO del servidor. Lo que muestra llega RESUELTO del servidor
// (`/portal/video-pitch`): estado, fecha, y qué botón corresponde:
//
//   · No solicitado → «Generar mi Video Pitch»
//   · Borrador / Información requerida → «Continuar configuración»
//   · Con el pago pendiente → «Continuar el pago»
//   · Enviada y en proceso → «Ver seguimiento»
//   · Entregado → «Ver video»
//
// En el ámbito del MÓDULO: declarada dentro de la página sería un tipo nuevo
// en cada render (v4.971).
// ════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, Clapperboard, Clock, CreditCard, Loader2, PenLine, RefreshCw, Sparkles, Video } from 'lucide-react';
import { BLUE } from './FormFields';
import VideoPitchPrice, { PRICE_CONTEXT, PRICE_EXPLANATION } from './VideoPitchPrice';
import { vpDurationWords, vpFetch, vpFmtDateTime, vpTone, type VpCardCopy, type VpPortalView, type VpStatus } from '../../lib/videoPitch';

const GOLD = '#F7A81B';
const CARD = 'flex h-full min-w-0 flex-col rounded-2xl border-2 bg-white p-5 text-left shadow-md sm:p-6';

export const VIDEO_PITCH_DESCRIPTION = 'Transforma los materiales de tu proyecto en un video cinematográfico diseñado para conectar con potenciales aliados internacionales.';

/** Cómo se hace, sin prometer automatismos: el guion lo aprueba el club y el resultado lo revisa el comité. */
const STEPS = [
    'Configuras el video: idioma, voz, objetivo y materiales de tu proyecto.',
    'La inteligencia artificial prepara el guion con la información que ya registraste. El comité lo revisa y tú lo apruebas o pides ajustes.',
    'Se generan las escenas, la voz, los subtítulos y las animaciones. El equipo organizador revisa el resultado antes de entregarlo.',
    'Recibes el video en esta misma página, listo para ver y descargar.',
];

/** Respaldo cuando el servidor (anterior a v4.1296) no manda la tarjeta resuelta. */
const fallbackCard = (status: VpStatus, available: boolean): VpCardCopy => {
    if (!available) return { headline: null, actions: [] };
    if (status === 'not_requested') return { headline: null, actions: [{ key: 'start', label: 'Generar mi Video Pitch' }] };
    if (status === 'draft' || status === 'info_required') return { headline: null, actions: [{ key: 'open', label: 'Continuar configuración' }] };
    if (status === 'delivered') return { headline: null, actions: [{ key: 'open', label: 'Ver video' }] };
    return { headline: null, actions: [{ key: 'open', label: 'Ver seguimiento' }] };
};
const ICONS = { start: Clapperboard, open: ChevronRight, pay: CreditCard, plan: PenLine } as const;

export type VpCardAction = 'start' | 'open' | 'pay' | 'plan';

export const VideoPitchCard = ({ token, onSessionExpired, onOpen, refreshKey = 0, videoDelivered = false }: {
    token: string; onSessionExpired: () => void; onOpen: (action: VpCardAction) => void; refreshKey?: number;
    /** El proyecto ya cumplió con el video: esta opción deja de presentarse como lo que falta. */
    videoDelivered?: boolean;
}) => {
    const [state, setState] = useState<VpPortalView | null>(null);
    const [loadError, setLoadError] = useState(false);

    const load = useCallback(async () => {
        setLoadError(false);
        try {
            const { res, data } = await vpFetch<VpPortalView>('/project-fair/portal/video-pitch', token);
            if (res.status === 401) { onSessionExpired(); return; }
            if (!res.ok || !data) throw new Error('load');
            setState(data);
        } catch {
            setLoadError(true);
        }
    }, [token, onSessionExpired]);

    useEffect(() => { load(); }, [load, refreshKey]);

    const status: VpStatus = state?.status || 'not_requested';
    const meta = state?.catalog?.statuses.find(s => s.key === status);
    const tone = vpTone(meta?.tone);
    // v4.1296 — Qué dice la tarjeta y qué botones ofrece lo decide el servidor
    // (casos A–E: borrador, pendiente de pago, pagado, en producción, entregado).
    const card: VpCardCopy | null = state ? (state.card || fallbackCard(status, state.available)) : null;
    const commercial = state?.commercial || null;
    const req = state?.request || null;
    const dateLine = !req ? null
        : req.deliveredAt ? `Entregado el ${vpFmtDateTime(req.deliveredAt)}`
        : req.updatedAt ? `Actualizado el ${vpFmtDateTime(req.updatedAt)}`
        : null;

    // El plan que se vende hoy; con más de uno, el de menor valor y «Desde».
    const plans = state?.plans || [];
    const plan = plans.length ? plans.reduce((a, b) => (b.priceAmount < a.priceAmount ? b : a)) : null;
    // La oferta se muestra mientras se decide: con el pago confirmado o la
    // solicitud en producción, la tarjeta habla del seguimiento.
    const offering = Boolean(plan && (status === 'not_requested' || status === 'draft') && !['paid', 'refunded'].includes(commercial?.status || 'no_plan'));
    const pendingPay = Boolean(commercial && ['pending_payment', 'failed', 'processing'].includes(commercial.status));
    // Ya hay un video entregado y no se empezó un Pitch: la opción sigue, sin pedirla como pendiente.
    const quiet = videoDelivered && status === 'not_requested';

    const features = plan && (
        <ul className="mt-4 space-y-2">
            {plan.features.map(f => <li key={f} className="flex items-start gap-2 text-[14px] text-slate-700"><CheckCircle2 size={16} aria-hidden className="mt-0.5 shrink-0" style={{ color: BLUE }} /> <span>{f}</span></li>)}
        </ul>
    );

    return (
        <div className={CARD} style={{ borderColor: GOLD }} data-testid="video-pitch-card">
            <div className="flex items-start justify-between gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `${GOLD}26`, color: BLUE }}>
                    <Video size={19} />
                </span>
                {state && status !== 'not_requested' && (
                    <span className="flex flex-wrap justify-end gap-1.5">
                        {commercial && commercial.status !== 'no_plan' && (
                            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${vpTone(commercial.tone).badge}`}>
                                <CreditCard size={11} /> {commercial.label}
                            </span>
                        )}
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${tone.badge}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} /> {meta?.label || state.statusLabel}
                        </span>
                    </span>
                )}
            </div>

            <h3 className="mt-3 break-words text-xl font-bold leading-snug text-slate-900">Video Pitch Profesional</h3>
            <p className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: BLUE }}><Sparkles size={14} aria-hidden className="shrink-0" style={{ color: GOLD }} /> <span>Producción audiovisual con inteligencia artificial</span></p>
            {req?.number && <p className="mt-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">Solicitud {req.number}</p>}
            <p className="mt-1.5 break-words text-[13px] leading-relaxed text-slate-500">{VIDEO_PITCH_DESCRIPTION}</p>

            {offering && plan && (
                <>
                    {/* v4.1478 — Con un video ya entregado el Pitch es voluntario:
                        lo que incluye se despliega, no alarga la sección. */}
                    {quiet ? (
                        <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                            <summary className="cursor-pointer text-[12.5px] font-bold" style={{ color: BLUE }}>¿Qué incluye?</summary>
                            <div className="pb-1">{features}</div>
                        </details>
                    ) : features}
                    <p className="mt-3 flex items-center gap-1.5 text-[13px] font-semibold text-slate-800"><Clock size={14} aria-hidden style={{ color: BLUE }} /> <span>Hasta {vpDurationWords(plan.maxDurationSec)}</span></p>
                    <div className="mt-4"><VideoPitchPrice plan={plan} from={plans.length > 1} /></div>
                    <p className="mt-2.5 text-[12px] leading-relaxed text-slate-600">{PRICE_EXPLANATION}</p>
                    <details className="group mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12.5px] text-slate-700">
                        <summary className="cursor-pointer font-bold" style={{ color: BLUE }}>¿Cómo funciona?</summary>
                        <ol className="mt-2 list-decimal space-y-1.5 pl-4">{STEPS.map(t => <li key={t}>{t}</li>)}</ol>
                        <p className="mt-2">Duración recomendada: entre 2 minutos y 2 minutos y 30 segundos.{plan.revisionRounds ? ` Incluye ${plan.revisionRounds} rondas de ajustes.` : ''}</p>
                        <p className="mt-2">{PRICE_CONTEXT}</p>
                    </details>
                </>
            )}

            {!state && !loadError && (
                <p className="mt-3 flex items-center gap-1.5 text-[12px] text-slate-400"><Loader2 size={13} className="animate-spin" /> Consultando tu solicitud…</p>
            )}
            {loadError && (
                <p className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-red-700">
                    <AlertCircle size={13} /> No pudimos consultar tu solicitud.
                    <button type="button" onClick={load} className="inline-flex items-center gap-1 font-bold underline"><RefreshCw size={12} /> Reintentar</button>
                </p>
            )}
            {state && !state.available && (
                <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-600">{state.reason}</p>
            )}
            {quiet && state?.available && (
                <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">Tu proyecto ya tiene un video entregado. Esta opción es voluntaria.</p>
            )}
            {state && state.available && req && req.status === 'draft' && (
                <div className="mt-3">
                    <p className="mb-1 flex justify-between text-[12px] font-semibold text-slate-600"><span>Configuración</span><span>{req.completionPct} %</span></p>
                    <div role="progressbar" aria-label="Avance de la configuración del Video Pitch" aria-valuemin={0} aria-valuemax={100} aria-valuenow={req.completionPct} className="h-2 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full rounded-full transition-all" style={{ width: `${req.completionPct}%`, background: BLUE }} />
                    </div>
                </div>
            )}
            {card?.headline && (
                <p className={`mt-3 rounded-lg px-3 py-2 text-[12px] ${pendingPay ? 'bg-amber-50 text-amber-900' : commercial?.status === 'paid' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-slate-700'}`}>
                    {card.headline}{commercial?.order ? <span className="mt-0.5 block text-[11px] opacity-80">{commercial.order.planName} · <span translate="no">{commercial.order.amountLabel}</span></span> : null}
                </p>
            )}
            {state?.request?.infoRequest && state.status === 'info_required' && (
                <p className="mt-3 rounded-lg bg-orange-50 px-3 py-2 text-[12px] text-orange-900"><strong>El comité necesita:</strong> {state.request.infoRequest}</p>
            )}
            {dateLine && <p className="mt-2 text-[12px] text-slate-500">{dateLine}</p>}

            <div className="mt-auto flex flex-wrap gap-x-5 gap-y-2 pt-4">
                {card && card.actions.length > 0 ? card.actions.map((a, i) => {
                    const Icon = a.key === 'start' ? Sparkles : ICONS[a.key] || ChevronRight;
                    return (
                        <button key={a.key} type="button" onClick={() => onOpen(a.key)}
                            className={i > 0 ? 'inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:underline'
                                : `inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 px-5 py-3 text-[15px] font-bold transition ${quiet ? 'bg-white hover:bg-amber-50' : 'shadow-sm hover:brightness-95'}`}
                            style={i > 0 ? undefined : { borderColor: GOLD, color: '#0c3c7c', ...(quiet ? {} : { background: GOLD }) }}>
                            <Icon size={i === 0 ? 17 : 15} aria-hidden /> {a.label}
                        </button>
                    );
                }) : (
                    <span className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border-2 border-slate-200 px-5 py-3 text-[15px] font-bold text-slate-400"><Clapperboard size={15} /> Generar mi Video Pitch</span>
                )}
            </div>
        </div>
    );
};

export default VideoPitchCard;
