/**
 * Sitio web de Club Platform — el recurso multimedia de la portada (v4.1429.0)
 *
 * La columna derecha del Hero: la ventana ilustrativa original, una imagen
 * personalizada o un video personalizado, dentro de uno de tres contenedores:
 *   · `browser`: el MISMO marco de la ventana original (`BrowserFrame`); el
 *     recurso reemplaza SÓLO la ilustración interna;
 *   · `clean`: bordes redondeados y sombra, sin barra de navegador (para un
 *     video que ya trae su propio marco: nunca dos barras);
 *   · `none`: el recurso solo, sin decoración.
 *
 * Nunca un hueco, un reproductor roto ni un mensaje técnico en público: si el
 * video o la imagen no cargan, se ve la portada del video; sin portada, la
 * ventana ilustrativa original (`fallback`).
 *
 * Rendimiento: el espacio se reserva por la relación de aspecto (sin saltos);
 * el `<video>` se monta al acercarse a la pantalla, así nunca retrasa el
 * título, la descripción ni los botones; con «Reducir movimiento» o con el
 * ahorro de datos del navegador, la portada espera quieta con un botón para
 * reproducir. Siempre `playsInline`: nunca pantalla completa automática.
 *
 * Todos los componentes van FUERA del principal (regla del repositorio).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Image as ImageIcon, Pause, Play, Video as VideoIcon, Volume2, VolumeX } from 'lucide-react';
import { resolveEventVideo } from '../../lib/eventVideo';
import { ambientEmbedUrlFor, BrowserFrame, embedUrlFor, tellPlayer } from './InstitutionalVideo';
import PlatformIcon from './PlatformIcon';
import type { HeroImage, HeroMedia as HeroMediaConfig, HeroVideo } from '../../lib/platformSiteSpec';

const ASPECT: Record<string, string> = { '16:9': 'aspect-video', '4:3': 'aspect-[4/3]', '1:1': 'aspect-square' };
const MOBILE_QUERY = '(max-width: 767px)';
const LOAD_TIMEOUT_MS = 12_000;

const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** El navegador pidió ahorrar datos o la conexión es muy lenta: no se reproduce solo. */
export const constrainedConnection = (): boolean => {
    if (typeof navigator === 'undefined') return false;
    const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    return Boolean(c?.saveData) || ['slow-2g', '2g'].includes(String(c?.effectiveType || ''));
};

/** ¿Pantalla de móvil? `forced` lo fija desde la vista previa del editor. */
const useIsMobile = (forced?: boolean) => {
    const [mobile, setMobile] = useState(() => forced ?? (typeof window !== 'undefined' && Boolean(window.matchMedia?.(MOBILE_QUERY).matches)));
    useEffect(() => {
        if (forced !== undefined) { setMobile(forced); return; }
        const mq = window.matchMedia?.(MOBILE_QUERY); if (!mq) return;
        const on = () => setMobile(mq.matches);
        mq.addEventListener?.('change', on);
        return () => mq.removeEventListener?.('change', on);
    }, [forced]);
    return mobile;
};

/**
 * La ventana ilustrativa ORIGINAL (antes `ProductVisual` de `PlatformSiteView`):
 * representación ESQUEMÁTICA del panel —barra lateral de módulos, tres tarjetas
 * y una curva—. Sin cifras, sin nombres de clubes, sin datos: no es una captura.
 * Es la portada de fábrica y el respaldo de cualquier recurso que no cargue.
 */
