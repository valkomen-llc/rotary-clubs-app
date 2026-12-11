import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from './useAuth';

const API = import.meta.env.VITE_API_URL || '/api';

export interface SetupItem {
    id: string;
    label: string;
    desc: string;
    done: boolean;
    href: string;
    category: 'identity' | 'content' | 'integrations';
    weight: number;
}

export interface SetupProgress {
    pct: number;
    isComplete: boolean;
    items: SetupItem[];
    remaining: number;
    loading: boolean;
    refresh: () => void;
}

// Pages accessible during setup mode (before 100% completion)
export const SETUP_ALLOWED_PATHS = [
    // v4.1348 — El sitio institucional de la plataforma no depende de la configuración del
    // club de quien entra: su acceso lo decide el servidor (administrador central, editor o revisor).
    '/admin/sitio-institucional',
    '/admin/dashboard',
    '/admin/mi-club',
    '/admin/imagenes-sitio',
    '/admin/noticias',
    '/admin/proyectos',
    '/admin/calendario',
    '/admin/miembros',
    '/admin/leads',
    '/admin/crm',
    // v4.1412 — WhatsApp Inteligente: lo habilita el superadministrador por club
    // (Gestión de Módulos) y no depende de que el sitio esté configurado al
    // 100 %: un club atiende su WhatsApp aunque su sitio siga en construcción.
    '/admin/whatsapp-inteligente',
    '/admin/usuarios',
    '/admin/media',
    '/admin/faqs',
    '/admin/integraciones',
    '/admin/descargas',
    '/admin/configuracion-sitio',
    '/admin/rotaract',
    '/admin/interact',
    '/admin/intercambios-jovenes',
    '/admin/ngse',
    '/admin/rotex',
    '/admin/tienda',
    '/admin/ordenes',
    '/admin/boveda',
    '/admin/estados-financieros',
    // Centro de Inteligencia disponible desde el día 1 — el cerebro absorbe
    // contenido (posts, proyectos, eventos, documentos institucionales)
    // automáticamente mientras se configura el sitio. Bloquearlo durante
    // setup contradice la naturaleza del feature: que aprenda mientras crece.
    '/admin/inteligencia',
    // v4.424: Menus requested to be unlocked during setup mode
    '/admin/analytics',
    '/admin/content-studio',
    '/admin/email',
    // v4.1442: Marketing por Correo Electrónico es de cada sitio desde el día 1
    // (conectar el proveedor no depende de haber terminado el setup del sitio web).
    '/admin/email-marketing',
    '/admin/eventos',
    '/admin/configuracion',
    // Módulo de Capacitaciones y Soporte (v4.563): accesible desde el día 1 para
    // que el sitio pueda reservar acompañamiento durante su propio setup.
    '/admin/agenda-soporte',
    '/admin/capacitaciones',
];

// v4.408: lista de sitios cuyo setup wizard se bypassea — el menú entero
// se activa aunque el setup % esté incompleto. Útil para sitios en desarrollo
// que necesitan acceso a todas las secciones para configurarse en paralelo
// (ej. Programa de Intercambio RYE 4281 mientras se carga el contenido inicial).
//
// Match case-insensitive contra club.name o club.subdomain. Para agregar otro,
// sumar string acá. Para hacerlo dinámico en el futuro: feature flag en DB.
const SETUP_BYPASS_PATTERNS = [
    'rye 4281',
    'rye-4281',
    'rye4281'
];

const clubMatchesBypass = (club: any): boolean => {
    if (!club) return false;
    const name = String(club?.name || '').toLowerCase();
    const subdomain = String(club?.subdomain || '').toLowerCase();
    return SETUP_BYPASS_PATTERNS.some(pattern =>
        name.includes(pattern) || subdomain === pattern
    );
};

