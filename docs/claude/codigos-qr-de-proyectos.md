<!-- Léelo ANTES de tocar el código QR de un proyecto de la Feria, su ficha pública /p/:code, la publicación, las descargas del lote o su analítica. -->

## Códigos QR y ficha pública de los proyectos de la Feria — v4.1405 (publicable sin aprobación y en lote: v4.1420; publicación automática al primer escaneo: v4.1421)

Pedido para la XII Feria (Valledupar 2027), como parte permanente del
ecosistema: un código QR por proyecto que lleve a una ficha pública bilingüe,
para pendones, mesas, catálogos y presentaciones, con descargas en lote y
analítica.

### Diagnóstico (lo que había)

- **No existía ninguna ficha pública de los proyectos de la Feria.** `/proyectos/:id`
  es de Gestión de Proyectos (`Project`), otra entidad. Ningún endpoint público
  leía `ProjectFairSubmission` salvo el estado del pago del wizard.
- El estado del proyecto (`workflowStatus`) es administrativo; no había
  «publicado». La traducción inglesa verificada por Cadre (v4.1356) existía,
  pero sólo para las fichas PDF.
- Los QR de los enlaces inteligentes (v4.1278) ya traían el render (`qrRender.ts`,
  librería `qrcode`), la detección de bots y el visitante seudónimo sin IP.
  Se REUTILIZAN; no hay un segundo generador.

### Archivos

| Archivo | Qué es |
|---|---|
| `server/lib/projectPublicSpec.js` | El CRITERIO, puro: forma del código, URL del QR, estado público, quién puede publicar, lista BLANCA de lo publicado, versión inglesa verificada campo a campo, idioma, atribución del origen |
| `server/lib/ensureProjectPublicSchema.js` | Las 5 tablas (`OWNED_COLUMNS`) |
| `server/lib/projectPublicStore.js` | `loadPublicLinksCompact` (botón de cada fila; aparte para no crear un import circular con `projectFairAdminController.js`) |
| `server/controllers/projectFairPublicController.js` | Endpoints públicos y administrativos |
| `src/lib/projectPublic.ts` | Tipos, peticiones, nombres de archivo del ZIP, CSV |
| `src/lib/projectQrAssets.ts` | QR PNG/SVG (mismo `qrRender`), ficha imprimible en lienzo, PDF multipágina, ZIP |
| `src/components/admin/feria/qr/` | `ProjectQrButton` (chip «QR»), `ProjectQrModal`, `QrBulkMenu` (+ analítica de la edición) |
| `src/pages/ProyectoFeriaPublico.tsx` | La ficha pública `/p/:code` |

Endpoints (router de la Feria, ya montado en `api/index.js`):
públicos `GET /public/p/:code`, `POST /public/p/:code/evento`,
`POST /public/p/:code/contacto`; administrativos
`GET /admin/postulaciones/:id/publicacion`, `…/publicacion/analitica`,
`POST …/publicacion/publicar|retirar`, `PUT …/publicacion/opciones`,
`GET /admin/publicacion/vista-previa/:code`, `POST /admin/publicacion/codigos`,
`POST /admin/publicacion/descargas`, `GET /admin/publicacion/analitica`.

### Reglas durables

- **⚠️ EL CÓDIGO NO CAMBIA NUNCA.** Se emite una vez (`ensureLink`) y se guarda en
  `ProjectFairPublicLink.code`, único en toda la plataforma con índice NO
  parcial: un código emitido está impreso y no se reutiliza. De fábrica es la
  referencia del proyecto (`FP-JLDHLN`); si otra fila ya la usa
  (`publicRef` NO tiene índice único), se genera otro con el mismo alfabeto.
  Renombrar, editar, cambiar presupuesto o verificar la traducción no lo tocan.
- **El QR codifica `https://<dominio de la Feria>/p/<código>?src=qr`.** El dominio
  sale de `CalendarEvent.clubId → Club.domain` (sin dominio, el origen de la
  petición). `src=qr` distingue el escaneo del mismo enlace pegado en un chat (la
  cámara no manda `Referer`); la página lo quita de la barra tras registrar la
  vista. Nada privado viaja en la URL.
