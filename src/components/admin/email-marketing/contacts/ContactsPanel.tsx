import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Edit2, MailPlus, MailX, Search, Trash2, UploadCloud, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import Dialog from './Dialog';
import ListPicker from './ListPicker';
import { ago, call, inputCls, messageOf, n, nameOf, plainBtn, primaryBtn, type ContactsPage, type EmailContact, type EmailList } from './api';
import { downloadCsv, toCsv } from '../../../../lib/contactImport';

const LIMIT = 50;
type BulkAction = 'addToLists' | 'removeFromLists' | 'addTag' | 'unsubscribe' | 'delete';

const stateOf = (c: EmailContact) => (c.sendable ? { label: 'Suscrito', cls: 'bg-emerald-50 text-emerald-700' }
    : c.optedOutAt || c.status === 'unsubscribed' ? { label: 'Dado de baja', cls: 'bg-rose-50 text-rose-700' }
        : !c.email ? { label: 'Sin correo', cls: 'bg-gray-100 text-gray-600' }
            : c.status === 'pending' ? { label: 'Por confirmar', cls: 'bg-amber-50 text-amber-700' } : { label: 'No recibe', cls: 'bg-gray-100 text-gray-600' });

/** Tabla de contactos del sitio: buscar, filtrar, organizar en listados y descargar. */
const ContactsPanel: React.FC<{
    lists: EmailList[]; listId: string; onListId: (id: string) => void; refreshKey: number;
    onEdit: (c: EmailContact | null) => void; onImport: () => void; onChanged: () => void; onListsChanged: () => Promise<void> | void;
}> = ({ lists, listId, onListId, refreshKey, onEdit, onImport, onChanged, onListsChanged }) => {
    const [data, setData] = useState<ContactsPage | null>(null);
    const [error, setError] = useState('');
    const [text, setText] = useState('');
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('');
    const [sort, setSort] = useState('recent');
    const [page, setPage] = useState(1);
    const [picked, setPicked] = useState<string[]>([]);
    const [all, setAll] = useState(false); // todos los que cumplen el filtro
    const [dialog, setDialog] = useState<'addToLists' | 'removeFromLists' | 'addTag' | null>(null);
    const [target, setTarget] = useState<string[]>([]);
    const [tag, setTag] = useState('');
    const [busy, setBusy] = useState(false);
    const seq = useRef(0);

    useEffect(() => { const t = window.setTimeout(() => { setSearch(text); }, 300); return () => window.clearTimeout(t); }, [text]);
    useEffect(() => { setPage(1); setPicked([]); setAll(false); }, [search, status, listId, sort]);

    const query = useCallback((extra: Record<string, string> = {}) => {
        const p = new URLSearchParams({ sort, ...extra });
        if (search) p.set('search', search);
        if (status) p.set('status', status);
        if (listId) p.set('listId', listId);
        return p.toString();
    }, [search, status, listId, sort]);

    const load = useCallback(async () => {
        const mine = ++seq.current;
        try {
            const d = await call<ContactsPage>(`/contacts?${query({ page: String(page), limit: String(LIMIT) })}`);
            if (mine !== seq.current) return; // llegó tarde: ya se pidió otra cosa
            setData(d); setError('');
        } catch (e) { if (mine === seq.current) setError(messageOf(e)); }
    }, [query, page]);
    useEffect(() => { load(); }, [load, refreshKey]);

    const count = all ? (data?.total || 0) : picked.length;
    const clear = () => { setPicked([]); setAll(false); };
    const pages = Math.max(1, Math.ceil((data?.total || 0) / LIMIT));
    const onPage = data?.contacts || [];
    const pageSelected = onPage.length > 0 && onPage.every((c) => all || picked.includes(c.id));

    const bulk = async (action: BulkAction, extra: Record<string, unknown> = {}) => {
        setBusy(true);
        try {
            const d = await call<{ contacts: number; changed: number; archived?: number }>('/contacts/bulk', 'POST', { action, ...(all ? { filter: { search, status, listId } } : { ids: picked }), ...extra });
            toast.success({
                addToLists: `${n(d.contacts)} contacto(s) en los listados elegidos`, removeFromLists: `${n(d.changed)} contacto(s) retirados del listado`, addTag: `Etiqueta agregada a ${n(d.changed)} contacto(s)`,
                unsubscribe: `${n(d.changed)} contacto(s) dados de baja`, delete: `${n(d.changed)} contacto(s) eliminados`,
            }[action]);
            setDialog(null); setTarget([]); setTag(''); clear(); load(); onChanged();
        } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); }
    };

    const removeOne = async (c: EmailContact) => {
        if (!window.confirm(`¿Eliminar a ${nameOf(c) || c.email || 'este contacto'} de tus contactos y de todos los listados?`)) return;
        try { await call(`/contacts/${c.id}`, 'DELETE'); toast.success('Contacto eliminado'); load(); onChanged(); } catch (e) { toast.error(messageOf(e)); }
    };

    const toggleSubscription = async (c: EmailContact) => {
        const back = !c.sendable;
        if (!window.confirm(back ? `Vuelve a suscribir a ${c.email} sólo si esa persona lo pidió. ¿Lo confirmas?` : `¿Dar de baja a ${c.email}? No recibirá más campañas de tu sitio.`)) return;
        try { await call(`/contacts/${c.id}/subscription`, 'POST', { subscribed: back, confirmed: back }); toast.success(back ? 'Contacto suscrito de nuevo' : 'Contacto dado de baja'); load(); onChanged(); } catch (e) { toast.error(messageOf(e)); }
    };

    const download = async () => {
        setBusy(true);
        try {
            const d = await call<{ contacts: EmailContact[] }>(`/contacts/export?${query()}`);
            downloadCsv('contactos.csv', toCsv(
                ['Correo', 'Nombre', 'Apellidos', 'Teléfono', 'Club', 'Cargo', 'Ciudad', 'País', 'Listado', 'Etiquetas', 'Estado'],
                d.contacts.map((c) => [c.email, c.name, c.lastName, c.phone, c.company, c.title, c.city, c.country, c.lists.map((l) => l.name).join('; '), (c.tags || []).join('; '), stateOf(c).label])));
        } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); }
    };

    const filtered = !!(search || status || listId);
    return (
        <div>
            {data && (
                <p className="text-sm text-gray-600 mb-4">
                    <strong className="text-gray-800">{n(data.summary.total)}</strong> contactos · <strong className="text-emerald-700">{n(data.summary.sendable)}</strong> pueden recibir campañas
                    {data.summary.unsubscribed > 0 && <> · {n(data.summary.unsubscribed)} dados de baja</>}
                    {data.summary.noemail > 0 && <> · {n(data.summary.noemail)} sin correo</>}
                </p>
            )}
            <div className="flex flex-wrap items-center gap-2 mb-4">
                <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
                    <input className={`${inputCls} pl-9`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Buscar por nombre, correo, teléfono o club" aria-label="Buscar contacto" />
                </div>
                <select className={`${inputCls} !w-auto max-w-[220px]`} value={listId} onChange={(e) => onListId(e.target.value)} aria-label="Filtrar por listado">
                    <option value="">Todos los listados</option>
                    {lists.filter((l) => !l.isLinked).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
                <select className={`${inputCls} !w-auto`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrar por estado">
                    <option value="">Todos los estados</option>
                    <option value="sendable">Suscritos</option>
                    <option value="unsubscribed">Dados de baja</option>
                    <option value="noemail">Sin correo</option>
                    <option value="unlisted">Sin listado</option>
                </select>
                <select className={`${inputCls} !w-auto`} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar">
                    <option value="recent">Más recientes</option>
                    <option value="name">Por nombre</option>
                    <option value="email">Por correo</option>
                </select>
                <button type="button" className={plainBtn} onClick={download} disabled={busy || !data?.total}><Download className="w-4 h-4" /> Descargar</button>
                <button type="button" className={plainBtn} onClick={onImport}><UploadCloud className="w-4 h-4" /> Importar</button>
                <button type="button" className={primaryBtn} onClick={() => onEdit(null)}><UserPlus className="w-4 h-4" /> Crear contacto</button>
            </div>

            {count > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-sky-50 border border-sky-100 rounded-xl px-4 py-2.5 mb-4 text-sm">
                    <span className="font-bold text-sky-900">{n(count)} seleccionado(s)</span>
                    {!all && pageSelected && (data?.total || 0) > onPage.length && <button type="button" className="text-rotary-blue font-bold underline" onClick={() => setAll(true)}>Seleccionar los {n(data?.total || 0)}</button>}
                    <button type="button" className="text-rotary-blue font-bold hover:underline" onClick={() => setDialog('addToLists')}>Agregar a listado</button>
                    <button type="button" className="text-rotary-blue font-bold hover:underline" onClick={() => { setTarget(listId ? [listId] : []); setDialog('removeFromLists'); }}>Quitar de listado</button>
                    <button type="button" className="text-rotary-blue font-bold hover:underline" onClick={() => setDialog('addTag')}>Etiquetar</button>
                    <button type="button" className="text-gray-700 font-bold hover:underline" disabled={busy} onClick={() => { if (window.confirm(`¿Dar de baja a ${n(count)} contacto(s)? No recibirán más campañas.`)) bulk('unsubscribe'); }}>Dar de baja</button>
                    <button type="button" className="text-rose-700 font-bold hover:underline" disabled={busy} onClick={() => { if (window.confirm(`¿Eliminar ${n(count)} contacto(s) de tu sitio y de todos los listados?`)) bulk('delete'); }}>Eliminar</button>
                    <button type="button" className="text-gray-500 hover:underline ml-auto" onClick={clear}>Quitar selección</button>
                </div>
            )}

            {error && <p className="text-sm text-rose-700 bg-rose-50 rounded-lg p-3 mb-4">{error} <button type="button" className="font-bold underline" onClick={load}>Reintentar</button></p>}

            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-x-auto">
                <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 border-b border-gray-100 text-xs text-gray-500 uppercase tracking-wider">
                        <tr>
                            <th className="pl-6 pr-2 py-3 w-10"><input type="checkbox" className="w-4 h-4 rounded border-gray-300" aria-label="Seleccionar los contactos de esta página" checked={pageSelected}
                                onChange={(e) => { const ids = onPage.map((c) => c.id); setAll(false); setPicked(e.target.checked ? [...new Set([...picked, ...ids])] : picked.filter((x) => !ids.includes(x))); }} /></th>
                            <th className="px-4 py-3 font-semibold">Contacto</th><th className="px-4 py-3 font-semibold">Listados</th><th className="px-4 py-3 font-semibold">Estado</th>
                            <th className="px-4 py-3 font-semibold">Agregado</th><th className="px-6 py-3 font-semibold text-right">Acciones</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {!data && !error && <tr><td colSpan={6} className="px-6 py-8 text-center text-gray-400">Cargando contactos…</td></tr>}
                        {data && !onPage.length && (
                            <tr><td colSpan={6} className="px-6 py-10 text-center">
                                <Users className="w-9 h-9 mx-auto text-gray-300 mb-2" />
                                <p className="font-bold text-gray-700">{filtered ? 'Ningún contacto coincide' : 'Aún no hay contactos'}</p>
                                <p className="text-sm text-gray-500">{filtered ? 'Cambia la búsqueda o los filtros.' : 'Créalos uno a uno o importa un archivo de Excel o CSV.'}</p>
                            </td></tr>
                        )}
                        {onPage.map((c) => {
                            const st = stateOf(c);
                            return (
                                <tr key={c.id} className="hover:bg-gray-50">
                                    <td className="pl-6 pr-2 py-3"><input type="checkbox" className="w-4 h-4 rounded border-gray-300" aria-label={`Seleccionar ${nameOf(c) || c.email || 'contacto'}`} checked={all || picked.includes(c.id)}
                                        onChange={(e) => { const base = all ? onPage.map((x) => x.id) : picked; setAll(false); setPicked(e.target.checked ? [...base, c.id] : base.filter((x) => x !== c.id)); }} /></td>
                                    <td className="px-4 py-3"><p className="font-bold text-gray-800">{nameOf(c) || c.email || c.phone}</p><p className="text-xs text-gray-500">{[nameOf(c) ? c.email : '', c.phone, c.company].filter(Boolean).join(' · ')}</p></td>
                                    <td className="px-4 py-3"><div className="flex flex-wrap gap-1 max-w-sm">{c.lists.slice(0, 3).map((l) => <span key={l.id} className="bg-sky-50 text-sky-800 text-xs px-2 py-0.5 rounded-full">{l.name}</span>)}{c.lists.length > 3 && <span className="text-xs text-gray-500" title={c.lists.map((l) => l.name).join(', ')}>+{c.lists.length - 3}</span>}{!c.lists.length && <span className="text-gray-400">—</span>}</div></td>
                                    <td className="px-4 py-3"><span className={`text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${st.cls}`}>{st.label}</span></td>
                                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap" title={new Date(c.createdAt).toLocaleString('es-CO')}>{ago(c.createdAt)}</td>
                                    <td className="px-6 py-3"><div className="flex justify-end gap-1">
                                        {c.email && <button type="button" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100" title={c.sendable ? 'Dar de baja' : 'Volver a suscribir'} aria-label={`${c.sendable ? 'Dar de baja' : 'Volver a suscribir'} a ${c.email}`} onClick={() => toggleSubscription(c)}>{c.sendable ? <MailX className="w-4 h-4" /> : <MailPlus className="w-4 h-4" />}</button>}
                                        <button type="button" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100" title="Editar" aria-label={`Editar ${nameOf(c) || c.email || 'contacto'}`} onClick={() => onEdit(c)}><Edit2 className="w-4 h-4" /></button>
                                        <button type="button" className="p-1.5 rounded-lg text-gray-500 hover:bg-rose-50 hover:text-rose-600" title="Eliminar" aria-label={`Eliminar ${nameOf(c) || c.email || 'contacto'}`} onClick={() => removeOne(c)}><Trash2 className="w-4 h-4" /></button>
                                    </div></td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {data && data.total > LIMIT && (
                <div className="flex items-center justify-between mt-3 text-sm text-gray-600">
                    <span>{n((page - 1) * LIMIT + 1)}–{n(Math.min(page * LIMIT, data.total))} de {n(data.total)}</span>
                    <div className="flex gap-2">
                        <button type="button" className={plainBtn} disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="w-4 h-4" /> Anterior</button>
                        <button type="button" className={plainBtn} disabled={page >= pages} onClick={() => setPage(page + 1)}>Siguiente <ChevronRight className="w-4 h-4" /></button>
                    </div>
                </div>
            )}

            {dialog && (
                <Dialog title={{ addToLists: 'Agregar a listados', removeFromLists: 'Quitar de listados', addTag: 'Etiquetar contactos' }[dialog]} onClose={() => { setDialog(null); setTarget([]); }} footer={<>
                    <button type="button" className={plainBtn} onClick={() => { setDialog(null); setTarget([]); }}>Cancelar</button>
                    <button type="button" className={primaryBtn} disabled={busy || (dialog === 'addTag' ? !tag.trim() : !target.length)} onClick={() => bulk(dialog, dialog === 'addTag' ? { tag } : { listIds: target })}>
                        {busy ? 'Guardando…' : `${dialog === 'removeFromLists' ? 'Quitar' : dialog === 'addTag' ? 'Etiquetar' : 'Agregar'} ${n(count)} contacto(s)`}
                    </button>
                </>}>
                    {dialog === 'addTag'
                        ? <input autoFocus className={inputCls} value={tag} maxLength={80} onChange={(e) => setTag(e.target.value)} placeholder="Ej: voluntarios" aria-label="Etiqueta" />
                        : <ListPicker lists={lists} value={target} onChange={setTarget} onCreated={onListsChanged} />}
                </Dialog>
            )}
        </div>
    );
};
export default ContactsPanel;
