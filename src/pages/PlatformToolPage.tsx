/**
 * Herramientas de la plataforma dentro del sitio institucional (v4.1368.0)
 *
 * La agenda de capacitación (`/agendar-capacitacion`) y la gestión de una cita
 * (`/mi-capacitacion/:token`) se sirven en el DOMINIO PRINCIPAL
 * (clubplatform.org), dentro de la plantilla del sitio institucional: su barra
 * superior, su cabecera configurable y su pie.
 *
 *   · En clubplatform.org con el sitio EN VIVO → plantilla del sitio + herramienta.
 *   · En app.clubplatform.org con el sitio en vivo → redirige a la misma
 *     dirección del dominio principal, conservando los parámetros (el regreso
 *     de Stripe y los enlaces de los correos ya enviados siguen funcionando).
 *   · Sin sitio en vivo, o en el dominio de un club → la herramienta como antes.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useClub } from '../contexts/ClubContext';
import { PlatformSiteShell } from '../components/platform-site/PlatformSiteView';
import { leerJson } from '../lib/leerJson';
import type { ResolvedChrome } from '../lib/platformSiteSpec';

const API = import.meta.env.VITE_API_URL || '/api';

const Cargando = () => <div className="min-h-screen flex items-center justify-center bg-white text-gray-400 gap-2"><Loader2 className="w-5 h-5 animate-spin" aria-hidden /> Cargando…</div>;

const PlatformToolPage = ({ title, render }: { title: string; render: (embedded: boolean) => ReactNode }) => {
    const { isMainPlatform, isAppPortal } = useClub();
    const location = useLocation();
    const consulta = isMainPlatform || isAppPortal;
    const [estado, setEstado] = useState<'cargando' | 'plantilla' | 'sola'>(consulta ? 'cargando' : 'sola');
    const [chrome, setChrome] = useState<ResolvedChrome | null>(null);

    useEffect(() => {
        if (!consulta) return;
        let vivo = true;
        const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000);
        (async () => {
            try {
                const r = await fetch(`${API}/platform-site/public?path=/`, { signal: ctrl.signal, cache: 'no-store' });
                const { data: j } = await leerJson<any>(r);
                if (!vivo) return;
                if (!r.ok || !j?.page?.chrome || !j.live || !j.host) { setEstado('sola'); return; }
                if (isAppPortal) {
                    // La herramienta vive en el dominio principal.
                    window.location.replace(`https://${j.host}${location.pathname}${location.search}${location.hash}`);
                    return;
                }
                setChrome(j.page.chrome); setEstado('plantilla');
            } catch { if (vivo) setEstado('sola'); }
            finally { clearTimeout(timer); }
        })();
        return () => { vivo = false; ctrl.abort(); clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [consulta, isAppPortal]);

    useEffect(() => { if (estado === 'plantilla' && chrome) document.title = `${title} | ${chrome.name}`; }, [estado, chrome, title]);

    if (estado === 'cargando') return <Cargando />;
    if (estado === 'plantilla' && chrome) return <PlatformSiteShell chrome={chrome}>{render(true)}</PlatformSiteShell>;
    return <>{render(false)}</>;
};

export default PlatformToolPage;