- **⚠️ GENERAR EL QR NO PUBLICA.** El estado administrativo no es la publicación.
  Se puede publicar todo proyecto POSTULADO: `received`, `in_review`,
  `needs_changes`, `approved`, `sent_to_grants`, `closed`
  (`publishEligibility`). **v4.1420**: hasta v4.1405 sólo los aprobados; el
  comité pidió quitar el aviso «El proyecto está en revisión…» para que los
  proyectos se pudieran ver (hoy todos están en revisión). Borrador, en
  formulación, retirado, rechazado y archivado no se publican. Sin publicar,
  quien escanea ve «aún no disponible».
- **⚠️ PUBLICACIÓN AUTOMÁTICA AL PRIMER ESCANEO (v4.1421).** Reporte del
  cliente: escaneaban el QR y salía «Este proyecto aún no está disponible». El
  código funcionaba; la ficha estaba `unpublished` porque nadie había pulsado
  «Publicar». Ahora `getPublicProject` publica con el MISMO `publishRow`
  (fotografía, versión, candado) un proyecto con `status = 'unpublished'` y
  `publishEligibility` válida, registrado como `auto_published` y en el
  historial como «Publicación automática (primer escaneo)». Nunca toca una
  ficha `retired` (decisión del comité con motivo) ni un borrador, retirado,
  rechazado o archivado. Después del primer escaneo rige la fotografía: lo que
  el club cambie sale cuando el comité publica los cambios. El aviso de «no
  disponible» sale en el idioma del visitante (no hay contenido que traducir).
- **Publicar en lote** (`POST /admin/publicacion/publicar-lote`, perfil que
  edita; menú «Códigos QR» → «Publicar fichas públicas»): uno por uno con el
  mismo `publishRow` (candado y versión), lo ya publicado sin cambios no crea
  versión, lo no publicable se omite y se informa, y una ficha RETIRADA por el
  comité no se vuelve a publicar en lote (se deshace de a una, desde su QR). Publicar NUNCA escribe `workflowStatus`,
  `status`, pagos ni formularios (lo comprueba la prueba).
- **⚠️ LO PÚBLICO ES UNA FOTOGRAFÍA.** Publicar guarda `content` (lista blanca
  sobre el expediente) + su huella y una versión inmutable
  (`ProjectFairPublicVersion`). Lo que el club cambie después NO sale: el modal
  dice «cambios pendientes» (huella actual ≠ publicada) y el comité los publica.
  Republicar lo mismo es idempotente; dos clics → una versión (candado).
- **Estado público** (`publicStateOf`), en este orden: eliminado → retirado (por
  el comité o porque el proyecto quedó `withdrawn`/`rejected`) → archivado (con
  `keepWhenArchived` = archivo histórico; sin él, retirado) → sin publicar →
  publicado.
- **⚠️ LISTA BLANCA.** Se publica: nombre, club, distrito, ubicación, áreas de
  enfoque, descripción, problemática, objetivo, beneficiarios (y su número),
  impacto, sostenibilidad, participación de la comunidad, presupuesto y
  necesidades de financiación (presupuesto vigente, solicitado al FDD, aportes
  del Distrito y esperados del exterior). Fuentes en el orden de la libreta:
  Formulación → FDD → registro. `NEVER_PUBLIC` bloquea correos, teléfonos,
  firmas, documento, notas, contactos, presidente/LFRI, declaraciones y la
  aprobación del Distrito aunque una plantilla futura los ponga como fuente.
- **⚠️ INGLÉS = SÓLO LA VERIFICACIÓN VIGENTE DE LA CABECERA**
  (`approvalKind = 'verification'`, sin revocar). Una aprobación heredada, un
  borrador de IA o un campo sin revisar no se publican. Bloque a bloque: se usa
  la traducción verificada de ESA ruta sólo si su `sourceHash` coincide con el
  texto español PUBLICADO; si no, ese bloque sale en español con «pending
  verification». Al verificarse una traducción el inglés aparece solo, sin
  regenerar el código.
- **⚠️ `translate="no"` EN LA FICHA.** El sitio público traduce el DOM con IA
  (`LanguageContext`); sin esa marca, elegir inglés en el sitio habría publicado
  una traducción automática sin verificar del proyecto.
- **Idioma:** `?lang=` → el elegido en la plataforma (`site_language`) → el
  navegador → español. Cambiarlo en la ficha llama a `setLang` del sitio: se
  conserva al recorrer otros proyectos.
- **⚠️ SIN LÍMITE POR IP EN LA FICHA NI EN EL REGISTRO DE VISITAS.** En el
  recinto cientos de teléfonos salen por la misma IP del Wi-Fi; con
  `lightPublicLimit` (40/min) la ficha se habría caído en plena Feria. Sólo el
  formulario de contacto lo lleva (más trampa `website`).
