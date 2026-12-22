import express from 'express';
import db from '../lib/db.js';
import { 
    getPublicPosts, 
    getPublicPostById, 
    getPublicProjects, 
    getPublicProjectById, 
    getPublicTestimonials,
    getPostComments,
    createPostComment
} from '../controllers/contentController.js';
import { getPublicSections } from '../controllers/cmsController.js';
import { recordPublicArticleView } from '../controllers/submissionArticleController.js';
import { canonicalDomain, domainCandidates, subdomainLabel } from '../lib/domains.js';
import { normDomainSql } from '../lib/siteDomainGuard.js';
import { DISTRICT_SITE_SQL, districtSiteParams, pickDistrictSite, districtBranding } from '../lib/districtSite.js';
import { serverTiming } from '../lib/resilience.js';
import { SITE_CONFIG_BUDGET, siteConfigCacheKey } from '../lib/documentBudget.js';
import { siteConfigCache } from '../lib/siteConfigCache.js';
import { describeLifecycle, isPubliclyVisible, partitionPublicEvents } from '../lib/eventLifecycle.js';
import { resolveSiteEventTimezone } from '../lib/siteEventTimezone.js';
import { stripPrivateHotelsFields } from '../lib/eventHotels.js';

const router = express.Router();

// Get club by domain or subdomain
/**
 * La configuración del sitio que pinta la SPA, con TOPE de tiempo y caché con
 * respaldo (v4.1180).
 *
 * Hasta v4.1179 cada visita la recalculaba entera —ocho o más consultas
 * encadenadas a la base— y sin tope: con la base lenta, el navegador se quedaba
 * en «Cargando plataforma...» indefinidamente. Ahora:
 *   - lo fresco (20 s) se sirve sin tocar la base;
 *   - con la base caída o lenta se sirve la última configuración buena del
 *     dominio (hasta 6 h), con `X-Site-Config: stale`;
 *   - `fresh=1` se salta lo fresco: es lo que pide el panel tras guardar, para
 *     ver su cambio en el acto (y sigue cayendo a lo viejo si la base falla).
 * Las visitas simultáneas al mismo dominio comparten un solo cálculo.
 */
// La caché vive en `server/lib/siteConfigCache.js` desde v4.1204: guardar un
// sitio desde el panel la vacía (`invalidateSiteConfig`).

router.get('/by-domain', async (req, res) => {
    const { domain, preview, fresh } = req.query;
    if (!domain) {
        return res.status(400).json({ error: 'Domain is required' });
    }
    const t0 = Date.now();
    try {
        const out = await siteConfigCache.get(
            siteConfigCacheKey(domain, preview),
            () => computeSiteConfig(String(domain), preview),
            { deadlineMs: SITE_CONFIG_BUDGET.computeMs, bypass: fresh === '1' || fresh === 'true' },
        );
        if (out.error) console.warn(`[by-domain] ${domain}: se sirve la última configuración buena (${out.error.message})`);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Site-Config', out.source);
        res.setHeader('Server-Timing', serverTiming([['site', Date.now() - t0, out.source]]));
        res.json(out.value);
    } catch (error) {
        console.error('Error fetching club:', error);
        // Sin pila hacia el navegador: es información interna del servidor.
        // `code` distingue una demora de un fallo para quien diagnostica.
        // Una base que no responde (tope vencido, o Prisma sin conexión: P1xxx
        // o PrismaClientInitializationError) es una dependencia NO DISPONIBLE,
        // no un error del código: 503, que el navegador reintenta.
        const unavailable = error?.code === 'DEADLINE_EXCEEDED'
            || /^P1\d{3}$/.test(String(error?.errorCode || error?.code || ''))
            || error?.name === 'PrismaClientInitializationError';
        res.setHeader('Cache-Control', 'no-store');
        res.status(unavailable ? 503 : 500)
            .json({ error: unavailable ? 'Service unavailable' : 'Internal server error', code: error?.code || error?.errorCode || (unavailable ? 'DB_UNAVAILABLE' : 'ERROR'), message: error.message });
    }
});

