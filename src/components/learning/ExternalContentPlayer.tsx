/**
 * External Content Player (v4.1382.0) — el reproductor de contenidos externos del LMS.
 *
 * Muestra DENTRO del curso un video o un documento que vive en un repositorio
 * ajeno (Google Drive, YouTube, Vimeo). El archivo nunca pasa por la
 * plataforma: el iframe lo pide directo al proveedor.
 *
 * · Sólo carga hosts de la lista (`isAllowedEmbedUrl`): si la URL no es de un
 *   proveedor autorizado, no hay iframe.
 * · Carga diferida: el iframe se monta cuando el reproductor entra en
 *   pantalla (o, con `clickToLoad`, cuando la persona lo pide).
 * · Los controles son los del proveedor: no se reemplazan.
 * · Un iframe de otro origen NO avisa si el archivo falló ni cuánto se vio.
 *   Por eso siempre hay una salida «Abrir en …» y nada aquí marca una lección
 *   como completada.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, FileText, Loader2, Play } from 'lucide-react';
import { EXTERNAL_PROVIDERS, EXTERNAL_STATUSES, isAllowedEmbedUrl, type ExternalProvider, type ExternalStatus } from '../../lib/externalContent';

interface Props {
    embedUrl: string | null;
    title: string;
    provider?: ExternalProvider | string | null;
    /** Último estado conocido del archivo. Con uno que se SABE que no carga, no se intenta el visor. */
    status?: ExternalStatus | string | null;
    openUrl?: string | null;
    /** 'video' (16:9, lo decide el contenedor) o 'document' (visor alto). */
    variant?: 'video' | 'document';
    clickToLoad?: boolean;
    className?: string;
}

const BLOCKING = ['needs_permission', 'not_found', 'invalid'];

const ExternalContentPlayer = ({ embedUrl, title, provider, status, openUrl, variant = 'video', clickToLoad = false, className = '' }: Props) => {
    const box = useRef<HTMLDivElement | null>(null);
    const [visible, setVisible] = useState(false);
    const [wanted, setWanted] = useState(!clickToLoad);
    const [loaded, setLoaded] = useState(false);
    const [slow, setSlow] = useState(false);

    useEffect(() => { setLoaded(false); setSlow(false); setWanted(!clickToLoad); }, [embedUrl, clickToLoad]);
    useEffect(() => {
        const el = box.current;
        if (!el || visible) return;
        if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
        const io = new IntersectionObserver((entries) => { if (entries.some(e => e.isIntersecting)) { setVisible(true); io.disconnect(); } }, { rootMargin: '200px' });
        io.observe(el);
        return () => io.disconnect();
    }, [visible]);
    const mount = visible && wanted;
    useEffect(() => {
        if (!mount || loaded) return;
        const t = setTimeout(() => setSlow(true), 12000);
        return () => clearTimeout(t);
    }, [mount, loaded, embedUrl]);

    const providerLabel = EXTERNAL_PROVIDERS[provider as ExternalProvider]?.label || 'el proveedor';
    const st = status ? EXTERNAL_STATUSES[status as ExternalStatus] : null;
    const allowed = isAllowedEmbedUrl(embedUrl);
    const blocked = !allowed || BLOCKING.includes(String(status || ''));
    const size = variant === 'document' ? 'h-[75vh] min-h-[420px]' : 'h-full';
    const abrir = openUrl ? <a href={openUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-white text-gray-900 px-4 py-2 text-sm font-bold"><ExternalLink className="w-4 h-4" /> Abrir en {providerLabel}</a> : null;

    if (blocked) return (
        <div ref={box} className={`w-full ${size} bg-gray-900 text-white flex items-center justify-center p-6 ${className}`} role="status">
            <div className="max-w-md text-center">
                <AlertTriangle className="w-9 h-9 mx-auto text-amber-300" />
                <p className="text-sm font-bold mt-3">{st?.label || 'Este contenido no se puede mostrar aquí'}</p>
                <p className="text-xs text-white/70 mt-1">Este contenido está alojado en {providerLabel} y en este momento no se puede mostrar dentro del curso.</p>
                {abrir ? <div className="mt-4">{abrir}</div> : null}
            </div>
        </div>
    );

    return (
        <div ref={box} className={`relative w-full ${size} bg-black ${className}`}>
            {mount ? <iframe key={embedUrl || ''} title={title} src={embedUrl || undefined} className="absolute inset-0 w-full h-full border-0" loading="lazy" onLoad={() => setLoaded(true)} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen /> : null}
            {!wanted ? (
                <button type="button" onClick={() => setWanted(true)} className="absolute inset-0 w-full h-full flex flex-col items-center justify-center gap-3 text-white bg-gradient-to-b from-gray-800 to-gray-950 hover:from-gray-700" aria-label={`Cargar ${variant === 'document' ? 'el documento' : 'el video'}: ${title}`}>
                    <span className="w-16 h-16 rounded-full border-2 border-white/70 flex items-center justify-center">{variant === 'document' ? <FileText className="w-7 h-7" /> : <Play className="w-7 h-7 ml-1" />}</span>
                    <span className="text-sm font-semibold">{variant === 'document' ? 'Abrir el documento' : 'Cargar el video'}</span>
                    <span className="text-[11px] text-white/60">Alojado en {providerLabel}</span>
                </button>
            ) : null}
            {mount && !loaded ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/70 text-sm pointer-events-none" role="status" aria-live="polite">
                    <span className="inline-flex items-center gap-2"><Loader2 className="w-5 h-5 animate-spin" /> Cargando desde {providerLabel}…</span>
                    {slow && openUrl ? <a href={openUrl} target="_blank" rel="noopener noreferrer" className="pointer-events-auto inline-flex items-center gap-1 text-xs font-semibold text-sky-300 underline">¿Tarda demasiado? Ábrelo en {providerLabel}</a> : null}
                </div>
            ) : null}
        </div>
    );
};

export default ExternalContentPlayer;
