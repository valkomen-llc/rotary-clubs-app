// ════════════════════════════════════════════════════════════════════
// El avance documental en la cabecera de «Mi proyecto» (v4.1478)
//
// La MISMA cifra del panel «Avance documental» y del comité: llega calculada
// del servidor. Al pulsarla se va al detalle de lo que falta.
// ════════════════════════════════════════════════════════════════════
import type { ClubDocStatus } from './DocumentProgressPanel';

const R = 30;
const LEN = 2 * Math.PI * R;

const ProgressSummary = ({ status, onOpen }: { status: ClubDocStatus; onOpen: () => void }) => {
    const pct = Math.max(0, Math.min(100, status.overallPct));
    const faltan = status.pending.length;
    const detalle = status.complete ? 'Documentación completa' : faltan === 1 ? 'Falta 1 por completar' : faltan > 1 ? `Faltan ${faltan} por completar` : 'Ver el detalle';
    return (
        <button type="button" onClick={onOpen} data-testid="header-progress"
            className="flex w-full items-center gap-4 rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-left transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:w-auto">
            <span className="relative flex h-[72px] w-[72px] shrink-0 items-center justify-center">
                <svg viewBox="0 0 72 72" className="absolute inset-0 -rotate-90" aria-hidden>
                    <circle cx="36" cy="36" r={R} fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="7" />
                    {pct > 0 && <circle cx="36" cy="36" r={R} fill="none" stroke="#F7A81B" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(LEN * pct) / 100} ${LEN}`} />}
                </svg>
                <span className="text-lg font-extrabold tabular-nums text-white">{pct}%</span>
            </span>
            <span className="min-w-0">
                <span className="block text-[15px] font-bold leading-tight text-white">Avance documental</span>
                <span className="mt-1 block text-[13px] text-white/85">{detalle}</span>
            </span>
        </button>
    );
};

export default ProgressSummary;