async function computeSiteConfig(domain, preview) {
    {
        // Forma canónica de lo que se pide: minúsculas, sin protocolo, sin ruta,
        // sin puerto, sin punto final y sin `www.`.
        const cleanDomain = canonicalDomain(domain);
        const candidates = domainCandidates(domain);
        const label = subdomainLabel(domain);

        // Se comparan las variantes contra la columna tal como está GUARDADA.
        // No alcanza con normalizar al guardar: en la base hay filas escritas
        // antes de que eso existiera y por caminos que no pasaban por ahí, y una
        // fila con `https://` o con un espacio delante no casa con nada. Por eso
        // más abajo, si esto no encuentra, se reintenta normalizando también el
        // lado guardado.
        const domainOr = [
            ...candidates.map(d => ({ domain: { equals: d, mode: 'insensitive' } })),
            { subdomain: { equals: label, mode: 'insensitive' } },
        ];

        /**
         * Segundo intento: normaliza el valor GUARDADO dentro del propio SQL y
         * lo compara con la forma canónica de lo pedido.
         *
         * Es lo que rescata a un sitio cuyo dominio se guardó con protocolo,
         * con barra final o con espacios —cosa que pasa, porque es exactamente
         * lo que uno pega desde la barra del navegador—. Sin esto, ese sitio
         * cae al «Origen» y su dueño ve un sitio genérico sin ninguna pista de
         * por qué.
         */
        const findByLooseDomain = async (table) => {
            const { rows } = await db.query(
                `SELECT id FROM "${table}"
                  WHERE regexp_replace(
                            regexp_replace(
                                regexp_replace(lower(btrim(coalesce("domain", ''))), '^[a-z][a-z0-9+.-]*://', ''),
                                '[/?#].*$', ''),
                            '^www\\.', '') = $1
                    AND coalesce("domain", '') <> ''
                  LIMIT 1`,
                [cleanDomain]
            );
            return rows[0]?.id || null;
        };

        /**
         * Los clubes que podrían ser el sitio de este distrito.
         *
         * La consulta REÚNE candidatos —a propósito de más: trae también los
         * clubes que sólo PERTENECEN al distrito—; quién es el sitio lo decide
         * `pickDistrictSite`, que es puro y está probado. Pertenecer no es ser
         * el sitio, y darlo por equivalente es lo que hizo que `rotary4281.org`
         * sirviera el sitio del Rotary Club Pasto (v4.744).
         */
        const findDistrictSiteClub = async (district) => {
            const { rows } = await db.query(DISTRICT_SITE_SQL, districtSiteParams(district));
            return pickDistrictSite(district, rows);
        };

        // Use Prisma for all lookups to ensure column mapping stability
        const masterClub = await db.prisma.club.findFirst({
            where: { subdomain: 'origen' },
            include: { settings: true }
        });

        const masterLogos = masterClub ? {
            logo: masterClub.logo,
            footerLogo: masterClub.footerLogo,
            endPolioLogo: masterClub.endPolioLogo,
            favicon: masterClub.favicon
        } : {};

        const masterSettings = {};
        masterClub?.settings.forEach(s => {
            masterSettings[s.key] = s.value;
        });

        // 2. Fetch Current Entity with Prisma (Club or District)
        let activeEntity = await db.prisma.club.findFirst({
            where: {
                OR: domainOr
            },
            include: {
                settings: true,
                _count: {
                    select: { products: { where: { status: 'active' } }, events: true }
                }
            }
        });

        // v4.1360 — Un club COMÚN con el dominio de un Distrito no se queda con
        // ese dominio: el sitio público del Distrito manda (caso Tuluá El Lago,
        // creado con rotary4281.org). Sólo se descarta si casó por el DOMINIO
        // (no por el subdominio pedido) y el club no es el sitio del Distrito.
        // v4.1361 — Con el dominio guardado normalizado (un «https://…/» casa) o,
        // si el Distrito no lo tiene, con su subdominio igual a la etiqueta.
        const districtOwnsDomain = async () => {
            const { rows } = await db.query(
                `SELECT 1 FROM "District" WHERE ${normDomainSql('domain')} = $1 OR lower(subdomain) = $2 LIMIT 1`,
                [cleanDomain, label]).catch(() => ({ rows: [] }));
            return rows.length > 0;
        };
        const stealsDistrictDomain = async (entity) => !!entity
            && entity.type !== 'district' && entity.category !== 'district'
            && canonicalDomain(entity.domain) === cleanDomain
            && await districtOwnsDomain();
        if (await stealsDistrictDomain(activeEntity)) {
            console.warn(`[by-domain] ${cleanDomain}: el club ${activeEntity.id} tiene el dominio del Distrito; se sirve el Distrito.`);
            activeEntity = null;
        }

        // v4.1360 — El panel puede pedir el sitio por el ID del club cuando el
        // club todavía no tiene slug (sin esto caía al sitio de la plataforma).
        if (!activeEntity && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(domain).trim())) {
            activeEntity = await db.prisma.club.findUnique({
                where: { id: String(domain).trim().toLowerCase() },
                include: { settings: true, _count: { select: { products: { where: { status: 'active' } }, events: true } } },
            }).catch(() => null);
        }

        let entityType = 'club';
        // Cómo se resolvió la visita. Viaja en la respuesta para que el panel
        // pueda decirle a un administrador si su dominio está atado a su sitio
        // o no: hasta v4.743 un dominio sin asignar caía al «Origen» EN SILENCIO
        // y quien lo veía no tenía forma de distinguirlo de un sitio a medio
        // configurar. Un `console.warn` en el servidor no lo ve nadie.
        let resolvedBy = activeEntity ? 'club' : null;

        if (!activeEntity) {
            // Segundo intento sobre `Club`, normalizando también el valor
            // guardado. Rescata las filas con `https://`, con barra final o con
            // espacios, que es lo que uno pega desde la barra del navegador.
            const looseId = await findByLooseDomain('Club');
            if (looseId) {
                activeEntity = await db.prisma.club.findUnique({
                    where: { id: looseId },
                    include: {
                        settings: true,
                        _count: { select: { products: { where: { status: 'active' } }, events: true } }
                    }
                });
                if (activeEntity) resolvedBy = 'club_loose';
                // v4.1360 — Tampoco por la vía «suelta».
                if (await stealsDistrictDomain(activeEntity)) { activeEntity = null; resolvedBy = null; }
            }
        }

        /**
         * El dominio propio de un distrito vive en la fila de `District`, pero
         * su CONTENIDO vive en la fila de `Club` de tipo distrito: ajustes,
         * identidad, secciones, miembros. Son dos filas y hacen cosas distintas
         * (ver `server/lib/districtSite.js`).
         *
         * Hasta v4.743 esto sintetizaba la entidad con `settings: []`, así que
         * el dominio propio servía un sitio VACÍO mientras el mismo distrito,
         * alcanzado por su subdominio de plataforma, se veía completo. Ahora se
         * atraviesa hasta el sitio, que es lo que hace que un distrito por su
         * dominio se comporte como cualquier club por el suyo.
         */
        const resolveDistrictEntity = async (district, how) => {
            const site = await findDistrictSiteClub(district);
            if (site) {
                const club = await db.prisma.club.findUnique({
                    where: { id: site.id },
                    include: {
                        settings: true,
                        _count: { select: { products: { where: { status: 'active' } }, events: true } }
                    }
                });
                if (club) {
                    // Manda el sitio; la ficha del distrito es respaldo de marca y dominio propio.
                    activeEntity = {
                        ...club,
                        domain: canonicalDomain(club.domain) || canonicalDomain(district.domain) || null,
                        ...districtBranding(club, district),
                    };
                    entityType = 'club';
                    resolvedBy = `${how}_site`;
                    return;
                }
            }

            // Sin sitio vinculado no hay contenido que servir, pero se sirve la
            // ficha del distrito igual que antes: es preferible su nombre y su
            // logotipo a caer al «Origen». `resolvedBy` lo deja dicho.
            activeEntity = {
                ...district,
                settings: [],
                type: 'district',
                logo: district.logo,
                footerLogo: district.footerLogo,
                favicon: district.favicon,
                colors: district.colors,
                logoHeaderSize: district.logoHeaderSize
            };
            entityType = 'district';
            resolvedBy = how;
        };

        if (!activeEntity) {
            const district = await db.prisma.district.findFirst({ where: { OR: domainOr } });
            if (district) await resolveDistrictEntity(district, 'district');
        }

        if (!activeEntity) {
            const looseDistrictId = await findByLooseDomain('District');
            if (looseDistrictId) {
                const district = await db.prisma.district.findUnique({ where: { id: looseDistrictId } });
                if (district) await resolveDistrictEntity(district, 'district_loose');
            }
        }

        if (!activeEntity) {
            resolvedBy = 'fallback';
            console.warn(`[IDENTITY] Fallback to Origen for ${cleanDomain}`);
            activeEntity = { 
                ...masterClub, 
                type: 'club',
                name: masterClub?.name || 'Rotary ClubPlatform',
                subdomain: masterClub?.subdomain || 'origen'
            };
        }

        const activeClub = activeEntity;
        const settings = {};
        if (activeClub.settings) {
            activeClub.settings.forEach(s => {
                settings[s.key] = s.value;
            });
        }

        // Merge colors from JSON field if it exists (for Districts or Clubs that use the new field)
        const entityColors = typeof activeClub.colors === 'string' ? JSON.parse(activeClub.colors) : (activeClub.colors || {});

        const defaultFooter = "https://rotary-platform-assets.s3.amazonaws.com/logos/rotary-logo-white-main.png";

        // Fetch global settings
        const globalSettingsResult = await db.query('SELECT value FROM "Setting" WHERE key = $1 AND "clubId" IS NULL', ['map_style']);
        const globalMapStyle = globalSettingsResult.rows[0]?.value || 'm';

        const mappedClub = {
            ...activeClub,
            // Map Style: Priority 1: Club Setting, Priority 2: Global Platform Setting
            mapStyle: settings['map_style'] || globalMapStyle,
            // LOGO INHERITANCE RULE:
            logo: activeClub.logo || masterLogos.logo,
            footerLogo: activeClub.footerLogo || masterLogos.footerLogo || defaultFooter,
            favicon: activeClub.favicon || masterLogos.favicon,
            colors: {
                primary: entityColors.primary || settings['color_primary'] || '#013388',
                secondary: entityColors.secondary || settings['color_secondary'] || '#E29C00',
            },

            contact: {
                email: settings['contact_email'] || '',
                phone: settings['contact_phone'] || '',
                address: settings['contact_address'] || '',
            },
            state: settings['club_state'] || '',
            social: settings['social_links'] ? JSON.parse(settings['social_links']) : [],
            customSocial: settings['custom_social_links'] ? JSON.parse(settings['custom_social_links']) : [],
            // FETCH ContentSection images for faster load & consistency with useSiteImages
            siteImages: await (async () => {
                const imgRes = await db.query(
                    `SELECT content FROM "ContentSection" WHERE page = 'home' AND section = 'images' AND ("clubId" = $1 OR "clubId" IS NULL) ORDER BY "clubId" DESC LIMIT 1`,
                    [activeClub.id]
                );
                if (imgRes.rows.length === 0) return {};
                const c = imgRes.rows[0].content;
                return typeof c === 'string' ? JSON.parse(c) : (c || {});
            })(),
            galleryImages: settings['gallery_images'] ? JSON.parse(settings['gallery_images']) : [],
            modules: {
                memberCount: settings['member_count'] || '20 a 50',
                projects: settings['module_projects'] !== 'false',
                events: settings['module_events'] !== 'false',
                rotaract: settings['module_rotaract'] === 'true',
                interact: settings['module_interact'] === 'true',
                youthExchange: settings['module_youth_exchange'] === 'true',
                ngse: settings['module_ngse'] === 'true',
                rotex: settings['module_rotex'] === 'true',
                ecommerce: settings['module_ecommerce'] === 'true',
                dian: settings['module_dian'] === 'true',
            },
            colors: {
                primary: settings['color_primary'] || '#013388',
                secondary: settings['color_secondary'] || '#E29C00',
                actionBg: settings['action_section_bg'] || '#0c3c7c',
                joinBg: settings['join_section_bg'] || '#0C3C7C',
                areasBg: settings['areas_section_bg'] || '#0c3c7c',
                footerBg: settings['footer_bg'] || '#013E7D',
                copyrightBg: settings['copyright_bg'] || '#013871',
                copyrightText: settings['copyright_text_color'] || '#FFFFFF',
                buttonBg: settings['button_bg'] || '#e0f2fe',
                buttonHoverBg: settings['button_hover_bg'] || '#bae6fd',
                buttonText: settings['button_text_color'] || '#004080',
                buttonTextHover: settings['button_text_hover_color'] || settings['button_text_color'] || '#004080',
            },
            logoText: activeClub.name?.split(' ').pop(),
            // Hero propio para sitios Evento/Convención (1 imagen = estática; varias = carrusel).
            eventHeroImages: (() => {
                try { return settings['event_hero_images'] ? JSON.parse(settings['event_hero_images']) : []; }
                catch { return []; }
            })(),
            // Menú principal configurable (Evento/Convención): secciones activadas/desactivadas.
            eventNavMenu: (() => {
                try { return settings['event_nav_menu'] ? JSON.parse(settings['event_nav_menu']) : {}; }
                catch { return {}; }
            })(),
            // Ítems adicionales del menú (Evento/Convención): creados o de secciones del sistema.
            eventNavExtra: (() => {
                try { return settings['event_nav_extra'] ? JSON.parse(settings['event_nav_extra']) : []; }
                catch { return []; }
            })(),
            // Orden unificado del menú (Evento/Convención): fijos + personalizados ordenados jerárquicamente.
            eventNavOrder: (() => {
                try {
                    let order = settings['event_nav_order'] ? JSON.parse(settings['event_nav_order']) : [];
                    if (activeClub.id === '3032b804-c726-4303-91e8-0f24d19ae3e1' || activeClub.subdomain === 'jaquematealapolio') {
                        let terminosItem = order.find(i => (i.label || '').toLowerCase().trim() === 'términos' || (i.label || '').toLowerCase().trim() === 'terminos' || i.id === 'terminos');
                        if (!terminosItem) {
                            terminosItem = { id: 'terminos', kind: 'custom', label: 'Términos', href: '/', external: false, enabled: true, parentId: null };
                            order.push(terminosItem);
                        } else {
                            if (!terminosItem.id) terminosItem.id = 'terminos';
                        }
                        const pdfUrl = 'https://rotary-platform-assets.s3.us-east-1.amazonaws.com/clubs/3032b804-c726-4303-91e8-0f24d19ae3e1/documents/1791465933083-Terminos-y-condiciones-del-Ganador-Absoluto-III-Open-IRT-Jaque-Mate.pdf';
                        let docItem = order.find(i => (i.label || '').toLowerCase().includes('ganador absoluto') || i.id === 'terminos-ganador-absoluto');
                        let needsPersist = false;
                        if (docItem) {
                            if (docItem.parentId !== terminosItem.id || !docItem.id || docItem.openInNewTab !== true) needsPersist = true;
                            docItem.parentId = terminosItem.id;
                            if (!docItem.id) docItem.id = 'terminos-ganador-absoluto';
                            docItem.href = pdfUrl;
                            docItem.external = true;
                            docItem.openInNewTab = true;
                            docItem.enabled = true;
                        } else {
                            needsPersist = true;
                            order.push({
                                id: 'terminos-ganador-absoluto',
                                kind: 'custom',
                                label: 'Términos y Condiciones al Ganador Absoluto',
                                href: pdfUrl,
                                external: true,
                                openInNewTab: true,
                                enabled: true,
                                parentId: terminosItem.id
                            });
                        }
                        // Limpiar URLs con barra antepuesta a http(s) en cualquier elemento guardado
                        order.forEach(i => {
                            if (i.href && /^\/+(https?:\/\/|\/\/)/i.test(i.href)) {
                                i.href = i.href.replace(/^\/+/, '');
                                needsPersist = true;
                            }
                        });
                        if (needsPersist || !settings['event_nav_order']?.includes('terminos-ganador-absoluto')) {
                            db.query(
                                `INSERT INTO "Setting" (id, key, value, "clubId", "updatedAt") 
                                 VALUES (gen_random_uuid(), 'event_nav_order', $1, $2, NOW()) 
                                 ON CONFLICT (key, "clubId") 
                                 DO UPDATE SET value = $1, "updatedAt" = NOW()`,
                                [JSON.stringify(order), activeClub.id]
                            ).catch(err => console.error('[eventNavOrder AutoSync Error]:', err));
                        }
                    }
                    return order;
                }
                catch { return []; }
            })(),
            // Visibilidad del bloque de sellos de credibilidad (La Fundación Rotaria). Default: visible.
            trfCredibilityVisible: settings['trf_credibility_visible'] !== 'false',
            // Visibilidad de las secciones de categorías especiales de socios en el menú.
            // Default: visible (cada sección se muestra solo si el club tiene miembros de esa
            // categoría; estos flags permiten ocultarlas igualmente).
            honoraryMembersVisible: settings['honorary_members_visible'] !== 'false',
            governorsVisible: settings['governors_visible'] !== 'false',
            authorsVisible: settings['authors_visible'] !== 'false',
            // Bloques de pago configurables de la página Aportes (donación/aporte/membresía).
            paymentBlocks: (() => {
                try { return settings['payment_blocks'] ? JSON.parse(settings['payment_blocks']) : []; }
                catch { return []; }
            })(),
            // Moneda del club para pagos/aportes. Default por país (Colombia → COP), si no USD.
            currency: (() => {
                if (settings['club_currency']) return String(settings['club_currency']).toUpperCase();
                const country = String(activeClub.country || '').toLowerCase();
                return /colombia|^co$/.test(country) ? 'COP' : 'USD';
            })(),
            // Idioma por defecto del sitio (identidad). El selector lo pone de primero y se
            // aplica a los visitantes que aún no eligieron idioma. 'es' es la lengua fuente.
            defaultLanguage: settings['default_language'] || 'es',
            // Ventana de idioma al entrar (v4.1468). '' = según el tipo de sitio: lo
            // resuelve src/lib/languagePrompt.ts.
            languagePrompt: settings['language_prompt'] || '',
            // Botones CTA de la cabecera (navbar), configurables por sitio. null → el navbar
            // usa los textos/enlaces por defecto ('Contribuye', 'Únete a un club').
            headerCtas: (() => {
                try { return settings['header_ctas'] ? JSON.parse(settings['header_ctas']) : null; }
                catch { return null; }
            })(),
            // Contenido editable de la sección "Somos gente de acción" (Evento/Convención).
            actionContent: (() => {
                try { return settings['action_section_content'] ? JSON.parse(settings['action_section_content']) : {}; }
                catch { return {}; }
            })(),
            // Contenido editable de las cajas de estadísticas (Evento/Convención).
            statsContent: (() => {
                try { return settings['stats_content'] ? JSON.parse(settings['stats_content']) : []; }
                catch { return []; }
            })(),
            // Imagen de cabecera de la sección de estadísticas (banner sobre las 3 cajas).
            statsImage: settings['stats_section_image'] || '',
            // Proporción del banner de estadísticas ('4:1' | '3:1' | '2:1' | '16:9').
            statsImageAspect: settings['stats_section_image_aspect'] || '2:1',
            // Contenido editable de la sección "Únete a Rotary" (Evento/Convención).
            joinContent: (() => {
                try { return settings['join_section_content'] ? JSON.parse(settings['join_section_content']) : {}; }
                catch { return {}; }
            })(),
            // Contenido editable de la sección "Nuestra Fundación" (Evento/Convención).
            // Bloque Destacado: título, texto y botón. Editable por CUALQUIER
            // tipo de sitio (a diferencia de action/join/foundation, acotados a
            // Evento/Convención): se pidió para un distrito.
            spotlightContent: (() => {
                try { return settings['spotlight_section_content'] ? JSON.parse(settings['spotlight_section_content']) : {}; }
                catch { return {}; }
            })(),
            foundationContent: (() => {
                try { return settings['foundation_section_content'] ? JSON.parse(settings['foundation_section_content']) : {}; }
                catch { return {}; }
            })(),
            // Qué entradas del desplegable «Sobre Nosotros» se muestran
            // (v4.1022). Sólo se guarda lo APAGADO: una clave ausente
            // significa que se ve, así que un sitio que nunca lo configuró
            // devuelve `{}` y su menú se pinta entero, como siempre.
            //
            // ⚠️ TIENE QUE ESTAR EN ESTA LISTA, como todo ajuste que el sitio
            // público necesita: este endpoint reemplaza `settings` por llaves
            // escritas a mano (la lección de v4.993).
            aboutMenu: (() => {
                try { return settings['about_menu'] ? JSON.parse(settings['about_menu']) : {}; }
                catch { return {}; }
            })(),
            // Botón flotante del sitio (v4.1021): imagen, enlace y rótulo del
            // círculo de la esquina inferior IZQUIERDA, espejo del chatbot.
            //
            // ⚠️ TIENE QUE ESTAR EN ESTA LISTA. Este endpoint REEMPLAZA
            // `settings` por un objeto de llaves elegidas a mano, así que un
            // ajuste que no figure acá el sitio público NO LO VE NUNCA —y el
            // panel lo cargaría vacío—: es exactamente lo que borró las
            // redirecciones de enlaces en v4.993.
            //
            // Se devuelve TAL CUAL se guardó (ya saneado al escribirlo) y el
            // navegador lo vuelve a normalizar antes de pintarlo: una fila
            // escrita antes de que el saneado existiera no puede colar un
            // `href` que el criterio de hoy rechaza.
            floatingButton: (() => {
                try { return settings['floating_button'] ? JSON.parse(settings['floating_button']) : {}; }
                catch { return {}; }
            })(),
            // Visibilidad de secciones de la portada (Evento/Convención). Ej: { news: false }.
            eventSections: (() => {
                try { return settings['event_sections_visibility'] ? JSON.parse(settings['event_sections_visibility']) : {}; }
                catch { return {}; }
            })(),
            // Configuración del footer por sitio (Evento/Convención): logos + columnas de menú.
            footerConfig: (() => {
                try { return settings['footer_config'] ? JSON.parse(settings['footer_config']) : {}; }
                catch { return {}; }
            })(),
            // Texto y botón editables de la sección "Áreas de Interés" (Evento/Convención).
            causesContent: (() => {
                try { return settings['causes_section_content'] ? JSON.parse(settings['causes_section_content']) : {}; }
                catch { return {}; }
            })(),
            productsCount: activeClub._count?.products || 0,
            eventsCount: activeClub._count?.events || 0,
            // Programas (v4.1280): cuántos programas muestra este sitio en su menú
            // (vinculación del distrito o activación del club). Nunca lanza; sin
            // tablas devuelve 0 y el menú no cambia. ⚠️ TIENE QUE ESTAR EN ESTA LISTA.
            programsNav: await (async () => {
                try { const { programsNavFor } = await import('../lib/programStore.js'); return await programsNavFor(activeClub.id); }
                catch { return { count: 0 }; }
            })(),
            // Logo Size Inheritance: Priority 1: Club Setting, Priority 2: Master Club Setting, Priority 3: Default 200
            logoHeaderSize: parseInt(settings['logo_header_size']) || parseInt(masterSettings['logo_header_size']) || 200,
            // Versión del logo para los idiomas internacionales (rotulada en inglés).
            // El logo lleva texto, así que tiene idioma: en Español (Colombia) se
            // muestra `logo` y en los otros siete idiomas ésta. Se hereda del club
            // maestro igual que los demás logos. Si no está configurada, el navegador
            // usa `logo` en todos los idiomas (src/lib/audienceAssets.ts).
            logoIntl: settings['logo_intl'] || masterSettings['logo_intl'] || null,
            onboardingCompleted: settings['onboarding_completed'] === 'true',
            onboardingStep: parseInt(settings['onboarding_step']) || 0,
            // Configuración visual y operativa de la Tienda Virtual (v4.1098.0)
            storeConfig: (() => {
                try { return settings['store_config'] ? JSON.parse(settings['store_config']) : {}; }
                catch { return {}; }
            })(),

            settings: {
                rotaract_logo: settings['rotaract_logo'] || masterSettings['rotaract_logo'] || null,
                interact_logo: settings['interact_logo'] || masterSettings['interact_logo'] || null,
                youth_exchange_logo: settings['youth_exchange_logo'] || masterSettings['youth_exchange_logo'] || null,
                hide_sample_news: settings['hide_sample_news'] === 'true',
                store_config: settings['store_config'] || '{}',
                commerce_bank_instructions: settings['commerce_bank_instructions'] || '',
                // Social Media URLs
                facebook_url: settings['social_facebook'] || '',
                instagram_url: settings['social_instagram'] || '',
                twitter_url: settings['social_twitter'] || '',
                youtube_url: settings['social_youtube'] || '',
                linkedin_url: settings['social_linkedin'] || '',
                tiktok_url: settings['social_tiktok'] || '',
            },
            members: (await db.query(
                `SELECT id, name, image, description, "isBoard", "boardRole", "isHonorary", "isGovernor", "isAuthor", "isActive", category, link, position
                 FROM "ClubMember" WHERE "clubId" = $1 ORDER BY position ASC, "createdAt" DESC`,
                [activeClub.id]
            )).rows
        };

        // El dominio de respaldo del sitio del Distrito 4281, SÓLO para ese sitio
        // (v4.1409). La condición `activeClub.district === 4281` se lo daba a
        // TODO club del distrito sin dominio propio: el panel de Tuluá El Lago
        // recibía `rotary4281.org` en «Dominio Propio», lo reenviaba al guardar
        // CUALQUIER cambio de la Configuración —el logo, por ejemplo— y el
        // servidor lo rechazaba con 409 DOMAIN_TAKEN (v4.1359). Pertenecer al
        // distrito no es ser el sitio del distrito.
        if (!mappedClub.domain || mappedClub.domain.includes('.clubplatform.org')) {
            const isDistrictSite = activeClub.type === 'district' || activeClub.category === 'district';
            const is4281Site = (isDistrictSite && String(activeClub.district || '').replace(/\D/g, '') === '4281')
                || String(activeClub.subdomain || '').includes('4281')
                || String(activeClub.name || '').includes('4281');
            if (is4281Site) {
                mappedClub.domain = 'rotary4281.org';
            }
        }

        // `resolvedBy` dice CÓMO se llegó a este sitio. Es un dato de
        // diagnóstico, no de contenido: `fallback` significa que el dominio
        // visitado no está asignado a ningún sitio y se está sirviendo el
        // «Origen». El panel lo usa para poder decirlo con todas las letras.
        return { ...mappedClub, resolvedBy };
    }
}

