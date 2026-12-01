import { useEffect, useState } from 'react';
import { X, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { useSmartApi } from './smartApi';
import type { SmartCatalog, SmartLine } from './types';

interface Props {
    line: SmartLine;
    catalog: SmartCatalog;
    /** 'edit' = nombre, descripción y responsable; 'associate' = club, proyecto, programa, evento o campaña. */
    mode: 'edit' | 'associate';
    onClose: (changed: boolean) => void;
}

const input = 'w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm focus:border-emerald-400 focus:bg-white focus:outline-none';

/**
 * Editar una conexión o asociarla a una entidad (v4.1413). TODO opcional: la
 * línea funciona sin nada de esto, y una asociación se puede hacer —o
 * cambiar— cuando el club registre su evento, proyecto o programa.
 */
export default function LineEditModal({ line, catalog, mode, onClose }: Props) {
    const { call } = useSmartApi();
    const [form, setForm] = useState({
        displayName: line.displayName, description: line.description || '', ownerName: line.ownerName || '',
        purpose: line.purpose || 'club', entityId: line.entityId || '',
    });
    const [entities, setEntities] = useState<any[]>([]);
    const [saving, setSaving] = useState(false);
    const entityType = catalog.purposes[form.purpose]?.entity || null;

    useEffect(() => {
        if (mode !== 'associate' || !entityType) { setEntities([]); return; }
        call<any[]>('GET', `/entities?type=${entityType}`).then(setEntities).catch(() => setEntities([]));
    }, [call, entityType, mode]);

    const save = async () => {
        setSaving(true);
        try {
            const body = mode === 'edit'
                ? { displayName: form.displayName, description: form.description, ownerName: form.ownerName }
                : { purpose: form.purpose, entityId: form.entityId || null };
            await call('PUT', `/lines/${line.id}`, body);
            toast.success(mode === 'edit' ? 'Conexión actualizada.' : 'Asociación guardada.');
            onClose(true);
        } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-lg rounded-3xl bg-white shadow-2xl">
                <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                    <h3 className="font-bold text-gray-900">{mode === 'edit' ? 'Editar conexión' : 'Asociar a un proyecto, programa o evento'}</h3>
                    <button onClick={() => onClose(false)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Cerrar"><X className="w-5 h-5" /></button>
                </div>
                <div className="space-y-4 p-5">
                    {mode === 'edit' ? (
                        <>
                            <label className="block text-sm font-semibold text-gray-800">Nombre de la conexión<input className={`${input} mt-1`} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></label>
                            <label className="block text-sm font-semibold text-gray-800">Descripción <span className="font-normal text-gray-400">(opcional)</span><textarea rows={3} className={`${input} mt-1`} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
                            <label className="block text-sm font-semibold text-gray-800">Responsable administrativo <span className="font-normal text-gray-400">(opcional)</span><input className={`${input} mt-1`} value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} /></label>
                        </>
                    ) : (
                        <>
                            <label className="block text-sm font-semibold text-gray-800">La línea pertenece a
                                <select className={`${input} mt-1`} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value, entityId: '' })}>
                                    {Object.entries(catalog.purposes).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
                                </select>
                            </label>
                            {entityType && (
                                <label className="block text-sm font-semibold text-gray-800">{catalog.purposes[form.purpose].label} asociado <span className="font-normal text-gray-400">(opcional)</span>
                                    <select className={`${input} mt-1`} value={form.entityId} onChange={(e) => setForm({ ...form, entityId: e.target.value })}>
                                        <option value="">— Todavía sin asociar —</option>
                                        {entities.map((x) => <option key={x.id} value={x.id}>{x.name}{x.date ? ` · ${String(x.date).slice(0, 10)}` : ''}</option>)}
                                    </select>
                                    {entities.length === 0 && <span className="mt-1 block text-xs font-normal text-gray-500">Aún no hay registros de este tipo en el sitio. Puedes guardar el tipo ahora y asociar el registro cuando exista.</span>}
                                </label>
                            )}
                            <p className="text-xs text-gray-500">Asociar la línea permite que su asistente lea en vivo la información oficial de esa entidad (fechas, lugar, inscripciones).</p>
                        </>
                    )}
                </div>
                <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-4">
                    <button onClick={() => onClose(false)} className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700">Cancelar</button>
                    <button onClick={save} disabled={saving || (mode === 'edit' && !form.displayName.trim())} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Guardar
                    </button>
                </div>
            </div>
        </div>
    );
}
