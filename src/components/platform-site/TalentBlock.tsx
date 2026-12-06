/**
 * Sitio web de Club Platform — «Tecnología al servicio del talento rotario»
 * (Bloque 04 de la portada, v4.1431.0).
 *
 * Inspirado en la composición de «Rotary en cifras» y «Encuentra tu lugar en
 * Rotary» de rotary.org —azul institucional a todo lo ancho, un gran círculo
 * parcial arriba a la izquierda, un arco punteado abajo a la derecha y
 * fotografías circulares de distinto tamaño con contorno dorado discontinuo—
 * SIN copiar sus fotografías, testimonios ni recursos gráficos: las formas se
 * dibujan aquí y las fotos son las que el equipo carga desde la Biblioteca.
 *
 * Una foto sin cargar es un MARCADOR que sólo existe en la vista previa
 * (`placeholder: true`, lo decide el servidor); en público no llega nada y la
 * columna de fotos desaparece. Nunca una foto de relleno.
 *
 * Movimiento: aparición escalonada (sutil o normal) y, en «normal», el giro
 * lento del contorno discontinuo. Con «Reducir movimiento», nada se mueve.
 * Todos los componentes van FUERA del principal (regla del repositorio).
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import PlatformIcon from './PlatformIcon';
import { SITE_ACTION_BG } from '../../lib/siteChrome';
import { BACKGROUND_CLASS, isDarkBackground, TALENT_HEX, type ResolvedBlock, type ResolvedImage } from '../../lib/platformSiteSpec';

const PAD: Record<string, string> = { compact: 'py-12 md:py-14', normal: 'py-16 md:py-24', wide: 'py-20 md:py-32' };
const WIDTH: Record<string, string> = { narrow: 'max-w-5xl', standard: 'max-w-7xl', wide: 'max-w-[90rem]' };
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** ¿Ya entró en pantalla? Sin movimiento (o sin IntersectionObserver), desde el principio. */
const useShown = (still: boolean) => {
    const ref = useRef<HTMLDivElement>(null);
    const [shown, setShown] = useState(still || typeof IntersectionObserver === 'undefined');
    useEffect(() => {
        if (shown || !ref.current) return;
        const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect(); } }, { threshold: 0.12 });
        io.observe(ref.current);
        return () => io.disconnect();
    }, [shown]);
    return { ref, shown };
};

/** Aparición con retardo: `step` en milisegundos desde que el bloque entra en pantalla. */
const Fade = ({ shown, still, delay = 0, rise = 16, children, className = '' }: { shown: boolean; still: boolean; delay?: number; rise?: number; children: ReactNode; className?: string }) => {
    if (still) return <div className={className}>{children}</div>;
    const style: CSSProperties = { transitionDelay: `${delay}ms`, transform: shown ? 'none' : `translateY(${rise}px)`, opacity: shown ? 1 : 0 };
    return <div className={`transition-[opacity,transform] duration-700 ease-out ${className}`} style={style}>{children}</div>;
};

/** El titular con su fragmento destacado (el servidor ya comprobó que está en el titular). */
const Titular = ({ title, highlight, color }: { title: string; highlight: string; color: string }) => {
    const at = highlight ? title.indexOf(highlight) : -1;
    if (at < 0) return <>{title}</>;
    return <>{title.slice(0, at)}<span className="font-semibold" style={{ color }}>{highlight}</span>{title.slice(at + highlight.length)}</>;
};

/** Una fotografía (o su marcador en la vista previa) con el contorno dorado discontinuo. */
const Foto = ({ img, shape, outline, decorHex, spin, className, label }: { img: ResolvedImage; shape: string; outline: boolean; decorHex: string; spin: boolean; className: string; label: string }) => {
    const round = shape === 'rounded' ? 'rounded-[2rem]' : 'rounded-full';
    return (
        <div className={`absolute ${className}`}>
            {outline ? <span aria-hidden className={`absolute -inset-2.5 md:-inset-3.5 ${round} border-2 border-dashed ${spin && shape !== 'rounded' ? 'motion-safe:animate-[spin_90s_linear_infinite]' : ''}`} style={{ borderColor: decorHex }} /> : null}
            {img.placeholder ? (
                <div className={`relative w-full h-full ${round} border-2 border-dashed border-white/40 bg-white/10 flex flex-col items-center justify-center text-center text-white/80 px-4`} role="img" aria-label={`Marcador: ${label} pendiente`}>
                    <ImageIcon className="w-8 h-8 md:w-10 md:h-10 opacity-80" aria-hidden />
                    <span className="text-xs md:text-sm font-semibold mt-2">{label}</span>
                    <span className="text-[10px] md:text-xs opacity-80">Marcador · no se publica</span>
                </div>
            ) : (
                <img src={img.url} alt={img.alt} className={`relative w-full h-full object-cover ${round} shadow-2xl`} style={{ objectPosition: `${img.focalX}% ${img.focalY}%` }} loading="lazy" decoding="async" />
            )}
        </div>
    );
};