// Public search endpoint — searches posts, projects, events for a club
router.get('/:clubId/search', async (req, res) => {
    const { clubId } = req.params;
    const { q } = req.query;
    if (!q || typeof q !== 'string' || q.trim().length < 2) {
        return res.json({ posts: [], projects: [], events: [] });
    }
    const query = `%${q.trim().toLowerCase()}%`;
    try {
        const [posts, projects, events] = await Promise.all([
            db.query(
                `SELECT id, title, "seoDescription" as excerpt, image as "coverImage", "createdAt" FROM "Post"
                 WHERE "clubId" = $1 AND published = true
                 AND (LOWER(title) LIKE $2 OR LOWER(COALESCE("seoDescription", '')) LIKE $2 OR LOWER(content) LIKE $2)
                 ORDER BY "createdAt" DESC LIMIT 5`,
                [clubId, query]
            ),
            db.query(
                `SELECT id, title, description, "coverImage", "createdAt" FROM "Project"
                 WHERE "clubId" = $1
                 AND (LOWER(title) LIKE $2 OR LOWER(description) LIKE $2)
                 ORDER BY "createdAt" DESC LIMIT 5`,
                [clubId, query]
            ),
            db.query(
                `SELECT id, title, description, location, "startDate" FROM "CalendarEvent"
                 WHERE "clubId" = $1
                 AND COALESCE(metadata->>'status', 'published') <> 'draft'
                 AND (LOWER(title) LIKE $2 OR LOWER(description) LIKE $2)
                 ORDER BY "startDate" DESC LIMIT 5`,
                [clubId, query]
            ).catch((err) => {
                console.warn('[SEARCH] CalendarEvent fallback:', err.message);
                return { rows: [] };
            }),
        ]);
        res.json({
            posts: posts.rows,
            projects: projects.rows,
            events: events.rows,
        });
    } catch (error) {
        console.error('Search error:', error.message);
        res.json({ posts: [], projects: [], events: [] });
    }
});

