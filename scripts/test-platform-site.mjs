#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// Sitio web de Club Platform — EL CRITERIO (v4.1348.0)
// npm run test:platform-site (en `prebuild`)
//
// Parte 1, sin base ni red:
//   · el saneado: nunca HTML/JS, catálogos cerrados, direcciones reservadas;
//   · lo PÚBLICO sólo lleva lo publicable: capacidades verificadas, sitios
//     elegidos, contenedores con datos; la vista previa lo muestra todo;
//   · el flujo editorial: quién puede qué, y que una edición invalida la
//     aprobación;
//   · SEO: sitemap, robots cerrado sin sitio en vivo, head en servidor;
//   · el aislamiento: ninguna tabla con `clubId`, ninguna fila en `Club`;
//   · espejo servidor ↔ navegador, rutas, montajes, guardián y CLAUDE.md.
//
// Parte 2 (con `TEST_DATABASE_URL`): integración contra un Postgres real —
// crear, guardar con bloqueo optimista, revisar, publicar, revertir, accesos,
// solicitudes y visitas.
//   TEST_DATABASE_URL='postgresql://postgres@localhost:5433/rot?sslmode=disable&host=/tmp' npm run test:platform-site
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const S = await import(`${REPO}/server/lib/platformSiteSpec.js`);
const read = (p) => readFileSync(`${REPO}/${p}`, 'utf8');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

// ── 1. El sitio inicial ──────────────────────────────────────────────
const site = S.defaultSite();
ok(site.pages.length === 2 && site.pages[0].slug === '' && site.pages[1].slug === 'soluciones/distritos', 'nace con la portada en «/» y la página de Distritos (v4.1437)');
eq(site.pages[0].blocks.map(b => b.type), ['hero', 'logos', 'about', 'solutions', 'steps', 'process', 'talent', 'architecture', 'benefits', 'sites', 'faq', 'contact'], 'las nueve secciones del encargo, en orden, con la franja de logos bajo la portada (v4.1371), «Cómo trabajamos» OCULTO tras «Cómo funciona» (v4.1378) y el Bloque 04 «Talento rotario» después (v4.1431)');
ok(site.settings.name === 'Club Platform for Rotary' && site.settings.language === 'es', 'nombre e idioma inicial');
ok(S.validateSite(site).ok, 'el sitio inicial es un borrador válido');
ok(S.publishChecklist(site).ok, 'y no tiene bloqueos para publicar');
ok(site.pages[0].blocks.find(b => b.type === 'solutions').content.items.every(i => i.verified === false), 'las capacidades nacen SIN verificar');
ok(S.publishChecklist(site).warnings.some(w => /sin verificar/.test(w)), 'y el resumen lo avisa');
ok(JSON.stringify(S.shapeSite(site)) === JSON.stringify(site), 'sanear es idempotente');

// ── 1ac. Submenús del menú principal (v4.1376) ──────────────────────
{
    const sm = S.defaultSite(); const sol = sm.settings.nav.links.find(l => l.id === 'nav-soluciones');
    sol.action = { type: 'none', target: '' };
    sol.children = [
        { id: 'sub-dist', label: 'Para distritos', action: { type: 'section', target: 'que-es' } },
        { id: 'sub-club', label: 'Para clubes rotarios', action: { type: 'external', target: 'https://ejemplo.org/clubes' } },
        { id: 'sub-mal', label: 'Malo', action: { type: 'external', target: 'javascript:alert(1)' } },
        { id: 'sub-sin', label: 'Sin destino', action: { type: 'none', target: '' } },
    ];
    const shaped = S.shapeSite(sm);
    const ss = shaped.settings.nav.links.find(l => l.id === 'nav-soluciones');
    eq(ss.children.map(c => c.id), ['sub-dist', 'sub-club'], 'submenú: se guardan sólo las opciones con destino válido (javascript: y «sin acción» fuera)');
    ok(ss.action.type === 'none', 'submenú: el padre con submenú puede quedar sin destino propio');
    const nv = S.resolvePage(shaped, '', { sites: [] }).chrome.nav.find(l => l.id === 'nav-soluciones');
    ok(nv && nv.href === '' && nv.children.length === 2 && nv.children[0].href === '#que-es' && nv.children[1].kind === 'external', 'submenú: el padre se pinta con sus hijos resueltos aunque él no lleve a ningún lado');
    const vacio = structuredClone(shaped); vacio.settings.nav.links.find(l => l.id === 'nav-soluciones').children = [];
    ok(!S.shapeSite(vacio).settings.nav.links.some(l => l.id === 'nav-soluciones'), 'submenú: un padre sin destino ni hijos no se guarda');
    const muchos = structuredClone(sm); muchos.settings.nav.links[0].children = Array.from({ length: 30 }, (_, i) => ({ label: `O${i}`, action: { type: 'external', target: 'https://x.org' } }));
    ok(S.shapeSite(muchos).settings.nav.links[0].children.length === S.NAV_CHILDREN_MAX, 'submenú: con tope de opciones');
    ok(JSON.stringify(S.shapeSite(shaped)) === JSON.stringify(shaped), 'submenú: sanear es idempotente');
    {
        // v4.1377: íconos en enlaces y opciones; el padre no se repite dentro de su submenú.
        const ic = structuredClone(shaped); const icl = ic.settings.nav.links.find(l => l.id === 'nav-soluciones');
        icl.icon = 'layers'; icl.action = { type: 'section', target: 'que-es' }; icl.children[0].icon = 'district'; icl.children[1].icon = '<svg>';
        const ics = S.shapeSite(ic).settings.nav.links.find(l => l.id === 'nav-soluciones');
        ok(ics.icon === 'layers' && ics.children[0].icon === 'district' && ics.children[1].icon === '', 'submenú (v4.1377): el ícono se guarda sólo si es de la lista cerrada');
        const icn = S.resolvePage(S.shapeSite(ic), '', { sites: [] }).chrome.nav.find(l => l.id === 'nav-soluciones');
        ok(icn.icon === 'layers' && icn.children[0].icon === 'district' && icn.children.length === 2, 'submenú (v4.1377): el ícono llega al público, en el enlace y en cada opción');
        ok(['district', 'club', 'rotaract', 'interact', 'exchange', 'association', 'fair', 'convention', 'zone', 'coordination', 'finance', 'crowdfunding', 'fundraising'].every(id => S.ICONS.some(i => i.id === id)), 'submenú (v4.1377): íconos para cada tipo de organización y solución');
        const vv = read('src/components/platform-site/PlatformSiteView.tsx');
        ok(!vv.includes('-self`') && /const hijos = item\.children \|\| \[\];[\s\S]*const hijos = item\.children \|\| \[\];/.test(vv), 'submenú (v4.1377): el padre NO se repite dentro de su propio submenú (escritorio y móvil)');
        const tt = read('src/components/admin/platform-site/Tabs.tsx');
        ok(tt.includes("icon: c.icon || '', variant: 'primary'") && tt.includes("icon: l.icon || '', variant: 'primary'") && tt.includes("icon: b.icon || ''"), 'submenú (v4.1377): el editor ya no descarta el ícono elegido');
    }
    const vista = read('src/components/platform-site/PlatformSiteView.tsx');
    ok(/const NavDropdown = /.test(vista) && /aria-haspopup="true"/.test(vista) && /e\.key === 'Escape'/.test(vista) && /const MobileNavGroup = /.test(vista), 'submenú: desplegable accesible en escritorio y grupo en el menú móvil');
    ok(/children: out\.children\.map\(linkify\)/.test(read('src/components/platform-site/platformHost.ts')), 'submenú: sus anclas funcionan fuera de la portada');
    ok(/const SubLinks = /.test(read('src/components/admin/platform-site/Tabs.tsx')) && /withChildren \/>/.test(read('src/components/admin/platform-site/Tabs.tsx')), 'submenú: se edita en «Diseño → Menú»');
}

// ── 1ae. Recurso multimedia del Hero (v4.1429) ───────────────────────
{
    const d = S.defaultSite();
    const hero = () => d.pages[0].blocks.find(b => b.type === 'hero');
    const h = hero().content;
    ok(h.visual === 'product' && h.media.frame === 'browser' && h.media.aspect === '16:9', 'hero: de fábrica, la ventana ilustrativa original en su marco de navegador');
    ok(h.video.autoplay && h.video.loop && h.video.startMuted && h.video.alwaysPlay && !h.video.controls && !h.video.playButton && !h.video.allowUnmute && h.video.pauseOffscreen, 'hero (v4.1430): el video nace siempre en reproducción, en bucle, sin sonido y sin ningún mando visible');
    // Esquema 10 → 11: lo ya guardado con botones habilitados pasa a «sin mandos», una vez.
    const v10 = structuredClone(d); v10.schemaVersion = 10;
    const h10 = v10.pages[0].blocks.find(b => b.type === 'hero'); h10.content.video = { ...h10.content.video, playButton: true, allowUnmute: true, controls: true, autoplay: false, loop: false, alwaysPlay: false };
    const a10 = v10.pages[0].blocks.find(b => b.type === 'about'); a10.content.video = { ...a10.content.video, mode: 'player', soundButton: true };
    const m11 = S.shapeSite(v10); const mh = m11.pages[0].blocks.find(b => b.type === 'hero').content.video; const ma = m11.pages[0].blocks.find(b => b.type === 'about').content.video;
    ok(m11.schemaVersion >= 11 && mh.autoplay && mh.loop && mh.alwaysPlay && !mh.playButton && !mh.allowUnmute && !mh.controls, 'hero: la migración 10 → 11 deja el video de la portada siempre en reproducción y sin mandos');
    ok(ma.mode === 'ambient' && ma.soundButton === false, 'qué es: la migración 10 → 11 deja el video en «ambiente» y sin botón de sonido');
    const on = structuredClone(m11); on.pages[0].blocks.find(b => b.type === 'hero').content.video.playButton = true; on.pages[0].blocks.find(b => b.type === 'about').content.video.soundButton = true;
    const r11 = S.shapeSite(on);
    ok(r11.pages[0].blocks.find(b => b.type === 'hero').content.video.playButton && r11.pages[0].blocks.find(b => b.type === 'about').content.video.soundButton, 'mandos: en el esquema 11, habilitarlos desde el panel se respeta');
    ok(S.defaultSite().pages[0].blocks.find(b => b.type === 'about').content.video.soundButton === false, 'qué es: de fábrica, sin botón de sonido');
    ok(read('src/components/platform-site/InstitutionalVideo.tsx').includes('(withSound || video.soundButton)') && read('src/pages/RotarioAyudaARotario.tsx').includes('soundButton: true'), 'qué es: el botón de sonido sólo si se habilita; la landing de Rotario ayuda a Rotario conserva el suyo');
    eq(S.HERO_VISUALS.map(x => x.id), ['product', 'image', 'video', 'none'], 'hero: ventana original, imagen, video o sólo texto');
    eq(S.HERO_FRAMES.map(x => x.id), ['browser', 'clean', 'none'], 'hero: ventana de navegador, contenedor limpio o sin marco');
    // Lo guardado antes de v4.1429 se sigue viendo igual.
    const legacy = S.shapeSite({ ...structuredClone(d), pages: d.pages.map((p, i) => (i ? p : { ...p, blocks: p.blocks.map(b => (b.type === 'hero' ? { ...b, content: { ...b.content, visual: 'image', image: { url: 'https://cdn.example.org/a.png', alt: 'Panel' }, media: undefined, video: undefined } } : b)) })) });
    const lh = legacy.pages[0].blocks.find(b => b.type === 'hero').content;
    ok(lh.media.frame === 'clean' && lh.media.aspect === 'auto', 'hero: una portada con imagen anterior conserva su aspecto (sin barra, proporción del archivo)');
    // Saneado: nada fuera de catálogo, ningún iframe de un host libre.
    const dirty = S.shapeSite({ ...structuredClone(d), pages: d.pages.map((p, i) => (i ? p : { ...p, blocks: p.blocks.map(b => (b.type === 'hero' ? { ...b, content: { ...b.content, visual: 'gif', video: { url: 'https://evil.example.org/x', mediaId: '<script>' }, media: { frame: 'neon', aspect: '21:9', fit: 'stretch', focalX: 400, mobile: 'tv' } } } : b)) })) });
    const dh = dirty.pages[0].blocks.find(b => b.type === 'hero').content;
    ok(dh.visual === 'product' && dh.video.url === '' && dh.video.mediaId === '' && dh.media.frame === 'browser' && dh.media.aspect === '16:9' && dh.media.fit === 'cover' && dh.media.focalX === 100 && dh.media.mobile === 'same', 'hero: tipo, video, marco, aspecto, ajuste, encuadre y móvil fuera de catálogo vuelven a lo seguro');
    // Video elegido pero sin archivo: nunca un hueco en público.
    hero().content = { ...hero().content, visual: 'video' };
    const pub = S.resolvePage(S.shapeSite(d), '', {}).blocks.find(b => b.type === 'hero');
    ok(pub.data.visual === 'product' && pub.data.video === null, 'hero: un video sin archivo muestra en público la ventana original');
    const pre = S.resolvePage(S.shapeSite(d), '', {}, { preview: true }).blocks.find(b => b.type === 'hero');
    ok(pre.data.visual === 'video-pending' && pre.notes.some(n => n.includes('Video personalizado sin video')), 'hero: en la vista previa, el lugar del video con su aviso');
    // Con archivo: el video, sin portada vacía, y la imagen para móviles sólo si existe.
    hero().content = { ...hero().content, video: { ...hero().content.video, url: 'https://bucket.s3.amazonaws.com/videos/demo.mp4', mediaId: 'abc-123', fileName: 'demo.mp4', size: 4_000_000 }, media: { ...hero().content.media, mobile: 'image' } };
    const pub2 = S.resolvePage(S.shapeSite(d), '', {}).blocks.find(b => b.type === 'hero');
    ok(pub2.data.visual === 'video' && pub2.data.video.url.endsWith('demo.mp4') && pub2.data.video.poster === null && pub2.data.video.mediaId === 'abc-123', 'hero: con archivo se publica el video con su id de la Biblioteca');
    ok(pub2.data.media.mobile === 'same' && pub2.data.media.mobileImage === null, 'hero: «imagen para móviles» sin imagen vuelve al mismo recurso');
    ok(S.blockReadiness(S.shapeSite(d).pages[0].blocks.find(b => b.type === 'hero')).notes.some(n => n.includes('no tiene imagen de portada')), 'hero: avisa si el video no tiene imagen de portada');
    // El poster y la imagen para móviles se describen (accesibilidad).
    hero().content = { ...hero().content, video: { ...hero().content.video, poster: { url: 'https://cdn.example.org/p.jpg', alt: '' } } };
    ok(S.validateSite(S.shapeSite(d)).errors.some(e => e.message.includes('imagen de portada del video')), 'hero: la imagen de portada del video exige texto alternativo');
    // ¿Quién usa un archivo? La Biblioteca avisa antes de borrarlo.
    const usage = S.mediaUsageIn(S.shapeSite(d), { url: 'https://bucket.s3.amazonaws.com/videos/demo.mp4?x=1', id: '' });
    ok(usage.length === 1 && usage[0].startsWith('el video de la portada'), 'hero: la Biblioteca reconoce el video de la portada (sin importar la consulta del enlace)');
    ok(S.mediaUsageIn(S.shapeSite(d), { url: '', id: 'abc-123' }).length === 1 && S.mediaUsageIn(S.shapeSite(d), { url: 'https://otro.org/x.mp4' }).length === 0, 'hero: también por el id del archivo; un archivo ajeno no se marca');
    // El espejo del navegador y el componente.
    const C = read('src/lib/platformSiteSpec.ts');
    for (const name of ['HERO_VISUALS', 'HERO_FRAMES', 'HERO_FITS', 'HERO_MOBILE']) ok(C.includes(`export const ${name}`), `hero: el navegador espeja ${name}`);
    const M = read('src/components/platform-site/HeroMedia.tsx');
    ok(M.includes('playsInline') && M.includes('IntersectionObserver') && M.includes('video.alwaysPlay !== false') && M.includes("const showBigPlay = !noControls && state === 'blocked'"), 'hero: dentro de la página, montado al acercarse, siempre en reproducción y sin botón grande cuando no hay mandos');
    ok(M.includes('onBroken') && M.includes('fallback'), 'hero: si el recurso falla, la portada o la ventana original (nunca un reproductor roto)');
    ok(read('server/routes/media.js').includes("code: 'MEDIA_IN_USE'") && read('src/pages/admin/MediaLibrary.tsx').includes("'MEDIA_IN_USE'"), 'hero: borrar un archivo que usa el sitio pide confirmación');
}

