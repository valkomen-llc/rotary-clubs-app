// ════════════════════════════════════════════════════════════════════════════
// «Rotario ayuda a Rotario» — el formulario de contacto emergente (v4.1396)
//
// Lo abre el botón principal del cierre de la landing. NO es un formulario de
// aporte ni de pago: es una solicitud de información. Cada envío entra al mismo
// lugar que el formulario de Contacto del sitio —la tabla `Lead`, por
// `POST /api/leads/submit`, con el `clubId` del sitio del Distrito— y se ve en
// el panel en «Contactos & Leads» con el origen «Rotario ayuda a Rotario».
// El servidor ya manda el acuse a la persona y el aviso a los administradores.
//
// Datos personales: sólo los necesarios para responder, con autorización de
// tratamiento expresa (Ley 1581 de 2012). Un campo trampa oculto descarta bots
// sin molestar a las personas.
// ════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Mail } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { leerJson } from '../../lib/leerJson';
import { readUtm, trackSolidarity, SOLIDARITY_PAGE } from '../../lib/solidarityCampaign';

const API = import.meta.env.VITE_API_URL || '/api';

export const SOLIDARITY_LEAD_SOURCE = 'rotario_ayuda_rotario';

export const CONTACT_ROLES = [
    'Socio(a) de un club rotario',
    'Presidente(a) de club',
    'Secretario(a) de club',
    'Tesorero(a) de club',
    'Rotaract / Interact',
    'Amigo(a) de Rotary / no rotario',
];

