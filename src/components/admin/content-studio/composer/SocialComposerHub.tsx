import React, { useState, useEffect, useCallback } from 'react';
import {
    PenSquare,
    FileText,
    CalendarClock,
    CheckCircle2,
    History,
    Bell,
    CheckCheck,
    AlertTriangle,
    Info,
} from 'lucide-react';
import { useClub } from '../../../../contexts/ClubContext';
import { composerApi } from './composerApi';
import PostComposer from './PostComposer';
import PublicationsListView from './PublicationsListView';
import type {
    AssociableEntity,
    ComposerAccount,
    ComposerPrefill,
    SocialPostRecord,
    StudioNotification,
} from './types';

export type PublicationsSubView = 'compose' | 'drafts' | 'scheduled' | 'published' | 'history';

interface SocialComposerHubProps {
    prefill?: ComposerPrefill | null;
    initialSubView?: PublicationsSubView;
    editingPostExternal?: SocialPostRecord | null;
    onClearExternalEdit?: () => void;
    onGoToAccounts?: () => void;
}

export const SocialComposerHub: React.FC<SocialComposerHubProps> = ({
    prefill,
    initialSubView = 'compose',
    editingPostExternal,
    onClearExternalEdit,
    onGoToAccounts,
}) => {
    const { club } = useClub();
    const [subView, setSubView] = useState<PublicationsSubView>(initialSubView);
    const [accounts, setAccounts] = useState<ComposerAccount[]>([]);
    const [entities, setEntities] = useState<AssociableEntity[]>([]);
    const [canPublish, setCanPublish] = useState(true);
    const [posts, setPosts] = useState<SocialPostRecord[]>([]);
    const [counts, setCounts] = useState({ drafts: 0, scheduled: 0, published: 0, errors: 0, total: 0 });
    const [loadingPosts, setLoadingPosts] = useState(false);
    const [editingPost, setEditingPost] = useState<SocialPostRecord | null>(null);

    // Notificaciones internas del Estudio
    const [notifications, setNotifications] = useState<StudioNotification[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [notifOpen, setNotifOpen] = useState(false);

    // Cuando llega un prefill desde cualquier generador, abrir inmediatamente Componer
    useEffect(() => {
        if (prefill) {
            setEditingPost(null);
            setSubView('compose');
        }
    }, [prefill]);

    useEffect(() => {
        if (editingPostExternal) {
            setEditingPost(editingPostExternal);
            setSubView('compose');
        }
    }, [editingPostExternal]);

    const loadContext = useCallback(async () => {
        try {
            const [cap, acc, ent, notif] = await Promise.all([
                composerApi.getCapabilities().catch(() => null),
                composerApi.getAccounts(club?.id).catch(() => ({ accounts: [] })),
                composerApi.getEntities().catch(() => ({ entities: [] })),
                composerApi.getNotifications().catch(() => ({ notifications: [], unreadCount: 0 })),
            ]);
            if (cap?.permissions) setCanPublish(cap.permissions.canPublish !== false);
            setAccounts(acc.accounts || []);
            setEntities(ent.entities || []);
            setNotifications(notif.notifications || []);
            setUnreadCount(notif.unreadCount || 0);
        } catch {
            /* degradación suave */
        }
    }, [club?.id]);

    const loadPosts = useCallback(async () => {
        if (subView === 'compose') {
            // Igual cargamos contadores en segundo plano
            composerApi.listPosts({ clubId: club?.id }).then(res => setCounts(res.counts)).catch(() => {});
            return;
        }
        setLoadingPosts(true);
        try {
            const res = await composerApi.listPosts({ view: subView, clubId: club?.id });
            setPosts(res.posts || []);
            setCounts(res.counts);
        } catch {
            setPosts([]);
        } finally {
            setLoadingPosts(false);
        }
    }, [subView, club?.id]);

    useEffect(() => {
        loadContext();
    }, [loadContext]);

    useEffect(() => {
        loadPosts();
    }, [loadPosts]);

    const handleMarkRead = async (id: string) => {
        await composerApi.markNotificationRead(id).catch(() => {});
        const n = await composerApi.getNotifications().catch(() => null);
        if (n) {
            setNotifications(n.notifications || []);
            setUnreadCount(n.unreadCount || 0);
        }
    };

    const SUB_TABS: { id: PublicationsSubView; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = [
        { id: 'compose',   label: 'Componer',    icon: PenSquare },
        { id: 'drafts',    label: 'Borradores',  icon: FileText,      count: counts.drafts },
        { id: 'scheduled', label: 'Programadas', icon: CalendarClock, count: counts.scheduled },
        { id: 'published', label: 'Publicadas',  icon: CheckCircle2,  count: counts.published },
        { id: 'history',   label: 'Historial',   icon: History,       count: counts.total },
    ];

    return (
        <div className="space-y-5">
            {/* Sub-navegación de Publicaciones + Campana de notificaciones */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-2 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
                <div className="flex items-center gap-1 overflow-x-auto">
                    {SUB_TABS.map(t => {
                        const Icon = t.icon;
                        const active = subView === t.id;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setSubView(t.id)}
                                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap transition-all ${
                                    active
                                        ? 'bg-[#013388] text-white shadow-sm'
                                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                }`}
                            >
                                <Icon className="w-3.5 h-3.5" />
                                <span>{t.label}</span>
                                {typeof t.count === 'number' && t.count > 0 && (
                                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                        active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                                    }`}>
                                        {t.count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                {/* Notificaciones internas del Estudio */}
                <div className="relative">
                    <button
                        type="button"
                        onClick={() => setNotifOpen(o => !o)}
                        className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5"
                    >
                        <Bell className="w-4 h-4 text-[#013388]" />
                        <span className="hidden sm:inline">Alertas</span>
                        {unreadCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                                {unreadCount}
                            </span>
                        )}
                    </button>

                    {notifOpen && (
                        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-2xl z-40 overflow-hidden">
                            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                                <span className="text-xs font-bold text-slate-800">Notificaciones de publicaciones</span>
                                {unreadCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => handleMarkRead('all')}
                                        className="text-[11px] font-bold text-[#013388] hover:underline flex items-center gap-1"
                                    >
                                        <CheckCheck className="w-3.5 h-3.5" /> Marcar leídas
                                    </button>
                                )}
                            </div>
                            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                                {notifications.length === 0 ? (
                                    <div className="p-6 text-center text-xs text-slate-500">Sin notificaciones recientes.</div>
                                ) : notifications.map(n => (
                                    <div
                                        key={n.id}
                                        onClick={() => {
                                            handleMarkRead(n.id);
                                            if (n.postId) setSubView('history');
                                            setNotifOpen(false);
                                        }}
                                        className={`p-3 cursor-pointer hover:bg-slate-50 flex items-start gap-2.5 text-xs ${n.isRead ? 'opacity-70' : 'bg-blue-50/30'}`}
                                    >
                                        {n.severity === 'error' || n.severity === 'warning'
                                            ? <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                                            : <Info className="w-4 h-4 text-[#013388] shrink-0 mt-0.5" />}
                                        <div className="min-w-0 flex-1">
                                            <div className="font-bold text-slate-800">{n.title}</div>
                                            <div className="text-[11px] text-slate-600 mt-0.5">{n.message}</div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Contenido de la sub-vista */}
            {subView === 'compose' ? (
                <PostComposer
                    accounts={accounts}
                    entities={entities}
                    editingPost={editingPost}
                    prefill={prefill}
                    canPublish={canPublish}
                    onSaved={() => {
                        loadContext();
                        composerApi.listPosts({ clubId: club?.id }).then(res => setCounts(res.counts)).catch(() => {});
                    }}
                    onClearEdit={() => {
                        setEditingPost(null);
                        onClearExternalEdit?.();
                    }}
                    onGoToAccounts={onGoToAccounts}
                />
            ) : (
                <PublicationsListView
                    view={subView}
                    posts={posts}
                    loading={loadingPosts}
                    onRefresh={loadPosts}
                    onEdit={(post) => {
                        setEditingPost(post);
                        setSubView('compose');
                    }}
                    onDuplicateLoaded={(newDraft) => {
                        setEditingPost(newDraft);
                        setSubView('compose');
                    }}
                />
            )}
        </div>
    );
};

export default SocialComposerHub;