// ── 1ag. Las animaciones de «Cómo funciona» con los azules del Bloque 04 (v4.1432) ──
{
    const az = S.PROCESS_ACCENTS.find(x => x.id === 'azure');
    ok(az && az.light === '#004080' && az.dark === '#4fb8f0', 'cómo funciona (v4.1432): «Azul Rotary» es el azul de fondo del bloque 04 (#004080) sobre claro y el celeste de sus íconos (#4fb8f0) sobre azul');
    const css = readFileSync(new URL('../src/components/platform-site/how-we-work/how-we-work.module.css', import.meta.url), 'utf8');
    ok(css.includes('--cp-sky: #4fb8f0') && css.includes('--cp-fill: var(--process-light)'), 'cómo funciona (v4.1432): los dos azules del bloque 04 como variables de la identidad, el lleno sigue al acento elegido');
    const NG = ".section[data-identity]:not([data-tone='geo'])";
    for (const sel of ['.tag', '.conveyor .domain', '.projectCard', '.review', '.diagnosis .checkOn svg', '.conveyor .icon', '.entry > svg:first-child', '.mini']) ok(css.includes(`${NG} ${sel}`), `cómo funciona (v4.1432): ${sel} toma los azules del bloque 04`);
    // v4.1433: la selección CONSERVA su gris; ningún relleno azul en lo que se selecciona.
    for (const sel of ['.marker', '.conveyor .branch {', ".teamCore .member[data-state='work'] {", '.entry {']) ok(!css.includes(`${NG} ${sel}`), `cómo funciona (v4.1433): ${sel.replace(' {', '')} conserva el gris de siempre al seleccionarse`);
    // v4.1434: NINGÚN fondo azul en las animaciones —tampoco en los rótulos—; los azules sólo en líneas, íconos y pulsos.
    const v1432 = css.slice(css.indexOf('v4.1432: los colores'));
    ok(!/background(-color)?: var\(--cp-fill\)|[^-]fill: var\(--cp-fill\)/.test(v1432), 'cómo funciona (v4.1434): ningún elemento de las animaciones lleva fondo azul');
    ok(/\.flowHead \{\s*stroke: var\(--cp-sky\)/.test(v1432), 'cómo funciona (v4.1434): los pulsos de transferencia de 03 en el celeste del bloque 04');
}

// ── 1af. Bloque 04 — Tecnología al servicio del talento rotario (v4.1431) ──
{
    const T = S.BLOCK_TYPES.talent;
    ok(T && T.single && S.SITE_SCHEMA_VERSION >= 12, 'talento: tipo propio, uno por página, esquema 12');
    for (const id of ['shield', 'megaphone', 'handshake', 'clock', 'archive', 'brain']) ok(S.ICON_IDS.includes(id), `talento: ícono «${id}» en la lista cerrada`);
    const nb = S.newBlock('talent');
    ok(nb.content.eyebrow === 'POTENCIAMOS EL TALENTO ROTARIO' && nb.content.title === 'El talento es humano. La tecnología lo potencia.' && nb.content.highlight === 'La tecnología lo potencia', 'talento: los textos del encargo, con el fragmento destacado');
    eq(nb.content.items.map(i => i.title), ['Fortalece tu imagen pública', 'Amplifica tus historias', 'Genera nuevas oportunidades', 'Dedica más tiempo a servir', 'Preserva tu legado', 'Potencia tus capacidades'], 'talento: los seis beneficios, en orden');
    eq(nb.content.items.map(i => i.icon), ['shield', 'megaphone', 'handshake', 'clock', 'archive', 'brain'], 'talento: cada beneficio con su ícono');
    ok(!nb.content.imagePrimary.url && !nb.content.imageSecondary.url, 'talento: nace SIN fotografías (nunca una de relleno)');
    ok(nb.style.background === 'blue' && nb.content.columns === 3 && nb.content.motion === 'subtle' && nb.content.decor && nb.content.outlines && nb.content.shape === 'circle', 'talento: azul institucional, 3 columnas, animación sutil, decoración y contornos circulares');
    // Saneado: lista cerrada en todo.
    const sucio = S.shapeBlock({ type: 'talent', content: { title: 'X', titleColor: '#ff0000', iconColor: 'rojo', columns: 7, motion: 'loco', shape: 'estrella', maxWidth: '9999px', items: Array.from({ length: 15 }, () => ({ title: 't', icon: 'robot' })), replaced: ['ok-id', 'NO VALE', 'ok-id'], imagePrimary: { url: 'javascript:alert(1)', enabled: 'si' } } });
    ok(sucio.content.titleColor === 'white' && sucio.content.iconColor === 'sky' && sucio.content.columns === 3 && sucio.content.motion === 'subtle' && sucio.content.shape === 'circle' && sucio.content.maxWidth === 'standard', 'talento: colores, columnas, animación, forma y ancho fuera de catálogo vuelven a lo seguro');
    ok(sucio.content.items.length === 9 && sucio.content.items.every(i => i.icon === 'check' && i.enabled === true), 'talento: máximo 9 beneficios, ícono desconocido → check, activos por omisión');
    ok(sucio.content.imagePrimary.url === '' && sucio.content.imagePrimary.enabled === true, 'talento: ninguna dirección peligrosa en las fotos');
    eq(sucio.content.replaced, ['ok-id'], 'talento: «reemplazados» sólo ids válidos y sin repetir');
    // Migración 11 → 12: visible en el BORRADOR con la propuesta; oculto en lo PUBLICADO, que no cambia.
    const viejo = JSON.parse(JSON.stringify(S.defaultSite())); viejo.schemaVersion = 11;
    viejo.pages[0].blocks = viejo.pages[0].blocks.filter(b => b.type !== 'talent');
    viejo.pages[0].blocks.find(b => b.type === 'process').enabled = true;
    const pubAntes = S.shapeSite({ ...viejo, schemaVersion: 12 });
    const borr = S.shapeSite(viejo, { draft: true }); const pub = S.shapeSite(viejo);
    const tipos = (x) => x.pages[0].blocks.map(b => `${b.type}${b.enabled ? '' : '·off'}`);
    const tb = borr.pages[0].blocks.find(b => b.type === 'talent');
    ok(tb && tb.enabled && borr.pages[0].blocks.indexOf(tb) === borr.pages[0].blocks.findIndex(b => b.type === 'process') + 1, 'migración 12: en el borrador, visible justo después del «Cómo funciona» que se ve');
    ok(!borr.pages[0].blocks.find(b => b.type === 'benefits').enabled && !borr.pages[0].blocks.find(b => b.type === 'architecture').enabled, 'migración 12: «Beneficios» y «Tecnología y arquitectura» quedan OCULTOS en el borrador (propuesta)');
    eq([...tb.content.replaced].sort(), ['beneficios', 'tecnologia'], 'migración 12: y se recuerda cuáles, para restaurarlos');
    ok(borr.pages[0].blocks.length === viejo.pages[0].blocks.length + 1, 'migración 12: nada se borra');
    const tp = pub.pages[0].blocks.find(b => b.type === 'talent');
    ok(tp && !tp.enabled && tp.content.replaced.length === 0, 'migración 12: en lo publicado entra OCULTO y sin propuesta');
    eq(tipos(pub).filter(t => !t.startsWith('talent')), tipos(pubAntes), 'migración 12: lo publicado queda exactamente como estaba');
    ok(JSON.stringify(S.resolvePage(pub, '', {}).blocks.map(b => b.id)) === JSON.stringify(S.resolvePage(pubAntes, '', {}).blocks.map(b => b.id)), 'migración 12: el sitio en vivo pinta los mismos contenedores');
    ok(JSON.stringify(S.shapeSite(borr, { draft: true })) === JSON.stringify(borr) && JSON.stringify(S.shapeSite(borr)) === JSON.stringify(borr), 'migración 12: una sola vez (idempotente)');
    // Sin «Cómo trabajamos» visible, después de «Cómo funciona» (pasos).
    const sinProc = JSON.parse(JSON.stringify(viejo)); sinProc.pages[0].blocks.find(b => b.type === 'process').enabled = false;
    const bp = S.shapeSite(sinProc, { draft: true }).pages[0].blocks;
    ok(bp.findIndex(b => b.type === 'talent') === bp.findIndex(b => b.type === 'steps') + 1, 'migración 12: sin «Cómo trabajamos» visible, tras «Cómo funciona» (pasos)');
    // Público frente a vista previa: marcadores sólo en la vista previa.
    const prev = S.resolvePage(borr, '', {}, { preview: true }).blocks.find(b => b.type === 'talent');
    ok(prev.data.imagePrimary.placeholder && prev.data.imageSecondary.placeholder && prev.notes.some(n => n.includes('marcadores')), 'talento: en la vista previa, marcadores con su aviso');
    const vivo = S.resolvePage(borr, '', {}).blocks.find(b => b.type === 'talent');
    ok(vivo && vivo.data.imagePrimary === null && vivo.data.imageSecondary === null && vivo.notes.length === 0, 'talento: en público, sin fotos no llega ningún marcador ni aviso');
    ok(vivo.data.items.length === 6 && vivo.data.highlight === 'La tecnología lo potencia', 'talento: seis beneficios y el destacado');
    // Fotos, beneficios desactivados, destacado que ya no está, texto alternativo.
    const d2 = JSON.parse(JSON.stringify(borr)); const t2 = d2.pages[0].blocks.find(b => b.type === 'talent');
    t2.content.imagePrimary = { url: 'https://cdn.example.org/personas.jpg', alt: '', focalX: 30, focalY: 40, enabled: true };
    t2.content.imageSecondary.enabled = false; t2.content.items[1].enabled = false; t2.content.highlight = 'no está';
    const s2 = S.shapeSite(d2);
    ok(S.validateSite(s2).errors.some(e => e.message.includes('texto alternativo')), 'talento: una foto sin texto alternativo no se puede guardar');
    t2.content.imagePrimary.alt = 'Socios rotarios en una jornada de servicio';
    const r2 = S.resolvePage(S.shapeSite(d2), '', {}).blocks.find(b => b.type === 'talent');
    ok(r2.data.imagePrimary.url.endsWith('personas.jpg') && r2.data.imagePrimary.focalX === 30 && r2.data.imageSecondary === null, 'talento: la foto cargada llega con su encuadre; la oculta, no');
    ok(r2.data.items.length === 5 && !r2.data.items.some(i => i.title === 'Amplifica tus historias'), 'talento: un beneficio desactivado se conserva pero no se pinta');
    ok(r2.data.highlight === '' && S.blockReadiness(S.shapeSite(d2).pages[0].blocks.find(b => b.type === 'talent')).notes.some(n => n.includes('fragmento destacado')), 'talento: si el destacado ya no está en el titular, no se destaca nada y se avisa');
    ok(S.mediaUsageIn(S.shapeSite(d2), { url: 'https://cdn.example.org/personas.jpg' }).length === 1, 'talento: la Biblioteca sabe que el sitio usa esa foto');
    // El asistente reescribe los textos nuevos y nunca toca fotos ni la propuesta.
    const ctrl = read('server/controllers/platformSiteController.js');
    ok(/TEXT_KEYS = \[[^\]]*'highlight'[^\]]*'closing'/.test(ctrl) && ctrl.includes("'imagePrimary', 'imageSecondary'") && ctrl.includes("'replaced'"), 'talento: el asistente propone destacado y cierre, sin tocar fotos ni la propuesta');
    // Publicar publica el borrador SANEADO (el de la vista previa).
    const store = read('server/lib/platformSiteStore.js');
    ok(store.includes("shapeSite(row.draft, { draft: true })") && store.includes('published = $5::jsonb') && store.includes('JSON.stringify(cur.draft)'), 'talento: el borrador se sanea como borrador y se publica tal como se vio');
    // Navegador: espejo, componente y editor.
    const C = read('src/lib/platformSiteSpec.ts');
    for (const name of ['TALENT_COLORS', 'TALENT_SHAPES', 'TALENT_MOTION', 'TALENT_WIDTHS']) ok(C.includes(`export const ${name}`), `talento: el navegador espeja ${name}`);
    for (const k of ['title', 'highlight', 'text', 'icon', 'decor']) eq([...(C.match(new RegExp(`\\n    ${k}: \\[([^\\]]*)\\]`))?.[1] || '').matchAll(/id: '([a-z]+)'/g)].map(m => m[1]), S.TALENT_COLORS[k].map(x => x.id), `talento: espejo de colores «${k}»`);
    const V = read('src/components/platform-site/TalentBlock.tsx');
    ok(V.includes('grid-cols-1 sm:grid-cols-2') && V.includes("'lg:grid-cols-3'") && V.includes('placeholder') && V.includes('prefers-reduced-motion') && V.includes('border-dashed') && V.includes('strokeDasharray'), 'talento: 1 → 2 → 3 columnas, marcadores, movimiento reducido, contornos discontinuos y arco punteado');
    ok(!/(?:bg|text|border)-rotary-[a-z]+\/\d+/.test(V) && !/font-family|fontFamily/.test(V), 'talento: ninguna clase rotary-* con opacidad ni otra tipografía');
    const F = read('src/components/admin/platform-site/TalentFields.tsx');
    ok(F.includes('ImageField') && F.includes('Restaurar los bloques reemplazados') && F.includes('Agregar beneficio') && F.includes('focalX') && F.includes('TALENT_COLORS.decor'), 'talento: el editor tiene fotos de la Biblioteca con encuadre, beneficios, colores y restaurar');
    ok(read('src/components/admin/platform-site/EditorTab.tsx').includes("if (block.type === 'talent') return <TalentFields"), 'talento: el editor de contenedores lo usa');
}