router.get('/:clubId/posts', getPublicPosts);
router.get('/:clubId/posts/:postId', getPublicPostById);
// El beacon de lectura de un artículo (v4.1000): mide vistas, tiempo y clics
// de un artículo publicado. Sin sesión; nunca responde error al visitante.
router.post('/:clubId/posts/:postId/view', express.json({ limit: '4kb', type: () => true }), recordPublicArticleView);
router.get('/:clubId/posts/:postId/comments', getPostComments);
router.post('/:clubId/posts/:postId/comments', createPostComment);
router.get('/:clubId/projects', getPublicProjects);
router.get('/:clubId/projects/:projectId', getPublicProjectById);
router.get('/:clubId/testimonials', getPublicTestimonials);
router.get('/:clubId/sections', getPublicSections);

// Public single event endpoint
// v4.605 — El parámetro acepta el id o el slug del evento, para poder enlazarlo
// con una dirección amigable (/eventos/mi-evento) desde botones y menús. Los
// enlaces por id que ya estén publicados siguen funcionando igual.
//
// v4.1247 — La ficha de un evento FINALIZADO o CANCELADO se sigue sirviendo:
// los enlaces compartidos no se rompen y el historial conserva su contenido.
// Sólo un BORRADOR responde 404. Viaja con su `lifecycle` para que la ficha
// diga «Evento finalizado» sin decidirlo con el reloj del navegador.
router.get('/:clubId/events/:id', async (req, res) => {
    try {
        const { clubId, id } = req.params;
        const result = await db.query(
            `SELECT id, slug, title, description, "htmlContent", "startDate", "endDate", location, type, image, images, metadata, "createdAt"
             FROM "CalendarEvent"
             WHERE (id = $1 OR slug = $1) AND "clubId" = $2
             LIMIT 1`,
            [id, clubId]
        );
        const event = result.rows[0];
        if (!event || !isPubliclyVisible(event)) return res.status(404).json({ error: 'Evento no encontrado' });
        const fallbackTz = await resolveSiteEventTimezone(clubId);
        res.setHeader('Cache-Control', 'no-store');
        // v4.1275.0 — El historial y el autor de los cambios de «Hoteles de la
        // conferencia» son del panel: no viajan a la ficha pública.
        res.json({ ...event, metadata: stripPrivateHotelsFields(event.metadata), lifecycle: describeLifecycle(event, { fallbackTz }) });
    } catch (error) {
        console.error('Public event detail error:', error.message);
        res.status(500).json({ error: 'Error al cargar el evento' });
    }
});

