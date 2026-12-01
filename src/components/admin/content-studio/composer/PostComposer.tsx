import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
    Image as ImageIcon,
    Images,
    Video,
    Clapperboard,
    Smartphone,
    Type,
    Link2,
    Upload,
    Library,
    Sparkles,
    Copy,
    Check,
    Trash2,
    GripVertical,
    RefreshCw,
    Wand2,
    Languages,
    SpellCheck,
    History,
    Facebook,
    Instagram,
    Send,
    Calendar,
    Clock,
    Save,
    AlertTriangle,
    CheckCircle2,
    ShieldAlert,
    FolderKanban,
    Loader2,
    SlidersHorizontal,
    Eye,
    Edit3,
    ExternalLink,
    Smile,
    Hash,
    AtSign,
} from 'lucide-react';
import { toast } from 'sonner';
import {
    FORMAT_META,
    FORMAT_ORDER,
    PLATFORM_CAPABILITIES,
    EDITORIAL_COPY_RANGES,
    COMMON_TIMEZONES,
    STATUS_BADGES,
    countHashtags,
    formatBytes,
    formatDuration,
    formatRatioLabel,
    type SocialFormat,
    type SocialPlatform,
} from '../../../../lib/socialComposerSpec';
import { uploadMediaFiles, IMAGE_ACCEPT, VIDEO_ACCEPT } from '../../../../lib/mediaUpload';
import { useClub } from '../../../../contexts/ClubContext';
import { composerApi } from './composerApi';
import SocialPreview from './SocialPreview';
import AiCopyAssistantModal from './AiCopyAssistantModal';
import UnifiedMediaSelectorModal from './UnifiedMediaSelectorModal';
import type {
    AssociableEntity,
    ComposerAccount,
    ComposerMediaItem,
    ComposerPrefill,
    SocialPostRecord,
} from './types';

interface PostComposerProps {
    accounts: ComposerAccount[];
    entities: AssociableEntity[];
    editingPost?: SocialPostRecord | null;
    prefill?: ComposerPrefill | null;
    canPublish?: boolean;
    onSaved: (post: SocialPostRecord) => void;
    onClearEdit?: () => void;
    onGoToAccounts?: () => void;
}

const FORMAT_ICONS: Record<SocialFormat, React.ComponentType<{ className?: string }>> = {
    image: ImageIcon,
    carousel: Images,
    video: Video,
    reel: Clapperboard,
    story: Smartphone,
    text: Type,
    link: Link2,
};

const QUICK_EMOJIS = ['💙', '⚙️', '🤝', '🌍', '✨', '🏃‍♂️', '🎉', '📅', '📍', '🙌', '🚀', '❤️'];

const readFileMetadata = (file: File): Promise<{ width?: number; height?: number; durationSec?: number }> =>
    new Promise((resolve) => {
        const objUrl = URL.createObjectURL(file);
        if (file.type.startsWith('video/')) {
            const vid = document.createElement('video');
            vid.preload = 'metadata';
            vid.onloadedmetadata = () => {
                resolve({
                    width: vid.videoWidth || undefined,
                    height: vid.videoHeight || undefined,
                    durationSec: Number.isFinite(vid.duration) ? Math.round(vid.duration) : undefined,
                });
                URL.revokeObjectURL(objUrl);
            };
            vid.onerror = () => { URL.revokeObjectURL(objUrl); resolve({}); };
            vid.src = objUrl;
        } else if (file.type.startsWith('image/')) {
            const img = new Image();
            img.onload = () => {
                resolve({ width: img.naturalWidth || undefined, height: img.naturalHeight || undefined });
                URL.revokeObjectURL(objUrl);
            };
            img.onerror = () => { URL.revokeObjectURL(objUrl); resolve({}); };
            img.src = objUrl;
        } else {
            URL.revokeObjectURL(objUrl);
            resolve({});
        }
    });

