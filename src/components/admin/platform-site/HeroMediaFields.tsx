/**
 * Sitio web de Club Platform — «Recurso multimedia del Hero» (v4.1429.0)
 *
 * El apartado del contenedor «Portada» en «Páginas y contenido»: qué se ve en
 * la columna derecha (la ventana ilustrativa original, una imagen o un video),
 * en qué contenedor, con qué encuadre, cómo se reproduce y qué se ve en el
 * móvil, con una vista previa EN VIVO del mismo componente del sitio público
 * (`HeroMediaView`) en escritorio y en móvil.
 *
 * Todo vive en el borrador en memoria: nada llega al público hasta «Guardar
 * borrador» → «Publicar» (el sitio sigue mostrando lo último publicado). Los
 * archivos se suben a la Biblioteca de medios o se eligen de ella; aquí sólo
 * se guarda su dirección (y su id), nunca el archivo. «Quitar video» suelta la
 * asociación sin borrar nada de la Biblioteca. Lo no elegido se CONSERVA: volver
 * a la ventana original no borra el video ni la imagen configurados.
 *
 * Todos los componentes van FUERA del principal (regla del repositorio).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Film, Info, Loader2, Monitor, RotateCcw, Smartphone, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Campo, campo, btnSecundario, Toggle, ImageField } from '../programas/ui';
import MediaPicker from '../content-studio/MediaPicker';
import { uploadMediaFiles, VIDEO_ACCEPT } from '../../../lib/mediaUpload';
import { resolveEventVideo } from '../../../lib/eventVideo';
import HeroMediaView, { HeroOriginalWindow } from '../../platform-site/HeroMedia';
import { SITE_ACTION_BG } from '../../../lib/siteChrome';
import { DEFAULT_HERO_MEDIA, DEFAULT_HERO_VIDEO, HERO_ASPECTS, HERO_FITS, HERO_FRAMES, HERO_MOBILE, HERO_VISUALS, type HeroMedia, type HeroVideo } from '../../../lib/platformSiteSpec';

const EMPTY_IMG = { url: '', alt: '', focalX: 50, focalY: 50 };
/** Peso recomendado para la portada: más allá, se avisa (no se impide). */
const HEAVY_BYTES = 20 * 1024 * 1024;

