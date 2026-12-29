# Clubes de My Rotary en el CRM — v4.1486

Pedido: listas de clubes de otras ubicaciones (ej. Miami), con toda la ficha de
My Rotary, el enlace guardado y un botón para actualizarla cuando cambie el
período. Está en Comunicaciones CRM → **Clubes** (administrador o superadmin).

| Pieza | Archivo |
|---|---|
| Criterio puro: campos, enlaces, cambios, filtros, período (lo usa también la pantalla) | `server/lib/rotaryClubCardSpec.js` + `.d.ts` |
| Lectura del enlace y de la captura | `server/lib/rotaryClubReader.js` |
| Tabla `RotaryClubCard`, catálogo, contactos | `server/lib/rotaryClubCards.js` |
| Rutas `/api/crm/rotary-clubs…` | `server/controllers/crm/rotary-clubs.controller.js` |
| Listas (`kind: 'rotary_clubs'`) | `server/lib/crmSmartLists.js` |
| Pantalla | `src/components/admin/crm/clubs/` |
| Prueba | `npm run test:crm:rotary-clubs` (con `FAIR_E2E_DATABASE_URL` local, también la base) |

## Reglas

- **El enlace es la fuente; la captura, el respaldo.** Se pide a
  `my-api.rotary.org/api/domui/organizationwf/getOrganization?id=<uuid>` lo que
  la página pública carga sin sesión. No es una API documentada: puede cambiar.
  Host fijo, sin redirecciones, tope de 12 s, de a un club y sólo cuando alguien
  lo pide. **Si My Rotary lo impide no se busca cómo rodearlo**: se dice.
- **Sólo se guarda lo que la ficha muestra.** La respuesta trae además correos
  secundarios y la clave de la reunión virtual; `cardFromMyRotary` los descarta.
  Los directivos no se piden.
- **Importar una lista (v4.1487).** «Importar N clubes» lee y guarda en un paso
  los clubes NUEVOS leídos de su enlace. No se guarda solo: lo que ya existía
  (`existing`), lo incompleto y toda captura; quedan «por revisar». Va de a uno,
  se puede detener y se frena solo tras 4 fallos seguidos. `parseClubLinks`
  separa enlaces pegados sin espacio, y al pegar una tabla se leen los `href`.
- **Lo demás no se guarda sin revisión.** Un enlace leído de una captura sólo vale si
  al abrirlo sale el MISMO club; si no, se pide pegarlo.
- **El club vive una vez**, en el Catálogo Maestro. Se reconoce por nº de club o
  por nombre dentro de su distrito. Uno nuevo entra `externo` (ver
  `catalogo-maestro-de-clubes.md`); de uno propio sólo se completa su nº.
- **Lo corregido a mano (`locked`) no se pisa**: al actualizar sale sin marcar.
- **La ciudad es la de la reunión**: «Lugar» sólo dice el estado. La cercanía
  usa las coordenadas de la reunión; el centro es el promedio de los clubes
  cargados de esa ciudad y queda FIJO en la regla.
- **Historial**: `ClubCatalogChange`, acciones `my_rotary_*`.
- **Contactos**: el que creó la ficha (`metadata.rotaryCardId`) sigue sus datos;
  uno que ya existía con ese correo o teléfono se reutiliza sin tocarlo, también
  si está de baja. El vínculo por sitio está en `RotaryClubCard.contacts`. Dos
  clubes con el mismo teléfono comparten contacto.
- Un club dado de baja no entra en las listas. Uno sin correo ni teléfono válido
  se cuenta aparte.
- WhatsApp: Meta no entrega marketing a +1 (v4.1363). Para EE. UU., correo.