const toLocalDatetimeInput = (iso?: string | null): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const PostComposer: React.FC<PostComposerProps> = ({
    accounts,
    entities,
    editingPost,
    prefill,
    canPublish = true,
    onSaved,
    onClearEdit,
    onGoToAccounts,
}) => {
    const { club } = useClub();
    const [postId, setPostId] = useState<string | null>(null);
    const [title, setTitle] = useState('');
    const [format, setFormat] = useState<SocialFormat>('image');
    const [media, setMedia] = useState<ComposerMediaItem[]>([]);
    const [generalCopy, setGeneralCopy] = useState('');
    const [linkUrl, setLinkUrl] = useState('');
    const [customizeByPlatform, setCustomizeByPlatform] = useState(false);
    const [fbCopy, setFbCopy] = useState('');
    const [igCopy, setIgCopy] = useState('');
    const [fbLinkUrl, setFbLinkUrl] = useState('');
    const [igCoverUrl, setIgCoverUrl] = useState('');
    const [copyHistory, setCopyHistory] = useState<{ text: string; savedAt: string; source: string }[]>([]);
    const [showHistory, setShowHistory] = useState(false);

    // Selección explícita de cuentas (NUNCA seleccionar todas automáticamente)
    const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);

    // Asociación institucional opcional
    const [entityKey, setEntityKey] = useState('');

    // Programación persistente
    const [publishMode, setPublishMode] = useState<'immediate' | 'scheduled'>('immediate');
    const [scheduledLocal, setScheduledLocal] = useState('');
    const [timezone, setTimezone] = useState('America/Bogota');
    const [perAccountScheduleEnabled, setPerAccountScheduleEnabled] = useState(false);
    const [perAccountLocal, setPerAccountLocal] = useState<Record<string, string>>({});
    const [overduePolicy, setOverduePolicy] = useState<'pause' | 'publish'>('pause');
    const [useNativeMeta, setUseNativeMeta] = useState(false);

    // UI states
    const [previewPlatform, setPreviewPlatform] = useState<SocialPlatform>('facebook');
    const [mobilePanel, setMobilePanel] = useState<'compose' | 'preview'>('compose');
    const [aiModalOpen, setAiModalOpen] = useState(false);
    const [mediaModalOpen, setMediaModalOpen] = useState(false);
    const [replaceIndex, setReplaceIndex] = useState<number | null>(null);
    const [coverPickerOpen, setCoverPickerOpen] = useState(false);
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const [dragOver, setDragOver] = useState(false);
    const [dragIndex, setDragIndex] = useState<number | null>(null);
    const [uploading, setUploading] = useState(false);
    const [transforming, setTransforming] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [confirmModalOpen, setConfirmModalOpen] = useState(false);
    const [lastSavedPost, setLastSavedPost] = useState<SocialPostRecord | null>(null);
    const [aiMeta, setAiMeta] = useState<Record<string, unknown> | null>(null);
    const [sourceOrigin, setSourceOrigin] = useState<Record<string, unknown> | null>(null);

    const fileInputRef = useRef<HTMLInputElement | null>(null);

    // Cargar post en edición
    useEffect(() => {
        if (!editingPost) return;
        setPostId(editingPost.id);
        setTitle(editingPost.title || '');
        setFormat(editingPost.format || 'image');
        setMedia(editingPost.media || []);
        setGeneralCopy(editingPost.generalCopy || '');
        setLinkUrl(editingPost.linkUrl || '');
        setCustomizeByPlatform(!!editingPost.customizeByPlatform);
        const fbT = editingPost.targets?.find(t => t.platform === 'facebook');
        const igT = editingPost.targets?.find(t => t.platform === 'instagram');
        setFbCopy(fbT?.copy || editingPost.generalCopy || '');
        setIgCopy(igT?.copy || editingPost.generalCopy || '');
        setFbLinkUrl(fbT?.linkUrl || editingPost.linkUrl || '');
        setIgCoverUrl(igT?.coverUrl || '');
        setSelectedAccountIds((editingPost.targets || []).map(t => t.accountId));
        setEntityKey(editingPost.entityType && editingPost.entityId ? `${editingPost.entityType}::${editingPost.entityId}` : '');
        setTimezone(editingPost.timezone || 'America/Bogota');
        setOverduePolicy(editingPost.overduePolicy || 'pause');
        if (editingPost.scheduledFor) {
            setPublishMode('scheduled');
            setScheduledLocal(toLocalDatetimeInput(editingPost.scheduledFor));
        } else {
            setPublishMode('immediate');
            setScheduledLocal('');
        }
        setCopyHistory(editingPost.copyHistory || []);
        setLastSavedPost(editingPost);
    }, [editingPost]);

    // Cargar prefill desde otros generadores ("Crear publicación")
    useEffect(() => {
        if (!prefill) return;
        setPostId(null);
        setLastSavedPost(null);
        if (prefill.title) setTitle(prefill.title);
        if (prefill.format) setFormat(prefill.format);
        if (prefill.media) setMedia(prefill.media);
        if (prefill.generalCopy !== undefined) setGeneralCopy(prefill.generalCopy);
        if (prefill.linkUrl !== undefined) setLinkUrl(prefill.linkUrl);
        if (prefill.facebookCopy || prefill.instagramCopy) {
            setCustomizeByPlatform(true);
            if (prefill.facebookCopy) setFbCopy(prefill.facebookCopy);
            if (prefill.instagramCopy) setIgCopy(prefill.instagramCopy);
        }
        if (prefill.entityType && prefill.entityId) {
            setEntityKey(`${prefill.entityType}::${prefill.entityId}`);
        }
        if (prefill.scheduledFor) {
            setPublishMode('scheduled');
            setScheduledLocal(toLocalDatetimeInput(prefill.scheduledFor));
        }
        if (prefill.sourceOrigin) setSourceOrigin(prefill.sourceOrigin);
    }, [prefill]);

    // Al cambiar a Texto o Enlace, deseleccionar automáticamente Instagram con aviso claro
    const handleFormatChange = (nextFmt: SocialFormat) => {
        setFormat(nextFmt);
        if (!PLATFORM_CAPABILITIES.instagram.formats[nextFmt].supported) {
            const igSelected = selectedAccountIds.filter(id => accounts.find(a => a.id === id)?.platform === 'instagram');
            if (igSelected.length) {
                setSelectedAccountIds(prev => prev.filter(id => !igSelected.includes(id)));
                toast.info(`Instagram deshabilitado automáticamente para «${FORMAT_META[nextFmt].label}»: ${PLATFORM_CAPABILITIES.instagram.formats[nextFmt].reason}`);
            }
            if (previewPlatform === 'instagram') setPreviewPlatform('facebook');
        }
    };

    const selectedAccounts = useMemo(
        () => accounts.filter(a => selectedAccountIds.includes(a.id)),
        [accounts, selectedAccountIds]
    );

    const selectedEntity = useMemo(
        () => entities.find(e => `${e.entityType}::${e.entityId}` === entityKey) || null,
        [entities, entityKey]
    );

    const activePlatforms = useMemo<SocialPlatform[]>(() => {
        const s = new Set<SocialPlatform>();
        selectedAccounts.forEach(a => s.add(a.platform));
        return Array.from(s);
    }, [selectedAccounts]);

    const effectiveCopyFor = (plat: SocialPlatform) => {
        if (!customizeByPlatform) return generalCopy;
        return plat === 'facebook' ? (fbCopy || generalCopy) : (igCopy || generalCopy);
    };

    // Validación instantánea en vivo (espejo de la matriz del servidor)
    const liveValidation = useMemo(() => {
        const blockers: string[] = [];
        const warnings: string[] = [];
        if (selectedAccounts.length === 0) {
            blockers.push('Selecciona al menos una cuenta social de destino.');
        }
        for (const acc of selectedAccounts) {
            const plat = PLATFORM_CAPABILITIES[acc.platform];
            const cap = plat.formats[format];
            if (!cap.supported) {
                blockers.push(`${acc.accountName}: ${cap.reason}`);
                continue;
            }
            if (acc.needsReconnect) {
                blockers.push(`${acc.accountName}: requiere reconexión en Meta (${acc.reconnectReason || 'token/permisos'}).`);
            }
            if (cap.minMedia > 0 && media.length < cap.minMedia) {
                blockers.push(`${acc.accountName} (${FORMAT_META[format].label}) requiere al menos ${cap.minMedia} archivo(s).`);
            }
            if (cap.maxMedia > 0 && media.length > cap.maxMedia) {
                blockers.push(`${acc.accountName} admite máximo ${cap.maxMedia} archivo(s) en este formato.`);
            }
            media.forEach((m, idx) => {
                if (cap.acceptedMediaTypes.length > 0 && !cap.acceptedMediaTypes.includes(m.mediaType)) {
                    blockers.push(`${acc.accountName}: el archivo #${idx + 1} (${m.mediaType}) no es compatible con ${FORMAT_META[format].label}.`);
                }
                if (cap.maxDurationSec && m.durationSec && m.durationSec > cap.maxDurationSec) {
                    blockers.push(`${acc.accountName}: el video dura ${m.durationSec}s (máx. ${cap.maxDurationSec}s).`);
                }
            });
            const copy = effectiveCopyFor(acc.platform);
            if (format === 'text' && !copy.trim()) {
                blockers.push(`${acc.accountName}: escribe un texto para publicar.`);
            }
            if (copy.length > plat.technicalCharLimit) {
                blockers.push(`${acc.accountName}: el copy supera el límite técnico (${plat.technicalCharLimit.toLocaleString('es-CO')} caracteres).`);
            }
            if (plat.technicalMaxHashtags && countHashtags(copy) > plat.technicalMaxHashtags) {
                blockers.push(`${acc.accountName}: supera el máximo de ${plat.technicalMaxHashtags} hashtags.`);
            }
            if (cap.requiresLink && !/^https?:\/\/.+/i.test(customizeByPlatform && acc.platform === 'facebook' ? (fbLinkUrl || linkUrl) : linkUrl)) {
                blockers.push(`${acc.accountName}: ingresa una URL válida (https://…).`);
            }
            if (cap.notes) warnings.push(`${plat.label}: ${cap.notes}`);
        }
        if (publishMode === 'scheduled') {
            if (!perAccountScheduleEnabled) {
                if (!scheduledLocal || new Date(scheduledLocal).getTime() < Date.now() - 30_000) {
                    blockers.push('Selecciona una fecha y hora futura para programar.');
                }
            } else {
                for (const acc of selectedAccounts) {
                    const dt = perAccountLocal[acc.id] || scheduledLocal;
                    if (!dt || new Date(dt).getTime() < Date.now() - 30_000) {
                        blockers.push(`Define una fecha futura para ${acc.accountName}.`);
                    }
                }
            }
        }
        return { ok: blockers.length === 0, blockers, warnings };
    }, [selectedAccounts, format, media, generalCopy, fbCopy, igCopy, customizeByPlatform, linkUrl, fbLinkUrl, publishMode, scheduledLocal, perAccountScheduleEnabled, perAccountLocal]);

    // Subida directa por Drag & Drop o selector de archivos
    const handleDirectUpload = async (fileList: FileList | null) => {
        if (!fileList || !fileList.length) return;
        const capFb = PLATFORM_CAPABILITIES.facebook.formats[format];
        const maxFiles = Math.max(capFb.maxMedia || 1, 1);
        const files = Array.from(fileList);
        setUploading(true);
        try {
            const metas = await Promise.all(files.map(readFileMetadata));
            const res = await uploadMediaFiles(files, { clubId: club?.id || undefined });
            if (res.failed.length) {
                toast.error(`Error al subir: ${res.failed.map(f => `${f.name} (${f.reason})`).join(', ')}`);
            }
            if (res.uploaded.length) {
                const uploadedItems: ComposerMediaItem[] = res.uploaded.map((u, idx) => {
                    const meta = metas[idx] || {};
                    const origFile = files[idx];
                    return {
                        mediaId: u.id,
                        url: u.url,
                        originalUrl: u.url,
                        thumbUrl: u.url,
                        filename: u.filename,
                        mediaType: u.type === 'video' ? 'video' : 'image',
                        mimeType: origFile?.type || null,
                        sizeBytes: origFile?.size || null,
                        width: meta.width || null,
                        height: meta.height || null,
                        aspectRatio: meta.width && meta.height ? meta.width / meta.height : null,
                        durationSec: meta.durationSec || null,
                        sourceType: 'upload',
                        sourceLabel: 'Equipo',
                    };
                });
                setMedia(prev => {
                    if (format === 'carousel') return [...prev, ...uploadedItems].slice(0, 10);
                    return uploadedItems.slice(0, maxFiles);
                });
                toast.success(`${res.uploaded.length} archivo(s) listo(s) en el compositor`);
            }
        } catch (err: any) {
            toast.error(err.message || 'No se pudieron subir los archivos');
        } finally {
            setUploading(false);
        }
    };

    const handleMediaPicked = (picked: ComposerMediaItem[]) => {
        if (replaceIndex !== null && picked[0]) {
            setMedia(prev => prev.map((m, idx) => (idx === replaceIndex ? picked[0] : m)));
            setReplaceIndex(null);
        } else if (format === 'carousel') {
            setMedia(prev => [...prev, ...picked].slice(0, 10));
        } else {
            setMedia(picked.slice(0, 1));
        }
        if (!generalCopy && picked[0]?.suggestedCopy) {
            setGeneralCopy(picked[0].suggestedCopy);
        }
    };

    // Reordenamiento Drag & Drop del carrusel
    const handleDropReorder = (targetIdx: number) => {
        if (dragIndex === null || dragIndex === targetIdx) return;
        setMedia(prev => {
            const copy = [...prev];
            const [moved] = copy.splice(dragIndex, 1);
            copy.splice(targetIdx, 0, moved);
            return copy;
        });
        setDragIndex(null);
    };

    // Transformaciones IA sobre el editor de copy (optimizar, ortografía, traducir, acortar)
    const handleTransformCopy = async (
        action: 'optimize' | 'spellcheck' | 'translate' | 'shorten',
        target: 'general' | 'facebook' | 'instagram',
        lang = 'en'
    ) => {
        const text = target === 'general' ? generalCopy : (target === 'facebook' ? fbCopy : igCopy);
        if (!text.trim()) {
            toast.info('Escribe primero un borrador de texto para transformarlo.');
            return;
        }
        setTransforming(`${target}:${action}`);
        try {
            const res = await composerApi.transformCopy({
                text,
                action,
                targetLanguage: lang,
                format,
                platform: target === 'instagram' ? 'instagram' : 'facebook',
            });
            if (target === 'general') {
                setCopyHistory(h => [{ text: generalCopy, savedAt: new Date().toISOString(), source: 'prev' }, ...h].slice(0, 15));
                setGeneralCopy(res.text);
            } else if (target === 'facebook') {
                setFbCopy(res.text);
            } else {
                setIgCopy(res.text);
            }
            toast.success(res.notes || 'Texto actualizado con IA');
        } catch (err: any) {
            toast.error(err.message || 'Error al transformar texto');
        } finally {
            setTransforming(null);
        }
    };

    // Guardar borrador (crea o actualiza)
    const persistDraft = async (silent = false): Promise<SocialPostRecord | null> => {
        setSaving(true);
        try {
            const targetsPayload = selectedAccounts.map(acc => ({
                accountId: acc.id,
                platform: acc.platform,
                copy: effectiveCopyFor(acc.platform),
                linkUrl: customizeByPlatform && acc.platform === 'facebook' ? (fbLinkUrl || linkUrl) : linkUrl,
                coverUrl: acc.platform === 'instagram' ? (igCoverUrl || media[0]?.coverUrl || null) : (media[0]?.coverUrl || null),
                scheduledFor: publishMode === 'scheduled'
                    ? (perAccountScheduleEnabled && perAccountLocal[acc.id]
                        ? new Date(perAccountLocal[acc.id]).toISOString()
                        : (scheduledLocal ? new Date(scheduledLocal).toISOString() : null))
                    : null,
                timezone,
            }));

            const payload = {
                clubId: club?.id || undefined,
                title: title.trim() || generalCopy.slice(0, 80) || `Publicación (${FORMAT_META[format].label})`,
                format,
                generalCopy,
                linkUrl: linkUrl.trim() || null,
                customizeByPlatform,
                entityType: selectedEntity?.entityType || null,
                entityId: selectedEntity?.entityId || null,
                entityLabel: selectedEntity?.label || null,
                scheduledFor: publishMode === 'scheduled' && scheduledLocal ? new Date(scheduledLocal).toISOString() : null,
                timezone,
                schedulingMode: publishMode === 'immediate' ? 'immediate' : (perAccountScheduleEnabled ? 'per_account' : 'scheduled'),
                overduePolicy,
                media: media.map((m, idx) => ({ ...m, sortOrder: idx })),
                targets: targetsPayload,
                aiMeta,
                sourceOrigin,
            };

            const res = postId
                ? await composerApi.updatePost(postId, payload)
                : await composerApi.createPost(payload);
            setPostId(res.post.id);
            setLastSavedPost(res.post);
            setCopyHistory(res.post.copyHistory || []);
            onSaved(res.post);
            if (!silent) toast.success('Borrador guardado correctamente');
            return res.post;
        } catch (err: any) {
            toast.error(err.message || 'No se pudo guardar el borrador');
            return null;
        } finally {
            setSaving(false);
        }
    };

    const handlePublishNow = async () => {
        setConfirmModalOpen(false);
        setPublishing(true);
        try {
            const saved = await persistDraft(true);
            if (!saved) return;
            const res = await composerApi.publishNow(saved.id);
            setLastSavedPost(res.post);
            onSaved(res.post);
            if (res.status === 'published') {
                toast.success('¡Publicación enviada correctamente a todas las cuentas seleccionadas!');
            } else if (res.status === 'partial') {
                toast.warning('Publicación parcial: al menos una cuenta publicó bien y otra requiere atención.');
            } else {
                toast.error('La publicación presentó errores. Revisa el estado por cuenta.');
            }
        } catch (err: any) {
            toast.error(err.message || 'Error al publicar');
        } finally {
            setPublishing(false);
        }
    };

    const handleSchedule = async () => {
        setPublishing(true);
        try {
            const saved = await persistDraft(true);
            if (!saved) return;
            const perAccountSchedules: Record<string, string> = {};
            if (perAccountScheduleEnabled) {
                for (const acc of selectedAccounts) {
                    const v = perAccountLocal[acc.id] || scheduledLocal;
                    if (v) perAccountSchedules[acc.id] = new Date(v).toISOString();
                }
            }
            const res = await composerApi.schedulePost(saved.id, {
                scheduledFor: scheduledLocal ? new Date(scheduledLocal).toISOString() : undefined,
                timezone,
                perAccountSchedules,
                overduePolicy,
                useNativeMeta,
            });
            setLastSavedPost(res.post);
            onSaved(res.post);
            toast.success('¡Publicación programada en el backend! Puedes cerrar el navegador sin afectar su ejecución.');
        } catch (err: any) {
            toast.error(err.message || 'No se pudo programar la publicación');
        } finally {
            setPublishing(false);
        }
    };

    const resetComposer = () => {
        setPostId(null);
        setTitle('');
        setFormat('image');
        setMedia([]);
        setGeneralCopy('');
        setLinkUrl('');
        setCustomizeByPlatform(false);
        setFbCopy('');
        setIgCopy('');
        setFbLinkUrl('');
        setIgCoverUrl('');
        setSelectedAccountIds([]);
        setEntityKey('');
        setPublishMode('immediate');
        setScheduledLocal('');
        setLastSavedPost(null);
        onClearEdit?.();
    };

    const editorialRange = EDITORIAL_COPY_RANGES[format] || EDITORIAL_COPY_RANGES.image;
    const previewAccount = selectedAccounts.find(a => a.platform === previewPlatform) || accounts.find(a => a.platform === previewPlatform) || null;
    const acceptMediaType = format === 'video' || format === 'reel'
        ? 'video'
        : (format === 'image' ? 'image' : 'all');

    return (
        <div className="space-y-4">
            {/* Barra de modo móvil (Componer / Vista previa) */}
            <div className="flex lg:hidden items-center justify-between bg-white p-1.5 rounded-xl border border-slate-200">
                <button
                    type="button"
                    onClick={() => setMobilePanel('compose')}
                    className={`flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${mobilePanel === 'compose' ? 'bg-[#013388] text-white' : 'text-slate-600'}`}
                >
                    <Edit3 className="w-3.5 h-3.5" /> Composición
                </button>
                <button
                    type="button"
                    onClick={() => setMobilePanel('preview')}
                    className={`flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${mobilePanel === 'preview' ? 'bg-[#013388] text-white' : 'text-slate-600'}`}
                >
                    <Eye className="w-3.5 h-3.5" /> Vista previa y publicar
                </button>
            </div>

            {postId && (
                <div className="px-4 py-2.5 rounded-xl bg-blue-50/80 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs text-[#013388]">
                    <div className="flex items-center gap-2">
                        <span className="font-bold">Editando publicación:</span>
                        <span>{title || postId.slice(0, 8)}</span>
                        {lastSavedPost?.status && (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_BADGES[lastSavedPost.status]?.className || ''}`}>
                                {STATUS_BADGES[lastSavedPost.status]?.label || lastSavedPost.status}
                            </span>
                        )}
                    </div>
                    <button type="button" onClick={resetComposer} className="font-bold underline hover:no-underline">
                        Crear publicación nueva
                    </button>
                </div>
            )}

            {/* Layout de 2 columnas (Izquierda composición, Derecha vista previa sticky) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* ══ COLUMNA IZQUIERDA — COMPOSICIÓN ══ */}
                <div className={`lg:col-span-7 space-y-5 ${mobilePanel === 'preview' ? 'hidden lg:block' : 'block'}`}>

                    {/* 1. Título interno y Asociación institucional */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                    Título interno (calendario e historial)
                                </label>
                                <input
                                    type="text"
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="Ej: Lanzamiento Rotary Run 5K/10K"
                                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#013388]"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1 flex items-center gap-1.5">
                                    <FolderKanban className="w-3.5 h-3.5 text-[#013388]" />
                                    Asociar a proyecto, evento o campaña (opcional)
                                </label>
                                <select
                                    value={entityKey}
                                    onChange={(e) => setEntityKey(e.target.value)}
                                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#013388]"
                                >
                                    <option value="">Sin asociación específica</option>
                                    {entities.map(ent => (
                                        <option key={`${ent.entityType}::${ent.entityId}`} value={`${ent.entityType}::${ent.entityId}`}>
                                            [{ent.entityType.replace('_', ' ')}] {ent.label}{ent.meta ? ` — ${ent.meta}` : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* 2. Selector visual de formatos */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">1. Formato de publicación</h3>
                            <span className="text-[11px] text-slate-500">{FORMAT_META[format].description}</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
                            {FORMAT_ORDER.map(fmt => {
                                const Icon = FORMAT_ICONS[fmt];
                                const active = format === fmt;
                                const igOk = PLATFORM_CAPABILITIES.instagram.formats[fmt].supported;
                                return (
                                    <button
                                        key={fmt}
                                        type="button"
                                        onClick={() => handleFormatChange(fmt)}
                                        className={`p-3 rounded-xl border text-left transition-all flex flex-col gap-1 ${
                                            active
                                                ? 'border-[#013388] bg-blue-50/70 ring-2 ring-[#013388]/20 shadow-xs'
                                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                                        }`}
                                    >
                                        <Icon className={`w-4 h-4 ${active ? 'text-[#013388]' : 'text-slate-500'}`} />
                                        <div className={`text-xs font-bold ${active ? 'text-[#013388]' : 'text-slate-800'}`}>
                                            {FORMAT_META[fmt].label}
                                        </div>
                                        <div className="text-[10px] text-slate-500 leading-tight">{FORMAT_META[fmt].subtitle}</div>
                                        {!igOk && (
                                            <span className="mt-0.5 inline-block text-[9px] font-bold text-[#1877F2] bg-blue-50 px-1.5 py-0.5 rounded w-fit">
                                                Solo FB
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                        {FORMAT_META[format].recommendedRatios.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-slate-500">
                                <span className="font-semibold">Formatos recomendados:</span>
                                {FORMAT_META[format].recommendedRatios.map(r => (
                                    <span key={r.id} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">{r.label}</span>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* 3. Carga y selección de archivos (o campo URL en formato Enlace) */}
                    {format === 'link' ? (
                        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-2.5">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">2. Enlace institucional</h3>
                            <div className="relative">
                                <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="url"
                                    value={linkUrl}
                                    onChange={(e) => setLinkUrl(e.target.value)}
                                    placeholder="https://rotarytuluaellago.org/eventos/rotary-run"
                                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#013388]"
                                />
                            </div>
                            <p className="text-[11px] text-slate-500">
                                Al publicar en Facebook, Club Platform solicitará a Meta refrescar la tarjeta Open Graph automáticamente. Instagram no admite enlaces clicables por API.
                            </p>
                        </div>
                    ) : format !== 'text' ? (
                        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                                    2. Archivos multimedia {format === 'carousel' ? `(${media.length}/10 · arrastra para ordenar)` : ''}
                                </h3>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => { setReplaceIndex(null); setMediaModalOpen(true); }}
                                        className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5"
                                    >
                                        <Library className="w-3.5 h-3.5 text-[#013388]" /> Biblioteca y generadores
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        disabled={uploading}
                                        className="px-3 py-1.5 rounded-xl bg-[#013388] hover:bg-[#00286d] text-white text-xs font-bold flex items-center gap-1.5"
                                    >
                                        {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                                        Subir archivo
                                    </button>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        multiple={format === 'carousel'}
                                        accept={acceptMediaType === 'video' ? VIDEO_ACCEPT : (acceptMediaType === 'image' ? IMAGE_ACCEPT : `${IMAGE_ACCEPT},${VIDEO_ACCEPT}`)}
                                        onChange={(e) => { handleDirectUpload(e.target.files); e.target.value = ''; }}
                                        className="hidden"
                                    />
                                </div>
                            </div>

                            {/* Zona Drag & Drop */}
                            <div
                                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                                onDragLeave={() => setDragOver(false)}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    setDragOver(false);
                                    if (e.dataTransfer.files?.length) handleDirectUpload(e.dataTransfer.files);
                                }}
                                className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                                    dragOver ? 'border-[#013388] bg-blue-50/70' : 'border-slate-200 bg-slate-50/50'
                                }`}
                            >
                                {media.length === 0 ? (
                                    <div className="space-y-2 py-2">
                                        <Upload className="w-7 h-7 text-slate-400 mx-auto" />
                                        <div className="text-sm font-bold text-slate-700">Arrastra tus archivos aquí</div>
                                        <p className="text-xs text-slate-500">
                                            Sube desde tu equipo o elige fotos, infografías y Reels ya creados en Club Platform sin duplicar archivos.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="space-y-2 text-left">
                                        {media.map((item, idx) => (
                                            <div
                                                key={`${item.url}-${idx}`}
                                                draggable={format === 'carousel'}
                                                onDragStart={() => setDragIndex(idx)}
                                                onDragOver={(e) => { if (format === 'carousel') e.preventDefault(); }}
                                                onDrop={(e) => { e.stopPropagation(); e.preventDefault(); handleDropReorder(idx); }}
                                                className="flex items-center gap-3 p-2.5 rounded-xl bg-white border border-slate-200 shadow-2xs"
                                            >
                                                {format === 'carousel' && (
                                                    <GripVertical className="w-4 h-4 text-slate-400 cursor-grab shrink-0" />
                                                )}
                                                <div className="w-14 h-14 rounded-lg bg-slate-100 overflow-hidden shrink-0 border border-slate-200">
                                                    {item.mediaType === 'video' ? (
                                                        item.thumbUrl ? (
                                                            <img src={item.thumbUrl} alt="" className="w-full h-full object-cover" />
                                                        ) : (
                                                            <video src={item.url} muted className="w-full h-full object-cover" />
                                                        )
                                                    ) : (
                                                        <img src={item.thumbUrl || item.url} alt="" className="w-full h-full object-cover" />
                                                    )}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <div className="text-xs font-bold text-slate-800 truncate">
                                                        {format === 'carousel' ? `#${idx + 1} · ` : ''}{item.filename || 'Archivo multimedia'}
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5">
                                                        <span className="uppercase font-semibold">{item.mediaType}</span>
                                                        {item.width && item.height && <span>{item.width}×{item.height} ({formatRatioLabel(item.width, item.height)})</span>}
                                                        {item.sizeBytes ? <span>{formatBytes(item.sizeBytes)}</span> : null}
                                                        {item.durationSec ? <span>{formatDuration(item.durationSec)}</span> : null}
                                                        <span className="text-emerald-700 font-semibold">✓ Original conservado</span>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => { setReplaceIndex(idx); setMediaModalOpen(true); }}
                                                        title="Reemplazar archivo"
                                                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#013388]"
                                                    >
                                                        <RefreshCw className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setMedia(prev => prev.filter((_, i) => i !== idx))}
                                                        title="Quitar archivo"
                                                        className="p-1.5 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Selector de portada para Video / Reel */}
                            {(format === 'video' || format === 'reel') && media.length > 0 && (
                                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                                    <div className="flex items-center gap-2">
                                        {igCoverUrl ? (
                                            <img src={igCoverUrl} alt="" className="w-8 h-8 rounded object-cover border border-slate-300" />
                                        ) : null}
                                        <span className="text-slate-700 font-medium">
                                            {igCoverUrl ? 'Portada personalizada seleccionada' : 'Portada del video / Reel (opcional)'}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setCoverPickerOpen(true)}
                                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold text-[#013388] hover:bg-blue-50"
                                        >
                                            Elegir portada
                                        </button>
                                        {igCoverUrl && (
                                            <button type="button" onClick={() => setIgCoverUrl('')} className="text-red-600 font-semibold">
                                                Quitar
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : null}

                    {/* 4. Editor profesional de copies */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">3. Copy de la publicación</h3>
                                <p className="text-[11px] text-slate-500">
                                    Recomendación editorial ({FORMAT_META[format].label}): <strong>{editorialRange.label}</strong>
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setAiModalOpen(true)}
                                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#013388] to-indigo-600 hover:from-[#00286d] hover:to-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                            >
                                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                                Generar copy con IA
                            </button>
                        </div>

                        <textarea
                            rows={6}
                            value={generalCopy}
                            onChange={(e) => setGeneralCopy(e.target.value)}
                            placeholder="Escribe tu mensaje aquí o utiliza «Generar copy con IA» con contexto de tu club…"
                            className="w-full rounded-xl border border-slate-200 p-3.5 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#013388]/20 focus:border-[#013388]"
                        />

                        {/* Barra de herramientas del editor */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => setShowEmojiPicker(v => !v)}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                                    title="Insertar emoji"
                                >
                                    <Smile className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setGeneralCopy(c => `${c}${c && !c.endsWith(' ') ? ' ' : ''}#Rotary `)}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                                    title="Insertar hashtag"
                                >
                                    <Hash className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setGeneralCopy(c => `${c}${c && !c.endsWith(' ') ? ' ' : ''}@`)}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                                    title="Mención"
                                >
                                    <AtSign className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleTransformCopy('spellcheck', 'general')}
                                    disabled={!!transforming}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1 disabled:opacity-50"
                                >
                                    <SpellCheck className="w-3.5 h-3.5 text-emerald-600" /> Ortografía
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleTransformCopy('optimize', 'general')}
                                    disabled={!!transforming}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1 disabled:opacity-50"
                                >
                                    <Wand2 className="w-3.5 h-3.5 text-indigo-600" /> Optimizar
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleTransformCopy('translate', 'general', 'en')}
                                    disabled={!!transforming}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1 disabled:opacity-50"
                                >
                                    <Languages className="w-3.5 h-3.5 text-blue-600" /> Traducir EN
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { navigator.clipboard.writeText(generalCopy); toast.success('Copy copiado al portapapeles'); }}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                                >
                                    <Copy className="w-3.5 h-3.5" /> Copiar
                                </button>
                                {copyHistory.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setShowHistory(v => !v)}
                                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                                    >
                                        <History className="w-3.5 h-3.5" /> Versiones ({copyHistory.length})
                                    </button>
                                )}
                            </div>
                        </div>

                        {showEmojiPicker && (
                            <div className="flex flex-wrap gap-1.5 p-2 rounded-xl bg-slate-50 border border-slate-200">
                                {QUICK_EMOJIS.map(em => (
                                    <button
                                        key={em}
                                        type="button"
                                        onClick={() => setGeneralCopy(c => `${c}${em}`)}
                                        className="w-8 h-8 rounded-lg hover:bg-white text-base flex items-center justify-center"
                                    >
                                        {em}
                                    </button>
                                ))}
                            </div>
                        )}

                        {showHistory && copyHistory.length > 0 && (
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 max-h-40 overflow-y-auto">
                                <div className="text-[11px] font-bold text-slate-600">Historial de versiones del copy</div>
                                {copyHistory.map((h, i) => (
                                    <div key={i} className="flex items-start justify-between gap-2 text-xs bg-white p-2 rounded-lg border border-slate-200">
                                        <p className="text-slate-700 line-clamp-2 flex-1">{h.text}</p>
                                        <button
                                            type="button"
                                            onClick={() => { setGeneralCopy(h.text); setShowHistory(false); toast.success('Versión restaurada'); }}
                                            className="text-[#013388] font-bold shrink-0"
                                        >
                                            Restaurar
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Indicadores reales por plataforma: límite técnico vs recomendación editorial */}
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-[11px]">
                            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                                {generalCopy.length} caracteres · {countHashtags(generalCopy)} hashtags
                            </span>
                            <span className={`px-2.5 py-1 rounded-lg font-semibold ${
                                generalCopy.length > editorialRange.max
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}>
                                Editorial ({FORMAT_META[format].label}): {editorialRange.min}–{editorialRange.max}
                            </span>
                            {(activePlatforms.includes('facebook') || activePlatforms.length === 0) && (
                                <span className={`px-2.5 py-1 rounded-lg font-semibold ${
                                    effectiveCopyFor('facebook').length > PLATFORM_CAPABILITIES.facebook.technicalCharLimit
                                        ? 'bg-red-50 text-red-700 border border-red-200'
                                        : 'bg-blue-50 text-[#1877F2]'
                                }`}>
                                    FB técnico: {effectiveCopyFor('facebook').length.toLocaleString('es-CO')} / 63.206
                                </span>
                            )}
                            {(activePlatforms.includes('instagram') || activePlatforms.length === 0) && PLATFORM_CAPABILITIES.instagram.formats[format].supported && (
                                <span className={`px-2.5 py-1 rounded-lg font-semibold ${
                                    effectiveCopyFor('instagram').length > PLATFORM_CAPABILITIES.instagram.technicalCharLimit
                                        ? 'bg-red-50 text-red-700 border border-red-200'
                                        : 'bg-pink-50 text-pink-700'
                                }`}>
                                    IG técnico: {effectiveCopyFor('instagram').length.toLocaleString('es-CO')} / 2.200
                                </span>
                            )}
                        </div>
                    </div>

                    {/* 5. Personalización independiente por red social */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#013388]" />
                                    Personalizar por red social
                                </h3>
                                <p className="text-[11px] text-slate-500">
                                    Edita versiones independientes para Facebook e Instagram sin modificar el copy general ni los archivos originales.
                                </p>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={customizeByPlatform}
                                    onChange={(e) => {
                                        const on = e.target.checked;
                                        setCustomizeByPlatform(on);
                                        if (on) {
                                            if (!fbCopy) setFbCopy(generalCopy);
                                            if (!igCopy) setIgCopy(generalCopy);
                                            if (!fbLinkUrl) setFbLinkUrl(linkUrl);
                                        }
                                    }}
                                    className="sr-only peer"
                                />
                                <div className="w-10 h-5 bg-slate-200 rounded-full peer peer-checked:bg-[#013388] after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                            </label>
                        </div>

                        {customizeByPlatform && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                                <div className="space-y-2 p-3.5 rounded-xl bg-blue-50/40 border border-blue-100">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-[#1877F2] flex items-center gap-1.5">
                                            <Facebook className="w-3.5 h-3.5" /> Facebook ({fbCopy.length} car.)
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => handleTransformCopy('optimize', 'facebook')}
                                            className="text-[11px] font-bold text-[#013388] hover:underline"
                                        >
                                            Optimizar con IA
                                        </button>
                                    </div>
                                    <textarea
                                        rows={4}
                                        value={fbCopy}
                                        onChange={(e) => setFbCopy(e.target.value)}
                                        placeholder="Copy personalizado para Facebook (admite enlaces clicables)…"
                                        className="w-full rounded-xl border border-blue-200 bg-white p-2.5 text-xs focus:outline-none focus:border-[#1877F2]"
                                    />
                                    <input
                                        type="url"
                                        value={fbLinkUrl}
                                        onChange={(e) => setFbLinkUrl(e.target.value)}
                                        placeholder="Enlace opcional para Facebook (https://…)"
                                        className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs"
                                    />
                                </div>

                                <div className="space-y-2 p-3.5 rounded-xl bg-pink-50/40 border border-pink-100">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-pink-700 flex items-center gap-1.5">
                                            <Instagram className="w-3.5 h-3.5" /> Instagram ({igCopy.length} / 2.200)
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => handleTransformCopy('optimize', 'instagram')}
                                            className="text-[11px] font-bold text-pink-700 hover:underline"
                                        >
                                            Optimizar con IA
                                        </button>
                                    </div>
                                    <textarea
                                        rows={4}
                                        value={igCopy}
                                        onChange={(e) => setIgCopy(e.target.value)}
                                        disabled={!PLATFORM_CAPABILITIES.instagram.formats[format].supported}
                                        placeholder="Copy personalizado para Instagram (prioriza gancho visual y hashtags)…"
                                        className="w-full rounded-xl border border-pink-200 bg-white p-2.5 text-xs focus:outline-none focus:border-pink-500 disabled:opacity-50"
                                    />
                                    <p className="text-[10px] text-slate-500">
                                        Instagram no admite enlaces clicables en el pie; invita al enlace en la biografía.
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* 6. Selección explícita de cuentas sociales */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-3">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">4. Cuentas sociales de destino</h3>
                                <p className="text-[11px] text-slate-500">
                                    Selecciona explícitamente las cuentas en las que deseas publicar (nunca se publican todas automáticamente).
                                </p>
                            </div>
                            {onGoToAccounts && (
                                <button type="button" onClick={onGoToAccounts} className="text-xs font-bold text-[#013388] hover:underline">
                                    Administrar cuentas
                                </button>
                            )}
                        </div>

                        {accounts.length === 0 ? (
                            <div className="p-5 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
                                <p className="text-xs text-slate-600 font-medium">No hay cuentas de Facebook o Instagram conectadas para este sitio.</p>
                                {onGoToAccounts && (
                                    <button
                                        type="button"
                                        onClick={onGoToAccounts}
                                        className="px-4 py-2 rounded-xl bg-[#013388] text-white text-xs font-bold"
                                    >
                                        Conectar cuentas de Meta
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {accounts.map(acc => {
                                    const selected = selectedAccountIds.includes(acc.id);
                                    const fmtCap = PLATFORM_CAPABILITIES[acc.platform].formats[format];
                                    const disabled = !fmtCap.supported;
                                    return (
                                        <button
                                            key={acc.id}
                                            type="button"
                                            disabled={disabled}
                                            onClick={() => {
                                                setSelectedAccountIds(prev =>
                                                    prev.includes(acc.id) ? prev.filter(x => x !== acc.id) : [...prev, acc.id]
                                                );
                                                setPreviewPlatform(acc.platform);
                                            }}
                                            className={`p-3 rounded-xl border text-left transition-all flex items-center gap-3 ${
                                                disabled
                                                    ? 'bg-slate-50 border-slate-200 opacity-55 cursor-not-allowed'
                                                    : selected
                                                    ? 'border-[#013388] bg-blue-50/70 ring-2 ring-[#013388]/20'
                                                    : 'border-slate-200 bg-white hover:border-slate-300'
                                            }`}
                                        >
                                            <div className="relative shrink-0">
                                                {acc.avatar ? (
                                                    <img src={acc.avatar} alt="" className="w-10 h-10 rounded-full object-cover border border-slate-200" />
                                                ) : (
                                                    <div className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-xs ${
                                                        acc.platform === 'facebook' ? 'bg-[#1877F2]' : 'bg-gradient-to-tr from-[#F77737] to-[#833AB4]'
                                                    }`}>
                                                        {acc.platform === 'facebook' ? <Facebook className="w-4 h-4" /> : <Instagram className="w-4 h-4" />}
                                                    </div>
                                                )}
                                                <span className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border-2 border-white flex items-center justify-center text-white ${
                                                    acc.platform === 'facebook' ? 'bg-[#1877F2]' : 'bg-pink-600'
                                                }`}>
                                                    {acc.platform === 'facebook' ? <Facebook className="w-2.5 h-2.5" /> : <Instagram className="w-2.5 h-2.5" />}
                                                </span>
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="text-xs font-bold text-slate-900 truncate">{acc.accountName}</div>
                                                <div className="text-[10px] text-slate-500 truncate">
                                                    {disabled ? fmtCap.reason : (acc.needsReconnect ? `⚠ ${acc.reconnectReason || 'Requiere reconexión'}` : (acc.accountType || acc.platform))}
                                                </div>
                                            </div>
                                            <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                                                selected ? 'bg-[#013388] border-[#013388] text-white' : 'border-slate-300 bg-white'
                                            }`}>
                                                {selected && <Check className="w-3 h-3" />}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* ══ COLUMNA DERECHA — VISTA PREVIA Y PUBLICACIÓN (STICKY EN ESCRITORIO) ══ */}
                <div className={`lg:col-span-5 lg:sticky lg:top-6 space-y-4 ${mobilePanel === 'compose' ? 'hidden lg:block' : 'block'}`}>
                    <SocialPreview
                        platform={previewPlatform}
                        onPlatformChange={setPreviewPlatform}
                        format={format}
                        copy={effectiveCopyFor(previewPlatform)}
                        linkUrl={customizeByPlatform && previewPlatform === 'facebook' ? (fbLinkUrl || linkUrl) : linkUrl}
                        media={media}
                        coverUrl={igCoverUrl || media[0]?.coverUrl}
                        account={previewAccount}
                        clubName={club?.name || 'Club Rotario'}
                        clubAvatar={club?.logo || null}
                    />

                    {/* Validación de requisitos en tiempo real */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs space-y-2.5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-700">Validación de requisitos</span>
                            {liveValidation.ok ? (
                                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" /> Lista para publicar
                                </span>
                            ) : (
                                <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3" /> {liveValidation.blockers.length} requisito(s)
                                </span>
                            )}
                        </div>
                        {liveValidation.blockers.length > 0 && (
                            <ul className="space-y-1 text-xs text-rose-700">
                                {liveValidation.blockers.map((b, i) => (
                                    <li key={i} className="flex items-start gap-1.5">
                                        <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                        <span>{b}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {liveValidation.warnings.length > 0 && (
                            <ul className="space-y-1 text-[11px] text-amber-800 pt-1 border-t border-slate-100">
                                {liveValidation.warnings.map((w, i) => <li key={i}>• {w}</li>)}
                            </ul>
                        )}
                    </div>

                    {/* Configuración de publicación inmediata o programada */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs space-y-3">
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() => setPublishMode('immediate')}
                                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border ${
                                    publishMode === 'immediate'
                                        ? 'bg-[#013388] text-white border-[#013388]'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                }`}
                            >
                                <Send className="w-3.5 h-3.5" /> Publicar ahora
                            </button>
                            <button
                                type="button"
                                onClick={() => setPublishMode('scheduled')}
                                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border ${
                                    publishMode === 'scheduled'
                                        ? 'bg-[#013388] text-white border-[#013388]'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                }`}
                            >
                                <Calendar className="w-3.5 h-3.5" /> Programar
                            </button>
                        </div>

                        {publishMode === 'scheduled' && (
                            <div className="space-y-3 pt-2 border-t border-slate-100">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div>
                                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Fecha y hora</label>
                                        <input
                                            type="datetime-local"
                                            value={scheduledLocal}
                                            onChange={(e) => setScheduledLocal(e.target.value)}
                                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-[#013388]"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Zona horaria</label>
                                        <select
                                            value={timezone}
                                            onChange={(e) => setTimezone(e.target.value)}
                                            className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white"
                                        >
                                            {COMMON_TIMEZONES.map(tz => <option key={tz.id} value={tz.id}>{tz.label}</option>)}
                                        </select>
                                    </div>
                                </div>

                                {selectedAccounts.length > 1 && (
                                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={perAccountScheduleEnabled}
                                            onChange={(e) => setPerAccountScheduleEnabled(e.target.checked)}
                                            className="rounded border-slate-300 text-[#013388]"
                                        />
                                        <span>Establecer horarios independientes por cuenta</span>
                                    </label>
                                )}

                                {perAccountScheduleEnabled && selectedAccounts.length > 0 && (
                                    <div className="space-y-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                                        {selectedAccounts.map(acc => (
                                            <div key={acc.id} className="flex items-center justify-between gap-2 text-xs">
                                                <span className="font-semibold text-slate-700 truncate">{acc.accountName}</span>
                                                <input
                                                    type="datetime-local"
                                                    value={perAccountLocal[acc.id] || scheduledLocal}
                                                    onChange={(e) => setPerAccountLocal(prev => ({ ...prev, [acc.id]: e.target.value }))}
                                                    className="rounded-lg border border-slate-200 px-2 py-1 text-xs bg-white"
                                                />
                                            </div>
                                        ))}
                                    </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={useNativeMeta}
                                            onChange={(e) => setUseNativeMeta(e.target.checked)}
                                            className="rounded border-slate-300 text-[#013388]"
                                        />
                                        <span>Programación nativa de Meta (Facebook cuando aplique)</span>
                                    </label>
                                    <select
                                        value={overduePolicy}
                                        onChange={(e) => setOverduePolicy(e.target.value as 'pause' | 'publish')}
                                        className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] bg-white"
                                        title="Política si el servidor sufrió una interrupción prolongada"
                                    >
                                        <option value="pause">Si se atrasa &gt;2h: pausar para revisión</option>
                                        <option value="publish">Si se atrasa &gt;2h: publicar igual</option>
                                    </select>
                                </div>

                                <div className="text-[11px] text-slate-500 bg-indigo-50/60 border border-indigo-100 rounded-xl p-2.5 flex items-start gap-2">
                                    <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                                    <span>Ejecución 100% persistente en backend (UTC). Puedes cerrar el navegador o apagar tu computador sin afectar el envío.</span>
                                </div>
                            </div>
                        )}

                        {/* Botones principales */}
                        <div className="flex flex-wrap gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => persistDraft(false)}
                                disabled={saving || publishing}
                                className="flex-1 py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                            >
                                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                                Guardar borrador
                            </button>

                            {publishMode === 'immediate' ? (
                                <button
                                    type="button"
                                    disabled={!canPublish || !liveValidation.ok || publishing || saving}
                                    onClick={() => setConfirmModalOpen(true)}
                                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#013388] hover:bg-[#00286d] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-40"
                                >
                                    {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                                    {publishing ? 'Publicando…' : 'Publicar ahora'}
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    disabled={!canPublish || !liveValidation.ok || publishing || saving}
                                    onClick={handleSchedule}
                                    className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-40"
                                >
                                    {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Calendar className="w-4 h-4" />}
                                    {publishing ? 'Programando…' : 'Programar publicación'}
                                </button>
                            )}
                        </div>

                        {!canPublish && (
                            <p className="text-[11px] text-amber-700">
                                Tu rol actual te permite crear y guardar borradores; un administrador o responsable de comunicaciones debe aprobar y publicar.
                            </p>
                        )}
                    </div>

                    {/* Estado real por destino tras publicar / programar */}
                    {lastSavedPost && lastSavedPost.targets?.length > 0 && lastSavedPost.status !== 'draft' && (
                        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs space-y-2">
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-700">Estado por cuenta</div>
                            {lastSavedPost.targets.map(t => {
                                const badge = STATUS_BADGES[t.status] || STATUS_BADGES.draft;
                                return (
                                    <div key={t.id || t.accountId} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                                        <div className="min-w-0">
                                            <div className="font-bold text-slate-800 truncate">{t.accountName || t.platform}</div>
                                            {t.errorMessage && <div className="text-[11px] text-rose-600 mt-0.5">{t.errorMessage}</div>}
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}>
                                                {badge.label}
                                            </span>
                                            {t.externalUrl && (
                                                <a href={t.externalUrl} target="_blank" rel="noreferrer" className="text-[#013388] hover:underline">
                                                    <ExternalLink className="w-3.5 h-3.5" />
                                                </a>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* Modal de confirmación de publicación inmediata */}
            {confirmModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
                        <h3 className="text-base font-bold text-slate-900">Confirmar publicación inmediata</h3>
                        <p className="text-xs text-slate-600">
                            Se creará un trabajo independiente en Meta para cada una de las siguientes cuentas:
                        </p>
                        <div className="space-y-1.5">
                            {selectedAccounts.map(acc => (
                                <div key={acc.id} className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs font-semibold text-slate-800">
                                    {acc.platform === 'facebook' ? <Facebook className="w-4 h-4 text-[#1877F2]" /> : <Instagram className="w-4 h-4 text-pink-600" />}
                                    <span>{acc.accountName}</span>
                                    <span className="ml-auto text-[10px] text-slate-500 uppercase">{FORMAT_META[format].label}</span>
                                </div>
                            ))}
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setConfirmModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700">
                                Cancelar
                            </button>
                            <button type="button" onClick={handlePublishNow} className="px-4 py-2 rounded-xl bg-[#013388] hover:bg-[#00286d] text-white text-xs font-bold flex items-center gap-1.5">
                                <Send className="w-3.5 h-3.5" /> Confirmar y publicar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Asistente IA de Copies */}
            <AiCopyAssistantModal
                isOpen={aiModalOpen}
                onClose={() => setAiModalOpen(false)}
                format={format}
                platforms={activePlatforms.length ? activePlatforms : ['facebook', 'instagram']}
                entity={selectedEntity}
                linkUrl={linkUrl}
                media={media}
                onApply={({ general, byPlatform, applyPerPlatform, aiMeta: meta }) => {
                    if (generalCopy) {
                        setCopyHistory(h => [{ text: generalCopy, savedAt: new Date().toISOString(), source: 'prev' }, ...h].slice(0, 15));
                    }
                    setGeneralCopy(general);
                    setAiMeta(meta);
                    if (applyPerPlatform && byPlatform) {
                        setCustomizeByPlatform(true);
                        if (byPlatform.facebook) setFbCopy(byPlatform.facebook);
                        if (byPlatform.instagram) setIgCopy(byPlatform.instagram);
                    }
                }}
            />

            {/* Modal Selector Unificado de Archivos */}
            <UnifiedMediaSelectorModal
                isOpen={mediaModalOpen}
                onClose={() => { setMediaModalOpen(false); setReplaceIndex(null); }}
                clubId={club?.id}
                acceptType={acceptMediaType}
                maxSelection={replaceIndex !== null ? 1 : (format === 'carousel' ? 10 : 1)}
                onSelect={handleMediaPicked}
            />

            {/* Modal Selector de Portada */}
            <UnifiedMediaSelectorModal
                isOpen={coverPickerOpen}
                onClose={() => setCoverPickerOpen(false)}
                clubId={club?.id}
                acceptType="image"
                maxSelection={1}
                onSelect={(items) => { if (items[0]?.url) setIgCoverUrl(items[0].url); }}
            />
        </div>
    );
};

export default PostComposer;
