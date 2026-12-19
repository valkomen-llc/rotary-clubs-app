<!-- Léelo ANTES de tocar el carrusel «Programación del evento» de la ficha pública o su editor en Multimedia. -->

# Programación del evento — v4.1457.0

Pedido del comité (XII Feria de Proyectos, Valledupar 2027): duplicar el
carrusel de la galería de la ficha y ponerlo encima de «¿Por qué asistir…?»
(que vive en el contenido HTML del evento), con título propio y sus propias
imágenes, para publicar la programación.

| Pieza | Archivo |
|---|---|
| Criterio puro (normalizar, qué se publica) | `src/lib/eventSchedule.ts` |
| Sección pública | `src/components/EventScheduleSection.tsx` (usa `MediaGallery`, el MISMO carrusel de la galería) |
| Posición en la ficha | `src/pages/EventoDetalle.tsx`: galería → hoteles → **programación** → `htmlContent` |
| Editor | `EventScheduleEditor` en `src/pages/admin/Events.tsx` (pestaña Multimedia), reutiliza `GalleryManager` (con `label`) |
| Permiso | `server/routes/calendar.js`: `schedule` en `METADATA_KEYS_BY_CAPABILITY.media` |
| Pruebas | `npm run test:event-schedule` (en `prebuild`) |

**Sin tablas nuevas.** `CalendarEvent.metadata.schedule = { enabled, title,
description, images: string[], ratio }`. Las imágenes se suben por el mismo
`/calendar/events/upload-image` de la galería, se eligen de la Biblioteca o se
pegan por URL.

## Reglas

- Apagado, sin imágenes o sin `schedule` → la ficha no pinta nada.
- Título vacío → «Programación del evento». Sólo URLs `http(s)` o rutas
  absolutas; tope 40 imágenes; proporción de lista cerrada (horizontal de
  fábrica, como la galería; vertical para afiches). El visor siempre muestra la
  imagen entera.
- Es genérico: cualquier evento puede usarlo, no sólo la Feria.

## v4.1458 — Una diapositiva 16:9 a la vez

Pedido: la programación son tablas; en el mosaico de tres no se leían. Ahora
`layout` (`single` de fábrica | `mosaic`):

- `single` → `src/components/ScheduleSlider.tsx`: UNA diapositiva a todo el
  ancho de la columna del contenido, en un marco FIJO `aspect-video` (16:9),
  «1 de N» con flechas debajo, flechas sobre la imagen, teclado, deslizar y
  «Ampliar» a pantalla completa.
- **Adaptar a 16:9 = mostrar la imagen COMPLETA dentro del marco**
  (`object-contain` sobre blanco), nunca recortar: son tablas y se perdería
  información. El marco no cambia de alto entre diapositivas (la prueba en
  navegador midió 805 × 453 con una 4:3 y con una vertical). Los archivos no se
  modifican. Ideal para que llenen el marco: 1920 × 1080 px.
- `mosaic` → el `MediaGallery` de siempre, con su proporción.
- Lo guardado sin `layout` (v4.1457) pasa a `single` al leer.

## v4.1459 — Imagen de introducción

`metadata.schedule.introImage` (+ `introAlt`): una imagen INDEPENDIENTE de las
diapositivas, arriba del carrusel (después del título y la descripción), a todo
el ancho y completa (`w-full h-auto`, sin forzar 16:9 ni recortar). Se sube con
el `ImageUploader` del panel (`noCrop`). Con sólo la introducción, la sección ya
se muestra (sin carrusel). Sólo URLs válidas.

## v4.1460 — «No se ve en la página pública»

Reporte del cliente tras v4.1459. El servidor y la ficha estaban bien
(`schedule` viaja entero, el detalle público es `no-store`). Dos huecos del
panel:

- `ImageUploader` (portada e introducción) sube por la FUNCIÓN
  (`/calendar/events/upload-image`, tope de cuerpo de Vercel ≈ 4,5 MB) y, si la
  respuesta no traía `url`, no hacía NADA. Ahora lee con `leerJson` y explica el
  motivo (tamaño o error del servidor).
- Los cambios del evento sólo se publican con «Guardar todos los cambios»: el
  editor de la programación lo avisa.

## v4.1461 — Dos versiones de idioma: español e internacional

`metadata.schedule.intl = { title, description, introImage, introAlt, images }`.
Lo de la raíz es la versión en ESPAÑOL; `intl` la INTERNACIONAL (rotulada en
inglés). Presentación (`layout`, `ratio`) y `enabled` son comunes.

- **Criterio**: el de `src/lib/audienceAssets.ts` (`isNationalLang`), binario y
  por IDIOMA ACTIVO: `es`/`es-CO` → español; cualquier otro (en, fr, pt, de, it,
  ja, ko) → internacional. `publicScheduleView(raw, lang)`; la ficha lo llama
  con `useLang().lang`.
- **Nunca un hueco** (la regla de `pickLocalizedAsset`): sin internacional, los
  demás idiomas ven la española; a la internacional parcial le falta una pieza
  → se toma de la española (imágenes e introducción por separado; título por
  defecto «Event program»). Con las dos versiones cargadas, el sitio en español
  NUNCA ve las imágenes en inglés. Si sólo existe la internacional, el español
  la muestra antes que dejar el bloque vacío.
- Editor: pestañas «🇨🇴 Español (Colombia)» / «🌎 Internacional» con el mismo
  `ScheduleVersionFields` (declarado FUERA del editor por la regla del foco).
- La prueba empaqueta `eventSchedule.ts` con esbuild (importa `audienceAssets`).