export const CONTACT_TOPICS = [
    'Quiero hacer mi aporte solidario',
    'Procedimiento de recaudo y reporte del club',
    'Códigos de control',
    'Reconocimiento y selección del benefactor',
    'Otra consulta',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface FormState {
    nombre: string; email: string; telefono: string; club: string;
    rol: string; motivo: string; mensaje: string; acepta: boolean; sitio: string;
}
const EMPTY: FormState = { nombre: '', email: '', telefono: '', club: '', rol: '', motivo: CONTACT_TOPICS[0], mensaje: '', acepta: false, sitio: '' };

const INPUT = 'mt-1 w-full rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-900 outline-none transition focus:border-rotary-blue focus:ring-2 focus:ring-blue-100';
const LABEL = 'block text-sm font-semibold text-gray-800';

/** Lo que valida el formulario antes de enviar. Puro, para poder probarlo. */
export function contactErrors(f: Pick<FormState, 'nombre' | 'email' | 'motivo' | 'acepta'>): Record<string, string> {
    const e: Record<string, string> = {};
    if (f.nombre.trim().length < 3) e.nombre = 'Escribe tu nombre completo.';
    if (!EMAIL_RE.test(f.email.trim())) e.email = 'Escribe un correo electrónico válido.';
    if (!f.motivo) e.motivo = 'Elige el motivo de tu consulta.';
    if (!f.acepta) e.acepta = 'Necesitamos tu autorización para responderte.';
    return e;
}

export default function SolidarityContactDialog({ open, onOpenChange, clubId }: { open: boolean; onOpenChange: (open: boolean) => void; clubId: string }) {
    const [form, setForm] = useState<FormState>(EMPTY);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    const [failure, setFailure] = useState('');
    const firstField = useRef<HTMLInputElement | null>(null);

    // Cada vez que se abre, formulario limpio (salvo que esté enviando).
    useEffect(() => {
        if (open) {
            setSent(false); setFailure(''); setErrors({});
            trackSolidarity('solidarity_campaign_cta_click', { cta: 'contact_open' });
        }
    }, [open]);

    const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
        setForm(f => ({ ...f, [k]: v }));
        if (errors[k as string]) setErrors(e => { const n = { ...e }; delete n[k as string]; return n; });
    };

    const submit = async (ev: React.FormEvent) => {
        ev.preventDefault();
        if (sending) return;
        const found = contactErrors(form);
        setErrors(found);
        if (Object.keys(found).length) return;
        // El campo trampa: una persona nunca lo ve ni lo llena.
        if (form.sitio) { setSent(true); return; }

        setSending(true); setFailure('');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20000);
        try {
            const detalle = [
                form.mensaje.trim(),
                '',
                `Motivo: ${form.motivo}`,
                form.club.trim() ? `Club: ${form.club.trim()}` : '',
                form.rol ? `Relación con Rotary: ${form.rol}` : '',
            ].filter((l, i) => l || i === 1).join('\n').trim();

            const res = await fetch(`${API}/leads/submit`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({
                    name: form.nombre.trim(),
                    email: form.email.trim(),
                    phone: form.telefono.trim() || null,
                    subject: `Rotario ayuda a Rotario — ${form.motivo}`,
                    message: detalle,
                    clubId: clubId || null,
                    source: SOLIDARITY_LEAD_SOURCE,
                    metadata: {
                        campaign: SOLIDARITY_PAGE,
                        topic: form.motivo,
                        club: form.club.trim() || null,
                        role: form.rol || null,
                        consent: { accepted: true, at: new Date().toISOString(), text: 'Autorizo el tratamiento de mis datos para responder esta solicitud (Ley 1581 de 2012).' },
                        utm: readUtm(window.location.search),
                        url: window.location.href,
                    },
                }),
            });
            const { data } = await leerJson<{ success?: boolean; error?: string }>(res);
            if (!res.ok) throw new Error(data?.error || `Error ${res.status}`);
            setSent(true);
            setForm(EMPTY);
            trackSolidarity('solidarity_campaign_contact_submit', { topic: form.motivo });
        } catch {
            setFailure('No pudimos enviar tu mensaje. Revisa tu conexión e inténtalo de nuevo.');
        } finally {
            clearTimeout(timer);
            setSending(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className="max-h-[92vh] overflow-y-auto font-sans sm:max-w-xl"
                onOpenAutoFocus={(e) => { e.preventDefault(); firstField.current?.focus(); }}
            >
                {sent ? (
                    <div className="py-6 text-center" role="status">
                        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" aria-hidden="true" />
                        <DialogTitle className="mt-4 text-2xl font-bold text-[#333333]">¡Gracias por escribirnos!</DialogTitle>
                        <DialogDescription className="mt-3 text-base text-gray-600">
                            Recibimos tu mensaje. El equipo de la campaña Rotario ayuda a Rotario del Distrito 4281 te responderá muy pronto al correo que registraste.
                        </DialogDescription>
                        <button type="button" onClick={() => onOpenChange(false)}
                            className="mt-6 rounded-full bg-rotary-blue px-8 py-3 text-sm font-bold text-white hover:bg-[#00246C] focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">
                            Cerrar
                        </button>
                    </div>
                ) : (
                    <>
                        <DialogHeader className="text-left">
                            <p className="text-xs font-bold uppercase tracking-[0.18em] text-rotary-blue">Rotario ayuda a Rotario</p>
                            <DialogTitle className="text-2xl font-bold text-[#333333]">Escríbenos y resolvemos tus dudas</DialogTitle>
                            <DialogDescription className="text-sm text-gray-600">
                                Cuéntanos en qué podemos ayudarte. El equipo de la campaña del Distrito 4281 te responderá por correo.
                            </DialogDescription>
                        </DialogHeader>

                        <form onSubmit={submit} noValidate className="mt-2 space-y-4">
                            <div>
                                <label htmlFor="sc-nombre" className={LABEL}>Nombre completo <span className="text-red-600" aria-hidden="true">*</span></label>
                                <input id="sc-nombre" ref={firstField} autoComplete="name" value={form.nombre} onChange={e => set('nombre', e.target.value)}
                                    aria-invalid={!!errors.nombre} aria-describedby={errors.nombre ? 'sc-nombre-err' : undefined} className={INPUT} maxLength={120} />
                                {errors.nombre && <p id="sc-nombre-err" className="mt-1 text-xs font-semibold text-red-600">{errors.nombre}</p>}
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label htmlFor="sc-email" className={LABEL}>Correo electrónico <span className="text-red-600" aria-hidden="true">*</span></label>
                                    <input id="sc-email" type="email" autoComplete="email" inputMode="email" value={form.email} onChange={e => set('email', e.target.value)}
                                        aria-invalid={!!errors.email} aria-describedby={errors.email ? 'sc-email-err' : undefined} className={INPUT} maxLength={160} />
                                    {errors.email && <p id="sc-email-err" className="mt-1 text-xs font-semibold text-red-600">{errors.email}</p>}
                                </div>
                                <div>
                                    <label htmlFor="sc-tel" className={LABEL}>Celular / WhatsApp</label>
                                    <input id="sc-tel" type="tel" autoComplete="tel" inputMode="tel" value={form.telefono} onChange={e => set('telefono', e.target.value)} className={INPUT} maxLength={30} placeholder="Opcional" />
                                </div>
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label htmlFor="sc-club" className={LABEL}>Club rotario</label>
                                    <input id="sc-club" value={form.club} onChange={e => set('club', e.target.value)} className={INPUT} maxLength={120} placeholder="Opcional" />
                                </div>
                                <div>
                                    <label htmlFor="sc-rol" className={LABEL}>Tu relación con Rotary</label>
                                    <select id="sc-rol" value={form.rol} onChange={e => set('rol', e.target.value)} className={INPUT}>
                                        <option value="">Selecciona (opcional)</option>
                                        {CONTACT_ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label htmlFor="sc-motivo" className={LABEL}>¿Sobre qué quieres información? <span className="text-red-600" aria-hidden="true">*</span></label>
                                <select id="sc-motivo" value={form.motivo} onChange={e => set('motivo', e.target.value)} className={INPUT}>
                                    {CONTACT_TOPICS.map(t => <option key={t} value={t}>{t}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="sc-msg" className={LABEL}>Mensaje</label>
                                <textarea id="sc-msg" rows={4} value={form.mensaje} onChange={e => set('mensaje', e.target.value)} className={INPUT} maxLength={2000}
                                    placeholder="Cuéntanos tu pregunta o cómo quieres participar." />
                            </div>
                            {/* Campo trampa contra bots: fuera de la vista y del teclado. */}
                            <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                                <label htmlFor="sc-sitio">Sitio web</label>
                                <input id="sc-sitio" tabIndex={-1} autoComplete="off" value={form.sitio} onChange={e => set('sitio', e.target.value)} />
                            </div>
                            <div>
                                <label className="flex items-start gap-3 text-sm text-gray-700">
                                    <input type="checkbox" checked={form.acepta} onChange={e => set('acepta', e.target.checked)}
                                        aria-invalid={!!errors.acepta} className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300" />
                                    <span>Autorizo al Distrito 4281 de Rotary International a tratar mis datos para responder esta solicitud, conforme a la Ley 1581 de 2012. <span className="text-red-600" aria-hidden="true">*</span></span>
                                </label>
                                {errors.acepta && <p className="mt-1 text-xs font-semibold text-red-600">{errors.acepta}</p>}
                            </div>
                            {failure && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{failure}</p>}
                            <button type="submit" disabled={sending}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#F7A81B] px-8 py-3.5 text-sm font-bold text-[#00246C] transition-colors hover:bg-[#ffc04d] focus:outline-none focus-visible:ring-4 focus-visible:ring-amber-200 disabled:opacity-60">
                                {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Mail className="h-4 w-4" aria-hidden="true" />}
                                {sending ? 'Enviando…' : 'Enviar mensaje'}
                            </button>
                            <p className="text-center text-xs text-gray-500">Este formulario es sólo para información: los aportes se gestionan a través del tesorero de tu club.</p>
                        </form>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
