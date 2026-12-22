
export interface ClubConfig {
    id: string;
    name: string;
    description?: string;
    city?: string;
    country?: string;
    domain: string;
    subdomain?: string;
    logo?: string;
    footerLogo?: string;
    endPolioLogo?: string;
    favicon?: string;
    logoText: string;
    productsCount?: number;
    eventsCount?: number;
    /** Programas (v4.1280): cuántos muestra este sitio en el menú y, si es uno solo, cuál. */
    programsNav?: { count: number; single?: { slug: string; name: string } | null };
    storeActive?: boolean;
    logoHeaderSize?: number;
    onboardingCompleted?: boolean;
    onboardingStep?: number;
    status?: string;
    colors: {
        primary: string;
        secondary: string;
        actionBg?: string;
        joinBg?: string;
        areasBg?: string;
        footerBg?: string;
        copyrightBg?: string;
        copyrightText?: string;
        buttonBg?: string;
        buttonHoverBg?: string;
        buttonText?: string;
        buttonTextHover?: string;
    };
    eventHeroImages?: { url: string; alt?: string }[];
    eventNavMenu?: { [key: string]: boolean };
    eventNavExtra?: { label: string; href: string; external?: boolean }[];
    eventNavOrder?: { id?: string; kind: 'fixed' | 'custom'; key?: string; label?: string; href?: string; external?: boolean; enabled?: boolean; parentId?: string | null }[];
    eventSections?: { [key: string]: boolean };
    footerConfig?: {
        logoTop?: string;
        logoBottom?: string;
        menu1Title?: string;
        menu1Items?: { label: string; href: string; external?: boolean }[];
        menu2Title?: string;
        menu2Items?: { label: string; href: string; external?: boolean }[];
    };
    actionContent?: { title?: string; text?: string; buttonText?: string; buttonUrl?: string; icon?: string; iconColor?: string; titleHighlight?: string; titleHighlightColor?: string };
    statsContent?: { icon?: string; color?: string; value?: string; text?: string }[];
    joinContent?: { title?: string; text?: string; buttonText?: string; buttonUrl?: string; icon?: string; titleHighlight?: string; titleHighlightColor?: string };
    foundationContent?: { title?: string; text?: string; buttonText?: string; buttonUrl?: string; icon?: string; titleHighlight?: string; titleHighlightColor?: string };
    causesContent?: { text?: string; buttonText?: string; buttonUrl?: string; icon?: string };
    type?: string;
    social: { platform: string; url: string }[];
    contact: {
        email: string;
        phone: string;
        address: string;
    };
    paymentConfigs?: any[];
    isMainPlatform?: boolean;
    archetype?: any;
    settings?: any;
    storeConfig?: any;
    members?: any[];
    expirationBannerActive?: boolean;
    expirationBannerMessage?: string;
    /**
     * Estado de la suscripción del sitio: 'active' | 'expired' | 'inactive' | 'pending'.
     * Viaja desde v4.878 porque la barra de vencimiento se DERIVA de él — hasta
     * entonces dependía sólo de la casilla, y marcar un sitio como «Expirado»
     * no mostraba nada. Ver `src/lib/siteExpiration.ts`.
     */
    subscriptionStatus?: string;
    /** Fecha de expiración de la suscripción (ISO). Desde v4.1204 entra al criterio de la barra. */
    expirationDate?: string | null;
    developmentBannerActive?: boolean;
    developmentBannerMessage?: string;
    /** Idioma por defecto del sitio (código: 'es', 'en', …). Va de primero en el selector. */
    defaultLanguage?: string;
    /** Ventana de idioma al entrar: 'always' | 'mismatch' | 'off'; '' = según el tipo de sitio (v4.1468). */
    languagePrompt?: string;
    /** Imagen de cabecera de la sección de estadísticas (banner con el ancho de las 3 cajas). */
    statsImage?: string;
    /** Proporción del banner de estadísticas: '4:1' | '3:1' | '2:1' | '16:9'. Default '2:1'. */
    statsImageAspect?: string;
    /**
     * Botones CTA de la cabecera (navbar), configurables por sitio: hasta 2 entradas
     * { label, labelEs, url, urlEs }. `label`/`url` son el texto y enlace internacionales
     * (idiomas ≠ Español); `labelEs`/`urlEs` son el texto y enlace en Español (se usan cuando
     * el idioma activo es 'es'). Si un campo va vacío, cae a su variante; si ambos van vacíos,
     * se usa el valor por defecto ('Contribuye' → /maneras-de-contribuir, etc.).
     */
    headerCtas?: { label?: string; labelEs?: string; url?: string; urlEs?: string }[];
}

// Default/Fallback configuration for when API is loading or fails
export const DEFAULT_CLUB: ClubConfig = {
    id: 'loading',
    name: 'Cargando Club...',
    domain: 'localhost',
    logoText: 'Rotary',
    productsCount: 0,
    eventsCount: 0,
    storeActive: false,
    colors: {
        primary: '#013388', // Rotary Blue
        secondary: '#E29C00', // Rotary Gold
    },
    social: [],
    contact: {
        email: '',
        phone: '',
        address: '',
    }
};

export const getClubByHostname = (hostname: string): ClubConfig => {
    // This is now just a fallback. The real source of truth is the API in ClubContext.tsx
    return { ...DEFAULT_CLUB, domain: hostname };
};
