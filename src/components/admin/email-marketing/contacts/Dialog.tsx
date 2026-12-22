import React, { useEffect } from 'react';
import { X } from 'lucide-react';

/** Ventana del módulo de contactos. Se cierra con Escape o «×» (no al tocar fuera: se perdería lo escrito). */
const Dialog: React.FC<{ title: string; onClose: () => void; wide?: boolean; locked?: boolean; children: React.ReactNode; footer?: React.ReactNode }> = ({ title, onClose, wide, locked, children, footer }) => {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !locked) onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, locked]);
    return (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
            <div className={`bg-white rounded-2xl shadow-xl w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} max-h-[92vh] flex flex-col`}>
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                    <h2 className="text-lg font-black text-gray-800">{title}</h2>
                    <button type="button" onClick={onClose} disabled={locked} aria-label="Cerrar" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"><X className="w-5 h-5" /></button>
                </div>
                <div className="px-6 py-5 overflow-y-auto">{children}</div>
                {footer && <div className="px-6 py-4 border-t border-gray-100 flex flex-wrap justify-end gap-2">{footer}</div>}
            </div>
        </div>
    );
};
export default Dialog;
