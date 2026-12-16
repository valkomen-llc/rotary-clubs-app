// ════════════════════════════════════════════════════════════════════════════
// «Rotario ayuda a Rotario» — el editor del panel (v4.1387)
//
// NO es un módulo con base propia: escribe en el CMS de siempre
// (`ContentSection`, por `/admin/sections/batch-upsert`), una fila por bloque
// de la página `rotario-ayuda-a-rotario`, con las fotos y los documentos en la
// Biblioteca del sitio. La pantalla es un formulario dirigido por un esquema:
// agregar un campo es agregar una línea en `GROUPS`.
//
// Sólo existe para el sitio del Distrito 4281. Lo que no se ha guardado se
// muestra con el texto de fábrica (`SOLIDARITY_DEFAULTS`).
// ════════════════════════════════════════════════════════════════════════════

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
    ArrowDown, ArrowUp, CheckCircle2, ExternalLink, HeartHandshake, Image as ImageIcon,
    Loader2, Plus, Save, Trash2, Upload,
} from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout';
import MediaPicker from '../../components/admin/content-studio/MediaPicker';
import { useAuth } from '../../hooks/useAuth';
import { useClub } from '../../contexts/ClubContext';
import { uploadMediaFiles, IMAGE_ACCEPT, VIDEO_ACCEPT } from '../../lib/mediaUpload';
import { resolveEventVideo } from '../../lib/eventVideo';
import { leerJson } from '../../lib/leerJson';
import {
    SOLIDARITY_PAGE, SOLIDARITY_PATH, SECTION_KEYS, solidarityPublicUrl,
    mergeSolidarityContent, isSolidarityCampaignSite, solidarityPhase, daysUntilDeadline,
    needsDeadlineExtension, formatFechaLarga,
    type SolidarityContent, type SectionKey,
} from '../../lib/solidarityCampaign';

