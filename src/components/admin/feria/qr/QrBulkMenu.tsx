// ════════════════════════════════════════════════════════════════════════════
// «Códigos QR» en la barra de herramientas de Proyectos postulados (v4.1405)
//
//   - Descargar QR de proyectos seleccionados  → ZIP (PNG + SVG por proyecto)
//   - Descargar todos los QR de la Feria       → ZIP de la edición
//   - Generar fichas imprimibles               → un PDF, una ficha por página
//   - Exportar listado de enlaces públicos     → CSV
//   - Analítica de los códigos QR              → consolidado de la edición
//
// El ZIP y el PDF se arman en el navegador (como el lote de fichas del
// expediente): el servidor sólo entrega los códigos y emite los que falten.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react';
import { BarChart3, CheckSquare, ChevronDown, FileSpreadsheet, FileText, FolderDown, Globe2, Loader2, QrCode, X } from 'lucide-react';
import { toast } from 'sonner';
import { publicationRequest, logQrAction, linksCsv, editionFolder, PERIODS, type BulkCodes, type EditionAnalytics } from '../../../../lib/projectPublic';
import { downloadBlob } from '../../../../lib/qrRender';
import { buildQrZip, fichasPdf, fichaInputOf, PRINT_FORMATS, type PrintFormat } from '../../../../lib/projectQrAssets';
import { AnalyticsBody } from './ProjectQrModal';

const BLUE = '#17458F';

interface Props {
    eventId: string | null;
    selectedIds: string[];
    onPickProject?: (id: string) => void;
    /** v4.1420 — Perfil que puede publicar (el servidor lo vuelve a exigir). */
    canPublish?: boolean;
    /** Repinta el listado tras publicar en lote. */
    onChanged?: () => void;
}