export const HeroOriginalWindow = ({ accentHex }: { accentHex: string }) => (
    <div role="img" aria-label="Representación esquemática del panel de Club Platform: módulos de sitios web, contenidos y analítica">
        {/* v4.1384: el marco es `BrowserFrame`, el MISMO que el video institucional de «Qué es». */}
        <BrowserFrame accentHex={accentHex} hidden>
            <div className="flex">
                <div className="w-12 shrink-0 border-r border-gray-100 py-4 flex flex-col items-center gap-4 text-gray-300">
                    {['layout', 'globe', 'file', 'chart', 'megaphone', 'shield'].map((i, n) => <span key={i} className={n === 3 ? 'text-rotary-blue' : ''}><PlatformIcon id={i} className="w-5 h-5" /></span>)}
                </div>
                <div className="flex-1 p-4 sm:p-5 space-y-4 text-left">
                    <div className="grid grid-cols-3 gap-3">
                        {[['globe', 'Sitios web'], ['file', 'Contenidos'], ['chart', 'Analítica']].map(([i, l]) => (
                            <div key={l} className="rounded-xl border border-gray-100 p-3">
                                <span className="w-8 h-8 rounded-lg bg-sky-100 text-rotary-blue flex items-center justify-center"><PlatformIcon id={i} className="w-4 h-4" /></span>
                                <p className="text-[11px] font-semibold text-gray-700 mt-2">{l}</p>
                                <span className="block h-1.5 w-2/3 rounded-full bg-gray-100 mt-2" />
                            </div>
                        ))}
                    </div>
                    <div className="rounded-xl border border-gray-100 p-3">
                        <div className="flex items-center justify-between"><span className="h-2 w-28 rounded-full bg-gray-200" /><span className="h-2 w-12 rounded-full bg-gray-100" /></div>
                        <svg viewBox="0 0 320 90" className="w-full mt-3" preserveAspectRatio="none">
                            <path d="M0 70 C 40 66, 50 34, 80 40 S 130 74, 160 52 S 210 14, 240 34 S 290 58, 320 30 L 320 90 L 0 90 Z" fill="#0c3c7c" opacity="0.08" />
                            <path d="M0 70 C 40 66, 50 34, 80 40 S 130 74, 160 52 S 210 14, 240 34 S 290 58, 320 30" fill="none" stroke="#0c3c7c" strokeWidth="2.5" strokeLinecap="round" />
                        </svg>
                    </div>
                </div>
            </div>
        </BrowserFrame>
    </div>
);

/** El contenedor elegido. `browser` es el marco de la ventana original. */
export const HeroMediaFrame = ({ frame, accentHex, label, children }: { frame: string; accentHex: string; label?: string; children: ReactNode }) => {
    if (frame === 'browser') return <div data-hero-frame="browser" role={label ? 'group' : undefined} aria-label={label}><BrowserFrame accentHex={accentHex}>{children}</BrowserFrame></div>;
    if (frame === 'clean') return <div data-hero-frame="clean" role={label ? 'group' : undefined} aria-label={label} className="rounded-2xl shadow-2xl ring-1 ring-black/5 overflow-hidden bg-rotary-navy">{children}</div>;
    return <div data-hero-frame="none" role={label ? 'group' : undefined} aria-label={label} className="overflow-hidden">{children}</div>;
};

/** Un botón redondo y discreto sobre el video (pausa, sonido). Visible con el cursor, el foco o en táctiles. */
const RoundButton = ({ onClick, label, pressed, className, children }: { onClick: () => void; label: string; pressed?: boolean; className: string; children: ReactNode }) => (
    <button type="button" onClick={(e) => { e.stopPropagation(); onClick(); }} aria-label={label} aria-pressed={pressed}
        className={`absolute z-20 w-10 h-10 rounded-full bg-black/55 text-white backdrop-blur-sm flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 motion-safe:transition-opacity motion-safe:duration-200 hover:bg-black/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-gold ${className}`}>
        {children}
    </button>
);

/** El botón grande de reproducir: cuando el navegador bloquea el inicio automático o éste se apagó. */
const BigPlay = ({ label, onPlay }: { label: string; onPlay: () => void }) => (
    <button type="button" onClick={onPlay} aria-label={label} className="group/play absolute inset-0 z-10 flex items-center justify-center focus:outline-none">
        <span className="relative w-16 h-16 md:w-[72px] md:h-[72px] rounded-full bg-white text-rotary-blue shadow-xl ring-1 ring-black/5 flex items-center justify-center motion-safe:transition-transform motion-safe:duration-300 group-hover/play:scale-105 group-active/play:scale-95 group-focus-visible/play:ring-4 group-focus-visible/play:ring-rotary-gold">
            <Play className="w-6 h-6 md:w-7 md:h-7 fill-current translate-x-0.5" aria-hidden="true" />
        </span>
    </button>
);

