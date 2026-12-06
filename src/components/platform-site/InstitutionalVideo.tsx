/**
 * Sitio web de Club Platform — el video institucional (v4.1384.0)
 *
 * El contenedor es el MISMO marco de la composición de la portada
 * (`BrowserFrame`: barra de navegador con app.clubplatform.org, `rounded-2xl`,
 * `shadow-2xl`, `ring-1 ring-black/5` y el cuadro de acento detrás), para que el
 * video se sienta una extensión del Hero y no un reproductor ajeno.
 *
 * El enlace lo resuelve `resolveEventVideo` (`src/lib/eventVideo.ts`), el mismo
 * de los eventos: YouTube (sin cookies), Vimeo o un archivo de video servido por
 * https —la Biblioteca de medios—. Nada se descarga ni se duplica.
 *
 * Rendimiento: en reposo sólo se pinta la portada (imagen diferida, el espacio
 * reservado por la relación de aspecto). El iframe o el `<video>` se montan al
 * pulsar «Reproducir»; con reproducción automática, cuando el contenedor entra
 * en pantalla, sin sonido, y nunca si el dispositivo pide «Reducir movimiento».
 *
 * Todos los componentes van FUERA del principal (regla del repositorio).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Play, Video as VideoIcon, Volume2, VolumeX } from 'lucide-react';
import { resolveEventVideo } from '../../lib/eventVideo';
import type { InstitutionalVideo as VideoConfig } from '../../lib/platformSiteSpec';

/** El marco de la composición de la portada, compartido por la portada y el video. */
// v4.1390: `address` es la dirección que se lee en la barra. De fábrica la de
// Club Platform; la landing de «Rotario ayuda a Rotario» pone la del Distrito.
export const BrowserFrame = ({ accentHex, children, hidden = false, address = 'app.clubplatform.org' }: { accentHex: string; children: ReactNode; hidden?: boolean; address?: string }) => (
    <div className="relative">
        <div className="rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 overflow-hidden" aria-hidden={hidden || undefined}>
            <div className="flex items-center gap-1.5 px-4 py-3 bg-gray-50 border-b border-gray-100" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-gray-300" /><span className="w-2.5 h-2.5 rounded-full bg-gray-300" /><span className="w-2.5 h-2.5 rounded-full bg-gray-300" />
                <span className="ml-3 h-5 flex-1 max-w-[220px] rounded-md bg-white border border-gray-200 text-[10px] text-gray-400 flex items-center px-2">{address}</span>
            </div>
            {children}
        </div>
        <span className="absolute -bottom-3 -left-3 h-16 w-16 rounded-2xl -z-10" style={{ backgroundColor: accentHex }} aria-hidden="true" />
    </div>
);

const ASPECT: Record<string, string> = { '16:9': 'aspect-video', '4:3': 'aspect-[4/3]', '1:1': 'aspect-square' };

const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** La dirección del reproductor de YouTube o Vimeo con los ajustes del panel. Pura. */
export const embedUrlFor = (provider: string, videoId: string, o: { muted: boolean; loop: boolean; controls: boolean; fullscreen: boolean }) => {
    const b = (v: boolean) => (v ? '1' : '0');
    if (provider === 'youtube') {
        return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1&mute=${b(o.muted)}&controls=${b(o.controls)}&fs=${b(o.fullscreen)}${o.loop ? `&loop=1&playlist=${encodeURIComponent(videoId)}` : ''}`;
    }
    return `https://player.vimeo.com/video/${encodeURIComponent(videoId)}?autoplay=1&muted=${b(o.muted)}&loop=${b(o.loop)}&controls=${b(o.controls)}&title=0&byline=0&portrait=0&dnt=1`;
};

/**
 * La dirección del reproductor en modo AMBIENTE (v4.1385): automático, sin
 * sonido, en bucle y sin controles; con la API activada para que el botón de
 * sonido de la plataforma lo encienda y lo apague. Pura.
 */
export const ambientEmbedUrlFor = (provider: string, videoId: string) => {
    const id = encodeURIComponent(videoId);
    if (provider === 'youtube') return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&loop=1&playlist=${id}&controls=0&disablekb=1&fs=0&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&enablejsapi=1`;
    return `https://player.vimeo.com/video/${id}?autoplay=1&muted=1&loop=1&controls=0&autopause=0&title=0&byline=0&portrait=0&dnt=1`;
};

/** Una orden al reproductor de YouTube o Vimeo por `postMessage` (silenciar, pausar…). */
export const tellPlayer = (frame: HTMLIFrameElement | null, provider: string, cmd: 'mute' | 'unmute' | 'play' | 'pause') => {
    const w = frame?.contentWindow; if (!w) return;
    if (provider === 'youtube') {
        const func = { mute: 'mute', unmute: 'unMute', play: 'playVideo', pause: 'pauseVideo' }[cmd];
        w.postMessage(JSON.stringify({ event: 'command', func, args: [] }), 'https://www.youtube-nocookie.com');
        if (cmd === 'unmute') w.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }), 'https://www.youtube-nocookie.com');
    } else {
        const msg = cmd === 'mute' ? { method: 'setVolume', value: 0 } : cmd === 'unmute' ? { method: 'setVolume', value: 1 } : { method: cmd };
        w.postMessage(JSON.stringify(msg), 'https://player.vimeo.com');
    }
};