const API = import.meta.env.VITE_API_URL || '/api';
const DISTRICT_DOMAIN = 'rotary4281.org';
const authHeaders = (): Record<string, string> => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${localStorage.getItem('rotary_token')}`,
});

type FieldType = 'text' | 'textarea' | 'image' | 'video' | 'file' | 'date' | 'select' | 'bool';
type PickKind = 'image' | 'video';
interface FieldDef {
    key: string; label: string; type?: FieldType; help?: string;
    options?: { value: string; label: string }[]; rows?: number;
}
interface ListDef { key: string; label: string; itemLabel: string; fields: FieldDef[] }
interface GroupDef { section: SectionKey; title: string; description?: string; fields?: FieldDef[]; lists?: ListDef[] }

const TARJETA: FieldDef[] = [
    { key: 'titulo', label: 'Título' },
    { key: 'texto', label: 'Texto', type: 'textarea', rows: 2 },
];

const GROUPS: GroupDef[] = [
    {
        section: 'estado', title: 'Publicación y ciclo de vida',
        description: 'En borrador, la página sólo se abre con el botón «Vista previa» (el público ve «esta dirección no existe»). La fase «Automática» cierra la campaña sola cuando pasa la fecha límite.',
        fields: [
            { key: 'publicacion', label: 'Estado de publicación', type: 'select', options: [
                { value: 'borrador', label: 'Borrador (no visible al público)' },
                { value: 'publicada', label: 'Publicada' },
            ] },
            { key: 'fase', label: 'Fase de la campaña', type: 'select', options: [
                { value: 'auto', label: 'Automática, según la fecha límite' },
                { value: 'activa', label: 'Campaña activa' },
                { value: 'cerrada', label: 'Campaña cerrada (agradecimiento)' },
                { value: 'finalizada', label: 'Campaña finalizada (resultado oficial)' },
            ] },
            { key: 'cierreTitulo', label: 'Cierre: título del agradecimiento' },
            { key: 'cierreTexto', label: 'Cierre: mensaje', type: 'textarea', rows: 3 },
            { key: 'resultadoTitulo', label: 'Finalizada: título del resultado oficial', help: 'Sólo se muestra en la fase «finalizada». Escribir únicamente información oficial.' },
            { key: 'resultadoTexto', label: 'Finalizada: resultado y agradecimientos', type: 'textarea', rows: 4 },
            { key: 'informeUrl', label: 'Finalizada: informe de impacto (archivo)', type: 'file' },
        ],
    },
    {
        section: 'hero', title: '01 · Portada',
        fields: [
            { key: 'logo', label: 'Logotipo oficial de la campaña', type: 'image', help: 'Preferible en PNG o SVG con fondo transparente: va sobre azul.' },
            { key: 'etiqueta', label: 'Etiqueta superior' },
            { key: 'titulo', label: 'Título principal' },
            { key: 'descripcion', label: 'Descripción', type: 'textarea', rows: 3 },
            { key: 'ctaPrincipal', label: 'Botón principal' },
            { key: 'ctaSecundario', label: 'Botón secundario' },
            { key: 'ctaSecundarioUrl', label: 'Enlace del botón secundario (PDF u otra página)', type: 'file', help: 'Sube el PDF o pega un enlace https: el botón lo abrirá en una pestaña nueva. Vacío, el botón baja a «Nuestra causa».' },
            { key: 'video', label: 'Video bajo el título', type: 'video', help: 'Sube el video, elígelo de la Biblioteca o pega un enlace de YouTube o Vimeo. Se muestra con el mismo marco que el video institucional de Club Platform. Con video, la portada va centrada y la fotografía lateral no se muestra.' },
            { key: 'videoModo', label: 'Cómo se reproduce el video', type: 'select', options: [
                { value: 'reproductor', label: 'Reproductor: arranca solo y muestra los controles (pausa, línea de tiempo, volumen) al pasar el cursor' },
                { value: 'ambiente', label: 'Ambiente: arranca solo, en bucle y sin controles (sólo el botón de sonido)' },
            ] },
            { key: 'videoSonido', label: 'Sonido del video', type: 'select', help: 'Los navegadores no permiten que un video suene solo antes de que la persona toque la página: si llega desde un enlace, el video arranca en silencio y el sonido se enciende con su primer toque, clic o tecla. El botón de sonido queda siempre visible abajo a la derecha.', options: [
                { value: 'activado', label: 'Activado: con sonido y botón para silenciarlo' },
                { value: 'silencio', label: 'Silencio: sin sonido, botón para activarlo' },
            ] },
            { key: 'videoPortada', label: 'Portada del video (opcional)', type: 'image', help: 'Se ve mientras el video carga. En YouTube, sin portada se usa la del propio video.' },
            { key: 'videoTitulo', label: 'Título accesible del video', help: 'Lo que lee un lector de pantalla. Ej.: «Mensaje del Gobernador sobre la campaña».' },
            { key: 'imagen', label: 'Fotografía de la portada', type: 'image', help: 'Usar fotografías oficiales de la campaña. Sin foto ni video, la portada se muestra centrada sobre el azul institucional.' },
            { key: 'imagenAlt', label: 'Descripción de la fotografía (texto alternativo)' },
        ],
    },
    {
        section: 'aviso', title: '02 · Aviso de ampliación del plazo',
        description: 'Franja compacta debajo de la portada (sólo mientras la campaña está activa). Escribe {fecha_limite} donde deba ir la fecha límite: se reemplaza por la de «07 · Fechas importantes».',
        fields: [
            { key: 'visible', label: 'Mostrar el aviso de ampliación en la página', type: 'bool' },
            { key: 'etiqueta', label: 'Etiqueta superior' },
            { key: 'titulo', label: 'Título' },
            { key: 'descripcion', label: 'Descripción', type: 'textarea', rows: 3 },
            { key: 'destacado', label: 'Texto sobre la fecha' },
            { key: 'fechaDestacada', label: 'Fecha destacada', help: 'Déjalo en {fecha_limite} para que siempre coincida con la fecha límite.' },
            { key: 'frase', label: 'Frase de cierre' },
            { key: 'cta', label: 'Botón (baja a «¿Cómo puedes ayudar?»)' },
        ],
    },
    {
        section: 'causa', title: '03 · Sobre la campaña',
        fields: [
            { key: 'etiqueta', label: 'Etiqueta' },
            { key: 'titulo', label: 'Título' },
            { key: 'parrafos', label: 'Contenido', type: 'textarea', rows: 8, help: 'Una línea en blanco separa los párrafos.' },
            { key: 'frase', label: 'Frase destacada' },
            { key: 'imagen', label: 'Fotografía (debajo de la frase destacada)', type: 'image', help: 'Se muestra a la derecha, debajo de «Cada aporte es una manera de decirles…». Formato horizontal (4:3); se recorta para llenar el espacio.' },
            { key: 'imagenAlt', label: 'Descripción de la fotografía (texto alternativo)' },
        ],
    },
    {
        section: 'proposito', title: '04 · Nuestro propósito',
        fields: [{ key: 'etiqueta', label: 'Etiqueta' }, { key: 'titulo', label: 'Título' }],
        lists: [{ key: 'items', label: 'Propósitos', itemLabel: 'Propósito', fields: TARJETA }],
    },
    {
        section: 'participar', title: '05 · ¿Cómo puedes ayudar?',
        fields: [
            { key: 'etiqueta', label: 'Etiqueta' },
            { key: 'titulo', label: 'Título' },
            { key: 'descripcion', label: 'Descripción', type: 'textarea', rows: 3 },
            { key: 'monto', label: 'Valor del aporte' },
            { key: 'montoEtiqueta', label: 'Texto bajo el valor' },
            { key: 'nota', label: 'Nota sobre aportes adicionales', type: 'textarea', rows: 2 },
            { key: 'cta', label: 'Botón' },
        ],
        lists: [{ key: 'pasos', label: 'Pasos', itemLabel: 'Paso', fields: TARJETA }],
    },
    {
        section: 'reconocimiento', title: '06 · Reconocimiento a la solidaridad',
        fields: [
            { key: 'etiqueta', label: 'Etiqueta' },
            { key: 'titulo', label: 'Título' },
            { key: 'descripcion', label: 'Descripción', type: 'textarea', rows: 3 },
            { key: 'seleccion', label: 'Fecha de selección', help: 'Vacío mientras la administración distrital no la confirme: la página muestra «Próximamente».' },
            { key: 'nota', label: 'Condición de la selección', type: 'textarea', rows: 2 },
            { key: 'imagen', label: 'Imagen de la Conferencia', type: 'image', help: 'Recurso gráfico oficial de la Conferencia Villavicencio 2027.' },
            { key: 'imagenAlt', label: 'Descripción de la imagen (texto alternativo)' },
        ],
        lists: [{ key: 'items', label: 'Qué incluye', itemLabel: 'Elemento', fields: TARJETA }],
    },
    {
        section: 'fechas', title: '07 · Fechas importantes',
        fields: [
            { key: 'titulo', label: 'Título' },
            { key: 'limite', label: 'Fecha límite de reporte de aportes', type: 'date', help: 'ÚNICA fuente de la fecha de cierre: de ella salen el contador, el cierre automático (hora de Bogotá; el día completo cuenta como abierto) y cada {fecha_limite} de los textos.' },
        ],
        lists: [{ key: 'items', label: 'Línea de tiempo', itemLabel: 'Fecha', fields: [
            { key: 'titulo', label: 'Fecha' },
            { key: 'fecha', label: 'Fecha para el estado (opcional)', help: 'AAAA-MM-DD, AAAA-MM o {fecha_limite}. Vacío = «Por confirmar» (nunca aparece como realizado).' },
            { key: 'texto', label: 'Qué ocurre', type: 'textarea', rows: 2 },
        ] }],
    },
    {
        section: 'clubes', title: '08 · Información para clubes',
        fields: [
            { key: 'etiqueta', label: 'Etiqueta' },
            { key: 'titulo', label: 'Título' },
            { key: 'descripcion', label: 'Descripción', type: 'textarea', rows: 3 },
            { key: 'aclaracion', label: 'Aclaración sobre los aportes' },
            { key: 'codigosTitulo', label: 'Título del bloque de códigos de control' },
        ],
        lists: [
            { key: 'roles', label: 'Roles', itemLabel: 'Rol', fields: TARJETA },
            { key: 'codigos', label: 'Códigos de control (sin indicar cantidad por socio hasta que se confirme)', itemLabel: 'Tarjeta', fields: TARJETA },
        ],
    },
    {
        section: 'banco', title: '08 · Datos bancarios para consignaciones',
        description: 'La tarjeta con estos datos y el botón «Copiar número de cuenta» sólo aparecen en la página cuando se marcan como validados. No publicar listados de socios ni códigos de control.',
        fields: [
            { key: 'validado', label: 'Datos validados por la administración distrital: mostrarlos en la página', type: 'bool' },
            { key: 'entidad', label: 'Entidad bancaria' },
            { key: 'tipo', label: 'Tipo de cuenta' },
            { key: 'numero', label: 'Número de cuenta' },
            { key: 'titular', label: 'Titular' },
            { key: 'nit', label: 'NIT' },
        ],
    },
    {
        section: 'reporte', title: '08 · Reporte de aportes solidarios',
        description: 'Se muestra debajo de los datos bancarios, con un botón para copiar cada correo, «Copiar todos los correos» y «Enviar reporte de aportes» (abre el correo del tesorero). La página no recibe soportes ni guarda datos de aportantes.',
        fields: [
            { key: 'titulo', label: 'Título' },
            { key: 'descripcion', label: 'Descripción', type: 'textarea', rows: 2 },
            { key: 'requisitos', label: 'Qué debe enviar el tesorero (uno por línea)', type: 'textarea', rows: 3 },
            { key: 'correosTitulo', label: 'Texto sobre los correos' },
            { key: 'correos', label: 'Correos autorizados (uno por línea)', type: 'textarea', rows: 3 },
            { key: 'asunto', label: 'Asunto del botón «Enviar reporte de aportes»' },
        ],
    },
    {
        section: 'faq', title: '09 · Preguntas frecuentes',
        fields: [{ key: 'titulo', label: 'Título' }],
        lists: [{ key: 'items', label: 'Preguntas', itemLabel: 'Pregunta', fields: [
            { key: 'pregunta', label: 'Pregunta' }, { key: 'respuesta', label: 'Respuesta', type: 'textarea', rows: 4 },
        ] }],
    },
    {
        section: 'documentos', title: '10 · Documentación oficial',
        description: 'Cada documento necesita un archivo real subido aquí. Sin documentos, el bloque no se muestra al público. El primero de la lista es el botón principal. No publicar presentaciones con fechas anteriores a la ampliación del plazo.',
        fields: [{ key: 'titulo', label: 'Título' }],
        lists: [
            { key: 'items', label: 'Documentos', itemLabel: 'Documento', fields: [
                { key: 'titulo', label: 'Nombre' },
                { key: 'descripcion', label: 'Descripción' },
                { key: 'url', label: 'Archivo (PDF, PPTX…)', type: 'file' },
            ] },
            { key: 'retirados', label: 'Retirados del público (fechas anteriores a la ampliación; no se muestran). Para reponer uno, cópialo a «Documentos» con su versión corregida.', itemLabel: 'Retirado', fields: [
                { key: 'titulo', label: 'Nombre' },
                { key: 'descripcion', label: 'Descripción' },
                { key: 'url', label: 'Archivo', type: 'file' },
            ] },
        ],
    },
    {
        section: 'cierre', title: '11 · Cierre y llamado a la acción',
        fields: [
            { key: 'titulo', label: 'Título' },
            { key: 'descripcion', label: 'Descripción', type: 'textarea', rows: 3 },
            { key: 'frase', label: 'Frase destacada' },
            { key: 'ctaPrincipal', label: 'Botón principal (abre el formulario de contacto)', help: 'Abre una ventana con el formulario; cada mensaje llega a «Contactos & Leads» con el origen «Rotario ayuda a Rotario».' },
            { key: 'ctaSecundario', label: 'Botón de compartir' },
            { key: 'lema', label: 'Lema' },
            { key: 'firma', label: 'Cierre institucional', type: 'textarea', rows: 2, help: 'Cada salto de línea es un renglón aparte; escríbelo en una sola línea para que salga en un renglón.' },
        ],
    },
    {
        section: 'seo', title: 'SEO y tarjeta para compartir',
        description: '{fecha_limite} se reemplaza por la fecha límite, también en la tarjeta que ven WhatsApp, Facebook y LinkedIn.',
        fields: [
            { key: 'titulo', label: 'Título de la página (meta title)' },
            { key: 'descripcion', label: 'Descripción (meta description)', type: 'textarea', rows: 2 },
            { key: 'ogTitulo', label: 'Título al compartir (Open Graph)' },
            { key: 'ogDescripcion', label: 'Descripción al compartir (Open Graph)', type: 'textarea', rows: 2 },
            { key: 'imagen', label: 'Imagen al compartir (1200 × 630 px)', type: 'image', help: 'Sin imagen se usa la tarjeta institucional de fábrica.' },
        ],
    },
];

const INPUT = 'mt-1.5 w-full rounded-xl border-2 border-transparent bg-gray-50 px-4 py-2.5 text-sm font-medium outline-none transition-all focus:border-rotary-blue/30 focus:bg-white';
const LABEL = 'text-xs font-bold uppercase tracking-wider text-gray-500';
const SMALL_BTN = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50';

interface FieldProps {
    field: FieldDef;
    value: any;
    onChange: (value: any) => void;
    clubId: string;
    onPickImage: (apply: (url: string) => void, kind?: PickKind) => void;
}

/** Un campo del esquema. Declarado FUERA de la página: dentro perdería el foco en cada letra. */
function FieldInput({ field, value, onChange, clubId, onPickImage }: FieldProps) {
    const [uploading, setUploading] = useState(false);
    const fileRef = useRef<HTMLInputElement | null>(null);
    const type = field.type || 'text';

    const upload = async (files: FileList | null) => {
        if (!files?.length) return;
        setUploading(true);
        try {
            const { uploaded, failed } = await uploadMediaFiles([files[0]], { clubId });
            failed.forEach(f => toast.error(`${f.name}: ${f.reason}`));
            if (uploaded[0]?.url) onChange(uploaded[0].url);
        } finally {
            setUploading(false);
            if (fileRef.current) fileRef.current.value = '';
        }
    };

    if (type === 'bool') {
        return (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-amber-50 p-4">
                <input type="checkbox" checked={!!value} onChange={e => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 rounded" />
                <span className="text-sm font-semibold text-gray-800">{field.label}</span>
            </label>
        );
    }

    return (
        <label className="block">
            <span className={LABEL}>{field.label}</span>
            {type === 'textarea' && (
                <textarea rows={field.rows || 3} value={value ?? ''} onChange={e => onChange(e.target.value)} className={INPUT} />
            )}
            {type === 'select' && (
                <select value={value ?? ''} onChange={e => onChange(e.target.value)} className={INPUT}>
                    {(field.options || []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
            )}
            {(type === 'text' || type === 'date') && (
                <input type={type} value={value ?? ''} onChange={e => onChange(e.target.value)} className={INPUT} />
            )}
            {(type === 'image' || type === 'video' || type === 'file') && (
                <span className="mt-1.5 flex flex-wrap items-center gap-2">
                    {type === 'image' && value && (
                        <img src={value} alt="" className="h-12 w-12 rounded-lg border border-gray-200 bg-gray-100 object-contain" />
                    )}
                    <input
                        type="url" value={value ?? ''} onChange={e => onChange(e.target.value)}
                        placeholder="https://…" className={`${INPUT} mt-0 min-w-[200px] flex-1`}
                    />
                    <input
                        ref={fileRef} type="file" className="hidden"
                        accept={type === 'image' ? IMAGE_ACCEPT : type === 'video' ? VIDEO_ACCEPT : '.pdf,.pptx,.ppt,.docx,.doc,.xlsx,.zip,.png,.jpg,.jpeg'}
                        onChange={e => upload(e.target.files)}
                    />
                    <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className={SMALL_BTN}>
                        {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Subir
                    </button>
                    {(type === 'image' || type === 'video') && (
                        <button type="button" onClick={() => onPickImage(onChange, type)} className={SMALL_BTN}>
                            <ImageIcon className="h-3.5 w-3.5" /> Biblioteca
                        </button>
                    )}
                    {value && (
                        <button type="button" onClick={() => onChange('')} className={SMALL_BTN} aria-label={`Quitar ${field.label}`}>
                            <Trash2 className="h-3.5 w-3.5" /> Quitar
                        </button>
                    )}
                </span>
            )}
            {type === 'video' && value && !resolveEventVideo({ url: String(value) }) && (
                <span className="mt-1 block text-xs font-semibold text-amber-700">Este enlace no es compatible: usa YouTube, Vimeo o un video de la Biblioteca. Así no se mostrará en la página.</span>
            )}
            {field.help && <span className="mt-1 block text-xs text-gray-500">{field.help}</span>}
        </label>
    );
}

interface ListProps {
    list: ListDef;
    items: any[];
    onChange: (items: any[]) => void;
    clubId: string;
    onPickImage: (apply: (url: string) => void, kind?: PickKind) => void;
}

function ListEditor({ list, items, onChange, clubId, onPickImage }: ListProps) {
    const patch = (i: number, key: string, value: any) => onChange(items.map((it, j) => (j === i ? { ...it, [key]: value } : it)));
    const move = (i: number, d: number) => {
        const j = i + d;
        if (j < 0 || j >= items.length) return;
        const next = [...items];
        [next[i], next[j]] = [next[j], next[i]];
        onChange(next);
    };
    const blank = () => Object.fromEntries(list.fields.map(f => [f.key, '']));

    return (
        <div>
            <p className={LABEL}>{list.label}</p>
            <div className="mt-2 space-y-3">
                {items.map((item, i) => (
                    <div key={i} className="rounded-xl border border-gray-200 p-4">
                        <div className="mb-3 flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-gray-400">{list.itemLabel} {i + 1}</span>
                            <span className="flex gap-1">
                                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className={SMALL_BTN} aria-label="Subir"><ArrowUp className="h-3.5 w-3.5" /></button>
                                <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} className={SMALL_BTN} aria-label="Bajar"><ArrowDown className="h-3.5 w-3.5" /></button>
                                <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className={SMALL_BTN} aria-label="Eliminar"><Trash2 className="h-3.5 w-3.5 text-red-600" /></button>
                            </span>
                        </div>
                        <div className="grid gap-3 md:grid-cols-2">
                            {list.fields.map(f => (
                                <div key={f.key} className={f.type === 'textarea' || f.type === 'file' ? 'md:col-span-2' : ''}>
                                    <FieldInput field={f} value={item?.[f.key]} onChange={v => patch(i, f.key, v)} clubId={clubId} onPickImage={onPickImage} />
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
            <button type="button" onClick={() => onChange([...items, blank()])} className={`${SMALL_BTN} mt-3`}>
                <Plus className="h-3.5 w-3.5" /> Agregar {list.itemLabel.toLowerCase()}
            </button>
        </div>
    );
}

const FASE_LABEL: Record<string, string> = { activa: 'Campaña activa', cerrada: 'Campaña cerrada', finalizada: 'Campaña finalizada' };

const RotarioAyudaARotarioAdmin: React.FC = () => {
    const { user } = useAuth();
    const { club } = useClub();
    const esPlataforma = (user as any)?.role === 'administrator';

    const [siteId, setSiteId] = useState('');
    const [siteHost, setSiteHost] = useState('');
    const [resolved, setResolved] = useState(false);
    const [content, setContent] = useState<SolidarityContent>(() => mergeSolidarityContent(null));
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [dirty, setDirty] = useState(false);
    // v4.1453 — Lo guardado era anterior a la ampliación del plazo y se actualizó al leer.
    const [migrated, setMigrated] = useState(false);
    const [picker, setPicker] = useState<{ apply: (url: string) => void; kind: PickKind } | null>(null);

    // ── A qué sitio se escribe: SIEMPRE al del Distrito 4281 ──
    // Si el panel ya está en ese sitio, es el suyo. El administrador de la
    // plataforma lo abre desde el panel central, así que se resuelve por dominio.
    useEffect(() => {
        let cancel = false;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        (async () => {
            try {
                if (isSolidarityCampaignSite(club, window.location.hostname) && (club as any)?.id) {
                    if (!cancel) { setSiteId((club as any).id); setSiteHost((club as any).domain || ''); }
                    return;
                }
                if (!esPlataforma) return;
                const res = await fetch(`${API}/clubs/by-domain?domain=${DISTRICT_DOMAIN}`, { signal: controller.signal });
                const { data } = await leerJson<{ id?: string }>(res);
                if (!cancel && res.ok && data?.id) { setSiteId(data.id); setSiteHost(DISTRICT_DOMAIN); }
            } catch { /* sin sitio resuelto la pantalla lo dice */ } finally {
                clearTimeout(timer);
                if (!cancel) setResolved(true);
            }
        })();
        return () => { cancel = true; controller.abort(); clearTimeout(timer); };
    }, [club, esPlataforma]);

    const load = useCallback(async () => {
        if (!siteId) return;
        setLoading(true);
        try {
            const res = await fetch(`${API}/admin/sections?page=${SOLIDARITY_PAGE}&clubId=${encodeURIComponent(siteId)}`, { headers: authHeaders() });
            const { data: rows } = await leerJson<any[]>(res);
            if (!res.ok || !Array.isArray(rows)) throw new Error();
            const mapped: Record<string, any> = {};
            for (const row of rows) {
                // Con sesión de plataforma la consulta puede traer filas de otros
                // sitios si el filtro faltara: se toma sólo lo de ÉSTE.
                if (row.clubId !== siteId) continue;
                try { mapped[row.section] = typeof row.content === 'string' ? JSON.parse(row.content) : row.content; } catch { /* fila ilegible: fábrica */ }
            }
            setContent(mergeSolidarityContent(mapped));
            const needs = needsDeadlineExtension(mapped);
            setMigrated(needs);
            setDirty(needs);
        } catch {
            toast.error('No pudimos cargar el contenido guardado de la campaña.');
        } finally {
            setLoading(false);
        }
    }, [siteId]);
    useEffect(() => { load(); }, [load]);

    const setField = (section: SectionKey, key: string, value: any) => {
        setContent(prev => ({ ...prev, [section]: { ...(prev[section] as any), [key]: value } }));
        setDirty(true);
    };

    const save = async (override?: SolidarityContent) => {
        if (!siteId) return;
        const data = override || content;
        setSaving(true);
        try {
            const res = await fetch(`${API}/admin/sections/batch-upsert`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    clubId: siteId,
                    sections: SECTION_KEYS.map(section => ({ page: SOLIDARITY_PAGE, section, content: data[section] })),
                }),
            });
            if (!res.ok) throw new Error();
            if (override) setContent(override);
            setDirty(false);
            setMigrated(false);
            toast.success('Campaña guardada. Los cambios pueden tardar hasta un minuto en verse al compartir el enlace.');
        } catch {
            toast.error('No pudimos guardar los cambios. Intenta de nuevo.');
        } finally {
            setSaving(false);
        }
    };

    const onPickImage = useCallback((apply: (url: string) => void, kind: PickKind = 'image') => setPicker({ apply, kind }), []);

    const publicada = content.estado.publicacion === 'publicada';
    const fase = solidarityPhase(content);
    const dias = daysUntilDeadline(content.fechas.limite);
    const publicUrl = solidarityPublicUrl({ domain: siteHost });

    return (
        <AdminLayout>
            <div className="space-y-6">
                <header className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-rotary-blue text-white"><HeartHandshake className="h-5 w-5" /></span>
                        <div>
                            <h1 className="text-2xl font-black text-gray-900">Rotario ayuda a Rotario</h1>
                            <p className="text-sm text-gray-500">Campaña solidaria del Distrito 4281 · página pública <span className="font-mono">{SOLIDARITY_PATH}</span></p>
                        </div>
                    </div>
                    {siteId && (
                        <div className="flex flex-wrap items-center gap-2">
                            <a href={publicada ? publicUrl : `${publicUrl}?vista-previa=1`} target="_blank" rel="noopener noreferrer" className={SMALL_BTN}>
                                <ExternalLink className="h-3.5 w-3.5" /> {publicada ? 'Ver página' : 'Vista previa'}
                            </a>
                            <button type="button" onClick={() => save()} disabled={saving || loading || !dirty}
                                className="inline-flex items-center gap-2 rounded-xl bg-rotary-blue px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Guardar cambios
                            </button>
                        </div>
                    )}
                </header>

                {!siteId && resolved && (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
                        Esta campaña pertenece al sitio de Rotary Distrito 4281 y sólo se administra desde ese sitio.
                    </div>
                )}

                {siteId && loading && (
                    <div className="flex items-center gap-2 p-8 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando la campaña…</div>
                )}

                {siteId && !loading && !publicada && (
                    // v4.1400 — La «Fase» (activa / cerrada) NO publica la página: se confundían.
                    <div role="alert" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-5">
                        <div className="text-sm text-amber-900">
                            <p className="text-base font-black">La página está en BORRADOR: el público no la ve.</p>
                            <p className="mt-1">Quien entra a {publicUrl.replace(/^https?:\/\//, '')} ve «Esta dirección no existe». La «Fase de la campaña» no la publica: lo hace el «Estado de publicación».</p>
                        </div>
                        <button type="button" disabled={saving}
                            onClick={() => save({ ...content, estado: { ...content.estado, publicacion: 'publicada' } })}
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Publicar ahora
                        </button>
                    </div>
                )}

                {siteId && !loading && migrated && (
                    <div role="status" className="rounded-2xl border-2 border-blue-200 bg-blue-50 p-5 text-sm text-blue-900">
                        <p className="text-base font-black">Ampliación del plazo aplicada: nueva fecha límite {formatFechaLarga(content.fechas.limite)}.</p>
                        <p className="mt-1">El contenido guardado tenía las fechas anteriores. La página pública ya muestra las nuevas; pulsa «Guardar cambios» para dejarlas guardadas. Los documentos publicados antes de la ampliación quedaron en «Retirados del público».</p>
                    </div>
                )}

                {siteId && !loading && (
                    <>
                        <div className="flex flex-wrap gap-2 text-xs font-bold">
                            <span className={`rounded-full px-3 py-1.5 ${publicada ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                {publicada ? 'Publicada' : 'Borrador: no visible al público'}
                            </span>
                            <span className="rounded-full bg-blue-50 px-3 py-1.5 text-rotary-blue">
                                {FASE_LABEL[fase]}{content.estado.fase === 'auto' ? ' (automática)' : ''}
                            </span>
                            {fase === 'activa' && dias !== null && dias >= 0 && (
                                <span className="rounded-full bg-gray-100 px-3 py-1.5 text-gray-700">{dias === 0 ? 'Hoy vence el plazo' : `${dias} día${dias === 1 ? '' : 's'} para la fecha límite`}</span>
                            )}
                            <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 ${content.banco.validado ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}>
                                {content.banco.validado && <CheckCircle2 className="h-3.5 w-3.5" />}
                                {content.banco.validado ? 'Datos bancarios validados' : 'Datos bancarios sin validar: ocultos'}
                            </span>
                        </div>

                        {GROUPS.map(group => (
                            <section key={group.section} className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
                                <h2 className="text-lg font-black text-gray-900">{group.title}</h2>
                                {group.description && <p className="mt-1 text-sm text-gray-500">{group.description}</p>}
                                <div className="mt-5 grid gap-4 lg:grid-cols-2">
                                    {(group.fields || []).map(f => (
                                        <div key={f.key} className={f.type === 'textarea' || f.type === 'image' || f.type === 'video' || f.type === 'file' || f.type === 'bool' ? 'lg:col-span-2' : ''}>
                                            <FieldInput
                                                field={f}
                                                value={(content[group.section] as any)[f.key]}
                                                onChange={v => setField(group.section, f.key, v)}
                                                clubId={siteId}
                                                onPickImage={onPickImage}
                                            />
                                        </div>
                                    ))}
                                </div>
                                {(group.lists || []).map(list => (
                                    <div key={list.key} className="mt-6">
                                        <ListEditor
                                            list={list}
                                            items={((content[group.section] as any)[list.key] || []) as any[]}
                                            onChange={items => setField(group.section, list.key, items)}
                                            clubId={siteId}
                                            onPickImage={onPickImage}
                                        />
                                    </div>
                                ))}
                            </section>
                        ))}

                        <div className="flex justify-end">
                            <button type="button" onClick={() => save()} disabled={saving || !dirty}
                                className="inline-flex items-center gap-2 rounded-xl bg-rotary-blue px-6 py-3 text-sm font-bold text-white shadow-lg disabled:opacity-50">
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                {dirty ? 'Guardar cambios' : 'Sin cambios pendientes'}
                            </button>
                        </div>
                    </>
                )}
            </div>

            <MediaPicker
                isOpen={!!picker}
                mediaType={picker?.kind || 'image'}
                onClose={() => setPicker(null)}
                maxSelection={1}
                allowUpload
                onSelect={(items: any) => {
                    const url = Array.isArray(items) ? items[0]?.url : items?.url;
                    if (url && picker) picker.apply(url);
                    setPicker(null);
                }}
            />
        </AdminLayout>
    );
};

export default RotarioAyudaARotarioAdmin;
