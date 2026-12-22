import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';

// v4.1469 — La entrega REAL de una notificación de documentación: lo que el
// proveedor informó de cada destinatario. Se comprueba sola al abrir el
// reporte (sólo consulta; no envía nada).
type State = 'delivered' | 'opened' | 'bounced' | 'complained' | 'in_transit' | 'not_found' | 'failed' | 'unknown';
export interface NotificationRecipient { id: string; email: string; name: string | null; state: State; projects: string[]; error: string | null }
export interface NotificationReport { measured: number; recipients: NotificationRecipient[] }
export interface DeliverySummary { delivered: number; opened: number; bounced: number; complained: number; inTransit: number; notFound: number; unknown: number }
interface Sender { address: string; domain: string; domainStatus: string; dmarc: string }
interface Check extends NotificationReport {
    available: boolean; reason: string | null; complete?: boolean; checked?: number;
    summary?: DeliverySummary; senders?: Sender[];
}

const API = import.meta.env.VITE_API_URL || '/api';
const STATES: Record<State, { label: string; cls: string }> = {
    opened: { label: 'Entregado y abierto', cls: 'bg-indigo-50 text-indigo-700' },
    delivered: { label: 'Entregado', cls: 'bg-emerald-50 text-emerald-700' },
    in_transit: { label: 'En camino', cls: 'bg-sky-50 text-sky-700' },
    bounced: { label: 'No entregado', cls: 'bg-rose-50 text-rose-700' },
    complained: { label: 'Marcado como spam', cls: 'bg-rose-50 text-rose-700' },
    failed: { label: 'No salió', cls: 'bg-rose-50 text-rose-700' },
    not_found: { label: 'Sin registro en el proveedor', cls: 'bg-amber-50 text-amber-700' },
    unknown: { label: 'Sin confirmar', cls: 'bg-gray-100 text-gray-600' },
};
// Lo que requiere atención va primero.
const ORDER: State[] = ['failed', 'bounced', 'complained', 'not_found', 'unknown', 'in_transit', 'delivered', 'opened'];

const senderIssue = (s: Sender): string | null => {
    if (s.domainStatus === 'missing') return `El dominio ${s.domain} no está en la cuenta del proveedor.`;
    if (s.domainStatus !== 'verified' && s.domainStatus !== 'unknown') return `El dominio ${s.domain} no está verificado en el proveedor (${s.domainStatus}).`;
    if (s.dmarc === 'missing') return `El dominio ${s.domain} no tiene registro DMARC: Gmail y Outlook pueden mandar estos correos a spam.`;
    return null;
};

const NotificationDelivery: React.FC<{ campaignId: string; initial: NotificationReport; className?: string; onChecked?: (s: DeliverySummary | null) => void }> = ({ campaignId, initial, className = 'mt-5 border-t border-gray-100 pt-4', onChecked }) => {
    const [check, setCheck] = useState<Check | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const alive = useRef(true);
    const notify = useRef(onChecked);
    useEffect(() => { notify.current = onChecked; });
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

    const verify = useCallback(async () => {
        setBusy(true); setError(null);
        try {
            const res = await fetch(`${API}/email-marketing/${campaignId}/verify-delivery`, {
                method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('rotary_token')}` }, signal: AbortSignal.timeout(60000),
            });
            const d = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(d.error || 'No se pudo comprobar la entrega.');
            if (alive.current) { setCheck(d); notify.current?.(d.available ? d.summary : null); }
        } catch (e) {
            if (alive.current) { setError(e instanceof Error && e.name !== 'TimeoutError' ? e.message : 'El proveedor tardó demasiado en contestar.'); notify.current?.(null); }
        } finally {
            if (alive.current) setBusy(false);
        }
    }, [campaignId]);
    useEffect(() => { verify(); }, [verify]);

    const recipients = [...(check?.recipients || initial.recipients)].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
    const s = check?.available ? check.summary : null;
    const problems = s ? s.bounced + s.complained + s.notFound : 0;

    return (
        <div className={className}>
            <div className="flex items-center justify-between gap-3 mb-2">
                <p className="font-bold text-gray-800 text-sm">Entrega según el proveedor</p>
                <button type="button" onClick={verify} disabled={busy} className="flex items-center gap-1.5 text-xs font-bold text-rotary-blue disabled:opacity-50">
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> {busy ? 'Comprobando…' : 'Comprobar de nuevo'}
                </button>
            </div>
            {s && (
                <p className={`flex items-start gap-2 text-sm rounded-xl px-3 py-2 mb-3 ${problems || s.unknown ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
                    {problems || s.unknown ? <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> : <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />}
                    <span>
                        <strong>{s.delivered} de {check?.checked} entregados.</strong>
                        {s.bounced > 0 && ` ${s.bounced} no entregados.`}
                        {s.complained > 0 && ` ${s.complained} marcados como spam.`}
                        {s.inTransit > 0 && ` ${s.inTransit} en camino.`}
                        {s.notFound > 0 && ` ${s.notFound} sin registro en el proveedor.`}
                        {s.unknown > 0 && ` ${s.unknown} sin confirmar.`}
                    </span>
                </p>
            )}
            {(error || (check && !check.available)) && (
                <p className="text-sm rounded-xl px-3 py-2 mb-3 bg-amber-50 text-amber-800">No se pudo comprobar la entrega. {error || check?.reason}</p>
            )}
            {check?.available && (check.senders || []).map((x) => {
                const issue = senderIssue(x);
                return (
                    <p key={x.address} className={`text-xs mb-3 ${issue ? 'text-amber-800' : 'text-gray-500'}`}>
                        Remitente: <strong className="break-all">{x.address}</strong>.{issue ? ` ${issue}` : ''}
                    </p>
                );
            })}
            <ul className="max-h-56 overflow-y-auto divide-y divide-gray-100 border border-gray-100 rounded-xl">
                {recipients.map((r) => (
                    <li key={r.id} className="px-3 py-2 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-sm text-gray-800 break-all">{r.email}</p>
                            <p className="text-xs text-gray-500">{[r.name, r.projects.join(', ')].filter(Boolean).join(' · ')}</p>
                            {r.error && <p className="text-xs text-rose-600">{r.error}</p>}
                        </div>
                        <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ${STATES[r.state]?.cls || STATES.unknown.cls}`}>{STATES[r.state]?.label || STATES.unknown.label}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
};

export default NotificationDelivery;
