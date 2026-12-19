// ════════════════════════════════════════════════════════════════════
// Configuración del canal WhatsApp de las notificaciones — v4.1463.0
//
// La línea de la Feria (una conexión del CRM de la plataforma) y las CUATRO
// plantillas de UTILIDAD (presentación, video, ambos y todo lo pendiente):
// elegir la línea, crear y enviar las que falten a Meta y consultar su
// aprobación. Va dentro de un desplegable de la herramienta: se configura una
// vez; enviar sólo pide ELEGIR una plantilla aprobada.
// ════════════════════════════════════════════════════════════════════
import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw, Send, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { docRequest } from '../../../../lib/documentTracking';

export interface WaTemplateInfo {
    focus: string; name: string; displayName: string; category: string; language: string;
    body: string; footer: string; preview: string; status: { key: string; label: string; ready: boolean };
}
export interface WaChannel {
    lines: { id: string; label: string; phone: string | null; status: string | null }[];
    connectionId: string | null;
    template: WaTemplateInfo;
    templates: WaTemplateInfo[];
    status: { key: string; label: string; ready: boolean };
}

interface Props {
    eventId: string;
    canConfig: boolean;
    onChange?: (c: WaChannel | null) => void;
}

const StatusIcon: React.FC<{ k: string }> = ({ k }) => (k === 'approved'
    ? <CheckCircle2 size={12} className="text-emerald-600" />
    : k === 'pending' ? <Clock size={12} className="text-sky-600" /> : <AlertTriangle size={12} className="text-amber-600" />);

const WhatsAppChannelCard: React.FC<Props> = ({ eventId, canConfig, onChange }) => {
    const [data, setData] = useState<WaChannel | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [line, setLine] = useState('');

    const load = () => docRequest<WaChannel>('/whatsapp', eventId)
        .then(d => { setData(d); setLine(d.connectionId || ''); setError(null); onChange?.(d); })
        .catch(e => { setError(e?.message || 'No se pudo leer el canal de WhatsApp.'); onChange?.(null); });
    useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [eventId]);

    const saveLine = async () => {
        setBusy('line');
        try {
            await docRequest('/config', eventId, { method: 'PUT', body: JSON.stringify({ config: { whatsapp: { connectionId: line || null } } }) });
            toast.success('Línea de WhatsApp guardada.');
            await load();
        } catch (e: any) { toast.error(e?.message || 'No se pudo guardar la línea.'); } finally { setBusy(null); }
    };
    const template = async (action: 'submit' | 'sync') => {
        setBusy(action);
        try {
            const r = await docRequest<WaChannel & { result?: { errors?: string[] } }>('/whatsapp/plantilla', eventId, { method: 'POST', body: JSON.stringify({ action }) });
            setData(r); onChange?.(r);
            if (r.result?.errors?.length) toast.error(r.result.errors.join(' · '));
            else toast.success(action === 'submit' ? 'Plantillas enviadas a Meta para aprobación.' : 'Estado actualizado desde Meta.');
        } catch (e: any) { toast.error(e?.message || 'Meta no respondió.'); } finally { setBusy(null); }
    };

    if (error) return <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>;
    if (!data) return <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={12} className="animate-spin" /> Leyendo el canal de WhatsApp…</p>;
    const dirty = (line || null) !== (data.connectionId || null);
    const missing = (data.templates || []).some(t => ['missing', 'draft', 'rejected'].includes(t.status.key));

    return (
        <div className="space-y-3 text-xs">
            <p className="text-slate-600">Plantillas de <strong>Utilidad</strong> (avisan sobre su propia postulación; llegan también a números +1 de EE. UU.). Una vez aprobadas por Meta, su texto no cambia.</p>
            {canConfig && (
                <div className="flex flex-wrap items-end gap-2">
                    <label className="min-w-[220px] flex-1">
                        <span className="mb-1 block font-semibold text-slate-600">Línea de WhatsApp de la Feria</span>
                        <select value={line} onChange={e => setLine(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
                            <option value="">— Elegir línea —</option>
                            {data.lines.map(l => <option key={l.id} value={l.id}>{l.label}{l.phone ? ` · ${l.phone}` : ''}</option>)}
                        </select>
                    </label>
                    {dirty && (
                        <button type="button" onClick={saveLine} disabled={!!busy} className="rounded-lg bg-[#17458F] px-3 py-1.5 font-semibold text-white disabled:opacity-50">
                            {busy === 'line' ? 'Guardando…' : 'Guardar línea'}
                        </button>
                    )}
                    {!dirty && data.connectionId && missing && (
                        <button type="button" onClick={() => template('submit')} disabled={!!busy} className="inline-flex items-center gap-1 rounded-lg bg-[#17458F] px-3 py-1.5 font-semibold text-white disabled:opacity-50">
                            {busy === 'submit' ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Crear las plantillas que faltan y enviarlas a Meta
                        </button>
                    )}
                    {!dirty && data.connectionId && (
                        <button type="button" onClick={() => template('sync')} disabled={!!busy} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-50">
                            {busy === 'sync' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Consultar aprobación en Meta
                        </button>
                    )}
                </div>
            )}
            {!data.connectionId && <p className="text-amber-800">{data.status.label}</p>}
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {(data.templates || []).map(t => (
                    <li key={t.name} className="px-3 py-2">
                        <details>
                            <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                                <StatusIcon k={t.status.key} /> <strong className="text-slate-800">{t.displayName}</strong>
                                <code className="text-[10px] text-slate-400">{t.name}</code>
                                <span className="ml-auto text-slate-500">{t.status.label}</span>
                            </summary>
                            <div className="mt-2 max-w-md whitespace-pre-wrap rounded-xl rounded-tl-none bg-[#DCF8C6] px-3 py-2 text-[12px] text-slate-800 shadow-sm">{t.preview}</div>
                        </details>
                    </li>
                ))}
            </ul>
        </div>
    );
};

export default WhatsAppChannelCard;