type VideoState = 'idle' | 'playing' | 'paused' | 'blocked' | 'static' | 'failed';

interface VideoProps { video: HeroVideo; media: HeroMediaConfig; mobile: boolean; onBroken: () => void }

/** El video de la portada (archivo propio, YouTube o Vimeo). */
const HeroVideoPlayer = ({ video, media, mobile, onBroken }: VideoProps) => {
    const resolved = useMemo(() => resolveEventVideo({ url: video.url, coverImage: video.poster?.url || '', title: video.title }), [video.url, video.poster?.url, video.title]);
    const box = useRef<HTMLDivElement>(null);
    const vid = useRef<HTMLVideoElement>(null);
    const frame = useRef<HTMLIFrameElement>(null);
    const pausedByPage = useRef(false);
    const [near, setNear] = useState(false);
    const [state, setState] = useState<VideoState>('idle');
    const [muted, setMuted] = useState(true);
    const [ready, setReady] = useState(false);
    const [started, setStarted] = useState(false); // YouTube/Vimeo: el iframe se monta

    const title = video.title || 'Video de Club Platform';
    const poster = video.poster?.url || (resolved?.provider === 'youtube' ? resolved.thumbnailUrl || '' : '');
    const posterAlt = video.poster?.alt || '';
    const pos = `${media.focalX}% ${media.focalY}%`;
    const fit = media.fit === 'contain' ? 'object-contain' : 'object-cover';
    // Móvil con «sólo portada» o con imagen propia: no se descarga el video.
    const staticMobile = mobile && ((media.mobile === 'poster' && Boolean(poster)) || (media.mobile === 'image' && Boolean(media.mobileImage?.url)));
    // v4.1430: «Reproducir siempre» (de fábrica) arranca también con «Reducir movimiento» o ahorro de datos.
    const wantsAuto = video.autoplay && (video.alwaysPlay !== false || (!prefersReducedMotion() && !constrainedConnection()));
    // Sin ningún mando visible (de fábrica), nunca aparece un botón: si el navegador
    // bloquea el inicio, se ve la portada y el video arranca con la primera interacción.
    const noControls = !video.playButton && !video.controls;

    // Un enlace que no se reconoce: en público, la ventana original.
    useEffect(() => { if (!resolved) onBroken(); }, [resolved, onBroken]);

    // Se monta al acercarse a la pantalla; con «pausar fuera de la vista», se pausa y se reanuda.
    useEffect(() => {
        const node = box.current; if (!node || staticMobile) return;
        if (typeof IntersectionObserver === 'undefined') { setNear(true); return; }
        const io = new IntersectionObserver(([e]) => {
            if (e.isIntersecting) setNear(true);
            if (!video.pauseOffscreen) return;
            const v = vid.current;
            if (v) {
                if (!e.isIntersecting && !v.paused) { pausedByPage.current = true; v.pause(); }
                else if (e.isIntersecting && pausedByPage.current) { pausedByPage.current = false; v.play().catch(() => undefined); }
            }
            if (frame.current) tellPlayer(frame.current, resolved?.provider || '', e.isIntersecting ? 'play' : 'pause');
        }, { rootMargin: '200px 0px' });
        io.observe(node);
        return () => io.disconnect();
    }, [staticMobile, video.pauseOffscreen, resolved?.provider]);

    // Archivo propio: intenta el inicio automático (sin sonido); si el navegador lo bloquea, portada + botón.
    useEffect(() => {
        const v = vid.current; if (!near || !v || resolved?.provider !== 'direct') return;
        v.muted = true;
        if (!wantsAuto) { setState('blocked'); return; }
        // Un archivo que no carga también rechaza `play()`: ese caso lo resuelve `onError` («falló»), no «bloqueado».
        v.play().then(() => setState('playing')).catch(() => setState(s => (s === 'failed' || v.error ? s : 'blocked')));
    }, [near, wantsAuto, resolved?.provider]);

    // YouTube y Vimeo: el reproductor se monta solo (automático) o al pulsar.
    // Sin mandos: el inicio bloqueado se reintenta con el primer toque, tecla o desplazamiento.
    useEffect(() => {
        if (state !== 'blocked' || !noControls) return;
        const events = ['pointerdown', 'touchstart', 'keydown', 'scroll'] as const;
        const retry = () => {
            cleanup();
            if (resolved?.provider === 'direct') vid.current?.play().then(() => setState('playing')).catch(() => undefined);
            else { setStarted(true); setState('playing'); }
        };
        const cleanup = () => events.forEach(ev => window.removeEventListener(ev, retry, true));
        events.forEach(ev => window.addEventListener(ev, retry, { capture: true, passive: true }));
        return cleanup;
    }, [state, noControls, resolved?.provider]);

    useEffect(() => {
        if (!near || !resolved || resolved.provider === 'direct') return;
        if (wantsAuto) { setStarted(true); setState('playing'); } else setState('blocked');
    }, [near, wantsAuto, resolved]);

    // Un archivo que nunca termina de cargar (host caído): a los 12 s, el respaldo.
    useEffect(() => {
        if (!near || ready || state === 'failed' || resolved?.provider !== 'direct') return;
        const t = setTimeout(() => { if (poster) setState('failed'); else onBroken(); }, LOAD_TIMEOUT_MS);
        return () => clearTimeout(t);
    }, [near, ready, state, resolved?.provider, poster, onBroken]);

    useEffect(() => {
        if (vid.current) vid.current.muted = muted;
        if (frame.current && resolved) tellPlayer(frame.current, resolved.provider, muted ? 'mute' : 'unmute');
    }, [muted, resolved]);

    if (!resolved) return null;

    const failed = () => { if (poster) setState('failed'); else onBroken(); };
    const play = () => {
        if (resolved.provider === 'direct') { vid.current?.play().then(() => setState('playing')).catch(() => failed()); }
        else if (!started) { setStarted(true); setState('playing'); }
        else { tellPlayer(frame.current, resolved.provider, 'play'); setState('playing'); }
    };
    const pause = () => {
        pausedByPage.current = false;
        if (resolved.provider === 'direct') vid.current?.pause();
        else tellPlayer(frame.current, resolved.provider, 'pause');
        setState('paused');
    };

    const posterImg = poster ? <img src={poster} alt={posterAlt} decoding="async" className={`absolute inset-0 w-full h-full ${fit}`} style={{ objectPosition: pos }} onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null;
    const aspect = ASPECT[media.aspect] || ASPECT['16:9'];

    if (staticMobile) {
        const img = media.mobile === 'image' && media.mobileImage?.url ? media.mobileImage : { url: poster, alt: posterAlt };
        return (
            <div className={`relative ${aspect} bg-rotary-navy`} data-video-state="static">
                <img src={img.url} alt={img.alt} decoding="async" className={`absolute inset-0 w-full h-full ${fit}`} style={{ objectPosition: pos }} onError={() => onBroken()} />
            </div>
        );
    }

    const showBigPlay = !noControls && state === 'blocked';
    return (
        <div ref={box} className={`group relative ${aspect} bg-rotary-navy overflow-hidden`} data-video-provider={resolved.provider} data-video-state={state}>
            {/* La portada mientras carga, si el inicio automático no se puede y si el video falla. */}
            {(!ready || state === 'blocked' || state === 'failed') && resolved.provider === 'direct' ? posterImg : null}
            {resolved.provider !== 'direct' && !started ? posterImg : null}
            {!poster && !ready && resolved.provider === 'direct' ? <div className="absolute inset-0 bg-gradient-to-br from-rotary-navy via-[#0c3c7c] to-rotary-blue" aria-hidden="true" /> : null}

            {near && state !== 'failed' ? (resolved.provider === 'direct' ? (
                <video ref={vid} className={`absolute inset-0 w-full h-full ${fit} ${ready && state !== 'blocked' ? '' : 'opacity-0'}`} style={{ objectPosition: pos } as CSSProperties}
                    src={resolved.directUrl} poster={poster || undefined} muted loop={video.loop} playsInline preload="metadata"
                    controls={video.controls} controlsList="nodownload noplaybackrate" disablePictureInPicture aria-label={title}
                    onLoadedData={() => setReady(true)} onPlaying={() => { setReady(true); setState('playing'); }}
                    onPause={() => {
                        setState(s => (s === 'playing' ? 'paused' : s));
                        // Sin mandos nadie puede reanudarlo: si lo pausó el sistema (no la página al salir de la vista), vuelve a andar.
                        if (noControls && !pausedByPage.current) setTimeout(() => { const v = vid.current; if (v?.paused && !pausedByPage.current && document.visibilityState === 'visible') v.play().then(() => setState('playing')).catch(() => setState('blocked')); }, 300);
                    }} onEnded={() => setState('paused')}
                    onVolumeChange={(e) => setMuted(e.currentTarget.muted)} onError={failed}>
                    {video.captionsUrl ? <track kind="captions" src={video.captionsUrl} srcLang="es" label="Español" /> : null}
                </video>
            ) : started ? (
                <iframe ref={frame} title={title} allow="autoplay; encrypted-media; picture-in-picture"
                    className={`absolute inset-0 w-full h-full border-0 ${video.controls ? '' : 'pointer-events-none scale-[1.01]'}`} tabIndex={video.controls ? undefined : -1}
                    src={video.controls || !video.loop
                        ? `${embedUrlFor(resolved.provider, resolved.videoId || '', { muted: true, loop: video.loop, controls: video.controls, fullscreen: false })}${resolved.provider === 'youtube' ? '&enablejsapi=1' : ''}`
                        : ambientEmbedUrlFor(resolved.provider, resolved.videoId || '')}
                    onLoad={() => { setReady(true); tellPlayer(frame.current, resolved.provider, muted ? 'mute' : 'unmute'); }} />
            ) : null) : null}

            {showBigPlay ? <BigPlay label={`Reproducir: ${title}`} onPlay={play} /> : null}
            {state !== 'blocked' && state !== 'failed' && video.playButton && !video.controls ? (
                <RoundButton onClick={state === 'playing' ? pause : play} label={state === 'playing' ? 'Pausar el video' : 'Reproducir el video'} className="bottom-3 left-3">
                    {state === 'playing' ? <Pause className="w-4 h-4 fill-current" aria-hidden="true" /> : <Play className="w-4 h-4 fill-current translate-x-px" aria-hidden="true" />}
                </RoundButton>
            ) : null}
            {state !== 'blocked' && state !== 'failed' && video.allowUnmute && !video.controls ? (
                <RoundButton onClick={() => setMuted(m => !m)} pressed={!muted} label={muted ? 'Activar el sonido del video' : 'Silenciar el video'} className="bottom-3 right-3">
                    {muted ? <VolumeX className="w-5 h-5" aria-hidden="true" /> : <Volume2 className="w-5 h-5" aria-hidden="true" />}
                </RoundButton>
            ) : null}
        </div>
    );
};