// Public events endpoint — returns CalendarEvent records for public pages
//
// v4.1247 — Hasta acá devolvía TODOS los eventos del sitio y la página los
// pintaba tal cual: un evento terminado seguía promocionándose como próximo.
// Ahora cada evento lleva su `lifecycle` (estado editorial + temporal, calculado
// con la hora del SERVIDOR y la zona del evento) y los borradores no salen.
//
//   · Sin `scope` (lo que pide `/eventos`): todos los publicados y cancelados,
//     con su `lifecycle`. La página los reparte con `partitionPublicEvents`,
//     así el selector Próximos | Anteriores no vuelve a pedir nada.
//   · `?scope=upcoming`: en curso + próximos + por confirmar (sin cancelados).
//   · `?scope=past`: finalizados, del más reciente al más antiguo.
//
// `no-store`: el estado depende de la hora; una copia guardada en un caché
// intermedio volvería a mostrar como próximo un evento que ya terminó.
router.get('/:clubId/events', async (req, res) => {
    try {
        const { clubId } = req.params;
        const [result, fallbackTz] = await Promise.all([
            db.query(
                `SELECT id, slug, title, description, "htmlContent", "startDate", "endDate", location, type, image, images, metadata, "createdAt"
                 FROM "CalendarEvent"
                 WHERE "clubId" = $1
                 ORDER BY "startDate" ASC`,
                [clubId]
            ),
            resolveSiteEventTimezone(clubId),
        ]);
        const nowMs = Date.now();
        const events = result.rows
            .filter(isPubliclyVisible)
            .map(e => ({ ...e, metadata: stripPrivateHotelsFields(e.metadata), lifecycle: describeLifecycle(e, { nowMs, fallbackTz }) }));
        res.setHeader('Cache-Control', 'no-store');
        const scope = String(req.query.scope || '').toLowerCase();
        if (scope === 'upcoming' || scope === 'past') {
            const { upcoming, tbd, past } = partitionPublicEvents(events, nowMs);
            return res.json(scope === 'past' ? past : [...upcoming, ...tbd]);
        }
        res.json(events);
    } catch (error) {
        console.error('Public events error:', error.message);
        res.json([]);
    }
});

