// ════════════════════════════════════════════════════════════════════
// El marco de las dos alternativas de video de «Mi proyecto» (v4.1479)
//
// Las dos tarjetas comparten estructura para medir lo mismo: encabezado con la
// pestaña de detalle, estado, resumen y la acción abajo. El detalle —las
// recomendaciones del comité o el valor del Video Pitch— sólo se ve al
// desplegarlo, con el mismo control de «Formularios y recursos».
// ════════════════════════════════════════════════════════════════════
import { useId, type ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { BLUE } from './FormFields';
import { CardToggleButton, type CardToggle } from './CollapsibleCard';

export const VideoBullets = ({ items }: { items: string[] }) => (
    <ul className="space-y-2">
        {items.map(t => <li key={t} className="flex items-start gap-2 text-[14px] text-slate-700"><CheckCircle2 size={16} aria-hidden className="mt-0.5 shrink-0" style={{ color: BLUE }} /> <span>{t}</span></li>)}
    </ul>
);

const VideoOptionCard = ({ testId, icon, iconBackground, borderColor, title, subtitle, badges, summary, details, actions, open, onToggle }: CardToggle & {
    testId: string; icon: ReactNode; iconBackground: string; borderColor?: string;
    title: string; subtitle: ReactNode; badges?: ReactNode; summary: ReactNode;
    /** Sin detalle no hay pestaña: un control que no despliega nada sobra. */
    details?: ReactNode; actions: ReactNode;
}) => {
    const bodyId = useId();
    return (
        <div data-testid={testId} data-video-opcion={details && open ? 'abierta' : 'minimizada'}
            className={`flex min-w-0 flex-col rounded-2xl bg-white p-5 text-left sm:p-6 ${borderColor ? 'border-2 shadow-md' : 'border border-slate-200 shadow-sm'}`}
            style={borderColor ? { borderColor } : undefined}>
            <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: iconBackground, color: BLUE }}>{icon}</span>
                <div className="min-w-0 flex-1">
                    <h3 className="break-words text-xl font-bold leading-snug text-slate-900">{title}</h3>
                    <p className="text-[13px] font-semibold" style={{ color: BLUE }}>{subtitle}</p>
                </div>
                {details && <CardToggleButton open={open} onToggle={onToggle} title={title} bodyId={bodyId} label="Ver detalle" />}
            </div>
            {badges && <div className="mt-3 flex flex-wrap gap-1.5">{badges}</div>}
            <div className="mt-3">{summary}</div>
            {details && <div id={bodyId} hidden={!open} className="mt-5 border-t border-slate-200 pt-5">{details}</div>}
            <div className="mt-auto flex flex-wrap gap-x-5 gap-y-2 pt-5">{actions}</div>
        </div>
    );
};

export default VideoOptionCard;
