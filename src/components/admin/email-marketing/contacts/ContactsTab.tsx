import React, { useState } from 'react';
import { ListChecks, Users } from 'lucide-react';
import ContactDialog from './ContactDialog';
import ContactsPanel from './ContactsPanel';
import ImportDialog from './ImportDialog';
import ListDialog from './ListDialog';
import ListsPanel from './ListsPanel';
import { n, type EmailContact, type EmailList } from './api';

/**
 * Contactos y listados del sitio (v4.1472.0). Los listados los carga la página
 * porque la ventana de campaña usa los mismos.
 */
const ContactsTab: React.FC<{ lists: EmailList[]; listsLoading: boolean; reloadLists: () => Promise<void>; onSend: (listIds: string[]) => void; onChanged: () => void }> = ({ lists, listsLoading, reloadLists, onSend, onChanged }) => {
    const [view, setView] = useState<'lists' | 'contacts'>('lists');
    const [listId, setListId] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);
    const [listDialog, setListDialog] = useState<{ list: EmailList | null } | null>(null);
    const [contactDialog, setContactDialog] = useState<{ contact: EmailContact | null } | null>(null);
    const [importing, setImporting] = useState<string[] | null>(null);

    const changed = () => { reloadLists(); onChanged(); };
    const refresh = () => { setRefreshKey((k) => k + 1); changed(); };
    const current = listId ? [listId] : [];

    const tabs = [
        { key: 'lists' as const, label: `Listados (${n(lists.length)})`, icon: ListChecks },
        { key: 'contacts' as const, label: 'Contactos', icon: Users },
    ];
    return (
        <div>
            <div className="inline-flex bg-gray-100 rounded-lg p-1 mb-5">
                {tabs.map((t) => (
                    <button key={t.key} type="button" aria-pressed={view === t.key} onClick={() => { if (t.key === 'contacts' && view !== 'contacts') setListId(''); setView(t.key); }}
                        className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-md text-sm font-bold ${view === t.key ? 'bg-white text-rotary-blue shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                        <t.icon className="w-4 h-4" /> {t.label}
                    </button>
                ))}
            </div>

            {view === 'lists'
                ? <ListsPanel lists={lists} loading={listsLoading} onChanged={refresh} onOpen={(l) => { setListId(l.id); setView('contacts'); }} onEdit={(list) => setListDialog({ list })} onImport={(l) => setImporting([l.id])} onSend={onSend} />
                : <ContactsPanel lists={lists} listId={listId} onListId={setListId} refreshKey={refreshKey} onEdit={(contact) => setContactDialog({ contact })} onImport={() => setImporting(current)} onChanged={changed} onListsChanged={reloadLists} />}

            {listDialog && <ListDialog list={listDialog.list} onClose={() => setListDialog(null)} onSaved={() => { setListDialog(null); changed(); }} />}
            {contactDialog && <ContactDialog contact={contactDialog.contact} lists={lists} initialListIds={current} onClose={() => setContactDialog(null)} onSaved={() => { setContactDialog(null); refresh(); }} onListsChanged={reloadLists} />}
            {importing && <ImportDialog lists={lists} initialListIds={importing} onClose={() => setImporting(null)} onImported={refresh} onListsChanged={reloadLists} />}
        </div>
    );
};
export default ContactsTab;
