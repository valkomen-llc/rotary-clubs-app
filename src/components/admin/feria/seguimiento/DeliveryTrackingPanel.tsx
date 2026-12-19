// ════════════════════════════════════════════════════════════════════
// «Seguimiento de presentaciones y videos» (v4.1455), dentro de la franja
// «Seguimiento documental» de Proyectos postulados.
//
// Responde de un vistazo: cuántos clubes postularon, cuántos entregaron la
// presentación, el video o ambos, y quiénes faltan. Dos unidades: POR CLUBES
// (un club cumple cuando TODOS sus proyectos entregaron; si sólo algunos, es
// «parcial») y POR PROYECTOS.
//
// ⚠️ EL NAVEGADOR NO CALCULA: cantidades y porcentajes llegan del servidor
// (`server/lib/projectDeliveryTracking.js`), sobre los mismos proyectos que la
// tabla. Cada tarjeta es un filtro de la tabla (`entrega` + `entregaPor`).
// ════════════════════════════════════════════════════════════════════
import React, { useEffect, useRef, useState } from 'react';
import {
    Users, Presentation, Video, CheckCircle2, MonitorX, VideoOff, BarChart3, ChevronDown, ChevronRight,
    Loader2, Mail, X, Download, Eye, AlertTriangle, CircleDashed, MessageCircle, Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { docRequest, fmtDayTime, type ClubDelivery, type DeliverySummary, type DeliveryCounts } from '../../../../lib/documentTracking';

interface Props {
    eventId: string;
    /** Filtros activos del listado SIN la vista de entrega (query string). */
    query: string;
    delivery: DeliverySummary;
    unit: 'clubes' | 'proyectos';
    activeView: string;
    onPick: (view: string, unit: 'clubes' | 'proyectos') => void;
    onRemind?: (scope: string) => void;
    /** v4.1462 — Notificar a los proyectos marcados (correo y/o WhatsApp), con el foco de la vista. */
    onNotify?: (ids: string[], focus: 'presentation' | 'video' | 'both' | null) => void;
    onOpenProject: (id: string) => void;
    /** Fecha límite (aaaa-mm-dd) de presentación y de video, si existe: lo pendiente vencido va en rojo. */
    deadlines: { presentation: string | null; video: string | null };
    reloadKey: number;
}

const BLUE = '#17458F';
const todayBogota = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const fmtPct = (n: number) => `${String(n).replace('.', ',')} %`;

const STATE_CLS: Record<string, string> = {
    complete: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    delivered: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    partial: 'bg-amber-50 text-amber-800 ring-amber-200',
    pending: 'bg-orange-50 text-orange-800 ring-orange-200',
    overdue: 'bg-red-50 text-red-800 ring-red-200',
    na: 'bg-slate-100 text-slate-600 ring-slate-200',
};
const Pill: React.FC<{ state: string; label: string; overdue?: boolean }> = ({ state, label, overdue }) => (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${STATE_CLS[overdue && (state === 'pending' || state === 'partial') ? 'overdue' : state] || STATE_CLS.na}`}>
        {label}{overdue && (state === 'pending' || state === 'partial') ? ' · vencido' : ''}
    </span>
);

const REVIEW_LABEL: Record<string, string> = {
    uploaded: 'Sin revisar', in_review: 'En revisión', validated: 'Validado',
    changes_requested: 'Requiere corrección', rejected: 'Rechazado', pending: '—', not_applicable: 'No aplica',
};

const Bar: React.FC<{ pct: number; tone: string; label: string }> = ({ pct, tone, label }) => (
    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: tone }} />
    </div>
);

const DeliveryTrackingPanel: React.FC<Props> = ({ eventId, query, delivery, unit, activeView, onPick, onRemind, onNotify, onOpenProject, deadlines, reloadKey }) => {
    const [showDetail, setShowDetail] = useState(false);
    const [clubs, setClubs] = useState<ClubDelivery[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [open, setOpen] = useState<Record<string, boolean>>({});
    // v4.1456 — Un clic en una tarjeta despliega AQUÍ la lista de clubes de ese
    // indicador (con sus proyectos abiertos) y la trae a la vista: la tabla
    // filtrada queda más abajo y no se veía.
    const [expandAll, setExpandAll] = useState(false);
    const [scrollPending, setScrollPending] = useState(false);
    const detailRef = useRef<HTMLDivElement>(null);
    // v4.1462 — Proyectos marcados para notificar (se vacía al cambiar de vista).
    const [sel, setSel] = useState<Set<string>>(new Set());
    useEffect(() => { setSel(new Set()); }, [activeView, unit, query]);

    const k: DeliveryCounts = unit === 'clubes' ? delivery.clubs : delivery.projects;
    const noun = unit === 'clubes' ? 'clubes' : 'proyectos';
    const today = todayBogota();
    const presOverdue = !!deadlines.presentation && today > deadlines.presentation;
    const videoOverdue = !!deadlines.video && today > deadlines.video;

    // El detalle por club se pide sólo cuando se abre, con los mismos filtros
    // y la vista elegida.
    useEffect(() => {
        if (!showDetail) return;
        let vivo = true;
        setLoading(true);
        const params = new URLSearchParams(query);
        if (activeView && activeView !== 'all') { params.set('entrega', activeView); params.set('entregaPor', unit); }
        docRequest<{ clubs: ClubDelivery[] }>(`/clubes?${params.toString()}`, eventId)
            .then(d => { if (vivo) { setClubs(d.clubs); setError(null); } })
            .catch(e => { if (vivo) setError(e?.message || 'No se pudo cargar el detalle por club.'); })
            .finally(() => { if (vivo) setLoading(false); });
        return () => { vivo = false; };
    }, [showDetail, query, activeView, unit, eventId, reloadKey]);

    useEffect(() => {
        if (!scrollPending || loading || !clubs) return;
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setScrollPending(false);
    }, [scrollPending, loading, clubs]);

    const pickCard = (view: string) => {
        onPick(view, unit);
        setShowDetail(true);
        setExpandAll(true);
        setOpen({});
        setScrollPending(true);
    };
    const isOpenClub = (key: string) => (expandAll ? open[key] !== false : !!open[key]);
    // El foco de la notificación sale de la vista: lo que se está mirando es lo que falta.
    const notifyFocus: 'presentation' | 'video' | 'both' | null =
        activeView === 'presentacion_pendiente' ? 'presentation' : activeView === 'video_pendiente' ? 'video' : activeView === 'ambos_pendientes' ? 'both' : null;
    const allIds = (clubs || []).flatMap(c => c.projects.map(p => p.id));
    const toggle = (ids: string[], on: boolean) => setSel(prev => {
        const next = new Set(prev);
        ids.forEach(id => (on ? next.add(id) : next.delete(id)));
        return next;
    });

    const cards: { view: string; label: string; value: number; pct?: number; sub?: string; icon: React.ReactNode; tone: string; bar?: string; scope?: string }[] = [
        { view: 'all', label: unit === 'clubes' ? 'Clubes postulantes' : 'Proyectos postulados', value: k.total, icon: <Users size={16} />, tone: 'text-[#17458F]' },
        { view: 'presentacion_cargada', label: 'Presentaciones cargadas', value: k.presentationDelivered, pct: k.pct.presentationDelivered, sub: `${delivery.validation.presentation.validated} de ${delivery.validation.presentation.delivered} archivos validados`, icon: <Presentation size={16} />, tone: 'text-emerald-700', bar: '#059669' },
        { view: 'video_cargado', label: 'Videos cargados', value: k.videoDelivered, pct: k.pct.videoDelivered, sub: `${delivery.validation.video.validated} de ${delivery.validation.video.delivered} archivos validados`, icon: <Video size={16} />, tone: 'text-emerald-700', bar: '#059669' },
        { view: 'ambos_cargados', label: 'Presentación y video cargados', value: k.bothDelivered, pct: k.pct.bothDelivered, icon: <CheckCircle2 size={16} />, tone: 'text-emerald-700', bar: '#059669' },
        { view: 'presentacion_pendiente', label: 'Presentaciones pendientes', value: k.presentationPending, icon: <MonitorX size={16} />, tone: presOverdue && k.presentationPending ? 'text-red-700' : 'text-amber-700', scope: 'presentacion' },
        { view: 'video_pendiente', label: 'Videos pendientes', value: k.videoPending, icon: <VideoOff size={16} />, tone: videoOverdue && k.videoPending ? 'text-red-700' : 'text-amber-700', scope: 'video' },
        { view: 'ambos_pendientes', label: 'Ambos requisitos pendientes', value: k.bothPending, icon: <AlertTriangle size={16} />, tone: 'text-amber-700', scope: 'presentacion_video' },
        { view: 'parcial', label: 'Cumplimiento parcial', value: k.partial, sub: unit === 'clubes' ? 'Sólo algunos de sus proyectos entregaron' : 'Entregó uno de los dos requisitos', icon: <CircleDashed size={16} />, tone: 'text-amber-700' },
    ];
    const filtering = !!activeView && activeView !== 'all';
    const activeLabel = delivery.views.find(v => v.key === activeView)?.label;

    const exportClubs = () => {
        if (!clubs?.length) return;
        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const head = ['Club', 'Distrito', 'Proyectos del club', 'Referencia', 'Proyecto', 'Presentación (club)', 'Video (club)', 'Presentación (proyecto)', 'Validación presentación', 'Video (proyecto)', 'Validación video', 'Última carga'];
        const lines = [head.map(esc).join(',')];
        for (const c of clubs) {
            for (const p of c.projects) {
                lines.push([
                    c.clubName, c.district, c.projectCount, p.publicRef, p.projectName, c.presentation.label, c.video.label,
                    p.presentation.state === 'delivered' ? 'Cargada' : p.presentation.state === 'na' ? 'No aplica' : 'Pendiente',
                    REVIEW_LABEL[p.presentation.review] || p.presentation.label,
                    p.video.state === 'delivered' ? 'Cargado' : p.video.state === 'na' ? 'No aplica' : 'Pendiente',
                    REVIEW_LABEL[p.video.review] || p.video.label,
                    p.lastUploadAt ? fmtDayTime(p.lastUploadAt) : '',
                ].map(esc).join(','));
            }
        }
        const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `seguimiento-presentaciones-videos-${unit}${filtering ? `-${activeView}` : ''}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
        toast.success('Detalle por club exportado.');
    };

    return (
        <div role="region" className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4" aria-labelledby="entregas-titulo">
            <div className="flex flex-wrap items-center gap-2">
                <h4 id="entregas-titulo" className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <BarChart3 size={16} className="text-[#17458F]" /> Seguimiento de presentaciones y videos
                </h4>
                <div role="radiogroup" aria-label="Unidad de conteo" className="ml-auto inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
                    {(['clubes', 'proyectos'] as const).map(u => (
                        <button key={u} type="button" role="radio" aria-checked={unit === u} onClick={() => onPick(activeView, u)}
                            className={`rounded-md px-3 py-1 text-xs font-semibold ${unit === u ? 'text-white' : 'text-slate-600 hover:bg-slate-50'}`}
                            style={unit === u ? { background: BLUE } : undefined}>
                            {u === 'clubes' ? 'Por clubes' : 'Por proyectos'}
                        </button>
                    ))}
                </div>
            </div>
            <p className="mt-1 text-xs text-slate-500">
                Sólo proyectos postulados y activos (sin borradores, rechazados, retirados ni archivados), sin importar el pago.
                {unit === 'clubes' ? ' Un club cumple un requisito cuando TODOS sus proyectos lo entregaron.' : ''} «Cargado» no es «validado»: la validación del comité va aparte.
            </p>

            {filtering && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900">
                    Tabla filtrada: <strong>{activeLabel}</strong> ({unit === 'clubes' ? 'por clubes: todos los proyectos de esos clubes' : 'por proyectos'})
                    <button type="button" onClick={() => onPick('all', unit)} className="ml-auto inline-flex items-center gap-1 rounded-md border border-sky-300 bg-white px-2 py-0.5 font-semibold">
                        <X size={12} /> Limpiar filtro
                    </button>
                </div>
            )}

            <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
                {cards.map(c => {
                    const active = activeView === c.view || (c.view === 'all' && !filtering);
                    return (
                        <div key={c.view} className={`relative rounded-xl border bg-white transition ${active ? 'border-[#17458F] ring-1 ring-[#17458F]' : 'border-slate-200 hover:bg-slate-50'}`}>
                            <button type="button" onClick={() => pickCard(c.view)} aria-pressed={active} title="Ver aquí la lista de clubes de este indicador" className="block w-full px-3 py-2.5 text-left">
                                <span className={`flex items-center gap-1.5 ${c.tone}`}>{c.icon}<span className="text-2xl font-extrabold tabular-nums">{c.value}</span></span>
                                <span className="mt-0.5 block text-[12px] font-semibold leading-tight text-slate-700">{c.label}</span>
                                {c.pct !== undefined && <span className="block text-[11px] text-slate-500">{fmtPct(c.pct)} de {noun}</span>}
                                {c.sub && <span className="block text-[11px] text-slate-400">{c.sub}</span>}
                                {c.pct !== undefined && c.bar && <Bar pct={c.pct} tone={c.bar} label={c.label} />}
                            </button>
                            {c.scope && onRemind && c.value > 0 && (
                                <button type="button" onClick={() => onRemind(c.scope!)} title="Preparar un recordatorio (con vista previa) para estos pendientes"
                                    className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50">
                                    <Mail size={11} /> Recordar
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>

            <div className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-800">Cumplimiento de ambos requisitos</span>
                    <span className="text-lg font-extrabold tabular-nums text-emerald-700">{fmtPct(k.pct.bothDelivered)}</span>
                </div>
                <Bar pct={k.pct.bothDelivered} tone="#059669" label="Cumplimiento de ambos requisitos" />
                <p className="mt-1.5 text-xs text-slate-500">
                    {k.bothDelivered} de {k.total} {noun} {unit === 'clubes' ? 'han entregado ambos requisitos para todos sus proyectos' : 'han entregado presentación y video'}.
                </p>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setShowDetail(v => !v)} aria-expanded={showDetail}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    {showDetail ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {showDetail ? 'Ocultar detalle por club' : 'Detalle de cumplimiento por club'}
                </button>
                {showDetail && clubs && clubs.length > 0 && (
                    <button type="button" onClick={exportClubs} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                        <Download size={13} /> Exportar detalle (CSV)
                    </button>
                )}
            </div>

            {showDetail && (
                <div className="mt-2 scroll-mt-24" ref={detailRef}>
                    {clubs && (
                        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                            <span className="font-semibold text-slate-800">
                                {filtering ? activeLabel : (unit === 'clubes' ? 'Todos los clubes postulantes' : 'Todos los proyectos postulados')}
                            </span>
                            <span className="text-slate-500">
                                · {clubs.length} club{clubs.length === 1 ? '' : 'es'} · {clubs.reduce((a, c) => a + c.projects.length, 0)} proyecto{clubs.reduce((a, c) => a + c.projects.length, 0) === 1 ? '' : 's'}
                            </span>
                            {loading && <Loader2 size={12} className="animate-spin text-slate-400" />}
                            {onNotify && allIds.length > 0 && (
                                <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                                    <input type="checkbox" checked={sel.size > 0 && sel.size === allIds.length}
                                        ref={el => { if (el) el.indeterminate = sel.size > 0 && sel.size < allIds.length; }}
                                        onChange={e => setSel(e.target.checked ? new Set(allIds) : new Set())} />
                                    Seleccionar todos ({allIds.length})
                                </label>
                            )}
                            <button type="button" onClick={() => { setExpandAll(v => !v); setOpen({}); }}
                                className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-0.5 font-semibold text-slate-600 hover:bg-slate-50">
                                {expandAll ? <ChevronDown size={12} /> : <ChevronRight size={12} />} {expandAll ? 'Contraer proyectos' : 'Ver los proyectos de cada club'}
                            </button>
                        </div>
                    )}
                    {onNotify && sel.size > 0 && (
                        <div className="sticky top-2 z-10 mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-[#17458F] bg-sky-50 px-3 py-2 text-xs text-sky-900 shadow-sm">
                            <strong>{sel.size} proyecto{sel.size === 1 ? '' : 's'} seleccionado{sel.size === 1 ? '' : 's'}</strong>
                            {notifyFocus && <span>· se les pedirá {notifyFocus === 'presentation' ? 'la presentación' : notifyFocus === 'video' ? 'el video' : 'la presentación y el video'}</span>}
                            <button type="button" onClick={() => setSel(new Set())} className="ml-auto rounded-md border border-sky-300 bg-white px-2 py-1 font-semibold">Quitar selección</button>
                            <button type="button" onClick={() => onNotify([...sel], notifyFocus)}
                                className="inline-flex items-center gap-1.5 rounded-md bg-[#17458F] px-3 py-1 font-semibold text-white">
                                <Send size={12} /> Enviar notificación
                            </button>
                        </div>
                    )}
                    {loading && !clubs && <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={13} className="animate-spin" /> Cargando clubes…</div>}
                    {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
                    {clubs && (
                        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                            <table className="min-w-[720px] w-full text-left text-xs">
                                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                                    <tr>
                                        <th className="px-3 py-2">Club</th>
                                        <th className="px-3 py-2">Distrito</th>
                                        <th className="px-3 py-2 text-center">Proyectos</th>
                                        <th className="px-3 py-2">Presentación</th>
                                        <th className="px-3 py-2">Video</th>
                                        <th className="px-3 py-2">Última carga</th>
                                        <th className="px-3 py-2">Validación</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {clubs.length === 0 && <tr><td colSpan={7} className="px-3 py-4 text-center text-slate-500">Ningún club en este grupo.</td></tr>}
                                    {clubs.map(c => {
                                        const isOpen = isOpenClub(c.key);
                                        return (
                                            <React.Fragment key={c.key}>
                                                <tr className="border-t border-slate-100 hover:bg-slate-50">
                                                    <td className="px-3 py-2 font-semibold text-slate-800">
                                                        {onNotify && (() => {
                                                            const ids = c.projects.map(p => p.id);
                                                            const n = ids.filter(id => sel.has(id)).length;
                                                            return (
                                                                <input type="checkbox" aria-label={`Seleccionar los proyectos de ${c.clubName}`} className="mr-2 align-middle"
                                                                    checked={n === ids.length} ref={el => { if (el) el.indeterminate = n > 0 && n < ids.length; }}
                                                                    onChange={e => toggle(ids, e.target.checked)} />
                                                            );
                                                        })()}
                                                        <button type="button" onClick={() => setOpen(o => ({ ...o, [c.key]: !isOpen }))} aria-expanded={isOpen} className="inline-flex items-center gap-1 text-left">
                                                            {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {c.clubName}
                                                        </button>
                                                    </td>
                                                    <td className="px-3 py-2 text-slate-600">{c.district || '—'}</td>
                                                    <td className="px-3 py-2 text-center tabular-nums">{c.projectCount}</td>
                                                    <td className="px-3 py-2"><Pill state={c.presentation.state} label={c.presentation.label} overdue={presOverdue} /></td>
                                                    <td className="px-3 py-2"><Pill state={c.video.state} label={c.video.label} overdue={videoOverdue} /></td>
                                                    <td className="px-3 py-2 text-slate-600">{c.lastUploadAt ? fmtDayTime(c.lastUploadAt) : '—'}</td>
                                                    <td className="px-3 py-2 text-slate-600">
                                                        Pres. {c.presentation.validated}/{c.presentation.delivered} · Video {c.video.validated}/{c.video.delivered} validados
                                                    </td>
                                                </tr>
                                                {isOpen && c.projects.map(p => (
                                                    <tr key={p.id} className="border-t border-slate-50 bg-slate-50/50">
                                                        <td className="py-1.5 pl-8 pr-3 text-slate-700" colSpan={2}>
                                                            {onNotify && (
                                                                <input type="checkbox" aria-label={`Seleccionar ${p.projectName}`} className="mr-2 align-middle"
                                                                    checked={sel.has(p.id)} onChange={e => toggle([p.id], e.target.checked)} />
                                                            )}
                                                            <span className="font-mono text-[10px] text-slate-400">{p.publicRef}</span> {p.projectName}
                                                            {p.responsable && (
                                                                <span className="mt-0.5 block text-[11px] text-slate-500">
                                                                    Encargado: {p.responsable}
                                                                    <Mail size={10} className={`ml-1.5 inline ${p.hasEmail ? 'text-sky-600' : 'text-slate-300'}`} aria-label={p.hasEmail ? 'Con correo' : 'Sin correo'} />
                                                                    <MessageCircle size={10} className={`ml-1 inline ${p.hasPhone ? 'text-emerald-600' : 'text-slate-300'}`} aria-label={p.hasPhone ? 'Con teléfono' : 'Sin teléfono'} />
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-1.5 text-center">
                                                            <button type="button" onClick={() => onOpenProject(p.id)} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50" title="Abrir el detalle documental del proyecto">
                                                                <Eye size={11} /> Ver
                                                            </button>
                                                        </td>
                                                        <td className="px-3 py-1.5"><Pill state={p.presentation.state} label={p.presentation.state === 'delivered' ? 'Cargada' : p.presentation.state === 'na' ? 'No aplica' : 'Pendiente'} overdue={presOverdue} /></td>
                                                        <td className="px-3 py-1.5"><Pill state={p.video.state} label={p.video.state === 'delivered' ? 'Cargado' : p.video.state === 'na' ? 'No aplica' : 'Pendiente'} overdue={videoOverdue} /></td>
                                                        <td className="px-3 py-1.5 text-slate-600">{p.lastUploadAt ? fmtDayTime(p.lastUploadAt) : '—'}</td>
                                                        <td className="px-3 py-1.5 text-slate-600">
                                                            Pres.: {REVIEW_LABEL[p.presentation.review] || p.presentation.label} · Video: {REVIEW_LABEL[p.video.review] || p.video.label}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </React.Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default DeliveryTrackingPanel;
