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
