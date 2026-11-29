/**
 * La ruta de diseño del dominio del sitio institucional (v4.1369.0).
 *
 * En cualquier otro dominio es transparente (`<Outlet />`) y no descarga nada.
 * En clubplatform.org carga perezosamente `PlatformShellLayout`, que mantiene
 * fijas la barra superior, la cabecera y el pie, y cambia sólo el contenido.
 */
import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { useClub } from '../../contexts/ClubContext';
import { lazyWithRetry } from '../../lib/lazyWithRetry';

const PlatformShellLayout = lazyWithRetry(() => import('./PlatformShellLayout'), 'PlatformShellLayout');

const PlatformHostLayout = () => {
    const { isMainPlatform } = useClub();
    if (!isMainPlatform) return <Outlet />;
    return <Suspense fallback={<div className="min-h-screen bg-white" />}><PlatformShellLayout /></Suspense>;
};

export default PlatformHostLayout;
