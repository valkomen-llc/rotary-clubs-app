// ════════════════════════════════════════════════════════════════════
// Tarjeta minimizable de «Formularios y recursos» — «Mi proyecto» (v4.1478)
//
// Minimizada: ícono, título, estado y la acción. Maximizada: además, la
// explicación, el avance y las fechas. El marco no es un botón —adentro van
// dos controles distintos: abrir el formulario y mostrar el detalle— y lo que
// la persona decidió se recuerda en su navegador.
// ════════════════════════════════════════════════════════════════════
import { useCallback, useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { BLUE } from './FormFields';

const STORAGE_KEY = 'mi_proyecto_tarjetas';
const readOpen = (): Record<string, boolean> => {
    try {
        const v = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch { return {}; }
};

/** Qué tarjetas están abiertas. Sin una decisión guardada vale `fallback`. */
export const useOpenCards = () => {
    const [open, setOpen] = useState<Record<string, boolean>>(readOpen);
    const save = useCallback((next: Record<string, boolean>) => {
        setOpen(prev => {
            const merged = { ...prev, ...next };
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch { /* sin almacenamiento: vale para esta visita */ }
            return merged;
        });
    }, []);
    const isOpen = (key: string, fallback = false) => open[key] ?? fallback;
    return { isOpen, save };
};

export interface CardToggle { open: boolean; onToggle: () => void }

/** La pestaña que minimiza y maximiza: la misma en toda la página. */
export const CardToggleButton = ({ open, onToggle, title, bodyId, label }: CardToggle & {
    title: string; bodyId: string;
    /** Texto visible junto a la flecha, donde el detalle no se adivina. */
    label?: string;
}) => (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={bodyId}
        aria-label={`${open ? 'Minimizar' : 'Ver detalle de'} «${title}»`} title={open ? 'Minimizar' : 'Ver detalle'}
        className={`-mr-1 flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${label ? 'min-w-10 px-2 text-[13px] font-semibold' : 'w-10'}`}>
        {label && <span className="hidden sm:inline">{open ? 'Minimizar' : label}</span>}
        <ChevronDown size={18} aria-hidden className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
    </button>
);

const CollapsibleCard = ({ icon, title, badge, action, notice, open, onToggle, muted = false, children }: CardToggle & {
    icon: ReactNode; title: string;
    /** Estado (y porcentaje): a la vista en las dos formas. */
    badge?: ReactNode;
    /** La acción de la tarjeta: a la vista en las dos formas. */
    action?: ReactNode;
    /** Un resultado o un error de la acción: nunca queda escondido. */
    notice?: ReactNode;
    muted?: boolean; children?: ReactNode;
}) => {
    const bodyId = useId();
    return (
        <div data-tarjeta={open ? 'abierta' : 'minimizada'}
            className={`flex h-full min-w-0 flex-col rounded-2xl border border-slate-200 p-4 text-left shadow-sm sm:p-5 ${muted ? 'bg-slate-50/70' : 'bg-white'}`}>
            <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `${BLUE}12`, color: BLUE }}>{icon}</span>
                <h3 className="min-w-0 flex-1 self-center break-words text-[16px] font-bold leading-snug text-slate-900">{title}</h3>
                <CardToggleButton open={open} onToggle={onToggle} title={title} bodyId={bodyId} />
            </div>
            <div id={bodyId} hidden={!open} className="pt-2">{children}</div>
            {notice}
            {(badge || action) && (
                <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3">
                    {badge}
                    {action && <div className="ml-auto text-right">{action}</div>}
                </div>
            )}
        </div>
    );
};

export default CollapsibleCard;
