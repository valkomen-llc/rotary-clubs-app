// ════════════════════════════════════════════════════════════════════
// Carrusel de UNA diapositiva para la programación del evento — v4.1458.0
//
// A todo el ancho de la columna del contenido, en un marco FIJO 16:9: el alto
// no cambia al pasar de diapositiva aunque las imágenes tengan otra
// proporción. Una imagen que no es 16:9 se muestra COMPLETA dentro del marco
// (object-contain sobre fondo blanco): la programación son tablas y textos,
// recortarla perdería información. Debajo, «1 de N» con flechas.
// Al hacer clic se abre a pantalla completa (lectura de tablas pequeñas).
// Teclado: flechas; táctil: deslizar.
// ════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X, ZoomIn } from 'lucide-react';

interface Props {
    images: string[];
    altPrefix?: string;
    className?: string;
}

const ScheduleSlider = ({ images, altPrefix = 'Diapositiva', className = '' }: Props) => {
    const [index, setIndex] = useState(0);
    const [zoom, setZoom] = useState(false);
    const touchX = useRef<number | null>(null);
    const total = images.length;

    const go = useCallback((delta: number) => {
        if (!total) return;
        setIndex(i => (((i + delta) % total) + total) % total);
    }, [total]);

    // Si cambia la lista (otra programación), no quedar fuera de rango.
    useEffect(() => { if (index >= total) setIndex(0); }, [index, total]);

    useEffect(() => {
        if (!zoom) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setZoom(false);
            if (e.key === 'ArrowRight') go(1);
            if (e.key === 'ArrowLeft') go(-1);
        };
        window.addEventListener('keydown', onKey);
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
    }, [zoom, go]);

    if (!total) return null;
    const current = images[Math.min(index, total - 1)];

    return (
        <div className={className}>
            <div
                className="relative w-full aspect-video overflow-hidden rounded-2xl bg-white ring-1 ring-gray-200 shadow-sm"
                role="region"
                aria-roledescription="carrusel"
                aria-label={altPrefix}
                tabIndex={0}
                onKeyDown={e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); }}
                onTouchStart={e => { touchX.current = e.touches[0]?.clientX ?? null; }}
                onTouchEnd={e => {
                    const start = touchX.current; touchX.current = null;
                    const end = e.changedTouches[0]?.clientX;
                    if (start === null || end === undefined) return;
                    if (Math.abs(end - start) > 40) go(end < start ? 1 : -1);
                }}
            >
                <button type="button" onClick={() => setZoom(true)} className="group absolute inset-0 h-full w-full"
                    aria-label={`Ampliar ${altPrefix.toLowerCase()} ${index + 1} de ${total}`}>
                    <img
                        key={current}
                        src={current}
                        alt={`${altPrefix} ${index + 1} de ${total}`}
                        loading={index === 0 ? 'eager' : 'lazy'}
                        className="absolute inset-0 h-full w-full object-contain"
                    />
                    <span className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-xs font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                        <ZoomIn className="h-3.5 w-3.5" /> Ampliar
                    </span>
                </button>
                {total > 1 && (
                    <>
                        <button type="button" onClick={() => go(-1)} aria-label="Diapositiva anterior"
                            className="absolute left-2 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 shadow-md ring-1 ring-gray-200 hover:bg-white">
                            <ChevronLeft className="h-5 w-5 text-gray-700" />
                        </button>
                        <button type="button" onClick={() => go(1)} aria-label="Diapositiva siguiente"
                            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 shadow-md ring-1 ring-gray-200 hover:bg-white">
                            <ChevronRight className="h-5 w-5 text-gray-700" />
                        </button>
                    </>
                )}
            </div>

            {total > 1 && (
                <div className="mt-4 flex items-center justify-center gap-4">
                    <button type="button" onClick={() => go(-1)} aria-label="Diapositiva anterior"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-md ring-1 ring-gray-100 hover:bg-gray-50">
                        <ChevronLeft className="h-5 w-5 text-gray-700" />
                    </button>
                    <span className="min-w-[4.5rem] text-center text-sm font-semibold text-gray-700 tabular-nums" aria-live="polite">
                        {index + 1} de {total}
                    </span>
                    <button type="button" onClick={() => go(1)} aria-label="Diapositiva siguiente"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-md ring-1 ring-gray-100 hover:bg-gray-50">
                        <ChevronRight className="h-5 w-5 text-gray-700" />
                    </button>
                </div>
            )}

            {zoom && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true"
                    aria-label={`${altPrefix} ${index + 1} de ${total}`} onClick={() => setZoom(false)}>
                    <img src={current} alt={`${altPrefix} ${index + 1} de ${total}`} className="max-h-full max-w-full object-contain" onClick={e => e.stopPropagation()} />
                    <button type="button" onClick={() => setZoom(false)} aria-label="Cerrar"
                        className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25">
                        <X className="h-5 w-5" />
                    </button>
                    {total > 1 && (
                        <>
                            <button type="button" onClick={e => { e.stopPropagation(); go(-1); }} aria-label="Diapositiva anterior"
                                className="absolute left-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25">
                                <ChevronLeft className="h-6 w-6" />
                            </button>
                            <button type="button" onClick={e => { e.stopPropagation(); go(1); }} aria-label="Diapositiva siguiente"
                                className="absolute right-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25">
                                <ChevronRight className="h-6 w-6" />
                            </button>
                            <span className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-white/15 px-3 py-1 text-sm font-semibold text-white">
                                {index + 1} de {total}
                            </span>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

export default ScheduleSlider;
