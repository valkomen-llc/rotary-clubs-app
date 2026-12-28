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

export default VideoPitchPrice;