export const formatBytes = (n: number) => (!n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`);
const formatDuration = (s: number) => { if (!Number.isFinite(s) || s <= 0) return ''; const m = Math.floor(s / 60); const r = Math.round(s % 60); return `${m}:${String(r).padStart(2, '0')}`; };
const extOf = (url: string) => (url.split('?')[0].match(/\.([a-z0-9]{2,4})$/i)?.[1] || '').toLowerCase();

/** Un grupo de opciones como tarjetas seleccionables (como «Tipo de contenido visual» de «Qué es»). */
const Opciones = ({ label, hint, value, options, onChange, disabled, cols = 3 }: { label: string; hint?: ReactNode; value: string; options: { id: string; label: string }[]; onChange: (v: string) => void; disabled?: boolean; cols?: number }) => (
    <Campo label={label} hint={hint}>
        <div className={`grid gap-2 ${cols === 4 ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-3'}`} role="radiogroup" aria-label={label}>
            {options.map(o => {
                const on = value === o.id;
                return <button key={o.id} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(o.id)} className={`rounded-xl border px-3 py-2.5 text-sm font-semibold text-left disabled:opacity-60 ${on ? 'border-rotary-blue bg-sky-50 text-rotary-blue' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}>{o.label}</button>;
            })}
        </div>
    </Campo>
);

/** Lo que el navegador lee del video elegido: duración y resolución. */
const useVideoMeta = (url: string, direct: boolean) => {
    const [meta, setMeta] = useState<{ duration: number; width: number; height: number; error: boolean } | null>(null);
    useEffect(() => {
        setMeta(null);
        if (!url || !direct) return;
        const v = document.createElement('video');
        v.preload = 'metadata'; v.muted = true;
        const done = () => setMeta({ duration: v.duration, width: v.videoWidth, height: v.videoHeight, error: false });
        const fail = () => setMeta({ duration: 0, width: 0, height: 0, error: true });
        v.addEventListener('loadedmetadata', done); v.addEventListener('error', fail);
        v.src = url;
        return () => { v.removeEventListener('loadedmetadata', done); v.removeEventListener('error', fail); v.removeAttribute('src'); v.load(); };
    }, [url, direct]);
    return meta;
};

/** La ficha del video elegido: nombre, tipo, duración, resolución, peso y avisos. */
const FichaVideo = ({ video }: { video: HeroVideo }) => {
    const resolved = video.url ? resolveEventVideo({ url: video.url }) : null;
    const direct = resolved?.provider === 'direct';
    const meta = useVideoMeta(video.url, direct);
    if (!video.url) return null;
    if (!resolved) return <p className="text-[11px] text-rose-600">Este enlace no es compatible: usa un archivo MP4 o WebM de la Biblioteca, o un enlace de YouTube o Vimeo. Al guardar se descartará.</p>;
    const ext = extOf(video.url);
    const avisos: string[] = [];
    if (direct && ext && !['mp4', 'webm', 'm4v'].includes(ext)) avisos.push(`El formato .${ext} puede no reproducirse en todos los navegadores: para la portada conviene MP4 (H.264) o WebM.`);
    if (video.size > HEAVY_BYTES) avisos.push(`El archivo pesa ${formatBytes(video.size)}: para no retrasar la página conviene comprimirlo (recomendado 3–8 MB).`);
    if (meta?.error) avisos.push('El navegador no pudo leer este video: en público se verá la imagen de portada o la ventana original.');
    if (meta && !meta.error && meta.duration > 60) avisos.push('El video dura más de un minuto: para la portada se recomiendan 20–40 segundos en bucle.');
    const filas: [string, string][] = [
        ['Archivo', video.fileName || decodeURIComponent(video.url.split('?')[0].split('/').pop() || '')],
        ['Tipo', resolved.provider === 'youtube' ? 'YouTube' : resolved.provider === 'vimeo' ? 'Vimeo' : (ext ? ext.toUpperCase() : 'Video')],
        ['Duración', meta && !meta.error ? formatDuration(meta.duration) : direct ? (meta ? '—' : 'leyendo…') : 'la del proveedor'],
        ['Resolución', meta && !meta.error && meta.width ? `${meta.width} × ${meta.height} px` : direct ? (meta ? '—' : 'leyendo…') : 'la del proveedor'],
        ['Tamaño', formatBytes(video.size) || (direct ? 'no registrado' : '—')],
    ];
    return (
        <div className="rounded-xl bg-gray-50 border border-gray-100 p-3 space-y-2" data-hero-video-ficha>
            <dl className="grid grid-cols-2 sm:grid-cols-5 gap-x-4 gap-y-1 text-xs">
                {filas.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-gray-500">{k}</dt><dd className="font-semibold text-gray-800 truncate" title={v}>{v}</dd></div>)}
            </dl>
            {avisos.map(a => <p key={a} className="text-[11px] text-amber-800 bg-amber-50 rounded-lg px-2 py-1">{a}</p>)}
        </div>
    );
};

/** Origen del video: subir a la Biblioteca, elegir de ella o pegar un enlace; y quitar la asociación. */
const OrigenVideo = ({ video, onChange, ro }: { video: HeroVideo; onChange: (v: HeroVideo) => void; ro: boolean }) => {
    const fileRef = useRef<HTMLInputElement>(null);
    const [picker, setPicker] = useState(false);
    const [subiendo, setSubiendo] = useState(false);
    const onFile = async (files: FileList | null) => {
        const file = files?.[0]; if (!file) return;
        // El tipo lo valida otra vez el servidor por sus bytes; aquí sólo se evita subir algo que no es video.
        if (!file.type.startsWith('video/')) { toast.error('Ese archivo no es un video. Usa MP4 (H.264) o WebM.'); return; }
        setSubiendo(true);
        try {
            const { uploaded, failed } = await uploadMediaFiles([file]);
            if (uploaded[0]?.url) { onChange({ ...video, url: uploaded[0].url, mediaId: uploaded[0].id || '', fileName: uploaded[0].filename || file.name, size: file.size }); toast.success('Video subido a la Biblioteca de medios. Se verá en público al publicar.'); }
            if (failed.length) toast.error(failed[0].reason || 'No se pudo subir el video.');
        } finally { setSubiendo(false); if (fileRef.current) fileRef.current.value = ''; }
    };
    return (
        <Campo label="Archivo de video" hint="Sube un archivo (queda en la Biblioteca de medios), elige uno de la Biblioteca o pega un enlace de YouTube o Vimeo. Recomendado: MP4 H.264, 1920 × 1080, 16:9, 20–40 s, 30 FPS, 3–8 MB.">
            <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                    <input ref={fileRef} type="file" accept={VIDEO_ACCEPT} className="hidden" onChange={e => onFile(e.target.files)} />
                    <button type="button" className={btnSecundario} disabled={ro || subiendo} onClick={() => fileRef.current?.click()}>{subiendo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} {subiendo ? 'Subiendo…' : video.url ? 'Reemplazar video' : 'Subir video'}</button>
                    <button type="button" className={btnSecundario} disabled={ro} onClick={() => setPicker(true)}><Film className="w-4 h-4" /> Biblioteca de medios</button>
                    {video.url ? <button type="button" className={btnSecundario} disabled={ro} onClick={() => onChange({ ...video, url: '', mediaId: '', fileName: '', size: 0 })} title="Quita el video de la portada. El archivo sigue en la Biblioteca de medios."><X className="w-4 h-4" /> Quitar video</button> : null}
                </div>
                <input className={campo} placeholder="https://…/video.mp4 · https://www.youtube.com/watch?v=… · https://vimeo.com/…" value={video.url} disabled={ro} onChange={e => onChange({ ...video, url: e.target.value, mediaId: '', fileName: '', size: 0 })} aria-label="Dirección del video" />
                <FichaVideo video={video} />
            </div>
            <MediaPicker isOpen={picker} onClose={() => setPicker(false)} maxSelection={1} mediaType="video" onSelect={(items: any[]) => {
                const it = items[0];
                if (it?.url) onChange({ ...video, url: it.url, mediaId: it.id || '', fileName: it.filename || '', size: Number(it.size) || 0 });
                setPicker(false);
            }} />
        </Campo>
    );
};

/** El encuadre: dónde se ancla el recurso cuando «Cubrir» lo recorta. */
const Encuadre = ({ media, set, ro }: { media: HeroMedia; set: (k: keyof HeroMedia, v: any) => void; ro: boolean }) => (
    <div className="grid sm:grid-cols-2 gap-3">
        {([['focalX', 'Encuadre horizontal', 'Izquierda', 'Derecha'], ['focalY', 'Encuadre vertical', 'Arriba', 'Abajo']] as const).map(([k, label, a, b]) => (
            <Campo key={k} label={`${label}: ${media[k]} %`} hint={`${a} ← → ${b}. Sólo se nota con «Cubrir».`}>
                <input type="range" min={0} max={100} step={5} className="w-full accent-rotary-blue" value={media[k]} disabled={ro} onChange={e => set(k, Number(e.target.value))} aria-label={label} />
            </Campo>
        ))}
    </div>
);

/** Vista previa EN VIVO del recurso, con el mismo componente del sitio, sobre el fondo de la portada. */
const VistaPrevia = ({ visual, image, video, media, accentHex, onRestore, ro }: { visual: string; image: any; video: HeroVideo; media: HeroMedia; accentHex: string; onRestore: () => void; ro: boolean }) => {
    const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
    const pv = visual === 'video' ? (video.url ? 'video' : 'video-pending') : visual;
    const resumen = visual === 'video' ? [video.autoplay ? 'Reproducción automática' : 'Reproducción al pulsar', video.loop ? 'Bucle continuo' : 'Sin bucle', 'Sin sonido', video.controls ? 'Controles nativos' : [video.playButton ? 'botón de pausa' : '', video.allowUnmute ? 'botón de sonido' : ''].filter(Boolean).join(' y ') || 'Sin mandos visibles'].join(' · ') : visual === 'image' ? 'Imagen fija' : visual === 'none' ? 'Sin recurso: la portada se centra' : 'Ventana ilustrativa original';
    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-gray-800">Vista previa del componente</p>
                <div className="flex gap-1" role="tablist" aria-label="Dispositivo de la vista previa">
                    {([['desktop', 'Escritorio', Monitor], ['mobile', 'Móvil', Smartphone]] as const).map(([id, l, Icon]) => (
                        <button key={id} type="button" role="tab" aria-selected={device === id} onClick={() => setDevice(id)} className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold border ${device === id ? 'bg-rotary-blue text-white border-rotary-blue' : 'bg-white text-gray-700 border-gray-200'}`}><Icon className="w-3.5 h-3.5" /> {l}</button>
                    ))}
                </div>
            </div>
            <div className="rounded-2xl p-5 sm:p-8" style={SITE_ACTION_BG as React.CSSProperties} data-hero-preview={device}>
                <div className={device === 'mobile' ? 'max-w-[300px] mx-auto' : 'max-w-xl mx-auto'}>
                    {visual === 'none' ? <p className="text-white/80 text-sm text-center py-10">Sin recurso multimedia: el texto de la portada ocupa todo el ancho.</p> : (
                        <HeroMediaView key={device} visual={pv} image={image?.url ? { ...image, placeholder: false } : { ...EMPTY_IMG, placeholder: true }} video={pv === 'video' ? { ...video, poster: video.poster?.url ? video.poster : null } : null}
                            media={{ ...media, mobileImage: media.mobile === 'image' && media.mobileImage?.url ? media.mobileImage : null }} accentHex={accentHex} fallback={<HeroOriginalWindow accentHex={accentHex} />} forceMobile={device === 'mobile'} />
                    )}
                </div>
            </div>
            <p className="text-[11px] text-gray-500">{resumen}{media.aspect !== 'auto' ? ` · ${media.aspect}` : ''}. Para ver la portada completa en escritorio, tableta y móvil, guarda el borrador y abre «Vista previa».</p>
            {visual !== 'product' ? <button type="button" className={`${btnSecundario} w-full justify-center`} disabled={ro} onClick={onRestore}><RotateCcw className="w-4 h-4" /> Restaurar ventana original</button> : null}
        </div>
    );
};

