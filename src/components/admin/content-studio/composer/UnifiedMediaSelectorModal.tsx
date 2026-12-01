import React, { useState, useEffect, useCallback } from 'react';
import {
    X,
    Search,
    Upload,
    Image as ImageIcon,
    Video,
    Sparkles,
    Layers,
    FolderKanban,
    Newspaper,
    Calendar,
    CheckCircle2,
    Loader2,
    BarChart3,
} from 'lucide-react';
import { toast } from 'sonner';
import { uploadMediaFiles, IMAGE_ACCEPT, VIDEO_ACCEPT } from '../../../../lib/mediaUpload';
import { formatBytes, formatDuration } from '../../../../lib/socialComposerSpec';
import { composerApi } from './composerApi';
import type { ComposerMediaItem } from './types';

interface UnifiedMediaSelectorModalProps {
    isOpen: boolean;
    onClose: () => void;
    clubId?: string | null;
    acceptType?: 'all' | 'image' | 'video';
    maxSelection?: number;
    onSelect: (items: ComposerMediaItem[]) => void;
}

const SOURCE_TABS = [
    { id: 'all',          label: 'Todos',       icon: Layers },
    { id: 'library',      label: 'Biblioteca',  icon: ImageIcon },
    { id: 'reels',        label: 'Reels IA',    icon: Video },
    { id: 'ai_posts',     label: 'Piezas IA',   icon: Sparkles },
    { id: 'infographics', label: 'Infografías', icon: BarChart3 },
    { id: 'projects',     label: 'Proyectos',   icon: FolderKanban },
    { id: 'events',       label: 'Eventos',     icon: Calendar },
    { id: 'news',         label: 'Noticias',    icon: Newspaper },
];

