import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { call, inputCls, messageOf, n, plainBtn, primaryBtn } from './contacts/api';

interface Status {
    applicable: boolean; total: number; affected: number; willReceive: number; unread: number; estimated: number;
    subject: string; stopped?: string | null;
    existing: { id: string; name: string; status: string; sentCount: number } | null;
}
interface SendResult { sent: number; failed: number; queued: number; paused?: boolean; deferred?: string | null }

const DEFAULT_NOTICE = 'Corregimos los enlaces de nuestro correo anterior. Desde este ya puedes entrar sin problema.';
const people = (v: number) => `${n(v)} ${v === 1 ? 'persona' : 'personas'}`;
const MAX_ROUNDS = 40;

/**
 * Reenvío a quienes recibieron la campaña con el enlace dañado (v4.1476).
 * Primero cuenta quiénes son; nada sale sin pulsar «Reenviar».
 */
const LinkRepair: React.FC<{ campaignId: string; onDone: () => void }> = ({ campaignId, onDone }) => {
    const [status, setStatus] = useState<Status | null>(null);
    const [open, setOpen] = useState(false);
    const [checking, setChecking] = useState(false);
    const [busy, setBusy] = useState<'send' | 'draft' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [subject, setSubject] = useState('');
    const [notice, setNotice] = useState(DEFAULT_NOTICE);
    const alive = useRef(true);

    useEffect(() => {
        alive.current = true;
        call<Status>(`/${campaignId}/link-repair`).then((s) => { if (alive.current) setStatus(s); }).catch(() => { /* sin aviso: la lista sigue sirviendo */ });
        return () => { alive.current = false; };
    }, [campaignId]);

    // Con este diálogo abierto, Escape lo cierra a él y no a la lista de atrás.
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.stopImmediatePropagation();
            if (!busy && !checking) setOpen(false);
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [open, busy, checking]);

    if (!status?.applicable) return null;
    const done = status.existing && status.existing.status !== 'draft' ? status.existing : null;
    if (done) return <p className="text-sm text-gray-600">{['sent', 'sending'].includes(done.status) ? 'Ya se reenvió a los afectados' : 'El reenvío a los afectados ya está preparado'}: campaña «{done.name}».</p>;

    const check = async () => {
        setOpen(true); setError(null); setSubject((v) => v || `Enlace corregido: ${status.subject}`);
        setChecking(true);
        try {
            let s = status;
            for (let i = 0; i < MAX_ROUNDS && alive.current; i++) {
                const before = s.unread;
                s = await call<Status>(`/${campaignId}/link-repair/check`, 'POST', {});
                if (!alive.current) return;
                setStatus(s);
                if (!s.unread || s.stopped || (i > 0 && s.unread >= before)) break;
            }
        } catch (e) {
            if (alive.current) setError(messageOf(e));
        } finally {
            if (alive.current) setChecking(false);
        }
    };

    const submit = async (mode: 'send' | 'draft') => {
        setBusy(mode); setError(null);
        try {
            const c = await call<{ id: string; name: string; recipients: number }>(`/${campaignId}/link-repair`, 'POST', { subject, notice });
            if (mode === 'draft') toast.success(`Borrador creado para ${people(c.recipients)}: «${c.name}».`);
            else {
                const r = await call<SendResult>(`/${c.id}/send`, 'POST', {}, 110000);
                if (r.paused) toast.error(`El envío se detuvo: ${r.deferred || 'el proveedor lo rechazó'}. Lo pendiente se conserva.`);
                else toast.success(r.queued > 0 ? `Reenvío en curso: ${n(r.sent)} enviados y ${n(r.queued)} en cola.` : `Reenviado a ${people(r.sent)}.`);
            }
            onDone();
        } catch (e) {
            if (alive.current) { setError(messageOf(e)); setBusy(null); }
        }
    };

    const read = status.total - status.unread;
    const skipped = status.affected - status.willReceive;
    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3">
                <p className="text-sm text-amber-900">Esta campaña se envió antes de corregir los enlaces. Algunas personas pudieron recibirla con botones que piden iniciar sesión en Vercel.</p>
                <button type="button" onClick={check} className={primaryBtn}><Send className="w-4 h-4" /> Reenviar a los afectados</button>
            </div>
            {open && createPortal(
                <div className="fixed inset-0 z-[10000] flex items-center justify-center p-3 bg-black/50" role="dialog" aria-modal="true" aria-label="Reenviar a los afectados">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl max-h-[92vh] overflow-y-auto">
                        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
                            <h2 className="text-lg font-bold text-gray-800">Reenviar a los afectados</h2>
                            <button type="button" onClick={() => setOpen(false)} disabled={!!busy || checking} aria-label="Cerrar" className="text-gray-400 hover:text-gray-700 disabled:opacity-40"><X className="w-6 h-6" /></button>
                        </div>
                        {checking ? (
                            <div className="p-8 text-center" role="status">
                                <Loader2 className="w-7 h-7 animate-spin mx-auto text-rotary-blue" />
                                <p className="mt-3 text-sm text-gray-700">Revisando el enlace que recibió cada persona: {n(read)} de {n(status.total)}</p>
                                <p className="mt-1 text-sm text-gray-500">Puede tardar un par de minutos. Todavía no se envía nada.</p>
                            </div>
                        ) : (
                            <div className="p-5 space-y-4">
                                {status.willReceive > 0 ? (
                                    <div>
                                        <p className="text-gray-800"><strong className="text-2xl">{people(status.willReceive)}</strong> {status.willReceive === 1 ? 'recibirá' : 'recibirán'} el correo corregido, de {n(status.total)} que recibieron la campaña.</p>
                                        {skipped > 0 && <p className="text-sm text-gray-600 mt-1">No se {skipped === 1 ? 'incluye' : 'incluyen'} {people(skipped)}: bajas, contactos eliminados o correos repetidos.</p>}
                                        {status.estimated > 0 && <p className="text-sm text-amber-800 mt-1">{status.estimated === status.affected ? 'Es un cálculo' : `${n(status.estimated)} se calcularon`} según la hora de envío, porque no se pudo leer cada correo.{status.stopped ? ` ${status.stopped}` : ''}</p>}
                                    </div>
                                ) : <p className="text-gray-700">{error ? 'No se pudo completar la revisión.' : status.affected ? 'Los afectados ya no se pueden contactar: cancelaron la suscripción o no están en tus contactos.' : 'Nadie recibió el enlace dañado en esta campaña.'}</p>}
                                {status.willReceive > 0 && (
                                    <>
                                        <label className="block text-sm font-bold text-gray-700">Asunto
                                            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={250} className={`${inputCls} mt-1 font-normal`} />
                                        </label>
                                        <label className="block text-sm font-bold text-gray-700">Aviso al inicio del correo
                                            <textarea value={notice} onChange={(e) => setNotice(e.target.value)} maxLength={400} rows={3} className={`${inputCls} mt-1 font-normal`} />
                                        </label>
                                        <p className="text-sm text-gray-600">El resto del correo es igual al original.</p>
                                    </>
                                )}
                                {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
                                <div className="flex flex-wrap justify-end gap-2">
                                    {status.willReceive > 0 ? (
                                        <>
                                            <button type="button" onClick={() => submit('draft')} disabled={!!busy || !subject.trim()} className={plainBtn}>{busy === 'draft' && <Loader2 className="w-4 h-4 animate-spin" />} Guardar como borrador</button>
                                            <button type="button" onClick={() => submit('send')} disabled={!!busy || !subject.trim()} className={primaryBtn}>{busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Reenviar a {people(status.willReceive)}</button>
                                        </>
                                    ) : <button type="button" onClick={() => setOpen(false)} className={plainBtn}>Cerrar</button>}
                                </div>
                            </div>
                        )}
                    </div>
                </div>, document.body)}
        </>
    );
};

export default LinkRepair;