const EditionAnalyticsModal = ({ eventId, onClose, onPickProject }: { eventId: string | null; onClose: () => void; onPickProject?: (id: string) => void }) => {
    const [period, setPeriod] = useState('30d');
    const [data, setData] = useState<EditionAnalytics | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let alive = true;
        setData(null); setError(null);
        publicationRequest<EditionAnalytics>(`/publicacion/analitica?period=${period}`, eventId)
            .then(d => { if (alive) setData(d); })
            .catch(e => { if (alive) setError(e?.message || 'No se pudo cargar la analítica'); });
        return () => { alive = false; };
    }, [period, eventId]);
    return (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={onClose}>
            <div role="dialog" aria-modal="true" aria-label="Analítica de los códigos QR" onClick={e => e.stopPropagation()} className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
                <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
                    <BarChart3 size={18} className="text-blue-800" />
                    <h2 className="flex-1 text-lg font-bold text-slate-900">Analítica de los códigos QR</h2>
                    <button onClick={onClose} aria-label="Cerrar" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
                </div>
                <div className="flex-1 overflow-y-auto px-5 py-4">
                    <div className="mb-3 flex flex-wrap gap-1.5">
                        {PERIODS.map(([k, l]) => (
                            <button key={k} onClick={() => setPeriod(k)} className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${period === k ? 'text-white ring-transparent' : 'text-slate-600 ring-slate-300'}`} style={period === k ? { background: BLUE } : undefined}>{l}</button>
                        ))}
                    </div>
                    {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
                    {!data && !error && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" /> Cargando…</p>}
                    {data && (
                        <div className="space-y-5">
                            <p className="text-xs text-slate-500">{data.links.codes} códigos emitidos · {data.links.published} fichas publicadas · {data.links.retired} retiradas</p>
                            <AnalyticsBody data={data} />
                            <div>
                                <p className="mb-2 text-xs font-bold text-slate-700">Por proyecto</p>
                                {data.projects.length === 0 ? <p className="text-xs text-slate-400">Ningún proyecto tuvo visitas en el período.</p> : (
                                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                                        <table className="w-full min-w-[560px] text-left text-xs">
                                            <thead className="bg-slate-50 text-slate-500"><tr>
                                                <th className="px-3 py-2">Proyecto</th><th className="px-3 py-2 text-right">Escaneos</th><th className="px-3 py-2 text-right">Vistas</th>
                                                <th className="px-3 py-2 text-right">Únicos</th><th className="px-3 py-2 text-right">En inglés</th><th className="px-3 py-2 text-right">Conversiones</th>
                                            </tr></thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {data.projects.map(p => (
                                                    <tr key={p.id} className="hover:bg-slate-50">
                                                        <td className="px-3 py-2">
                                                            <button onClick={() => onPickProject?.(p.id)} className="text-left font-semibold text-slate-800 hover:underline">{p.projectName || p.publicRef}</button>
                                                            <p className="text-[11px] text-slate-500">{p.code} · {p.clubName}</p>
                                                        </td>
                                                        <td className="px-3 py-2 text-right font-semibold">{p.scans}</td>
                                                        <td className="px-3 py-2 text-right">{p.views}</td>
                                                        <td className="px-3 py-2 text-right">{p.uniques}</td>
                                                        <td className="px-3 py-2 text-right">{p.viewsEn}</td>
                                                        <td className="px-3 py-2 text-right">{p.conversions}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

const QrBulkMenu = ({ eventId, selectedIds, onPickProject, canPublish, onChanged }: Props) => {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [progress, setProgress] = useState<string>('');
    const [format, setFormat] = useState<PrintFormat>('a4');
    const [showStats, setShowStats] = useState(false);
    const ref = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!open) return undefined;
        const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onDoc);
        window.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('mousedown', onDoc); window.removeEventListener('keydown', onKey); };
    }, [open]);

    const codes = (scope: 'selected' | 'all', includeLogo = false) => publicationRequest<BulkCodes>('/publicacion/codigos', eventId, {
        method: 'POST', body: scope === 'all' ? { scope, includeLogo } : { scope, ids: selectedIds, includeLogo },
    });

    const run = async (key: string, fn: () => Promise<void>) => {
        setBusy(key); setProgress('');
        try { await fn(); } catch (e: any) { toast.error(e?.message || 'No se pudo completar la descarga'); } finally { setBusy(null); setProgress(''); setOpen(false); }
    };

    const zip = (scope: 'selected' | 'all') => run(`zip-${scope}`, async () => {
        const bulk = await codes(scope);
        if (!bulk.items.length) throw new Error('No hay proyectos para descargar.');
        const { blob, name } = await buildQrZip(bulk, (d, t) => setProgress(`${d} de ${t}`));
        downloadBlob(blob, name);
        logQrAction('bulk_zip', bulk.items.map(i => i.id), eventId, scope);
        toast.success(`${bulk.items.length} código${bulk.items.length === 1 ? '' : 's'} en el ZIP`);
    });
    const fichas = () => run('print', async () => {
        const bulk = await codes(selectedIds.length ? 'selected' : 'all', true);
        if (!bulk.items.length) throw new Error('No hay proyectos para la ficha.');
        const blob = await fichasPdf(bulk.items.map(i => fichaInputOf(bulk, i)), format, (d, t) => setProgress(`${d} de ${t}`));
        downloadBlob(blob, `${editionFolder(bulk.edition)}-fichas-QR-${format}.pdf`);
        logQrAction('bulk_print', bulk.items.map(i => i.id), eventId, format);
    });
    const csv = () => run('csv', async () => {
        const bulk = await codes(selectedIds.length ? 'selected' : 'all');
        downloadBlob(new Blob([linksCsv(bulk.items)], { type: 'text/csv;charset=utf-8' }), `${editionFolder(bulk.edition)}-enlaces-publicos.csv`);
        logQrAction('links_csv', bulk.items.map(i => i.id), eventId);
    });

    // v4.1420 — Publicar las fichas de los seleccionados (o de toda la edición).
    const publish = () => {
        const n0 = selectedIds.length;
        const que = n0 ? `las fichas públicas de ${n0} proyecto${n0 === 1 ? '' : 's'} seleccionado${n0 === 1 ? '' : 's'}` : 'las fichas públicas de TODOS los proyectos postulados de la edición';
        if (!window.confirm(`Se publicarán ${que}. Quien escanee su código QR verá la información actual del proyecto (sin datos personales ni pagos). Los proyectos retirados por el comité, en borrador o rechazados se omiten. ¿Continuar?`)) return;
        run('publish', async () => {
            const r = await publicationRequest<{ total: number; published: number; unchanged: number; skipped: { publicRef: string; reason: string }[] }>(
                '/publicacion/publicar-lote', eventId, { method: 'POST', body: n0 ? { scope: 'selected', ids: selectedIds } : { scope: 'all' } });
            const partes = [`${r.published} publicada${r.published === 1 ? '' : 's'}`];
            if (r.unchanged) partes.push(`${r.unchanged} ya estaba${r.unchanged === 1 ? '' : 'n'} al día`);
            if (r.skipped.length) partes.push(`${r.skipped.length} omitida${r.skipped.length === 1 ? '' : 's'}`);
            toast.success(`Fichas públicas: ${partes.join(' · ')}.`, r.skipped.length ? { description: r.skipped.slice(0, 5).map(x => `${x.publicRef}: ${x.reason}`).join('\n') } : undefined);
            onChanged?.();
        });
    };

    const item = 'flex w-full items-start gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
    const n = selectedIds.length;
    return (
        <div ref={ref} className="relative">
            <button onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} disabled={!!busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-70">
                {busy ? <Loader2 size={14} className="animate-spin" /> : <QrCode size={14} />}
                {busy ? (progress ? `Preparando ${progress}…` : 'Preparando…') : 'Códigos QR'}
                <ChevronDown size={14} />
            </button>
            {open && (
                <div role="menu" className="absolute right-0 z-[60] mt-1 w-[300px] overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
                    <button role="menuitem" className={item} disabled={!n} onClick={() => zip('selected')} title={n ? '' : 'Activa «Seleccionar» y marca proyectos'}>
                        <CheckSquare size={15} className="mt-0.5 shrink-0" /> <span>Descargar QR de proyectos seleccionados{n ? ` (${n})` : ''}<span className="block text-[11px] text-slate-400">ZIP con PNG y SVG por proyecto</span></span>
                    </button>
                    <button role="menuitem" className={item} onClick={() => zip('all')}>
                        <FolderDown size={15} className="mt-0.5 shrink-0" /> <span>Descargar todos los QR de la Feria<span className="block text-[11px] text-slate-400">Carpeta por club · sin archivados, borradores, retirados ni rechazados</span></span>
                    </button>
                    <div className="px-3 py-2">
                        <button role="menuitem" className="flex w-full items-start gap-2 text-left text-sm text-slate-700 hover:text-slate-900" onClick={fichas}>
                            <FileText size={15} className="mt-0.5 shrink-0" /> <span>Generar fichas imprimibles{n ? ` (${n})` : ' (todas)'}<span className="block text-[11px] text-slate-400">Un PDF, una ficha por página</span></span>
                        </button>
                        <select value={format} onChange={e => setFormat(e.target.value as PrintFormat)} aria-label="Tamaño de las fichas" className="mt-1.5 w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-700">
                            {PRINT_FORMATS.map(f => <option key={f.key} value={f.key}>{f.label} — {f.hint}</option>)}
                        </select>
                    </div>
                    <button role="menuitem" className={item} onClick={csv}>
                        <FileSpreadsheet size={15} className="mt-0.5 shrink-0" /> <span>Exportar listado de enlaces públicos{n ? ` (${n})` : ''}<span className="block text-[11px] text-slate-400">CSV con código, estado y enlaces</span></span>
                    </button>
                    {canPublish && (
                        <button role="menuitem" className={item} onClick={publish}>
                            <Globe2 size={15} className="mt-0.5 shrink-0" /> <span>Publicar fichas públicas{n ? ` (${n})` : ' (todas)'}<span className="block text-[11px] text-slate-400">Para que se vean al escanear el código</span></span>
                        </button>
                    )}
                    <div className="my-1 border-t border-slate-100" />
                    <button role="menuitem" className={item} onClick={() => { setOpen(false); setShowStats(true); }}>
                        <BarChart3 size={15} className="mt-0.5 shrink-0" /> Analítica de los códigos QR
                    </button>
                </div>
            )}
            {showStats && <EditionAnalyticsModal eventId={eventId} onClose={() => setShowStats(false)} onPickProject={(id) => { setShowStats(false); onPickProject?.(id); }} />}
        </div>
    );
};

export default QrBulkMenu;
