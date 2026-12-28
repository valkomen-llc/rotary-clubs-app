// ════════════════════════════════════════════════════════════════════
// Escribirle al encargado de un proyecto (v4.1484)
//
// WhatsApp abre la conversación con ese número en la sesión web de quien está
// en el panel; el correo abre su programa de correo. Nada se envía solo ni
// cuenta como recordatorio: el mensaje lo escribe y lo envía la persona.
// ════════════════════════════════════════════════════════════════════
import { Mail, MessageCircle } from 'lucide-react';
import type { ClubDeliveryProject } from '../../../../lib/documentTracking';

const BASE = 'inline-flex h-6 w-6 items-center justify-center rounded-full';

/** En el computador, WhatsApp Web sin la página intermedia de wa.me; en el teléfono, la aplicación. */
const whatsappChatUrl = (digits: string): string =>
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
        ? `https://wa.me/${digits}`
        : `https://web.whatsapp.com/send?phone=${digits}`;

const mailUrl = (email: string, projectName: string): string =>
    `mailto:${encodeURIComponent(email).replace(/%40/g, '@')}?subject=${encodeURIComponent(`Feria de Proyectos Rotary — ${projectName}`)}`;

const Off = ({ icon: Icon, reason }: { icon: typeof Mail; reason: string }) => (
    <span role="img" aria-label={reason} title={reason} className={`${BASE} cursor-not-allowed text-slate-300`}>
        <Icon size={13} />
    </span>
);

export const ContactIcons = ({ project: p }: { project: ClubDeliveryProject }) => {
    const c = p.contact;
    const quien = p.responsable || 'el encargado';
    const sinPermiso = 'Tu perfil no tiene acceso a los datos de contacto';
    return (
        <span className="inline-flex items-center gap-0.5">
            {c?.whatsapp ? (
                <a href={whatsappChatUrl(c.whatsapp)} target="_blank" rel="noopener noreferrer"
                    aria-label={`Escribir a ${quien} por WhatsApp`} title={`Escribir por WhatsApp a ${quien} · +${c.whatsapp}`}
                    className={`${BASE} bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white`}>
                    <MessageCircle size={13} />
                </a>
            ) : (
                <Off icon={MessageCircle} reason={!c ? sinPermiso : c.phoneRaw ? `El teléfono registrado no es válido para WhatsApp: ${c.phoneRaw}` : 'Sin teléfono registrado'} />
            )}
            {c?.email ? (
                <a href={mailUrl(c.email, p.projectName)}
                    aria-label={`Escribir a ${quien} por correo`} title={`Escribir un correo a ${quien} · ${c.email}`}
                    className={`${BASE} bg-sky-50 text-sky-700 hover:bg-sky-600 hover:text-white`}>
                    <Mail size={13} />
                </a>
            ) : (
                <Off icon={Mail} reason={!c ? sinPermiso : 'Sin correo registrado'} />
            )}
        </span>
    );
};
