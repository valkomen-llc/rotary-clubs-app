// v4.1405 — Botón «QR» junto al nombre del proyecto en «Proyectos postulados»,
// al lado de la insignia «EN ✓». Sin columna nueva: la tabla no se ensancha.
// Azul cuando la ficha está publicada; gris cuando el código existe (o aún no
// se ha emitido) pero el contenido no está publicado.
import { QrCode } from 'lucide-react';
import type { PublicLinkCompact } from '../../../../lib/projectPublic';

const ProjectQrButton = ({ link, project, onOpen }: { link: PublicLinkCompact | null | undefined; project: string; onOpen: () => void }) => {
    const live = link?.state === 'published' || link?.state === 'historic';
    const estado = link ? link.stateLabel : 'Sin generar';
    return (
        <button type="button" onClick={onOpen}
            title={`Código QR del proyecto · ${estado}`}
            aria-label={`Código QR del proyecto ${project} (${estado})`}
            className={`ml-1.5 inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 align-middle text-[10px] font-extrabold leading-none ring-1 focus:outline-none focus-visible:ring-2 ${live
                ? 'bg-blue-50 text-blue-800 ring-blue-300 hover:bg-blue-100 focus-visible:ring-blue-600'
                : 'bg-white text-slate-500 ring-slate-300 hover:bg-slate-50 focus-visible:ring-slate-500'}`}>
            <QrCode size={11} aria-hidden="true" /> QR
        </button>
    );
};

export default ProjectQrButton;
