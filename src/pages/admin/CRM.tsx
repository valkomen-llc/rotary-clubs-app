import React, { useState, useEffect } from 'react';
import AdminLayout from '../../components/admin/AdminLayout';
import { useAuth } from '../../hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import { Mail, MessageCircle, Send, ClipboardList, CheckCircle2, XCircle, Search, Clock, Settings, Users, List, Megaphone, FileText, BarChart3, MessageSquare, Tag, QrCode, AlertCircle, Bot, Workflow, Activity, Inbox, TrendingUp, FolderOpen, Stethoscope, Sparkles, Globe2 } from 'lucide-react';
import { toast } from 'sonner';

// WhatsApp CRM Sub-components
import WhatsAppConfig from '../../components/admin/whatsapp/WhatsAppConfig';
import WhatsAppConnections from '../../components/admin/whatsapp/WhatsAppConnections';
import WhatsAppTemplates from '../../components/admin/whatsapp/WhatsAppTemplates';
import WhatsAppCampaigns from '../../components/admin/whatsapp/WhatsAppCampaigns';
import WhatsAppChat from '../../components/admin/whatsapp/WhatsAppChat';
import WhatsAppDashboard from '../../components/admin/whatsapp/WhatsAppDashboard';
import WhatsAppAutomation from '../../components/admin/whatsapp/WhatsAppAutomation';
import JourneyBuilder from '../../components/admin/whatsapp/JourneyBuilder';
import LifecycleBoard from '../../components/admin/whatsapp/LifecycleBoard';
import ConversationInbox from '../../components/admin/whatsapp/ConversationInbox';
import CrmAnalytics from '../../components/admin/whatsapp/CrmAnalytics';
import CrmDiagnostics from '../../components/admin/whatsapp/CrmDiagnostics';
import TemplateLibrary from '../../components/admin/whatsapp/TemplateLibrary';

// FluentCRM Components
import ContactsManager from '../../components/admin/crm/fluent/ContactsManager';
import ListsManager from '../../components/admin/crm/fluent/ListsManager';
import RotaryClubsManager from '../../components/admin/crm/clubs/RotaryClubsManager';
import TagsManager from '../../components/admin/crm/fluent/TagsManager';
import CustomFieldsManager from '../../components/admin/crm/fluent/CustomFieldsManager';
import InstitutionalIntelligence from '../../components/admin/crm/fluent/InstitutionalIntelligence';

const API = import.meta.env.VITE_API_URL || '/api';

type TabKey = 'email-send' | 'email-templates' | 'email-logs' | 'wa-config' | 'wa-templates' | 'wa-campaigns' | 'wa-analytics' | 'wa-chat' | 'wa-automation' | 'wa-journeys' | 'wa-lifecycle' | 'wa-inbox' | 'wa-insights' | 'wa-library' | 'wa-diagnostics' | 'crm-contacts' | 'crm-intelligence' | 'crm-lists' | 'crm-clubs' | 'crm-tags' | 'crm-settings' | 'list-detail' | 'tag-detail';

/**
 * CRM Interfaz
 * Permite ver el historial de comunicaciones, administrar plantillas (templates) y lanzar un envío rápido.
 * Incluye el CRM completo de WhatsApp Business Cloud API.
 */
