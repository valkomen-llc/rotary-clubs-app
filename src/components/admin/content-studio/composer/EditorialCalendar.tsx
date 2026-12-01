import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    ChevronLeft,
    ChevronRight,
    Plus,
    Clock,
    Facebook,
    Instagram,
    Edit3,
    Copy,
    XCircle,
    Loader2,
    GripHorizontal,
    FolderKanban,
} from 'lucide-react';
import {
    format,
    startOfMonth,
    endOfMonth,
    startOfWeek,
    endOfWeek,
    eachDayOfInterval,
    isSameDay,
    isSameMonth,
    isToday,
    addMonths,
    subMonths,
    addWeeks,
    subWeeks,
    addDays,
    subDays,
} from 'date-fns';
import { es } from 'date-fns/locale';
import { toast } from 'sonner';
import { FORMAT_META, STATUS_BADGES } from '../../../../lib/socialComposerSpec';
import { composerApi } from './composerApi';
import type { AssociableEntity, SocialPostRecord } from './types';

interface EditorialCalendarProps {
    entities: AssociableEntity[];
    onCreateForDate: (isoDate: string) => void;
    onEditPost: (post: SocialPostRecord) => void;
    onDuplicatedPost: (post: SocialPostRecord) => void;
}

type CalendarMode = 'month' | 'week' | 'day' | 'list';

const postAnchorDate = (post: SocialPostRecord): Date =>
    new Date(post.scheduledFor || post.publishedAt || post.createdAt);

