import React, { useState } from 'react';
import {
    Facebook,
    Instagram,
    ChevronLeft,
    ChevronRight,
    Heart,
    MessageCircle,
    Send,
    Bookmark,
    ThumbsUp,
    Share2,
    Globe,
    MoreHorizontal,
    Link2,
    Eye,
    Info,
    ShieldAlert,
} from 'lucide-react';
import type { SocialFormat, SocialPlatform } from '../../../../lib/socialComposerSpec';
import { FORMAT_META, PLATFORM_CAPABILITIES } from '../../../../lib/socialComposerSpec';
import type { ComposerAccount, ComposerMediaItem } from './types';

interface SocialPreviewProps {
    platform: SocialPlatform;
    onPlatformChange: (p: SocialPlatform) => void;
    format: SocialFormat;
    copy: string;
    linkUrl?: string;
    media: ComposerMediaItem[];
    coverUrl?: string | null;
    account?: ComposerAccount | null;
    clubName?: string;
    clubAvatar?: string | null;
    showSafeZones?: boolean;
}

const renderRichCopy = (text: string) => {
    if (!text) return <span className="text-slate-400 italic">Tu copy aparecerá aquí en tiempo real…</span>;
    const tokens = text.split(/(#[\p{L}\p{N}_]+|@[\p{L}\p{N}_.]+)/gu);
    return tokens.map((tok, i) => {
        if (tok.startsWith('#') || tok.startsWith('@')) {
            return <span key={i} className="text-[#013388] font-medium">{tok}</span>;
        }
        return <React.Fragment key={i}>{tok}</React.Fragment>;
    });
};

export const SocialPreview: React.FC<SocialPreviewProps> = ({
    platform,
    onPlatformChange,
    format,
    copy,
    linkUrl,
    media,
    coverUrl,
    account,
    clubName = 'Club Rotario',
    clubAvatar,
    showSafeZones: initialSafeZones = true,
}) => {
    const [slideIdx, setSlideIdx] = useState(0);
    const [safeZones, setSafeZones] = useState(initialSafeZones);

    const safeIdx = media.length > 0 ? Math.min(slideIdx, media.length - 1) : 0;
    const currentMedia = media[safeIdx] || null;
    const cap = PLATFORM_CAPABILITIES[platform].formats[format];
    const displayName = account?.accountName || clubName;
    const displayHandle = account?.username || displayName.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const avatar = account?.avatar || clubAvatar || null;
    const isVertical = format === 'reel' || format === 'story';

    const linkHost = (() => {
        if (!linkUrl) return '';
        try { return new URL(linkUrl).hostname.replace(/^www\./, ''); } catch { return linkUrl; }
    })();

    return (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
            {/* Barra superior de selector de vista previa */}
            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                    <Eye className="w-4 h-4 text-[#013388]" />
                    <span>Vista previa interactiva</span>
                </div>
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => onPlatformChange('facebook')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                            platform === 'facebook'
                                ? 'bg-[#1877F2] text-white shadow-sm'
                                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                        }`}
                    >
                        <Facebook className="w-3.5 h-3.5" />
                        Facebook
                    </button>
                    <button
                        type="button"
                        onClick={() => onPlatformChange('instagram')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                            platform === 'instagram'
                                ? 'bg-gradient-to-r from-[#833AB4] via-[#FD1D1D] to-[#F77737] text-white shadow-sm'
                                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                        }`}
                    >
                        <Instagram className="w-3.5 h-3.5" />
                        Instagram
                    </button>
                </div>
            </div>

            {/* Aviso cuando el formato no es compatible con la red previsualizada */}
            {!cap?.supported ? (
                <div className="p-6 text-center space-y-3">
                    <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
                        <ShieldAlert className="w-5 h-5 text-amber-600" />
                    </div>
                    <div className="text-sm font-bold text-slate-800">
                        {PLATFORM_CAPABILITIES[platform].label} no admite «{FORMAT_META[format].label}»
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{cap?.reason}</p>
                    {cap?.alternative && (
                        <div className="text-xs text-[#013388] bg-blue-50/70 border border-blue-100 rounded-xl p-3 text-left">
                            <strong>Alternativa:</strong> {cap.alternative}
                        </div>
                    )}
                </div>
            ) : isVertical ? (
                /* ── Simulación vertical 9:16 para Reel e Historia ── */
                <div className="p-4 flex flex-col items-center gap-3 bg-slate-50/50">
                    <div className="w-full flex items-center justify-between text-xs text-slate-600 px-1">
                        <span className="font-semibold">
                            {format === 'reel' ? 'Simulador vertical 9:16 · Reel' : 'Simulador vertical 9:16 · Historia'}
                        </span>
                        <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={safeZones}
                                onChange={(e) => setSafeZones(e.target.checked)}
                                className="rounded border-slate-300 text-[#013388] focus:ring-[#013388]"
                            />
                            <span>Zonas seguras</span>
                        </label>
                    </div>

                    <div className="relative w-[260px] aspect-[9/16] rounded-[24px] overflow-hidden bg-slate-900 shadow-lg border-4 border-slate-800">
                        {currentMedia ? (
                            currentMedia.mediaType === 'video' ? (
                                <video
                                    key={currentMedia.url}
                                    src={currentMedia.url}
                                    poster={coverUrl || currentMedia.coverUrl || currentMedia.thumbUrl || undefined}
                                    controls
                                    playsInline
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                <img
                                    src={currentMedia.url}
                                    alt={currentMedia.filename || 'Vista previa'}
                                    className="w-full h-full object-cover"
                                />
                            )
                        ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 p-6 text-center gap-2">
                                <div className="text-xs font-semibold uppercase tracking-wider">Formato 9:16</div>
                                <p className="text-[11px] opacity-80">
                                    Sube o elige un {format === 'reel' ? 'video vertical MP4' : 'archivo vertical 1080 × 1920'}.
                                </p>
                            </div>
                        )}

                        {/* Guías de zonas seguras (superior 14% / inferior 24% / borde derecho) */}
                        {safeZones && (
                            <div className="pointer-events-none absolute inset-0">
                                <div className="absolute top-0 inset-x-0 h-[14%] bg-rose-500/20 border-b border-dashed border-rose-300/80 flex items-end justify-center pb-1">
                                    <span className="text-[9px] font-bold text-white bg-rose-600/80 px-1.5 py-0.5 rounded">
                                        Zona interfaz superior
                                    </span>
                                </div>
                                <div className="absolute bottom-0 inset-x-0 h-[24%] bg-rose-500/20 border-t border-dashed border-rose-300/80 flex items-start justify-center pt-1">
                                    <span className="text-[9px] font-bold text-white bg-rose-600/80 px-1.5 py-0.5 rounded">
                                        Zona texto / botones
                                    </span>
                                </div>
                                <div className="absolute right-0 top-[20%] bottom-[24%] w-[16%] bg-amber-500/15 border-l border-dashed border-amber-300/70" />
                            </div>
                        )}

                        {/* Cabecera simulada */}
                        <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between text-white drop-shadow">
                            <div className="flex items-center gap-2 min-w-0">
                                {avatar ? (
                                    <img src={avatar} alt="" className="w-7 h-7 rounded-full object-cover border border-white/70" />
                                ) : (
                                    <div className="w-7 h-7 rounded-full bg-[#013388] text-white text-[10px] font-bold flex items-center justify-center border border-white/70">
                                        {displayName.slice(0, 2).toUpperCase()}
                                    </div>
                                )}
                                <span className="text-[11px] font-semibold truncate">
                                    {platform === 'instagram' ? `@${displayHandle}` : displayName}
                                </span>
                            </div>
                            <MoreHorizontal className="w-4 h-4 opacity-90" />
                        </div>

                        {/* Pie de texto en Reel (no se pinta en Historia como caption de API) */}
                        {format === 'reel' && (
                            <div className="pointer-events-none absolute bottom-3 left-3 right-12 text-white text-[11px] leading-snug drop-shadow line-clamp-3">
                                {copy ? copy : <span className="opacity-70">Descripción del Reel…</span>}
                            </div>
                        )}
                        {format === 'story' && copy && (
                            <div className="pointer-events-none absolute inset-x-4 bottom-12 bg-black/55 backdrop-blur-sm text-white text-[11px] p-2 rounded-xl text-center">
                                <span className="block text-[9px] uppercase tracking-wider text-amber-300 font-bold mb-0.5">
                                    Guía de texto superpuesto (no enviado como pie)
                                </span>
                                {copy.slice(0, 120)}
                            </div>
                        )}
                    </div>
                </div>
            ) : platform === 'facebook' ? (
                /* ── Simulación Feed Facebook ── */
                <div className="p-4 bg-slate-50/40">
                    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                        {/* Encabezado de página */}
                        <div className="p-3 flex items-center justify-between">
                            <div className="flex items-center gap-2.5 min-w-0">
                                {avatar ? (
                                    <img src={avatar} alt="" className="w-9 h-9 rounded-full object-cover border border-slate-200" />
                                ) : (
                                    <div className="w-9 h-9 rounded-full bg-[#013388] text-white text-xs font-bold flex items-center justify-center">
                                        {displayName.slice(0, 2).toUpperCase()}
                                    </div>
                                )}
                                <div className="min-w-0">
                                    <div className="text-[13px] font-bold text-slate-900 truncate">{displayName}</div>
                                    <div className="text-[11px] text-slate-500 flex items-center gap-1">
                                        <span>Ahora</span>
                                        <span>·</span>
                                        <Globe className="w-3 h-3" />
                                    </div>
                                </div>
                            </div>
                            <MoreHorizontal className="w-4 h-4 text-slate-400" />
                        </div>

                        {/* Copy */}
                        <div className="px-3 pb-3 text-[13px] text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                            {renderRichCopy(copy)}
                        </div>

                        {/* Tarjeta de enlace */}
                        {format === 'link' && linkUrl && (
                            <div className="mx-3 mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg bg-blue-100 text-[#013388] flex items-center justify-center shrink-0">
                                    <Link2 className="w-5 h-5" />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold truncate">{linkHost}</div>
                                    <div className="text-xs font-bold text-slate-800 truncate">{linkUrl}</div>
                                    <div className="text-[11px] text-slate-500">Facebook leerá la tarjeta Open Graph al publicar</div>
                                </div>
                            </div>
                        )}

                        {/* Multimedia */}
                        {media.length > 0 && format !== 'text' && format !== 'link' && (
                            <div className="relative bg-slate-100">
                                {format === 'carousel' && media.length > 1 ? (
                                    <div className="grid grid-cols-2 gap-0.5">
                                        {media.slice(0, 4).map((m, idx) => (
                                            <div key={m.url + idx} className="relative aspect-square bg-slate-200 overflow-hidden">
                                                <img src={m.thumbUrl || m.url} alt="" className="w-full h-full object-cover" />
                                                {idx === 3 && media.length > 4 && (
                                                    <div className="absolute inset-0 bg-black/55 text-white font-bold text-lg flex items-center justify-center">
                                                        +{media.length - 4}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                ) : currentMedia?.mediaType === 'video' ? (
                                    <video
                                        key={currentMedia.url}
                                        src={currentMedia.url}
                                        poster={coverUrl || currentMedia.coverUrl || currentMedia.thumbUrl || undefined}
                                        controls
                                        className="w-full max-h-[340px] object-contain bg-black"
                                    />
                                ) : currentMedia ? (
                                    <img
                                        src={currentMedia.url}
                                        alt={currentMedia.filename || 'Vista previa'}
                                        className="w-full max-h-[340px] object-cover"
                                    />
                                ) : null}
                            </div>
                        )}

                        {/* Barra de acciones representativa (sin métricas ficticias) */}
                        <div className="px-3 py-2 border-t border-slate-100 grid grid-cols-3 text-slate-500 text-xs font-semibold">
                            <div className="flex items-center justify-center gap-1.5 py-1"><ThumbsUp className="w-3.5 h-3.5" /> Me gusta</div>
                            <div className="flex items-center justify-center gap-1.5 py-1"><MessageCircle className="w-3.5 h-3.5" /> Comentar</div>
                            <div className="flex items-center justify-center gap-1.5 py-1"><Share2 className="w-3.5 h-3.5" /> Compartir</div>
                        </div>
                    </div>
                </div>
            ) : (
                /* ── Simulación Feed Instagram ── */
                <div className="p-4 bg-slate-50/40">
                    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                        {/* Encabezado IG */}
                        <div className="px-3 py-2.5 flex items-center justify-between border-b border-slate-100">
                            <div className="flex items-center gap-2.5 min-w-0">
                                {avatar ? (
                                    <img src={avatar} alt="" className="w-8 h-8 rounded-full object-cover ring-2 ring-pink-500/40" />
                                ) : (
                                    <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#F77737] via-[#FD1D1D] to-[#833AB4] text-white text-[11px] font-bold flex items-center justify-center">
                                        {displayHandle.slice(0, 2).toUpperCase()}
                                    </div>
                                )}
                                <div className="min-w-0">
                                    <div className="text-xs font-bold text-slate-900 truncate">@{displayHandle}</div>
                                    <div className="text-[10px] text-slate-500 truncate">{displayName}</div>
                                </div>
                            </div>
                            <MoreHorizontal className="w-4 h-4 text-slate-400" />
                        </div>

                        {/* Lienzo multimedia con navegación de carrusel */}
                        <div className="relative bg-slate-100 aspect-square flex items-center justify-center overflow-hidden">
                            {currentMedia ? (
                                currentMedia.mediaType === 'video' ? (
                                    <video
                                        key={currentMedia.url}
                                        src={currentMedia.url}
                                        poster={coverUrl || currentMedia.coverUrl || currentMedia.thumbUrl || undefined}
                                        controls
                                        className="w-full h-full object-contain bg-black"
                                    />
                                ) : (
                                    <img
                                        src={currentMedia.url}
                                        alt={currentMedia.filename || 'Vista previa Instagram'}
                                        className="w-full h-full object-cover"
                                    />
                                )
                            ) : (
                                <div className="text-center p-6 text-slate-400 text-xs">
                                    Selecciona una imagen o video para previsualizar en Instagram.
                                </div>
                            )}

                            {media.length > 1 && (
                                <>
                                    <div className="absolute top-2.5 right-2.5 bg-slate-900/75 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                                        {safeIdx + 1}/{media.length}
                                    </div>
                                    {safeIdx > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setSlideIdx(i => Math.max(0, i - 1))}
                                            className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 text-slate-800 shadow flex items-center justify-center hover:bg-white"
                                        >
                                            <ChevronLeft className="w-4 h-4" />
                                        </button>
                                    )}
                                    {safeIdx < media.length - 1 && (
                                        <button
                                            type="button"
                                            onClick={() => setSlideIdx(i => Math.min(media.length - 1, i + 1))}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 text-slate-800 shadow flex items-center justify-center hover:bg-white"
                                        >
                                            <ChevronRight className="w-4 h-4" />
                                        </button>
                                    )}
                                    <div className="absolute bottom-2.5 inset-x-0 flex justify-center gap-1">
                                        {media.map((_, idx) => (
                                            <span
                                                key={idx}
                                                className={`w-1.5 h-1.5 rounded-full transition-all ${idx === safeIdx ? 'bg-blue-500 scale-110' : 'bg-white/75'}`}
                                            />
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>

                        {/* Iconos de interacción (sin métricas ficticias) */}
                        <div className="px-3 pt-2.5 pb-1 flex items-center justify-between text-slate-700">
                            <div className="flex items-center gap-3.5">
                                <Heart className="w-5 h-5" />
                                <MessageCircle className="w-5 h-5" />
                                <Send className="w-5 h-5" />
                            </div>
                            <Bookmark className="w-5 h-5" />
                        </div>

                        {/* Caption IG */}
                        <div className="px-3 pb-3 pt-1 text-[12px] text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                            <span className="font-bold mr-1.5">{displayHandle}</span>
                            {renderRichCopy(copy)}
                        </div>
                    </div>
                </div>
            )}

            {/* Nota discreta requerida por la especificación */}
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-500">
                <Info className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                <span>Simulación orientativa. La visualización final puede variar según la aplicación y el dispositivo.</span>
            </div>
        </div>
    );
};

export default SocialPreview;