export const UnifiedMediaSelectorModal: React.FC<UnifiedMediaSelectorModalProps> = ({
    isOpen,
    onClose,
    clubId,
    acceptType = 'all',
    maxSelection = 10,
    onSelect,
}) => {
    const [source, setSource] = useState('all');
    const [search, setSearch] = useState('');
    const [items, setItems] = useState<ComposerMediaItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [selectedUrls, setSelectedUrls] = useState<string[]>([]);

    const loadItems = useCallback(async () => {
        if (!isOpen) return;
        setLoading(true);
        try {
            const res = await composerApi.getMediaSources({
                source,
                q: search,
                type: acceptType === 'all' ? '' : acceptType,
            });
            setItems(res.items || []);
        } catch (err: any) {
            toast.error(err.message || 'No se pudieron cargar los archivos');
        } finally {
            setLoading(false);
        }
    }, [isOpen, source, search, acceptType]);

    useEffect(() => {
        if (!isOpen) {
            setSelectedUrls([]);
            return;
        }
        const timer = setTimeout(loadItems, 200);
        return () => clearTimeout(timer);
    }, [isOpen, loadItems]);

    if (!isOpen) return null;

    const toggleSelect = (url: string) => {
        setSelectedUrls(prev => {
            if (prev.includes(url)) return prev.filter(u => u !== url);
            if (maxSelection === 1) return [url];
            if (prev.length >= maxSelection) {
                toast.info(`Máximo ${maxSelection} archivos para este formato`);
                return prev;
            }
            return [...prev, url];
        });
    };

    const handleUploadFiles = async (fileList: FileList | null) => {
        if (!fileList || !fileList.length) return;
        setUploading(true);
        try {
            const files = Array.from(fileList);
            const res = await uploadMediaFiles(files, { clubId: clubId || undefined });
            if (res.failed.length) {
                toast.error(`Algunos archivos fallaron: ${res.failed.map(f => `${f.name} (${f.reason})`).join(', ')}`);
            }
            if (res.uploaded.length) {
                const newItems: ComposerMediaItem[] = res.uploaded.map(u => ({
                    mediaId: u.id,
                    url: u.url,
                    originalUrl: u.url,
                    thumbUrl: u.url,
                    filename: u.filename,
                    mediaType: u.type === 'video' ? 'video' : 'image',
                    sourceType: 'upload',
                    sourceLabel: 'Subido desde equipo',
                }));
                onSelect(newItems);
                onClose();
                toast.success(`${res.uploaded.length} archivo(s) cargado(s) y registrado(s) en la Biblioteca`);
            }
        } catch (err: any) {
            toast.error(err.message || 'Error al subir archivo');
        } finally {
            setUploading(false);
        }
    };

    const handleConfirm = () => {
        const chosen = selectedUrls
            .map(url => items.find(i => i.url === url))
            .filter(Boolean) as ComposerMediaItem[];
        if (!chosen.length) return;
        onSelect(chosen);
        onClose();
    };

    const acceptAttr = acceptType === 'image'
        ? IMAGE_ACCEPT
        : acceptType === 'video'
        ? VIDEO_ACCEPT
        : `${IMAGE_ACCEPT},${VIDEO_ACCEPT}`;

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                        <h2 className="text-base font-bold text-slate-900">Seleccionar contenido multimedia</h2>
                        <p className="text-xs text-slate-500">
                            Reutiliza archivos existentes sin duplicar almacenamiento o sube nuevos desde tu equipo.
                        </p>
                    </div>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Filtros de fuente + buscador + subida */}
                <div className="px-6 py-3 border-b border-slate-100 bg-slate-50/70 space-y-3">
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        {SOURCE_TABS.map(tab => {
                            const Icon = tab.icon;
                            const active = source === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setSource(tab.id)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${
                                        active
                                            ? 'bg-[#013388] text-white shadow-sm'
                                            : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    <Icon className="w-3.5 h-3.5" />
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <div className="relative flex-1 min-w-[200px]">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Buscar por nombre, proyecto, evento o noticia…"
                                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-[#013388]"
                            />
                        </div>
                        <label className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-sm">
                            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                            <span>{uploading ? 'Subiendo…' : 'Subir desde equipo'}</span>
                            <input
                                type="file"
                                multiple={maxSelection > 1}
                                accept={acceptAttr}
                                onChange={(e) => handleUploadFiles(e.target.files)}
                                className="hidden"
                                disabled={uploading}
                            />
                        </label>
                    </div>
                </div>

                {/* Grid de resultados */}
                <div className="flex-1 overflow-y-auto p-6">
                    {loading ? (
                        <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
                            <Loader2 className="w-6 h-6 animate-spin text-[#013388]" />
                            <span className="text-xs">Cargando archivos del ecosistema…</span>
                        </div>
                    ) : items.length === 0 ? (
                        <div className="py-16 text-center text-slate-500 text-sm">
                            No se encontraron archivos compatibles en esta fuente.
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                            {items.map(item => {
                                const isSel = selectedUrls.includes(item.url);
                                const selOrder = selectedUrls.indexOf(item.url) + 1;
                                return (
                                    <button
                                        key={item.id || item.url}
                                        type="button"
                                        onClick={() => toggleSelect(item.url)}
                                        className={`group text-left rounded-xl border overflow-hidden transition-all bg-white ${
                                            isSel ? 'border-[#013388] ring-2 ring-[#013388]/30 shadow-md' : 'border-slate-200 hover:border-slate-300'
                                        }`}
                                    >
                                        <div className="relative aspect-square bg-slate-100 overflow-hidden">
                                            {item.mediaType === 'video' ? (
                                                item.thumbUrl ? (
                                                    <img src={item.thumbUrl} alt="" className="w-full h-full object-cover" />
                                                ) : (
                                                    <video src={item.url} muted className="w-full h-full object-cover" />
                                                )
                                            ) : (
                                                <img src={item.thumbUrl || item.url} alt="" className="w-full h-full object-cover" />
                                            )}

                                            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-bold uppercase">
                                                {item.mediaType === 'video' ? `Video ${item.durationSec ? formatDuration(item.durationSec) : ''}` : 'Foto'}
                                            </span>

                                            {isSel && (
                                                <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#013388] text-white text-xs font-bold flex items-center justify-center shadow">
                                                    {maxSelection > 1 ? selOrder : <CheckCircle2 className="w-4 h-4" />}
                                                </div>
                                            )}
                                        </div>
                                        <div className="p-2 space-y-0.5">
                                            <div className="text-[11px] font-semibold text-slate-800 truncate">{item.filename || 'Archivo'}</div>
                                            <div className="text-[10px] text-slate-500 flex items-center justify-between gap-1">
                                                <span className="truncate">{item.sourceLabel || item.sourceType}</span>
                                                {item.sizeBytes ? <span>{formatBytes(item.sizeBytes)}</span> : null}
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
                    <span className="text-xs text-slate-600 font-medium">
                        {selectedUrls.length} seleccionado(s) {maxSelection > 1 ? `(máx. ${maxSelection})` : ''}
                    </span>
                    <div className="flex gap-2">
                        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700">
                            Cancelar
                        </button>
                        <button
                            type="button"
                            onClick={handleConfirm}
                            disabled={selectedUrls.length === 0}
                            className="px-4 py-2 rounded-xl bg-[#013388] hover:bg-[#00286d] text-white text-xs font-bold disabled:opacity-40"
                        >
                            Agregar al compositor
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default UnifiedMediaSelectorModal;
