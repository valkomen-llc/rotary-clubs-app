// ════════════════════════════════════════════════════════════════════════════
// «Código QR del proyecto» (v4.1405)
//
// Se abre desde el botón «QR» junto al nombre del proyecto, desde el menú «⋯»
// de la fila y desde la cabecera del expediente. Muestra el código PERMANENTE
// del proyecto, lo descarga (PNG de alta resolución, SVG vectorial, ficha
// imprimible en PDF/PNG), copia y comparte el enlace, y gobierna la
// PUBLICACIÓN de la ficha pública (publicar, actualizar, retirar, opciones).
// Generar o descargar el código NO publica nada: lo dice la pantalla.
// ════════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    BarChart3, CheckCircle2, ChevronDown, Copy, Download, ExternalLink, FileText, Globe2, Image as ImageIcon,
    Loader2, QrCode, RefreshCw, Send, Share2, ShieldAlert, X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
    getPublication, publicationRequest, logQrAction, PUBLIC_STATE_HINT, PERIODS, countryName, LANG_NAMES, DEVICE_NAMES,
    fileBase, fmtWhen, type PublicationState, type Analytics, type BulkCodes,
} from '../../../../lib/projectPublic';
import { downloadBlob } from '../../../../lib/qrRender';
import {
    qrSvgDataUrl, qrSvgString, qrPngBlob, fichaPng, fichasPdf, fichaInputOf, PRINT_FORMATS, type PrintFormat,
} from '../../../../lib/projectQrAssets';

const BLUE = '#17458F';

interface Props {
    submissionId: string;
    eventId: string | null;
    onClose: () => void;
    /** Avisa al listado que cambió el estado público (para repintar el botón). */
    onChanged?: () => void;
}

const STATE_TONE: Record<string, string> = {
    published: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    historic: 'bg-amber-50 text-amber-800 ring-amber-200',
    not_published: 'bg-slate-100 text-slate-700 ring-slate-200',
    retired: 'bg-red-50 text-red-700 ring-red-200',
};

const Tile = ({ label, value, hint }: { label: string; value: number | string; hint?: string }) => (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-1 text-xl font-bold text-slate-900">{value}</p>
        {hint && <p className="mt-0.5 text-[11px] text-slate-400">{hint}</p>}
    </div>
);

