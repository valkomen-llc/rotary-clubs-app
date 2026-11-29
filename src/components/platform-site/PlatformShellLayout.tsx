/**
 * La plantilla persistente de clubplatform.org (v4.1369.0): barra superior,
 * cabecera y pie montados UNA vez; al navegar sólo cambia <main>.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { ContentLoading, PlatformSiteShell } from './PlatformSiteView';
import { PlatformHostContext, cachedPublic, chromeForPath, fetchPublic } from './platformHost';
import type { ResolvedChrome } from '../../lib/platformSiteSpec';

const PlatformShellLayout = () => {
    const { pathname, hash } = useLocation();
    const [home, setHome] = useState<ResolvedChrome | null>(() => cachedPublic('/')?.page.chrome || null);
    const [estado, setEstado] = useState<'cargando' | 'listo' | 'sin-sitio'>(home ? 'listo' : 'cargando');
    const [pageChrome, setPageChromeState] = useState<{ path: string; chrome: ResolvedChrome } | null>(null);

    useEffect(() => {
        let vivo = true;
        fetchPublic('/').then(({ ok, data }) => {
            if (!vivo) return;
            if (ok && data?.live && data.page?.chrome) { setHome(data.page.chrome); setEstado('listo'); }
            else if (!home) setEstado('sin-sitio');
        }).catch(() => { if (vivo && !home) setEstado('sin-sitio'); });
        return () => { vivo = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Las herramientas del sitio se adelantan: al pulsar su botón ya están descargadas.
    useEffect(() => {
        const t = setTimeout(() => { import('../../pages/PlatformToolPage').catch(() => {}); import('../../pages/AgendarCapacitacion').catch(() => {}); }, 1500);
        return () => clearTimeout(t);
    }, []);

    // Una página nueva empieza arriba (un ancla la resuelve la propia página).
    const prev = useRef(pathname);
    useEffect(() => { if (prev.current !== pathname && !hash) window.scrollTo(0, 0); prev.current = pathname; }, [pathname, hash]);

    const setPageChrome = useCallback((path: string, chrome: ResolvedChrome | null) => setPageChromeState(chrome ? { path, chrome } : null), []);
    const chrome = useMemo(() => {
        if (pageChrome && pageChrome.path === pathname) return pageChrome.chrome;
        return home ? chromeForPath(home, pathname) : null;
    }, [home, pageChrome, pathname]);
    const ctx = useMemo(() => (chrome ? { chrome, setPageChrome } : null), [chrome, setPageChrome]);

    // Sin sitio en vivo: las páginas hacen lo de siempre (llevar al panel, o la herramienta sola).
    if (estado === 'sin-sitio' || (estado === 'listo' && !chrome)) return <Outlet />;
    if (estado === 'cargando' || !chrome || !ctx) return <div className="min-h-screen bg-white" />;
    return (
        <PlatformHostContext.Provider value={ctx}>
            <PlatformSiteShell chrome={chrome}>
                <Suspense fallback={<ContentLoading />}><Outlet /></Suspense>
            </PlatformSiteShell>
        </PlatformHostContext.Provider>
    );
};

export default PlatformShellLayout;
