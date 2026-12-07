// ════════════════════════════════════════════════════════════════════════════
// /clubes/portal — el portal ANTERIOR de clubes, retirado en v4.1438
//
// Tenía su propia base de contraseñas (`DistrictClubAccount`), entregaba el
// club a quien escribiera su correo en el formulario y devolvía el token de
// restablecimiento en la respuesta. Lo reemplaza «Mi Club», en el panel
// personal, con la cuenta de Club Platform y la aprobación del distrito.
// Esta dirección se conserva para que los enlaces viejos expliquen el cambio.
// ════════════════════════════════════════════════════════════════════════════

import React, { useEffect } from 'react';
import { Building2, ArrowRight } from 'lucide-react';
import Navbar from '../sections/Navbar';
import Footer from '../sections/Footer';
import { MI_CLUB_PATH } from '../lib/clubRepresentationSpec';

const ClubPortalPage: React.FC = () => {
    // El token del portal anterior ya no abre nada: se retira del navegador.
    useEffect(() => {
        try { localStorage.removeItem('rotary_club_portal_token'); } catch { /* modo privado */ }
    }, []);

    return (
        <div className="min-h-screen bg-rotary-concrete">
            <Navbar />
            <main className="mx-auto flex min-h-[60vh] max-w-xl items-center px-4 py-16">
                <section className="w-full rounded-2xl bg-white p-8 text-center shadow-sm">
                    <Building2 className="mx-auto mb-4 h-10 w-10 text-rotary-blue" />
                    <h1 className="text-2xl font-bold text-slate-900">El portal de clubes ahora es «Mi Club»</h1>
                    <p className="mt-3 text-sm leading-relaxed text-slate-600">
                        La información de tu club se gestiona desde tu panel personal de Club Platform. Ingresa con tu correo y
                        tu contraseña de siempre: si tenías acceso al portal anterior, tu solicitud de representación quedó
                        pendiente de la aprobación del distrito.
                    </p>
                    <a href={MI_CLUB_PATH} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-rotary-blue px-6 py-3 text-sm font-bold text-white hover:opacity-90">
                        Ir a Mi Club <ArrowRight className="h-4 w-4" />
                    </a>
                </section>
            </main>
            <Footer />
        </div>
    );
};

export default ClubPortalPage;