// Convenience: get site-images map for a club (merges global defaults + club overrides)
// Special: /_global/site-images returns only global images (clubId IS NULL)
router.get('/:clubId/site-images', async (req, res) => {
    try {
        const { clubId } = req.params;
        const isGlobal = clubId === '_global';

        if (isGlobal) {
            // Return only global images (super admin view)
            const result = await db.query(
                `SELECT content FROM "ContentSection" WHERE page = 'home' AND section = 'images' AND "clubId" IS NULL`
            );
            if (result.rows.length === 0) return res.json({});
            const content = typeof result.rows[0].content === 'string'
                ? JSON.parse(result.rows[0].content) : result.rows[0].content;
            return res.json(content || {});
        }
        // Fetch both global (super admin, clubId IS NULL) and club-specific images
        const [globalResult, clubResult] = await Promise.all([
            db.query(
                `SELECT content FROM "ContentSection" WHERE page = 'home' AND section = 'images' AND "clubId" IS NULL`
            ),
            db.query(
                `SELECT content FROM "ContentSection" WHERE page = 'home' AND section = 'images' AND "clubId" = $1`,
                [req.params.clubId]
            ),
        ]);

        const parse = (row) => {
            if (!row) return {};
            const c = row.content;
            return typeof c === 'string' ? JSON.parse(c) : (c || {});
        };

        const globalImages = globalResult.rows.length > 0 ? parse(globalResult.rows[0]) : {};
        const clubImages = clubResult.rows.length > 0 ? parse(clubResult.rows[0]) : {};

        // Helper: detect if a URL is a default (not a real custom upload)
        const isDefault = (url) => !url || url.includes('images.unsplash.com') || url.includes('/defaults/');

        // Merge: start with global defaults, then overlay club-specific images
        const merged = { ...globalImages };

        // Overlay club images
        for (const key of Object.keys(clubImages)) {
            const clubVal = clubImages[key];
            const globalVal = globalImages[key];

            if (Array.isArray(clubVal)) {
                // Handle Array merging (hero, causes, history, rotexCarousel, rotexHero, etc.)
                const globalArr = Array.isArray(globalVal) ? globalVal : [];
                
                // Map over global array if it exists to preserve slot order, else take club array
                if (globalArr.length > 0) {
                    merged[key] = globalArr.map((globalSlot, i) => {
                        const clubSlot = clubVal[i];
                        // If the club has a custom URL (not a default), use it. Otherwise, use global.
                        return (clubSlot && clubSlot.url && !isDefault(clubSlot.url)) ? clubSlot : globalSlot;
                    });
                    // Append extra slots from club if they exist
                    if (clubVal.length > globalArr.length) {
                        for (let i = globalArr.length; i < clubVal.length; i++) {
                            if (clubVal[i] && clubVal[i].url) {
                                merged[key].push(clubVal[i]);
                            }
                        }
                    }
                } else {
                    merged[key] = clubVal;
                }
            } else if (clubVal && typeof clubVal === 'object') {
                // Handle Single Object merging (older format if any)
                if (clubVal.url && !isDefault(clubVal.url)) {
                    merged[key] = clubVal;
                }
            }
        }

        res.json(merged);
    } catch (error) {
        console.error('Error fetching site-images:', error);
        res.status(500).json({ error: 'Error fetching site images' });
    }
});

export default router;