/** La imagen personalizada (con la alternativa para móviles). */
const HeroImageView = ({ image, media, mobile, onBroken }: { image: HeroImage & { placeholder?: boolean }; media: HeroMediaConfig; mobile: boolean; onBroken: () => void }) => {
    const pos = `${media.focalX}% ${media.focalY}%`;
    const img = mobile && media.mobile === 'image' && media.mobileImage?.url ? media.mobileImage : image;
    if (image.placeholder || !img.url) {
        return (
            <div className={`${ASPECT[media.aspect] || 'aspect-[4/3]'} bg-sky-100 flex flex-col items-center justify-center text-slate-600`} role="img" aria-label="Espacio para la imagen de la portada">
                <ImageIcon className="w-12 h-12 text-slate-500/70" aria-hidden="true" /><span className="text-sm mt-3">Imagen personalizada pendiente</span>
            </div>
        );
    }
    if (media.aspect === 'auto') return <img src={img.url} alt={img.alt} decoding="async" fetchPriority="high" className="block w-full h-auto" onError={onBroken} />;
    return (
        <div className={`relative ${ASPECT[media.aspect] || ASPECT['16:9']} bg-rotary-navy`}>
            <img src={img.url} alt={img.alt} decoding="async" fetchPriority="high" className={`absolute inset-0 w-full h-full ${media.fit === 'contain' ? 'object-contain' : 'object-cover'}`} style={{ objectPosition: pos }} onError={onBroken} />
        </div>
    );
};