const CRMManagement: React.FC = () => {
    const { token, user } = useAuth();
    const navigate = useNavigate();
    const [loading, setLoading] = useState(false);
    const isPlatformAdmin = ['administrator', 'superadmin'].includes(user?.role || '');

    // Por defecto abre «Clubes» (con el Mapa Inteligente) para administradores de plataforma.
    const [activeTab, setActiveTab] = useState<TabKey>(() => {
        const params = new URLSearchParams(window.location.search);
        const tabParam = params.get('tab') as TabKey | null;
        if (tabParam) return tabParam;
        return isPlatformAdmin ? 'crm-clubs' : 'crm-contacts';
    });

    // Si `user` termina de cargar después del primer render y no había `?tab=`, abrir Clubes.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (!params.get('tab') && isPlatformAdmin && activeTab === 'crm-contacts') {
            setActiveTab('crm-clubs');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPlatformAdmin]);
    
    const [selectedAudienceId, setSelectedAudienceId] = useState<string | null>(null);

    // Mocks / States for basic UI iteration
    const [logs, setLogs] = useState<any[]>([]);
    const [emailTemplates, setEmailTemplates] = useState<any[]>([]);

    useEffect(() => {
        // Las claves son 'email-logs' y 'email-templates' desde que las pestañas
        // se agruparon por canal. Seguían comparándose contra los nombres
        // viejos, así que ninguna de las dos cargaba nunca sus datos.
        if (activeTab === 'email-logs') fetchLogs();
        if (activeTab === 'email-templates') fetchEmailTemplates();
    }, [activeTab]);

    const fetchLogs = async () => {
        try {
            const res = await fetch(`${API}/communications/logs`, { headers: { 'Authorization': `Bearer ${token}` } });
            if (res.ok) setLogs(await res.json());
        } catch (error) { console.error('Error fetching logs', error); }
    };

    const fetchEmailTemplates = async () => {
        try {
            const res = await fetch(`${API}/communications/templates`, { headers: { 'Authorization': `Bearer ${token}` } });
            if (res.ok) setEmailTemplates(await res.json());
        } catch (error) { console.error('Error fetching templates', error); }
    };

    // --- Send Form State ---
    const [sendForm, setSendForm] = useState({ type: 'email', recipient: '', subject: '', content: '' });

    const handleSendTest = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        try {
            const res = await fetch(`${API}/communications/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                body: JSON.stringify(sendForm)
            });
            if (res.ok) {
                toast.success('Mensaje despachado al servidor exitosamente');
                setSendForm({ type: 'email', recipient: '', subject: '', content: '' });
            } else {
                const data = await res.json();
                toast.error(data.error || 'Error al despachar el mensaje');
            }
        } catch { toast.error('Error de conexión'); } finally { setLoading(false); }
    };

    const crmTabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
        ...(isPlatformAdmin ? [{ key: 'crm-clubs' as TabKey, label: 'Clubes', icon: <Globe2 className="w-4 h-4" /> }] : []),
        { key: 'crm-contacts', label: 'Contactos', icon: <Users className="w-4 h-4" /> },
        { key: 'crm-intelligence', label: 'Inteligencia institucional', icon: <Sparkles className="w-4 h-4" /> },
        { key: 'crm-lists', label: 'Listas', icon: <List className="w-4 h-4" /> },
        { key: 'crm-tags', label: 'Etiquetas', icon: <Tag className="w-4 h-4" /> },
        { key: 'crm-settings', label: 'Ajustes', icon: <Settings className="w-4 h-4" /> },
    ];

    const emailTabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
        { key: 'email-send', label: 'Envío Rápido', icon: <Send className="w-4 h-4" /> },
        { key: 'email-templates', label: 'Plantillas', icon: <ClipboardList className="w-4 h-4" /> },
        { key: 'email-logs', label: 'Historial', icon: <Clock className="w-4 h-4" /> },
    ];

    const whatsappTabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
        { key: 'wa-config', label: 'Configuración', icon: <Settings className="w-4 h-4" /> },
        { key: 'wa-templates', label: 'Templates', icon: <FileText className="w-4 h-4" /> },
        { key: 'wa-library', label: 'Biblioteca', icon: <FolderOpen className="w-4 h-4" /> },
        { key: 'wa-campaigns', label: 'Campañas', icon: <Megaphone className="w-4 h-4" /> },
        { key: 'wa-chat', label: 'Chat', icon: <MessageSquare className="w-4 h-4" /> },
        { key: 'wa-inbox', label: 'Bandeja', icon: <Inbox className="w-4 h-4" /> },
        { key: 'wa-automation', label: 'Automatización', icon: <Bot className="w-4 h-4" /> },
        { key: 'wa-journeys', label: 'Recorridos', icon: <Workflow className="w-4 h-4" /> },
        { key: 'wa-lifecycle', label: 'Ciclo de vida', icon: <Activity className="w-4 h-4" /> },
        { key: 'wa-analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
        { key: 'wa-insights', label: 'Inteligencia', icon: <TrendingUp className="w-4 h-4" /> },
        { key: 'wa-diagnostics', label: 'Diagnóstico', icon: <Stethoscope className="w-4 h-4" /> },
    ];
    const openContentActivation = () => navigate('/admin/activacion-contenido');

    const isCrmTab = activeTab.startsWith('crm-');
    const isWhatsappTab = activeTab.startsWith('wa-');
    const isEmailTab = activeTab.startsWith('email-');

    const currentTabs = isCrmTab ? crmTabs : (isWhatsappTab ? whatsappTabs : emailTabs);
    const activeColorClass = isCrmTab ? 'purple' : (isWhatsappTab ? 'green' : 'blue');

    return (
        <AdminLayout>
            <div className="space-y-6">
                <div className="flex justify-between items-center mb-6">
                    <div>
                        <h1 className="text-3xl font-black text-gray-900 tracking-tight">Comunicaciones y CRM</h1>
                        <p className="text-gray-500 mt-1">Directorio unificado, plantillas, campañas de WhatsApp y Email Marketing.</p>
                    </div>
                </div>

                {/* Channel Selector */}
                <div className="flex flex-wrap gap-3 mb-6">
                    <button
                        onClick={() => setActiveTab(isPlatformAdmin ? 'crm-clubs' : 'crm-contacts')}
                        className={`flex items-center gap-2.5 px-5 py-3 rounded-xl font-bold text-sm transition-all border-2 ${isCrmTab ? 'border-purple-500 bg-purple-50 text-purple-700 shadow-sm' : 'border-gray-100 text-gray-500 hover:bg-gray-50'}`}
                    >
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isCrmTab ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-400'}`}>
                            <Users className="w-4 h-4" />
                        </div>
                        Directorio CRM
                    </button>
                    <button
                        onClick={() => setActiveTab('wa-chat')}
                        className={`flex items-center gap-2.5 px-5 py-3 rounded-xl font-bold text-sm transition-all border-2 ${isWhatsappTab ? 'border-green-500 bg-green-50 text-green-700 shadow-sm' : 'border-gray-100 text-gray-500 hover:bg-gray-50'}`}
                    >
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isWhatsappTab ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-400'}`}>
                            <MessageCircle className="w-4 h-4" />
                        </div>
                        WhatsApp CRM
                    </button>
                    <button
                        onClick={() => navigate('/admin/whatsapp-qr')}
                        className={`flex items-center gap-2.5 px-5 py-3 rounded-xl font-bold text-sm transition-all border-2 border-gray-100 text-gray-500 hover:bg-gray-50`}
                    >
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center bg-gray-100 text-gray-400`}>
                            <QrCode className="w-4 h-4" />
                        </div>
                        WhatsApp QR Gateway
                    </button>
                    <button
                        onClick={() => setActiveTab('email-send')}
                        className={`flex items-center gap-2.5 px-5 py-3 rounded-xl font-bold text-sm transition-all border-2 ${isEmailTab ? 'border-blue-500 bg-blue-50 text-blue-700 shadow-sm' : 'border-gray-100 text-gray-500 hover:bg-gray-50'}`}
                    >
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isEmailTab ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-400'}`}>
                            <Mail className="w-4 h-4" />
                        </div>
                        Email & SMS
                    </button>
                    <button
                        onClick={openContentActivation}
                        className="flex items-center gap-2.5 px-5 py-3 rounded-xl font-bold text-sm transition-all border-2 border-amber-200 text-amber-700 hover:bg-amber-50"
                    >
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-amber-500 text-white">
                            <Megaphone className="w-4 h-4" />
                        </div>
                        Campañas de Contenido
                    </button>
                </div>

                {/* Sub-tabs */}
                <div className="flex gap-1 mb-8 border-b border-gray-200 pb-px overflow-x-auto">
                    {currentTabs.map(tab => (
                        <button key={tab.key} onClick={() => setActiveTab(tab.key)}
                            className={`px-4 py-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
                                activeTab === tab.key
                                    ? `border-${activeColorClass}-500 text-${activeColorClass}-700`
                                    : 'border-transparent text-gray-500 hover:text-gray-700'
                            }`}
                        >
                            {tab.icon} {tab.label}
                        </button>
                    ))}
                </div>

                {/* ═══ CRM TABS ═══ */}
                {activeTab === 'crm-contacts' && <ContactsManager />}
                {activeTab === 'crm-intelligence' && <InstitutionalIntelligence />}
                {activeTab === 'crm-lists' && <ListsManager onViewDetails={(id) => { setSelectedAudienceId(id); setActiveTab('list-detail'); }} />}
                {activeTab === 'crm-clubs' && <RotaryClubsManager onListCreated={() => setActiveTab('crm-lists')} />}
                {activeTab === 'crm-tags' && <TagsManager onViewDetails={(id) => { setSelectedAudienceId(id); setActiveTab('tag-detail'); }} />}
                {activeTab === 'crm-settings' && <CustomFieldsManager />}
                {activeTab === 'list-detail' && selectedAudienceId && <ContactsManager audienceType="list" audienceId={selectedAudienceId} onBack={() => setActiveTab('crm-lists')} />}
                {activeTab === 'tag-detail' && selectedAudienceId && <ContactsManager audienceType="tag" audienceId={selectedAudienceId} onBack={() => setActiveTab('crm-tags')} />}

                {/* ═══ EMAIL TABS ═══ */}
                {activeTab === 'email-send' && (
                    <div className="max-w-3xl">
                        <form onSubmit={handleSendTest} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 space-y-6">
                            <div className="grid grid-cols-2 gap-4">
                                <label className={`cursor-pointer border-2 rounded-xl p-4 flex flex-col items-center gap-3 transition-colors ${sendForm.type === 'email' ? 'border-blue-500 bg-blue-50/50' : 'border-gray-100 hover:bg-gray-50'}`}>
                                    <input type="radio" value="email" checked={sendForm.type === 'email'} onChange={() => setSendForm({ ...sendForm, type: 'email' })} className="sr-only" />
                                    <div className={`w-12 h-12 rounded-full flex items-center justify-center ${sendForm.type === 'email' ? 'bg-blue-600 text-white shadow-md shadow-blue-500/30' : 'bg-gray-100 text-gray-400'}`}><Mail className="w-6 h-6" /></div>
                                    <span className={`font-bold ${sendForm.type === 'email' ? 'text-blue-900' : 'text-gray-500'}`}>Por Correo</span>
                                </label>
                                <label className={`cursor-pointer border-2 rounded-xl p-4 flex flex-col items-center gap-3 transition-colors ${sendForm.type === 'whatsapp' ? 'border-green-500 bg-green-50/50' : 'border-gray-100 hover:bg-gray-50'}`}>
                                    <input type="radio" value="whatsapp" checked={sendForm.type === 'whatsapp'} onChange={() => setSendForm({ ...sendForm, type: 'whatsapp' })} className="sr-only" />
                                    <div className={`w-12 h-12 rounded-full flex items-center justify-center ${sendForm.type === 'whatsapp' ? 'bg-green-600 text-white shadow-md shadow-green-500/30' : 'bg-gray-100 text-gray-400'}`}><MessageCircle className="w-6 h-6" /></div>
                                    <span className={`font-bold ${sendForm.type === 'whatsapp' ? 'text-green-900' : 'text-gray-500'}`}>Por WhatsApp</span>
                                </label>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-700 uppercase mb-2">Destinatario ({sendForm.type === 'email' ? 'Correo' : 'Número de Teléfono'})</label>
                                <input type={sendForm.type === 'email' ? "email" : "text"} value={sendForm.recipient} onChange={(e) => setSendForm({ ...sendForm, recipient: e.target.value })} required
                                    className="w-full px-4 py-3 rounded-lg border border-gray-200 focus:ring-2 focus:ring-rotary-blue outline-none" placeholder={sendForm.type === 'email' ? 'ejemplo@rotary.org' : '+1234567890'} />
                            </div>
                            {sendForm.type === 'email' && (
                                <div>
                                    <label className="block text-xs font-bold text-gray-700 uppercase mb-2">Asunto (Subject)</label>
                                    <input type="text" value={sendForm.subject} onChange={(e) => setSendForm({ ...sendForm, subject: e.target.value })} required={sendForm.type === 'email'}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-200 focus:ring-2 focus:ring-rotary-blue outline-none" placeholder="Comunicado Importante" />
                                </div>
                            )}
                            <div>
                                <label className="block text-xs font-bold text-gray-700 uppercase mb-2">Mensaje</label>
                                <textarea value={sendForm.content} onChange={(e) => setSendForm({ ...sendForm, content: e.target.value })} required rows={6}
                                    className="w-full px-4 py-3 rounded-lg border border-gray-200 focus:ring-2 focus:ring-rotary-blue outline-none resize-none" placeholder="Escribe el mensaje aquí..." />
                            </div>
                            <div className="flex justify-end pt-4 border-t border-gray-100">
                                <button type="submit" disabled={loading}
                                    className="flex items-center gap-2 bg-rotary-blue text-white px-8 py-3 rounded-xl font-bold hover:bg-sky-800 transition-all shadow-lg active:scale-95 disabled:opacity-50">
                                    <Send className="w-5 h-5" /> {loading ? 'Enviando...' : `Disparar ${sendForm.type === 'email' ? 'Correo' : 'Mensaje'}`}
                                </button>
                            </div>
                        </form>
                    </div>
                )}

                {activeTab === 'email-logs' && (
                    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                        <div className="p-4 border-b border-gray-100 bg-gray-50 flex flex-wrap gap-4 items-center justify-between">
                            <div className="relative">
                                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input type="text" placeholder="Buscar destinatario..." className="pl-9 pr-4 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-rotary-blue w-64" />
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead><tr className="border-b border-gray-100 text-xs font-bold text-gray-400 uppercase tracking-wider">
                                    <th className="p-4">Tipo</th><th className="p-4">Destino</th><th className="p-4">Asunto / Previsualización</th><th className="p-4">Estado</th><th className="p-4">Fecha</th>
                                </tr></thead>
                                <tbody className="divide-y divide-gray-50 text-sm">
                                    {logs.length === 0 ? (
                                        <tr><td colSpan={5} className="p-8 text-center text-gray-500">No hay registros de envío todavía.</td></tr>
                                    ) : logs.map((log) => (
                                        <tr key={log.id} className="hover:bg-gray-50/50 transition-colors">
                                            <td className="p-4">
                                                {log.type === 'email' ? <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600"><Mail className="w-4 h-4" /></div>
                                                    : <div className="w-8 h-8 rounded-lg bg-green-50 flex items-center justify-center text-green-600"><MessageCircle className="w-4 h-4" /></div>}
                                            </td>
                                            <td className="p-4 font-medium text-gray-900">{log.recipient}</td>
                                            <td className="p-4 text-gray-500 truncate max-w-[200px]">{log.subject || log.content?.substring(0, 40) + '...'}</td>
                                            <td className="p-4">
                                                {log.status === 'sent' ? (
                                                    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-bold text-xs w-max"><CheckCircle2 className="w-3.5 h-3.5" /> Exitoso</span>
                                                ) : (
                                                    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 font-bold text-xs w-max" title={log.errorMsg}><XCircle className="w-3.5 h-3.5" /> Fallido</span>
                                                )}
                                            </td>
                                            <td className="p-4 text-gray-500 whitespace-nowrap">{new Date(log.createdAt).toLocaleString()}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {activeTab === 'email-templates' && (
                    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center">
                        <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-4"><ClipboardList className="w-8 h-8" /></div>
                        <h2 className="text-xl font-bold text-gray-900 mb-2">Plantillas y Workflows</h2>
                        <p className="text-gray-500 max-w-md mx-auto mb-6">Administra los correos de bienvenida de nuevos miembros, los recibos automáticos y recordatorios.</p>
                        <button className="bg-gray-900 text-white px-6 py-2.5 rounded-xl text-sm font-bold shadow-sm shadow-gray-900/20 active:scale-95 transition-all">Crear nueva plantilla</button>
                        <div className="mt-8 text-left grid grid-cols-1 md:grid-cols-2 gap-4">
                            {emailTemplates.map(tpl => (
                                <div key={tpl.id} className="border border-gray-100 p-4 rounded-xl flex justify-between items-center group hover:border-blue-200 transition-colors cursor-pointer">
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            {tpl.type === 'email' ? <Mail className="w-4 h-4 text-gray-400" /> : <MessageCircle className="w-4 h-4 text-gray-400" />}
                                            <p className="font-bold text-gray-900">{tpl.name}</p>
                                        </div>
                                        <p className="text-xs text-gray-500 truncate">{tpl.subject || tpl.content?.substring(0, 30)}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* ═══ WHATSAPP TABS ═══ */}
                {/* Configuración: las cuentas conectadas van PRIMERO (v4.992,
                    multi-WABA) y el formulario de siempre debajo, operando sobre
                    la línea principal del sitio. Se conserva a propósito: es el
                    camino que ya funciona y no se reescribe, se le da un dueño. */}
                {activeTab === 'wa-config' && (
                    <div className="space-y-8">
                        <WhatsAppConnections />
                        <details className="rounded-xl border border-gray-200 bg-white">
                            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-gray-700">
                                Configuración clásica (la línea principal del sitio)
                            </summary>
                            <div className="px-4 pb-4 pt-1">
                                <p className="text-xs text-gray-500 mb-3">
                                    Edita la misma cuenta que aparece arriba como principal. Se conserva
                                    para no romper nada; lo recomendable es administrar las líneas desde
                                    la lista de cuentas conectadas.
                                </p>
                                <WhatsAppConfig />
                            </div>
                        </details>
                    </div>
                )}
                {activeTab === 'wa-templates' && <WhatsAppTemplates />}
                {activeTab === 'wa-campaigns' && <WhatsAppCampaigns />}
                {activeTab === 'wa-chat' && <WhatsAppChat />}
                {activeTab === 'wa-automation' && <WhatsAppAutomation />}
                {activeTab === 'wa-journeys' && <JourneyBuilder />}
                {activeTab === 'wa-lifecycle' && <LifecycleBoard />}
                {activeTab === 'wa-inbox' && <ConversationInbox />}
                {activeTab === 'wa-insights' && <CrmAnalytics />}
                {activeTab === 'wa-diagnostics' && <CrmDiagnostics />}
                {activeTab === 'wa-library' && <TemplateLibrary />}
                {activeTab === 'wa-analytics' && <WhatsAppDashboard />}
            </div>
        </AdminLayout>
    );
};

class CRMErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; error: Error | null }> {
    constructor(props: { children: React.ReactNode }) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    static getDerivedStateFromError(error: Error) {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        console.error("CRM Runtime Error:", error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            return (
                <AdminLayout>
                    <div className="max-w-xl mx-auto my-20 p-8 bg-white rounded-2xl border border-red-100 shadow-xl space-y-6">
                        <div className="flex items-center gap-4 text-red-600">
                            <div className="w-12 h-12 rounded-xl bg-red-50 flex items-center justify-center flex-shrink-0">
                                <AlertCircle className="w-6 h-6" />
                            </div>
                            <div>
                                <h2 className="text-lg font-black text-gray-900">Error de Ejecución CRM</h2>
                                <p className="text-sm text-gray-500">Un componente interno del frontend falló al cargarse en tu navegador.</p>
                            </div>
                        </div>
                        
                        <div className="bg-red-50/50 rounded-xl p-4 border border-red-100/50 font-mono text-xs text-red-700 whitespace-pre-wrap overflow-x-auto">
                            <strong>Detalle del Error:</strong><br />
                            {this.state.error?.toString()}<br /><br />
                            <strong>Stack Trace:</strong><br />
                            {this.state.error?.stack?.split('\n').slice(0, 5).join('\n')}
                        </div>

                        <div className="flex gap-3">
                            <button 
                                onClick={() => window.location.reload()} 
                                className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-2.5 px-4 rounded-xl text-sm transition-all shadow-md active:scale-95"
                            >
                                Recargar Página
                            </button>
                            <button 
                                onClick={() => this.setState({ hasError: false, error: null })} 
                                className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2.5 px-4 rounded-xl text-sm transition-all active:scale-95"
                            >
                                Intentar Ignorar
                            </button>
                        </div>
                    </div>
                </AdminLayout>
            );
        }

        return this.props.children;
    }
}

const CRMManagementWithBoundary: React.FC = () => {
    return (
        <CRMErrorBoundary>
            <CRMManagement />
        </CRMErrorBoundary>
    );
};

export default CRMManagementWithBoundary;
