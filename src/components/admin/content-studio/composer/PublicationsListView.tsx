import React, { useState } from 'react';
import {
    Search,
    Edit3,
    Copy,
    Trash2,
    XCircle,
    RefreshCw,
    ExternalLink,
    BarChart3,
    Clock,
    Facebook,
    Instagram,
    AlertTriangle,
    Eye,
    X,
    CheckCircle2,
    Loader2,
    FolderKanban,
} from 'lucide-react';
import { toast } from 'sonner';
import { FORMAT_META, STATUS_BADGES } from '../../../../lib/socialComposerSpec';
import { composerApi } from './composerApi';
import type { SocialPostRecord } from './types';

interface PublicationsListViewProps {
    view: 'drafts' | 'scheduled' | 'published' | 'history';
    posts: SocialPostRecord[];
    loading: boolean;
    onRefresh: () => void;
    onEdit: (post: SocialPostRecord) => void;
    onDuplicateLoaded: (newDraft: SocialPostRecord) => void;
}

const fmtDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '—';
    return d.toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export const PublicationsListView: React.FC<PublicationsListViewProps> = ({
    view,
    posts,
    loading,
    onRefresh,
    onEdit,
    onDuplicateLoaded,
}) => {
    const [search, setSearch] = useState('');
    const [platformFilter, setPlatformFilter] = useState('');
    const [detailPost, setDetailPost] = useState<SocialPostRecord | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [syncingMetricsId, setSyncingMetricsId] = useState<string | null>(null);

    const filtered = posts.filter(p => {
        if (platformFilter && !p.targets.some(t => t.platform === platformFilter)) return false;
        if (search.trim()) {
            const q = search.toLowerCase();
            const hay = `${p.title || ''} ${p.generalCopy || ''} ${p.entityLabel || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    const openDetail = async (id: string) => {
        setDetailLoading(true);
        try {
            const res = await composerApi.getPost(id);
            setDetailPost(res.post);
        } catch (err: any) {
            toast.error(err.message || 'No se pudo cargar el detalle');
        } finally {
            setDetailLoading(false);
        }
    };

    const handleCancel = async (id: string) => {
        setBusyId(id);
        try {
            await composerApi.cancelPost(id);
            toast.success('Programación cancelada');
            onRefresh();
            if (detailPost?.id === id) openDetail(id);
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setBusyId(null);
        }
    };

    const handleDuplicate = async (id: string) => {
        setBusyId(id);
        try {
            const res = await composerApi.duplicatePost(id);
            toast.success('Duplicada como borrador sin alterar el registro original');
            onRefresh();
            onDuplicateLoaded(res.post);
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setBusyId(null);
        }
    };

    const handleDelete = async (id: string) => {
        setBusyId(id);
        try {
            await composerApi.deletePost(id);
            toast.success('Publicación eliminada');
            if (detailPost?.id === id) setDetailPost(null);
            onRefresh();
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setBusyId(null);
        }
    };

    const handleRetryTarget = async (postId: string, targetId: string) => {
        setBusyId(targetId);
        try {
            const res = await composerApi.retryTarget(postId, targetId);
            if (res.ok) toast.success('Destino publicado correctamente en el reintento');
            else toast.warning(res.outcome?.error || 'El reintento aún reporta un error');
            setDetailPost(res.post);
            onRefresh();
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setBusyId(null);
        }
    };

    const handleSyncMetrics = async (postId: string) => {
        setSyncingMetricsId(postId);
        try {
            await composerApi.syncMetrics(postId);
            toast.success('Métricas reales sincronizadas desde Meta');
            await openDetail(postId);
            onRefresh();
        } catch (err: any) {
            toast.error(err.message || 'No se pudieron consultar métricas');
        } finally {
            setSyncingMetricsId(null);
        }
    };

    return (
        <div className="space-y-4">
            {/* Barra de filtros */}
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Buscar por título, copy, proyecto o evento…"
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#013388]"
                    />
                </div>
                <select
                    value={platformFilter}
                    onChange={(e) => setPlatformFilter(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                >
                    <option value="">Todas las redes</option>
                    <option value="facebook">Facebook</option>
                    <option value="instagram">Instagram</option>
                </select>
                <button
                    type="button"
                    onClick={onRefresh}
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualizar
                </button>
            </div>

            {loading && posts.length === 0 ? (
                <div className="py-16 text-center text-slate-400 flex flex-col items-center gap-2">
                    <Loader2 className="w-6 h-6 animate-spin text-[#013388]" />
                    <span className="text-xs">Cargando publicaciones…</span>
                </div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 text-sm">
                    No hay publicaciones en «{view === 'drafts' ? 'Borradores' : view === 'scheduled' ? 'Programadas' : view === 'published' ? 'Publicadas' : 'Historial'}».
                </div>
            ) : (
                <div className="space-y-3">
                    {filtered.map(post => {
                        const badge = STATUS_BADGES[post.status] || STATUS_BADGES.draft;
                        const firstMedia = post.media?.[0];
                        return (
                            <div key={post.id} className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs hover:border-slate-300 transition-all">
                                <div className="flex flex-col md:flex-row gap-4">
                                    {/* Miniatura */}
                                    <div className="w-full md:w-24 h-24 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                                        {firstMedia ? (
                                            firstMedia.mediaType === 'video' ? (
                                                firstMedia.thumbUrl ? (
                                                    <img src={firstMedia.thumbUrl} alt="" className="w-full h-full object-cover" />
                                                ) : (
                                                    <video src={firstMedia.url} muted className="w-full h-full object-cover" />
                                                )
                                            ) : (
                                                <img src={firstMedia.thumbUrl || firstMedia.url} alt="" className="w-full h-full object-cover" />
                                            )
                                        ) : (
                                            <span className="text-[11px] font-bold text-slate-400 uppercase">{FORMAT_META[post.format]?.label}</span>
                                        )}
                                    </div>

                                    {/* Info central */}
                                    <div className="flex-1 min-w-0 space-y-2">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}>
                                                {badge.label}
                                            </span>
                                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                                                {FORMAT_META[post.format]?.label || post.format}
                                            </span>
                                            {post.entityLabel && (
                                                <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#013388] text-[10px] font-semibold flex items-center gap-1">
                                                    <FolderKanban className="w-3 h-3" /> {post.entityLabel}
                                                </span>
                                            )}
                                            <span className="text-[11px] text-slate-500 flex items-center gap-1 ml-auto">
                                                <Clock className="w-3 h-3" />
                                                {post.publishedAt
                                                    ? `Publicado: ${fmtDate(post.publishedAt)}`
                                                    : post.scheduledFor
                                                    ? `Programado: ${fmtDate(post.scheduledFor)} (${post.timezone})`
                                                    : `Actualizado: ${fmtDate(post.updatedAt)}`}
                                            </span>
                                        </div>

                                        <div className="text-sm font-bold text-slate-900 truncate">{post.title || 'Sin título'}</div>
                                        <p className="text-xs text-slate-600 line-clamp-2 whitespace-pre-wrap">{post.generalCopy || 'Sin copy'}</p>

                                        {/* Destinos independientes */}
                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                            {post.targets.map(t => {
                                                const tb = STATUS_BADGES[t.status] || STATUS_BADGES.draft;
                                                const canRetry = ['error', 'needs_intervention', 'overdue_paused'].includes(t.status);
                                                return (
                                                    <div key={t.id || t.accountId} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50 text-[11px]">
                                                        {t.platform === 'facebook'
                                                            ? <Facebook className="w-3.5 h-3.5 text-[#1877F2]" />
                                                            : <Instagram className="w-3.5 h-3.5 text-pink-600" />}
                                                        <span className="font-semibold text-slate-800">{t.accountName || t.platform}</span>
                                                        <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${tb.className}`}>{tb.label}</span>
                                                        {t.externalUrl && (
                                                            <a href={t.externalUrl} target="_blank" rel="noreferrer" className="text-[#013388]" title="Ver publicación en la red social">
                                                                <ExternalLink className="w-3 h-3" />
                                                            </a>
                                                        )}
                                                        {canRetry && t.id && (
                                                            <button
                                                                type="button"
                                                                disabled={busyId === t.id}
                                                                onClick={() => handleRetryTarget(post.id, t.id!)}
                                                                className="ml-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold hover:bg-rose-700"
                                                                title="Reintentar únicamente esta cuenta"
                                                            >
                                                                Reintentar
                                                            </button>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Acciones */}
                                    <div className="flex md:flex-col items-center md:items-end justify-end gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => openDetail(post.id)}
                                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1"
                                        >
                                            <Eye className="w-3.5 h-3.5" /> Detalle
                                        </button>
                                        {post.status !== 'published' && (
                                            <button
                                                type="button"
                                                onClick={() => onEdit(post)}
                                                className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-xs font-semibold text-[#013388] flex items-center gap-1"
                                            >
                                                <Edit3 className="w-3.5 h-3.5" /> Editar
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            disabled={busyId === post.id}
                                            onClick={() => handleDuplicate(post.id)}
                                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1"
                                        >
                                            <Copy className="w-3.5 h-3.5" /> Duplicar
                                        </button>
                                        {['scheduled', 'overdue_paused'].includes(post.status) && (
                                            <button
                                                type="button"
                                                disabled={busyId === post.id}
                                                onClick={() => handleCancel(post.id)}
                                                className="px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800 flex items-center gap-1"
                                            >
                                                <XCircle className="w-3.5 h-3.5" /> Cancelar
                                            </button>
                                        )}
                                        {!['published', 'partial', 'publishing'].includes(post.status) && (
                                            <button
                                                type="button"
                                                disabled={busyId === post.id}
                                                onClick={() => handleDelete(post.id)}
                                                className="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50/60 hover:bg-red-100 text-xs font-semibold text-red-700 flex items-center gap-1"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" /> Eliminar
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Modal de Detalle, Trazabilidad y Métricas Reales */}
            {(detailPost || detailLoading) && (
                <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">{detailPost?.title || 'Detalle de publicación'}</h3>
                                <p className="text-xs text-slate-500">Trazabilidad completa, intentos por destino y métricas reales de Meta.</p>
                            </div>
                            <button type="button" onClick={() => setDetailPost(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                                <X className="w-5 h-5 text-slate-500" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-6 space-y-5">
                            {detailLoading || !detailPost ? (
                                <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#013388]" /></div>
                            ) : (
                                <>
                                    {/* Destinos y métricas reales */}
                                    <div className="space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Resultados y métricas por cuenta</h4>
                                            {detailPost.targets.some(t => t.status === 'published' && t.externalId) && (
                                                <button
                                                    type="button"
                                                    disabled={syncingMetricsId === detailPost.id}
                                                    onClick={() => handleSyncMetrics(detailPost.id)}
                                                    className="px-3 py-1.5 rounded-xl bg-[#013388] text-white text-xs font-bold flex items-center gap-1.5"
                                                >
                                                    {syncingMetricsId === detailPost.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BarChart3 className="w-3.5 h-3.5" />}
                                                    Sincronizar métricas reales
                                                </button>
                                            )}
                                        </div>

                                        {detailPost.targets.map(t => {
                                            const tb = STATUS_BADGES[t.status] || STATUS_BADGES.draft;
                                            const m = t.metricsSnapshot?.metrics;
                                            return (
                                                <div key={t.id || t.accountId} className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2">
                                                            {t.platform === 'facebook' ? <Facebook className="w-4 h-4 text-[#1877F2]" /> : <Instagram className="w-4 h-4 text-pink-600" />}
                                                            <span className="text-sm font-bold text-slate-900">{t.accountName}</span>
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${tb.className}`}>{tb.label}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2 text-xs">
                                                            {t.externalId && <span className="text-slate-500 font-mono text-[11px]">ID: {t.externalId}</span>}
                                                            {t.externalUrl && (
                                                                <a href={t.externalUrl} target="_blank" rel="noreferrer" className="text-[#013388] font-bold flex items-center gap-1 hover:underline">
                                                                    Abrir <ExternalLink className="w-3.5 h-3.5" />
                                                                </a>
                                                            )}
                                                            {['error', 'needs_intervention', 'overdue_paused'].includes(t.status) && t.id && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleRetryTarget(detailPost.id, t.id!)}
                                                                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold"
                                                                >
                                                                    Reintentar solo esta cuenta
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {t.errorMessage && (
                                                        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                                                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                                            <div>
                                                                <strong>{t.errorCategory === 'transient' ? 'Error temporal' : 'Requiere intervención'}:</strong> {t.errorMessage}
                                                                {t.nextRetryAt && <div className="mt-0.5">Próximo reintento automático: {fmtDate(t.nextRetryAt)}</div>}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {t.status === 'published' && (
                                                        m ? (
                                                            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                                                                {[
                                                                    { label: 'Alcance', val: m.reach },
                                                                    { label: 'Vistas', val: m.views },
                                                                    { label: 'Interacciones', val: m.interactions },
                                                                    { label: 'Reacciones', val: m.reactions },
                                                                    { label: 'Comentarios', val: m.comments },
                                                                    { label: 'Compartidos', val: m.shares },
                                                                    { label: 'Guardados', val: m.saves },
                                                                ].map(cell => (
                                                                    <div key={cell.label} className="bg-white rounded-lg border border-slate-200 p-2 text-center">
                                                                        <div className="text-[10px] text-slate-500">{cell.label}</div>
                                                                        <div className="text-sm font-black text-slate-900">
                                                                            {cell.val != null ? cell.val.toLocaleString('es-CO') : 'N/D'}
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        ) : (
                                                            <div className="text-[11px] text-slate-500 italic">
                                                                Métricas pendientes de sincronización con Meta (pulsa «Sincronizar métricas reales»).
                                                            </div>
                                                        )
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {/* Intentos técnicos */}
                                    {detailPost.attempts && detailPost.attempts.length > 0 && (
                                        <div className="space-y-2">
                                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Intentos de ejecución en Meta</h4>
                                            <div className="space-y-1.5">
                                                {detailPost.attempts.map(att => (
                                                    <div key={att.id} className="px-3 py-2 rounded-xl border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2">
                                                            {att.status === 'succeeded' ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />}
                                                            <span className="font-bold">Intento #{att.attemptNumber} ({att.stage})</span>
                                                            {att.httpStatus ? <span className="text-slate-500">HTTP {att.httpStatus}</span> : null}
                                                            {att.metaCode ? <span className="text-slate-500">Código Meta {att.metaCode}</span> : null}
                                                            {att.metaMessage && <span className="text-rose-700">{att.metaMessage}</span>}
                                                        </div>
                                                        <span className="text-[11px] text-slate-400">{fmtDate(att.createdAt)}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Eventos de auditoría */}
                                    {detailPost.events && detailPost.events.length > 0 && (
                                        <div className="space-y-2">
                                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Bitácora de actividad</h4>
                                            <div className="space-y-1 text-xs text-slate-600">
                                                {detailPost.events.map(ev => (
                                                    <div key={ev.id} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100">
                                                        <span><strong>[{ev.kind}]</strong> {ev.message}</span>
                                                        <span className="text-[11px] text-slate-400 shrink-0">{fmtDate(ev.createdAt)}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PublicationsListView;