/**
 * Modo AMBIENTE (v4.1385): el video siempre está andando, como un momento de la
 * vida real. Sin sonido, en bucle y sin línea de tiempo ni duración —nunca se
 * muestran los controles del reproductor—. Al pasar el cursor (o con el foco del
 * teclado) aparece SÓLO el botón de sonido; en pantallas táctiles, que no tienen
 * cursor, el botón queda visible. Se monta al acercarse a la pantalla y se pausa
 * fuera de ella (no gasta datos ni batería donde nadie lo ve).
 */
/**
 * v4.1394 — `withSound`: el video arranca CON sonido (la landing de «Rotario
 * ayuda a Rotario»). Los navegadores no dejan reproducir audio solo, sin que la
 * persona haya tocado la página: si todavía no hubo un toque, clic o tecla, el
 * video arranca en silencio y el sonido se enciende con la PRIMERA interacción
 * en cualquier parte de la página. Si la persona ya interactuó (llegó navegando
 * dentro del sitio), suena desde el inicio. Con `withSound` el botón de sonido
 * queda SIEMPRE visible abajo a la derecha. Sin `withSound`, todo igual que
 * antes (Club Platform).
 */
const hasUserActivation = () => typeof navigator !== 'undefined' && Boolean((navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive);

/**
 * v4.1399 — `withControls`: además de arrancar solo (y con sonido si `withSound`),
 * el video muestra los controles del reproductor —reproducir/pausar, línea de
 * tiempo, volumen, pantalla completa— al pasar el cursor, como cualquier
 * reproductor. Si la persona lo pausa, al volver a la pantalla NO se reanuda
 * solo: sólo se reanuda lo que pausó la página al salir de la vista.
 */
export const ambientControlsEmbedUrlFor = (provider: string, videoId: string) => {
    const id = encodeURIComponent(videoId);
    if (provider === 'youtube') return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&loop=1&playlist=${id}&controls=1&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&enablejsapi=1`;
    return `https://player.vimeo.com/video/${id}?autoplay=1&muted=1&loop=1&controls=1&autopause=0&title=0&byline=0&portrait=0&dnt=1`;
};

const AmbientVideo = ({ video, provider, videoId, directUrl, poster, title, withSound = false, withControls = false }: { video: VideoConfig; provider: string; videoId: string; directUrl: string; poster: string; title: string; withSound?: boolean; withControls?: boolean }) => {
    // Pausado por la página al salir de la vista (se reanuda) frente a pausado por la persona (no).
    const pausedByPage = useRef(false);
    // Cambios de volumen hechos por la página (no por la persona): no cuentan como elección.
    const byPage = useRef(false);
    const setVideoMuted = (v: HTMLVideoElement, m: boolean) => { byPage.current = true; v.muted = m; setTimeout(() => { byPage.current = false; }, 0); };
    const box = useRef<HTMLDivElement>(null);
    const vid = useRef<HTMLVideoElement>(null);
    const frame = useRef<HTMLIFrameElement>(null);
    const [mounted, setMounted] = useState(false);
    const [muted, setMuted] = useState(() => !(withSound && hasUserActivation()));
    // Si la persona apaga el sonido a mano, la primera interacción ya no lo vuelve a encender.
    const userChose = useRef(false);

    // Sonido pedido pero bloqueado por el navegador: se enciende con la primera interacción.
    useEffect(() => {
        if (!withSound || !muted || userChose.current) return;
        const enable = () => { if (!userChose.current) setMuted(false); cleanup(); };
        const events = ['pointerdown', 'keydown', 'touchstart'] as const;
        const cleanup = () => events.forEach(ev => window.removeEventListener(ev, enable, true));
        events.forEach(ev => window.addEventListener(ev, enable, { capture: true, once: true }));
        return cleanup;
    }, [withSound, muted]);
    const [failed, setFailed] = useState(false);

    // Se monta cerca de la pantalla y se pausa al salir de ella; vuelve a andar al volver.
    useEffect(() => {
        const node = box.current; if (!node) return;
        if (typeof IntersectionObserver === 'undefined') { setMounted(true); return; }
        const io = new IntersectionObserver(([e]) => {
            if (e.isIntersecting) setMounted(true);
            if (vid.current) {
                if (e.isIntersecting) { if (vid.current.paused && (pausedByPage.current || !withControls)) vid.current.play().catch(() => undefined); pausedByPage.current = false; }
                else if (!vid.current.paused) { pausedByPage.current = true; vid.current.pause(); }
            }
            if (frame.current && !withControls) tellPlayer(frame.current, provider, e.isIntersecting ? 'play' : 'pause');
        }, { rootMargin: '200px 0px' });
        io.observe(node);
        return () => io.disconnect();
    }, [provider, withControls]);

    // v4.1430: sin mandos, nadie puede arrancarlo a mano. Si el navegador bloqueó el
    // inicio automático (o el sistema lo pausó), vuelve a andar con la primera
    // interacción en la página: toque, tecla o desplazamiento.
    useEffect(() => {
        if (!mounted || withControls || provider !== 'direct') return;
        const events = ['pointerdown', 'touchstart', 'keydown', 'scroll'] as const;
        const retry = () => { const v = vid.current; if (v && v.paused && !pausedByPage.current) v.play().catch(() => undefined); };
        events.forEach(ev => window.addEventListener(ev, retry, { capture: true, passive: true }));
        return () => events.forEach(ev => window.removeEventListener(ev, retry, true));
    }, [mounted, withControls, provider]);

    // El sonido: sólo si la persona lo pide.
    useEffect(() => {
        if (vid.current) {
            setVideoMuted(vid.current, muted);
            // Si el navegador rechaza el sonido, el video sigue andando en silencio.
            if (!muted) vid.current.play().catch(() => { if (vid.current) { setVideoMuted(vid.current, true); vid.current.play().catch(() => undefined); setMuted(true); } });
        }
        if (frame.current) tellPlayer(frame.current, provider, muted ? 'mute' : 'unmute');
    }, [muted, provider, mounted]);

    return (
        <div ref={box} className={`group relative ${ASPECT[video.aspect] || ASPECT['16:9']} bg-rotary-navy overflow-hidden`} data-video-provider={provider} data-video-state={mounted ? 'playing' : 'idle'} data-video-mode="ambient">
            {poster && !mounted ? <img src={poster} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" /> : null}
            {mounted && !failed ? (provider === 'direct' ? (
                <video ref={vid} className={`absolute inset-0 w-full h-full ${withControls ? 'object-contain bg-black' : 'object-cover'}`} src={directUrl} poster={poster || undefined}
                    autoPlay muted loop playsInline preload="metadata" disablePictureInPicture aria-label={title} onError={() => setFailed(true)}
                    controls={withControls} controlsList={withControls ? 'nodownload noplaybackrate' : undefined}
                    // Si la persona cambia el volumen con los controles del reproductor, manda ella.
                    onVolumeChange={withControls ? (e) => { if (byPage.current) return; const m = e.currentTarget.muted; if (m !== muted) { userChose.current = true; setMuted(m); } } : undefined}>
                    {video.captionsUrl ? <track kind="captions" src={video.captionsUrl} srcLang="es" label="Español" /> : null}
                </video>
            ) : (
                // Sin eventos del puntero: el reproductor no muestra su barra, su título ni su duración.
                withControls ? (
                    <iframe ref={frame} className="absolute inset-0 w-full h-full border-0" src={ambientControlsEmbedUrlFor(provider, videoId)} title={title}
                        allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen onLoad={() => tellPlayer(frame.current, provider, muted ? 'mute' : 'unmute')} />
                ) : (
                    <iframe ref={frame} className="absolute inset-0 w-full h-full border-0 pointer-events-none scale-[1.01]" src={ambientEmbedUrlFor(provider, videoId)} title={title}
                        allow="autoplay; encrypted-media" tabIndex={-1} onLoad={() => tellPlayer(frame.current, provider, muted ? 'mute' : 'unmute')} />
                )
            )) : null}
            {failed ? <div className="absolute inset-0 flex items-center justify-center text-white/80 text-sm p-6 text-center" role="alert">No se pudo cargar el video.</div> : null}
            {!failed && withControls && muted ? (
                // Con controles, el volumen está en la barra del reproductor; este aviso sólo
                // aparece mientras el video está en silencio (el navegador bloqueó el sonido).
                <button type="button" onClick={(e) => { e.stopPropagation(); userChose.current = true; setMuted(false); }}
                    className="absolute top-3 right-3 z-10 inline-flex items-center gap-2 rounded-full bg-black/65 px-3.5 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur-sm hover:bg-black/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-gold">
                    <VolumeX className="w-4 h-4" aria-hidden="true" /> Activar sonido
                </button>
            ) : null}
            {/* v4.1430: sin mandos de fábrica; el botón de sonido sólo si se habilita (`soundButton`) o con `withSound`. */}
            {!failed && !withControls && (withSound || video.soundButton) ? (
                <button type="button" onClick={(e) => { e.stopPropagation(); userChose.current = true; setMuted(m => !m); }} aria-pressed={!muted} aria-label={muted ? 'Activar el sonido del video' : 'Silenciar el video'}
                    className={`absolute bottom-3 right-3 z-10 w-10 h-10 rounded-full bg-black/55 text-white backdrop-blur-sm flex items-center justify-center shadow-lg ${withSound ? 'opacity-100' : 'opacity-0'} group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 motion-safe:transition-opacity motion-safe:duration-200 hover:bg-black/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-gold`}>
                    {muted ? <VolumeX className="w-5 h-5" aria-hidden="true" /> : <Volume2 className="w-5 h-5" aria-hidden="true" />}
                </button>
            ) : null}
        </div>
    );
};

/** El botón de reproducción: un círculo blanco con el triángulo azul, discreto, con teclado. */
const PlayButton = ({ label, onPlay }: { label: string; onPlay: () => void }) => (
    <button type="button" onClick={onPlay} aria-label={label}
        className="group absolute inset-0 z-10 flex items-center justify-center focus:outline-none">
        <span className="relative flex items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-white/40 motion-safe:group-hover:scale-125 motion-safe:transition-transform motion-safe:duration-500" aria-hidden="true" />
            <span className="relative w-16 h-16 md:w-[72px] md:h-[72px] rounded-full bg-white text-rotary-blue shadow-xl ring-1 ring-black/5 flex items-center justify-center motion-safe:transition-transform motion-safe:duration-300 group-hover:scale-105 group-active:scale-95 group-focus-visible:ring-4 group-focus-visible:ring-rotary-gold">
                <Play className="w-6 h-6 md:w-7 md:h-7 fill-current translate-x-0.5" aria-hidden="true" />
            </span>
        </span>
    </button>
);

export const InstitutionalVideoPlayer = ({ video, accentHex, preview = false, address, withSound = false, withControls = false }: { video: VideoConfig; accentHex: string; preview?: boolean; address?: string; withSound?: boolean; withControls?: boolean }) => {
    const box = useRef<HTMLDivElement>(null);
    const [playing, setPlaying] = useState(false);
    const [posterError, setPosterError] = useState(false);
    const [failed, setFailed] = useState(false);
    const resolved = useMemo(() => resolveEventVideo({ url: video.url, coverImage: video.poster?.url || '', title: video.title }), [video.url, video.poster?.url, video.title]);
    const autoplay = video.autoplay && !prefersReducedMotion();
    // La reproducción automática de los navegadores sólo funciona sin sonido.
    const muted = autoplay || video.startMuted;

    // Con reproducción automática, el reproductor se monta cuando el contenedor entra en pantalla.
    useEffect(() => {
        if (!autoplay || playing || !box.current) return;
        if (typeof IntersectionObserver === 'undefined') { setPlaying(true); return; }
        const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setPlaying(true); io.disconnect(); } }, { threshold: 0.35 });
        io.observe(box.current);
        return () => io.disconnect();
    }, [autoplay, playing]);

    if (!resolved) {
        return preview ? <BrowserFrame accentHex={accentHex} address={address}><div className={`${ASPECT[video.aspect] || ASPECT['16:9']} flex items-center justify-center text-sm text-amber-800 bg-amber-50 p-6 text-center`}>El enlace del video no es compatible. Usa YouTube, Vimeo o un video de la Biblioteca.</div></BrowserFrame> : null;
    }
    const title = video.title || (address ? 'Video institucional' : 'Video institucional de Club Platform');
    const poster = (() => {
        if (video.poster?.url) return video.poster.url;
        if (resolved.provider === 'youtube' && resolved.videoId) return posterError ? `https://img.youtube.com/vi/${resolved.videoId}/hqdefault.jpg` : resolved.thumbnailUrl || '';
        return '';
    })();
    const posterAlt = video.poster?.alt || '';

    // v4.1385: el modo de fábrica es «ambiente».
    if ((video.mode || 'ambient') === 'ambient') {
        return (
            <BrowserFrame accentHex={accentHex} address={address}>
                <AmbientVideo video={video} provider={resolved.provider} videoId={resolved.videoId || ''} directUrl={resolved.directUrl || ''} poster={poster} title={title} withSound={withSound} withControls={withControls} />
            </BrowserFrame>
        );
    }

    return (
        <BrowserFrame accentHex={accentHex} address={address}>
            <div ref={box} className={`relative ${ASPECT[video.aspect] || ASPECT['16:9']} bg-rotary-navy`} data-video-provider={resolved.provider} data-video-state={playing ? 'playing' : 'idle'}>
                {!playing ? (
                    <>
                        {poster ? (
                            <img src={poster} alt={posterAlt} loading="lazy" decoding="async" onError={() => setPosterError(true)} className="absolute inset-0 w-full h-full object-cover" />
                        ) : (
                            <div className="absolute inset-0 bg-gradient-to-br from-rotary-navy via-[#0c3c7c] to-rotary-blue" aria-hidden="true">
                                <VideoIcon className="absolute bottom-4 left-4 w-5 h-5 text-white/50" />
                            </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent pointer-events-none" aria-hidden="true" />
                        <PlayButton label={`Reproducir: ${title}`} onPlay={() => { setFailed(false); setPlaying(true); }} />
                    </>
                ) : failed ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white/90 text-sm" role="alert">
                        No se pudo reproducir el video en este navegador.
                        <a href={resolved.directUrl || resolved.originalUrl} target="_blank" rel="noopener noreferrer" className="underline font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-gold rounded">Abrir el video</a>
                    </div>
                ) : resolved.provider === 'direct' ? (
                    <video
                        className="absolute inset-0 w-full h-full object-contain bg-black"
                        src={resolved.directUrl}
                        poster={poster || undefined}
                        controls={video.controls}
                        autoPlay
                        muted={muted}
                        loop={video.loop}
                        playsInline
                        preload="metadata"
                        aria-label={title}
                        controlsList={video.fullscreen ? undefined : 'nofullscreen'}
                        onError={() => setFailed(true)}
                        style={{ colorScheme: 'dark' } as CSSProperties}
                    >
                        {video.captionsUrl ? <track kind="captions" src={video.captionsUrl} srcLang="es" label="Español" default /> : null}
                    </video>
                ) : (
                    <iframe
                        className="absolute inset-0 w-full h-full border-0"
                        src={embedUrlFor(resolved.provider, resolved.videoId || '', { muted, loop: video.loop, controls: video.controls, fullscreen: video.fullscreen })}
                        title={title}
                        allow="autoplay; encrypted-media; picture-in-picture"
                        allowFullScreen={video.fullscreen}
                    />
                )}
            </div>
        </BrowserFrame>
    );
};

/** En la vista previa, el lugar del video todavía sin configurar: nunca llega al público. */
export const InstitutionalVideoPending = ({ accentHex }: { accentHex: string }) => (
    <BrowserFrame accentHex={accentHex}>
        <div className="aspect-video flex flex-col items-center justify-center gap-2 bg-gray-50 border-t border-dashed border-gray-200 p-6 text-center">
            <VideoIcon className="w-8 h-8 text-gray-300" aria-hidden="true" />
            <p className="text-sm font-semibold text-gray-600">Video institucional</p>
            <p className="text-xs text-gray-500 max-w-xs">Todavía no hay video. En el sitio público se siguen viendo las tarjetas informativas hasta que cargues uno.</p>
        </div>
    </BrowserFrame>
);

export default InstitutionalVideoPlayer;
