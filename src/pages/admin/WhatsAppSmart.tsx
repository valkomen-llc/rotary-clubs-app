import { useCallback, useEffect, useState } from 'react';
import {
    MessageCircle, LayoutDashboard, Plug, Bot, MessagesSquare, BookOpen, Workflow, BarChart3, Settings, ShieldCheck, Loader2, Lock,
} from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout';
import { useAuth } from '../../hooks/useAuth';
import { useSmartApi } from '../../components/admin/whatsapp-smart/smartApi';
import ConnectionWizard from '../../components/admin/whatsapp-smart/ConnectionWizard';
import AssistantEditor from '../../components/admin/whatsapp-smart/AssistantEditor';
import KnowledgeEditor from '../../components/admin/whatsapp-smart/KnowledgeEditor';
import SmartInbox from '../../components/admin/whatsapp-smart/SmartInbox';
import AssistantActivation from '../../components/admin/whatsapp-smart/AssistantActivation';
import { SmartOverview, SmartConnections, NeedsHumanList, SmartAnalytics, SmartSettings, SmartAdmin } from '../../components/admin/whatsapp-smart/SmartPanels';
import type { SmartCatalog, SmartLine } from '../../components/admin/whatsapp-smart/types';

/**
 * WhatsApp Inteligente (v4.1410): el WhatsApp de cada club, con su asistente
 * virtual, su conocimiento, sus conversaciones y sus analíticas.
 *
 * No es una infraestructura paralela: cada línea es una conexión del motor de
 * Comunicaciones CRM (el mismo que atiende la Feria de Proyectos), con el mismo
 * agente, la misma bandeja y la misma traza. Lo que esta pantalla agrega es la
 * experiencia guiada para los clubes, sin proveedores, webhooks ni modelos a la
 * vista.
 */

type TabKey = 'overview' | 'connections' | 'assistants' | 'conversations' | 'knowledge' | 'automations' | 'analytics' | 'settings' | 'admin';

const TABS: { key: TabKey; label: string; icon: any; operatorOnly?: boolean }[] = [
    { key: 'overview', label: 'Resumen', icon: LayoutDashboard },
    { key: 'connections', label: 'Conexiones', icon: Plug },
    { key: 'assistants', label: 'Asistentes IA', icon: Bot },
    { key: 'conversations', label: 'Conversaciones', icon: MessagesSquare },
    { key: 'knowledge', label: 'Conocimiento', icon: BookOpen },
    { key: 'automations', label: 'Automatizaciones', icon: Workflow },
    { key: 'analytics', label: 'Analíticas', icon: BarChart3 },
    { key: 'settings', label: 'Configuración', icon: Settings },
    { key: 'admin', label: 'Administración central', icon: ShieldCheck, operatorOnly: true },
];

