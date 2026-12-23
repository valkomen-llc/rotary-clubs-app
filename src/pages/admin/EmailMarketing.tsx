import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import AdminLayout from '../../components/admin/AdminLayout';
import NotificationDelivery, { type NotificationReport } from '../../components/admin/email-marketing/NotificationDelivery';
import {
    Plus, Send, X, Trash2, Edit2, Mail, Users, Eye, EyeOff, Code,
    RefreshCw, CheckCircle2, Clock, AlertTriangle, Megaphone,
    BarChart3, Tag, MousePointerClick, MailCheck, FileText, Save, Workflow, LayoutDashboard, Sparkles, Server, FlaskConical, Trophy, Activity, CalendarDays, Ban, PlugZap
} from 'lucide-react';
import { toast } from 'sonner';
import Automations from '../../components/admin/email-marketing/Automations';
import TemplatesTab from '../../components/admin/email-marketing/TemplatesTab';
import GlobalCalendar from '../../components/admin/email-marketing/GlobalCalendar';
import EmailDashboard from '../../components/admin/email-marketing/Dashboard';
import EmailBuilder from '../../components/admin/email-marketing/EmailBuilder';
import EmailAiAssistant from '../../components/admin/email-marketing/EmailAiAssistant';
import ProviderSettings from '../../components/admin/email-marketing/ProviderSettings';
import SiteProviderSettings, { type SendingState } from '../../components/admin/email-marketing/SiteProviderSettings';
import SitesProviderOverview from '../../components/admin/email-marketing/SitesProviderOverview';
import ContactsTab from '../../components/admin/email-marketing/contacts/ContactsTab';
import { type EmailList } from '../../components/admin/email-marketing/contacts/api';
import CampaignAnalytics from '../../components/admin/email-marketing/CampaignAnalytics';
import CampaignRecipients, { type RecipientFilter } from '../../components/admin/email-marketing/CampaignRecipients';

// El super administrador (rol 'administrator') gestiona el proveedor de correo (config de plataforma).
const isSuperAdmin = (() => { try { return JSON.parse(localStorage.getItem('rotary_user') || '{}').role === 'administrator'; } catch { return false; } })();
import { type EmailDesign, DEFAULT_DESIGN, DEFAULT_SETTINGS, isStaleDefaultDesign, parseDesign, renderDesignToHtml, newId } from '../../lib/emailBlocks';

interface Campaign {
    id: string;
    name: string;
    subject: string;
    fromName?: string | null;
    preheader?: string | null;
    content: string;
    audience: 'all' | 'list' | 'tag' | 'institutional' | 'notification';
    listId?: string | null;
    listIds?: string[] | null;
    segmentTag?: string | null;
    institutionalSegment?: string | null;
    status: 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed';
    scheduledAt?: string | null;
    totalRecipients: number;
    sentCount: number;
    failedCount: number;
    openCount?: number;
    clickCount?: number;
    sentAt?: string | null;
    createdAt: string;
    design?: string | null;
    abEnabled?: boolean;
    variantSubject?: string | null;
    variantPreheader?: string | null;
    variantContent?: string | null;
    abSamplePct?: number | null;
    abWindowHours?: number | null;
    abMetric?: string | null;
    abPhase?: string | null;
    abWinner?: string | null;
}

interface AbVariant { sent: number; opens: number; clicks: number; openRate: number; clickRate: number; }
interface AbReport {
    metric: string; winner?: string | null; phase?: string | null;
    windowHours?: number | null; samplePct?: number | null;
    subjectA: string; subjectB: string;
    variants: { A: AbVariant; B: AbVariant };
    winnerSend: { sent: number; opens: number; clicks: number };
}

interface EmailTemplate {
    id: string;
    name: string;
    type?: string;
    subject?: string | null;
    content: string;
    version?: number;
}

/** La plantilla cargada en la campaña: se guarda en `design._template`. */
interface TemplateRef { id: string; version: number; name?: string }

interface Stats {
    campaigns: number;
    emailsSent: number;
    opens: number;
    clicks: number;
    contacts: number;
    tags: number;
    templates: number;
}

interface Report {
    campaign: { id: string; name: string; subject: string; sentAt?: string | null; status: string };
    sent: number;
    failed: number;
    totalOpens: number;
    totalClicks: number;
    uniqueOpens: number;
    uniqueClicks: number;
    openRate: number;
    clickRate: number;
    ab?: AbReport | null;
    notification?: NotificationReport | null;
}

const API = import.meta.env.VITE_API_URL || '/api';
const authHeaders = () => ({ 'Authorization': `Bearer ${localStorage.getItem('rotary_token')}` });

const emptyForm = {
    name: '',
    subject: '',
    fromName: '',
    preheader: '',
    content: '<h2>Hola 👋</h2>\n<p>Escribe aquí el contenido de tu campaña.</p>',
    audience: 'all' as 'all' | 'list' | 'tag' | 'institutional',
    listId: '',
    listIds: [] as string[],
    segmentTag: '',
    institutionalSegment: '',
    scheduleEnabled: false,
    scheduledAt: '',
    abEnabled: false,
    variantSubject: '',
    variantPreheader: '',
    variantContent: '',
    abSamplePct: 30,
    abWindowHours: 4,
    abMetric: 'opens' as 'opens' | 'clicks',
};

const STATUS_META: Record<Campaign['status'], { label: string; cls: string; icon: React.ReactNode }> = {
    draft: { label: 'Borrador', cls: 'bg-gray-100 text-gray-600', icon: <Edit2 className="w-3 h-3" /> },
    scheduled: { label: 'Programada', cls: 'bg-violet-100 text-violet-700', icon: <Clock className="w-3 h-3" /> },
    sending: { label: 'Enviando', cls: 'bg-amber-100 text-amber-700 animate-pulse', icon: <Clock className="w-3 h-3" /> },
    sent: { label: 'Enviada', cls: 'bg-emerald-100 text-emerald-700', icon: <CheckCircle2 className="w-3 h-3" /> },
    failed: { label: 'Fallida', cls: 'bg-rose-100 text-rose-700', icon: <AlertTriangle className="w-3 h-3" /> },
};

// Convierte una fecha ISO a valor para <input type="datetime-local"> en hora local.
const toLocalInput = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const off = d.getTimezoneOffset();
    return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
};

const templateRefOf = (design: unknown): TemplateRef | null => {
    try {
        const ref = (typeof design === 'string' ? JSON.parse(design) : design as any)?._template;
        return ref?.id ? { id: ref.id, version: ref.version || 1, name: ref.name } : null;
    } catch { return null; }
};

