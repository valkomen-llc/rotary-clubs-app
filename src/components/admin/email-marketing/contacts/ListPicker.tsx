import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { call, inputCls, messageOf, n, plainBtn, type EmailList } from './api';

/** Elegir uno o varios listados propios, o crear uno sin salir de donde se está. */
const ListPicker: React.FC<{ lists: EmailList[]; value: string[]; onChange: (ids: string[]) => void; onCreated: () => Promise<void> | void }> = ({ lists, value, onChange, onCreated }) => {
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const own = lists.filter((l) => !l.isLinked);

    const create = async () => {
        if (!name.trim()) return;
        setBusy(true);
        try {
            const d = await call<{ list: EmailList }>('/lists', 'POST', { name });
            await onCreated();
            onChange([...value, d.list.id]);
            setName('');
        } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); }
    };

    return (
        <div>
            {own.length > 0 && (
                <div className="border border-gray-200 rounded-lg max-h-44 overflow-y-auto divide-y divide-gray-50 mb-2">
                    {own.map((l) => (
                        <label key={l.id} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                            <input type="checkbox" className="w-4 h-4 rounded border-gray-300 text-rotary-blue" checked={value.includes(l.id)}
                                onChange={(e) => onChange(e.target.checked ? [...value, l.id] : value.filter((x) => x !== l.id))} />
                            <span className="flex-1 text-sm text-gray-700">{l.name}</span>
                            <span className="text-xs text-gray-400">{n(l.total)}</span>
                        </label>
                    ))}
                </div>
            )}
            <div className="flex gap-2">
                <input className={inputCls} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Nombre de un listado nuevo" aria-label="Nombre de un listado nuevo"
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); create(); } }} />
                <button type="button" className={plainBtn} onClick={create} disabled={busy || !name.trim()}><Plus className="w-4 h-4" /> Crear</button>
            </div>
        </div>
    );
};
export default ListPicker;