/** En la vista previa: el video elegido pero todavía sin archivo. Nunca llega al público. */
const VideoPending = ({ media }: { media: HeroMediaConfig }) => (
    <div className={`${ASPECT[media.aspect] || ASPECT['16:9']} flex flex-col items-center justify-center gap-2 bg-gray-50 border-t border-dashed border-gray-200 p-6 text-center`}>
        <VideoIcon className="w-8 h-8 text-gray-300" aria-hidden="true" />
        <p className="text-sm font-semibold text-gray-600">Video personalizado</p>
        <p className="text-xs text-gray-500 max-w-xs">Todavía no hay video. En el sitio público se sigue viendo la ventana ilustrativa original.</p>
    </div>
);

export interface HeroMediaProps {
    visual: string;
    image: (HeroImage & { placeholder?: boolean }) | null;
    video: HeroVideo | null;
    media: HeroMediaConfig;
    accentHex: string;
    /** La ventana ilustrativa original: lo que se ve si el recurso no carga. */
    fallback: ReactNode;
    /** Vista previa del editor: fija «móvil» o «escritorio» sin cambiar la ventana. */
    forceMobile?: boolean;
}

/** El recurso de la portada en su contenedor, con su respaldo. */
const HeroMediaView = ({ visual, image, video, media, accentHex, fallback, forceMobile }: HeroMediaProps) => {
    const mobile = useIsMobile(forceMobile);
    // El respaldo queda atado al recurso que falló: cambiar de recurso (en el
    // editor) vuelve a intentar. (Un efecto que lo reiniciara correría DESPUÉS
    // del aviso del hijo al montar y lo anularía.)
    const key = `${visual}|${video?.url || ''}|${image?.url || ''}|${media.mobileImage?.url || ''}`;
    const keyRef = useRef(key); keyRef.current = key;
    const [brokenKey, setBrokenKey] = useState('');
    const broken = brokenKey === key;
    const onBroken = useMemo(() => () => setBrokenKey(keyRef.current), []);

    if (visual === 'product' || broken) return <div data-hero-media={broken ? 'fallback' : 'product'}>{fallback}</div>;
    let inner: ReactNode = null;
    if (visual === 'video-pending') inner = <VideoPending media={media} />;
    else if (visual === 'video' && video) inner = <HeroVideoPlayer key={video.url} video={video} media={media} mobile={mobile} onBroken={onBroken} />;
    else if (visual === 'image' && image) inner = <HeroImageView image={image} media={media} mobile={mobile} onBroken={onBroken} />;
    if (!inner) return <div data-hero-media="fallback">{fallback}</div>;
    return (
        <div data-hero-media={visual} data-hero-mobile={mobile ? 'true' : undefined}>
            <HeroMediaFrame frame={media.frame} accentHex={accentHex}>{inner}</HeroMediaFrame>
        </div>
    );
};

export default HeroMediaView;
