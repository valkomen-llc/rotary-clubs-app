import db from '../lib/db.js';
import VercelService from '../services/VercelService.js';
import prisma from '../lib/prisma.js'; // CLIENTE CENTRALIZADO (EVITA ERROR 500 POR CONEXIONES)
import { canonicalDomain } from '../lib/domains.js';
// v4.1359 — Un club no guarda el dominio de OTRO sitio y siempre tiene slug.
import { findDomainConflict, domainConflictMessage, uniqueSlug, ownDomainOf, siteUrlOf, normDomainSql } from '../lib/siteDomainGuard.js';

import { normalizeFloatingButton } from '../lib/floatingButton.js';
import { shouldClearManualBanner } from '../lib/subscriptionHealth.js';
import { invalidateSiteConfig } from '../lib/siteConfigCache.js';
import { normalizeAboutMenu, normalizeHeaderCtas } from '../lib/headerMenu.js';
// v4.437.17 — Reclasificación explícita de tipo de entidad desde la Gestión Global de
// Clubes: el selector ahora incluye 'Evento o Convención', así que un registro mal
// categorizado (ej. un evento guardado como club) puede moverse a su sección correcta
// vía updateClub (addField('type', ...)) sin tocar la base de datos directamente.
console.log('[clubController] v4.1468.0 cargado — Ventana de idioma al entrar: Setting `language_prompt` (always | mismatch | off; vacío = según el tipo de sitio).');
console.log('[clubController] v4.1361.0 cargado — El dominio de un Distrito se reconoce aunque esté guardado con protocolo, «www.», mayúsculas o barra final (normDomainSql), o sólo por su subdominio: un club que lo copió no lo usa.');
console.log('[clubController] v4.1360.0 cargado — GET /admin/my-site: «Abrir Sitio» con el club del usuario (dominio propio o app.clubplatform.org/?club=<slug>, slug generado si falta, dominio ajeno descartado al leer).');
console.log('[clubController] v4.1409.0 cargado — Un club no guarda el dominio de otro sitio (club o Distrito; 409 DOMAIN_TAKEN) y recibe un slug del nombre si no lo tiene; el listado marca los dominios ajenos; el sitio público ya no le presta el dominio del Distrito a sus clubes.');
console.log('[clubController] v4.699.0 — El logo del encabezado sigue al idioma activo: `logo_intl` (Setting) se sirve como `logoIntl` en /clubs/by-domain y el navegador elige con src/lib/audienceAssets.ts.');
console.log('[clubController] v4.551.0 — Editar Club: nuevo campo "Distrito al que pertenece" (persiste districtId) para segmentar la difusión de noticias por distrito.');
console.log('[clubController] v4.482.0 — Evento/Convención: colores + hero + menú reordenable + secciones editables + footer configurable | scroll-to-top | correo: envío directo vía Resend (multi-destinatario) + Enviados persistentes + recepción vía Resend (email.received → fetch del cuerpo vía API de recepción, firma Svix no bloqueante) + botón Enviar robusto + Diagnóstico (lee dominio/MX con key de lectura + verifica webhook email.received + probar envío real)');

export const getAllClubs = async (req, res) => {
    try {
        const { type } = req.query;
        let conditions = [];
        let params = [];

        // Si el solicitante es district_admin, restringir estrictamente a los clubes de su distrito
        if (req.user?.role === 'district_admin') {
            let districtId = req.user.districtId;
            if (!districtId && req.user.id) {
                const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { districtId: true, clubId: true } });
                districtId = u?.districtId;
                if (!districtId && u?.clubId) {
                    const c = await prisma.club.findUnique({ where: { id: u.clubId }, select: { districtId: true } });
                    districtId = c?.districtId;
                }
            }
            if (districtId) {
                params.push(districtId);
                conditions.push(`(c."districtId" = $${params.length} OR c."district" = (SELECT number::text FROM "District" WHERE id = $${params.length}))`);
            } else {
                return res.json([]);
            }
        }

        if (type) {
            params.push(type);
            conditions.push(`c.type = $${params.length}`);
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        
        const result = await db.query(`
            SELECT c.*, 
                (SELECT COUNT(*) FROM "User" u WHERE u."clubId" = c.id) as "userCount",
                (SELECT COUNT(*) FROM "Project" p WHERE p."clubId" = c.id) as "projectCount",
                (SELECT COUNT(*) FROM "Post" po WHERE po."clubId" = c.id) as "postCount",
                -- v4.1359: el dominio ya es de OTRO sitio (otro club o un Distrito
                -- que no es el suyo): el panel lo marca para corregirlo.
                CASE WHEN COALESCE(c.domain, '') = '' THEN NULL
                     -- El sitio-club del Distrito dueño del dominio es el legítimo: no se marca.
                     WHEN c.type = 'district' AND EXISTS (SELECT 1 FROM "District" d0 WHERE ${normDomainSql('d0.domain')} = ${normDomainSql('c.domain')}
                                  AND (c."districtId" = d0.id OR c.district = d0.number::text)) THEN NULL
                     WHEN EXISTS (SELECT 1 FROM "Club" o WHERE o.id <> c.id AND ${normDomainSql('o.domain')} = ${normDomainSql('c.domain')}) THEN 'club'
                     WHEN EXISTS (SELECT 1 FROM "District" d WHERE ${normDomainSql('d.domain')} = ${normDomainSql('c.domain')}
                                  AND NOT (c.type = 'district' AND (c."districtId" = d.id OR c.district = d.number::text))) THEN 'district'
                     ELSE NULL END AS "domainConflict"
            FROM "Club" c ${whereSql} ORDER BY c."createdAt" DESC
        `, params);
        res.json(result.rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error fetching clubs' });
    }
};