// ── 1ad. «Qué es»: video institucional (v4.1384) ─────────────────────
{
    const d = S.defaultSite();
    const ab = d.pages[0].blocks.find(b => b.type === 'about');
    ok(ab.content.visualType === 'video' && ab.content.flow.length === 3 && S.SITE_SCHEMA_VERSION >= 8, 'qué es: nace como «Video institucional» y CONSERVA las tres tarjetas');
    eq(S.ABOUT_VISUAL_TYPES.map(x => x.id), ['cards', 'image', 'video'], 'qué es: tarjetas, imagen o video');
    const pub = S.resolvePage(d, '', {}).blocks.find(b => b.type === 'about');
    ok(pub.data.visual === 'cards' && pub.data.flow.length === 3 && pub.data.video === null, 'qué es: sin video cargado, en público se siguen viendo las tarjetas (sin reproductor vacío)');
    const pre = S.resolvePage(d, '', {}, { preview: true }).blocks.find(b => b.type === 'about');
    ok(pre.data.visual === 'video-pending' && pre.notes.some(n => n.includes('Video institucional sin video')), 'qué es: en la vista previa, el lugar del video con su aviso');
    // Seguridad del enlace: sólo YouTube, Vimeo o un archivo de video por https.
    eq(['https://youtu.be/dQw4w9WgXcQ', 'https://vimeo.com/123456789', 'https://bucket.s3.amazonaws.com/v/a.mp4', 'https://evil.example/x', 'javascript:alert(1)', 'http://x.org/a.mp4'].map(S.videoKind), ['youtube', 'vimeo', 'direct', null, null, null], 'qué es: el servidor sólo acepta YouTube, Vimeo o un video por https');
    const conVideo = structuredClone(d); const cv = conVideo.pages[0].blocks.find(b => b.type === 'about');
    cv.content.video = { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', autoplay: true, loop: 'x', aspect: '21:9', captionsUrl: 'javascript:x', poster: { url: 'https://cdn.example/p.jpg', alt: 'Portada' } };
    const sv = S.shapeSite(conVideo).pages[0].blocks.find(b => b.type === 'about').content.video;
    ok(sv.url && sv.autoplay === true && sv.loop === false && sv.aspect === '16:9' && sv.captionsUrl === '' && sv.startMuted === true && sv.controls === true && sv.fullscreen === true, 'qué es: ajustes saneados (aspecto de lista cerrada, subtítulos sólo .vtt por https, sin sonido inicial por defecto)');
    const rv = S.resolvePage(S.shapeSite(conVideo), '', {}).blocks.find(b => b.type === 'about').data;
    ok(rv.visual === 'video' && rv.video.url && rv.video.poster.alt === 'Portada', 'qué es: con video, el público recibe el video y su portada');
    const malo = structuredClone(d); malo.pages[0].blocks.find(b => b.type === 'about').content.video = { url: 'https://evil.example/iframe' };
    ok(S.shapeSite(malo).pages[0].blocks.find(b => b.type === 'about').content.video.url === '', 'qué es: un enlace no compatible se descarta al guardar');
    // Volver a las tarjetas o a la imagen: lo otro sigue guardado.
    const tarjetas = structuredClone(S.shapeSite(conVideo)); tarjetas.pages[0].blocks.find(b => b.type === 'about').content.visualType = 'cards';
    const rt = S.resolvePage(S.shapeSite(tarjetas), '', {}).blocks.find(b => b.type === 'about');
    ok(rt.data.visual === 'cards' && S.shapeSite(tarjetas).pages[0].blocks.find(b => b.type === 'about').content.video.url, 'qué es: volver a «Tarjetas» las muestra y el video queda guardado');
    // Migración 7 → 8: el que mostraba una imagen la conserva; el de tarjetas pasa a video.
    const v7 = structuredClone(d); v7.schemaVersion = 7; const a7 = v7.pages[0].blocks.find(b => b.type === 'about'); delete a7.content.visualType; a7.content.image = { url: 'https://cdn.example/i.jpg', alt: 'Equipo' };
    ok(S.shapeSite(v7).pages[0].blocks.find(b => b.type === 'about').content.visualType === 'image', 'qué es: un bloque con imagen la conserva en la migración');
    const v7b = structuredClone(d); v7b.schemaVersion = 7; delete v7b.pages[0].blocks.find(b => b.type === 'about').content.visualType;
    ok(S.shapeSite(v7b).pages[0].blocks.find(b => b.type === 'about').content.visualType === 'video', 'qué es: un bloque con tarjetas pasa UNA vez a «Video institucional»');
    const v8 = S.shapeSite(v7b); v8.pages[0].blocks.find(b => b.type === 'about').content.visualType = 'cards';
    ok(S.shapeSite(v8).pages[0].blocks.find(b => b.type === 'about').content.visualType === 'cards', 'qué es: en el esquema 8, volver a «Tarjetas» se respeta');
    // El reproductor: el marco del Hero, nada se carga antes de tiempo, accesible.
    const P = read('src/components/platform-site/InstitutionalVideo.tsx'); const V = read('src/components/platform-site/PlatformSiteView.tsx');
    // v4.1429: la ventana original vive en HeroMedia.tsx (`HeroOriginalWindow`), con el mismo marco.
    ok(read('src/components/platform-site/HeroMedia.tsx').includes('<BrowserFrame accentHex={accentHex} hidden>') && V.includes('<HeroOriginalWindow accentHex={accentHex(accent)} />') && P.includes('rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 overflow-hidden'), 'qué es: la portada y el video comparten el MISMO marco (BrowserFrame)');
    ok(P.includes('preload="metadata"') && P.includes('loading="lazy"') && P.includes('IntersectionObserver') && P.includes('prefersReducedMotion') && P.includes('youtube-nocookie.com'), 'qué es: portada diferida, sólo metadatos, automático al entrar en pantalla y nunca con «Reducir movimiento»; YouTube sin cookies');
    ok(P.includes('label={`Reproducir: ${title}`}') && P.includes('<track kind="captions"') && P.includes('onError={() => setFailed(true)}'), 'qué es: botón con nombre accesible, subtítulos y manejo de errores');
    ok(sv.mode === 'ambient' && S.VIDEO_MODES.map(m => m.id).join() === 'ambient,player', 'qué es (v4.1385): el modo de fábrica es «ambiente»; «reproductor» sigue disponible');
    { const pm = structuredClone(conVideo); pm.pages[0].blocks.find(b => b.type === 'about').content.video.mode = 'x'; ok(S.shapeSite(pm).pages[0].blocks.find(b => b.type === 'about').content.video.mode === 'ambient', 'qué es (v4.1385): un modo desconocido cae en «ambiente»'); }
    ok(P.includes('const AmbientVideo = ') && /autoPlay muted loop playsInline/.test(P) && !/<video ref=\{vid\}[^>]*controls/.test(P) && P.includes('controls=0') && P.includes('pointer-events-none') && P.includes("group-hover:opacity-100") && P.includes('[@media(hover:none)]:opacity-100'), 'qué es (v4.1385): ambiente sin controles ni duración, sonido sólo con el botón que aparece al pasar el cursor (visible en táctiles)');
    ok(read('src/components/admin/platform-site/EditorTab.tsx').includes('const VideoFields = ') && read('src/components/admin/platform-site/EditorTab.tsx').includes('mediaType="video"'), 'qué es: el editor sube, elige de la Biblioteca o enlaza el video');
}

// ── 1ac. «Cómo trabajamos», clonado de Valkomerce (v4.1378) ──────────
{
    const d = S.defaultSite();
    const proc = d.pages[0].blocks.find(b => b.type === 'process');
    ok(proc && proc.enabled === false && proc.id === 'como-trabajamos', 'cómo trabajamos: entra OCULTO en la portada (lo publicado no cambia hasta mostrarlo y publicar)');
    ok(S.BLOCK_TYPES.process.single && S.SITE_SCHEMA_VERSION >= 6, 'cómo trabajamos: uno por página, esquema 6 o posterior');
    ok(proc.content.tone === 'light' && proc.content.accent === 'azure' && S.PROCESS_IDENTITY_TONES.join() === 'light,concrete,geo', 'cómo trabajamos (v4.1379): nace con la identidad de Club Platform (blanco institucional, azul Rotary)');
    { const v5 = structuredClone(d); v5.schemaVersion = 5; const b5 = v5.pages[0].blocks.find(b => b.type === 'process'); b5.content.tone = 'night'; b5.content.accent = 'sky';
      const m6 = S.shapeSite(v5).pages[0].blocks.find(b => b.type === 'process').content; ok(m6.tone === 'light' && m6.accent === 'azure', 'cómo trabajamos (v4.1379): el de fábrica de v4.1378 (noche + celeste) pasa a la identidad UNA vez');
      b5.content.accent = 'gold'; ok(S.shapeSite(v5).pages[0].blocks.find(b => b.type === 'process').content.tone === 'night', 'cómo trabajamos (v4.1379): un tono elegido a mano se respeta');
      const v6 = structuredClone(S.shapeSite(v5)); v6.pages[0].blocks.find(b => b.type === 'process').content.accent = 'sky'; ok(S.shapeSite(v6).pages[0].blocks.find(b => b.type === 'process').content.tone === 'night', 'cómo trabajamos (v4.1379): en el esquema 6, volver a noche + celeste se respeta'); }
    eq(proc.content.items.map(i => i.visual), ['diagnosis', 'infrastructure', 'support', 'improvement'], 'cómo trabajamos (v4.1383): memoria, casa rotaria, red de apoyo y medición, en orden');
    eq(proc.content.items.map(i => i.title), ['Conocemos tu club y organizamos su memoria', 'Activamos tu casa rotaria virtual', 'Conectamos tus proyectos con el mundo', 'Medimos el impacto y evolucionamos con IA'], 'cómo trabajamos (v4.1383): los cuatro pasos del recorrido del club');
    ok(proc.content.eyebrow === 'Cómo funciona' && proc.content.title.startsWith('Convertimos el conocimiento de tu club'), 'cómo trabajamos (v4.1383): el encabezado nuevo');
    { const lens = proc.content.items.map(i => i.text.length); ok(Math.max(...lens) - Math.min(...lens) <= 40 && Math.max(...lens) <= 260, `cómo trabajamos (v4.1383): descripciones breves y equilibradas (${lens.join(', ')} caracteres)`); }
    // Afirmaciones que dependen de integraciones: dichas con su condición, sin prometer lo que no existe.
    { const txt = proc.content.items.map(i => i.text).join(' ') + Object.values(S.PROCESS_VISUAL_LABELS).flat().join(' ');
      ok(proc.content.items[1].text.includes('según los servicios habilitados') && !/portal de socios|cuentas de socios/i.test(txt), 'cómo trabajamos (v4.1383): correos y dominio con su condición; sin «portal de socios», que no existe');
      ok(!/garantiza|garantizado|todos los países|entrena/i.test(txt), 'cómo trabajamos (v4.1383): sin garantizar recursos ni hablar de entrenar un modelo');
      ok(S.PROCESS_VISUAL_LABELS.support.includes('Meta de campaña') && S.PROCESS_VISUAL_LABELS.support.includes('Aporte confirmado') && S.PROCESS_VISUAL_LABELS.improvement.includes('Revisión del equipo'), 'cómo trabajamos (v4.1383): meta ≠ aporte confirmado, y la IA con revisión humana'); }
    // Migración 6 → 7: sólo lo que conserva el texto de fábrica de v4.1378.
    { const old = structuredClone(d); old.schemaVersion = 6; const ob = old.pages[0].blocks.find(b => b.type === 'process');
      ob.content = { ...ob.content, ...S.PROCESS_CONTENT_V1378, tone: 'concrete', accent: 'gold', tablet: 'two', items: S.PROCESS_CONTENT_V1378.items.map(i => ({ ...i, labels: [] })) };
      ob.content.items[0].title = 'Título del club'; ob.content.items[3].text = 'Texto propio.';
      const r = S.shapeSite(old).pages[0].blocks.find(b => b.type === 'process').content;
      ok(r.eyebrow === 'Cómo funciona' && r.items[0].title === 'Título del club' && r.items[0].text.startsWith('Reunimos') && r.items[3].text === 'Texto propio.' && r.items[3].title.startsWith('Medimos el impacto') && r.items[2].visual === 'support' && r.tone === 'concrete' && r.accent === 'gold', 'cómo trabajamos (v4.1383): la migración cambia sólo lo que seguía de fábrica y respeta lo editado');
      const r2 = S.shapeSite({ ...S.shapeSite(old), pages: S.shapeSite(old).pages.map(p => ({ ...p, blocks: p.blocks.map(b => b.type === 'process' ? { ...b, content: { ...b.content, eyebrow: 'Cómo trabajamos' } } : b) })) }).pages[0].blocks.find(b => b.type === 'process').content;
      ok(r2.eyebrow === 'Cómo trabajamos', 'cómo trabajamos (v4.1383): en el esquema 7, volver a «Cómo trabajamos» se respeta'); }
    eq(proc.content.motion, { enabled: true, speed: 100, pause: 100, finalPause: 100, depth: 100, rows: 3, reducedMotion: 'gentle' }, 'cómo trabajamos: el movimiento recomendado es el de Valkomerce');
    eq(S.PROCESS_MOTION_LIMITS, { speed: [25, 300], pause: [25, 300], finalPause: [0, 300], depth: [0, 200], rows: [2, 4] }, 'cómo trabajamos: los límites de Valkomerce');
    // La migración: un sitio del esquema 4 lo recibe UNA vez, tras «Cómo funciona», oculto.
    const v4 = structuredClone(d); v4.schemaVersion = 4; v4.pages[0].blocks = v4.pages[0].blocks.filter(b => b.type !== 'process');
    const m5 = S.shapeSite(v4); const tipos = m5.pages[0].blocks.map(b => b.type);
    ok(tipos.indexOf('process') === tipos.indexOf('steps') + 1 && m5.pages[0].blocks.find(b => b.type === 'process').enabled === false, 'cómo trabajamos: un sitio del esquema 4 lo recibe una vez, oculto, tras «Cómo funciona»');
    const borrado = structuredClone(m5); borrado.pages[0].blocks = borrado.pages[0].blocks.filter(b => b.type !== 'process');
    ok(!S.shapeSite(borrado).pages[0].blocks.some(b => b.type === 'process'), 'cómo trabajamos: en el esquema 5, quitarlo se respeta');
    // Saneado: listas cerradas, límites, cuatro pasos, palabras sin cifras.
    const b = S.shapeBlock({ type: 'process', content: { tone: 'rojo', accent: 'x', tablet: 'z', head: 'h', motion: { speed: 9999, depth: -5, rows: 9, reducedMotion: 'no', enabled: 'si' }, items: [1, 2, 3, 4, 5].map(n => ({ title: `Paso ${n}`, visual: n === 1 ? 'team' : 'nada', labels: ['Ventas 2025', '30 %', 'Socios', ...Array(30).fill('x')] })) } }).content;
    ok(b.tone === 'light' && b.accent === 'azure' && b.tablet === 'two' && b.head === 'statement', 'cómo trabajamos: tono, acento, tableta y cabecera de lista cerrada');
    ok(b.motion.speed === 300 && b.motion.depth === 0 && b.motion.rows === 4 && b.motion.reducedMotion === 'gentle' && b.motion.enabled === true, 'cómo trabajamos: el movimiento se acota a los límites');
    ok(b.items.length === 4 && b.items[0].visual === 'team' && b.items[1].visual === 'infrastructure', 'cómo trabajamos: máximo cuatro pasos; sin dibujo válido, el de su lugar');
    ok(b.items[0].labels[0] === '' && b.items[0].labels[1] === '' && b.items[0].labels[2] === 'Socios' && b.items[0].labels.length === S.PROCESS_VISUAL_LABELS.team.length, 'cómo trabajamos: una palabra con cifras no se guarda y no hay más palabras que lugares');
    // Lo que se pinta: oculto no llega; mostrado llega con sus pasos y su botón.
    ok(!S.resolvePage(d, '', {}).blocks.some(x => x.type === 'process'), 'cómo trabajamos: oculto, no se pinta en público');
    const visible = structuredClone(d); const vp = visible.pages[0].blocks.find(x => x.type === 'process'); vp.enabled = true; vp.content.button = { label: 'Agendar capacitación', icon: '', variant: 'primary', action: { type: 'training', target: '' } };
    const rp = S.resolvePage(S.shapeSite(visible), '', {}).blocks.find(x => x.type === 'process');
    ok(rp && rp.data.items.length === 4 && rp.data.button?.href === '/agendar-capacitacion' && rp.data.tone === 'light', 'cómo trabajamos: mostrado, llega con sus cuatro pasos y su enlace de cierre');
    const sinTitulos = structuredClone(visible); sinTitulos.pages[0].blocks.find(x => x.type === 'process').content.items.forEach(i => { i.title = ''; });
    ok(!S.resolvePage(S.shapeSite(sinTitulos), '', {}).blocks.some(x => x.type === 'process'), 'cómo trabajamos: sin títulos no se publica');
    ok(S.newBlock('process').content.items.length === 4 && S.newBlock('process').enabled, 'cómo trabajamos: agregarlo desde el editor trae los cuatro pasos');
    // Ninguna palabra de fábrica es una cifra, y el dominio es ilustrativo.
    ok(Object.values(S.PROCESS_VISUAL_LABELS).flat().every(w => !S.isFigureLabel(w)), 'cómo trabajamos: ninguna palabra de fábrica lleva cifras');
    eq(Object.fromEntries(Object.entries(S.PROCESS_VISUAL_LABELS).map(([k, v]) => [k, v.length])), { diagnosis: 12, infrastructure: 10, team: 16, improvement: 11, support: 17 }, 'cómo trabajamos: las mismas cantidades de palabras que el original (y la red de apoyo, con su centro)');
    // Espejo y clonación: el navegador conoce lo mismo y el motor es el de Valkomerce.
    const ts = read('src/lib/platformSiteSpec.ts');
    for (const [k, v] of Object.entries(S.PROCESS_VISUAL_LABELS)) ok(v.every(w => ts.includes(`'${w}'`)), `cómo trabajamos: el espejo TS tiene las palabras de «${k}»`);
    ok(S.PROCESS_TONES.every(x => ts.includes(`id: '${x.id}'`)) && S.PROCESS_ACCENTS.every(x => ts.includes(`id: '${x.id}', label: '${x.label}', dark: '${x.dark}', light: '${x.light}'`)), 'cómo trabajamos: el espejo TS tiene los mismos tonos y acentos');
    ok(/PROCESS_MOTION_LIMITS = \{ speed: \[25, 300\], pause: \[25, 300\], finalPause: \[0, 300\], depth: \[0, 200\], rows: \[2, 4\] \}/.test(ts), 'cómo trabajamos: el espejo TS tiene los mismos límites');
    const dir = 'src/components/platform-site/how-we-work/';
    const T = (f) => read(dir + f);
    ok(/hold: 1500,\s*final: 2500,\s*settle: 700,\s*fadeOut: 400,\s*fadeIn: 400,\s*scroll: 650,\s*select: 240/.test(T('diagnosis-timeline.ts')), 'cómo trabajamos 01: los tiempos del original');
    ok(T('conveyor.ts').includes('export const ROW_MS = 3000;') && T('conveyor.ts').includes('export const DONE_AT = 0.5;'), 'cómo trabajamos 02 y 04: la banda continua del original (3 s por fila)');
    ok(/emit: 300, travel: 1250, work: 1750, beat: 250/.test(T('team-timeline.ts')) && /travel: 2000,[\s\S]*spacing: 700,[\s\S]*perTrain: 3,[\s\S]*stagger: 0.25/.test(T('team-flow.ts')), 'cómo trabajamos 03: el núcleo y los pulsos del original');
    ok(T('improvement.tsx').includes('const MINI_PER_ROW = 1.2;') && (T('improvement.tsx').match(/\(\) => \(/g) || []).length >= 10, 'cómo trabajamos 04: los diez dibujos pequeños del original');
    ok(T('motion-clock.ts').includes('IntersectionObserver') && T('motion-clock.ts').includes('visibilitychange') && T('motion-clock.ts').includes('pointerenter'), 'cómo trabajamos: se pausa fuera de pantalla, con la pestaña oculta y con el puntero encima');
    ok(T('how-we-work.module.css').includes(".section[data-tone='geo']") && T('how-we-work.module.css').includes('/geo-darkblue.png') && T('how-we-work.module.css').includes('/concrete_seamless.jpg') && T('HowWeWorkBlock.tsx').includes('data-identity='), 'cómo trabajamos (v4.1379): la piel de Club Platform (blanco, gris y azul con textura del sitio)');
    { const css = T('how-we-work.module.css'); const tok = (sel) => (css.split(sel)[1] || '').split('}')[0];
      ok(/--vk-success: #f7a81b/.test(tok('.section {')) && /--vk-success: #e29c00/.test(tok(".section[data-tone='light'] {")) && /--vk-success: #e29c00/.test(tok(".section[data-tone='concrete'] {")) && /--vk-success: #f7a81b/.test(tok(".section[data-tone='geo'] {")) && /--vk-success: #7bd93f/.test(tok(".section[data-tone='black'] {")), 'cómo trabajamos (v4.1380): lo terminado va en dorado de Club Platform; sólo «Negro» conserva el verde del original'); }
    ok(T('how-we-work.module.css').includes("@keyframes miniConverge") && T('how-we-work.module.css').includes('@keyframes team-breathe') && T('how-we-work.module.css').includes('cubic-bezier(0.45, 0, 0.25, 1)'), 'cómo trabajamos: la hoja original con sus animaciones');
    ok(!/from '@valkomerce|valkomerce\//.test(['diagnosis.tsx', 'infrastructure.tsx', 'team.tsx', 'improvement.tsx', 'visuals.tsx', 'HowWeWorkBlock.tsx', 'motion-clock.ts', 'conveyor-motion.ts'].map(T).join('\n')), 'cómo trabajamos: copia independiente, sin importar nada de Valkomerce');
    ok(read('src/components/admin/platform-site/EditorTab.tsx').includes('const ProcessFields = ') && read('src/components/admin/platform-site/EditorTab.tsx').includes("t === 'process' ? <ProcessFields"), 'cómo trabajamos: el editor tiene sus controles');
}

// ── 1ab. El contacto, página propia (v4.1374) ───────────────────────
{
    const d = S.defaultSite();
    ok(d.pages[0].blocks.find(b => b.type === 'contact').enabled === false, 'contacto: ya no se muestra en la portada (el contenedor queda oculto, con sus textos)');
    const v3 = structuredClone(d); v3.schemaVersion = 3; v3.pages[0].blocks.find(b => b.type === 'contact').enabled = true;
    const m4 = S.shapeSite(v3);
    ok(m4.schemaVersion >= 4 && m4.pages[0].blocks.find(b => b.type === 'contact').enabled === false, 'contacto: un sitio del esquema 3 lo saca de la portada UNA vez');
    const vuelta = structuredClone(m4); vuelta.pages[0].blocks.find(b => b.type === 'contact').enabled = true;
    ok(S.shapeSite(vuelta).pages[0].blocks.find(b => b.type === 'contact').enabled === true, 'contacto: en el esquema 4, volver a mostrarlo se respeta');
    const r = S.resolvePage(d, '', { sites: [] });
    ok(r.blocks[0].data.buttons.some(b => b.href === '/contacto' && b.kind === 'link') && r.chrome.cta?.href === '/contacto', 'contacto: «Solicitar información» lleva a /contacto');
    ok(!r.blocks.some(b => b.type === 'contact'), 'contacto: la portada pública no pinta el formulario');
    ok(S.contactContent(d).formEnabled && S.contactContent(d).title && S.contactFaq(d).items.length > 0, 'contacto: la página toma los textos del contenedor oculto y las preguntas publicadas');
    ok(S.contactContent({ pages: [{ blocks: [] }] }).consentText.length > 10, 'contacto: sin contenedor, textos de fábrica');
    ok(S.PLATFORM_TOOLS.some(t => t.path === '/contacto') && S.RESERVED_SLUGS.includes('contacto'), 'contacto: /contacto es herramienta del sitio y ninguna página la tapa');
    const appSrc = read('src/App.tsx');
    ok(/<Route element=\{<PlatformHostLayout \/>\}>[\s\S]*?path="\/contacto" element=\{<PlatformToolPage title="Contacto" render=\{\(embedded\) => \(embedded \? <PlatformContactPage \/> : <Contacto \/>\)\}/.test(appSrc) && (appSrc.match(/path="\/contacto"/g) || []).length === 1, 'contacto: en clubplatform.org la página de Club Platform con la plantilla; en un club, la suya de siempre');
    const ctl = read('server/controllers/platformSiteController.js');
    ok(/const contact = \{ content: contactContent\(config\) \};/.test(ctl) && /router\.get\('\/public\/contact', ctrl\.publicContact\)/.test(read('server/routes/platform-site.js')), 'contacto: el formulario recibe solicitudes aunque el contenedor esté oculto');
    const pg = read('src/components/platform-site/PlatformContactPage.tsx');
    ok(pg.includes('PAGE_HEADER_BACKGROUND') && pg.includes('bg-rotary-concrete') && pg.includes('Contáctanos') && pg.includes('<ContactForm'), 'contacto: la misma estructura que la página Contacto de los sitios');
}

// ── 1aa. Franja de logos (v4.1371) ──────────────────────────────────
{
    const fuentes = [
        { id: 'c1', name: 'Club Uno', logo: 'https://s3/uno.png', url: 'https://uno.org' },
        { id: 'c2', name: 'Club Dos', logo: '', url: 'https://dos.org' },
        { id: 'c3', name: 'Distrito Tres', logo: '/uploads/tres.png', url: 'https://tres.org' },
        { id: 'c4', name: 'Raro', logo: 'javascript:alert(1)', url: 'https://raro.org' },
    ];
    const base = S.defaultSite();
    const auto = S.resolvePage(base, '', { sites: fuentes }).blocks.find(b => b.type === 'logos');
    eq(auto.data.sites.map(x => x.id), ['c1', 'c3'], 'franja: automática = todos los sitios activos con dominio Y logotipo (sin logo o con uno inválido, no)');
    ok(auto.data.sites.every(x => Object.keys(x).sort().join() === 'id,logo,name,url'), 'franja: sólo datos públicos (nombre, logotipo, enlace)');
    ok(!S.resolvePage(base, '', { sites: [fuentes[1]] }).blocks.some(b => b.type === 'logos'), 'franja: sin ningún logotipo no se pinta en público');
    const sel = structuredClone(base); const lb = sel.pages[0].blocks.find(b => b.type === 'logos'); lb.content.mode = 'selected'; lb.content.siteIds = ['c3', 'c2']; lb.content.link = false;
    const rs = S.resolvePage(S.shapeSite(sel), '', { sites: fuentes }).blocks.find(b => b.type === 'logos');
    ok(rs.data.sites.length === 1 && rs.data.sites[0].id === 'c3' && rs.data.sites[0].url === '', 'franja: «sólo los que elijo» respeta la lista y el enlace apagado');
    const v2 = structuredClone(base); v2.schemaVersion = 2; v2.pages[0].blocks = v2.pages[0].blocks.filter(b => b.type !== 'logos');
    const m = S.shapeSite(v2);
    ok(m.schemaVersion >= 3 && m.pages[0].blocks[1].type === 'logos' && m.pages[0].blocks[0].type === 'hero', 'franja: un sitio del esquema 2 la recibe UNA vez, justo bajo la portada');
    ok(JSON.stringify(S.shapeSite(m)) === JSON.stringify(m), 'franja: la migración es idempotente');
    const quitada = structuredClone(m); quitada.pages[0].blocks = quitada.pages[0].blocks.filter(b => b.type !== 'logos');
    ok(!S.shapeSite(quitada).pages[0].blocks.some(b => b.type === 'logos'), 'franja: en el esquema 3, quitarla se respeta (no vuelve sola)');
    ok(S.shapeSite(S.shapeSite(v2)).pages[0].blocks.filter(b => b.type === 'logos').length === 1, 'franja: nunca dos');
    ok(S.newBlock('logos').content.mode === 'auto' && S.BLOCK_TYPES.logos.single, 'franja: nace automática y hay una por página');
    const nb = S.newBlock('logos').content;
    ok(nb.secondsPerLogo === 6 && nb.height === 44 && nb.excludeIds.length === 0, 'franja (v4.1373): de fábrica 6 s por logotipo y 44 px de alto');
    const ext = S.shapeBlock({ type: 'logos', content: { secondsPerLogo: 99, height: 5, excludeIds: ['a', 7, ''] } }).content;
    ok(ext.secondsPerLogo === S.LOGO_STRIP.seconds.max && ext.height === S.LOGO_STRIP.height.min && JSON.stringify(ext.excludeIds) === '["a","7"]', 'franja (v4.1373): velocidad y alto acotados');
    const ocult = structuredClone(base); ocult.pages[0].blocks.find(b => b.type === 'logos').content.excludeIds = ['c1'];
    eq(S.resolvePage(S.shapeSite(ocult), '', { sites: fuentes }).blocks.find(b => b.type === 'logos').data.sites.map(x => x.id), ['c3'], 'franja (v4.1373): en automático, un sitio ocultado no sale');
    ok(S.resolvePage(base, '', { sites: fuentes }).blocks.find(b => b.type === 'logos').data.height === 44, 'franja (v4.1373): el alto llega al público');
    const store = read('server/lib/platformSiteStore.js');
    ok(/const DRAFT_STATUSES = \['draft', 'construction', 'under_construction'\]/.test(store) && /const INACTIVE_STATUSES = \['inactive', 'suspended', 'disabled'\]/.test(store) && !/WHERE status = 'active'/.test(store), 'franja (v4.1373): «activo» como en todo el sitio —published, production o vacío también—, no sólo status = active');
    ok(/pickDistrictSite\(d, rows\)/.test(store) && /DISTRICT_SITE_SQL/.test(store) && /districtSiteParams\(d\)/.test(store), 'franja (v4.1375): el dominio de un sitio de distrito sale de District, con el MISMO criterio que by-domain');
    {
        const ST = await import(`${REPO}/server/lib/platformSiteStore.js`);
        ok(ST.siteReason({ status: 'published', domain: 'rotary4281.org', logo: 'x' }) === '' && ST.siteReason({ status: 'draft', domain: 'rye4281.org', logo: 'x' }) === 'en_construccion' && ST.siteReason({ status: 'active', domain: 'pasto.clubplatform.org', logo: 'x' }) === 'sin_dominio' && ST.siteReason({ status: 'active', domain: 'https://www.uno.org/', logo: '' }) === 'sin_logo' && ST.siteReason({ status: 'suspended', domain: 'x.org', logo: 'x' }) === 'inactivo', 'franja (v4.1375): el motivo de cada sitio');
    }
    {
        const ord = structuredClone(base); const lb2 = ord.pages[0].blocks.find(b => b.type === 'logos'); lb2.content.order = ['c3', 'c1'];
        eq(S.resolvePage(S.shapeSite(ord), '', { sites: fuentes }).blocks.find(b => b.type === 'logos').data.sites.map(x => x.id), ['c3', 'c1'], 'franja (v4.1375): el orden manual manda');
        const inc = structuredClone(base); inc.pages[0].blocks.find(b => b.type === 'logos').content.includeIds = ['rye'];
        const rr = S.resolvePage(S.shapeSite(inc), '', { sites: fuentes, logoSites: [{ id: 'rye', name: 'RYE 4281', logo: 'https://s3/rye.png', url: 'https://rye4281.org' }] }).blocks.find(b => b.type === 'logos').data.sites.map(x => x.id);
        ok(rr.includes('rye') && rr.includes('c1'), 'franja (v4.1375): un sitio incluido a mano sale aunque no cumpla el criterio');
        const incOculto = structuredClone(inc); incOculto.pages[0].blocks.find(b => b.type === 'logos').content.excludeIds = ['rye'];
        ok(!S.resolvePage(S.shapeSite(incOculto), '', { sites: fuentes, logoSites: [{ id: 'rye', name: 'RYE', logo: 'https://s3/rye.png', url: '' }] }).blocks.find(b => b.type === 'logos').data.sites.some(x => x.id === 'rye'), 'franja (v4.1375): ocultar manda sobre incluir');
    }
    ok(/sin_logo/.test(store) && /sin_dominio/.test(store) && /en_construccion/.test(store) && /'inactivo'/.test(store), 'franja (v4.1373): el editor sabe por qué falta cada sitio');
    const vista = read('src/components/platform-site/PlatformSiteView.tsx');
    ok(vista.includes('@keyframes cp-logos-mover') && vista.includes('animation-play-state:paused') && !/cp-logos[\s\S]{0,400}prefers-reduced-motion/.test(vista) && /LOGO_MIN_PER_LAP = 10/.test(vista), 'franja (v4.1372): SIEMPRE una línea en movimiento —también con pocos sitios, que se repiten—; se detiene con el puntero o el foco');
    ok(vista.includes('flex w-max flex-nowrap') && !vista.includes('flex flex-wrap items-center justify-center gap-y-6'), 'franja (v4.1372): nunca en varias filas');
    ok(/style=\{\{ height: alto \}\} className=\{`w-auto max-w-none/.test(vista) && !/max-w-\[180px\]/.test(vista), 'franja (v4.1372–v4.1373): todos al MISMO alto configurado, sin ancho máximo que encoja un nombre largo (la rueda sale igual)');
    ok(/platform-site\/public\/logo\//.test(vista), 'franja (v4.1372): los logotipos pasan por el recorte del servidor');
    { const CC = await import(`${REPO}/server/controllers/platformSiteController.js`); ok(CC.logoHostAllowed('https://rotary-platform-assets.s3.us-east-1.amazonaws.com/x.png') && !CC.logoHostAllowed('http://s3.amazonaws.com/x.png') && !CC.logoHostAllowed('https://127.0.0.1/x.png') && !CC.logoHostAllowed('https://localhost/x.png') && !CC.logoHostAllowed('https://[::1]/x.png') && !CC.logoHostAllowed('javascript:alert(1)'), 'franja (v4.1372): el recorte sólo descarga https de un host público'); }
    ok(/router\.get\('\/public\/logo\/:id', ctrl\.publicLogo\)/.test(read('server/routes/platform-site.js')) && /S\.forcedLogoSites\(\[id\]\)/.test(read('server/controllers/platformSiteController.js')), 'franja (v4.1372): el recorte sólo sirve el logotipo GUARDADO de un sitio, nunca una URL de la petición');
    ok(/aria-hidden=\{copia \|\| undefined\}/.test(vista) && /tabIndex=\{copia \? -1 : undefined\}/.test(vista), 'franja: la copia que da continuidad no la leen ni la recorren los lectores de pantalla y el teclado');
    const ctl = read('server/controllers/platformSiteController.js');
    ok(/b\.type === 'logos' && b\.content\.mode === 'auto'\)\) return \{ sites: await S\.ecosystemSites\(\), logoSites \}/.test(ctl), 'franja: en automático lee todos los sitios activos con dominio conectado');
    ok(/SITE_SCHEMA_VERSION = ([3-9]|[1-9]\d+);/.test(read('src/lib/platformSiteSpec.ts')) && read('src/lib/platformSiteSpec.ts').includes("logos: { id: 'logos'"), 'franja: el espejo TS la conoce');
}

// ── 1a. Fondo de la portada (v4.1370) ───────────────────────────────
{
    ok(S.defaultSite().pages[0].blocks[0].style.background === 'geo', 'portada: nace con el fondo de «Somos gente de acción»');
    const viejo = JSON.parse(JSON.stringify(S.defaultSite())); viejo.schemaVersion = 1; viejo.pages[0].blocks[0].style.background = 'navy';
    const m = S.shapeSite(viejo);
    ok(m.schemaVersion >= 2 && m.pages[0].blocks[0].style.background === 'geo', 'portada: un sitio del esquema 1 con el azul marino de fábrica pasa a la textura');
    const otro = JSON.parse(JSON.stringify(viejo)); otro.pages[0].blocks[0].style.background = 'white';
    ok(S.shapeSite(otro).pages[0].blocks[0].style.background === 'white', 'portada: otro fondo elegido a mano no se toca');
    const elegido = JSON.parse(JSON.stringify(m)); elegido.pages[0].blocks[0].style.background = 'navy';
    ok(S.shapeSite(elegido).pages[0].blocks[0].style.background === 'navy', 'portada: en el esquema 2, volver a elegir azul marino se respeta');
    ok(/SITE_SCHEMA_VERSION = ([2-9]|[1-9]\d+);/.test(read('src/lib/platformSiteSpec.ts')), 'portada: el espejo TS va en el esquema 2 o posterior');
    const sc = read('src/lib/siteChrome.ts'); const act = read('src/sections/ActionSection.tsx');
    ok(sc.includes("backgroundImage: \"url('/geo-darkblue.png')\"") && act.includes(': SITE_ACTION_BG}'), 'portada: la textura es la MISMA constante de «Somos gente de acción»');
}

// ── 1b. Cabecera configurable (v4.1366) ─────────────────────────────
{
    const d = S.defaultSite().settings;
    ok(d.logoSize === 100 && d.nav.showCta && d.nav.showLogin && d.nav.ctaStyle === 'solid' && d.nav.loginStyle === 'outline' && d.nav.buttonsOrder === 'cta-first' && d.nav.loginLabel === 'Iniciar sesión', 'cabecera: los valores de fábrica son los de los sitios institucionales');
    const raro = S.shapeSite({ ...S.defaultSite(), settings: { ...d, logoSize: 999, nav: { ...d.nav, ctaStyle: '<script>', loginStyle: 'x', buttonsOrder: 'al-revés', loginLabel: 'x'.repeat(80), showCta: 'sí' } } }).settings;
    ok(raro.logoSize === S.LOGO_SIZE.max && raro.nav.ctaStyle === 'solid' && raro.nav.loginStyle === 'outline' && raro.nav.buttonsOrder === 'cta-first' && raro.nav.loginLabel.length === 30, 'cabecera: tamaño acotado, estilos y orden de lista cerrada, texto acotado');
    ok(S.shapeSite({ ...S.defaultSite(), settings: { ...d, logoSize: 10 } }).settings.logoSize === S.LOGO_SIZE.min, 'cabecera: el logotipo no baja del mínimo');
    const conf = S.defaultSite();
    conf.settings = { ...conf.settings, logoSize: 150, nav: { ...conf.settings.nav, showCta: false, loginLabel: 'Entrar', loginStyle: 'accent', buttonsOrder: 'login-first', links: [...conf.settings.nav.links].reverse() } };
    const ch = S.resolvePage(S.shapeSite(conf), '', { sites: [] }).chrome;
    ok(ch.logoSize === 150 && ch.cta === null && ch.showLogin && ch.loginLabel === 'Entrar' && ch.loginStyle === 'accent' && ch.buttonsOrder === 'login-first', 'cabecera: lo configurado llega a la cabecera pública (botón destacado oculto, acceso con otro texto, primero el acceso)');
    eq(ch.nav.map(l => l.id), conf.settings.nav.links.map(l => l.id).filter(id => ch.nav.some(x => x.id === id)), 'menú: se pinta en el orden elegido');
    { const sol = ch.nav.find(l => l.id === 'nav-soluciones');
      ok(sol && sol.children.map(c => c.id).join() === 'sub-distritos', 'menú (v4.1437): «Soluciones» es un desplegable con «Distritos»; «Todas las soluciones» sigue oculto sin capacidades verificadas'); }
    ok(S.HEADER_BUTTON_STYLES.map(x => x.id).join() === 'solid,soft,accent,outline', 'cabecera: cuatro estilos de botón');
    const tsSpec = read('src/lib/platformSiteSpec.ts');
    ok(/LOGO_SIZE = \{ min: 60, max: 200, step: 10, default: 100 \}/.test(tsSpec) && S.HEADER_BUTTON_STYLES.every(x => tsSpec.includes(`id: '${x.id}'`)), 'cabecera: el espejo TS tiene los mismos límites y estilos');
}

// ── 2. Saneado ───────────────────────────────────────────────────────
const sucio = S.shapeSite({ schemaVersion: S.SITE_SCHEMA_VERSION, settings: { name: '<script>alert(1)</script>', logoUrl: 'javascript:alert(1)', accent: 'rojo', header: 'x', contact: { email: 'no-es-correo' } }, pages: [
    { title: 'Inicio', blocks: [{ type: 'hero', content: { title: 'T', buttons: [{ label: 'Malo', action: { type: 'external', target: 'javascript:alert(1)' } }, { label: 'Otro', action: { type: 'inventada', target: 'x' } }] }, style: { background: 'rosa', spacing: 'gigante', animation: 'explota' } }, { type: 'no-existe', content: {} }] },
    { title: 'Admin', slug: 'admin', blocks: [{ type: 'text', content: { title: 'x' } }] },
    { title: 'Admin dos', slug: 'admin', blocks: [{ type: 'text', content: { title: 'x' } }] },
] });
ok(sucio.settings.logoUrl === '' && sucio.settings.accent === 'gold' && sucio.settings.header === 'dark' && sucio.settings.contact.email === '', 'ajustes fuera de catálogo vuelven al valor por omisión');
ok(sucio.pages[0].blocks.length === 1, 'un tipo de contenedor desconocido se descarta');
const hb = sucio.pages[0].blocks[0];
ok(hb.content.buttons[0].action.target === '' && hb.content.buttons[1].action.type === 'none', 'javascript: no es un enlace; una acción inventada queda sin acción');
eq([hb.style.background, hb.style.spacing, hb.style.animation], ['geo', 'normal', 'rise'], 'estilo de lista cerrada');
ok(sucio.pages[1].slug === 'admin' && sucio.pages[2].slug === 'admin-2', 'direcciones repetidas se distinguen');
const v = S.validateSite(sucio);
ok(!v.ok && v.errors.some(e => /reservada/.test(e.message)), '«/admin» está reservada: no se puede guardar');
ok(v.errors.some(e => /enlace externo inválido/.test(e.message)), 'un botón con enlace inválido se dice');
for (const r of ['admin', 'api', 'login', 'registro']) ok(S.RESERVED_SLUGS.includes(r), `«${r}» reservada`);
ok(S.normalizeHost('https://www.ClubPlatform.org/x') === 'clubplatform.org' && S.normalizeHost('localhost') === '' && S.normalizeHost('a b.com') === '', 'el dominio se normaliza y lo inválido se rechaza');
const sinAlt = S.shapeSite({ pages: [{ title: 'Inicio', blocks: [{ type: 'hero', content: { title: 'T', visual: 'image', image: { url: 'https://x.org/a.png' } } }] }] });
ok(S.validateSite(sinAlt).errors.some(e => /texto alternativo/.test(e.message)), 'una imagen sin texto alternativo no se guarda');
ok(!S.publishChecklist(S.shapeSite({ pages: [{ title: 'Inicio', blocks: [{ type: 'text', content: { title: 'x' } }] }] })).ok, 'sin portada no se publica');

// ── 3. Público frente a vista previa ─────────────────────────────────
const pub = S.resolvePage(site, '', { sites: [] });
const prev = S.resolvePage(site, '', { sites: [] }, { preview: true, base: '/vista-previa/sitio-institucional' });
ok(!pub.blocks.some(b => b.type === 'solutions'), 'PÚBLICO: sin capacidades verificadas, «Soluciones» no se pinta');
ok(!pub.blocks.some(b => b.type === 'sites'), 'PÚBLICO: sin sitios elegidos, «Sitios del ecosistema» no se pinta');
ok(prev.blocks.find(b => b.type === 'solutions')?.data.items.length === 8 && prev.blocks.find(b => b.type === 'sites'), 'VISTA PREVIA: se pintan con su aviso');
const conUna = structuredClone(site); conUna.pages[0].blocks.find(b => b.type === 'solutions').content.items[0].verified = true;
eq(S.resolvePage(conUna, '', {}).blocks.find(b => b.type === 'solutions').data.items.map(i => i.id), ['sol-sitios'], 'PÚBLICO: sólo la capacidad verificada');
ok(S.resolvePage(conUna, '', {}).blocks.every(b => b.notes.length === 0) && S.resolvePage(conUna, '', {}, { preview: true }).blocks.some(b => b.notes.length), 'los avisos de edición no llegan al público');
const conSitios = structuredClone(site); conSitios.pages[0].blocks.find(b => b.type === 'sites').content.siteIds = ['a', 'b-oculto'];
const rs = S.resolvePage(conSitios, '', { sites: [{ id: 'a', name: 'Rotary A', logo: 'https://x/l.png', url: 'https://a.org', internal: 'secreto', email: 'x@y.z' }] }).blocks.find(b => b.type === 'sites');
eq(rs.data.sites, [{ id: 'a', name: 'Rotary A', logo: 'https://x/l.png', url: 'https://a.org', kind: '' }], 'de un sitio sólo salen nombre, logotipo y enlace; lo que no está publicado no aparece');
ok(pub.chrome.nav.every(l => l.href || l.children?.length) && !pub.chrome.nav.some(l => l.href === '#soluciones' || l.children?.some(c => c.href === '#soluciones')), 'el menú no enlaza a un contenedor que no se pinta (un padre sin destino lleva submenú)');
ok(pub.chrome.cta?.href === '/contacto' && pub.chrome.loginHref === 'https://app.clubplatform.org/', 'el botón del menú va a la página de contacto (v4.1374); «Ingresar» al panel');
ok(prev.chrome.home === '/vista-previa/sitio-institucional/', 'la vista previa navega dentro de su ruta privada');
const dos = S.shapeSite({ ...site, pages: [...site.pages, { title: 'Condiciones', showInNav: true, blocks: [{ type: 'text', content: { title: 'Condiciones', body: 'Texto' } }] }, { title: 'Oculta', enabled: false, blocks: [{ type: 'text', content: { title: 'x' } }] }] });
ok(S.resolvePage(dos, 'condiciones', {})?.page.title === 'Condiciones', 'una página se resuelve por su dirección');
ok(S.resolvePage(dos, 'oculta', {}) === null && S.resolvePage(dos, 'oculta', {}, { preview: true }) !== null, 'una página inactiva no existe en público');
ok(S.resolvePage(dos, 'no-existe', {}) === null, 'una dirección desconocida no resuelve');
ok(S.resolvePage(dos, 'condiciones', {}).chrome.cta.href === '/contacto', 'desde otra página, el contacto lleva a la página de contacto (v4.1374)');
ok(S.resolvePage(dos, '', {}).chrome.nav.some(l => l.href === '/condiciones') && !S.resolvePage(dos, '', {}).chrome.nav.some(l => /oculta/.test(l.href)), 'el menú suma las páginas activas');

// ── 4. SEO ───────────────────────────────────────────────────────────
ok(pub.seo.title.includes('Club Platform') && pub.seo.path === '/', 'la portada toma el SEO del sitio');
ok(S.resolvePage(dos, 'condiciones', {}).seo.title === 'Condiciones | Club Platform for Rotary', 'una página sin metatítulo usa «Título | Sitio»');
const xml = S.sitemapXml(dos, 'clubplatform.org', '2026-11-23T10:00:00Z');
ok(xml.includes('<loc>https://clubplatform.org/</loc>') && xml.includes('/condiciones') && !xml.includes('oculta') && xml.includes('<lastmod>2026-11-23</lastmod>'), 'sitemap: sólo páginas activas');
ok(S.robotsTxt('clubplatform.org') === 'User-agent: *\nDisallow: /\n', 'robots: todo cerrado mientras no esté en vivo');
const rb = S.robotsTxt('clubplatform.org', { live: true });
ok(/Disallow: \/admin/.test(rb) && /Disallow: \/api\//.test(rb) && /Disallow: \/vista-previa/.test(rb) && /Sitemap: https:\/\/clubplatform\.org\/sitemap\.xml/.test(rb), 'robots en vivo: nunca el panel, la API ni la vista previa');
const ld = S.structuredData(site, 'clubplatform.org');
ok(ld['@graph'].length === 2 && !JSON.stringify(ld).match(/aggregateRating|review/i), 'datos estructurados: organización y sitio, sin valoraciones');
const { renderPlatformHead, hostMatches, liveSite, resetLiveSiteCache } = await import(`${REPO}/server/lib/platformSiteServe.js`);
const base = '<html lang="es-CO"><head><title>Viejo</title><meta name="description" content="vieja"><meta property="og:url" content="https://clubplatform.org/"><link rel="canonical" href="https://x/"></head><body></body></html>';
const head = renderPlatformHead(base, { config: dos, host: 'clubplatform.org', path: '/condiciones' });
ok(head.includes('<title>Condiciones | Club Platform for Rotary</title>') && head.includes('<link rel="canonical" href="https://clubplatform.org/condiciones">') && !head.includes('Viejo') && head.includes('lang="es"'), 'el head se resuelve en el servidor');
ok(!head.includes('application/ld+json') && renderPlatformHead(base, { config: dos, host: 'clubplatform.org', path: '/' }).includes('application/ld+json'), 'el JSON-LD va sólo en la portada');
ok(renderPlatformHead(base, { config: dos, host: 'clubplatform.org', path: '/oculta' }) === null, 'una página inactiva no tiene documento propio');
{
    // v4.1368: la agenda de capacitación vive en el sitio institucional.
    const th = renderPlatformHead(base, { config: dos, host: 'clubplatform.org', path: '/agendar-capacitacion' });
    ok(th && th.includes('<title>Agendar capacitación | ') && th.includes('href="https://clubplatform.org/agendar-capacitacion"') && !th.includes('application/ld+json'), 'agenda: head propio en el dominio principal, con su canónica');
    ok(S.sitemapXml(dos, 'clubplatform.org').includes('<loc>https://clubplatform.org/agendar-capacitacion</loc>'), 'agenda: está en el sitemap');
    ok(S.RESERVED_SLUGS.includes('agendar-capacitacion') && S.RESERVED_SLUGS.includes('mi-capacitacion'), 'agenda: ninguna página del editor la tapa');
    const ctxA = { page: dos.pages[0], site: dos };
    eq(S.resolveButton({ label: 'Agendar', action: { type: 'training', target: '' } }, ctxA), { label: 'Agendar', icon: undefined, variant: undefined, kind: 'link', href: '/agendar-capacitacion' }, 'agenda: la acción «Agendar capacitación» lleva a /agendar-capacitacion del MISMO sitio');
    ok(S.resolveButton({ label: 'Agendar', action: { type: 'external', target: 'https://app.clubplatform.org/agendar-capacitacion' } }, ctxA).href === '/agendar-capacitacion' && S.resolveButton({ label: 'A', action: { type: 'external', target: 'https://app.clubplatform.org/agendar-capacitacion/?x=1' } }, ctxA).kind === 'link', 'agenda: un enlace al panel /agendar-capacitacion se sirve en el dominio principal');
    ok(S.resolveButton({ label: 'Otro', action: { type: 'external', target: 'https://app.clubplatform.org/login' } }, ctxA).kind === 'external' && S.resolveButton({ label: 'Otro', action: { type: 'external', target: 'https://otro.org/agendar-capacitacion' } }, ctxA).kind === 'external', 'agenda: otros enlaces externos no se tocan');
    ok(S.shapeButton({ label: 'Agendar', action: { type: 'training', target: 'basura' } }).action.type === 'training' && S.shapeButton({ label: 'Agendar', action: { type: 'training', target: 'basura' } }).action.target === '', 'agenda: la acción se guarda sin destino libre');
    ok(read('src/lib/platformSiteSpec.ts').includes("id: 'training'"), 'agenda: el espejo TS ofrece la acción');
    const app = read('src/App.tsx');
    ok(/path="\/agendar-capacitacion" element=\{<PlatformToolPage/.test(app) && /path="\/mi-capacitacion\/:token" element=\{<PlatformToolPage/.test(app), 'agenda y gestión de la cita: dentro de la plantilla del sitio');
    ok(/<Route element=\{<PlatformHostLayout \/>\}>[\s\S]*?path="\/"[\s\S]*?path="\/agendar-capacitacion"[\s\S]*?path="\/mi-capacitacion\/:token"[\s\S]*?path="\*"[\s\S]*?<\/Route>/.test(app), 'v4.1369: portada, agenda, cita y páginas del sitio comparten la plantilla persistente');
    ok(/if \(hash\.startsWith\('#\/'\)\)/.test(app), 'v4.1369: el redirector de enlaces antiguos sólo toca `#/ruta`, no un ancla como `/#que-es`');
    const shellSrc = read('src/components/platform-site/PlatformShellLayout.tsx');
    ok(shellSrc.includes('<PlatformSiteShell chrome={chrome}>') && /<Suspense fallback=\{<ContentLoading \/>\}><Outlet \/><\/Suspense>/.test(shellSrc), 'v4.1369: lo que carga va DENTRO de <main>, con la cabecera montada');
    ok(/if \(!isMainPlatform\) return <Outlet \/>;/.test(read('src/components/platform-site/PlatformHostLayout.tsx')), 'v4.1369: en otros dominios la ruta de diseño es transparente');
    const tool = read('src/pages/PlatformToolPage.tsx');
    ok(tool.includes('window.location.replace(`https://${j.host}${location.pathname}${location.search}') && tool.includes("cache: 'no-store'"), 'app.clubplatform.org lleva la agenda al dominio principal, con sus parámetros');
}
resetLiveSiteCache();
ok(await liveSite({ load: async () => ({ publicLive: false, published: site, publicHost: 'clubplatform.org' }) }) === null, 'publicado pero SIN activar: el dominio no cambia');
resetLiveSiteCache();
const live = await liveSite({ load: async () => ({ publicLive: true, published: site, publicHost: 'clubplatform.org' }) });
ok(hostMatches(live, 'www.clubplatform.org') && !hostMatches(live, 'app.clubplatform.org') && !hostMatches(live, 'rotarypasto.org') && !hostMatches(null, 'clubplatform.org'), 'en vivo: sólo SU dominio; nunca el panel ni el sitio de un club');
resetLiveSiteCache();

// ── 5. Roles y flujo editorial ───────────────────────────────────────
ok(S.can('admin', 'publish') && S.can('admin', 'domain') && S.can('admin', 'members'), 'el administrador central puede todo');
ok(S.can('editor', 'edit') && !S.can('editor', 'publish') && !S.can('editor', 'review') && !S.can('editor', 'domain') && !S.can('editor', 'members'), 'el editor edita y NO publica');
ok(S.can('reviewer', 'review') && S.can('reviewer', 'view') && !S.can('reviewer', 'edit') && !S.can('reviewer', 'publish'), 'el revisor revisa y NO edita');
ok(!S.can(null, 'view') && !S.can('club_admin', 'view'), 'sin rol en el sitio no hay acceso');
ok(S.isCentralAdmin({ role: 'administrator' }) && S.isCentralAdmin({ role: 'superadmin', clubId: 'x' }) && S.isCentralAdmin({ role: 'editor', isSuperAdmin: true }), 'administrador central: superadmin, o administrator sin club');
ok(!S.isCentralAdmin({ role: 'administrator', clubId: 'club-1' }) && !S.isCentralAdmin({ role: 'club_admin' }) && !S.isCentralAdmin({ role: 'district_admin' }) && !S.isCentralAdmin(null), 'el administrador LOCAL de un club no hereda el sitio institucional');
eq(S.ASSIGNABLE_ROLES, ['editor', 'reviewer'], 'el rol de administrador central no se asigna desde el módulo');
const gate = (o) => S.canPublishNow({ role: 'admin', requireReview: true, reviewStatus: 'approved', reviewedVersion: 4, draftVersion: 4, ...o });
ok(gate({}).ok, 'aprobado tal como está: se publica');
ok(gate({ draftVersion: 5 }).ok && gate({ reviewStatus: 'in_review' }).ok && gate({ reviewStatus: 'draft' }).ok, 'v4.1367: el administrador central publica DIRECTO, sin aprobarse a sí mismo');
ok(!gate({ role: 'editor' }).ok && !gate({ role: 'reviewer' }).ok, 'un editor o un revisor no publican');
{
    const ctl = read('server/controllers/platformSiteController.js');
    ok(!/s-maxage=300/.test(ctl) && /no-cache, max-age=0, must-revalidate/.test(ctl), 'v4.1367: lo público no queda en la caché del CDN (un cambio publicado se ve al recargar)');
    ok(/router\.put\('\/admin\/save-publish', ctrl\.canPublish, ctrl\.adminSaveAndPublish\)/.test(read('server/routes/platform-site.js')), 'v4.1367: «Guardar y publicar» sólo para quien puede publicar');
    ok((ctl.match(/resetLiveSiteCache\(\)/g) || []).length >= 2, 'v4.1367: publicar reinicia la memoria del head');
}
ok(gate({ requireReview: false, reviewStatus: 'draft' }).ok, 'sin revisión obligatoria, el administrador central publica');
const cambiado = structuredClone(site); cambiado.pages[0].blocks[0].content.title = 'Otro'; cambiado.pages[0].blocks[1].enabled = false; cambiado.pages[0].blocks.pop();
const diff = S.diffSummary(site, S.shapeSite(cambiado));
ok(diff.some(d => /cambios en «Portada»/.test(d)) && diff.some(d => /ahora oculto/.test(d)) && diff.some(d => /eliminado «Llamado final/.test(d)), 'el historial dice QUÉ cambió');
eq(S.diffSummary(null, site), ['Primera publicación del sitio.'], 'y la primera publicación');
ok(S.PLATFORM_FACTS.some(f => /no deben mencionarse/.test(f)), 'el asistente recibe la prohibición de inventar cifras y clientes');

// ── 6. Controlador: vista previa firmada y asistente ─────────────────
const C = await import(`${REPO}/server/controllers/platformSiteController.js`);
const tok = C.signPreview(1_000_000);
ok(C.verifyPreview(tok, 1_000_001) && !C.verifyPreview(tok, 1_000_000 + 61 * 60 * 1000), 'el token de vista previa vale una hora');
ok(C.sameSiteRedirect('https://www.clubplatform.org/api/platform-config/ping', 'clubplatform.org') && C.sameSiteRedirect('https://clubplatform.org/', 'clubplatform.org'), 'dominio: la redirección raíz ↔ www cuenta como el mismo sitio');
ok(!C.sameSiteRedirect('https://app.clubplatform.org/', 'clubplatform.org') && !C.sameSiteRedirect('https://otro.org/', 'clubplatform.org') && !C.sameSiteRedirect('no-es-url', 'clubplatform.org'), 'dominio: una redirección al panel o a otro sitio NO es conexión');
ok(/AAAA/.test(C.domainHint({ dns: { ok: true, ipv6: ['2a02:4780::1'] }, https: true })) && /certificado/.test(C.domainHint({ dns: { ok: true, ipv6: [] }, https: false, httpsError: 'CERT_HAS_EXPIRED' })) && C.domainHint({ dns: { ok: true, ipv6: [] }, https: true }) === null, 'dominio: el AAAA y el certificado genérico se explican; sin pendientes, nada');
ok(!C.verifyPreview(`${tok}x`, 1_000_001) && !C.verifyPreview('', 0) && !C.verifyPreview('abc.def', 0) && !C.verifyPreview(`${9e15}.${'0'.repeat(64)}`, 0), 'uno alterado o inventado no vale');
const heroC = site.pages[0].blocks[0].content;
const tv = C.textView(heroC);
ok(tv.title && !('buttons' in tv) && !('image' in tv) && !('visual' in tv), 'el asistente sólo lee textos');
const merged = C.mergeText(heroC, { title: 'Nuevo título', visual: 'none', buttons: [{ label: 'HACK', action: { type: 'external', target: 'https://malo.example' } }], image: { url: 'https://malo.example/x.png' }, inventado: 'x' });
ok(merged.title === 'Nuevo título' && merged.visual === 'product' && merged.buttons[0].label === 'Conocer la plataforma' && !('inventado' in merged) && merged.image.url === '', 'y sólo cambia textos: ni enlaces, ni imágenes, ni estructura');
const sol = site.pages[0].blocks.find(b => b.type === 'solutions').content;
ok(C.mergeText(sol, { items: [{ title: 'X', verified: true }] }).items[0].verified === false, 'el asistente NO puede marcar una capacidad como verificada');

// ── 7. Estructura: aislamiento, rutas, montajes, espejo ──────────────
const ensure = read('server/lib/ensurePlatformSiteSchema.js');
const { OWNED_COLUMNS, PLATFORM_SITE_TABLES } = await import(`${REPO}/server/lib/ensurePlatformSiteSchema.js`);
eq(PLATFORM_SITE_TABLES, ['PlatformSite', 'PlatformSiteVersion', 'PlatformSiteEvent', 'PlatformSiteMember', 'PlatformSiteLead', 'PlatformSiteDaily'], 'seis tablas propias');
ok(!/"clubId"/.test(ensure) && !/REFERENCES/i.test(ensure), 'ninguna tabla con `clubId` ni claves foráneas: no es un tenant');
ok(!/DROP |RENAME /.test(ensure), 'ningún DROP ni RENAME');
const addCols = [...ensure.matchAll(/ADD COLUMN IF NOT EXISTS "(\w+)"/g)].map(m => m[1]);
ok(addCols.every(c => Object.values(OWNED_COLUMNS).flat().includes(c)), 'todo ADD COLUMN va enumerado en el atajo');
const store = read('server/lib/platformSiteStore.js');
ok(!/INSERT INTO "Club"|UPDATE "Club"|DELETE FROM "Club"/.test(store), 'el módulo NO escribe en la tabla de clubes');
ok(/SELECT id, name, logo, domain, type, status FROM "Club"/.test(store) && /const publicSite = \(r\) => \(\{ id: r\.id, name: r\.name, logo: r\.logo \|\| '', url: /.test(store), 'y de un club sólo LEE columnas públicas y sólo entrega nombre, logotipo y enlace');
for (const f of ['server/lib/platformSiteStore.js', 'server/controllers/platformSiteController.js', 'server/lib/ensurePlatformSiteSchema.js']) {
    const src = read(f);
    for (const m of src.matchAll(/db\.query\(\s*`([\s\S]*?)`\s*[,)]/g)) ok(!m[1].includes('`'), `${f}: sin comilla invertida dentro de un SQL`);
}
const routes = read('server/routes/platform-site.js');
const adminLines = routes.split('\n').filter(l => /router\.(get|post|put|patch|delete)\('\/admin/.test(l));
ok(adminLines.length >= 24, `rutas del panel (${adminLines.length})`);
ok(adminLines.every(l => /ctrl\.can\w+/.test(l) || /\/admin\/access'/.test(l)), 'TODA ruta del panel pasa por una barrera de permiso');
ok(/router\.use\('\/admin', authMiddleware\)/.test(routes), 'y por la sesión');
ok(/'\/admin\/publish', ctrl\.canPublish/.test(routes) && /'\/admin\/rollback', ctrl\.canPublish/.test(routes) && /'\/admin\/config', ctrl\.canDomain/.test(routes) && /'\/admin\/members', ctrl\.canMembers/.test(routes) && /'\/admin\/create', ctrl\.canPublish/.test(routes), 'publicar, revertir, dominio, accesos y crear: sólo el administrador central');
ok(routes.indexOf("'/admin/members/:id'") > routes.indexOf("'/admin/members'") && routes.indexOf("router.get('/admin',") > routes.indexOf("'/admin/leads/:id'"), 'literal antes que paramétrica');
ok(read('api/index.js').includes("import('../server/routes/platform-site.js')") && read('server/server.js').includes("app.use('/api/platform-site'"), 'montado en producción (api/index.js) y en local');
const ctrlSrc = read('server/controllers/platformSiteController.js');
ok(/confirmHost/.test(ctrlSrc) && /No-store|no-store/.test(ctrlSrc) && /X-Robots-Tag/.test(ctrlSrc), 'activar el dominio exige confirmarlo; la vista previa no se cachea ni se indexa');
ok(/!req\.headers\.authorization/.test(ctrlSrc), 'una petición con sesión del panel no cuenta como visita');
ok(read('scripts/db-push-guard.mjs').includes('PlatformSiteVersion') && PLATFORM_SITE_TABLES.every(t => read('CLAUDE.md').includes(`\`${t}\``)), 'las tablas están en el guardián de db:push y en CLAUDE.md');

// espejo
const mirror = read('src/lib/platformSiteSpec.ts');
const idsOf = (name) => [...(mirror.match(new RegExp(`export const ${name}[^=]*=\\s*([\\s\\S]*?)\\n(?:\\];|\\};)`))?.[1] || '').matchAll(/id: '([a-z-]+)'/g)].map(m => m[1]);
eq(idsOf('BACKGROUNDS'), S.BACKGROUNDS.map(b => b.id), 'espejo: fondos');
eq(idsOf('ICONS'), S.ICONS.map(b => b.id), 'espejo: íconos');
eq(idsOf('BUTTON_ACTIONS'), S.BUTTON_ACTIONS.map(b => b.id), 'espejo: acciones de botón');
eq([...new Set(idsOf('BLOCK_TYPES'))], S.BLOCK_TYPE_IDS, 'espejo: tipos de contenedor');
for (const t of S.BLOCK_TYPE_IDS) ok(mirror.includes(`single: ${S.BLOCK_TYPES[t].single}`) && mirror.includes(S.BLOCK_TYPES[t].label), `espejo: ${t}`);
const iconSrc = read('src/components/platform-site/PlatformIcon.tsx');
for (const i of S.ICON_IDS) ok(new RegExp(`\\b${i}: `).test(iconSrc), `ícono «${i}» se sabe dibujar`);
const view = read('src/components/platform-site/PlatformSiteView.tsx');
for (const t of S.BLOCK_TYPE_IDS) ok(view.includes(`case '${t}':`), `el renderizador pinta «${t}»`);
ok(view.includes('SITE_ACTION_BG') && view.includes('SITE_FOOTER_BG') && view.includes('ctaSkin(CTA_SOLID)') && view.includes('bg-rotary-topbar'), 'reutiliza los patrones de la plantilla institucional');
ok(!/(?:bg|text|border)-rotary-[a-z]+\/\d+/.test(view.replace(/\/\*[\s\S]*?\*\//g, '')), 'ninguna clase rotary-* con opacidad: no existen (v4.719)');
ok(view.includes('data-no-translate'), 'la marca no se traduce');
// La cabecera es la de un sitio institucional, no una propia (v4.1349).
const navbar = read('src/sections/Navbar.tsx'); const topbar = read('src/components/PublicTopBar.tsx');
ok(view.includes('<PublicTopBar rotaryLinks />') && topbar.includes('bg-rotary-topbar') && topbar.includes('https://www.endpolio.org') && topbar.includes('https://my.rotary.org'), 'barra superior institucional: Endpolio.org · My Rotary · idioma');
ok(/rotaryLinks = false/.test(topbar) && topbar.includes('Iniciar sesión'), 'y la barra del calendario no cambia para quien ya la usaba');
ok(view.includes('bg-white shadow-sm sticky top-0 z-50') && navbar.includes('bg-white shadow-sm sticky'), 'cabecera blanca y fija, como el Navbar');
for (const cls of ['text-rotary-blue font-medium text-sm hover:text-rotary-gold transition-colors', 'items-center justify-center gap-2 font-bold text-sm px-5 py-2.5 rounded-full transition-colors', 'bg-white text-rotary-blue ring-1 ring-inset ring-rotary-blue/25 hover:bg-rotary-blue hover:text-white hover:ring-rotary-blue', 'flex items-center justify-between min-h-[4rem] py-2'])
    ok(view.includes(cls) && navbar.includes(cls), `mismas clases que el Navbar: «${cls.slice(0, 40)}…»`);
ok(!/chrome\.header/.test(view), 'ya no hay cabecera oscura propia');
ok(!/dangerouslySetInnerHTML/.test(view + read('src/pages/PlatformSitePage.tsx')), 'nunca HTML crudo');

// dominio y entornos
const app = read('src/App.tsx');
ok(app.includes('path="/admin/sitio-institucional"') && app.includes('path="/vista-previa/sitio-institucional/*"'), 'rutas del módulo y de la vista previa');
ok(/if \(isMainPlatform\) return <PlatformSitePage mode="public" \/>/.test(app), 'el dominio de la plataforma pinta su sitio institucional');
ok(!/location\.replace\('https:\/\/app\.clubplatform\.org\/'\)/.test(read('index.html') + read('src/contexts/ClubContext.tsx')), 'ya no hay redirección a ciegas en el dominio principal');
ok(/window\.location\.replace\(`https:\/\/\$\{ADMIN_HOST\}\/`\)/.test(read('src/pages/PlatformSitePage.tsx')), 'sin sitio en vivo, el dominio sigue llevando al panel');
const apiIdx = read('api/index.js');
ok(/isMainDomain && !isSystemPath && !institutionalLive/.test(apiIdx), 'la redirección del servidor se apaga SÓLO con el sitio en vivo');
ok(/req\.path\.startsWith\('\/vista-previa'\)\) res\.setHeader\('X-Robots-Tag', 'noindex, nofollow'\)/.test(apiIdx), 'la vista previa nunca se indexa');
const an = read('server/routes/analytics.js');
ok(an.includes("id: 'platform-site'") && an.includes('Club Platform — Institucional') && an.includes('exactHostnames: true') && /BEGINS_WITH', value: '\/admin'/.test(an), 'analíticas: entrada propia, host exacto y sin /admin');
ok(read('src/components/admin/AdminLayout.tsx').includes("path: '/admin/sitio-institucional'"), 'entrada en el menú del panel central');
ok(!read('server/lib/entityTypes.js').includes("'platform'"), 'NO se agregó un tipo de sitio «platform» a los tenants');

// ── Color del logotipo del pie (v4.1435) ─────────────────────────────
{
    const d = S.defaultSite();
    ok(d.settings.footer.logoTone === 'white', 'pie (v4.1435): el logotipo en blanco de fábrica, como My Rotary');
    eq(S.FOOTER_LOGO_TONES.map(x => x.id), ['white', 'gray', 'grayscale', 'original'], 'pie (v4.1435): los cuatro tonos del logotipo');
    for (const t of ['gray', 'grayscale', 'original']) { const x = S.defaultSite(); x.settings.footer.logoTone = t; ok(S.shapeSite(x).settings.footer.logoTone === t, `pie (v4.1435): se guarda el tono «${t}»`); }
    const y = S.defaultSite(); y.settings.footer.logoTone = 'red;filter:url(x)'; ok(S.shapeSite(y).settings.footer.logoTone === 'white', 'pie (v4.1435): un tono desconocido vuelve a blanco');
    const z = S.defaultSite(); delete z.settings.footer.logoTone; ok(S.shapeSite(z).settings.footer.logoTone === 'white', 'pie (v4.1435): un sitio guardado antes del ajuste queda en blanco');
    const w = S.defaultSite(); w.settings.footer.logoUrl = 'https://ejemplo.org/logo.png'; w.settings.footer.logoTone = 'gray';
    ok(S.resolvePage(S.shapeSite(w), '', { sites: [] }).chrome.footer.logoTone === 'gray', 'pie (v4.1435): el tono llega al sitio público');
    const ts = read('src/lib/platformSiteSpec.ts');
    ok(S.FOOTER_LOGO_TONES.every(x => ts.includes(`{ id: '${x.id}', label: '${x.label}' }`)) && ts.includes("white: 'brightness(0) invert(1)'"), 'pie (v4.1435): el cliente es espejo del servidor y «blanco» es brightness(0) invert(1)');
    ok(read('src/components/platform-site/PlatformSiteView.tsx').includes('FOOTER_LOGO_FILTER[f.logoTone'), 'pie (v4.1435): el pie aplica el filtro al logotipo');
}

// ── «Beneficios» en el azul pizarra del pie de rotary.org (v4.1436) ──
{
    ok(S.BACKGROUND_IDS.includes('slate') && S.SITE_SCHEMA_VERSION >= 13, 'beneficios: fondo «slate» en el catálogo y esquema 13');
    const fab = S.defaultSite();
    const bf = fab?.pages?.[0]?.blocks?.find(b => b.type === 'benefits');
    ok(bf && bf.style.background === 'slate', 'beneficios: de fábrica en azul pizarra');
    const viejo = { schemaVersion: 12, settings: {}, pages: [{ id: 'inicio', slug: '', title: 'Inicio', blocks: [
        { id: 'b1', type: 'benefits', name: 'B', style: { background: 'white' }, content: { items: [{ title: 'x' }] } },
        { id: 'b2', type: 'benefits', name: 'B2', style: { background: 'gray' }, content: { items: [{ title: 'y' }] } },
    ] }] };
    const m = S.shapeSite(viejo, { draft: false });
    const [m1, m2] = m.pages[0].blocks.filter(b => b.type === 'benefits');
    ok(m1.style.background === 'slate' && m2.style.background === 'gray', 'beneficios: migración 12 → 13 sólo cambia el blanco de fábrica');
    const again = S.shapeSite({ ...m, pages: m.pages.map(p => ({ ...p, blocks: p.blocks.map(b => b.id === m1.id ? { ...b, style: { ...b.style, background: 'white' } } : b) })) }, { draft: false });
    ok(again.pages[0].blocks.find(b => b.id === m1.id).style.background === 'white', 'beneficios: después de migrar, el blanco elegido a mano se respeta');
    const ts = read('src/lib/platformSiteSpec.ts');
    ok(ts.includes("slate: { section: 'bg-[#212C3F]', dark: true }") && ts.includes("{ id: 'slate'"), 'beneficios: espejo TS con #212C3F oscuro');
    ok(/text-white\/85/.test(read('src/components/platform-site/PlatformSiteView.tsx')), 'beneficios: textos claros sobre fondo oscuro');
}

// ── Pie institucional con el patrón de My Rotary (v4.1386) ───────────
{
    const d = S.defaultSite(); const f = d.settings.footer;
    ok(f.style === 'myrotary', 'pie: de fábrica, el patrón de My Rotary');
    eq(f.colors, { bg: '#0C3C7C', utilityBg: '#323C44', text: '#FFFFFF' }, 'pie: los colores medidos en my.rotary.org');
    eq(f.layout, { maxWidth: 1200, padY: 40, padX: 40, gap: 32, iconSize: 24 }, 'pie: las medidas de rwc-footer-v2');
    ok(f.holder === 'Club Platform' && !/rotary international/i.test(f.holder + f.copyright), 'pie: el titular es Club Platform, nunca Rotary International');
    const r = S.resolvePage(d, '', { sites: [] }).chrome.footer;
    eq(r.links.map(l => l.label), ['Comunícate con nosotros', 'Club Platform', 'Rotary.org'], 'pie: tres enlaces de fábrica con destino real');
    const ro = r.links.find(l => l.label === 'Rotary.org');
    ok(ro.kind === 'external' && ro.href === 'https://www.rotary.org/es' && ro.newTab && ro.externalIcon, 'pie: Rotary.org externo, en pestaña nueva y con su ícono');
    ok(r.links.find(l => l.label === 'Comunícate con nosotros').href.endsWith('/contacto'), 'pie: «Comunícate con nosotros» va a /contacto');
    eq(r.social, [], 'pie: sin redes de fábrica (nunca los perfiles de Rotary)');
    ok(r.privacy === null && r.terms === null, 'pie: sin destino, Privacidad y Condiciones no se muestran (nada de enlaces rotos)');

    const x = structuredClone(d);
    x.settings.footer.social = [{ id: 'linkedin', url: 'https://www.linkedin.com/company/clubplatform', enabled: true }, { id: 'x', url: 'http://x.com/cp', enabled: true }, { id: 'youtube', url: 'javascript:alert(1)', enabled: true }, { id: 'tiktok', url: 'https://tiktok.com/@a', enabled: true }, { id: 'linkedin', url: 'https://otro', enabled: true }];
    x.settings.footer.colors = { bg: 'red', utilityBg: '#112233', text: '#fff;background:url(x)' };
    x.settings.footer.layout = { maxWidth: 99999, padY: -5, padX: 'a', gap: 20, iconSize: 28 };
    x.settings.footer.links.push({ id: 'oculto', label: 'Oculto', action: { type: 'external', target: 'https://ejemplo.org' }, enabled: false });
    x.settings.footer.privacy = { type: 'page', target: '' };
    x.settings.footer.terms = { type: 'external', target: 'https://clubplatform.org/condiciones' };
    const sx = S.shapeSite(x); const fx = sx.settings.footer;
    eq(fx.social.map(s => s.id), ['linkedin', 'x', 'youtube', 'facebook', 'instagram'], 'pie: redes de lista cerrada, en el orden elegido, sin repetidas y completadas');
    eq(fx.social.filter(s => s.url).map(s => s.id), ['linkedin'], 'pie: sólo direcciones https (ni http ni javascript:)');
    eq(fx.colors, { bg: '#0C3C7C', utilityBg: '#112233', text: '#FFFFFF' }, 'pie: un color inválido vuelve al de fábrica');
    ok(fx.layout.maxWidth === 1600 && fx.layout.padY === 16 && fx.layout.padX === 40 && fx.layout.gap === 20, 'pie: medidas acotadas a FOOTER_LIMITS');
    const rx = S.resolvePage(sx, '', { sites: [] }).chrome.footer;
    ok(!rx.links.some(l => l.label === 'Oculto'), 'pie: un enlace desactivado no se publica');
    eq(rx.social.map(s => s.id), ['linkedin'], 'pie: en público sólo las redes con dirección');
    ok(rx.privacy && rx.privacy.label === 'Política de Privacidad' && rx.terms.href === 'https://clubplatform.org/condiciones', 'pie: con destino, los enlaces legales aparecen');

    const old = structuredClone(d); old.schemaVersion = 8; old.settings.footer = { text: 'Hola', note: 'Nota', links: [] };
    const mo = S.shapeSite(old);
    ok(mo.schemaVersion === S.SITE_SCHEMA_VERSION && mo.settings.footer.links.length === 3, 'pie: migración 8 → 9 pone los enlaces de fábrica si no había');
    {
        // v4.1402 — «Qué es» con la textura gris de «Preguntas frecuentes».
        const fresh = S.defaultSite(); const ab = fresh.pages[0].blocks.find(b => b.type === 'about');
        ok(ab.style.background === 'gray', 'qué es: nace con el fondo gris con textura');
        const v9 = structuredClone(fresh); v9.schemaVersion = 9; v9.pages[0].blocks.find(b => b.type === 'about').style.background = 'white';
        ok(S.shapeSite(v9).pages[0].blocks.find(b => b.type === 'about').style.background === 'gray', 'qué es: migración 9 → 10 pasa el blanco de fábrica a gris');
        const v9b = structuredClone(fresh); v9b.schemaVersion = 9; v9b.pages[0].blocks.find(b => b.type === 'about').style.background = 'light';
        ok(S.shapeSite(v9b).pages[0].blocks.find(b => b.type === 'about').style.background === 'light', 'qué es: un fondo elegido a mano se respeta');
        const v10 = structuredClone(fresh); v10.pages[0].blocks.find(b => b.type === 'about').style.background = 'white';
        ok(S.shapeSite(v10).pages[0].blocks.find(b => b.type === 'about').style.background === 'white', 'qué es: ya en esquema 10, volver a blanco se respeta');
    }
    ok(mo.settings.footer.text === 'Hola' && mo.settings.footer.note === 'Nota', 'pie: y conserva texto y nota');
    const keep = structuredClone(d); keep.schemaVersion = 8; keep.settings.footer.links = [{ id: 'm', label: 'Mío', action: { type: 'external', target: 'https://ejemplo.org' } }];
    eq(S.shapeSite(keep).settings.footer.links.map(l => l.label), ['Mío'], 'pie: la migración no pisa enlaces propios');
    const cl = structuredClone(d); cl.settings.footer.style = 'classic';
    ok(S.resolvePage(S.shapeSite(cl), '', { sites: [] }).chrome.footer.style === 'classic', 'pie: el anterior sigue disponible');
    const bogus = structuredClone(d); bogus.settings.footer.style = '<script>';
    ok(S.shapeSite(bogus).settings.footer.style === 'myrotary', 'pie: estilo de lista cerrada');

    // Aislamiento: sólo el sitio institucional pinta este pie.
    const view = read('src/components/platform-site/PlatformSiteView.tsx');
    ok(/data-footer="myrotary"/.test(view) && /chrome\.footer\.style === 'classic'/.test(view), 'pie: lo pinta PlatformSiteView');
    const club = read('src/sections/Footer.tsx');
    ok(!/data-footer="myrotary"|InstitutionalFooter|SocialIcons/.test(club), 'pie: el Footer de clubes, distritos y eventos no cambia');
    const spec = read('src/lib/platformSiteSpec.ts');
    ok(spec.includes("bg: '#0C3C7C', utilityBg: '#323C44'") && /SITE_SCHEMA_VERSION = (9|[1-9]\d+);/.test(spec), 'pie: espejo del navegador con los mismos valores');
}

// ── v4.1437: «Soluciones → Distritos» ───────────────────────────────
{
    const D = await import(`${REPO}/server/lib/platformDistrictPage.js`);
    const base = S.shapeSite(S.defaultSite());
    const dp = base.pages.find(p => p.slug === 'soluciones/distritos');
    eq(dp?.blocks.map(b => b.type), ['hero', 'purpose', 'capabilities', 'ecosystem', 'cases', 'support', 'faq'], 'distritos: los siete bloques del encargo, en orden');
    ok(dp.showInNav === false && dp.seo.title === 'Club Platform para distritos rotarios | Gestión y comunicación distrital' && dp.seo.description.length <= 200, 'distritos: título SEO completo (no se recorta a 70) y descripción del encargo');
    ok(S.slugifyPath('/Soluciones/ Distritos/') === 'soluciones/distritos' && S.slugifyPath('a/b/c/d') === 'a/b/c' && S.slugifyPath('../admin') === 'admin', 'dirección: hasta tres niveles, sin «..» ni barras sobrantes');
    ok(!S.validateSite({ ...base, pages: [...base.pages, { ...base.pages[1], id: 'otra', slug: 'admin/x' }] }).ok, 'dirección: el primer nivel no puede ser un nombre reservado');
    // Publicar no anuncia lo que no está verificado ni autorizado.
    const pub = S.resolvePage(base, 'soluciones/distritos', { sites: [] });
    eq(pub.blocks.map(b => b.type), ['hero', 'purpose', 'ecosystem', 'support', 'faq'], 'distritos PÚBLICO: sin categorías verificadas ni casos autorizados, esos bloques no salen');
    const prev = S.resolvePage(base, 'soluciones/distritos', { sites: [] }, { preview: true });
    ok(prev.blocks.length === 7 && prev.blocks.find(b => b.type === 'capabilities').data.items.length === 8 && prev.blocks.find(b => b.type === 'cases').data.items.length === 3, 'distritos VISTA PREVIA: los siete, con sus avisos');
    ok(prev.blocks.find(b => b.type === 'capabilities').data.ai.assistants.filter(a => a.status === 'pilot').length === 2, 'distritos: marketing y analítica se muestran «En piloto», no como operativos');
    const v = structuredClone(base); const vp = v.pages.find(p => p.slug === 'soluciones/distritos');
    vp.blocks.find(b => b.type === 'capabilities').content.items.find(i => i.id === 'cap-eventos').verified = true;
    const caps = S.resolvePage(v, 'soluciones/distritos', {}).blocks.find(b => b.type === 'capabilities');
    ok(caps.data.items.map(i => i.id).join() === 'cap-eventos' && caps.data.ai === null, 'distritos: el esquema de IA no sale si su categoría no está verificada');
    vp.blocks.find(b => b.type === 'capabilities').content.items.find(i => i.id === 'cap-ia').verified = true;
    ok(S.resolvePage(v, 'soluciones/distritos', {}).blocks.find(b => b.type === 'capabilities').data.ai?.assistants.length === 6, 'distritos: con la categoría de IA verificada, el esquema acompaña');
    vp.blocks.find(b => b.type === 'cases').content.items[0].authorized = true;
    ok(S.resolvePage(v, 'soluciones/distritos', {}).blocks.find(b => b.type === 'cases').data.items.length === 1, 'distritos: sólo las experiencias autorizadas');
    // Datos estructurados: FAQPage en Distritos, la portada igual que antes.
    const ld = S.pageStructuredData(base, dp, 'clubplatform.org');
    const faq = ld?.['@graph']?.find(x => x['@type'] === 'FAQPage') || (ld?.['@type'] === 'FAQPage' ? ld : null);
    ok(faq && faq.mainEntity.length === 10, 'distritos: FAQPage con las diez preguntas');
    const home = S.pageStructuredData(base, base.pages[0], 'clubplatform.org');
    ok(!JSON.stringify(home).includes('FAQPage'), 'portada: sin FAQPage (su sección de preguntas no lo activa)');
    // Migración del borrador guardado en el esquema 13; lo publicado no cambia.
    const v13 = S.defaultSite(); v13.schemaVersion = 13; v13.pages = [v13.pages[0]];
    v13.settings.nav.links = v13.settings.nav.links.map(l => (l.id === 'nav-soluciones' ? { id: l.id, label: 'Soluciones', icon: '', action: { type: 'section', target: 'soluciones' } } : l)).filter(l => !(l.children || []).length || l.id !== 'nav-soluciones');
    const dr = S.shapeSite(v13, { draft: true }); const pb = S.shapeSite(v13);
    ok(dr.pages.length === 2 && pb.pages.length === 1, 'esquema 14: el borrador gana la página de Distritos; lo publicado queda igual');
    const sol = dr.settings.nav.links.find(l => l.label === 'Soluciones');
    ok(sol && sol.children.map(c => c.label).join() === 'Todas las soluciones,Distritos' && sol.children[0].action.target === 'soluciones', 'esquema 14: «Soluciones» pasa a desplegable y conserva su destino como «Todas las soluciones»');
    const again = S.shapeSite({ ...dr, schemaVersion: 13 }, { draft: true });
    ok(again.pages.length === 2 && again.settings.nav.links.filter(l => l.label === 'Soluciones').length === 1 && again.settings.nav.links.find(l => l.label === 'Soluciones').children.length === 2, 'esquema 14: la migración es idempotente');
    ok(D.DISTRICT_PAGE_SLUG === 'soluciones/distritos', 'distritos: la dirección es la del encargo');
    // Lo que se pinta: renderizador, accesibilidad y movimiento.
    const SB = read('src/components/platform-site/SolutionBlocks.tsx');
    ok(SB.includes('prefers-reduced-motion') && SB.includes('IntersectionObserver') && SB.includes('aria-expanded') && SB.includes('role="img"'), 'distritos: animación que respeta «Reducir movimiento», se pausa fuera de pantalla y detalle accesible');
    ok(!/<audio|autoPlay(?! muted)/.test(SB) && !/font-family|fontFamily/.test(SB) && !/(?:bg|text|border)-rotary-[a-z]+\/\d+/.test(SB), 'distritos: sin audio, sin otra tipografía y sin clases rotary-* con opacidad');
    ok(SB.includes("typeof w.gtag !== 'function'") && SB.includes('try {'), 'distritos: la medición de los botones nunca rompe la página');
    const SF = read('src/components/admin/platform-site/SolutionFields.tsx');
    ok(SF.includes('Sin verificar: no se publica') && SF.includes('Sin autorizar: no se publica') && SF.includes('ASSISTANT_STATUSES'), 'distritos: el editor muestra verificación, autorización y estado real de los asistentes');
    const ctrl = read('server/controllers/platformSiteController.js'); const serve = read('server/lib/platformSiteServe.js');
    ok(ctrl.includes('pageStructuredData(') && serve.includes('pageStructuredData('), 'distritos: los datos estructurados se calculan por página en la vista y en el servidor');
}

console.log(`✓ [test-platform-site] ${n} comprobaciones del criterio.`);

// ════════════════════════════════════════════════════════════════════
// Parte 2 — integración
// ════════════════════════════════════════════════════════════════════
if (!process.env.TEST_DATABASE_URL) {
    console.log('  (Sin TEST_DATABASE_URL: se omite la integración con la base.)');
    process.exit(0);
}
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.TEST_DATABASE_URL)) { console.error('TEST_DATABASE_URL parece de un entorno real. Abortando.'); process.exit(1); }
const { default: db } = await import(`${REPO}/server/lib/db.js`);
let m = 0;
const check = (name, c) => { assert.ok(c, name); m++; console.log(`  ✓ ${name}`); };
try {
    for (const t of PLATFORM_SITE_TABLES) await db.query(`DROP TABLE IF EXISTS "${t}" CASCADE`);
    // Base de PRUEBA y local: las dos tablas ajenas se recrean con lo mínimo.
    await db.query(`DROP TABLE IF EXISTS "User", "Club" CASCADE`);
    await db.query(`CREATE TABLE "User" (id TEXT PRIMARY KEY, email TEXT UNIQUE, role TEXT)`);
    await db.query(`CREATE TABLE "Club" (id TEXT PRIMARY KEY, name TEXT, logo TEXT, domain TEXT, type TEXT, status TEXT)`);
    await db.query(`INSERT INTO "User" (id, email, role) VALUES ('ps-ed', 'editora@ejemplo.org', 'editor'), ('ps-rev', 'revisor@ejemplo.org', 'editor')`);
    await db.query(`INSERT INTO "Club" (id, name, logo, domain, type, status) VALUES ('ps-a', 'Rotary Publicado', 'https://x/l.png', 'rotarypublicado.org', 'club', 'active'), ('ps-b', 'En subdominio', NULL, 'x.clubplatform.org', 'club', 'active'), ('ps-c', 'Suspendido', NULL, 'suspendido.org', 'club', 'suspended')`);
    const { default: St } = await import(`${REPO}/server/lib/platformSiteStore.js`);
    const admin = { id: 'u-admin', name: 'Admin Central' };

    check('sin crear, el sitio no existe', (await St.getSite()) === null);
    const c1 = await St.createSite({ actor: admin });
    check('se crea en BORRADOR, sin versión publicada y sin dominio activo', c1.created && c1.site.published === null && c1.site.publicLive === false && c1.site.draftVersion === 1 && c1.site.requireReview === true);
    check('crear dos veces no duplica', (await St.createSite({ actor: admin })).created === false && (await db.query(`SELECT COUNT(*)::int n FROM "PlatformSite"`)).rows[0].n === 1);
    check('el dominio no se puede activar sin publicar', (await St.updateConfig({ publicLive: true }, { actor: admin })).ok === false);

    const d = structuredClone(c1.site.draft); d.pages[0].blocks[0].content.title = 'Título editado';
    const s1 = await St.saveDraft(S.shapeSite(d), { actor: { id: 'ps-ed', name: 'Editora' }, baseVersion: 1 });
    check('guardar sube la versión del borrador', s1.ok && s1.site.draftVersion === 2 && s1.site.updatedByName === 'Editora');
    check('guardar sobre una versión vieja es un CONFLICTO, no una sobrescritura', (await St.saveDraft(S.shapeSite(d), { actor: admin, baseVersion: 1 })).conflict === true);
    check('el borrador no es público', (await St.getSite()).published === null);

    check('publicar sobre una versión vieja no publica', (await St.publish({ actor: admin, baseVersion: 1 })).conflict === true);
    await St.setReview('in_review', { actor: { id: 'ps-ed', name: 'Editora' }, baseVersion: 2 });
    const ap = await St.setReview('approved', { actor: { id: 'ps-rev', name: 'Revisor' }, baseVersion: 2, note: 'ok' });
    check('la aprobación queda atada a ESA versión del borrador', ap.site.reviewStatus === 'approved' && ap.site.reviewedVersion === 2 && ap.site.reviewedByName === 'Revisor');
    const p1 = await St.publish({ actor: admin, baseVersion: 2, note: 'Lanzamiento' });
    check('publicar escribe la versión 1 con su resumen', p1.ok && p1.site.publishedVersion === 1 && p1.site.published.pages[0].blocks[0].content.title === 'Título editado');
    const vs1 = await St.versions();
    check('la versión es inmutable y dice qué cambió', vs1.length === 1 && vs1[0].summary[0] === 'Primera publicación del sitio.' && vs1[0].note === 'Lanzamiento');

    const d2 = structuredClone(p1.site.draft); d2.pages[0].blocks[0].content.title = 'Título con error';
    const s2 = await St.saveDraft(S.shapeSite(d2), { actor: admin, baseVersion: 2 });
    check('editar después de aprobar vuelve a «borrador»', s2.site.reviewStatus === 'draft' && s2.site.draftVersion === 3);
    check('y lo publicado NO cambia', (await St.getSite()).published.pages[0].blocks[0].content.title === 'Título editado');
    check('un editor no puede publicarlo', S.canPublishNow({ role: 'editor', requireReview: true, reviewStatus: s2.site.reviewStatus, reviewedVersion: s2.site.reviewedVersion, draftVersion: s2.site.draftVersion }).ok === false);
    await St.setReview('approved', { actor: admin, baseVersion: 3 });
    const p2 = await St.publish({ actor: admin, baseVersion: 3, note: 'Con error' });
    check('segunda publicación', p2.ok && p2.site.publishedVersion === 2 && (await St.versions())[0].summary.some(x => /cambios en «Portada»/.test(x)));

    const rbk = await St.rollback(1, { actor: admin, note: 'Título equivocado' });
    check('REVERSIÓN: el público vuelve a ver la versión 1, como versión nueva', rbk.ok && rbk.site.publishedVersion === 3 && rbk.site.published.pages[0].blocks[0].content.title === 'Título editado');
    const vs3 = await St.versions();
    check('sin borrar nada: quedan las tres, y la última anota de cuál salió', vs3.length === 3 && vs3[0].restoredFrom === 1 && vs3[1].version === 2);
    check('el borrador queda igual a lo publicado', rbk.site.draft.pages[0].blocks[0].content.title === 'Título editado' && Number(rbk.site.publishedDraftVersion) === Number(rbk.site.draftVersion));
    const rtd = await St.restoreToDraft(2, { actor: admin });
    check('restaurar al borrador no toca lo publicado', rtd.ok && rtd.site.draft.pages[0].blocks[0].content.title === 'Título con error' && rtd.site.published.pages[0].blocks[0].content.title === 'Título editado');
    check('una versión que no existe no se restaura', (await St.rollback(99, { actor: admin })).ok === false);

    check('dominio inválido rechazado', (await St.updateConfig({ publicHost: 'no es un dominio' }, { actor: admin })).ok === false);
    const liveOn = await St.updateConfig({ publicLive: true }, { actor: admin });
    check('con versión publicada, el sitio se activa y queda quién y cuándo', liveOn.ok && liveOn.site.publicLive === true && liveOn.site.liveByName === 'Admin Central' && liveOn.site.liveAt);
    check('y se desactiva', (await St.updateConfig({ publicLive: false }, { actor: admin })).site.publicLive === false);

    check('acceso sólo a cuentas que existen', (await St.upsertMember({ email: 'nadie@ejemplo.org', role: 'editor' }, { actor: admin })).ok === false);
    check('el rol de administrador no se concede aquí', (await St.upsertMember({ email: 'editora@ejemplo.org', role: 'admin' }, { actor: admin })).ok === false);
    await St.upsertMember({ email: 'Editora@Ejemplo.org', role: 'editor' }, { actor: admin });
    await St.upsertMember({ email: 'revisor@ejemplo.org', role: 'reviewer' }, { actor: admin });
    check('rol por id o por correo', (await St.memberRole({ userId: 'ps-ed' })) === 'editor' && (await St.memberRole({ email: 'REVISOR@ejemplo.org' })) === 'reviewer');
    check('quien no está en la lista no tiene rol', (await St.memberRole({ userId: 'otro', email: 'club@ejemplo.org' })) === null && (await St.memberRole({})) === null);
    const mem = await St.members();
    await St.removeMember(mem.find(x => x.role === 'editor').id, { actor: admin });
    check('retirar un acceso surte efecto en la siguiente petición', (await St.memberRole({ userId: 'ps-ed', email: 'editora@ejemplo.org' })) === null);

    const eco = await St.ecosystemSites();
    check('sitios del ecosistema: sólo publicados y con dominio propio', eco.some(x => x.id === 'ps-a') && !eco.some(x => ['ps-b', 'ps-c'].includes(x.id)));
    check('y sólo datos públicos', JSON.stringify(Object.keys(eco.find(x => x.id === 'ps-a')).sort()) === JSON.stringify(['id', 'kind', 'logo', 'name', 'url']));
    check('acotado a los elegidos', (await St.ecosystemSites(['ps-a', 'ps-c'])).length === 1 && (await St.ecosystemSites([])).length === 0);

    const lead = await St.createLead({ name: 'Ana', email: 'ana@ejemplo.org', organization: 'Rotary X', message: 'Hola', consentText: 'Autorizo' });
    check('una solicitud queda guardada con su consentimiento', lead.id && (await db.query(`SELECT "consentAt", status FROM "PlatformSiteLead" WHERE id = $1`, [lead.id])).rows[0].status === 'nueva');
    check('freno por correo', (await St.recentLeadCount('ANA@ejemplo.org')) === 1);
    await St.updateLead(lead.id, { status: 'respondida' }, { actor: admin });
    const ll = await St.listLeads({ status: 'respondida' });
    check('se gestiona y se filtra', ll.leads.length === 1 && ll.counts.respondida === 1 && ll.leads[0].handledByName === 'Admin Central');
    check('la tabla de solicitudes no guarda IP', !(await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'PlatformSiteLead'`)).rows.some(r => /ip|agent/i.test(r.column_name)));

    await St.recordVisit('/', { firstToday: true }); await St.recordVisit('/', {}); await St.recordVisit('/condiciones', { firstToday: true });
    const stats = await St.visitStats(30);
    check('visitas por día y página, sin datos personales', stats.totals.views === 3 && stats.totals.visitors === 2 && stats.pages[0].path === '/' && stats.pages[0].views === 2);

    const ev = await St.events(200);
    for (const a of ['site_created', 'draft_saved', 'review_approved', 'published', 'rolled_back', 'version_restored_to_draft', 'config_updated', 'member_granted', 'member_removed', 'lead_updated']) check(`bitácora: ${a}`, ev.some(e => e.action === a));
    // v4.1431: un sitio guardado en esquema 11 (sin el Bloque 04). El borrador lo
    // muestra con la propuesta; lo publicado sigue igual; publicar saca lo que se vio.
    {
        const v11 = JSON.parse(JSON.stringify(S.defaultSite())); v11.schemaVersion = 11;
        v11.pages[0].blocks = v11.pages[0].blocks.filter(b => b.type !== 'talent');
        v11.pages[0].blocks.find(b => b.type === 'process').enabled = true;
        await db.query(`UPDATE "PlatformSite" SET draft = $1::jsonb, published = $1::jsonb`, [JSON.stringify(v11)]);
        const g = await St.getSite();
        const tal = (x) => x.pages[0].blocks.find(b => b.type === 'talent');
        check('esquema 12: el borrador muestra «Talento rotario» con la propuesta', tal(g.draft)?.enabled === true && tal(g.draft).content.replaced.length === 2 && !g.draft.pages[0].blocks.find(b => b.type === 'benefits').enabled);
        check('esquema 12: lo publicado lo trae OCULTO y no cambia nada más', tal(g.published)?.enabled === false && g.published.pages[0].blocks.find(b => b.type === 'benefits').enabled === true);
        const raw = (await db.query(`SELECT draft FROM "PlatformSite"`)).rows[0].draft;
        check('esquema 12: leer no escribe en la base', raw.schemaVersion === 11);
        const pub = await St.publish({ actor: admin, baseVersion: g.draftVersion, note: 'Bloque 04' });
        check('esquema 12: publicar saca EXACTAMENTE lo revisado en la vista previa', pub.ok && tal(pub.site.published).enabled === true && !pub.site.published.pages[0].blocks.find(b => b.type === 'benefits').enabled && JSON.stringify(pub.site.published) === JSON.stringify(g.draft));
        check('esquema 12: y la versión guardada es la saneada', (await db.query(`SELECT config FROM "PlatformSiteVersion" ORDER BY version DESC LIMIT 1`)).rows[0].config.schemaVersion === S.SITE_SCHEMA_VERSION);
    }
    check('ninguna fila nueva en la tabla de clubes', (await db.query(`SELECT COUNT(*)::int n FROM "Club" WHERE type = 'platform' OR name ILIKE '%Club Platform%'`)).rows[0].n === 0);
    console.log(`✓ [test-platform-site] integración: ${m} comprobaciones.`);
} finally {
    await db.pool.end().catch(() => {});
}
