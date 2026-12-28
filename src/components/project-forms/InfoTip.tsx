// ════════════════════════════════════════════════════════════════════
// Ícono de información al lado de un título — «Mi proyecto» (v4.1482)
//
// La explicación de cada bloque sale de la vista y queda detrás de una «i»:
// aparece al pasar el cursor, al llegar con el teclado o al tocarla. Sólo para
// texto de apoyo: una fecha límite, un error o una acción nunca van aquí.
// ════════════════════════════════════════════════════════════════════
import { useId, useRef, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Popover, PopoverAnchor, PopoverContent } from '../ui/popover';

const InfoTip = ({ title, children }: { title: string; children: ReactNode }) => {
    const [hover, setHover] = useState(false);
    const [pinned, setPinned] = useState(false);
    const button = useRef<HTMLButtonElement>(null);
    const id = useId();
    const open = hover || pinned;
    const close = () => { setHover(false); setPinned(false); };
    return (
        <Popover open={open} onOpenChange={next => { if (!next) close(); }}>
            <PopoverAnchor asChild>
                <button ref={button} type="button" aria-label={`Información sobre «${title}»`} aria-expanded={open} aria-describedby={open ? id : undefined}
                    onClick={() => (pinned ? close() : setPinned(true))}
                    onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(true); }}
                    onPointerLeave={() => setHover(false)}
                    onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setHover(true); }}
                    onBlur={() => setHover(false)}
                    className="-my-1.5 ml-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full align-middle text-slate-500 hover:bg-slate-200/70 hover:text-[#17458F] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300">
                    <Info size={17} aria-hidden />
                </button>
            </PopoverAnchor>
            <PopoverContent id={id} role="tooltip" side="top" sideOffset={6} collisionPadding={12}
                onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()}
                // El propio botón decide si cierra: sin esto, tocarlo cerraría y volvería a abrir.
                onInteractOutside={e => { if (button.current?.contains(e.target as Node)) e.preventDefault(); }}
                className="w-auto max-w-[min(20rem,calc(100vw-1.5rem))] rounded-xl border-slate-200 bg-white px-3.5 py-2.5 text-[13px] font-normal leading-relaxed text-slate-700 shadow-lg">
                {children}
            </PopoverContent>
        </Popover>
    );
};

export default InfoTip;
