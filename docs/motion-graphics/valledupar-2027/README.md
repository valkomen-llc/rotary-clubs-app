# Recursos para motion graphics — Rotary Project Fair Colombia · Valledupar 2027

Capturas de la interfaz REAL de «Mi proyecto» (v4.1482). Club, persona, proyecto
y archivos son **inventados**; no hubo pagos (Stripe simulado).

## Capturas (`capturas/`, PNG)

| Archivo | Descripción | Estado mostrado | Resolución | Uso sugerido |
|---|---|---|---|---|
| `01-mi-proyecto-completo.png` | Panel «Mi proyecto» completo, sin el pie | Postulado, inscripción sin pagar, video y presentación pendientes | 2880 × 4240 | Plano general; recorrido vertical |
| `02-presentacion-audiovisual.png` | Sección «Video y presentación del proyecto» | Sin video ni solicitud | 3696 × 1779 | Apertura; las dos alternativas |
| `03-carga-tu-propio-video.png` | Tarjeta «Carga tu propio video» | Sin video | 1818 × 1077 | Alternativa con video propio |
| `04-video-pitch-profesional.png` | Tarjeta «Video Pitch Profesional» | Sin solicitud | 1818 × 1077 | Alternativa con IA |
| `05-valor-especial-usd-65.png` | Precio: USD 130 tachado, USD 65, 50 % | Plan a la venta | 1662 × 333 | Primer plano del valor |
| `06-configuracion-del-video-pitch.png` | Formulario de configuración completo | Borrador guardado, todo diligenciado | 3840 × 8736 | Recorrido vertical del proceso |
| `07-idioma-voz-y-formato.png` | Idioma, objetivo, voz y formatos | Español con subtítulos en inglés, voz femenina | 3696 × 1569 | Personalización |
| `08-carga-de-materiales.png` | Carga de fotografías y videos | Tres archivos de demostración cargados | 3696 × 2679 | Carga de materiales |
| `09-resumen-y-aporte.png` | Resumen de la configuración y aporte | Antes del aporte (no se cobró nada) | 2688 × 3906 | Cierre del proceso |
| `10-movil-presentacion-audiovisual.png` | La sección en un teléfono (390 px) | Sin video ni solicitud | 1074 × 3525 | Recorrido vertical en móvil |
| `10b-movil-pantalla.png` | Una pantalla de teléfono | Tras pulsar «Video del proyecto» en el avance | 1170 × 2532 | Dentro de un marco de teléfono |
| `11-presentacion-del-proyecto.png` | Entrega de la presentación | Pendiente | 3696 × 510 | Recordatorio de la presentación |
| `12-video-pitch-solicitud-guardada.png` | La sección con la solicitud guardada | Aporte pendiente | 3696 × 1851 | «Guardar y aportar después» |
| `13-tableta-presentacion-audiovisual.png` | La sección en tableta (820 px) | Sin video ni solicitud | 1544 × 1894 | Versión tableta |
| `14-video-entregado.png` | La sección con el video ya entregado | Video recibido, en espera del comité | 2464 × 1188 | Resultado: video entregado |
| `15-formularios-minimizados.png` | Formularios y recursos, minimizados | Estado con porcentaje y acción | 3696 × 552 | Vista compacta |
| `16-formularios-con-detalle.png` | Las mismas tarjetas con su detalle | Todas abiertas | 3696 × 1050 | Transición minimizar / maximizar |
| `17-movil-mi-proyecto-completo.png` | Panel completo en un teléfono (390 px) | Inscripción sin pagar | 1170 × 11799 | Recorrido vertical en móvil |
| `18-mi-proyecto-con-inscripcion-pagada.png` | Panel completo con la inscripción pagada | Video entregado; la inscripción va al final | 2560 × 4016 | Estado avanzado del proyecto |
| `19-video-pitch-con-detalle.png` | El Video Pitch con el detalle desplegado | Valor, en qué se invierte y qué incluye | 3696 × 3930 | Revelar el valor |
| `20-movil-informacion.png` | Explicación abierta desde el ícono, en un teléfono | Presentación pendiente | 1170 × 2532 | Detalle de ayuda |

La cabecera de `01` muestra el logotipo genérico de la plataforma, no el de la
Feria: el entorno de demostración no descarga archivos del sitio público.

## Recursos

- `iconos/` — los íconos de la interfaz en SVG (Lucide, licencia ISC).
- `colores.svg` — paleta: `#17458F`, `#0C3C7C`, `#F7A81B`, `#FFFBF2`, `#F0F6FF`, `#F8FAFC`, `#FFFFFF`.
- `textura-cabecera.png` — mosaico de la cabecera (se repite a 71 × 85 px).
- Tipografía: **Open Sans**.
- **Logotipos**: no se incluyen. Usar los oficiales de la Biblioteca del sitio
  o del Brand Center de Rotary; no redibujarlos ni generarlos con IA.

## Volver a generarlas

Con una base Postgres local, vacía y desechable:

```bash
npx vite build
FAIR_E2E_DATABASE_URL=postgres://postgres@localhost:5432/capturas node scripts/capture-mi-proyecto.mjs
```
