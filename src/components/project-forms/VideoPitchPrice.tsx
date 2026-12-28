// ════════════════════════════════════════════════════════════════════
// El precio del Video Pitch Profesional (v4.1477)
//
// UN solo lugar para mostrarlo: la tarjeta de «Mi proyecto» y el resumen
// antes de pagar. Todos los valores —precio, valor habitual, reducción y
// frase— llegan RESUELTOS del servidor (`plan`), del mismo catálogo que arma
// la orden y la sesión de pago. Acá no se escribe ni se calcula una cifra.
// ════════════════════════════════════════════════════════════════════
import type { VpPlan } from '../../lib/videoPitch';

export const PRICE_EXPLANATION = 'El valor está destinado a cubrir el consumo de tokens y los recursos de generación de los modelos de inteligencia artificial integrados en la plataforma para la producción de tu Video Pitch Profesional.';
export const PRICE_CONTEXT = 'La evolución de la tecnología y la optimización de nuestros procesos permiten facilitar el acceso de los clubes a esta herramienta.';

const VideoPitchPrice = ({ plan, from = false }: { plan: VpPlan; from?: boolean }) => (
    <div data-testid="video-pitch-price" className="rounded-xl border px-4 py-3.5" style={{ borderColor: '#F7A81B66', background: '#FFFBF2' }}>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div>
                {plan.referencePriceLabel && (
                    <p className="text-[13px] text-slate-600">Valor habitual: <s translate="no" className="font-semibold">{plan.referencePriceLabel}</s></p>
                )}
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[13px] font-semibold text-slate-700">{plan.referencePriceLabel ? 'Valor especial:' : from ? 'Desde' : 'Valor:'}</span>
                    <span translate="no" className="text-[32px] font-extrabold leading-none" style={{ color: '#17458F' }}>{plan.priceLabel}</span>
                </p>
            </div>
            {Boolean(plan.savingsPercent) && (
                <span className="rounded-full px-3 py-1 text-[13px] font-bold" style={{ background: '#F7A81B', color: '#0c3c7c' }}>{plan.savingsPercent} % de reducción</span>
            )}
        </div>
        {plan.priceNote && <p className="mt-1.5 text-[13px] font-semibold text-slate-700">{plan.priceNote}</p>}
    </div>
);

/** Colores de las etapas de producción, en el orden del reparto. */
const CREDIT_COLORS = ['#17458F', '#0EA5A4', '#F7A81B', '#7C3AED', '#64748B'];
const fmtCredits = (n: number) => Number(n || 0).toLocaleString('es-CO');

/**
 * El cupo de créditos de producción IA de un plan y su reparto por etapa
 * (v4.1297): es lo que hace legible el valor —se cubre la producción asistida
 * por IA—, no una tarifa arbitraria.
 */
export const CreditsMeter = ({ plan, stages }: { plan: VpPlan; stages: { key: string; label: string; hint: string }[] }) => {
    if (!plan.creditsIncluded || !plan.creditsBreakdown?.length) return null;
    const hintOf = (key: string) => stages.find(s => s.key === key)?.hint || '';
    return (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-[12px] font-bold text-slate-800">{fmtCredits(plan.creditsIncluded)} créditos de producción IA incluidos</p>
            <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                {plan.creditsBreakdown.map((b, i) => <span key={b.key} title={`${b.label}: ${b.share}%`} style={{ width: `${b.share}%`, background: CREDIT_COLORS[i % CREDIT_COLORS.length] }} />)}
            </div>
            <ul className="mt-2 space-y-1">
                {plan.creditsBreakdown.map((b, i) => (
                    <li key={b.key} className="flex items-start gap-2 text-[11.5px] text-slate-600" title={hintOf(b.key)}>
                        <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: CREDIT_COLORS[i % CREDIT_COLORS.length] }} />
                        <span className="flex-1">{b.label}</span>
                        <span className="shrink-0 font-semibold text-slate-700">{fmtCredits(Math.round((plan.creditsIncluded * b.share) / 100))} <span className="font-normal text-slate-400">· {b.share}%</span></span>
                    </li>
                ))}
            </ul>
        </div>
    );
};

export default VideoPitchPrice;
