import React, { useEffect, useState, useCallback } from 'react';
import AdminLayout from '../../components/admin/AdminLayout';
import {
    Video,
    Layers,
    Share2,
    Clock,
    Sparkles,
    Image as ImageIcon,
    Flag,
    Clapperboard,
    Palette,
    Megaphone,
    Sliders,
    Film,
    HeartHandshake,
    PartyPopper,
    Send,
    Calendar,
    BarChart3,
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import VideoCreator, { type ReelPrefill } from '../../components/admin/content-studio/VideoCreator';
import VideoEditorHub from '../../components/admin/video-editor/VideoEditorHub';
import UnifiedContentLibrary from '../../components/admin/content-studio/UnifiedContentLibrary';
import AccountManager from '../../components/admin/content-studio/AccountManager';
import ContentQueue from '../../components/admin/content-studio/ContentQueue';
import PostGenerator from '../../components/admin/content-studio/PostGenerator';
import type { PostPrefill } from '../../components/admin/content-studio/PostGenerator';
import CampaignPostPanel from '../../components/admin/content-studio/CampaignPostPanel';
import BannerTemplateManager from '../../components/admin/content-studio/BannerTemplateManager';
import OutroGenerator from '../../components/admin/content-studio/OutroGenerator';
import DesignStudio from '../../components/admin/design-studio/DesignStudio';
import DistributionPanel, { type DistributionPrefill } from '../../components/admin/content-studio/DistributionPanel';
import ShareModal from '../../components/admin/social/ShareModal';
import SocialComposerHub from '../../components/admin/content-studio/composer/SocialComposerHub';
import EditorialCalendar from '../../components/admin/content-studio/composer/EditorialCalendar';
import { composerApi } from '../../components/admin/content-studio/composer/composerApi';
import type { AssociableEntity, ComposerPrefill, SocialPostRecord } from '../../components/admin/content-studio/composer/types';
import { useAuth } from '../../hooks/useAuth';
import { isPlatformSuperAdmin, isOnPlatformDomain } from '../../lib/platformAdmin';
import { useClub } from '../../contexts/ClubContext';
import { studioTabVisible } from '../../lib/contentStudioTabs';
import { AnniversaryTool } from '../AniversarioIA';
import RotaryEnAccionAdmin from './RotaryEnAccionAdmin';
import { useContentStudioFeatures } from '../../lib/contentStudioFeatures';
import ContentStudioToolsConfigModal from '../../components/admin/content-studio/ContentStudioToolsConfigModal';

const ContentStudio: React.FC = () => {
    // v4.1419.0 — La pestaña principal por defecto es «Publicaciones» (Compositor Integral).
    const [tab, setTab] = useState('publications');

    // Prefill hacia el Compositor Integral desde cualquier generador o desde el Calendario Editorial
    const [composerPrefill, setComposerPrefill] = useState<ComposerPrefill | null>(null);
    const [composerEditingPost, setComposerEditingPost] = useState<SocialPostRecord | null>(null);
    const [calendarEntities, setCalendarEntities] = useState<AssociableEntity[]>([]);

    const openInComposer = useCallback((prefill: ComposerPrefill) => {
        setComposerEditingPost(null);
        setComposerPrefill({ ...prefill, nonce: Date.now() });
        setTab('publications');
    }, []);

    const [reelPrefill, setReelPrefill] = useState<ReelPrefill | null>(null);
    const [openReel, setOpenReel] = useState<{ id: string; nonce: number } | null>(null);
    const [postPrefill, setPostPrefill] = useState<PostPrefill | null>(null);
    const [initialReelId, setInitialReelId] = useState<string | null>(null);
    const [videoReportId, setVideoReportId] = useState<string | null>(null);
    const [distributionPrefill, setDistributionPrefill] = useState<DistributionPrefill | null>(null);
    const [reelAPublicar, setReelAPublicar] = useState<{ id: string; title: string; videoUrl: string } | null>(null);

    useEffect(() => {
        const p = new URLSearchParams(window.location.search);
        if (p.get('mediaUrl')) {
            const k = p.get('kind');
            setDistributionPrefill({
                mediaUrl: p.get('mediaUrl') || '',
                kind: k === 'video' || k === 'image' ? k : 'video',
            });
        }
        if (p.get('tab')) setTab(p.get('tab') as string);
        if (p.get('reel')) setInitialReelId(p.get('reel'));
        const reportParam = p.get('report') || p.get('reportId');
        if (reportParam) {
            setVideoReportId(reportParam);
            setTab('create');
        }
        const campaignId = p.get('ways');
        if (campaignId) {
            setPostPrefill({
                campaignId,
                imageUrl: p.get('image') || '',
                mediaId: p.get('mediaId') || '',
                submissionId: p.get('submission') || '',
            });
            setTab('post');
        }
        if (!campaignId && !p.get('tab') && !p.get('reel') && !p.get('mediaUrl') && !reportParam) return;
        window.history.replaceState({}, '', window.location.pathname);
    }, []);

    useEffect(() => {
        if (tab !== 'calendar') return;
        composerApi.getEntities().then(res => setCalendarEntities(res.entities || [])).catch(() => {});
    }, [tab]);

    const { user } = useAuth();
    const conPlantillas = isPlatformSuperAdmin(user) && isOnPlatformDomain();
    const { club } = useClub();
    const ver = (id: string) => studioTabVisible(id, club?.type);

    const { features, isTabEnabled, isGlobalAdmin: isFeatGlobalAdmin, refetch: refetchFeatures } = useContentStudioFeatures(club?.id);
    const isPlatformAdmin = isPlatformSuperAdmin(user);
    const isSuperOrGlobal = isPlatformAdmin || isFeatGlobalAdmin || user?.role === 'administrator';
    const [toolsModalOpen, setToolsModalOpen] = useState(false);

    const isTabAllowed = (tabId: string): boolean => {
        if (isSuperOrGlobal) return true;
        if (tabId === 'publications' || tabId === 'calendar') return true;
        if (tabId === 'infographics') return isTabEnabled('post') && ver('post');
        if (tabId === 'editor') return isSuperOrGlobal || isTabEnabled('editor');
        if (tabId === 'rotary_in_action') return isSuperOrGlobal || isTabEnabled('rotary_in_action');
        if (tabId === 'anniversaries') return ver('anniversaries');
        if (tabId === 'plantillas') return conPlantillas;
        return isTabEnabled(tabId) && ver(tabId);
    };

    const ALL_MANAGED_TABS = [
        'publications',
        'post',
        'create',
        'infographics',
        'library',
        'calendar',
        'rotary_in_action',
        'accounts',
        'editor',
        'outros',
        'anniversaries',
        'plantillas',
        'pendones',
        'distribution',
        'queue',
    ];

    useEffect(() => {
        if (!isSuperOrGlobal && !isTabAllowed(tab)) {
            const firstAvailable = ALL_MANAGED_TABS.find(t => isTabAllowed(t));
            if (firstAvailable) {
                setTab(firstAvailable);
            }
        }
    }, [tab, features, isSuperOrGlobal]);

    return (
        <AdminLayout>
            <div className="flex flex-col gap-6">
                {/* Header institucional */}
                <div className="flex flex-wrap justify-between items-end gap-4">
                    <div>
                        <div className="flex items-center gap-3 mb-1.5">
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#013388] to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-900/20">
                                <Video className="w-5 h-5 text-white" />
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight">
                                Estudio de Contenido <span className="text-[#013388]">IA</span>
                            </h1>
                        </div>
                        <p className="text-sm text-gray-500 font-medium">
                            Centro integral de comunicaciones e imagen pública: crea, programa, publica y mide tus redes sociales en un solo lugar.
                        </p>
                    </div>

                    <div className="flex gap-3">
                        {isSuperOrGlobal && (
                            <button
                                onClick={() => setToolsModalOpen(true)}
                                className="flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-indigo-50/50 border border-indigo-200 text-indigo-700 hover:text-indigo-800 rounded-xl font-bold text-xs uppercase tracking-wider transition-all shadow-sm shadow-indigo-100"
                                title="Configuración de Herramientas de Estudio de Contenido por Sitio"
                            >
                                <Sliders className="w-4 h-4 text-indigo-600" />
                                <span>Herramientas por Sitio</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Navegación principal reorganizada en las 8 secciones + herramientas complementarias */}
                <Tabs value={tab} onValueChange={setTab} className="w-full">
                    <TabsList className="bg-gray-100/80 p-1.5 rounded-2xl mb-6 border border-gray-200/80 overflow-x-auto flex-nowrap scrollbar-hide justify-start w-full h-auto">
                        {isTabAllowed('publications') && (
                            <TabsTrigger value="publications" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-[#013388] font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Send className="w-4 h-4" />
                                Publicaciones
                            </TabsTrigger>
                        )}
                        {isTabAllowed('post') && (
                            <TabsTrigger value="post" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-[#013388] font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <ImageIcon className="w-4 h-4" />
                                Generador de Contenido IA
                            </TabsTrigger>
                        )}
                        {isTabAllowed('create') && (
                            <TabsTrigger value="create" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-[#013388] font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Sparkles className="w-4 h-4" />
                                Reel y Video IA
                            </TabsTrigger>
                        )}
                        {isTabAllowed('infographics') && (
                            <TabsTrigger value="infographics" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-[#013388] font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <BarChart3 className="w-4 h-4" />
                                Infografías
                            </TabsTrigger>
                        )}
                        {isTabAllowed('library') && (
                            <TabsTrigger value="library" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-[#013388] font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Layers className="w-4 h-4" />
                                Biblioteca
                            </TabsTrigger>
                        )}
                        {isTabAllowed('calendar') && (
                            <TabsTrigger value="calendar" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-[#013388] font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Calendar className="w-4 h-4" />
                                Calendario Editorial
                            </TabsTrigger>
                        )}
                        {isTabAllowed('rotary_in_action') && (
                            <TabsTrigger value="rotary_in_action" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-[#013388] font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <HeartHandshake className="w-4 h-4 text-rose-500" />
                                Rotary en Acción
                            </TabsTrigger>
                        )}
                        {isTabAllowed('accounts') && (
                            <TabsTrigger value="accounts" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-[#013388] font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Share2 className="w-4 h-4" />
                                Cuentas Sociales
                            </TabsTrigger>
                        )}

                        {/* Herramientas complementarias preservadas sin regresiones */}
                        {isTabAllowed('editor') && (
                            <TabsTrigger value="editor" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-indigo-600 font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Film className="w-4 h-4 text-indigo-600" />
                                Editor de Video
                            </TabsTrigger>
                        )}
                        {isTabAllowed('outros') && (
                            <TabsTrigger value="outros" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-indigo-600 font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Clapperboard className="w-4 h-4" />
                                <span data-no-translate>Outro IA</span>
                            </TabsTrigger>
                        )}
                        {ver('anniversaries') && (
                            <TabsTrigger value="anniversaries" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-indigo-600 font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <PartyPopper className="w-4 h-4" />
                                Aniversarios IA
                            </TabsTrigger>
                        )}
                        {conPlantillas && (
                            <TabsTrigger value="plantillas" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-indigo-600 font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Palette className="w-4 h-4" />
                                Plantillas IA
                            </TabsTrigger>
                        )}
                        {isTabAllowed('pendones') && (
                            <TabsTrigger value="pendones" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-indigo-600 font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Flag className="w-4 h-4" />
                                Pendones
                            </TabsTrigger>
                        )}
                        {isTabAllowed('distribution') && (
                            <TabsTrigger value="distribution" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-indigo-600 font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Megaphone className="w-4 h-4" />
                                Distribución
                            </TabsTrigger>
                        )}
                        {isTabAllowed('queue') && (
                            <TabsTrigger value="queue" className="rounded-xl px-4 py-2.5 data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-indigo-600 font-bold transition-all flex items-center gap-2 whitespace-nowrap text-xs sm:text-sm">
                                <Clock className="w-4 h-4" />
                                Cola de Envío
                            </TabsTrigger>
                        )}
                    </TabsList>

                    {/* 1. PUBLICACIONES (Compositor, Borradores, Programadas, Publicadas, Historial) */}
                    {isTabAllowed('publications') && (
                        <TabsContent value="publications" className="mt-0 focus-visible:outline-none">
                            <SocialComposerHub
                                prefill={composerPrefill}
                                editingPostExternal={composerEditingPost}
                                onClearExternalEdit={() => setComposerEditingPost(null)}
                                onGoToAccounts={() => setTab('accounts')}
                            />
                        </TabsContent>
                    )}

                    {/* 2. GENERADOR DE CONTENIDO IA */}
                    {isTabAllowed('post') && (
                        <TabsContent value="post" className="mt-0 focus-visible:outline-none">
                            <PostGenerator prefill={postPrefill} onCreatePublication={openInComposer} />
                        </TabsContent>
                    )}

                    {/* 3. REEL Y VIDEO IA */}
                    {isTabAllowed('create') && (
                        <TabsContent value="create" className="mt-0 focus-visible:outline-none">
                            <VideoCreator
                                prefill={reelPrefill}
                                initialReportId={videoReportId}
                                openReel={openReel}
                                onCreatePublication={openInComposer}
                            />
                        </TabsContent>
                    )}

                    {/* 4. INFOGRAFÍAS */}
                    {isTabAllowed('infographics') && (
                        <TabsContent value="infographics" className="mt-0 focus-visible:outline-none">
                            <CampaignPostPanel onCreatePublication={openInComposer} />
                        </TabsContent>
                    )}

                    {/* 5. BIBLIOTECA */}
                    {isTabAllowed('library') && (
                        <TabsContent value="library" className="mt-0 focus-visible:outline-none">
                            <UnifiedContentLibrary
                                features={features}
                                isSuperOrGlobal={isSuperOrGlobal}
                                initialReelId={initialReelId || undefined}
                                onCreatePublication={openInComposer}
                                onReusePost={(pub) => {
                                    setPostPrefill({
                                        imageUrl: pub.imageUrl || pub.imageUrlInstagram || pub.imageUrlLandscape || '',
                                        mediaId: pub.sourceImageId || 'uploaded',
                                    });
                                    setTab('post');
                                }}
                                onEditVideoReport={(reportId) => {
                                    setVideoReportId(reportId);
                                    setTab('create');
                                }}
                                onPublishVideo={(item) => {
                                    openInComposer({
                                        title: item.title || 'Video',
                                        format: 'video',
                                        media: [{
                                            url: item.videoUrl,
                                            originalUrl: item.videoUrl,
                                            filename: `${item.title || 'video'}.mp4`,
                                            mediaType: 'video',
                                            sourceType: 'library',
                                            sourceLabel: 'Videoteca',
                                        }],
                                        sourceOrigin: { from: 'library', sourceId: item.id },
                                    });
                                }}
                                onDuplicateReel={(p) => {
                                    setReelPrefill(p as ReelPrefill);
                                    setTab('create');
                                }}
                                onOpenReelInCreator={(id) => {
                                    setOpenReel({ id, nonce: Date.now() });
                                    setTab('create');
                                }}
                                onPublishReel={(item) => {
                                    openInComposer({
                                        title: item.title || 'Reel IA',
                                        format: 'reel',
                                        media: [{
                                            url: item.videoUrl,
                                            originalUrl: item.videoUrl,
                                            filename: `${item.title || 'reel'}.mp4`,
                                            mediaType: 'video',
                                            width: 1080,
                                            height: 1920,
                                            aspectRatio: 9 / 16,
                                            sourceType: 'reels',
                                            sourceLabel: 'Reel IA',
                                        }],
                                        sourceOrigin: { from: 'library', sourceId: item.id },
                                    });
                                }}
                            />
                        </TabsContent>
                    )}

                    {/* 6. CALENDARIO EDITORIAL */}
                    {isTabAllowed('calendar') && (
                        <TabsContent value="calendar" className="mt-0 focus-visible:outline-none">
                            <EditorialCalendar
                                entities={calendarEntities}
                                onCreateForDate={(isoDate) => {
                                    openInComposer({
                                        scheduledFor: isoDate,
                                        sourceOrigin: { from: 'calendar' },
                                    });
                                }}
                                onEditPost={(post) => {
                                    setComposerPrefill(null);
                                    setComposerEditingPost(post);
                                    setTab('publications');
                                }}
                                onDuplicatedPost={(draft) => {
                                    setComposerPrefill(null);
                                    setComposerEditingPost(draft);
                                    setTab('publications');
                                }}
                            />
                        </TabsContent>
                    )}

                    {/* 7. ROTARY EN ACCIÓN */}
                    {isTabAllowed('rotary_in_action') && (
                        <TabsContent value="rotary_in_action" className="mt-0 focus-visible:outline-none">
                            <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100">
                                    <div className="text-xs text-gray-600 font-medium">
                                        Convierte historias y aportes verificados de Rotary en Acción en publicaciones programadas.
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => openInComposer({
                                            title: 'Rotary en Acción',
                                            format: 'image',
                                            sourceOrigin: { from: 'rotary_in_action' },
                                        })}
                                        className="px-3.5 py-2 rounded-xl bg-[#013388] hover:bg-[#00286d] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
                                    >
                                        <Send className="w-3.5 h-3.5" /> Crear publicación
                                    </button>
                                </div>
                                <RotaryEnAccionAdmin embedded={true} />
                            </div>
                        </TabsContent>
                    )}

                    {/* 8. CUENTAS SOCIALES */}
                    {isTabAllowed('accounts') && (
                        <TabsContent value="accounts" className="mt-0 focus-visible:outline-none">
                            <AccountManager />
                        </TabsContent>
                    )}

                    {/* Herramientas complementarias preservadas */}
                    {isTabAllowed('editor') && (
                        <TabsContent value="editor" className="mt-0 focus-visible:outline-none">
                            <VideoEditorHub clubId={club?.id} />
                        </TabsContent>
                    )}
                    {isTabAllowed('outros') && (
                        <TabsContent value="outros" className="mt-0 focus-visible:outline-none">
                            <OutroGenerator />
                        </TabsContent>
                    )}
                    {ver('anniversaries') && (
                        <TabsContent value="anniversaries" className="mt-0 focus-visible:outline-none">
                            <AnniversaryTool embedded />
                        </TabsContent>
                    )}
                    {conPlantillas && (
                        <TabsContent value="plantillas" className="mt-0 focus-visible:outline-none">
                            <DesignStudio />
                        </TabsContent>
                    )}
                    {isTabAllowed('pendones') && (
                        <TabsContent value="pendones" className="mt-0 focus-visible:outline-none">
                            <BannerTemplateManager />
                        </TabsContent>
                    )}
                    {isTabAllowed('distribution') && (
                        <TabsContent value="distribution" className="mt-0 focus-visible:outline-none">
                            <DistributionPanel prefill={distributionPrefill} />
                        </TabsContent>
                    )}
                    {isTabAllowed('queue') && (
                        <TabsContent value="queue" className="mt-0 focus-visible:outline-none">
                            <ContentQueue />
                        </TabsContent>
                    )}
                </Tabs>

                {reelAPublicar && (
                    <ShareModal
                        entityType="reel"
                        entityId={reelAPublicar.id}
                        fallbackTitle={reelAPublicar.title}
                        onClose={() => setReelAPublicar(null)}
                        onGroups={ver('distribution') ? () => {
                            setDistributionPrefill({ kind: 'video', mediaUrl: reelAPublicar.videoUrl });
                            setReelAPublicar(null);
                            setTab('distribution');
                        } : undefined}
                    />
                )}

                {toolsModalOpen && (
                    <ContentStudioToolsConfigModal
                        isOpen={toolsModalOpen}
                        onClose={() => setToolsModalOpen(false)}
                        initialClubId="global"
                        onSaved={() => {
                            refetchFeatures();
                        }}
                    />
                )}
            </div>
        </AdminLayout>
    );
};

export default ContentStudio;