const Bars = ({ title, rows }: { title: string; rows: { label: string; n: number }[] }) => {
    const max = Math.max(1, ...rows.map(r => r.n));
    return (
        <div>
            <p className="mb-1.5 text-xs font-bold text-slate-700">{title}</p>
            {rows.length === 0 ? <p className="text-xs text-slate-400">Sin datos en el período.</p> : (
                <ul className="space-y-1">
                    {rows.map(r => (
                        <li key={r.label} className="text-xs">
                            <div className="flex justify-between gap-2"><span className="truncate text-slate-600">{r.label}</span><span className="font-semibold text-slate-800">{r.n}</span></div>
                            <div className="mt-0.5 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full" style={{ width: `${(r.n / max) * 100}%`, background: BLUE }} /></div>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

export const AnalyticsBody = ({ data }: { data: Analytics }) => (
    <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile label="Escaneos" value={data.totals.scans} hint="Accesos por el QR" />
            <Tile label="Vistas" value={data.totals.views} hint="Todas las fuentes" />
            <Tile label="Visitantes únicos" value={data.totals.uniques} />
            <Tile label="Conversiones" value={data.totals.conversions} hint={`${data.totals.contacts} contacto · ${data.totals.contributes} aporte · ${data.totals.shares} compartir`} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
            <Bars title="Origen de las visitas" rows={data.bySource.map(r => ({ label: r.label, n: r.n }))} />
            <Bars title="Idioma de la consulta" rows={data.byLang.map(r => ({ label: LANG_NAMES[r.key] || r.key, n: r.n }))} />
            <Bars title="País de procedencia" rows={data.byCountry.map(r => ({ label: countryName(r.key), n: r.n }))} />
            <Bars title="Dispositivo" rows={data.byDevice.map(r => ({ label: DEVICE_NAMES[r.key] || r.key, n: r.n }))} />
        </div>
        <p className="text-[11px] leading-relaxed text-slate-400">
            No cuentan las vistas previas del panel ni los accesos automatizados (vistas previas de WhatsApp, buscadores, robots: {data.totals.bots} en el período).
            El país sale del borde de la red cuando está disponible; no se guarda la IP. «Escaneos» son accesos a la dirección impresa en el QR.
            Los aportes atribuibles se cuentan como clics en «Contribuir»: el pago ocurre en otro sitio.
        </p>
    </div>
);

const ProjectQrModal = ({ submissionId, eventId, onClose, onChanged }: Props) => {
    const [data, setData] = useState<PublicationState | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [format, setFormat] = useState<PrintFormat>('a4');
    const [showOptions, setShowOptions] = useState(false);
    const [showStats, setShowStats] = useState(false);
    const [period, setPeriod] = useState('30d');
    const [stats, setStats] = useState<Analytics | null>(null);
    const [retiring, setRetiring] = useState(false);
    const [reason, setReason] = useState('');
    const [opts, setOpts] = useState<PublicationState['link']['options'] | null>(null);

    const load = useCallback(async () => {
        setError(null);
        try {
            const d = await getPublication(submissionId, eventId);
            setData(d);
            setOpts(d.link.options);
        } catch (e: any) { setError(e?.message || 'No se pudo cargar el código del proyecto.'); }
    }, [submissionId, eventId]);

    useEffect(() => { load(); }, [load]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    useEffect(() => {
        if (!showStats) return;
        let alive = true;
        setStats(null);
        publicationRequest<Analytics>(`/postulaciones/${encodeURIComponent(submissionId)}/publicacion/analitica?period=${period}`, eventId)
            .then(d => { if (alive) setStats(d); })
            .catch(e => { if (alive) toast.error(e?.message || 'No se pudo cargar la analítica'); });
        return () => { alive = false; };
    }, [showStats, period, submissionId, eventId]);

    const preview = useMemo(() => (data ? qrSvgDataUrl(data.link.qrUrl) : ''), [data]);
    const canShare = typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function';
    const previewUrl = data ? `${window.location.origin}/p/${encodeURIComponent(data.link.code)}?preview=1` : '';
    const base = data ? fileBase({ code: data.link.code, projectName: data.project.name }) : 'qr';

    const run = async (key: string, fn: () => Promise<void>) => {
        setBusy(key);
        try { await fn(); } catch (e: any) { toast.error(e?.message || 'No se pudo completar la acción'); } finally { setBusy(null); }
    };

    const downloadPng = () => run('png', async () => {
        downloadBlob(await qrPngBlob(data!.link.qrUrl), `${base}.png`);
        logQrAction('download_png', [submissionId], eventId, 'png');
    });
    const downloadSvg = () => run('svg', async () => {
        downloadBlob(new Blob([qrSvgString(data!.link.qrUrl)], { type: 'image/svg+xml' }), `${base}.svg`);
        logQrAction('download_svg', [submissionId], eventId, 'svg');
    });
    const fichaSource = async () => {
        // El logotipo lo trae el servidor (sin depender del CORS del almacenamiento).
        const bulk = await publicationRequest<BulkCodes>('/publicacion/codigos', eventId, { method: 'POST', body: { ids: [submissionId], scope: 'selected', includeLogo: true } });
        const item = bulk.items[0];
        if (!item) throw new Error('No se encontró el proyecto.');
        return fichaInputOf(bulk, item);
    };
    const downloadFichaPdf = () => run('fpdf', async () => {
        const input = await fichaSource();
        downloadBlob(await fichasPdf([input], format), `${base}-ficha-${format}.pdf`);
        logQrAction('download_print_pdf', [submissionId], eventId, format);
    });
    const downloadFichaPng = () => run('fpng', async () => {
        const input = await fichaSource();
        downloadBlob(await fichaPng(input), `${base}-ficha.png`);
        logQrAction('download_print_png', [submissionId], eventId, 'png');
    });
    const copy = async () => {
        try { await navigator.clipboard.writeText(data!.link.url); toast.success('Enlace copiado'); logQrAction('copy_link', [submissionId], eventId); }
        catch { toast.error('No se pudo copiar. Selecciona el enlace y cópialo a mano.'); }
    };
    const share = async () => {
        try {
            await (navigator as any).share({ title: data!.project.name, text: `${data!.project.name} — ${data!.edition.short}`, url: `${data!.link.url}?src=share` });
            logQrAction('share', [submissionId], eventId);
        } catch { /* cancelado por la persona */ }
    };

    const publish = () => run('publish', async () => {
        const r = await publicationRequest<{ state: PublicationState; unchanged?: boolean; version?: number }>(
            `/postulaciones/${encodeURIComponent(submissionId)}/publicacion/publicar`, eventId,
            { method: 'POST', body: { expectedFingerprint: data?.currentFingerprint } });
        setData(r.state); setOpts(r.state.link.options);
        toast.success(r.unchanged ? 'La ficha pública ya estaba al día.' : `Ficha pública publicada (versión ${r.version}).`);
        onChanged?.();
    });
    const retire = () => run('retire', async () => {
        const r = await publicationRequest<{ state: PublicationState }>(`/postulaciones/${encodeURIComponent(submissionId)}/publicacion/retirar`, eventId, { method: 'POST', body: { reason } });
        setData(r.state); setRetiring(false); setReason('');
        toast.success('Ficha pública retirada. El código muestra «proyecto no disponible».');
        onChanged?.();
    });
    const saveOptions = () => run('opts', async () => {
        const r = await publicationRequest<{ state: PublicationState }>(`/postulaciones/${encodeURIComponent(submissionId)}/publicacion/opciones`, eventId, { method: 'PUT', body: opts });
        setData(r.state); setOpts(r.state.link.options);
        toast.success('Opciones guardadas');
    });

    const btn = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
    const published = data?.link.status === 'published';

    return (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
            <div role="dialog" aria-modal="true" aria-labelledby="qr-title" onClick={e => e.stopPropagation()}
                className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
                <div className="flex items-start gap-3 border-b border-slate-200 px-5 py-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-800"><QrCode size={20} /></span>
                    <div className="min-w-0 flex-1">
                        <h2 id="qr-title" className="text-lg font-bold text-slate-900">Código QR del proyecto</h2>
                        <p className="text-sm text-slate-500">Comparte este proyecto con la comunidad rotaria.</p>
                    </div>
                    <button onClick={onClose} aria-label="Cerrar" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4">
                    {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
                    {!data && !error && <p className="flex items-center gap-2 py-10 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Preparando el código del proyecto…</p>}
                    {data && (
                        <div className="space-y-4">
                            <div className="text-center">
                                <p className="text-base font-bold leading-snug text-slate-900">{data.project.name}</p>
                                <p className="mt-0.5 text-sm text-slate-500">{data.project.club} · {data.project.district}</p>
                                <p className="text-xs text-slate-400">{data.edition.short}{data.edition.city ? ` · ${data.edition.city}` : ''}{data.edition.year ? ` ${data.edition.year}` : ''}</p>
                                <div className="mx-auto mt-3 w-52 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
                                    <img src={preview} alt={`Código QR de ${data.project.name}`} className="h-auto w-full" />
                                </div>
                                <p className="mt-2 text-sm font-semibold text-slate-700">Escanea para conocer el proyecto</p>
                                <p className="font-mono text-xs text-slate-400">{data.link.code}</p>
                                <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">Español disponible</span>
                                    {data.langs.en
                                        ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">English available</span>
                                        : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-200" title="Se habilita sola cuando un Cadre verifique la traducción: no hay que regenerar el código.">English · pendiente de verificación</span>}
                                </div>
                            </div>

                            {/* Estado público */}
                            <section className="rounded-xl border border-slate-200 p-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Globe2 size={15} className="text-slate-500" />
                                    <span className="text-sm font-bold text-slate-800">Ficha pública</span>
                                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${STATE_TONE[data.state.key] || STATE_TONE.not_published}`}>{data.state.label}</span>
                                    {published && data.link.version > 0 && <span className="text-[11px] text-slate-400">Versión {data.link.version} · {fmtWhen(data.link.publishedAt)}</span>}
                                </div>
                                <p className="mt-1.5 text-xs text-slate-600">{PUBLIC_STATE_HINT[data.state.key]}</p>
                                {data.state.key === 'retired' && data.link.retiredReason && <p className="mt-1 text-xs text-slate-500">Motivo: {data.link.retiredReason}</p>}
                                {data.pendingChanges && (
                                    <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-800">
                                        <ShieldAlert size={14} className="mt-0.5 shrink-0" /> Hay cambios en el proyecto que aún no están publicados. El público sigue viendo la versión {data.link.version}.
                                    </p>
                                )}
                                {!data.eligibility.ok && data.eligibility.reason && (
                                    <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-2 text-xs text-slate-600">{data.eligibility.reason}</p>
                                )}
                                <p className="mt-2 text-[11px] text-slate-400">Generar o descargar el código no publica nada ni cambia el estado del proyecto.</p>
                                {data.caps.publish && (
                                    <div className="mt-2 flex flex-wrap gap-2">
                                        {data.eligibility.ok && (!published || data.pendingChanges) && (
                                            <button onClick={publish} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60" style={{ background: BLUE }}>
                                                {busy === 'publish' ? <Loader2 size={13} className="animate-spin" /> : published ? <RefreshCw size={13} /> : <Send size={13} />}
                                                {published ? 'Publicar los cambios' : data.link.status === 'retired' ? 'Volver a publicar' : 'Publicar ficha pública'}
                                            </button>
                                        )}
                                        <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                                            <ExternalLink size={13} /> Vista previa
                                        </a>
                                        {data.link.status !== 'retired' && published && (
                                            <button onClick={() => setRetiring(v => !v)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50">Retirar</button>
                                        )}
                                    </div>
                                )}
                                {retiring && (
                                    <div className="mt-2 space-y-2 rounded-lg border border-red-200 bg-red-50/50 p-2.5">
                                        <label className="block text-xs font-semibold text-red-800" htmlFor="qr-retire">Motivo del retiro (queda en el historial)</label>
                                        <textarea id="qr-retire" value={reason} onChange={e => setReason(e.target.value)} rows={2} className="w-full rounded-lg border border-red-200 px-2.5 py-1.5 text-sm" placeholder="Ej.: el club pidió retirar el proyecto de la Feria" />
                                        <div className="flex gap-2">
                                            <button onClick={retire} disabled={reason.trim().length < 10 || !!busy} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{busy === 'retire' ? 'Retirando…' : 'Retirar la ficha pública'}</button>
                                            <button onClick={() => setRetiring(false)} className="text-xs font-semibold text-slate-500">Cancelar</button>
                                        </div>
                                    </div>
                                )}
                            </section>

                            {/* Enlace */}
                            <div>
                                <label htmlFor="qr-link" className="text-xs font-semibold text-slate-600">Enlace público del proyecto</label>
                                <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2">
                                    <input id="qr-link" readOnly value={data.link.url} onFocus={e => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent font-mono text-xs text-slate-700 outline-none" />
                                    <button onClick={copy} aria-label="Copiar enlace" className="rounded p-1 text-slate-500 hover:bg-slate-200"><Copy size={14} /></button>
                                </div>
                            </div>

                            {/* Descargas y acciones */}
                            <div className="grid grid-cols-2 gap-2">
                                <button onClick={downloadPng} disabled={!!busy} className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-white disabled:opacity-60" style={{ background: BLUE }}>
                                    {busy === 'png' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Descargar PNG
                                </button>
                                <button onClick={downloadSvg} disabled={!!busy} className={btn}>{busy === 'svg' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Descargar SVG</button>
                                <button onClick={copy} className={btn}><Copy size={14} /> Copiar enlace</button>
                                <a href={previewUrl} target="_blank" rel="noopener noreferrer" className={btn}><ExternalLink size={14} /> Ver proyecto</a>
                                {canShare && <button onClick={share} className={`${btn} col-span-2`}><Share2 size={14} /> Compartir</button>}
                            </div>

                            {/* Ficha imprimible */}
                            <section className="rounded-xl border border-slate-200 p-3">
                                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-800"><FileText size={15} className="text-slate-500" /> Ficha imprimible</p>
                                <p className="mt-1 text-xs text-slate-500">Pieza institucional con el logotipo de la Feria, la edición, el proyecto, el club, el código y el llamado bilingüe. Plantilla fija: los textos salen tal cual de los datos del proyecto.</p>
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <select value={format} onChange={e => setFormat(e.target.value as PrintFormat)} aria-label="Tamaño de la ficha" className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-semibold text-slate-700">
                                        {PRINT_FORMATS.map(f => <option key={f.key} value={f.key}>{f.label} — {f.hint}</option>)}
                                    </select>
                                    <button onClick={downloadFichaPdf} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                                        {busy === 'fpdf' ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />} PDF
                                    </button>
                                    <button onClick={downloadFichaPng} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                                        {busy === 'fpng' ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />} PNG
                                    </button>
                                </div>
                            </section>

                            {/* Opciones de la ficha pública */}
                            {data.caps.publish && opts && (
                                <section className="rounded-xl border border-slate-200">
                                    <button onClick={() => setShowOptions(v => !v)} aria-expanded={showOptions} className="flex w-full items-center justify-between px-3 py-2.5 text-sm font-bold text-slate-800">
                                        Opciones de la ficha pública <ChevronDown size={15} className={`transition ${showOptions ? 'rotate-180' : ''}`} />
                                    </button>
                                    {showOptions && (
                                        <div className="space-y-2 border-t border-slate-100 px-3 py-3 text-sm">
                                            {([
                                                ['showContactForm', 'Formulario «Contactar al club» (llega a Contactos & Leads; no se publica ningún correo)'],
                                                ['showBudget', 'Mostrar presupuesto y necesidades de financiación'],
                                                ['keepWhenArchived', 'Si el proyecto se archiva, mantener la ficha como archivo histórico'],
                                            ] as const).map(([k, l]) => (
                                                <label key={k} className="flex items-start gap-2 text-xs text-slate-700">
                                                    <input type="checkbox" checked={!!opts[k]} onChange={e => setOpts(o => (o ? { ...o, [k]: e.target.checked } : o))} className="mt-0.5" /> {l}
                                                </label>
                                            ))}
                                            <label className="block text-xs font-semibold text-slate-600" htmlFor="qr-contrib">Enlace para contribuir (opcional, https://)</label>
                                            <input id="qr-contrib" value={opts.contributeUrl} onChange={e => setOpts(o => (o ? { ...o, contributeUrl: e.target.value } : o))} placeholder="https://…" className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                                            <input value={opts.contributeLabel} onChange={e => setOpts(o => (o ? { ...o, contributeLabel: e.target.value } : o))} placeholder="Texto del botón (por defecto «Contribuir al proyecto»)" aria-label="Texto del botón para contribuir" className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                                            <button onClick={saveOptions} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60" style={{ background: BLUE }}>
                                                {busy === 'opts' ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />} Guardar opciones
                                            </button>
                                        </div>
                                    )}
                                </section>
                            )}

                            {/* Analítica */}
                            <section className="rounded-xl border border-slate-200">
                                <button onClick={() => setShowStats(v => !v)} aria-expanded={showStats} className="flex w-full items-center justify-between px-3 py-2.5 text-sm font-bold text-slate-800">
                                    <span className="flex items-center gap-1.5"><BarChart3 size={15} className="text-slate-500" /> Analítica del código
                                        <span className="text-xs font-normal text-slate-500">· {data.link.counters.scans} escaneos · {data.link.counters.views} vistas</span></span>
                                    <ChevronDown size={15} className={`transition ${showStats ? 'rotate-180' : ''}`} />
                                </button>
                                {showStats && (
                                    <div className="border-t border-slate-100 px-3 py-3">
                                        <div className="mb-3 flex flex-wrap gap-1.5">
                                            {PERIODS.map(([k, l]) => (
                                                <button key={k} onClick={() => setPeriod(k)} className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${period === k ? 'text-white ring-transparent' : 'text-slate-600 ring-slate-300'}`} style={period === k ? { background: BLUE } : undefined}>{l}</button>
                                            ))}
                                        </div>
                                        {stats ? <AnalyticsBody data={stats} /> : <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={13} className="animate-spin" /> Cargando…</p>}
                                    </div>
                                )}
                            </section>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default ProjectQrModal;
