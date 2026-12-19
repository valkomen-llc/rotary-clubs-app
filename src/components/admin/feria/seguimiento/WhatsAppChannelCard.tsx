// ════════════════════════════════════════════════════════════════════
// Canal WhatsApp de las notificaciones de documentación — v4.1462.0
//
// La línea de la Feria (una conexión del CRM de la plataforma) y la plantilla
// fija «feria_documentacion_pendiente» (UTILIDAD): elegir la línea, crear y
// enviar la plantilla a Meta y consultar su aprobación. El SERVIDOR decide si
// se puede enviar (`status.ready`); aquí sólo se muestra y se pide.
// ════════════════════════════════════════════════════════════════════
import React, { useEffect, useState } from 'react';
import { Loader2, MessageCircle, RefreshCw, Send, CheckCircle2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { docRequest } from '../../../../lib/documentTracking';

export interface WaChannel {
    lines: { id: string; label: string; phone: string | null; status: string | null }[];
    connectionId: string | null;
    template: { name: string; category: string; language: string; body: string; footer: string; preview: string };
    status: { key: string; label: string; ready: boolean };
}

interface Props {
    eventId: string;
    canConfig: boolean;
    onChange?: (c: WaChannel | null) => void;
}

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
            const r = await docRequest<WaChannel & { status: WaChannel['status'] }>('/whatsapp/plantilla', eventId, { method: 'POST', body: JSON.stringify({ action }) });
            setData(r); onChange?.(r);
            toast.success(action === 'submit' ? 'Plantilla enviada a Meta para aprobación.' : `Estado: ${r.status.label}`);
        } catch (e: any) { toast.error(e?.message || 'Meta no respondió.'); } finally { setBusy(null); }
    };

    if (error) return <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>;
    if (!data) return <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={12} className="animate-spin" /> Leyendo el canal de WhatsApp…</p>;
    const st = data.status;
    const tone = st.ready ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : st.key === 'pending' ? 'border-sky-200 bg-sky-50 text-sky-900' : 'border-amber-200 bg-amber-50 text-amber-900';
    const dirty = (line || null) !== (data.connectionId || null);

    return (
        <div className="space-y-3 rounded-xl border border-slate-200 p-3">
            <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${tone}`}>
                {st.ready ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
                <div>
                    <strong>WhatsApp: {st.ready ? 'listo para enviar' : st.label}</strong>
                    <span className="block">Plantilla <code>{data.template.name}</code> · categoría Utilidad (aviso sobre su propia postulación; llega también a números +1 de EE. UU.).</span>
                </div>
            </div>
            {canConfig && (
                <div className="flex flex-wrap items-end gap-2">
                    <label className="min-w-[220px] flex-1">
                        <span className="mb-1 block text-xs font-semibold text-slate-600">Línea de WhatsApp de la Feria</span>
                        <select value={line} onChange={e => setLine(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
                            <option value="">— Elegir línea —</option>
                            {data.lines.map(l => <option key={l.id} value={l.id}>{l.label}{l.phone ? ` · ${l.phone}` : ''}</option>)}
                        </select>
                    </label>
                    {dirty && (
                        <button type="button" onClick={saveLine} disabled={!!busy} className="rounded-lg bg-[#17458F] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                            {busy === 'line' ? 'Guardando…' : 'Guardar línea'}
                        </button>
                    )}
                    {!dirty && data.connectionId && ['missing', 'draft', 'rejected'].includes(st.key) && (
                        <button type="button" onClick={() => template('submit')} disabled={!!busy} className="inline-flex items-center gap-1 rounded-lg bg-[#17458F] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                            {busy === 'submit' ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Crear plantilla y enviarla a Meta
                        </button>
                    )}
                    {!dirty && data.connectionId && st.key !== 'missing' && (
                        <button type="button" onClick={() => template('sync')} disabled={!!busy} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50">
                            {busy === 'sync' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Consultar aprobación en Meta
                        </button>
                    )}
                </div>
            )}
            <details className="text-xs">
                <summary className="cursor-pointer font-semibold text-slate-700"><MessageCircle size={12} className="mr-1 inline" />Texto de la plantilla</summary>
                <div className="mt-2 max-w-md whitespace-pre-wrap rounded-xl rounded-tl-none bg-[#DCF8C6] px-3 py-2 text-[13px] text-slate-800 shadow-sm">{data.template.preview}</div>
                <p className="mt-1 text-slate-500">Las variables ({'{{1}}'} nombre, {'{{2}}'} proyecto, {'{{3}}'} lo pendiente, {'{{4}}'} enlace a «Mi Proyecto», sin credenciales) se llenan con los datos de cada proyecto. Una vez aprobada por Meta, el texto no cambia.</p>
            </details>
        </div>
    );
};

export default WhatsAppChannelCard;
