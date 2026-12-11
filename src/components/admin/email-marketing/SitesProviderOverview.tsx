// Supervisión central del correo de cada organización (v4.1442). Sólo el
// administrador de Club Platform: qué sitios tienen el módulo, cómo envía
// cada uno, cuáles presentan errores y cuánto hay en cola. Ninguna credencial
// ni contenido de campañas.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Building2, AlertTriangle, Search, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { leerJson } from '../../../lib/leerJson';
import { ProviderStatusBadge } from './SiteProviderSettings';

const API = import.meta.env.VITE_API_URL || '/api';
const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem('rotary_token')}` });

interface SiteRow {
    id: string; name: string; type?: string | null; host?: string | null; isCentral: boolean;
    moduleEnabled: boolean; mode: 'central' | 'own' | 'delegated' | 'none'; canSend: boolean;
    provider: string | null; status: string; fromEmail?: string | null; domainStatus?: string | null;
    lastError?: string | null; delegated: boolean; webhookReady: boolean;
    campaigns: number; sending: number; scheduled: number; failedCampaigns: number; sent30d: number; queued: number;
}
interface Summary { total: number; moduleEnabled: number; ownProvider: number; delegated: number; withErrors: number; pending: number; queued: number; }

const MODE_LABEL: Record<SiteRow['mode'], string> = {
    central: 'Sistema central', own: 'Proveedor propio', delegated: 'Delegado (central)', none: 'No envía',
};
const STATUS_LABEL: Record<string, string> = { connected: 'Conectado', pending: 'Pendiente', error: 'Con errores', unconfigured: 'Sin configurar' };
type Filter = 'activos' | 'errores' | 'propios' | 'delegados' | 'todos';

const SitesProviderOverview: React.FC = () => {
    const [sites, setSites] = useState<SiteRow[]>([]);
    const [summary, setSummary] = useState<Summary | null>(null);
    const [loading, setLoading] = useState(true);
    const [q, setQ] = useState('');
    const [filter, setFilter] = useState<Filter>('activos');
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const r = await fetch(`${API}/email-marketing/provider/sites`, { headers: authHeaders(), signal: AbortSignal.timeout(45000) });
            const { data: d } = await leerJson<{ sites?: SiteRow[]; summary?: Summary; error?: string }>(r);
            if (!r.ok || !d) throw new Error(d?.error || 'No se pudo cargar el estado de los sitios');
            setSites(d.sites || []);
            setSummary(d.summary || null);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo cargar el estado de los sitios');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const toggleDelegation = async (s: SiteRow) => {
        const enable = !s.delegated;
        const msg = enable
            ? `¿Autorizar a «${s.name}» a enviar sus campañas por la infraestructura central de Club Platform? El consumo y la reputación de esos envíos serán de la plataforma. Queda registrado.`
            : `¿Retirar el envío delegado de «${s.name}»? Sin un proveedor propio conectado, el sitio dejará de poder enviar campañas.`;
        if (!window.confirm(msg)) return;
        setBusyId(s.id);
        try {
            const r = await fetch(`${API}/email-marketing/provider/sites/${s.id}/delegation`, {
                method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() },
                body: JSON.stringify({ enabled: enable }), signal: AbortSignal.timeout(20000),
            });
            const { data: d } = await leerJson<{ error?: string }>(r);
            if (!r.ok) throw new Error(d?.error || 'No se pudo cambiar la delegación');
            toast.success(enable ? 'Envío delegado autorizado' : 'Envío delegado retirado');
            load();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo cambiar la delegación');
        } finally {
            setBusyId(null);
        }
    };

    const visible = useMemo(() => {
        const term = q.trim().toLowerCase();
        return sites.filter((s) => {
            if (s.isCentral) return false;
            if (term && !`${s.name} ${s.host || ''}`.toLowerCase().includes(term)) return false;
            if (filter === 'errores') return s.status === 'error' || s.failedCampaigns > 0;
            if (filter === 'propios') return s.mode === 'own';
            if (filter === 'delegados') return s.delegated;
            if (filter === 'activos') return s.campaigns > 0 || s.provider || s.delegated;
            return true;
        });
    }, [sites, q, filter]);

    const cards = summary ? [
        { label: 'Con el módulo', value: summary.moduleEnabled },
        { label: 'Proveedor propio', value: summary.ownProvider },
        { label: 'Envío delegado', value: summary.delegated },
        { label: 'Pendientes', value: summary.pending },
        { label: 'Con errores', value: summary.withErrors },
        { label: 'En cola', value: summary.queued },
    ] : [];

    return (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mt-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                    <h3 className="font-black text-gray-800 flex items-center gap-2"><Building2 className="w-5 h-5 text-rotary-blue" /> Correo de las organizaciones</h3>
                    <p className="text-xs text-gray-500">Cada sitio envía con su propio proveedor. El módulo se habilita por sitio en «Gestión de Módulos».</p>
                </div>
                <button onClick={load} className="flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-rotary-blue"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualizar</button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
                {cards.map((c) => (
                    <div key={c.label} className="p-3 rounded-xl border bg-gray-50 border-gray-100">
                        <p className="text-xl font-black text-gray-800">{c.value.toLocaleString()}</p>
                        <p className="text-[10px] text-gray-400 uppercase font-bold tracking-wider">{c.label}</p>
                    </div>
                ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-gray-300 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar sitio…" className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-rotary-blue outline-none" />
                </div>
                {([['activos', 'Con actividad'], ['errores', 'Con errores'], ['propios', 'Proveedor propio'], ['delegados', 'Delegados'], ['todos', 'Todos']] as [Filter, string][]).map(([k, label]) => (
                    <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1.5 rounded-lg border text-xs font-bold ${filter === k ? 'bg-rotary-blue text-white border-rotary-blue' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>{label}</button>
                ))}
            </div>

            <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 border-b border-gray-100 text-[11px] text-gray-400 uppercase tracking-wider">
                        <tr>
                            <th className="px-3 py-2 font-semibold">Sitio</th>
                            <th className="px-3 py-2 font-semibold">Módulo</th>
                            <th className="px-3 py-2 font-semibold">Envío</th>
                            <th className="px-3 py-2 font-semibold">Proveedor</th>
                            <th className="px-3 py-2 font-semibold text-right">Campañas</th>
                            <th className="px-3 py-2 font-semibold text-right">Enviados 30 d</th>
                            <th className="px-3 py-2 font-semibold text-right">En cola</th>
                            <th className="px-3 py-2 font-semibold text-right">Acción</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {visible.map((s) => (
                            <tr key={s.id} className="hover:bg-gray-50">
                                <td className="px-3 py-2">
                                    <p className="font-medium text-gray-800">{s.name}</p>
                                    <p className="text-[11px] text-gray-400">{s.type || 'Sitio'}{s.host ? ` · ${s.host}` : ''}</p>
                                </td>
                                <td className="px-3 py-2 text-xs font-bold">{s.moduleEnabled ? <span className="text-emerald-600">Habilitado</span> : <span className="text-gray-400">Deshabilitado</span>}</td>
                                <td className="px-3 py-2 text-xs">
                                    <span className={`font-bold ${s.canSend ? 'text-gray-700' : 'text-amber-600'}`}>{MODE_LABEL[s.mode]}</span>
                                    {s.fromEmail && <p className="text-[11px] text-gray-400">{s.fromEmail}</p>}
                                </td>
                                <td className="px-3 py-2">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs text-gray-500 uppercase font-bold">{s.provider || '—'}</span>
                                        {s.provider && <ProviderStatusBadge status={s.status} label={STATUS_LABEL[s.status] || s.status} />}
                                        {s.provider === 'resend' && s.webhookReady && <span title="Webhook firmado activo"><ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /></span>}
                                    </div>
                                    {s.lastError && s.status === 'error' && <p className="text-[11px] text-rose-600 mt-0.5 flex items-start gap-1 max-w-xs"><AlertTriangle className="w-3 h-3 mt-0.5 flex-shrink-0" /> {s.lastError}</p>}
                                </td>
                                <td className="px-3 py-2 text-right text-xs text-gray-600">{s.campaigns}{s.failedCampaigns ? <span className="text-rose-500"> · {s.failedCampaigns} fallidas</span> : null}{s.scheduled ? <span className="text-violet-600"> · {s.scheduled} prog.</span> : null}</td>
                                <td className="px-3 py-2 text-right text-xs text-gray-600">{s.sent30d.toLocaleString()}</td>
                                <td className="px-3 py-2 text-right text-xs text-gray-600">{s.queued.toLocaleString()}</td>
                                <td className="px-3 py-2 text-right">
                                    <button onClick={() => toggleDelegation(s)} disabled={busyId === s.id} className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50">
                                        {s.delegated ? 'Retirar delegación' : 'Delegar envío'}
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {!loading && visible.length === 0 && <div className="p-8 text-center text-gray-400 text-sm">No hay sitios para este filtro.</div>}
                {loading && <div className="p-8 text-center text-gray-400 text-sm">Cargando…</div>}
            </div>
        </div>
    );
};

export default SitesProviderOverview;