export const EditorialCalendar: React.FC<EditorialCalendarProps> = ({
    entities,
    onCreateForDate,
    onEditPost,
    onDuplicatedPost,
}) => {
    const [mode, setMode] = useState<CalendarMode>('month');
    const [cursor, setCursor] = useState(new Date());
    const [posts, setPosts] = useState<SocialPostRecord[]>([]);
    const [loading, setLoading] = useState(false);
    const [platformFilter, setPlatformFilter] = useState('');
    const [entityFilter, setEntityFilter] = useState('');
    const [draggingPostId, setDraggingPostId] = useState<string | null>(null);
    const [selectedPost, setSelectedPost] = useState<SocialPostRecord | null>(null);

    const range = useMemo(() => {
        if (mode === 'month') {
            const s = startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 });
            const e = endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 });
            return { from: s, to: e };
        }
        if (mode === 'week') {
            return {
                from: startOfWeek(cursor, { weekStartsOn: 1 }),
                to: endOfWeek(cursor, { weekStartsOn: 1 }),
            };
        }
        if (mode === 'day') {
            const s = new Date(cursor); s.setHours(0, 0, 0, 0);
            const e = new Date(cursor); e.setHours(23, 59, 59, 999);
            return { from: s, to: e };
        }
        return {
            from: startOfMonth(subMonths(cursor, 1)),
            to: endOfMonth(addMonths(cursor, 2)),
        };
    }, [mode, cursor]);

    const loadCalendar = useCallback(async () => {
        setLoading(true);
        try {
            const [entityType, entityId] = entityFilter ? entityFilter.split('::') : ['', ''];
            const res = await composerApi.getCalendar({
                from: range.from.toISOString(),
                to: range.to.toISOString(),
                platform: platformFilter || undefined,
                entityType: entityType || undefined,
                entityId: entityId || undefined,
            });
            setPosts(res.posts || []);
        } catch (err: any) {
            toast.error(err.message || 'Error al cargar el calendario editorial');
        } finally {
            setLoading(false);
        }
    }, [range.from, range.to, platformFilter, entityFilter]);

    useEffect(() => {
        loadCalendar();
    }, [loadCalendar]);

    const stepNav = (dir: -1 | 1) => {
        if (mode === 'month' || mode === 'list') setCursor(d => (dir === 1 ? addMonths(d, 1) : subMonths(d, 1)));
        else if (mode === 'week') setCursor(d => (dir === 1 ? addWeeks(d, 1) : subWeeks(d, 1)));
        else setCursor(d => (dir === 1 ? addDays(d, 1) : subDays(d, 1)));
    };

    const handleDropOnDay = async (targetDay: Date) => {
        if (!draggingPostId) return;
        const post = posts.find(p => p.id === draggingPostId);
        setDraggingPostId(null);
        if (!post) return;
        if (post.status === 'published') {
            toast.info('Una publicación ya publicada no se puede mover.');
            return;
        }
        const prevDate = postAnchorDate(post);
        const nextDate = new Date(targetDay);
        nextDate.setHours(prevDate.getHours() || 10, prevDate.getMinutes() || 0, 0, 0);
        if (nextDate.getTime() < Date.now() - 60_000) {
            toast.error('No se puede reprogramar a una fecha pasada.');
            return;
        }
        try {
            await composerApi.reschedulePost(post.id, {
                scheduledFor: nextDate.toISOString(),
                timezone: post.timezone || 'America/Bogota',
            });
            toast.success(`Reprogramada en el backend para el ${format(nextDate, "d 'de' MMM, HH:mm", { locale: es })}`);
            loadCalendar();
        } catch (err: any) {
            toast.error(err.message || 'No se pudo reprogramar');
        }
    };

    const handleQuickCancel = async (post: SocialPostRecord) => {
        try {
            await composerApi.cancelPost(post.id);
            toast.success('Publicación cancelada');
            setSelectedPost(null);
            loadCalendar();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    const handleQuickDuplicate = async (post: SocialPostRecord) => {
        try {
            const res = await composerApi.duplicatePost(post.id);
            toast.success('Duplicada como borrador');
            setSelectedPost(null);
            onDuplicatedPost(res.post);
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    const days = useMemo(() => {
        if (mode === 'month' || mode === 'week') {
            return eachDayOfInterval({ start: range.from, end: range.to });
        }
        return [cursor];
    }, [mode, range.from, range.to, cursor]);

    const makeDefaultDateIso = (d: Date) => {
        const next = new Date(d);
        next.setHours(10, 0, 0, 0);
        if (next.getTime() < Date.now() + 15 * 60_000) {
            return new Date(Date.now() + 60 * 60_000).toISOString();
        }
        return next.toISOString();
    };

    return (
        <div className="space-y-4">
            {/* Barra superior de navegación y filtros */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-2">
                    <button type="button" onClick={() => stepNav(-1)} className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50">
                        <ChevronLeft className="w-4 h-4 text-slate-700" />
                    </button>
                    <button type="button" onClick={() => setCursor(new Date())} className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
                        Hoy
                    </button>
                    <button type="button" onClick={() => stepNav(1)} className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50">
                        <ChevronRight className="w-4 h-4 text-slate-700" />
                    </button>
                    <h2 className="text-base font-black text-slate-900 capitalize ml-1">
                        {mode === 'day'
                            ? format(cursor, "EEEE d 'de' MMMM yyyy", { locale: es })
                            : format(cursor, 'MMMM yyyy', { locale: es })}
                    </h2>
                    {loading && <Loader2 className="w-4 h-4 animate-spin text-[#013388] ml-1" />}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {/* Selector de vista */}
                    <div className="inline-flex bg-slate-100 p-1 rounded-xl">
                        {([
                            { id: 'month', label: 'Mensual' },
                            { id: 'week',  label: 'Semanal' },
                            { id: 'day',   label: 'Diaria' },
                            { id: 'list',  label: 'Lista' },
                        ] as { id: CalendarMode; label: string }[]).map(v => (
                            <button
                                key={v.id}
                                type="button"
                                onClick={() => setMode(v.id)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                    mode === v.id ? 'bg-white text-[#013388] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                {v.label}
                            </button>
                        ))}
                    </div>

                    <select
                        value={platformFilter}
                        onChange={(e) => setPlatformFilter(e.target.value)}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white"
                    >
                        <option value="">Todas las redes</option>
                        <option value="facebook">Facebook</option>
                        <option value="instagram">Instagram</option>
                    </select>

                    <select
                        value={entityFilter}
                        onChange={(e) => setEntityFilter(e.target.value)}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white max-w-[210px]"
                    >
                        <option value="">Todos los proyectos/eventos</option>
                        {entities.map(ent => (
                            <option key={`${ent.entityType}::${ent.entityId}`} value={`${ent.entityType}::${ent.entityId}`}>
                                {ent.label}
                            </option>
                        ))}
                    </select>

                    <button
                        type="button"
                        onClick={() => onCreateForDate(makeDefaultDateIso(cursor))}
                        className="px-3.5 py-2 rounded-xl bg-[#013388] hover:bg-[#00286d] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
                    >
                        <Plus className="w-3.5 h-3.5" /> Nueva publicación
                    </button>
                </div>
            </div>

            <div className="text-[11px] text-slate-500 px-1 flex items-center gap-1.5">
                <GripHorizontal className="w-3.5 h-3.5" />
                <span>Arrastra cualquier publicación programada a otro día para reprogramarla directamente en el planificador backend.</span>
            </div>

            {/* Vista Lista */}
            {mode === 'list' ? (
                <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
                    {posts.length === 0 ? (
                        <div className="p-12 text-center text-sm text-slate-500">No hay publicaciones en este período.</div>
                    ) : posts.map(post => {
                        const dt = postAnchorDate(post);
                        const badge = STATUS_BADGES[post.status] || STATUS_BADGES.draft;
                        return (
                            <div key={post.id} className="p-4 flex flex-wrap items-center gap-4 hover:bg-slate-50/70">
                                <div className="w-28 shrink-0">
                                    <div className="text-xs font-bold text-slate-900">{format(dt, 'dd MMM yyyy', { locale: es })}</div>
                                    <div className="text-[11px] text-slate-500 flex items-center gap-1"><Clock className="w-3 h-3" /> {format(dt, 'HH:mm')}</div>
                                </div>
                                {post.media?.[0]?.url && (
                                    <img src={post.media[0].thumbUrl || post.media[0].url} alt="" className="w-11 h-11 rounded-lg object-cover border border-slate-200" />
                                )}
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm font-bold text-slate-900 truncate">{post.title || post.generalCopy.slice(0, 60)}</div>
                                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                                        <span>{FORMAT_META[post.format]?.label}</span>
                                        {post.entityLabel && (
                                            <span className="text-[#013388] font-medium flex items-center gap-1"><FolderKanban className="w-3 h-3" /> {post.entityLabel}</span>
                                        )}
                                    </div>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    {post.targets.map(t => (
                                        <span key={t.id || t.accountId} title={t.accountName || t.platform}>
                                            {t.platform === 'facebook' ? <Facebook className="w-4 h-4 text-[#1877F2]" /> : <Instagram className="w-4 h-4 text-pink-600" />}
                                        </span>
                                    ))}
                                </div>
                                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}>{badge.label}</span>
                                <button type="button" onClick={() => setSelectedPost(post)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-white">
                                    Gestionar
                                </button>
                            </div>
                        );
                    })}
                </div>
            ) : (
                /* Vistas Mensual / Semanal / Diaria */
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    {mode !== 'day' && (
                        <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
                            {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(day => (
                                <div key={day} className="py-2.5 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    {day}
                                </div>
                            ))}
                        </div>
                    )}
                    <div className={mode === 'day' ? 'grid grid-cols-1' : 'grid grid-cols-7'}>
                        {days.map(day => {
                            const dayPosts = posts.filter(p => isSameDay(postAnchorDate(p), day));
                            const muted = mode === 'month' && !isSameMonth(day, cursor);
                            return (
                                <div
                                    key={day.toISOString()}
                                    onDragOver={(e) => e.preventDefault()}
                                    onDrop={() => handleDropOnDay(day)}
                                    className={`border-b border-r border-slate-100 p-2 ${mode === 'month' ? 'min-h-[126px]' : 'min-h-[260px]'} ${muted ? 'bg-slate-50/60' : 'bg-white'}`}
                                >
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className={`text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center ${
                                            isToday(day) ? 'bg-[#013388] text-white' : (muted ? 'text-slate-400' : 'text-slate-700')
                                        }`}>
                                            {format(day, 'd')}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => onCreateForDate(makeDefaultDateIso(day))}
                                            className="p-1 rounded-md text-slate-400 hover:text-[#013388] hover:bg-blue-50"
                                            title="Crear publicación para este día"
                                        >
                                            <Plus className="w-3.5 h-3.5" />
                                        </button>
                                    </div>

                                    <div className="space-y-1.5">
                                        {dayPosts.map(post => {
                                            const dt = postAnchorDate(post);
                                            const badge = STATUS_BADGES[post.status] || STATUS_BADGES.draft;
                                            return (
                                                <div
                                                    key={post.id}
                                                    draggable={post.status !== 'published'}
                                                    onDragStart={() => setDraggingPostId(post.id)}
                                                    onClick={() => setSelectedPost(post)}
                                                    className="p-1.5 rounded-xl border border-slate-200 bg-slate-50/90 hover:border-[#013388]/50 hover:bg-blue-50/40 cursor-pointer transition-all space-y-1"
                                                >
                                                    <div className="flex items-center gap-1.5">
                                                        {post.media?.[0]?.url && (
                                                            <img src={post.media[0].thumbUrl || post.media[0].url} alt="" className="w-6 h-6 rounded object-cover shrink-0" />
                                                        )}
                                                        <div className="min-w-0 flex-1">
                                                            <div className="text-[11px] font-bold text-slate-900 truncate">{post.title || 'Publicación'}</div>
                                                            <div className="text-[10px] text-slate-500 flex items-center gap-1">
                                                                <span>{format(dt, 'HH:mm')}</span>
                                                                <span>·</span>
                                                                <span>{FORMAT_META[post.format]?.label}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center justify-between gap-1">
                                                        <div className="flex items-center gap-1">
                                                            {post.targets.slice(0, 3).map(t => (
                                                                <span key={t.id || t.accountId}>
                                                                    {t.platform === 'facebook'
                                                                        ? <Facebook className="w-3 h-3 text-[#1877F2]" />
                                                                        : <Instagram className="w-3 h-3 text-pink-600" />}
                                                                </span>
                                                            ))}
                                                        </div>
                                                        <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${badge.className}`}>
                                                            {badge.label}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Modal rápido al hacer clic en un ítem del calendario */}
            {selectedPost && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setSelectedPost(null)}>
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4" onClick={e => e.stopPropagation()}>
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <div className="text-xs font-bold text-[#013388] uppercase">{FORMAT_META[selectedPost.format]?.label}</div>
                                <h3 className="text-base font-bold text-slate-900">{selectedPost.title}</h3>
                                <div className="text-xs text-slate-500 mt-0.5">
                                    {format(postAnchorDate(selectedPost), "EEEE d 'de' MMMM, HH:mm", { locale: es })} ({selectedPost.timezone})
                                </div>
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${(STATUS_BADGES[selectedPost.status] || STATUS_BADGES.draft).className}`}>
                                {(STATUS_BADGES[selectedPost.status] || STATUS_BADGES.draft).label}
                            </span>
                        </div>
                        <p className="text-xs text-slate-700 whitespace-pre-wrap line-clamp-4">{selectedPost.generalCopy}</p>
                        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                            {selectedPost.status !== 'published' && (
                                <button
                                    type="button"
                                    onClick={() => { onEditPost(selectedPost); setSelectedPost(null); }}
                                    className="px-3 py-2 rounded-xl bg-[#013388] text-white text-xs font-bold flex items-center gap-1.5"
                                >
                                    <Edit3 className="w-3.5 h-3.5" /> Editar / Reprogramar
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => handleQuickDuplicate(selectedPost)}
                                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5"
                            >
                                <Copy className="w-3.5 h-3.5" /> Duplicar
                            </button>
                            {['scheduled', 'overdue_paused'].includes(selectedPost.status) && (
                                <button
                                    type="button"
                                    onClick={() => handleQuickCancel(selectedPost)}
                                    className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold flex items-center gap-1.5"
                                >
                                    <XCircle className="w-3.5 h-3.5" /> Cancelar
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default EditorialCalendar;