/** Las dos fotografías: la de personas, más grande; la de tecnología, más pequeña y superpuesta. */
const Fotos = ({ primary, secondary, shape, outline, decorHex, spin }: { primary: ResolvedImage | null; secondary: ResolvedImage | null; shape: string; outline: boolean; decorHex: string; spin: boolean }) => {
    const both = Boolean(primary && secondary);
    return (
        <div className="relative w-full max-w-sm sm:max-w-md lg:max-w-none mx-auto aspect-square">
            {primary ? <Foto img={primary} shape={shape} outline={outline} decorHex={decorHex} spin={spin} label="Fotografía de personas" className={both ? 'left-[4%] top-[4%] w-[70%] h-[70%]' : 'inset-[8%]'} /> : null}
            {secondary ? <Foto img={secondary} shape={shape} outline={outline} decorHex={decorHex} spin={spin} label="Fotografía de tecnología" className={both ? 'right-[4%] bottom-[6%] w-[40%] h-[40%]' : 'inset-[18%]'} /> : null}
        </div>
    );
};

const TalentBlock = ({ block }: { block: ResolvedBlock }) => {
    const d = block.data;
    const bg = block.style.background; const geo = bg === 'geo'; const dark = isDarkBackground(bg);
    const still = d.motion === 'none' || reduced();
    const { ref, shown } = useShown(still);
    const step = d.motion === 'normal' ? 110 : 70;
    // Los colores de la identidad valen sobre el azul; sobre un fondo claro, los del sitio (texto oscuro, íconos azules).
    const titleHex = dark ? TALENT_HEX[d.titleColor] || '#ffffff' : '#1f2937';
    const highlightHex = dark ? TALENT_HEX[d.highlightColor] || TALENT_HEX.gold : '#17458f';
    const textHex = dark ? TALENT_HEX[d.textColor] || TALENT_HEX.soft : '#4b5563';
    const iconHex = dark ? TALENT_HEX[d.iconColor] || TALENT_HEX.sky : '#17458f';
    const decorHex = TALENT_HEX[d.decorColor] || TALENT_HEX.gold;
    const primary: ResolvedImage | null = d.imagePrimary || null; const secondary: ResolvedImage | null = d.imageSecondary || null;
    const hasPhotos = Boolean(primary || secondary);
    const items: any[] = d.items || [];
    const cols = d.columns === 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3';
    const center = block.style.align === 'center' && !hasPhotos;

    return (
        <section id={block.id} data-block="talent" className={`relative overflow-hidden scroll-mt-20 ${geo ? '' : BACKGROUND_CLASS[bg]?.section || 'bg-rotary-blue'} ${dark ? 'text-white' : 'text-gray-900'}`} style={geo ? (SITE_ACTION_BG as CSSProperties) : undefined} aria-labelledby={`${block.id}-titulo`}>
            {!block.ready ? <div className="relative z-20 bg-amber-100 text-amber-900 text-xs text-center py-1.5 px-4">Vista previa: este contenedor no se muestra en público ({block.notes[0] || 'faltan datos'}).</div> : block.notes.length ? <div className="relative z-20 bg-amber-50 text-amber-900 text-xs text-center py-1.5 px-4">Vista previa: {block.notes[0]}</div> : null}

            {d.decor ? (
                <>
                    {/* El gran círculo parcial, arriba a la izquierda. */}
                    <span aria-hidden className="pointer-events-none absolute -top-48 -left-48 md:-top-64 md:-left-64 w-[26rem] h-[26rem] md:w-[40rem] md:h-[40rem] rounded-full" style={{ backgroundColor: dark ? 'rgba(255,255,255,0.06)' : 'rgba(23,69,143,0.05)' }} />
                    {/* El arco punteado, abajo a la derecha. */}
                    {/* Centrado en la esquina: queda en el margen y el relleno, sin cruzar el texto de los beneficios. */}
                    <svg aria-hidden className="pointer-events-none absolute bottom-0 right-0 w-[11rem] h-[11rem] md:w-[16rem] md:h-[16rem]" viewBox="0 0 200 200" fill="none">
                        <circle cx="200" cy="200" r="112" stroke={decorHex} strokeOpacity="0.8" strokeWidth="2.4" strokeDasharray="0.5 9" strokeLinecap="round" />
                        <circle cx="200" cy="200" r="78" stroke={dark ? '#ffffff' : '#17458f'} strokeOpacity="0.16" strokeWidth="1.4" strokeDasharray="6 8" />
                    </svg>
                </>
            ) : null}

            <div ref={ref} className={`relative z-10 ${WIDTH[d.maxWidth] || WIDTH.standard} mx-auto px-4 sm:px-6 lg:px-8 ${PAD[block.style.spacing] || PAD.normal}`}>
                <div className={hasPhotos ? 'grid lg:grid-cols-[1.08fr_0.92fr] gap-12 lg:gap-16 items-center' : `max-w-3xl ${center ? 'mx-auto text-center' : ''}`}>
                    <div>
                        {d.eyebrow ? <Fade shown={shown} still={still}><p className="text-xs md:text-sm font-bold tracking-[0.2em] uppercase" style={{ color: dark ? decorHex : '#17458f' }}>{d.eyebrow}</p></Fade> : null}
                        <Fade shown={shown} still={still} delay={step}>
                            <h2 id={`${block.id}-titulo`} className="mt-4 text-3xl sm:text-4xl lg:text-5xl font-light leading-tight" style={{ color: titleHex }}>
                                {d.title ? <Titular title={d.title} highlight={d.highlight} color={highlightHex} /> : block.name}
                            </h2>
                        </Fade>
                        {d.description ? <Fade shown={shown} still={still} delay={step * 2}><p className="mt-6 text-base md:text-lg leading-relaxed whitespace-pre-line" style={{ color: textHex }}>{d.description}</p></Fade> : null}
                        {d.closing ? (
                            <Fade shown={shown} still={still} delay={step * 3}>
                                <p className={`mt-8 text-lg md:text-xl font-semibold leading-snug whitespace-pre-line ${center ? '' : 'border-l-4 pl-5'}`} style={{ color: titleHex, borderColor: decorHex }}>{d.closing}</p>
                            </Fade>
                        ) : null}
                    </div>
                    {hasPhotos ? (
                        <Fade shown={shown} still={still} delay={step * 2} rise={24}>
                            <Fotos primary={primary} secondary={secondary} shape={d.shape} outline={d.outlines} decorHex={decorHex} spin={!still && d.motion === 'normal'} />
                        </Fade>
                    ) : null}
                </div>

                {items.length ? (
                    <ul className={`mt-14 md:mt-20 pt-12 md:pt-14 ${d.decor ? 'mb-16 md:mb-20' : ''} border-t ${dark ? 'border-white/15' : 'border-gray-200'} grid grid-cols-1 sm:grid-cols-2 ${cols} gap-x-10 gap-y-10 md:gap-y-12`}>
                        {items.map((it, i) => (
                            <li key={it.id}>
                                <Fade shown={shown} still={still} delay={step * (3 + i)} className="flex items-start gap-4">
                                    <span className="shrink-0 mt-0.5" style={{ color: iconHex }}><PlatformIcon id={it.icon} className="w-9 h-9 md:w-10 md:h-10" /></span>
                                    <div>
                                        <h3 className="text-lg font-bold leading-snug" style={{ color: dark ? '#ffffff' : '#111827' }}>{it.title}</h3>
                                        <span aria-hidden className="block w-8 h-0.5 rounded-full mt-2" style={{ backgroundColor: decorHex }} />
                                        {it.description ? <p className="mt-3 text-sm md:text-base leading-relaxed" style={{ color: textHex }}>{it.description}</p> : null}
                                    </div>
                                </Fade>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </div>
        </section>
    );
};

export default TalentBlock;