function LinePicker({ lines, value, onChange }: { lines: SmartLine[]; value: string; onChange: (id: string) => void }) {
    if (!lines.length) return <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">Primero crea una conexión en la pestaña «Conexiones».</p>;
    return (
        <div className="flex flex-col gap-2 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-3 sm:flex-row sm:items-center">
            <span className="text-xs font-bold uppercase tracking-wide text-emerald-800">Línea</span>
            <select value={value} onChange={(e) => onChange(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm">
                {lines.map((l) => <option key={l.id} value={l.id}>{l.displayName} · {l.typeLabel}{l.entityName ? ` · ${l.entityName}` : ''}</option>)}
            </select>
        </div>
    );
}

export default function WhatsAppSmart() {
    const { user } = useAuth() as any;
    const { call } = useSmartApi();
    const isOperator = user?.role === 'administrator' || user?.role === 'superadmin';
    const [tab, setTab] = useState<TabKey>(() => {
        try { return (new URLSearchParams(window.location.search).get('tab') as TabKey) || 'overview'; } catch { return 'overview'; }
    });
    const [catalog, setCatalog] = useState<SmartCatalog | null>(null);
    const [error, setError] = useState<{ message: string; code?: string } | null>(null);
    const [lines, setLines] = useState<SmartLine[]>([]);
    const [selected, setSelected] = useState('');
    const [wizard, setWizard] = useState<{ id: string | null; step: number } | null>(null);
    // La bandeja abre filtrada SÓLO cuando se llega desde la tarjeta de una línea.
    const [inboxLine, setInboxLine] = useState('');

    const loadCatalog = useCallback(async () => {
        try {
            setCatalog(await call<SmartCatalog>('GET', '/catalog'));
            setError(null);
        } catch (e: any) {
            setError({ message: e.message, code: e.code });
        }
    }, [call]);

    const loadLines = useCallback(async () => {
        try {
            const ls = await call<SmartLine[]>('GET', '/lines');
            setLines(ls);
            setSelected((cur) => (cur && ls.some((l) => l.id === cur) ? cur : ls[0]?.id || ''));
        } catch { setLines([]); }
    }, [call]);

    useEffect(() => { loadCatalog(); }, [loadCatalog]);
    useEffect(() => { if (catalog) loadLines(); }, [catalog, loadLines]);

    const goTab = (k: TabKey, keepInboxFilter = false) => {
        setTab(k);
        if (!keepInboxFilter) setInboxLine('');
        setWizard(null);
        try {
            const u = new URL(window.location.href);
            u.searchParams.set('tab', k);
            window.history.replaceState(null, '', u.toString());
        } catch { /* sin historial: sólo cambia la pestaña */ }
    };

    const openWizard = (id: string | null, step = 1) => { setTab('connections'); setWizard({ id, step }); };
    // v4.1413 — Desde la tarjeta de una línea (o al terminar de conectarla).
    const openLineIn = async (k: TabKey, lineId: string) => {
        await loadLines();
        setSelected(lineId);
        goTab(k, true);
        setInboxLine(k === 'conversations' ? lineId : '');
    };
    const closeWizard = () => { setWizard(null); loadLines(); };

    const current = lines.find((l) => l.id === selected) || null;
    const visibleTabs = TABS.filter((t) => !t.operatorOnly || isOperator);
    // Un operador sin sitio seleccionado sólo tiene la administración central.
    const operatorWithoutSite = isOperator && error && /determinar el sitio/i.test(error.message);

    return (
        <AdminLayout>
            <div className="space-y-6">
                <div className="flex items-start gap-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><MessageCircle className="w-7 h-7" /></div>
                    <div className="min-w-0">
                        <h1 className="text-2xl font-bold text-gray-900">WhatsApp Inteligente</h1>
                        <p className="text-sm text-gray-500">Conecta, configura y automatiza tus comunicaciones.{catalog ? ` · ${catalog.roleLabel}` : ''}</p>
                    </div>
                </div>

                <nav className="-mx-1 flex gap-1 overflow-x-auto border-b border-gray-200 px-1">
                    {visibleTabs.map((t) => (
                        <button key={t.key} onClick={() => goTab(t.key)} className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold ${tab === t.key ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
                            <t.icon className="w-4 h-4" /> {t.label}
                        </button>
                    ))}
                </nav>

                {tab === 'admin' && isOperator ? (
                    <SmartAdmin />
                ) : error ? (
                    <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center">
                        <Lock className="mx-auto w-10 h-10 text-gray-300" />
                        <p className="mt-2 font-semibold text-gray-800">{error.code === 'SITE_MODULE_DISABLED' ? 'WhatsApp Inteligente no está habilitado para este sitio' : operatorWithoutSite ? 'Elige una organización para supervisar' : 'No tienes acceso a este módulo'}</p>
                        <p className="mx-auto mt-1 max-w-lg text-sm text-gray-500">{error.code === 'SITE_MODULE_DISABLED' ? 'Lo habilita el superadministrador de Club Platform. Escríbenos desde «Solicitudes Técnicas» si tu club quiere usarlo.' : operatorWithoutSite ? 'Desde «Administración central» puedes abrir cualquier organización con «Supervisar».' : error.message}</p>
                    </div>
                ) : !catalog ? (
                    <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>
                ) : (
                    <>
                        {tab === 'overview' && <SmartOverview onOpenLine={(id) => openWizard(id, 2)} />}
                        {tab === 'connections' && (wizard
                            ? <ConnectionWizard key={`${wizard.id || 'new'}-${wizard.step}`} catalog={catalog} lineId={wizard.id} initialStep={wizard.step} onClose={closeWizard} />
                            : <SmartConnections catalog={catalog} onOpenWizard={openWizard} onConfigureAssistant={(id) => openLineIn('assistants', id)} onViewConversations={(id) => openLineIn('conversations', id)} />)}
                        {tab === 'assistants' && (
                            <div className="space-y-4">
                                <LinePicker lines={lines} value={selected} onChange={setSelected} />
                                {current && <AssistantActivation key={`act-${current.id}`} line={current} canEdit={!!catalog.permissions.configure_assistant} onChanged={loadLines} />}
                                {current && <AssistantEditor key={current.id} line={current} catalog={catalog} canEdit={!!catalog.permissions.configure_assistant} onSaved={loadLines} />}
                            </div>
                        )}
                        {tab === 'knowledge' && (
                            <div className="space-y-4">
                                <LinePicker lines={lines} value={selected} onChange={setSelected} />
                                {current && <KnowledgeEditor key={current.id} line={current} catalog={catalog} canEdit={!!catalog.permissions.manage_knowledge} onChanged={loadLines} />}
                            </div>
                        )}
                        {tab === 'automations' && (
                            <div className="space-y-4">
                                <p className="text-sm text-gray-500">Reglas de atención de cada línea: pausa tras una respuesta humana, agrupación de mensajes, horario, transferencia a una persona y topes de consumo. Las respuestas por palabra clave del sitio siguen administrándose en Comunicaciones CRM y valen para todas sus líneas.</p>
                                <LinePicker lines={lines} value={selected} onChange={setSelected} />
                                {current && <AssistantEditor key={current.id} line={current} catalog={catalog} canEdit={!!catalog.permissions.configure_assistant} mode="rules" onSaved={loadLines} />}
                            </div>
                        )}
                        {tab === 'conversations' && (
                            catalog.permissions.converse ? (
                                <div className="space-y-6">
                                    <NeedsHumanList />
                                    <SmartInbox key={inboxLine || 'all'} initialConnectionId={inboxLine} />
                                </div>
                            ) : <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">Tu rol no incluye la atención de conversaciones.</p>
                        )}
                        {tab === 'analytics' && <SmartAnalytics />}
                        {tab === 'settings' && <SmartSettings catalog={catalog} />}
                    </>
                )}
            </div>
        </AdminLayout>
    );
}
