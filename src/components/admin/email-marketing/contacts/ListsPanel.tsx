import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Edit2, Link2, ListChecks, Plus, Search, Send, Trash2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { ago, call, inputCls, messageOf, n, plainBtn, primaryBtn, type EmailList } from './api';

type SortKey = 'name' | 'subscribed' | 'createdAt';

const COLUMNS: { key: SortKey; label: string }[] = [{ key: 'name', label: 'Listado' }, { key: 'subscribed', label: 'Suscritos' }, { key: 'createdAt', label: 'Creado' }];

/** Tabla de listados del sitio. */
const ListsPanel: React.FC<{
    lists: EmailList[]; loading: boolean; onChanged: () => void;
    onOpen: (l: EmailList) => void; onEdit: (l: EmailList | null) => void; onImport: (l: EmailList) => void; onSend: (ids: string[]) => void;
}> = ({ lists, loading, onChanged, onOpen, onEdit, onImport, onSend }) => {
    const [search, setSearch] = useState('');
    const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'createdAt', desc: true });
    const [picked, setPicked] = useState<string[]>([]);

    const visible = useMemo(() => {
        const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const q = plain(search.trim());
        const cmp = (a: EmailList, b: EmailList) => (sort.key === 'subscribed' ? a.subscribed - b.subscribed : sort.key === 'name' ? a.name.localeCompare(b.name, 'es') : a.createdAt.localeCompare(b.createdAt));
        return lists.filter((l) => !q || plain(`${l.name} ${l.description || ''}`).includes(q)).sort((a, b) => (sort.desc ? -cmp(a, b) : cmp(a, b)));
    }, [lists, search, sort]);
    const chosen = picked.filter((id) => visible.some((l) => l.id === id));

    const remove = async (l: EmailList) => {
        if (!window.confirm(`¿Eliminar el listado «${l.name}»? Sus ${n(l.total)} contacto(s) se conservan.`)) return;
        try { await call(`/lists/${l.id}`, 'DELETE'); toast.success('Listado eliminado. Los contactos se conservan.'); onChanged(); } catch (e) { toast.error(messageOf(e)); }
    };

    if (!loading && !lists.length) {
        return (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center">
                <ListChecks className="w-10 h-10 mx-auto text-rotary-blue mb-3" />
                <p className="font-black text-gray-800">Crea tu primer listado</p>
                <p className="text-sm text-gray-500 max-w-lg mx-auto mt-1 mb-4">Un listado agrupa contactos, por ejemplo «Socios activos» o «Amigos del club», para enviarles una campaña sólo a ellos.</p>
                <button type="button" className={primaryBtn} onClick={() => onEdit(null)}><Plus className="w-4 h-4" /> Crear listado</button>
            </div>
        );
    }

    return (
        <div>
            <div className="flex flex-wrap items-center gap-2 mb-4">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
                    <input className={`${inputCls} pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar listado" aria-label="Buscar listado" />
                </div>
                <div className="flex-1" />
                {chosen.length > 0 && <button type="button" className={plainBtn} onClick={() => onSend(chosen)}><Send className="w-4 h-4" /> Crear campaña para {chosen.length} listado(s)</button>}
                <button type="button" className={primaryBtn} onClick={() => onEdit(null)}><Plus className="w-4 h-4" /> Crear listado</button>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-x-auto">
                <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 border-b border-gray-100 text-xs text-gray-500 uppercase tracking-wider">
                        <tr>
                            <th className="pl-6 pr-2 py-3 w-10"><input type="checkbox" className="w-4 h-4 rounded border-gray-300" aria-label="Seleccionar todos los listados" checked={visible.length > 0 && chosen.length === visible.length} onChange={(e) => setPicked(e.target.checked ? visible.map((l) => l.id) : [])} /></th>
                            {COLUMNS.map((c) => (
                                <th key={c.key} className="px-4 py-3 font-semibold" aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                                    <button type="button" className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-gray-800" onClick={() => setSort({ key: c.key, desc: sort.key === c.key ? !sort.desc : c.key !== 'name' })}>
                                        {c.label}{sort.key === c.key && (sort.desc ? <ArrowDown className="w-3 h-3" /> : <ArrowUp className="w-3 h-3" />)}
                                    </button>
                                </th>
                            ))}
                            <th className="px-4 py-3 font-semibold">Última campaña</th>
                            <th className="px-6 py-3 font-semibold text-right">Acciones</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {loading && !lists.length && <tr><td colSpan={6} className="px-6 py-8 text-center text-gray-400">Cargando listados…</td></tr>}
                        {!loading && !visible.length && <tr><td colSpan={6} className="px-6 py-8 text-center text-gray-400">Ningún listado coincide con «{search}».</td></tr>}
                        {visible.map((l) => (
                            <tr key={l.id} className="hover:bg-gray-50">
                                <td className="pl-6 pr-2 py-3"><input type="checkbox" className="w-4 h-4 rounded border-gray-300" aria-label={`Seleccionar ${l.name}`} checked={picked.includes(l.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, l.id] : picked.filter((x) => x !== l.id))} /></td>
                                <td className="px-4 py-3">
                                    {l.isLinked ? <span className="font-bold text-gray-800">{l.name}</span> : <button type="button" className="font-bold text-rotary-blue hover:underline text-left" onClick={() => onOpen(l)}>{l.name}</button>}
                                    {l.isLinked && <span className="ml-2 inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 bg-violet-50 px-1.5 py-0.5 rounded" title="Lo comparte otro sitio: puedes enviarle campañas, no editarlo"><Link2 className="w-3 h-3" /> Compartido</span>}
                                    {l.description && <p className="text-xs text-gray-500 max-w-md truncate" title={l.description}>{l.description}</p>}
                                </td>
                                <td className="px-4 py-3 text-gray-700 whitespace-nowrap"><strong>{n(l.subscribed)}</strong> de {n(l.total)}</td>
                                <td className="px-4 py-3 text-gray-500 whitespace-nowrap" title={new Date(l.createdAt).toLocaleString('es-CO')}>{ago(l.createdAt)}</td>
                                <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{l.lastCampaignAt ? ago(l.lastCampaignAt) : 'Ninguna'}</td>
                                <td className="px-6 py-3">
                                    <div className="flex justify-end items-center gap-1">
                                        <button type="button" className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-bold text-rotary-blue hover:bg-sky-50 disabled:opacity-40 disabled:hover:bg-transparent whitespace-nowrap" disabled={!l.subscribed} title={l.subscribed ? '' : 'Este listado aún no tiene contactos suscritos'} onClick={() => onSend([l.id])}><Send className="w-4 h-4" /> Crear campaña</button>
                                        {!l.isLinked && <>
                                            <button type="button" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100" title="Importar contactos a este listado" aria-label={`Importar contactos a ${l.name}`} onClick={() => onImport(l)}><UploadCloud className="w-4 h-4" /></button>
                                            <button type="button" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100" title="Editar" aria-label={`Editar ${l.name}`} onClick={() => onEdit(l)}><Edit2 className="w-4 h-4" /></button>
                                            <button type="button" className="p-1.5 rounded-lg text-gray-500 hover:bg-rose-50 hover:text-rose-600" title="Eliminar" aria-label={`Eliminar ${l.name}`} onClick={() => remove(l)}><Trash2 className="w-4 h-4" /></button>
                                        </>}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};
export default ListsPanel;
