/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0) — cómo se mueven los dibujos.
 *
 * En Valkomerce esto vive en `@valkomerce/domain` (`sections.ts`): el tipo
 * `ProcessMotion`, sus límites y el movimiento recomendado. Aquí sale del
 * espejo del sitio institucional (`src/lib/platformSiteSpec.ts`), que lo
 * comparte con el servidor (`server/lib/platformSiteSpec.js`) y lo comprueba
 * `test:platform-site`. Los valores son los MISMOS que los de Valkomerce.
 */
export {
    DEFAULT_PROCESS_MOTION,
    PROCESS_MOTION_LIMITS,
    PROCESS_VISUALS,
    PROCESS_VISUAL_LABELS,
    visualLabels,
    type ProcessMotion,
    type ProcessVisual,
} from '../../../lib/platformSiteSpec';