export function useSetupProgress(): SetupProgress {
    const { token, user } = useAuth();
    const [stats, setStats] = useState<any>(null);
    const [gaConfigured, setGaConfigured] = useState(false);
    const [loading, setLoading] = useState(true);
    const [refreshKey, setRefreshKey] = useState(0);

    const club = useMemo(() => {
        try { return JSON.parse(localStorage.getItem('rotary_club') || '{}'); }
        catch { return {}; }
    }, [refreshKey]);

    const fetchData = useCallback(() => {
        if (!token) { setLoading(false); return; }
        setLoading(true);

        const headers = { Authorization: `Bearer ${token}` };

        Promise.all([
            fetch(`${API}/admin/stats`, { headers }).then(r => r.ok ? r.json() : null).catch(() => null),
            fetch(`${API}/translate/analytics`).then(r => r.json()).catch(() => null),
        ]).then(([statsData, gaData]) => {
            if (statsData) setStats(statsData);
            setGaConfigured(!!(gaData?.gaId && gaData.gaId.startsWith('G-')));
            setLoading(false);
        });
    }, [token, refreshKey]);

    useEffect(() => { fetchData(); }, [fetchData]);

    const refresh = useCallback(() => setRefreshKey(k => k + 1), []);

    const items: SetupItem[] = useMemo(() => [
        {
            id: 'club-info', label: 'Información del club',
            desc: 'Logo, descripción, contacto, colores y redes sociales',
            done: !!(club?.logo && club?.description && club.description.length > 20),
            href: '/admin/mi-club', category: 'identity', weight: 15,
        },
        {
            id: 'hero', label: 'Imágenes principales',
            desc: 'Configura las imágenes del hero y secciones del sitio',
            done: false, // Checked via settings/hero
            href: '/admin/imagenes-sitio', category: 'identity', weight: 10,
        },
        {
            id: 'project', label: 'Primer proyecto',
            desc: 'Documenta al menos un proyecto activo del club',
            done: (stats?.projects || 0) > 0,
            href: '/admin/proyectos', category: 'content', weight: 15,
        },
        {
            id: 'news', label: 'Primera noticia',
            desc: 'Publica una noticia o artículo sobre el club',
            done: (stats?.posts || 0) > 0,
            href: '/admin/noticias', category: 'content', weight: 15,
        },
        {
            id: 'members', label: 'Directorio de socios',
            desc: 'Agrega al menos un socio al directorio',
            done: (stats?.users || 0) > 1,
            href: '/admin/usuarios', category: 'content', weight: 15,
        },
        {
            id: 'media', label: 'Galería multimedia',
            desc: 'Sube fotos o videos del club',
            done: (stats?.media || 0) > 0,
            href: '/admin/media', category: 'content', weight: 10,
        },
        {
            id: 'faqs', label: 'Preguntas frecuentes',
            desc: 'Agrega al menos una pregunta frecuente',
            done: false, // Will need API check
            href: '/admin/faqs', category: 'content', weight: 10,
        },
        {
            id: 'ga4', label: 'Google Analytics',
            desc: 'Conecta GA4 para medir el tráfico de tu sitio',
            done: gaConfigured,
            href: '/admin/integraciones', category: 'integrations', weight: 10,
        },
    ], [club, stats, gaConfigured]);

    const totalWeight = items.reduce((a, b) => a + b.weight, 0);
    const doneWeight = items.filter(i => i.done).reduce((a, b) => a + b.weight, 0);
    const pct = Math.round((doneWeight / totalWeight) * 100);

    // Super admins bypass setup requirements
    const isSuperAdmin = user?.role === 'administrator';
    // v4.408: sitios marcados como bypass también saltean el wizard.
    const isBypassedClub = clubMatchesBypass(club);

    return {
        pct: (isSuperAdmin || isBypassedClub) ? 100 : pct,
        isComplete: (isSuperAdmin || isBypassedClub) ? true : pct >= 100,
        items,
        remaining: items.filter(i => !i.done).length,
        loading,
        refresh,
    };
}
