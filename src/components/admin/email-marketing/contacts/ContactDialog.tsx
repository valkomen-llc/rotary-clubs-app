import React, { useState } from 'react';
import { toast } from 'sonner';
import Dialog from './Dialog';
import ListPicker from './ListPicker';
import { call, inputCls, messageOf, plainBtn, primaryBtn, type EmailContact, type EmailList } from './api';

type Text = 'email' | 'name' | 'lastName' | 'phone' | 'company' | 'title' | 'city' | 'country';
const FIELDS: { key: Text; label: string; type?: string; placeholder?: string }[] = [
    { key: 'name', label: 'Nombre' },
    { key: 'lastName', label: 'Apellidos' },
    { key: 'phone', label: 'Teléfono (opcional)', type: 'tel', placeholder: '+57 300 123 4567' },
    { key: 'company', label: 'Club / Empresa' },
    { key: 'title', label: 'Cargo' },
    { key: 'city', label: 'Ciudad' },
    { key: 'country', label: 'País' },
];

/** Crear o editar un contacto y decidir en qué listados está. */
const ContactDialog: React.FC<{
    contact: EmailContact | null; lists: EmailList[]; initialListIds?: string[];
    onClose: () => void; onSaved: () => void; onListsChanged: () => Promise<void> | void;
}> = ({ contact, lists, initialListIds = [], onClose, onSaved, onListsChanged }) => {
    const [form, setForm] = useState<Record<Text, string>>({
        email: contact?.email || '', name: contact?.name || '', lastName: contact?.lastName || '', phone: contact?.phone || '',
        company: contact?.company || '', title: contact?.title || '', city: contact?.city || '', country: contact?.country || '',
    });
    const [tags, setTags] = useState((contact?.tags || []).join('; '));
    const [listIds, setListIds] = useState<string[]>(() => {
        const own = new Set(lists.filter((l) => !l.isLinked).map((l) => l.id));
        return (contact ? contact.lists.map((l) => l.id) : initialListIds).filter((id) => own.has(id));
    });
    const [busy, setBusy] = useState(false);

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        try {
            const d = await call<{ restored?: boolean }>(contact ? `/contacts/${contact.id}` : '/contacts', contact ? 'PUT' : 'POST', { ...form, tags: tags.split(/[;,]/), listIds });
            toast.success(contact ? 'Contacto actualizado' : d.restored ? 'Contacto recuperado del archivo' : 'Contacto creado');
            onSaved();
        } catch (err) { toast.error(messageOf(err)); setBusy(false); }
    };

    return (
        <Dialog title={contact ? 'Editar contacto' : 'Crear contacto'} onClose={onClose} footer={<>
            <button type="button" className={plainBtn} onClick={onClose}>Cancelar</button>
            <button type="submit" form="em-contact-form" className={primaryBtn} disabled={busy || !form.email.trim()}>{busy ? 'Guardando…' : contact ? 'Guardar cambios' : 'Crear contacto'}</button>
        </>}>
            <form id="em-contact-form" onSubmit={save} className="space-y-4">
                <div>
                    <label htmlFor="em-c-email" className="block text-sm font-bold text-gray-700 mb-1">Correo electrónico</label>
                    <input id="em-c-email" type="email" autoFocus required className={inputCls} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="nombre@correo.org" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {FIELDS.map((f) => (
                        <div key={f.key}>
                            <label htmlFor={`em-c-${f.key}`} className="block text-sm font-bold text-gray-700 mb-1">{f.label}</label>
                            <input id={`em-c-${f.key}`} type={f.type || 'text'} className={inputCls} value={form[f.key]} maxLength={200} placeholder={f.placeholder} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                        </div>
                    ))}
                    <div>
                        <label htmlFor="em-c-tags" className="block text-sm font-bold text-gray-700 mb-1">Etiquetas</label>
                        <input id="em-c-tags" className={inputCls} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Separadas por ;" />
                    </div>
                </div>
                <div>
                    <p className="block text-sm font-bold text-gray-700 mb-1">Listados</p>
                    <ListPicker lists={lists} value={listIds} onChange={setListIds} onCreated={onListsChanged} />
                </div>
            </form>
        </Dialog>
    );
};
export default ContactDialog;