export interface HeroMediaFieldsProps {
    content: any;
    set: (path: string, v: any) => void;
    ro: boolean;
    accentHex: string;
}

/** El apartado completo. `set` escribe en el borrador del contenedor («content.…»). */
const HeroMediaFields = ({ content, set, ro, accentHex }: HeroMediaFieldsProps) => {
    const visual: string = content.visual || 'product';
    const video: HeroVideo = { ...DEFAULT_HERO_VIDEO, ...(content.video || {}), poster: { ...EMPTY_IMG, ...(content.video?.poster || {}) } };
    const media: HeroMedia = { ...DEFAULT_HERO_MEDIA, ...(content.media || {}), mobileImage: { ...EMPTY_IMG, ...(content.media?.mobileImage || {}) } };
    const image = { ...EMPTY_IMG, ...(content.image || {}) };
    const setVideo = (v: HeroVideo) => set('content.video', v);
    const setV = (k: keyof HeroVideo, x: any) => setVideo({ ...video, [k]: x });
    const setM = (k: keyof HeroMedia, x: any) => set('content.media', { ...media, [k]: x });
    const onMedia = visual === 'image' || visual === 'video';
    const mobileOptions = HERO_MOBILE.filter(o => visual === 'video' || o.id !== 'poster');

    return (
        <section className="rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-5" aria-labelledby="hero-media-titulo" data-hero-media-fields>
            <div>
                <h3 id="hero-media-titulo" className="text-base font-bold text-gray-900">Recurso multimedia del Hero</h3>
                <p className="text-xs text-gray-500 mt-0.5">La columna derecha de la portada. Cambiar de tipo no borra lo configurado en los otros; nada llega al sitio público hasta publicar.</p>
            </div>

            <Opciones label="Tipo de recurso multimedia" value={visual} options={HERO_VISUALS} onChange={v => set('content.visual', v)} disabled={ro} cols={4}
                hint="La ventana ilustrativa es un esquema del panel: no es una captura ni muestra cifras." />

            {visual === 'image' ? (
                <ImageField label="Imagen personalizada" value={image.url} onChange={url => set('content.image', { ...image, url })} alt={image.alt} onAlt={alt => set('content.image', { ...image, alt })}
                    hint="WebP, AVIF, PNG o JPEG. Sólo capturas e imágenes reales. El texto alternativo es obligatorio." />
            ) : null}

            {visual === 'video' ? (<>
                <OrigenVideo video={video} onChange={setVideo} ro={ro} />
                <ImageField label="Imagen de portada (poster)" value={video.poster?.url || ''} onChange={url => setV('poster', { ...video.poster, url })} alt={video.poster?.alt || ''} onAlt={alt => setV('poster', { ...video.poster, alt })}
                    hint="Se ve mientras el video carga, si el navegador bloquea la reproducción automática o si el video falla. Recomendada: una captura de la plataforma en 1920 × 1080. Sin portada, el respaldo es la ventana original." />
                <Campo label="Descripción accesible del video" hint="La anuncian los lectores de pantalla."><input className={campo} maxLength={120} value={video.title} disabled={ro} placeholder="Demostración de Club Platform" onChange={e => setV('title', e.target.value)} /></Campo>
            </>) : null}

            {onMedia ? (<>
                <Opciones label="Estilo del contenedor multimedia" value={media.frame} options={HERO_FRAMES} onChange={v => setM('frame', v)} disabled={ro}
                    hint={media.frame === 'browser' ? 'Conserva la barra, los indicadores, los bordes, la sombra y las proporciones de la ventana original: el recurso reemplaza sólo la ilustración interna.' : media.frame === 'clean' ? 'Bordes redondeados y sombra, sin barra de navegador. Úsalo si el video ya trae su propio marco, para no duplicarlo.' : 'El recurso solo, sin elementos decorativos.'} />
                <div className="grid sm:grid-cols-2 gap-3">
                    <Campo label="Relación de aspecto"><select className={campo} value={media.aspect} disabled={ro} onChange={e => setM('aspect', e.target.value)}>{HERO_ASPECTS.filter(a => visual === 'image' || a.id !== 'auto').map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Campo>
                    <Campo label="Ajuste del contenido"><select className={campo} value={media.fit} disabled={ro || media.aspect === 'auto'} onChange={e => setM('fit', e.target.value)}>{HERO_FITS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Campo>
                </div>
                {media.aspect !== 'auto' && media.fit === 'cover' ? <Encuadre media={media} set={setM} ro={ro} /> : null}
            </>) : null}

            {visual === 'video' ? (
                <div className="space-y-3">
                    <p className="text-sm font-semibold text-gray-800">Comportamiento de reproducción</p>
                    <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
                        <Toggle checked={video.autoplay} onChange={x => setV('autoplay', x)} label="Reproducción automática" hint="Siempre sin sonido. Si el navegador bloquea el inicio, se ve la imagen de portada y el video arranca con el primer toque o desplazamiento." />
                        <Toggle checked={video.loop} onChange={x => setV('loop', x)} label="Reproducir en bucle" />
                        <Toggle checked={video.alwaysPlay} onChange={x => setV('alwaysPlay', x)} label="Reproducir siempre" hint="También si el dispositivo pide «Reducir movimiento» o ahorrar datos. Desactivado, en esos casos el video espera quieto." />
                        <Toggle checked={video.pauseOffscreen} onChange={x => setV('pauseOffscreen', x)} label="Pausar cuando salga del área visible" hint="Ahorra datos y batería; se reanuda solo al volver." />
                    </div>
                    {/* v4.1430 (pedido del cliente): de fábrica, ningún mando visible y sin sonido. Quedan aquí para habilitarlos más adelante. */}
                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-3" data-hero-video-mandos>
                        <div>
                            <p className="text-sm font-semibold text-gray-800">Mandos del video</p>
                            <p className="text-[11px] text-gray-500">Por ahora desactivados: el video se ve siempre en reproducción, en bucle y sin sonido, sin botones de pausa ni de sonido. Actívalos sólo si se necesitan.</p>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
                            <Toggle checked={video.playButton} onChange={x => setV('playButton', x)} label="Botón de pausa y reproducción" hint="Discreto, abajo a la izquierda." />
                            <Toggle checked={video.allowUnmute} onChange={x => setV('allowUnmute', x)} label="Botón para activar el sonido" hint="Discreto, abajo a la derecha. El video siempre arranca sin sonido." />
                            <Toggle checked={video.controls} onChange={x => setV('controls', x)} label="Controles del reproductor" hint="Línea de tiempo y volumen del navegador; reemplaza a los dos botones." />
                        </div>
                    </div>
                    <p className="text-[11px] text-gray-500 flex gap-1.5"><Info className="w-3.5 h-3.5 shrink-0 mt-px" /> Se reproduce siempre dentro de la página (nunca a pantalla completa automática) y el texto y los botones de la portada no esperan al video.</p>
                </div>
            ) : null}

            {onMedia ? (
                <div className="space-y-3">
                    <Campo label="En dispositivos móviles" hint={media.mobile === 'poster' ? 'En el móvil no se descarga el video: se ve la imagen de portada.' : media.mobile === 'image' ? 'En el móvil se ve esta imagen en lugar del recurso (no se descarga el video).' : 'El mismo recurso, a todo el ancho bajo el texto, sin desplazamiento horizontal.'}>
                        <select className={campo} value={mobileOptions.some(o => o.id === media.mobile) ? media.mobile : 'same'} disabled={ro} onChange={e => setM('mobile', e.target.value)}>{mobileOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
                    </Campo>
                    {media.mobile === 'image' ? <ImageField label="Imagen alternativa para móviles" value={media.mobileImage?.url || ''} onChange={url => setM('mobileImage', { ...media.mobileImage, url })} alt={media.mobileImage?.alt || ''} onAlt={alt => setM('mobileImage', { ...media.mobileImage, alt })} hint="Con la misma relación de aspecto que el recurso. El texto alternativo es obligatorio." /> : null}
                </div>
            ) : null}

            <VistaPrevia visual={visual} image={image} video={video} media={media} accentHex={accentHex} ro={ro} onRestore={() => set('content.visual', 'product')} />
        </section>
    );
};

export default HeroMediaFields;