const EmailMarketing: React.FC = () => {
    // Deep link desde Campañas ("Ver / Editar plantilla"): ?plantilla=<id>
    // abre directo la pestaña Plantillas con esa plantilla seleccionada.
    const [searchParams] = useSearchParams();
    const [campaigns, setCampaigns] = useState<Campaign[]>([]);
    const [lists, setLists] = useState<EmailList[]>([]);
    const [listsLoading, setListsLoading] = useState(true);
    const [tags, setTags] = useState<string[]>([]);
    const [institutionalSegments, setInstitutionalSegments] = useState<Array<{ key: string; label: string; description?: string }>>([]);
    const [templates, setTemplates] = useState<EmailTemplate[]>([]);
    const [stats, setStats] = useState<Stats | null>(null);
    const [loading, setLoading] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editing, setEditing] = useState<Campaign | null>(null);
    const [form, setForm] = useState(emptyForm);
    const [audienceCount, setAudienceCount] = useState<number | null>(null);
    // Quiénes recibirán la campaña (los primeros), y de qué sitio son.
    const [recipients, setRecipients] = useState<Array<{ name: string; email: string }>>([]);
    const [showRecipients, setShowRecipients] = useState(false);
    const [siteName, setSiteName] = useState('');
    const [allCount, setAllCount] = useState<number | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [sendingId, setSendingId] = useState<string | null>(null);
    const [preview, setPreview] = useState(false);
    const [report, setReport] = useState<Report | null>(null);
    const [reportLoading, setReportLoading] = useState(false);
    const [tab, setTab] = useState<'dashboard' | 'campaigns' | 'contacts' | 'automations' | 'templates' | 'calendar' | 'provider'>(
      searchParams.get('plantilla') ? 'templates' : 'dashboard'
    );
    const [contentMode, setContentMode] = useState<'visual' | 'html'>('visual');
    const [builderDesign, setBuilderDesign] = useState<EmailDesign | null>(null);
    const [sendingTest, setSendingTest] = useState(false);
    const [aiOpen, setAiOpen] = useState(false);
    const [analyticsId, setAnalyticsId] = useState<string | null>(null);
    const [people, setPeople] = useState<{ id: string; name: string; filter: RecipientFilter; unmeasured?: boolean } | null>(null);
    // Referencia a la plantilla central adoptada (snapshot): se guarda en
    // `design._template` para que Uso/Métricas la rastreen sin acoplar vivo.
    const [templateRef, setTemplateRef] = useState<TemplateRef | null>(null);
    const [templateLoading, setTemplateLoading] = useState(false);
    // Contenido tal como quedó al abrir o al cargar una plantilla: si cambió,
    // cargar otra pide confirmación.
    const [baseContent, setBaseContent] = useState('');
    // v4.1442 — cómo envía ESTE sitio (proveedor propio, central o sin proveedor).
    const [sending, setSending] = useState<SendingState | null>(null);

    const fetchSending = useCallback(async () => {
        try {
            const res = await fetch(`${API}/email-marketing/provider`, { headers: authHeaders() });
            if (res.ok) setSending(await res.json());
        } catch { /* el servidor igual impide enviar sin proveedor */ }
    }, []);

    useEffect(() => { fetchSending(); }, [fetchSending]);

    // Mientras haya una campaña saliendo por la cola, el listado se refresca solo.
    const anySending = campaigns.some((c) => c.status === 'sending');
    useEffect(() => {
        if (!anySending) return;
        const t = window.setInterval(() => {
            fetch(`${API}/email-marketing`, { headers: authHeaders() })
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => { if (Array.isArray(d)) setCampaigns(d); })
                .catch(() => {});
        }, 15000);
        return () => window.clearInterval(t);
    }, [anySending]);

    const fetchCampaigns = useCallback(async () => {
        try {
            const res = await fetch(`${API}/email-marketing`, { headers: authHeaders() });
            if (res.ok) setCampaigns(await res.json());
        } catch {
            toast.error('Error al cargar las campañas');
        } finally {
            setLoading(false);
        }
    }, []);

    const fetchStats = useCallback(async () => {
        try {
            const res = await fetch(`${API}/email-marketing/stats`, { headers: authHeaders() });
            if (res.ok) setStats(await res.json());
        } catch { /* las métricas son opcionales */ }
    }, []);

    const fetchLists = useCallback(async () => {
        try {
            const res = await fetch(`${API}/email-marketing/lists`, { headers: authHeaders() });
            if (res.ok) setLists((await res.json()).lists || []);
        } catch { /* las listas son opcionales */ }
        setListsLoading(false);
    }, []);

    const fetchTags = useCallback(async () => {
        try {
            const res = await fetch(`${API}/email-marketing/tags`, { headers: authHeaders() });
            if (res.ok) setTags(await res.json());
        } catch { /* las etiquetas son opcionales */ }
    }, []);

    const fetchInstitutionalSegments = useCallback(async () => {
        try {
            const res = await fetch(`${API}/crm/institutional/catalog`, { headers: authHeaders() });
            if (res.ok) {
                const data = await res.json();
                setInstitutionalSegments(data.segments || []);
            }
        } catch { /* el segmento institucional es opcional */ }
    }, []);

    const fetchTemplates = useCallback(async () => {
        // Biblioteca central versionada (v4.1166/67): la misma que Campañas de
        // Contenido. `/communications` queda solo como respaldo de lectura.
        try {
            // Un sitio sólo ve SUS plantillas (v4.1444.0); el administrador de
            // la plataforma, la biblioteca completa (el servidor decide).
            const res = await fetch(`${API}/content-activation/templates?channel=email&site=1`, { headers: authHeaders() });
            if (res.ok) {
                const d = await res.json();
                const rows: any[] = d.templates || [];
                setTemplates(rows.map((t) => ({
                    id: t.id,
                    name: t.name,
                    version: t.version ?? 1,
                    subject: t.subject,
                    content: t.html || '',
                })));
                return;
            }
        } catch { /* cae al respaldo */ }
        try {
            const res = await fetch(`${API}/communications/templates`, { headers: authHeaders() });
            if (res.ok) {
                const data: EmailTemplate[] = await res.json();
                setTemplates(data.filter(t => !t.type || t.type === 'email'));
            }
        } catch { /* las plantillas son opcionales */ }
    }, []);

    useEffect(() => {
        fetchCampaigns();
        fetchStats();
        fetchLists();
        fetchTags();
        fetchInstitutionalSegments();
        fetchTemplates();
    }, [fetchCampaigns, fetchStats, fetchLists, fetchTags, fetchInstitutionalSegments, fetchTemplates]);

    /** Pone una plantilla en el editor. Con bloques, se abren esos mismos
     *  bloques; sin ellos (sólo HTML), el modo HTML. Hasta v4.1472 el editor
     *  visual seguía con el diseño de fábrica y editar un bloque reemplazaba
     *  la plantilla cargada. */
    const showTemplateContent = (design: unknown) => {
        const parsed = parseDesign(design as string);
        if (parsed && parsed.blocks.length) {
            setBuilderDesign(parsed);
            setContentMode('visual');
        } else {
            setBuilderDesign(null);
            setContentMode('html');
            setPreview(true);
        }
    };

    const loadTemplate = async (id: string) => {
        if (form.content.trim() && form.content !== baseContent
            && !window.confirm('Cargar esta plantilla reemplaza los cambios que hiciste en el contenido. ¿Continuar?')) return;
        // Lee el snapshot versionado central (no la lista resumida): lo que se
        // carga es lo que se envía, con su versión fijada en `design._template`.
        setTemplateLoading(true);
        try {
            const res = await fetch(`${API}/content-activation/templates/${id}`, { headers: authHeaders() });
            if (res.ok) {
                const d = await res.json();
                const t = d.template;
                if (t) {
                    const parsed = parseDesign(t.design);
                    const content = t.html || (parsed?.blocks.length ? renderDesignToHtml(parsed) : '');
                    setForm(f => ({ ...f, subject: t.subject || f.subject, content, preheader: t.preheader || f.preheader }));
                    setBaseContent(content);
                    showTemplateContent(t.design);
                    setTemplateRef({ id: t.id, version: t.version, name: t.name });
                    toast.success(`Plantilla «${t.name}» cargada`);
                    return;
                }
            }
        } catch { /* cae al respaldo en memoria */ } finally { setTemplateLoading(false); }
        const t = templates.find(x => x.id === id);
        if (!t) { toast.error('No se pudo cargar la plantilla'); return; }
        setForm(f => ({ ...f, subject: t.subject || f.subject, content: t.content }));
        setBaseContent(t.content);
        showTemplateContent(null);
        setTemplateRef({ id: t.id, version: t.version || 1, name: t.name });
        toast.success(`Plantilla «${t.name}» cargada`);
    };

    const saveAsTemplate = async () => {
        const name = window.prompt('Nombre de la plantilla:', form.name || 'Plantilla de campaña');
        if (!name) return;
        try {
            // Guarda en la biblioteca central (nace en borrador; se activa en la
            // pestaña Plantillas). `design: {}` evita validar bloques del otro editor.
            const res = await fetch(`${API}/content-activation/templates`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...authHeaders() },
                body: JSON.stringify({ name, channel: 'email', design: {}, html: form.content, subject: form.subject, preheader: form.preheader, site: true }),
            });
            if (!res.ok) {
                const d = await res.json().catch(() => ({}));
                throw new Error(d.error || 'No se pudo guardar la plantilla');
            }
            const d = await res.json();
            if (d.template) setTemplateRef({ id: d.template.id, version: d.template.version, name: d.template.name || name });
            toast.success('Plantilla guardada en la biblioteca central (borrador)');
            fetchTemplates();
            fetchStats();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    const listedVersion = templates.find((t) => t.id === templateRef?.id)?.version || 0;
    const newerVersion = templateRef && listedVersion > templateRef.version ? listedVersion : null;

    // Notificaciones de documentación enviadas sin seguimiento: «0» sería falso.
    const unmeasured = !!report?.notification && report.notification.measured === 0;

    const showPeople = (filter: RecipientFilter) => {
        if (report) setPeople({ id: report.campaign.id, name: report.campaign.name, filter, unmeasured });
    };

    const openReport = async (c: Campaign) => {
        setReport(null);
        setReportLoading(true);
        try {
            const res = await fetch(`${API}/email-marketing/${c.id}/report`, { headers: authHeaders() });
            if (res.ok) setReport(await res.json());
            else toast.error('No se pudo cargar el reporte');
        } catch {
            toast.error('Error al cargar el reporte');
        } finally {
            setReportLoading(false);
        }
    };

    // Preview de audiencia cuando cambia la selección dentro del modal
    useEffect(() => {
        if (!isModalOpen) return;
        let cancelled = false;
        setAudienceCount(null);
        setRecipients([]);
        const params = new URLSearchParams({ audience: form.audience });
        if (form.audience === 'list' && form.listIds.length) params.set('listIds', form.listIds.join(','));
        if (form.audience === 'tag' && form.segmentTag) params.set('segmentTag', form.segmentTag);
        if (form.audience === 'institutional' && form.institutionalSegment) params.set('institutionalSegment', form.institutionalSegment);
        fetch(`${API}/email-marketing/audience?${params.toString()}`, { headers: authHeaders() })
            .then(r => r.ok ? r.json() : { count: 0 })
            .then(d => {
                if (cancelled) return;
                setAudienceCount(d.count ?? 0);
                setRecipients(d.recipients || []);
                if (d.siteName) setSiteName(d.siteName);
                if (form.audience === 'all') setAllCount(d.count ?? 0);
            })
            .catch(() => { if (!cancelled) { setAudienceCount(0); setRecipients([]); } });
        return () => { cancelled = true; };
    }, [isModalOpen, form.audience, form.listIds, form.segmentTag, form.institutionalSegment]);

    // Recupera los bloques de la versión cargada, sólo si producen exactamente
    // el contenido guardado: nunca cambia lo que la campaña va a enviar.
    const recoverTemplateDesign = async (ref: TemplateRef, content: string) => {
        try {
            const res = await fetch(`${API}/content-activation/templates/${ref.id}?version=${ref.version}`, { headers: authHeaders() });
            if (!res.ok) return;
            const t = (await res.json()).template;
            if (t && t.html === content && parseDesign(t.design)?.blocks.length) showTemplateContent(t.design);
        } catch { /* queda en modo HTML, con el contenido correcto */ }
    };

    const openModal = (c?: Campaign, listIds: string[] = []) => {
        setPreview(false);
        setTemplateRef(null);
        setShowRecipients(false);
        if (c) {
            setEditing(c);
            setBaseContent(c.content);
            setForm({
                name: c.name,
                subject: c.subject,
                fromName: c.fromName || '',
                preheader: c.preheader || '',
                content: c.content,
                audience: c.audience === 'notification' ? 'all' : c.audience,
                listId: c.listId || '',
                listIds: (c.listIds && c.listIds.length ? c.listIds : (c.listId ? [c.listId] : [])),
                segmentTag: c.segmentTag || '',
                institutionalSegment: c.institutionalSegment || '',
                scheduleEnabled: c.status === 'scheduled',
                scheduledAt: toLocalInput(c.scheduledAt),
                abEnabled: !!c.abEnabled,
                variantSubject: c.variantSubject || '',
                variantPreheader: c.variantPreheader || '',
                variantContent: c.variantContent || '',
                abSamplePct: c.abSamplePct || 30,
                abWindowHours: c.abWindowHours || 4,
                abMetric: (c.abMetric === 'clicks' ? 'clicks' : 'opens'),
            });
            const ref = templateRefOf(c.design);
            setTemplateRef(ref);
            const parsed = parseDesign(c.design);
            // Borradores de antes de v4.1473: el contenido es la plantilla, pero
            // el diseño guardado es el de fábrica. Se abre el de la plantilla.
            if (parsed && !(ref && isStaleDefaultDesign(parsed, c.content))) {
                setBuilderDesign(parsed); setContentMode('visual');
            } else {
                setBuilderDesign(null); setContentMode('html'); // sólo HTML
                setPreview(!!ref);
                if (parsed && ref) recoverTemplateDesign(ref, c.content);
            }
        } else {
            setEditing(null);
            const initial = renderDesignToHtml(DEFAULT_DESIGN);
            setBaseContent(initial);
            setForm({ ...emptyForm, content: initial, ...(listIds.length && { audience: 'list' as const, listIds }) });
            setBuilderDesign(DEFAULT_DESIGN);
            setContentMode('visual');
        }
        setIsModalOpen(true);
    };

    // El editor visual es la fuente de verdad en modo 'visual': cada cambio re-renderiza
    // el HTML a form.content, que es lo que guarda/envía el pipeline existente.
    const handleDesignChange = (design: EmailDesign) => {
        setBuilderDesign(design);
        setForm((f) => ({ ...f, content: renderDesignToHtml(design) }));
    };

    // Aplica HTML generado por IA respetando el modo actual. En visual lo inserta como
    // un bloque HTML (al final o reemplazando todo); en HTML edita el content directo.
    const applyAiHtml = (html: string, mode: 'append' | 'replace') => {
        if (contentMode === 'visual' && builderDesign) {
            const block = { id: newId(), type: 'html' as const, html };
            const next: EmailDesign = mode === 'replace'
                ? { ...builderDesign, blocks: [block] }
                : { ...builderDesign, blocks: [...builderDesign.blocks, block] };
            setBuilderDesign(next);
            setForm((f) => ({ ...f, content: renderDesignToHtml(next) }));
        } else {
            setForm((f) => ({ ...f, content: mode === 'replace' ? html : `${f.content}\n${html}` }));
        }
    };

    // Al pasar a visual desde una campaña heredada (HTML crudo), envolvemos ese HTML en
    // un bloque para no perderlo.
    const switchMode = (mode: 'visual' | 'html') => {
        if (mode === 'visual' && !builderDesign) {
            const seed: EmailDesign = form.content?.trim()
                ? { version: 1, settings: { ...DEFAULT_SETTINGS }, blocks: [{ id: newId(), type: 'html', html: form.content }] }
                : DEFAULT_DESIGN;
            setBuilderDesign(seed);
            setForm((f) => ({ ...f, content: renderDesignToHtml(seed) }));
        }
        setContentMode(mode);
    };

    const handleTestSend = async () => {
        const to = window.prompt('Enviar un correo de prueba a:', '');
        if (!to) return;
        if (!form.subject.trim()) { toast.error('Escribe un asunto antes de enviar la prueba'); return; }
        setSendingTest(true);
        try {
            const res = await fetch(`${API}/email-marketing/test-send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...authHeaders() },
                body: JSON.stringify({ to, subject: form.subject, content: form.content, preheader: form.preheader, fromName: form.fromName }),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error || 'No se pudo enviar la prueba');
            toast.success(`Correo de prueba enviado a ${to}`);
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setSendingTest(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (form.scheduleEnabled) {
            if (!form.scheduledAt) { toast.error('Indica la fecha y hora de programación'); return; }
            if (new Date(form.scheduledAt).getTime() <= Date.now()) { toast.error('La fecha de programación debe ser futura'); return; }
        }
        if (form.audience === 'list' && !form.listIds.length) { toast.error('Marca al menos un listado en la audiencia'); return; }
        if (form.audience === 'tag' && !form.segmentTag) { toast.error('Elige la etiqueta de la audiencia'); return; }
        if (form.abEnabled && !form.variantSubject.trim()) { toast.error('Escribe el asunto de la variante B para la prueba A/B'); return; }
        setIsSubmitting(true);
        try {
            // Rastrea la plantilla central adoptada sin acoplar vivo: el envío
            // usa el snapshot (subject/content), y `design._template` solo sirve
            // para Uso/Métricas por plantilla.
            const designStr = contentMode === 'visual' && builderDesign
                ? JSON.stringify(templateRef ? { ...builderDesign, _template: templateRef } : builderDesign)
                : (templateRef ? JSON.stringify({ _template: templateRef }) : null);
            const url = editing ? `${API}/email-marketing/${editing.id}` : `${API}/email-marketing`;
            const res = await fetch(url, {
                method: editing ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json', ...authHeaders() },
                body: JSON.stringify({ ...form, design: designStr }),
            });
            if (!res.ok) {
                const d = await res.json();
                throw new Error(d.error || 'No se pudo guardar la campaña');
            }
            const saved = await res.json();
            // Aplica o cancela la programación según el toggle.
            if (form.scheduleEnabled && form.scheduledAt) {
                const r = await fetch(`${API}/email-marketing/${saved.id}/schedule`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', ...authHeaders() },
                    body: JSON.stringify({ scheduledAt: new Date(form.scheduledAt).toISOString() }),
                });
                if (!r.ok) { const d = await r.json(); throw new Error(d.error || 'No se pudo programar'); }
                toast.success('Campaña programada');
            } else if (editing && editing.status === 'scheduled' && !form.scheduleEnabled) {
                await fetch(`${API}/email-marketing/${saved.id}/unschedule`, { method: 'POST', headers: authHeaders() });
                toast.success('Programación cancelada · campaña en borrador');
            } else {
                toast.success(editing ? 'Campaña actualizada' : 'Campaña creada');
            }
            setIsModalOpen(false);
            fetchCampaigns();
            fetchStats();
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSend = async (c: Campaign) => {
        const confirmMsg = c.abEnabled
            ? `¿Iniciar la prueba A/B de "${c.name}" ahora? Se enviará la muestra a las variantes A y B; el ganador se enviará al resto automáticamente.`
            : `¿Enviar la campaña "${c.name}" ahora? Esta acción no se puede deshacer.`;
        if (!window.confirm(confirmMsg)) return;
        setSendingId(c.id);
        try {
            const res = await fetch(`${API}/email-marketing/${c.id}/send`, { method: 'POST', headers: authHeaders() });
            const d = await res.json();
            if (res.status === 409 && String(d.code || '').startsWith('PROVIDER_')) {
                toast.error(d.error || 'Configura el proveedor de correo del sitio para poder enviar.');
                fetchSending();
                setTab('provider');
                return;
            }
            if (!res.ok) throw new Error(d.error || 'No se pudo enviar la campaña');
            if (d.paused) {
                toast.error(`El envío se detuvo: ${d.deferred || 'el proveedor rechazó el envío'}. Lo pendiente se conserva.`);
                fetchSending();
            } else if (d.queued > 0) {
                toast.success(`Envío en curso: ${d.sent} enviado(s) y ${d.queued} en cola${d.failed ? `, ${d.failed} fallido(s)` : ''}. Continúa en segundo plano.${d.deferred ? ` ${d.deferred}` : ''}`);
            } else if (d.phase === 'testing') {
                toast.success(`Prueba A/B iniciada: ${d.aSent} variante A + ${d.bSent} variante B. El ganador se enviará al resto (${d.remainder}) al vencer la ventana.`);
            } else {
                const skippedTxt = d.skipped ? ` · ${d.skipped} pospuestos (límite por envío)` : '';
                toast.success(`Enviada: ${d.sent} correo(s)${d.failed ? `, ${d.failed} fallido(s)` : ''}${skippedTxt}`);
            }
            fetchCampaigns();
            fetchStats();
        } catch (err: any) {
            toast.error(err.message);
            fetchCampaigns();
        } finally {
            setSendingId(null);
        }
    };

    const handleCancel = async (c: Campaign) => {
        if (!window.confirm(`¿Cancelar lo que falta por enviar de "${c.name}"? Lo ya enviado no se puede deshacer.`)) return;
        try {
            const res = await fetch(`${API}/email-marketing/${c.id}/cancel`, { method: 'POST', headers: authHeaders() });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error || 'No se pudo cancelar el envío');
            toast.success(`Envío cancelado: ${d.cancelled} pendiente(s) no saldrán · ${d.sent} ya enviado(s)`);
            fetchCampaigns();
            fetchStats();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    const handleDelete = async (c: Campaign) => {
        if (!window.confirm(`¿Eliminar la campaña "${c.name}"?`)) return;
        try {
            const res = await fetch(`${API}/email-marketing/${c.id}`, { method: 'DELETE', headers: authHeaders() });
            if (!res.ok) throw new Error('No se pudo eliminar');
            toast.success('Campaña eliminada');
            fetchCampaigns();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    return (
        <AdminLayout>
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h1 className="text-2xl font-black text-rotary-blue flex items-center gap-2">
                        <Megaphone className="w-6 h-6" /> Marketing por Correo Electrónico
                    </h1>
                    <p className="text-gray-500 text-sm">Crea y envía campañas de correo a tus contactos.</p>
                </div>
                {tab === 'campaigns' && (
                    <button
                        onClick={() => openModal()}
                        className="flex items-center gap-2 bg-rotary-blue text-white px-4 py-2 rounded-lg hover:bg-sky-800 transition-all shadow-lg shadow-sky-100 font-bold"
                    >
                        <Plus className="w-4 h-4" /> Nueva Campaña
                    </button>
                )}
            </div>

            {/* Pestañas */}
            <div className="flex gap-2 mb-6 border-b border-gray-100 overflow-x-auto overflow-y-hidden">
                <button
                    onClick={() => setTab('dashboard')}
                    className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px transition-colors flex items-center gap-2 ${tab === 'dashboard' ? 'border-rotary-blue text-rotary-blue' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                >
                    <LayoutDashboard className="w-4 h-4" /> Panel
                </button>
                <button
                    onClick={() => setTab('campaigns')}
                    className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px transition-colors flex items-center gap-2 ${tab === 'campaigns' ? 'border-rotary-blue text-rotary-blue' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                >
                    <Mail className="w-4 h-4" /> Campañas
                </button>
                <button
                    onClick={() => setTab('contacts')}
                    className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px transition-colors flex items-center gap-2 ${tab === 'contacts' ? 'border-rotary-blue text-rotary-blue' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                    title="Contactos y listados de este sitio"
                >
                    <Users className="w-4 h-4" /> Contactos
                </button>
                <button
                    onClick={() => setTab('automations')}
                    className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px transition-colors flex items-center gap-2 ${tab === 'automations' ? 'border-rotary-blue text-rotary-blue' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                >
                    <Workflow className="w-4 h-4" /> Automatizaciones
                </button>
                <button
                    onClick={() => setTab('templates')}
                    className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px transition-colors flex items-center gap-2 ${tab === 'templates' ? 'border-rotary-blue text-rotary-blue' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                    title="Biblioteca central de plantillas (la misma que Campañas de Contenido)"
                >
                    <FileText className="w-4 h-4" /> Plantillas
                </button>
                <button
                    onClick={() => setTab('calendar')}
                    className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px transition-colors flex items-center gap-2 ${tab === 'calendar' ? 'border-rotary-blue text-rotary-blue' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                    title="Calendario global de marketing: todas las campañas en curso"
                >
                    <CalendarDays className="w-4 h-4" /> Calendario
                </button>
                {(
                    <button
                        onClick={() => setTab('provider')}
                        className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px transition-colors flex items-center gap-2 ${tab === 'provider' ? 'border-rotary-blue text-rotary-blue' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                    >
                        <Server className="w-4 h-4" /> Proveedor
                    </button>
                )}
            </div>

            {/* v4.1442 — estado inicial: el sitio aún no puede enviar. */}
            {sending && !sending.canSend && tab !== 'provider' && (
                <div className="mb-6 bg-white border border-sky-100 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
                    <div className="flex items-start gap-3 max-w-3xl">
                        <div className="w-10 h-10 rounded-xl bg-sky-50 text-rotary-blue flex items-center justify-center flex-shrink-0"><PlugZap className="w-5 h-5" /></div>
                        <div>
                            <p className="font-black text-gray-800">
                                {sending.code === 'PROVIDER_NOT_CONFIGURED' ? 'Activa el marketing por correo electrónico de tu organización' : 'Tu proveedor de correo necesita atención'}
                            </p>
                            <p className="text-sm text-gray-500 mt-0.5">
                                {sending.code === 'PROVIDER_NOT_CONFIGURED'
                                    ? 'Configura tu proveedor de correo electrónico y comienza a crear campañas, conectar con tu comunidad y gestionar tus comunicaciones desde Club Platform.'
                                    : sending.reason}
                            </p>
                            <p className="text-xs text-gray-400 mt-1">Mientras tanto puedes preparar campañas, plantillas y automatizaciones; se enviarán cuando el proveedor esté conectado.</p>
                        </div>
                    </div>
                    <button onClick={() => setTab('provider')} className="flex items-center gap-2 bg-rotary-blue text-white px-4 py-2 rounded-lg hover:bg-sky-800 font-bold text-sm">
                        <Server className="w-4 h-4" /> Configurar proveedor
                    </button>
                </div>
            )}

            {/* El sistema central conserva SU configuración; cada sitio tiene la suya. */}
            {tab === 'dashboard' && <EmailDashboard />}

            {tab === 'provider' && (sending?.isCentral && isSuperAdmin
                ? <><ProviderSettings /><SitesProviderOverview /></>
                : <SiteProviderSettings onChange={setSending} />)}

            {tab === 'contacts' && (
                <ContactsTab lists={lists} listsLoading={listsLoading} reloadLists={fetchLists} onChanged={() => { fetchStats(); fetchTags(); }}
                    onSend={(ids) => { setTab('campaigns'); openModal(undefined, ids); }} />
            )}

            {tab === 'automations' && <Automations />}

            {tab === 'templates' && <TemplatesTab initialTemplateId={searchParams.get('plantilla')} siteOnly />}

            {tab === 'calendar' && (
                <>
                    {/* v4.1442 — las campañas de correo programadas de ESTE sitio. */}
                    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-6">
                        <h3 className="font-black text-gray-800 flex items-center gap-2 mb-3"><Clock className="w-5 h-5 text-rotary-blue" /> Campañas de correo programadas</h3>
                        {campaigns.filter((c) => c.status === 'scheduled' && c.scheduledAt).length === 0 ? (
                            <p className="text-sm text-gray-400">No hay campañas de correo programadas en este sitio.</p>
                        ) : (
                            <ul className="divide-y divide-gray-100">
                                {campaigns
                                    .filter((c) => c.status === 'scheduled' && c.scheduledAt)
                                    .sort((a, b) => new Date(a.scheduledAt as string).getTime() - new Date(b.scheduledAt as string).getTime())
                                    .map((c) => (
                                        <li key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                                            <span className="font-medium text-gray-800">{c.name}</span>
                                            <span className="text-violet-600 font-bold text-xs">
                                                {new Date(c.scheduledAt as string).toLocaleString('es-CO', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })}
                                            </span>
                                        </li>
                                    ))}
                            </ul>
                        )}
                        {sending && !sending.canSend && <p className="text-xs text-amber-700 mt-3">Las campañas programadas quedarán en espera hasta que el proveedor de correo del sitio esté conectado.</p>}
                    </div>
                    <GlobalCalendar />
                </>
            )}

            {tab === 'campaigns' && <>

            {/* Dashboard de métricas */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
                {[
                    { label: 'Campañas', value: stats?.campaigns ?? 0, icon: Megaphone, color: 'text-rotary-blue bg-sky-50' },
                    { label: 'Enviados', value: stats?.emailsSent ?? 0, icon: MailCheck, color: 'text-emerald-600 bg-emerald-50' },
                    { label: 'Aperturas', value: stats?.opens ?? 0, icon: Eye, color: 'text-indigo-600 bg-indigo-50' },
                    { label: 'Clics', value: stats?.clicks ?? 0, icon: MousePointerClick, color: 'text-amber-600 bg-amber-50' },
                    { label: 'Contactos', value: stats?.contacts ?? 0, icon: Users, color: 'text-purple-600 bg-purple-50' },
                    { label: 'Etiquetas', value: stats?.tags ?? 0, icon: Tag, color: 'text-rose-600 bg-rose-50' },
                ].map((m) => (
                    <div key={m.label} className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center mb-2 ${m.color}`}>
                            <m.icon className="w-4 h-4" />
                        </div>
                        <p className="text-2xl font-black text-gray-800">{m.value.toLocaleString()}</p>
                        <p className="text-[10px] text-gray-400 uppercase font-bold tracking-wider">{m.label}</p>
                    </div>
                ))}
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                <table className="w-full text-left">
                    <thead className="bg-gray-50 border-b border-gray-100">
                        <tr>
                            <th className="px-6 py-4 text-xs font-semibold text-gray-400 uppercase tracking-wider">Campaña</th>
                            <th className="px-6 py-4 text-xs font-semibold text-gray-400 uppercase tracking-wider">Audiencia</th>
                            <th className="px-6 py-4 text-xs font-semibold text-gray-400 uppercase tracking-wider">Resultados</th>
                            <th className="px-6 py-4 text-xs font-semibold text-gray-400 uppercase tracking-wider">Estado</th>
                            <th className="px-6 py-4 text-xs font-semibold text-gray-400 uppercase tracking-wider text-right">Acciones</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {campaigns.map((c) => {
                            const meta = STATUS_META[c.status];
                            const campaignListIds = (c.listIds && c.listIds.length ? c.listIds : (c.listId ? [c.listId] : []));
                            const listName = c.audience === 'list'
                                ? (campaignListIds.length > 1
                                    ? `${campaignListIds.length} listados`
                                    : (lists.find(l => l.id === campaignListIds[0])?.name || 'Listado'))
                                : c.audience === 'tag'
                                    ? `Etiqueta: ${c.segmentTag || '—'}`
                                    : c.audience === 'institutional'
                                        ? `Institucional: ${institutionalSegments.find(s => s.key === c.institutionalSegment)?.label || c.institutionalSegment || '—'}`
                                        : c.audience === 'notification'
                                            ? `Notificación de documentación · ${c.totalRecipients || 0} responsable(s)`
                                            : 'Todos los contactos';
                            // v4.1466: el registro de una notificación de documentación no se borra.
                            const isRecord = c.audience === 'notification';
                            return (
                                <tr key={c.id} className="hover:bg-gray-50 transition-colors">
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-3">
                                            <div className="w-8 h-8 rounded bg-sky-100 text-rotary-blue flex items-center justify-center">
                                                <Mail className="w-4 h-4" />
                                            </div>
                                            <div>
                                                <p className="font-medium text-gray-800">{c.name}</p>
                                                <p className="text-xs text-gray-400 truncate max-w-xs">{c.subject}</p>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 text-sm text-gray-500">
                                        <div className="flex items-center gap-1"><Users className="w-3 h-3" /> {listName}</div>
                                        {c.status === 'scheduled' && c.scheduledAt && (
                                            <div className="flex items-center gap-1 text-[11px] text-violet-600 font-medium mt-1">
                                                <Clock className="w-3 h-3" /> {new Date(c.scheduledAt).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                                            </div>
                                        )}
                                        {c.abEnabled && (
                                            <div className="flex items-center gap-1 text-[11px] text-fuchsia-600 font-bold mt-1">
                                                <FlaskConical className="w-3 h-3" /> {c.abPhase === 'testing' ? 'A/B en prueba' : c.abWinner ? `A/B · ganó ${c.abWinner}` : 'A/B'}
                                            </div>
                                        )}
                                    </td>
                                    <td className="px-6 py-4 text-sm">
                                        {c.status === 'sent' || c.status === 'failed' || c.status === 'sending' ? (
                                            <div className="flex gap-4">
                                                <div className="text-center"><p className="text-[10px] text-gray-400 uppercase">Enviados</p><p className="font-bold text-emerald-600">{c.sentCount}</p></div>
                                                <div className="text-center"><p className="text-[10px] text-gray-400 uppercase">Fallidos</p><p className="font-bold text-rose-500">{c.failedCount}</p></div>
                                                {c.status === 'sending' && c.abPhase !== 'testing' && (
                                                    <div className="text-center"><p className="text-[10px] text-gray-400 uppercase">En cola</p><p className="font-bold text-amber-600">{Math.max(0, (c.totalRecipients || 0) - c.sentCount - c.failedCount)}</p></div>
                                                )}
                                            </div>
                                        ) : <span className="text-gray-300 text-xs">—</span>}
                                    </td>
                                    <td className="px-6 py-4">
                                        <span className={`px-2 py-1 rounded-full text-[10px] font-bold uppercase inline-flex items-center gap-1 ${meta.cls}`}>
                                            {meta.icon} {meta.label}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 text-right">
                                        <div className="flex justify-end gap-2">
                                            {['sent', 'failed', 'sending'].includes(c.status) && (
                                                <button
                                                    onClick={() => setPeople({ id: c.id, name: c.name, filter: 'all' })}
                                                    className="p-2 text-gray-400 hover:text-rotary-blue transition-colors"
                                                    title="Ver destinatarios: quién lo recibió, lo abrió e hizo clic"
                                                >
                                                    <Users className="w-4 h-4" />
                                                </button>
                                            )}
                                            {(c.status === 'sent' || c.status === 'failed') && (
                                                <button
                                                    onClick={() => openReport(c)}
                                                    className="p-2 text-gray-400 hover:text-indigo-600 transition-colors"
                                                    title="Ver reporte"
                                                >
                                                    <BarChart3 className="w-4 h-4" />
                                                </button>
                                            )}
                                            {(c.status === 'sent' || c.status === 'failed') && (
                                                <button
                                                    onClick={() => setAnalyticsId(c.id)}
                                                    className="p-2 text-gray-400 hover:text-rotary-blue transition-colors"
                                                    title="Analítica avanzada + informe PDF"
                                                >
                                                    <Activity className="w-4 h-4" />
                                                </button>
                                            )}
                                            {c.status === 'sending' && c.abPhase !== 'testing' && (
                                                <button onClick={() => handleCancel(c)} className="p-2 text-gray-400 hover:text-rose-600 transition-colors" title="Cancelar lo que falta por enviar">
                                                    <Ban className="w-4 h-4" />
                                                </button>
                                            )}
                                            {(c.status === 'draft' || c.status === 'scheduled' || c.status === 'failed') && (
                                                <button
                                                    onClick={() => handleSend(c)}
                                                    disabled={sendingId === c.id}
                                                    className="p-2 text-gray-400 hover:text-emerald-600 transition-colors disabled:opacity-40"
                                                    title={sending && !sending.canSend ? 'Configura el proveedor de correo del sitio para enviar' : 'Enviar ahora'}
                                                >
                                                    {sendingId === c.id ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                                                </button>
                                            )}
                                            {(c.status === 'draft' || c.status === 'scheduled' || c.status === 'failed') && (
                                                <button onClick={() => openModal(c)} className="p-2 text-gray-400 hover:text-rotary-blue transition-colors" title="Editar / Programar">
                                                    <Edit2 className="w-4 h-4" />
                                                </button>
                                            )}
                                            {!isRecord && (
                                                <button onClick={() => handleDelete(c)} className="p-2 text-gray-400 hover:text-red-500 transition-colors" title="Eliminar">
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {campaigns.length === 0 && !loading && (
                    <div className="p-12 text-center text-gray-400">
                        Aún no hay campañas. Crea la primera con "Nueva Campaña".
                    </div>
                )}
                {loading && <div className="p-12 text-center text-gray-400">Cargando…</div>}
            </div>

            </>}

            {/* Modal Crear / Editar */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <h2 className="text-lg font-bold text-gray-800">{editing ? 'Editar Campaña' : 'Nueva Campaña'}</h2>
                            <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-gray-600"><X className="w-6 h-6" /></button>
                        </div>

                        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto flex-1 space-y-5">
                            <div>
                                <label className="block text-sm font-bold text-gray-700 mb-1">Nombre interno</label>
                                <input
                                    type="text" required
                                    className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue outline-none"
                                    value={form.name}
                                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                                    placeholder="Ej: Invitación Convención 2026"
                                />
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-1">Asunto</label>
                                    <input
                                        type="text" required
                                        className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue outline-none"
                                        value={form.subject}
                                        onChange={(e) => setForm({ ...form, subject: e.target.value })}
                                        placeholder="Asunto del correo"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-1">Nombre del remitente (opcional)</label>
                                    <input
                                        type="text"
                                        className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue outline-none"
                                        value={form.fromName}
                                        onChange={(e) => setForm({ ...form, fromName: e.target.value })}
                                        placeholder="Ej: Comité Organizador"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-sm font-bold text-gray-700 mb-1">Preheader (texto de vista previa, opcional)</label>
                                <input
                                    type="text"
                                    className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue outline-none"
                                    value={form.preheader}
                                    onChange={(e) => setForm({ ...form, preheader: e.target.value })}
                                    placeholder="Frase corta que se ve junto al asunto en la bandeja"
                                />
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-1">Audiencia</label>
                                    <select
                                        className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue outline-none bg-white"
                                        value={form.audience}
                                        onChange={(e) => setForm({ ...form, audience: e.target.value as 'all' | 'list' | 'tag' | 'institutional' })}
                                    >
                                        <option value="all">{`Todos los contactos ${siteName ? `de ${siteName}` : 'de este sitio'}${allCount != null ? ` (${allCount.toLocaleString('es-CO')})` : ''}`}</option>
                                        <option value="list">{`Uno o varios listados${lists.length ? ` (${lists.length})` : ''}`}</option>
                                        <option value="tag">Por etiqueta</option>
                                        <option value="institutional">Segmento institucional (Directorio)</option>
                                    </select>
                                </div>
                                {form.audience === 'tag' && (
                                    <div>
                                        <label className="block text-sm font-bold text-gray-700 mb-1">Etiqueta</label>
                                        <select
                                            className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue outline-none bg-white"
                                            value={form.segmentTag}
                                            onChange={(e) => setForm({ ...form, segmentTag: e.target.value })}
                                        >
                                            <option value="">— Seleccionar etiqueta —</option>
                                            {tags.map(t => (
                                                <option key={t} value={t}>{t}</option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                            </div>

                            {form.audience === 'institutional' && (
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-1">Segmento institucional</label>
                                    <select
                                        className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue outline-none bg-white"
                                        value={form.institutionalSegment}
                                        onChange={(e) => setForm({ ...form, institutionalSegment: e.target.value })}
                                    >
                                        <option value="">— Seleccionar segmento —</option>
                                        {institutionalSegments.map((segment) => (
                                            <option key={segment.key} value={segment.key}>{segment.label}</option>
                                        ))}
                                    </select>
                                    <p className="text-[11px] text-gray-400 mt-1">
                                        Se recalcula al enviar: club confirmado, cargo, distrito, estado Club Platform o completitud del Directorio. No se guarda una lista fija de contactos.
                                    </p>
                                </div>
                            )}

                            {form.audience === 'list' && (
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-1">Listados</label>
                                    <div className="border border-gray-200 rounded-lg max-h-52 overflow-y-auto divide-y divide-gray-50">
                                        {lists.length === 0 && (
                                            <div className="p-3 text-sm text-gray-400">Aún no hay listados. Créalos en la pestaña <strong>Contactos</strong>.</div>
                                        )}
                                        {lists.map((l) => {
                                            const checked = form.listIds.includes(l.id);
                                            return (
                                                <label key={l.id} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        className="w-4 h-4 rounded border-gray-300 text-rotary-blue focus:ring-rotary-blue"
                                                        checked={checked}
                                                        onChange={(e) => setForm({ ...form, listIds: e.target.checked ? [...form.listIds, l.id] : form.listIds.filter((x) => x !== l.id) })}
                                                    />
                                                    <span className="flex-1 text-sm text-gray-700">{l.name}</span>
                                                    {l.isLinked && <span className="text-[10px] font-bold text-violet-600 bg-violet-50 px-1.5 py-0.5 rounded">compartido</span>}
                                                    <span className="text-xs text-gray-400">{l.subscribed.toLocaleString('es-CO')} de {l.total.toLocaleString('es-CO')}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                    <p className="text-[11px] text-gray-400 mt-1">Suscritos de cada listado. Quien esté en varios recibe un solo correo.</p>
                                </div>
                            )}

                            <div className="bg-sky-50 border border-sky-100 rounded-lg px-4 py-2 text-sm text-sky-800">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <Users className="w-4 h-4 shrink-0" />
                                    <span className="flex-1 min-w-[200px]">
                                        {audienceCount == null
                                            ? 'Calculando audiencia…'
                                            : <>Se enviará a <strong>{audienceCount.toLocaleString('es-CO')}</strong> contacto(s){siteName && <> de <strong>{siteName}</strong></>} con correo válido (se excluyen bajas).</>}
                                    </span>
                                    {recipients.length > 0 && (
                                        <button type="button" aria-expanded={showRecipients} onClick={() => setShowRecipients(!showRecipients)} className="font-bold text-rotary-blue hover:underline">
                                            {showRecipients ? 'Ocultar' : 'Ver quiénes'}
                                        </button>
                                    )}
                                </div>
                                {showRecipients && recipients.length > 0 && (
                                    <>
                                        <ul className="mt-2 bg-white border border-sky-100 rounded-lg max-h-52 overflow-y-auto divide-y divide-gray-50">
                                            {recipients.map((p) => (
                                                <li key={p.email} className="px-3 py-1.5 flex flex-wrap gap-x-3 text-gray-700">
                                                    <span className="flex-1 min-w-[140px]">{p.name || 'Sin nombre'}</span>
                                                    <span className="text-gray-500 break-all">{p.email}</span>
                                                </li>
                                            ))}
                                        </ul>
                                        {audienceCount != null && audienceCount > recipients.length && (
                                            <p className="text-xs mt-1">Se muestran los primeros {recipients.length}. La lista completa está en la pestaña Contactos.</p>
                                        )}
                                    </>
                                )}
                            </div>

                            <div className="bg-violet-50/50 border border-violet-100 rounded-lg p-3">
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        className="w-4 h-4 text-violet-600 rounded border-gray-300 focus:ring-violet-500"
                                        checked={form.scheduleEnabled}
                                        onChange={(e) => setForm({ ...form, scheduleEnabled: e.target.checked })}
                                    />
                                    <span className="text-sm font-bold text-violet-800 flex items-center gap-1.5"><Clock className="w-4 h-4" /> Programar envío</span>
                                </label>
                                {form.scheduleEnabled && (
                                    <div className="mt-3">
                                        <label className="block text-[11px] font-bold text-gray-500 mb-1 uppercase tracking-wider">Fecha y hora</label>
                                        <input
                                            type="datetime-local"
                                            className="w-full px-3 py-2 border border-violet-200 rounded-lg focus:ring-2 focus:ring-violet-500 outline-none bg-white text-sm"
                                            value={form.scheduledAt}
                                            min={toLocalInput(new Date(Date.now() + 5 * 60000).toISOString())}
                                            onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
                                        />
                                        <p className="text-[10px] text-gray-400 mt-1">El sistema enviará la campaña automáticamente a la hora indicada (revisión cada 5 minutos).</p>
                                    </div>
                                )}
                            </div>

                            <div className="bg-fuchsia-50/40 border border-fuchsia-100 rounded-lg p-3">
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        className="w-4 h-4 text-fuchsia-600 rounded border-gray-300 focus:ring-fuchsia-500"
                                        checked={form.abEnabled}
                                        onChange={(e) => setForm({ ...form, abEnabled: e.target.checked })}
                                    />
                                    <span className="text-sm font-bold text-fuchsia-800 flex items-center gap-1.5"><FlaskConical className="w-4 h-4" /> Prueba A/B</span>
                                </label>
                                {form.abEnabled && (
                                    <div className="mt-3 space-y-3">
                                        <p className="text-[11px] text-gray-500">
                                            Se envía una muestra dividida: <strong>A</strong> usa el asunto/contenido actual y <strong>B</strong> la variante de abajo. Al vencer la ventana, la variante con mejor <strong>{form.abMetric === 'clicks' ? 'tasa de clic' : 'tasa de apertura'}</strong> se envía automáticamente al resto de la audiencia.
                                        </p>
                                        <div>
                                            <label className="block text-[11px] font-bold text-gray-500 mb-1 uppercase tracking-wider">Asunto · variante B</label>
                                            <input
                                                type="text"
                                                className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-fuchsia-500 outline-none text-sm"
                                                value={form.variantSubject}
                                                onChange={(e) => setForm({ ...form, variantSubject: e.target.value })}
                                                placeholder="Un asunto alternativo para comparar"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-bold text-gray-500 mb-1 uppercase tracking-wider">Preheader · variante B (opcional)</label>
                                            <input
                                                type="text"
                                                className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-fuchsia-500 outline-none text-sm"
                                                value={form.variantPreheader}
                                                onChange={(e) => setForm({ ...form, variantPreheader: e.target.value })}
                                            />
                                        </div>
                                        <details>
                                            <summary className="text-[11px] font-bold text-fuchsia-700 cursor-pointer">Contenido HTML · variante B (opcional — si se deja vacío usa el mismo de A)</summary>
                                            <textarea
                                                rows={5}
                                                className="mt-2 w-full px-3 py-2 font-mono text-xs border border-gray-200 rounded-lg focus:ring-2 focus:ring-fuchsia-500 outline-none resize-y"
                                                value={form.variantContent}
                                                onChange={(e) => setForm({ ...form, variantContent: e.target.value })}
                                                placeholder="<h2>Versión alternativa…</h2>"
                                            />
                                        </details>
                                        <div className="grid grid-cols-3 gap-3">
                                            <div>
                                                <label className="block text-[11px] font-bold text-gray-500 mb-1 uppercase tracking-wider">Muestra: {form.abSamplePct}%</label>
                                                <input type="range" min={10} max={50} step={5} value={form.abSamplePct} onChange={(e) => setForm({ ...form, abSamplePct: Number(e.target.value) })} className="w-full accent-fuchsia-600" />
                                            </div>
                                            <div>
                                                <label className="block text-[11px] font-bold text-gray-500 mb-1 uppercase tracking-wider">Ventana (horas)</label>
                                                <input type="number" min={1} max={72} value={form.abWindowHours} onChange={(e) => setForm({ ...form, abWindowHours: Number(e.target.value) })} className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-fuchsia-500 outline-none text-sm" />
                                            </div>
                                            <div>
                                                <label className="block text-[11px] font-bold text-gray-500 mb-1 uppercase tracking-wider">Métrica</label>
                                                <select value={form.abMetric} onChange={(e) => setForm({ ...form, abMetric: e.target.value as 'opens' | 'clicks' })} className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-fuchsia-500 outline-none bg-white text-sm">
                                                    <option value="opens">Aperturas</option>
                                                    <option value="clicks">Clics</option>
                                                </select>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-wrap items-end gap-2 bg-gray-50 border border-gray-100 rounded-lg p-3">
                                <div className="flex-1 min-w-[180px]">
                                    <label className="block text-[11px] font-bold text-gray-500 mb-1 uppercase tracking-wider flex items-center gap-1">
                                        <FileText className="w-3 h-3" /> Plantillas
                                    </label>
                                    <select
                                        className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue outline-none bg-white text-sm"
                                        aria-label="Plantilla de la campaña"
                                        value={templateRef?.id || ''}
                                        disabled={templateLoading}
                                        onChange={(e) => { if (e.target.value) loadTemplate(e.target.value); else setTemplateRef(null); }}
                                    >
                                        <option value="">{templateRef ? '— Sin plantilla (conserva el contenido) —' : '— Cargar plantilla —'}</option>
                                        {templateRef && !templates.some(t => t.id === templateRef.id) && (
                                            <option value={templateRef.id}>{templateRef.name || 'Plantilla cargada'}</option>
                                        )}
                                        {templates.map(t => (
                                            <option key={t.id} value={t.id}>{t.name}{t.version ? ` (v${t.version})` : ''}</option>
                                        ))}
                                    </select>
                                </div>
                                <button
                                    type="button"
                                    onClick={saveAsTemplate}
                                    className="flex items-center gap-1.5 px-3 py-2 text-sm font-bold text-rotary-blue bg-white border border-blue-200 rounded-lg hover:bg-sky-50 transition-all"
                                    title="Guardar el contenido actual como plantilla reutilizable en la biblioteca central"
                                >
                                    <Save className="w-4 h-4" /> Guardar como plantilla
                                </button>
                                {templateRef && (
                                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2.5 py-1">
                                        Cargada la v{templateRef.version} · se envía esta copia
                                    </span>
                                )}
                                {newerVersion && templateRef && (
                                    <button type="button" onClick={() => loadTemplate(templateRef.id)} disabled={templateLoading} className="text-xs font-bold text-rotary-blue hover:underline py-1">
                                        Cargar la v{newerVersion}, más reciente
                                    </button>
                                )}
                            </div>

                            <div>
                                <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                                    <label className="block text-sm font-bold text-gray-700">Contenido del correo</label>
                                    <div className="flex items-center gap-2">
                                        <button type="button" onClick={() => setAiOpen(true)} className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg text-white bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-700 hover:to-fuchsia-700 shadow-sm">
                                            <Sparkles className="w-3.5 h-3.5" /> Asistente IA
                                        </button>
                                        <div className="inline-flex bg-gray-100 rounded-lg p-1 gap-1">
                                            <button type="button" onClick={() => switchMode('visual')} className={`flex items-center gap-1 px-3 py-1 text-xs font-bold rounded-md transition-all ${contentMode === 'visual' ? 'bg-white text-rotary-blue shadow-sm' : 'text-gray-500'}`}>
                                                <Megaphone className="w-3.5 h-3.5" /> Editor visual
                                            </button>
                                            <button type="button" onClick={() => switchMode('html')} className={`flex items-center gap-1 px-3 py-1 text-xs font-bold rounded-md transition-all ${contentMode === 'html' ? 'bg-white text-rotary-blue shadow-sm' : 'text-gray-500'}`}>
                                                <Code className="w-3.5 h-3.5" /> HTML
                                            </button>
                                        </div>
                                    </div>
                                </div>
                                {contentMode === 'visual' && builderDesign ? (
                                    <EmailBuilder key={templateRef ? `${templateRef.id}:${templateRef.version}` : 'propio'} startInPreview={!!templateRef} design={builderDesign} onChange={handleDesignChange} />
                                ) : (
                                    <>
                                        <div className="flex items-center justify-end mb-1">
                                            <button type="button" onClick={() => setPreview(!preview)} className="flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-800">
                                                {preview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                                {preview ? 'Editar' : 'Vista previa'}
                                            </button>
                                        </div>
                                        {preview ? (
                                            <div className="min-h-[200px] border border-gray-200 rounded-lg p-4 prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: form.content || '<p class="text-gray-400">Sin contenido…</p>' }} />
                                        ) : (
                                            <textarea
                                                rows={10}
                                                className="w-full px-4 py-3 font-mono text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue outline-none resize-y"
                                                value={form.content}
                                                onChange={(e) => setForm({ ...form, content: e.target.value })}
                                            />
                                        )}
                                    </>
                                )}
                                <p className="text-[10px] text-gray-400 mt-1 flex items-center gap-1">
                                    <Code className="w-3 h-3" /> Se añade automáticamente un pie con enlace para cancelar suscripción.
                                </p>
                            </div>

                            <div className="flex flex-wrap justify-between items-center gap-3 border-t border-gray-100 pt-4">
                                <button
                                    type="button"
                                    onClick={handleTestSend}
                                    disabled={sendingTest}
                                    className="flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-rotary-blue bg-sky-50 border border-blue-100 rounded-full hover:bg-sky-100 transition-all disabled:opacity-50"
                                    title="Enviar un correo de prueba a una dirección"
                                >
                                    {sendingTest ? <RefreshCw className="w-4 h-4 animate-spin" /> : <MailCheck className="w-4 h-4" />} Enviar prueba
                                </button>
                                <div className="flex gap-3">
                                    <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-2 text-gray-500 font-bold hover:text-gray-700">Cancelar</button>
                                    <button type="submit" disabled={isSubmitting} className="bg-rotary-blue text-white px-8 py-2 rounded-full font-bold hover:bg-sky-800 transition-all disabled:opacity-50">
                                        {isSubmitting ? 'Guardando…' : (form.scheduleEnabled ? 'Programar Envío' : (editing ? 'Guardar Cambios' : 'Crear Campaña'))}
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal de Reporte */}
            {(report || reportLoading) && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[92vh]">
                        <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <div className="flex items-center gap-2">
                                <BarChart3 className="w-5 h-5 text-indigo-600" />
                                <h2 className="text-lg font-bold text-gray-800">Reporte de Campaña</h2>
                            </div>
                            <button onClick={() => setReport(null)} className="text-gray-400 hover:text-gray-600"><X className="w-6 h-6" /></button>
                        </div>
                        <div className="p-6 overflow-y-auto">
                            {reportLoading || !report ? (
                                <div className="py-10 text-center text-gray-400">Cargando reporte…</div>
                            ) : (
                                <>
                                    <p className="font-bold text-gray-800">{report.campaign.name}</p>
                                    <p className="text-sm text-gray-400 mb-5">{report.campaign.subject}</p>
                                    <div className="grid grid-cols-2 gap-3">
                                        <button type="button" onClick={() => showPeople('all')} className="p-4 rounded-xl bg-emerald-50 text-center hover:ring-2 hover:ring-emerald-200">
                                            <span className="block text-2xl font-black text-emerald-700">{report.sent}</span>
                                            <span className="block text-[10px] uppercase font-bold text-emerald-600 tracking-wider">Enviados</span>
                                        </button>
                                        <button type="button" onClick={() => showPeople('failed')} className="p-4 rounded-xl bg-rose-50 text-center hover:ring-2 hover:ring-rose-200">
                                            <span className="block text-2xl font-black text-rose-600">{report.failed}</span>
                                            <span className="block text-[10px] uppercase font-bold text-rose-500 tracking-wider">Fallidos</span>
                                        </button>
                                        <button type="button" onClick={() => showPeople('opened')} className="p-4 rounded-xl bg-indigo-50 text-center hover:ring-2 hover:ring-indigo-200">
                                            <span className="block text-2xl font-black text-indigo-700">{unmeasured ? 'Sin medir' : <>{report.uniqueOpens} <span className="text-sm font-bold text-indigo-400">({report.openRate}%)</span></>}</span>
                                            <span className="block text-[10px] uppercase font-bold text-indigo-600 tracking-wider">Aperturas únicas</span>
                                        </button>
                                        <button type="button" onClick={() => showPeople('clicked')} className="p-4 rounded-xl bg-amber-50 text-center hover:ring-2 hover:ring-amber-200">
                                            <span className="block text-2xl font-black text-amber-700">{unmeasured ? 'Sin medir' : <>{report.uniqueClicks} <span className="text-sm font-bold text-amber-400">({report.clickRate}%)</span></>}</span>
                                            <span className="block text-[10px] uppercase font-bold text-amber-600 tracking-wider">Clics únicos</span>
                                        </button>
                                    </div>
                                    {unmeasured ? (
                                        <p className="text-sm text-gray-600 mt-4">Este envío salió sin seguimiento de aperturas ni clics, así que no se sabe cuántas personas lo abrieron. Abajo está lo que el proveedor informó de cada correo.</p>
                                    ) : (
                                        <p className="text-[11px] text-gray-400 mt-4 text-center">
                                            Total de aperturas: {report.totalOpens} · Total de clics: {report.totalClicks}
                                        </p>
                                    )}
                                    <button type="button" onClick={() => showPeople('all')} className="mt-4 w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-rotary-blue text-white text-sm font-bold hover:bg-sky-800">
                                        <Users className="w-4 h-4" /> Ver destinatarios y su actividad
                                    </button>
                                    {report.notification && <NotificationDelivery key={report.campaign.id} campaignId={report.campaign.id} initial={report.notification} />}

                                    {report.ab && (
                                        <div className="mt-5 border-t border-gray-100 pt-4">
                                            <div className="flex items-center gap-2 mb-3">
                                                <FlaskConical className="w-4 h-4 text-fuchsia-600" />
                                                <p className="font-bold text-gray-800 text-sm">Prueba A/B</p>
                                                <span className="text-[11px] text-gray-400">· métrica: {report.ab.metric === 'clicks' ? 'clics' : 'aperturas'}</span>
                                                {report.ab.phase === 'testing' && <span className="text-[10px] font-bold uppercase text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full ml-auto">En prueba</span>}
                                            </div>
                                            <div className="grid grid-cols-2 gap-3">
                                                {(['A', 'B'] as const).map((k) => {
                                                    const v = report.ab!.variants[k];
                                                    const isWinner = report.ab!.winner === k;
                                                    const rate = report.ab!.metric === 'clicks' ? v.clickRate : v.openRate;
                                                    return (
                                                        <div key={k} className={`p-3 rounded-xl border ${isWinner ? 'border-emerald-300 bg-emerald-50' : 'border-gray-200 bg-gray-50'}`}>
                                                            <div className="flex items-center justify-between">
                                                                <span className="font-black text-gray-700">Variante {k}</span>
                                                                {isWinner && <span className="flex items-center gap-1 text-[10px] font-black uppercase text-emerald-700"><Trophy className="w-3 h-3" /> Ganó</span>}
                                                            </div>
                                                            <p className="text-[11px] text-gray-500 truncate mt-0.5" title={k === 'A' ? report.ab!.subjectA : report.ab!.subjectB}>{k === 'A' ? report.ab!.subjectA : report.ab!.subjectB}</p>
                                                            <p className="text-xl font-black text-gray-800 mt-1">{rate}% <span className="text-xs font-bold text-gray-400">{report.ab!.metric === 'clicks' ? 'clic' : 'apertura'}</span></p>
                                                            <p className="text-[10px] text-gray-400">{v.sent} enviados · {v.opens} aperturas · {v.clicks} clics</p>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                            {report.ab.winnerSend.sent > 0 && (
                                                <p className="text-[11px] text-gray-400 mt-3 text-center">Variante ganadora enviada al resto: {report.ab.winnerSend.sent} correo(s).</p>
                                            )}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <EmailAiAssistant
                open={aiOpen && isModalOpen}
                onClose={() => setAiOpen(false)}
                subject={form.subject}
                content={form.content}
                objectiveDefault={form.name}
                onApplySubject={(s) => setForm((f) => ({ ...f, subject: s }))}
                onApplyPreheader={(p) => setForm((f) => ({ ...f, preheader: p }))}
                onApplyHtml={applyAiHtml}
            />

            {analyticsId && <CampaignAnalytics campaignId={analyticsId} onClose={() => setAnalyticsId(null)} onPeople={(name, filter) => setPeople({ id: analyticsId, name, filter })} />}
            {people && <CampaignRecipients campaignId={people.id} campaignName={people.name} initialFilter={people.filter} unmeasured={people.unmeasured} onClose={() => setPeople(null)} onRepaired={() => { setTab('campaigns'); fetchCampaigns(); fetchStats(); }} />}
        </AdminLayout>
    );
};

export default EmailMarketing;