- **Analítica:** vista, cambio de idioma y conversiones (contacto enviado, clic
  en contribuir, compartir) en `ProjectFairPublicEvent`; únicos exactos en
  `ProjectFairPublicVisitor` con el hash de la semilla de v4.993 (sin IP); país
  sólo por `x-vercel-ip-country`. Bots y vistas previas (`classifyAgent`) se
  cuentan aparte y no suman. La vista previa del panel (`?preview=1`, endpoint
  administrativo) no registra nada; un código sin publicar tampoco.
  «Aportes atribuibles» = clics en «Contribuir»: el pago ocurre en otro sitio.
- **Contacto → «Contactos & Leads»** del sitio de la Feria
  (`source = 'project_fair_project'`, metadatos del proyecto) y una entrada en
  el historial del proyecto. Nunca se publica el correo del club.
- **Descargas:** el QR en azul Rotary `#17458F`, corrección Q, sin logotipo
  encima. La ficha imprimible es una PLANTILLA en lienzo (Open Sans de
  `public/fonts/pdf`), no IA: logotipo de la Feria (data URL que trae el
  servidor, `fairLogoOf`, para no ensuciar el lienzo con CORS), edición, sede y
  año, club · distrito, nombre, resumen, QR, llamado bilingüe, idiomas y
  dirección. A4/Carta/A3 en PDF y PNG A4 a 300 ppp. Todo se audita en
  `ProjectFairPublicAudit`.
- **ZIP:** `XII-Feria-Valledupar-2027/<Club>/<FP-XXXX>-<Título>.png|.svg` +
  `enlaces-publicos.csv`. «Todos» = la edición sin archivados, borradores,
  retirados ni rechazados. El CSV neutraliza fórmulas.
- **Canónico:** la ficha abierta en otro dominio salta al de la Feria (comparado
  sin `www.` para no hacer bucle con la redirección del dominio). La vista
  previa no salta: usa el token del panel en su propio dominio.

### Pruebas

`npm run test:fair:project-qr` (en `prebuild`, sin base ni red): criterio,
tabla de publicación, lista blanca, inglés verificado, idioma, atribución,
invariantes leídas de los archivos, nombres del ZIP y CSV (TS empaquetado con
esbuild) y validez del QR con dos codificadores independientes (con la misma
máscara y modo byte: la librería parte el texto en segmentos y elige otra
máscara, las dos variantes son válidas).

`npm run test:fair:project-qr:e2e` con
`FAIR_E2E_DATABASE_URL=postgres://postgres@127.0.0.1:<puerto>/<base>` (58
comprobaciones, 65 desde v4.1421): el router REAL contra Postgres REAL (código = referencia, publicación automática al primer escaneo,
referencia repetida ⇒ otro código, publicación en lote (también «En revisión»), la retirada no se republica en lote, foto vs. cambios
pendientes, versiones, inglés verificado bloque a bloque, analítica con bots y
sin IP, contacto a Leads, retiro, archivo histórico, y que nada tocó estado ni
pago) y las pantallas en Chromium: botón «QR», modal, PNG ≥ 2000 px, SVG, ficha
PDF y PNG A4 300 ppp, ZIP del lote leído con jszip, y la ficha pública a 390 px
(español por navegador, cambio a inglés que se conserva, `src=qr` quitado,
contacto, salto al dominio canónico, vista previa que no cuenta). El arnés
necesita `CartProvider` (lo pide el `Navbar`) y que la URL de la página lleve
`?evento=` (la pantalla lo lee de `window.location`). El Postgres local exige
SSL (`db.js`): clúster desechable con `ssl = on` y certificado autofirmado.

### Pendientes conocidos

- **Fotografías, videos y documentos públicos**: los formularios no tienen campo
  de fotos; el video propio del club (v4.1298) tiene la llave
  `publicVisibility` para una galería futura y hoy ningún endpoint público lo
  lee. Se dejaron fuera hasta que el comité decida qué autoriza publicar.
- **Tarjeta social (Open Graph) del lado del servidor** para `/p/:code`: hoy la
  vista previa de WhatsApp muestra la del sitio.
- **Correo al comité** al llegar un contacto (hoy queda en Contactos & Leads y
  en el historial del proyecto).
