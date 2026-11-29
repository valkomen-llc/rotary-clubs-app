/**
 * Herramientas de la plataforma dentro del sitio institucional (v4.1368.0)
 *
 * La agenda de capacitación (`/agendar-capacitacion`) y la gestión de una cita
 * (`/mi-capacitacion/:token`) se sirven en el DOMINIO PRINCIPAL
 * (clubplatform.org), dentro de la plantilla del sitio institucional: su barra
 * superior, su cabecera configurable y su pie.
 *
 *   · En clubplatform.org con el sitio EN VIVO → sólo la herramienta: la barra,
 *     la cabecera y el pie los mantiene montados `PlatformShellLayout` (v4.1369).
 *   · En app.clubplatform.org con el sitio en vivo → redirige a la misma
 *     dirección del dominio principal, conservando los parámetros (el regreso
 *     de Stripe y los enlaces de los correos ya enviados siguen funcionando).
 *   · Sin sitio en vivo, o en el dominio de un club → la herramienta como antes.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useClub } from '../contexts/ClubContext';
import { usePlatformHost } from '../components/platform-site/platformHost';
import { leerJson } from '../lib/leerJson';

const API = import.meta.env.VITE_API_URL || '/api';

const Cargando = () => <div className="min-h-screen flex items-center justify-center bg-white text-gray-400 gap-2"><Loader2 className="w-5 h-5 animate-spin" aria-hidden /> Cargando…</div>;

const PlatformToolPage = ({ title, render }: { title: string; render: (embedded: boolean) => ReactNode }) => {
    const { isAppPortal } = useClub();
    const shell = usePlatformHost();
    const location = useLocation();
    // v4.1369: en clubplatform.org la plantilla persistente ya está montada
    // (`PlatformShellLayout`); aquí sólo cambia el contenido, sin pantalla en blanco.
    const [estado, setEstado] = useState<'cargando' | 'sola'>(isAppPortal && !shell ? 'cargando' : 'sola');

    useEffect(() => {
        if (!isAppPortal || shell) return;
        let vivo = true;
        const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000);
        (async () => {
            try {
                const r = await fetch(`${API}/platform-site/public?path=/`, { signal: ctrl.signal, cache: 'no-store' });
                const { data: j } = await leerJson<any>(r);
                if (!vivo) return;
                if (r.ok && j?.page?.chrome && j.live && j.host) {
                    // La herramienta vive en el dominio principal.
                    window.location.replace(`https://${j.host}${location.pathname}${location.search}${location.hash}`);
                    return;
                }
                setEstado('sola');
            } catch { if (vivo) setEstado('sola'); }
            finally { clearTimeout(timer); }
        })();
        return () => { vivo = false; ctrl.abort(); clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isAppPortal, shell ? 1 : 0]);

    useEffect(() => { if (shell) document.title = `${title} | ${shell.chrome.name}`; }, [shell, title]);

    if (shell) return <>{render(true)}</>;
    if (estado === 'cargando') return <Cargando />;
    return <>{render(false)}</>;
};

export default PlatformToolPage;
