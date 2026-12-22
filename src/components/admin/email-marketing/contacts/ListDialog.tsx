import React, { useState } from 'react';
import { toast } from 'sonner';
import Dialog from './Dialog';
import { call, inputCls, messageOf, plainBtn, primaryBtn, type EmailList } from './api';

/** Crear o editar un listado. */
const ListDialog: React.FC<{ list: EmailList | null; onClose: () => void; onSaved: () => void }> = ({ list, onClose, onSaved }) => {
    const [name, setName] = useState(list?.name || '');
    const [description, setDescription] = useState(list?.description || '');
    const [visible, setVisible] = useState(list?.visibleInPreferences ?? false);
    const [busy, setBusy] = useState(false);

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        try {
            await call(list ? `/lists/${list.id}` : '/lists', list ? 'PUT' : 'POST', { name, description, visibleInPreferences: visible });
            toast.success(list ? 'Listado actualizado' : 'Listado creado');
            onSaved();
        } catch (err) { toast.error(messageOf(err)); setBusy(false); }
    };

    return (
        <Dialog title={list ? 'Editar listado' : 'Crear listado'} onClose={onClose} footer={<>
            <button type="button" className={plainBtn} onClick={onClose}>Cancelar</button>
            <button type="submit" form="em-list-form" className={primaryBtn} disabled={busy || !name.trim()}>{busy ? 'Guardando…' : list ? 'Guardar cambios' : 'Crear listado'}</button>
        </>}>
            <form id="em-list-form" onSubmit={save} className="space-y-4">
                <div>
                    <label htmlFor="em-list-name" className="block text-sm font-bold text-gray-700 mb-1">Nombre</label>
                    <input id="em-list-name" autoFocus className={inputCls} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Ej: Socios activos 2026-2027" />
                </div>
                <div>
                    <label htmlFor="em-list-desc" className="block text-sm font-bold text-gray-700 mb-1">Descripción (opcional)</label>
                    <textarea id="em-list-desc" className={inputCls} rows={2} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Para qué se usa este listado" />
                </div>
                <label className="flex items-start gap-3 cursor-pointer">
                    <input type="checkbox" className="mt-0.5 w-4 h-4 rounded border-gray-300 text-rotary-blue" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
                    <span className="text-sm text-gray-700">Mostrarlo en la página de preferencias de los correos
                        <span className="block text-xs text-gray-500">Cualquier contacto podrá ver su nombre y entrar o salir de él. Déjalo sin marcar si es un listado interno.</span>
                    </span>
                </label>
            </form>
        </Dialog>
    );
};
export default ListDialog;