export const getClubById = async (req, res) => {
    const { id } = req.params;
    try {
        // Access Control: Super Admin or Member of the entity
        const isDistrictAdmin = req.user.role === 'district_admin' && req.user.districtId === id;
        const isClubAdmin = (req.user.role === 'club_admin' || req.user.role === 'editor' || req.user.role === 'crowdfunder') && req.user.clubId === id;
        
        if (req.user.role !== 'administrator' && !isClubAdmin && !isDistrictAdmin) {
            return res.status(403).json({ error: 'Access denied' });
        }

        // 1. Try Club
        let clubResult = await db.query('SELECT * FROM "Club" WHERE id = $1', [id]);
        let entity = clubResult.rows[0];
        let entityType = 'club';

        // 2. Try District if not a club
        if (!entity) {
            const districtResult = await db.query('SELECT * FROM "District" WHERE id = $1', [id]);
            entity = districtResult.rows[0];
            if (entity) {
                entityType = 'district';
                entity.type = 'district'; // Ensure type is present
            }
        }

        if (!entity) return res.status(404).json({ error: 'Entidad no encontrada' });

        const settingsResult = await db.query('SELECT * FROM "Setting" WHERE "clubId" = $1', [id]);
        const paymentConfigs = await prisma.paymentProviderConfig.findMany({ where: { clubId: id } });
        const membersResult = await db.query('SELECT id, name, image, description, "isBoard", "boardRole", "isHonorary", "isGovernor", "isAuthor", "isActive", category, link, position FROM "ClubMember" WHERE "clubId" = $1 ORDER BY position ASC, "createdAt" DESC', [id]);

        entity.settings = settingsResult.rows;
        entity.paymentConfigs = paymentConfigs;
        entity.members = membersResult.rows;

        // Map settings
        const settingsMap = {};
        settingsResult.rows.forEach(s => { settingsMap[s.key] = s.value; });
        
        // Modules (Compatibility layer)
        entity.modules = {
            memberCount: settingsMap['member_count'] || '20',
            projects: settingsMap['module_projects'] !== 'false',
            events: settingsMap['module_events'] !== 'false',
            rotaract: settingsMap['module_rotaract'] === 'true',
            interact: settingsMap['module_interact'] === 'true',
            ecommerce: settingsMap['module_ecommerce'] === 'true',
            dian: settingsMap['module_dian'] === 'true',
            youth_exchange: settingsMap['module_youth_exchange'] === 'true',
            ngse: settingsMap['module_ngse'] === 'true',
            rotex: settingsMap['module_rotex'] === 'true',
        };
        
        entity.settings = settingsMap;

        // Auto-sincronización jerárquica para Jaque Mate a la Polio
        if (id === '3032b804-c726-4303-91e8-0f24d19ae3e1' || entity.subdomain === 'jaquematealapolio') {
            try {
                let order = settingsMap['event_nav_order'] ? JSON.parse(settingsMap['event_nav_order']) : [];
                let terminosItem = order.find(i => (i.label || '').toLowerCase().trim() === 'términos' || (i.label || '').toLowerCase().trim() === 'terminos' || i.id === 'terminos');
                if (!terminosItem) {
                    terminosItem = { id: 'terminos', kind: 'custom', label: 'Términos', href: '/', external: false, enabled: true, parentId: null };
                    order.push(terminosItem);
                } else if (!terminosItem.id) {
                    terminosItem.id = 'terminos';
                }
                const pdfUrl = 'https://rotary-platform-assets.s3.us-east-1.amazonaws.com/clubs/3032b804-c726-4303-91e8-0f24d19ae3e1/documents/1791465933083-Terminos-y-condiciones-del-Ganador-Absoluto-III-Open-IRT-Jaque-Mate.pdf';
                let docItem = order.find(i => (i.label || '').toLowerCase().includes('ganador absoluto') || i.id === 'terminos-ganador-absoluto');
                if (docItem) {
                    docItem.parentId = terminosItem.id;
                    if (!docItem.id) docItem.id = 'terminos-ganador-absoluto';
                    docItem.href = pdfUrl;
                    docItem.external = true;
                    docItem.openInNewTab = true;
                    docItem.enabled = true;
                } else {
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
                order.forEach(i => {
                    if (i.href && /^\/+(https?:\/\/|\/\/)/i.test(i.href)) {
                        i.href = i.href.replace(/^\/+/, '');
                    }
                });
                settingsMap['event_nav_order'] = JSON.stringify(order);
                entity.eventNavOrder = order;
            } catch (e) {
                console.error('[getClubById eventNavOrder error]:', e);
            }
        }
        
        if (settingsMap['club_archetype']) {
            try { entity.archetype = JSON.parse(settingsMap['club_archetype']); } catch(e) {}
        }

        // Pool Registrador del dominio (si existe una activación para este club)
        try {
            const activation = await prisma.crowdfundActivation.findFirst({ where: { targetClubId: id } });
            entity.registrarPoolId = activation?.poolId || null;
        } catch (e) {
            entity.registrarPoolId = null;
        }

        res.json(entity);
    } catch (error) {
        console.error('getClubById Error:', error);
        res.status(500).json({ error: 'Error fetching entity' });
    }
};

export const createClub = async (req, res) => {
    const { 
        name, city, country, district, domain, subdomain, description, 
        status, type, adminUserId,
        subscriptionStatus, expirationDate,
        billingContactEmail, billingContactPhone,
        expirationBannerActive, expirationBannerMessage,
        developmentBannerActive, developmentBannerMessage,
        registrarPoolId
    } = req.body;
    try {
        // v4.1359 — Caso Tuluá El Lago: se creó con el dominio del Distrito
        // (rotary4281.org) y «Abrir Sitio» y Analíticas mostraban el Distrito.
        const conflict = await findDomainConflict(db, domain, { id: null, type: type || 'club', district });
        if (conflict) return res.status(409).json({ error: domainConflictMessage(domain, conflict), code: 'DOMAIN_TAKEN', conflict });
        // Sin slug, «Abrir Sitio» no tiene a dónde ir: se genera del nombre.
        const slug = String(subdomain || '').trim() || await uniqueSlug(db, name);
        const result = await db.query(
            `INSERT INTO "Club" (id, name, city, country, district, domain, subdomain, description, status, type, "subscriptionStatus", "expirationDate", "billingContactEmail", "billingContactPhone", "expirationBannerActive", "expirationBannerMessage", "developmentBannerActive", "developmentBannerMessage", "createdAt", "updatedAt")
             VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW(), NOW()) RETURNING *`,
            [
                name,
                city || null,
                country || null,
                district || null,
                // Se canoniza al CREAR, no sólo al editar. Hasta v4.743 el alta
                // insertaba el valor crudo, así que un sitio creado con
                // `https://ejemplo.org` nacía con un dominio que la resolución
                // no podía casar — y nadie se enteraba hasta visitar el sitio.
                canonicalDomain(domain) || null,
                slug || null, 
                description || null, 
                status || 'active', 
                type || 'club',
                subscriptionStatus || 'inactive',
                expirationDate ? new Date(expirationDate) : null,
                billingContactEmail || null,
                billingContactPhone || null,
                !!expirationBannerActive,
                expirationBannerMessage || null,
                !!developmentBannerActive,
                developmentBannerMessage || null
            ]
        );

        const newClub = result.rows[0];

        if (domain) {
            await VercelService.addDomain(domain);
        }

        if (adminUserId) {
            // Unifica el clubId en el usuario y asegura que tenga un rol de administración (club_admin o administrator)
            await db.query(
                `UPDATE "User" SET "clubId" = $1 WHERE id = $2`,
                [newClub.id, adminUserId]
            );
        }

        // Asigna el Pool Registrador del dominio si se seleccionó al crear el sitio
        if (registrarPoolId) {
            try {
                await prisma.crowdfundActivation.create({
                    data: { poolId: registrarPoolId, targetClubId: newClub.id, domainName: newClub.domain || null, status: 'active' }
                });
            } catch (assignErr) {
                console.warn('[createClub] no se pudo asignar el pool registrador:', assignErr.message);
            }
        }

        res.status(201).json(newClub);
    } catch (error) {
        console.error('Error creating club:', error);
        res.status(500).json({ error: 'Error creating club: ' + (error.detail || error.message) });
    }
};

/**
 * v4.1360 — GET /admin/my-site: la dirección del sitio del usuario que entra
 * al panel, decidida por el SERVIDOR con su propio club (no con el sitio que
 * resolvió el navegador, que en app.clubplatform.org es el de la plataforma).
 *
 * - El dominio sólo cuenta si es DEL club (no el de un Distrito u otro sitio).
 * - Sin dominio propio: app.clubplatform.org/?club=<slug>; si el club no
 *   tiene slug, se le genera uno del nombre (y queda guardado).
 */
export const getMySite = async (req, res) => {
    try {
        const clubId = req.user?.clubId;
        if (!clubId) return res.json({ site: null });
        const { rows } = await db.query('SELECT id, name, type, category, district, "districtId", domain, subdomain, status FROM "Club" WHERE id = $1', [clubId]);
        const club = rows[0];
        if (!club) return res.json({ site: null });
        let slug = club.subdomain || null;
        if (!slug) {
            slug = await uniqueSlug(db, club.name, { excludeId: club.id });
            if (slug) {
                const up = await db.query('UPDATE "Club" SET subdomain = $2, "updatedAt" = NOW() WHERE id = $1 AND (subdomain IS NULL OR subdomain = \'\') RETURNING subdomain', [club.id, slug]);
                slug = up.rows[0]?.subdomain || (await db.query('SELECT subdomain FROM "Club" WHERE id = $1', [club.id])).rows[0]?.subdomain || slug;
            }
        }
        const ownDomain = await ownDomainOf(db, club);
        res.json({
            site: {
                id: club.id, name: club.name, type: club.type, status: club.status,
                slug, ownDomain,
                // El dominio guardado que NO se usa por ser de otro sitio (para avisar).
                foreignDomain: club.domain && !ownDomain ? club.domain : null,
                url: siteUrlOf({ club, ownDomain, slug }),
            },
        });
    } catch (error) {
        console.error('[getMySite]', error);
        res.status(500).json({ error: 'No se pudo resolver el sitio del club.' });
    }
};

export const updateClub = async (req, res) => {
    const { id } = req.params;
    const {
        name, description, city, country, district, districtId, domain, subdomain, type, organizationType,
        email, phone, address, state, facebook, instagram, twitter, youtube, linkedin, tiktok, 
        socialLinks, customSocialLinks, siteImages, galleryImages,
        primaryColor, secondaryColor, actionSectionBg, joinSectionBg, areasSectionBg, footerBg, copyrightBg, copyrightTextColor, buttonBg, buttonHoverBg, buttonTextColor, buttonTextHoverColor, eventHeroImages, eventNavMenu, eventNavExtra, eventNavOrder, actionContent, statsContent, statsImage, statsImageAspect, joinContent, foundationContent, spotlightContent, floatingButton, causesContent, eventSections, footerConfig, logo, logoIntl, footerLogo, endPolioLogo, rotaractLogo, interactLogo, youthExchangeLogo, favicon, avatarUrl, status,
        stripePublicKey, stripeSecretKey, useStripe,
        usePaypal, paypalSandbox, paypalClientId, paypalSecretKey,
        storeActive, logoHeaderSize, autoGenerateCalendar, mapStyle, trfCredibilityVisible, honoraryMembersVisible, governorsVisible, authorsVisible, paymentBlocks, currency, defaultLanguage, languagePrompt, headerCtas, aboutMenu,
        memberCount, moduleProjects, moduleEvents, moduleRotaract, moduleInteract, moduleEcommerce, moduleDian,
        moduleYouthExchange, moduleNgse, moduleRotex,
        expirationBannerActive, expirationBannerMessage,
        developmentBannerActive, developmentBannerMessage,
        subscriptionStatus, expirationDate,
        billingContactEmail, billingContactPhone,
        registrarPoolId
    } = req.body;

    // Normaliza el dominio propio con el MISMO criterio que usa la resolución
    // por dominio (`server/lib/domains.js`). Que las dos puntas normalicen igual
    // es lo que evita el fallo mudo: un dominio guardado con `https://` o con
    // barra final no casa con nada y el visitante ve el sitio «Origen» en vez de
    // un error, así que parece un sitio a medio configurar.
    const normalizedDomain = domain === undefined || domain === null
        ? domain
        : canonicalDomain(domain);

        try {
            // Access Control
            const isDistrictAdmin = req.user.role === 'district_admin' && req.user.districtId === id;
            const isClubAdmin = (req.user.role === 'club_admin' || req.user.role === 'editor' || req.user.role === 'crowdfunder') && req.user.clubId === id;
            
            if (req.user.role !== 'administrator' && !isClubAdmin && !isDistrictAdmin) {
                return res.status(403).json({ error: 'Access denied' });
            }

            // 1. Try Club
            let currentResult = await db.query('SELECT * FROM "Club" WHERE id = $1', [id]);
            let entity = currentResult.rows[0];
            let tableName = 'Club';

            // 2. Try District
            if (!entity) {
                currentResult = await db.query('SELECT * FROM "District" WHERE id = $1', [id]);
                entity = currentResult.rows[0];
                if (entity) tableName = 'District';
            }

            if (!entity) return res.status(404).json({ error: 'Entidad no encontrada' });

            // v4.1359 — Un club no puede guardar el dominio de OTRO sitio (un
            // club o un Distrito). Sólo se revisa si el dominio CAMBIA: así
            // un club que ya lo tiene mal se puede seguir editando y corregir.
            if (tableName === 'Club' && normalizedDomain && normalizedDomain !== canonicalDomain(entity.domain)) {
                const conflict = await findDomainConflict(db, normalizedDomain, { ...entity, type: type || entity.type, districtId: districtId || entity.districtId, district: district || entity.district });
                if (conflict) return res.status(409).json({ error: domainConflictMessage(normalizedDomain, conflict), code: 'DOMAIN_TAKEN', conflict });
            }

            const updateFields = [];
            const params = [];
            let pIdx = 1;

            const addField = (fieldName, val) => {
                if (val !== undefined) {
                    updateFields.push(`"${fieldName}" = $${pIdx++}`);
                    params.push(val === '' ? null : val);
                }
            };

            addField('name', name);
            addField('description', description);
            addField('domain', normalizedDomain);
            addField('subdomain', subdomain);
            addField('logo', logo);
            addField('footerLogo', footerLogo);
            addField('favicon', favicon);
            addField('avatarUrl', avatarUrl);
            addField('status', status);
            addField('subscriptionStatus', subscriptionStatus);
            addField('expirationDate', expirationDate ? new Date(expirationDate) : undefined);
            addField('billingContactEmail', billingContactEmail);
            addField('billingContactPhone', billingContactPhone);
            // ⚠️ La casilla de la barra manual se DESMARCA sola cuando lo que va a
            // quedar escrito es una suscripción «Pagado / Activo» que vence más
            // allá de la ventana de aviso (v4.1204). Hasta v4.1203 sólo la
            // apagaba el webhook de Stripe: un sitio renovado a mano desde el
            // panel quedaba con la barra roja encendida para siempre — el
            // reporte del Club Rotario Bogotá Occidente. Sólo se apaga, nunca se
            // enciende: encenderla es una decisión de una persona.
            const bannerFlag = shouldClearManualBanner(entity, req.body || {})
                ? false
                : expirationBannerActive;
            if (bannerFlag === false && expirationBannerActive !== false && entity.expirationBannerActive) {
                console.log(`[updateClub] ${id}: suscripción al día — se desmarca la casilla de la barra de vencimiento.`);
            }
            addField('expirationBannerActive', bannerFlag);
            addField('expirationBannerMessage', expirationBannerMessage);
            addField('developmentBannerActive', developmentBannerActive);
            addField('developmentBannerMessage', developmentBannerMessage);

            // Special fields for Club
            if (tableName === 'Club') {
                addField('city', city);
                addField('country', country);
                addField('district', district);
                addField('districtId', districtId); // Vínculo al distrito (para filtros/segmentación).
                addField('type', type);
                addField('organizationType', organizationType);
            } else {
                // Special fields for District
                addField('logoHeaderSize', logoHeaderSize ? parseInt(logoHeaderSize) : undefined);
                if (primaryColor || secondaryColor) {
                    const currentColors = typeof entity.colors === 'string' ? JSON.parse(entity.colors) : (entity.colors || {});
                    const newColors = {
                        primary: primaryColor || currentColors.primary || '#013388',
                        secondary: secondaryColor || currentColors.secondary || '#E29C00'
                    };
                    addField('colors', JSON.stringify(newColors));
                }
            }

            const hasUpdates = updateFields.length > 0;
            let result;

            if (hasUpdates) {
                updateFields.push(`"updatedAt" = NOW()`);
                params.push(id);
                const query = `UPDATE "${tableName}" SET ${updateFields.join(', ')} WHERE id = $${pIdx} RETURNING *`;
                result = await db.query(query, params);
            } else {
                result = await db.query(`UPDATE "${tableName}" SET "updatedAt" = NOW() WHERE id = $1 RETURNING *`, [id]);
            }

            // v4.1359 — Un club sin slug lo recibe a partir de su nombre, para
            // que «Abrir Sitio» lleve a app.clubplatform.org/?club=<slug> y no
            // a otro sitio.
            if (tableName === 'Club' && result.rows?.[0] && !result.rows[0].subdomain) {
                const slug = await uniqueSlug(db, result.rows[0].name, { excludeId: id }).catch(() => null);
                if (slug) {
                    const r2 = await db.query('UPDATE "Club" SET subdomain = $2, "updatedAt" = NOW() WHERE id = $1 AND subdomain IS NULL RETURNING *', [id, slug]);
                    if (r2.rows[0]) result = r2;
                }
            }

            // Vercel Auto-provision
            const existingDomain = entity.domain;
            if (normalizedDomain && normalizedDomain !== existingDomain) {
                await VercelService.addDomain(normalizedDomain);
            }

            // Asignación manual del Pool Registrador del dominio (solo Clubs).
            // Crea/actualiza una activación en la billetera del pool seleccionado,
            // o la elimina si se deja "Sin asignar". Fire-and-forget defensivo:
            // un poolId inválido no debe tumbar el guardado del club.
            // ⚠️ La asignación del pool es SÓLO del operador de la plataforma.
            // Esta ruta la pueden usar `club_admin`, `district_admin` y
            // `crowdfunder` para su propio sitio, así que sin esta condición
            // cualquiera de ellos podía crear una activación de facturación en
            // la billetera de un pool ajeno mandando el campo a mano — la
            // pantalla no lo ofrece, y esconder un control no protege el
            // endpoint de quien lo conoce. Se DESCARTA en silencio, como
            // `stripProtected`, para no romper un guardado legítimo que
            // arrastre el campo.
            const puedeAsignarPool = req.user.role === 'administrator';
            if (tableName === 'Club' && registrarPoolId !== undefined && !puedeAsignarPool) {
                console.warn(`[updateClub] se ignoró registrarPoolId: el rol ${req.user.role} no puede asignar pools.`);
            }
            if (tableName === 'Club' && registrarPoolId !== undefined && puedeAsignarPool) {
                try {
                    const finalDomain = result.rows?.[0]?.domain || entity.domain || null;
                    const existing = await prisma.crowdfundActivation.findFirst({ where: { targetClubId: id } });
                    if (!registrarPoolId) {
                        if (existing) await prisma.crowdfundActivation.delete({ where: { id: existing.id } });
                    } else if (existing) {
                        await prisma.crowdfundActivation.update({
                            where: { id: existing.id },
                            data: { poolId: registrarPoolId, domainName: finalDomain, status: 'active' }
                        });
                    } else {
                        await prisma.crowdfundActivation.create({
                            data: { poolId: registrarPoolId, targetClubId: id, domainName: finalDomain, status: 'active' }
                        });
                    }
                } catch (assignErr) {
                    console.warn('[updateClub] no se pudo asignar el pool registrador:', assignErr.message);
                }
            }

            // Build settings map — all key-value pairs that go to the Settings table
            const settingsToUpdate = {
                'contact_email': email,
                'contact_phone': phone,
                'contact_address': address,
                'club_state': state,
                'social_facebook': facebook,
                'social_instagram': instagram,
                'social_twitter': twitter,
                'social_youtube': youtube,
                'social_linkedin': linkedin,
                'social_tiktok': tiktok,
                'social_links': socialLinks ? JSON.stringify(socialLinks) : undefined,
                'custom_social_links': customSocialLinks ? JSON.stringify(customSocialLinks) : undefined,
                'site_images': siteImages ? JSON.stringify(siteImages) : undefined,
                'gallery_images': galleryImages ? JSON.stringify(galleryImages) : undefined,
                'color_primary': primaryColor,
                'color_secondary': secondaryColor,
                'action_section_bg': actionSectionBg,
                'join_section_bg': joinSectionBg,
                'areas_section_bg': areasSectionBg,
                'footer_bg': footerBg,
                'copyright_bg': copyrightBg,
                'copyright_text_color': copyrightTextColor,
                'button_bg': buttonBg,
                'button_hover_bg': buttonHoverBg,
                'button_text_color': buttonTextColor,
                'button_text_hover_color': buttonTextHoverColor,
                'event_hero_images': eventHeroImages !== undefined ? JSON.stringify(eventHeroImages) : undefined,
                'event_nav_menu': eventNavMenu !== undefined ? JSON.stringify(eventNavMenu) : undefined,
                'event_nav_extra': eventNavExtra !== undefined ? JSON.stringify(eventNavExtra) : undefined,
                'event_nav_order': eventNavOrder !== undefined ? JSON.stringify(eventNavOrder) : undefined,
                'action_section_content': actionContent !== undefined ? JSON.stringify(actionContent) : undefined,
                'stats_content': statsContent !== undefined ? JSON.stringify(statsContent) : undefined,
                'stats_section_image': statsImage !== undefined ? String(statsImage) : undefined,
                // Proporción del banner: preset ('4:1'|'3:1'|'2:1'|'16:9') o altura personalizada
                // 'custom:<px>' (100-2000 sobre un ancho de referencia de 1600). Un valor
                // incompleto (ej. 'custom:' mientras se teclea) cae al estándar 2:1.
                'stats_section_image_aspect': statsImageAspect !== undefined ? (() => {
                    const v = String(statsImageAspect).trim();
                    if (['4:1', '3:1', '2:1', '16:9'].includes(v)) return v;
                    const m = /^custom:(\d+)$/.exec(v);
                    if (m) {
                        const h = Math.min(2000, Math.max(100, parseInt(m[1], 10)));
                        return `custom:${h}`;
                    }
                    return '2:1';
                })() : undefined,
                'join_section_content': joinContent !== undefined ? JSON.stringify(joinContent) : undefined,
                'foundation_section_content': foundationContent !== undefined ? JSON.stringify(foundationContent) : undefined,
                'spotlight_section_content': spotlightContent !== undefined ? JSON.stringify(spotlightContent) : undefined,
                // Botón flotante del sitio (v4.1021).
                //
                // ⚠️ EL SERVIDOR DECIDE QUÉ SE GUARDA. El enlace y la imagen
                // terminan como `href` y `src` de una página PÚBLICA, así que
                // `normalizeFloatingButton` cierra el esquema a http/https/
                // mailto/tel y descarta el resto: `javascript:` no es un
                // enlace, es código. La pantalla lo comprueba mientras se
                // escribe, pero eso es comodidad — quien conoce el endpoint no
                // pasa por la pantalla (v4.868).
                //
                // `undefined` es «no lo toques» y por eso el ajuste sólo se
                // escribe cuando el cuerpo lo trae: un guardado de cualquier
                // otro campo de Configuración no puede borrarlo (v4.993).
                'floating_button': floatingButton !== undefined
                    ? JSON.stringify(normalizeFloatingButton(floatingButton))
                    : undefined,
                // ⚠️ `link_redirects` YA NO SE ESCRIBE DESDE ACÁ, y su ausencia
                // es la mitad de la corrección de v4.993.
                //
                // Hasta v4.992 las redirecciones eran un array JSON en este
                // mismo documento de ajustes. Como `GET /clubs/by-domain` no
                // las devuelve —reemplaza `settings` por un objeto de doce
                // llaves elegidas a mano—, la pantalla las cargaba SIEMPRE
                // vacías y el guardado siguiente de CUALQUIER campo de
                // Configuración escribía `[]` encima: las redirecciones que
                // funcionaban desaparecían sin dejar rastro.
                //
                // Ahora viven en la tabla `LinkRedirect`, con su propia API. Lo
                // que llegue en el cuerpo con ese nombre se IGNORA a propósito:
                // un navegador con el bundle anterior en caché sigue mandando
                // `linkRedirects: []` y no puede volver a borrar nada.
                'event_sections_visibility': eventSections !== undefined ? JSON.stringify(eventSections) : undefined,
                'trf_credibility_visible': trfCredibilityVisible !== undefined ? String(trfCredibilityVisible) : undefined,
                'honorary_members_visible': honoraryMembersVisible !== undefined ? String(honoraryMembersVisible) : undefined,
                'governors_visible': governorsVisible !== undefined ? String(governorsVisible) : undefined,
                'authors_visible': authorsVisible !== undefined ? String(authorsVisible) : undefined,
                'payment_blocks': paymentBlocks !== undefined ? JSON.stringify(paymentBlocks) : undefined,
                'club_currency': currency !== undefined ? String(currency).toUpperCase() : undefined,
                'default_language': defaultLanguage !== undefined ? String(defaultLanguage) : undefined,
                // Ventana de idioma al entrar (v4.1468). Vacío = según el tipo de sitio.
                'language_prompt': languagePrompt !== undefined
                    ? (['always', 'mismatch', 'off'].includes(languagePrompt) ? languagePrompt : '') : undefined,
                // Los botones de la cabecera. Desde v4.1022 pasan por el
                // saneado para que `hidden` quede como booleano real: guardado
                // como la cadena 'false', el navegador lo leería como oculto y
                // el botón desaparecería solo. El texto y el enlace por idioma
                // se conservan tal cual — este saneado no los toca.
                'header_ctas': headerCtas !== undefined ? JSON.stringify(normalizeHeaderCtas(headerCtas)) : undefined,
                // Qué entradas del desplegable «Sobre Nosotros» se muestran.
                // Catálogo CERRADO: lo que no reconoce se descarta, así que el
                // ajuste no acumula claves de enlaces que ya no existen.
                'about_menu': aboutMenu !== undefined ? JSON.stringify(normalizeAboutMenu(aboutMenu)) : undefined,
                'footer_config': footerConfig !== undefined ? JSON.stringify(footerConfig) : undefined,
                'causes_section_content': causesContent !== undefined ? JSON.stringify(causesContent) : undefined,
                // Versión del logo para los idiomas internacionales. Vive en
                // `Setting` —como los logos de Rotaract/Interact y el tamaño del
                // encabezado— y NO como columna de "Club": agregar una columna
                // obligaría a declararla en schema.prisma, y `by-domain` consulta
                // con Prisma, así que el primer despliegue respondería 500 en todo
                // el sitio público hasta que la columna existiera de verdad.
                'logo_intl': logoIntl,
                'rotaract_logo': rotaractLogo,
                'interact_logo': interactLogo,
                'youth_exchange_logo': youthExchangeLogo,
                'store_active': storeActive !== undefined ? String(storeActive) : undefined,
                'logo_header_size': logoHeaderSize !== undefined ? String(logoHeaderSize) : undefined,
                'member_count': memberCount,
                'module_projects': moduleProjects !== undefined ? String(moduleProjects) : undefined,
                'module_events': moduleEvents !== undefined ? String(moduleEvents) : undefined,
                'module_rotaract': moduleRotaract !== undefined ? String(moduleRotaract) : undefined,
                'module_interact': moduleInteract !== undefined ? String(moduleInteract) : undefined,
                'module_ecommerce': moduleEcommerce !== undefined ? String(moduleEcommerce) : undefined,
                'module_dian': moduleDian !== undefined ? String(moduleDian) : undefined,
                'module_youth_exchange': moduleYouthExchange !== undefined ? String(moduleYouthExchange) : undefined,
                'module_ngse': moduleNgse !== undefined ? String(moduleNgse) : undefined,
                'module_rotex': moduleRotex !== undefined ? String(moduleRotex) : undefined,
                'auto_generate_calendar': autoGenerateCalendar !== undefined ? String(autoGenerateCalendar) : undefined,
                'map_style': mapStyle !== undefined ? String(mapStyle) : undefined,
            };

        for (const [key, value] of Object.entries(settingsToUpdate)) {
            if (value !== undefined) {
                await db.query(
                    `INSERT INTO "Setting" (id, key, value, "clubId", "updatedAt")
                     VALUES (gen_random_uuid(), $1, $2, $3, NOW())
                     ON CONFLICT (key, "clubId") DO UPDATE SET value = $2, "updatedAt" = NOW()`,
                    [key, value.toString(), id]
                );
            }
        }

        if (useStripe !== undefined) {
            await prisma.paymentProviderConfig.upsert({
                where: { provider_clubId: { provider: 'stripe', clubId: id } },
                update: {
                    enabled: useStripe,
                    ...(stripePublicKey ? { publicKey: stripePublicKey } : {}),
                    ...(stripeSecretKey ? { secretRef: stripeSecretKey } : {})
                },
                create: {
                    provider: 'stripe',
                    enabled: useStripe,
                    publicKey: stripePublicKey || null,
                    secretRef: stripeSecretKey || null,
                    clubId: id
                }
            });
        }

        if (usePaypal !== undefined) {
            const paypalSettings = JSON.stringify({ sandbox: paypalSandbox !== false });
            await prisma.paymentProviderConfig.upsert({
                where: { provider_clubId: { provider: 'paypal', clubId: id } },
                update: {
                    enabled: usePaypal,
                    ...(paypalClientId ? { publicKey: paypalClientId } : {}),
                    ...(paypalSecretKey ? { secretRef: paypalSecretKey } : {}),
                    settings: paypalSettings
                },
                create: {
                    provider: 'paypal',
                    enabled: usePaypal,
                    publicKey: paypalClientId || null,
                    secretRef: paypalSecretKey || null,
                    settings: paypalSettings,
                    clubId: id
                }
            });
        }

        if (req.body.adminUserId) {
            await db.query(
                `UPDATE "User" SET "clubId" = $1 WHERE id = $2`,
                [id, req.body.adminUserId]
            );
        }

        // La configuración pública del sitio se sirve cacheada (`by-domain`):
        // sin vaciarla, un sitio recién renovado seguiría pintando la barra en
        // la visita siguiente. Nunca lanza.
        invalidateSiteConfig();

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Error updating club:', error);
        res.status(500).json({ error: 'Error updating club: ' + (error.detail || error.message) });
    }
};

export const deleteClub = async (req, res) => {
    const { id } = req.params;
    try {
        await db.query('DELETE FROM "Club" WHERE id = $1', [id]);
        res.json({ message: 'Club deleted' });
    } catch (error) {
        res.status(500).json({ error: 'Error deleting club' });
    }
};

export const batchUpsertMembers = async (req, res) => {
    try {
        const { id } = req.params;
        const { members } = req.body;
        
        if (req.user.role !== 'administrator' && req.user.clubId !== id) {
            return res.status(403).json({ error: 'Access denied' });
        }
        
        // Delete old members and insert new ones
        await prisma.$transaction([
            prisma.clubMember.deleteMany({ where: { clubId: id } }),
            ...(members && members.length > 0 ? [
                prisma.clubMember.createMany({
                    data: members.map(m => {
                        // Categorías independientes (un socio puede tener varias):
                        // socio activo, junta, honorario, gobernador, autor.
                        const isHonorary = !!m.isHonorary || m.category === 'honorary';
                        const isGovernor = !!m.isGovernor || m.category === 'governor';
                        const isAuthor = !!m.isAuthor || m.category === 'author';
                        // isActive: si viene definido úsalo; si no, retrocompat por category.
                        const isActive = (m.isActive === true || m.isActive === false)
                            ? m.isActive
                            : !(m.category && m.category !== 'active') && !m.isHonorary;
                        return {
                            clubId: id,
                            name: m.name || 'Sin nombre',
                            image: m.image || null,
                            description: m.description || null,
                            isBoard: !!m.isBoard,
                            boardRole: m.boardRole || null,
                            isHonorary,
                            isGovernor,
                            isAuthor,
                            isActive,
                            category: 'active',
                            link: (typeof m.link === 'string' && m.link.trim()) ? m.link.trim() : null,
                            position: m.position || 0
                        };
                    })
                })
            ] : [])
        ]);
        
        res.json({ ok: true });
    } catch (error) {
        console.error('Error in batchUpsertMembers:', error);
        res.status(500).json({ error: 'Error agregando socios' });
    }
};

console.log('[clubController] cargado (v4.546.0 — Socios: campo link opcional por socio (botón "Ver más" en los directorios, sobre todo Autores). Cambio aditivo, no destructivo)');
