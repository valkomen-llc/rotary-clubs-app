import { useState, useRef, useEffect } from 'react';
import { Search, ShoppingCart, ChevronDown, ChevronRight, Menu, X, LogIn, Globe, ExternalLink } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { buildNavTree, resolveNavTarget, type NavOrderItem, type NavTreeItem } from '../lib/navigation';
import { useAuth } from '../hooks/useAuth';
import { useClub } from '../contexts/ClubContext';
import { useCart } from '../contexts/CartContext';
import { useLang, SUPPORTED_LANGUAGES, orderLanguages } from '../contexts/LanguageContext';
import { pickLocalizedAsset } from '../lib/audienceAssets';
import { showsExpirationBanner } from '../lib/siteExpiration';
import { T } from '../components/T';
import CartDrawer from '../components/ui/CartDrawer';
import { memberHasCategory } from '../lib/memberCategories';
import { resolveAboutMenu, ctaHidden } from '../lib/headerMenu';
import { hasEditableHome, hasFixedNav } from '../lib/entityTypes';
import { headerCtaDefaults, resolveCtaUrl, isProjectFairCta, showProjectFairCta, ctaTarget, PROJECT_FAIR_PORTAL_PATH, PROJECT_FAIR_PORTAL_TOKEN_KEY as PORTAL_TOKEN_KEY } from '../lib/ctaLinks';
import { CTA_SOFT, CTA_SOLID, ctaSkin } from '../lib/ctaStyles';
// Tercera identidad del sitio: quien consulta su inscripción a un evento.
import { ATTENDEE_TOKEN_KEY } from '../pages/MiInscripcion';
// El mismo resolvedor que usa la ficha del evento: el idioma activo decide
// qué registro se ofrece (regla durable del módulo, v4.652).
import { useEventCta } from '../components/EventRegistrationCta';
import { useProjectFairLink } from '../lib/useProjectFairLink';
import { useAttendeeLink } from '../lib/useAttendeeLink';
import { usePortalLinkFromAttendee } from '../lib/usePortalLinkFromAttendee';
import { onOpenLoginModal, emitLoginSuccess } from '../lib/loginModal';
import { requestAccessRecovery, currentReturnPath, takePendingLogin, RECOVERY_CONFIRMATION, RESEND_COOLDOWN_SECONDS } from '../lib/accessRecovery';
// Las tres identidades del sitio, tal como las ve el encabezado (v4.693).
import { useSiteSessions, closeAllSessions, initialsOf, realmOwningPath } from '../lib/siteSession';
import { useVisitorCountry } from '../hooks/useVisitorCountry';

// El ingreso con Google todavía no tiene flujo: el botón no llevaba ningún
// manejador, así que no hacía nada. Se oculta hasta implementar el OAuth
// (/api/auth/google/start + callback que verifica el id_token en el servidor);
// entonces converge en la misma resolución de rol que el ingreso con
// contraseña y basta poner esto en true.
const GOOGLE_LOGIN_ENABLED = false;

// Map Navbar language list to SUPPORTED_LANGUAGES (already defined in LanguageContext)
// kept for reference — we now use SUPPORTED_LANGUAGES from context

const Navbar = () => {
  const { club, bannerVisible } = useClub();
  const { itemCount, setCartOpen } = useCart();
  const { login, logout, isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sobreNosotrosOpen, setSobreNosotrosOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const { lang, languageChosen, setLang, applyDefaultLanguage } = useLang();

  // El logo lleva texto rotulado, así que tiene idioma. Sigue al IDIOMA ACTIVO
  // del sitio —no al país—, igual que los botones de registro desde v4.652:
  // español de Colombia usa `logo`; los otros siete idiomas usan `logoIntl`.
  // Si no se ha cargado la versión internacional se usa el de siempre, de modo
  // que los sitios que no configuran esto no cambian en nada.
  const headerLogo = pickLocalizedAsset(club.logo, (club as any)?.logoIntl, lang);
  const currentLanguage = SUPPORTED_LANGUAGES.find(l => l.code === lang) || SUPPORTED_LANGUAGES[0];
  // Idioma por defecto configurado en la identidad del sitio: va SIEMPRE de primero en el
  // listado y se aplica a los visitantes que aún no eligieron idioma.
  const defaultLanguage = (club as any)?.defaultLanguage as string | undefined;
  const languageList = orderLanguages(defaultLanguage);
  useEffect(() => { applyDefaultLanguage(defaultLanguage); }, [defaultLanguage, applyDefaultLanguage]);

  // Botones CTA de la cabecera, configurables por sitio (texto + enlace, con variante en Español).
  // Los labels personalizados se muestran literales; los defaults pasan por <T> para traducirse.
  // Comportamiento por idioma: en Español se usan el texto y el enlace en español (si se
  // configuraron); en los demás idiomas, los internacionales. Si falta uno, cae al otro; si no
  // hay ninguno personalizado, se usan los botones por defecto (Contribuye / Únete a un club).
  // v4.602 — En las Ferias de Proyectos el segundo botón es el de registro y
  // lleva a /registro-feria, la página con el panel de inscripción (cuenta
  // regresiva, precios y fecha de cierre) desde la que se abre el formulario.
  // Forma de los botones del encabezado. Está EXTRAÍDA a una constante porque el
  // botón de ingreso tiene que verse igual que los CTA —mismo alto, mismo radio—
  // y hasta v4.697 repetía sus clases por su cuenta: era un círculo de 32 px con
  // sólo un ícono, y los rotarios no reconocían que ahí se iniciaba sesión.
  // Duplicar estas clases otra vez volvería a permitir que se separen.
  const CTA_SHAPE = 'items-center justify-center gap-2 font-bold text-sm px-5 py-2.5 rounded-full transition-colors';
  // Los colores salen de `ctaStyles.ts` (v4.719): la misma pareja la usa la
  // ficha de un evento, y escritos aquí a mano se separaban en silencio.
  const CTA_CLASSES = [ctaSkin(CTA_SOLID), ctaSkin(CTA_SOFT)];
  const HEADER_CTA_DEFAULTS = headerCtaDefaults((club as any)?.type)
    .map((def, i) => ({ ...def, cls: CTA_CLASSES[i] }));
  const headerCtasCfg = Array.isArray((club as any)?.headerCtas) ? (club as any).headerCtas : [];
  const isEs = lang === 'es';
  const headerCtas = HEADER_CTA_DEFAULTS.map((def, i) => {
    const cfg = headerCtasCfg[i] || {};
    const intlLabel = String(cfg.label || '').trim();   // internacional / otros idiomas
    const esLabel = String(cfg.labelEs || '').trim();   // Español
    const intlUrl = String(cfg.url || '').trim();
    const esUrl = String(cfg.urlEs || '').trim();
    const hasCustom = !!intlLabel || !!esLabel;
    const customLabel = isEs ? (esLabel || intlLabel) : (intlLabel || esLabel);
    const customUrl = isEs ? (esUrl || intlUrl) : (intlUrl || esUrl);
    // resolveCtaUrl: un enlace configurado hacia el formulario de inscripción
    // de una edición anterior se redirige al formulario interno.
    return {
      label: hasCustom ? customLabel : def.label,
      isCustomLabel: hasCustom,
      url: resolveCtaUrl(customUrl) || def.url,
      cls: def.cls,
      // ¿El administrador escribió texto / enlace para el idioma activo? Se
      // miran POR SEPARADO: quien pone sólo el texto en Español debe seguir
      // yendo al formulario que le toca por idioma, no al que quedó escrito.
      labelSetForLang: isEs ? !!esLabel : !!intlLabel,
      urlSetForLang: isEs ? !!esUrl : !!intlUrl,
      // Todas las variantes de texto: el filtro de audiencia reconoce el botón
      // de postulación por enlace O por texto (si el enlace fue personalizado).
      labels: [intlLabel, esLabel, def.label],
    };
  });

  // ── El botón de inscripción sigue al idioma (v4.660) ──────────────
  //
  // Un botón del encabezado configurado hacia el registro de un evento
  // —"/eventos/valledupar2027/registro?categoria=…"— llevaba el texto y la
  // categoría que el administrador escribió UNA vez, así que un visitante con
  // el sitio en Español veía "International Registration" y aterrizaba en el
  // formulario internacional. Contradecía la regla del módulo: manda el idioma
  // activo, no lo que se dejó escrito.
  //
  // Ahora, cuando el botón apunta al registro de un evento, su texto y su
  // destino los resuelve el servidor con el idioma activo, igual que en la
  // ficha. Si el administrador SÍ configuró el texto o el enlace para este
  // idioma, su decisión manda y no se toca nada.
  const eventRegistrationRef = (() => {
    for (const cta of headerCtas) {
      const m = /\/eventos\/([^/?#]+)\/registro/.exec(cta.url || '');
      if (m) return decodeURIComponent(m[1]);
    }
    return undefined;
  })();
  const { cta: headerEventCta } = useEventCta(
    eventRegistrationRef ? (club as any)?.id : undefined, eventRegistrationRef, lang);

  const withLanguageAwareRegistration = (cta: typeof headerCtas[number]) => {
    const primary = headerEventCta?.primary;
    // v4.1266 — Una categoría con el botón oculto en la ficha tampoco presta
    // su nombre ni su enlace al encabezado: queda lo que escribió el administrador.
    if (!primary || primary.hiddenByAdmin || !eventRegistrationRef) return cta;
    if (!/\/eventos\/[^/?#]+\/registro/.test(cta.url || '')) return cta;
    return {
      ...cta,
      // El texto escrito para ESTE idioma manda; si no hay, el del servidor,
      // que ya viene en el idioma activo (y por eso no se vuelve a traducir).
      label: cta.labelSetForLang ? cta.label : primary.label,
      isCustomLabel: cta.labelSetForLang ? cta.isCustomLabel : true,
      // Igual con el destino: sólo se respeta el escrito si es para este idioma.
      url: cta.urlSetForLang ? cta.url : `/eventos/${eventRegistrationRef}${primary.href}`,
    };
  };

  // v4.596 — Audiencia del botón que lleva al formulario de postulación:
  // visible en Español; oculto si el visitante ELIGIÓ otro idioma (su
  // preferencia manda sobre el país); y si no eligió idioma, decide la IP.
  // El país sólo se consulta cuando puede cambiar algo, y mientras se resuelve
  // el botón no se pinta para que no aparezca y desaparezca.
  const isFormCta = (cta: { url: string; labels: string[] }) => isProjectFairCta({ url: cta.url, labels: cta.labels });
  const hasProjectFairCta = headerCtas.some(isFormCta);
  const { country: visitorCountry, loading: countryLoading } =
    useVisitorCountry(hasProjectFairCta && !isEs && !languageChosen);
  // Dos filtros independientes y los dos hacen falta: el de AUDIENCIA (v4.596,
  // el botón de postulación sólo para quien le toca) y el del ADMINISTRADOR,
  // que desde v4.1022 puede apagar cualquiera de los dos. `hidden` es aditivo:
  // ausente significa que se ve, así que un sitio que no lo tocó no cambia.
  const visibleHeaderCtas = headerCtas.filter((cta, i) =>
    !ctaHidden(headerCtasCfg[i]) && (
      !isFormCta(cta) ||
      showProjectFairCta({ lang, languageChosen, country: countryLoading ? null : visitorCountry })
    )
  );
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Un único formulario para las dos identidades del sitio. `mode` alterna
  // entre ingresar y recuperar la contraseña; `notice` explica por qué se
  // está pidiendo la sesión cuando la pide otra pantalla.
  const [loginMode, setLoginMode] = useState<'login' | 'forgot'>('login');
  const [loginNotice, setLoginNotice] = useState('');
  const [loginOk, setLoginOk] = useState('');
  const [afterLogin, setAfterLogin] = useState<string | null>(null);
  // v4.1440 — Recuperación: enviada y cuenta regresiva para reenviar.
  const [recoverySent, setRecoverySent] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  // Marcada, la sesión conserva la vigencia de siempre; desmarcada, el servidor
  // emite un token que vence el mismo día. Nace marcada porque eso es lo que ya
  // ocurría: la casilla sólo puede acortar la sesión, nunca alargarla.
  const [remember, setRemember] = useState(true);
  // ¿Este usuario también tiene un proyecto postulado? Se consulta al servidor
  // por el correo de su sesión, así el atajo aparece siempre que corresponda y
  // no sólo justo después de iniciar sesión.
  const [justLinked, setJustLinked] = useState(false);
  const projectLink = useProjectFairLink(isAuthenticated);
  // Un postulante que no administra el sitio no tiene nada que hacer en el
  // panel administrativo: su acceso es el panel de su proyecto.
  const canManageSite = ['administrator', 'club_admin', 'district_admin', 'editor'].includes((user as any)?.role);

  // ── Quién está dentro (v4.693) ────────────────────────────────────
  // El encabezado conocía sólo la sesión de la plataforma, así que un Gestor
  // de Proyectos que salía de su panel veía el ícono de "Ingresar" y creía que
  // el sitio lo había echado: su token seguía guardado, pero nada lo decía.
  // `useSiteSessions` lee las tres identidades y el avatar aparece con
  // cualquiera de ellas.
  const sessions = useSiteSessions();
  const portalSession = sessions.find(s => s.realm === 'portal') || null;
  // Quien ya tenía una sesión abierta de ANTES de v4.711 no pasó por el
  // ingreso que abre las dos identidades. Se le descubre la del evento por su
  // correo, sin pedirle que cierre sesión y vuelva a entrar.
  useAttendeeLink(sessions.length > 0 && !sessions.some(s => s.realm === 'attendee'));
  const attendeeSession = sessions.find(s => s.realm === 'attendee') || null;
  // v4.1337 — Y al revés: quien entró como asistente puede haber postulado el
  // proyecto de su club con el mismo correo (y otra contraseña).
  const attendeeProject = usePortalLinkFromAttendee(!!attendeeSession && !sessions.some(s => s.realm === 'portal'));
  // La de la plataforma manda si existe; si no, la primera que haya.
  const primarySession = sessions[0] || null;
  const signedIn = isAuthenticated || sessions.length > 0;
  // Con el correo aún sin confirmar, «Mi Proyecto» lleva a la pantalla que
  // manda el enlace de confirmación: el proyecto existe y es suyo de encontrar.
  const hasProjectPanel = projectLink.hasProject || justLinked || !!portalSession || attendeeProject.needsProof;
  const avatarName = (user as any)?.name || primarySession?.name || null;
  const avatarEmail = user?.email || primarySession?.email || '';
  const avatarOrg = primarySession?.realm === 'platform' ? null : primarySession?.org || null;
  // Rótulo del rol: con varias identidades abiertas es la única forma de saber
  // con cuál se está mirando el sitio.
  const avatarRole = isAuthenticated ? null : primarySession?.role || null;

  /** Salir del sitio cierra las tres identidades, no una de las tres. */
  const signOut = () => {
    closeAllSessions();
    logout();
    setJustLinked(false);
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
    navigate('/');
  };

  const currentHostname = window.location.hostname;
  // Un sitio RYE se reconoce por el dominio Y por el subdominio: en una vista previa
  // (`app.clubplatform.org/?distrito=rye…`) el dominio es el de la plataforma, así que
  // mirar sólo el dominio lo dejaría con el menú de otro tipo de sitio.
  const isRyeSite = currentHostname.toLowerCase().startsWith('rye')
    || !!(club as any)?.subdomain?.toLowerCase().startsWith('rye');

  // Menú personalizable para sitios Evento/Convención: cada sección puede activarse/desactivarse.
  const isEventSite = hasEditableHome((club as any)?.type);
  const navMenu = ((club as any)?.eventNavMenu || {}) as Record<string, boolean>;
  const showNav = (key: string) => !isEventSite || navMenu[key] !== false;
  // Ítems de menú adicionales (Evento/Convención): creados o tomados de secciones del sistema.
  const extraNav = (isEventSite ? ((club as any)?.eventNavExtra || []) : []) as { label: string; href: string; external?: boolean }[];
  // Sitios con navbar propia (asociación, intercambio/RYE): conservan su menú fijo y NO
  // usan el menú configurable. El criterio vive en `entityTypes.ts`, no acá: estaba
  // escrito a mano también en `ClubSettings.tsx` y las dos listas ya se habían separado.
  const hasCustomNav = hasFixedNav((club as any)?.type) || isRyeSite;
  // Orden unificado del menú configurable: fijos + personalizados en el orden elegido.
  // Disponible para Clubes y sitios Evento/Convención (todo sitio con navbar estándar).
  const orderedNav = (!hasCustomNav ? ((club as any)?.eventNavOrder || []) : []) as NavOrderItem[];
  const useOrderedNav = Array.isArray(orderedNav) && orderedNav.length > 0;
  const navTree = useOrderedNav ? buildNavTree(orderedNav.filter(i => i.enabled !== false)) : [];

  // Search state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{posts: any[], projects: any[], events: any[]}>({ posts: [], projects: [], events: [] });
  const [searchLoading, setSearchLoading] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const sobreNosotrosRef = useRef<HTMLDivElement>(null);
  const languageRef = useRef<HTMLDivElement>(null);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (sobreNosotrosRef.current && !sobreNosotrosRef.current.contains(event.target as Node)) {
        setSobreNosotrosOpen(false);
      }
      if (languageRef.current && !languageRef.current.contains(event.target as Node)) {
        setLanguageOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Focus search input when overlay opens
  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 100);
    } else {
      setSearchQuery('');
      setSearchResults({ posts: [], projects: [], events: [] });
    }
  }, [searchOpen]);

  // Debounced search
  useEffect(() => {
    if (!searchQuery.trim() || searchQuery.trim().length < 2) {
      setSearchResults({ posts: [], projects: [], events: [] });
      return;
    }
    setSearchLoading(true);
    const timer = setTimeout(async () => {
      try {
        const API = import.meta.env.VITE_API_URL || '/api';
        const res = await fetch(`${API}/clubs/${club.id}/search?q=${encodeURIComponent(searchQuery.trim())}`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data);
        }
      } catch {} finally {
        setSearchLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, club.id]);

  /**
   * Prueba las credenciales en el panel del club (v4.619). Sólo se usa como
   * complemento cuando quien entró es un administrador del sitio que ADEMÁS
   * postuló un proyecto con esas mismas credenciales, para ofrecerle el atajo
   * en su menú sin sacarlo de su panel de control.
   */
  const tryProjectFairLogin = async (): Promise<boolean> => {
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL || '/api'}/project-fair/portal/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, remember }),
      });
      const data = await res.json();
      if (res.ok && data?.token) {
        localStorage.setItem(PORTAL_TOKEN_KEY, data.token);
        emitLoginSuccess({ realm: 'portal' });
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  /** Cierra el formulario y deja los campos limpios para la próxima vez. */
  const closeLoginModal = () => {
    setLoginModalOpen(false);
    setPassword('');
    setError(''); setLoginOk(''); setLoginNotice('');
    setLoginMode('login');
    setAfterLogin(null);
    setRecoverySent(false);
  };

  /**
   * ACCESO UNIFICADO (v4.627). Un solo envío a /auth/session: el servidor
   * averigua si esas credenciales son de un administrador del sitio, de un
   * Gestor de Proyectos o de un Asistente al Evento, emite el token que
   * corresponda y devuelve la ruta de destino ya calculada. Aquí no se decide
   * a dónde va cada rol.
   */
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setLoginOk('');
    setLoading(true);

    try {
      if (loginMode === 'forgot') {
        // v4.1440 — UNA sola solicitud a la identidad. Hasta v4.1439 aquí se
        // llamaba a tres recuperaciones a la vez (Feria, Eventos y plataforma)
        // y cada una enviaba su propio correo. El servidor resuelve ahora qué
        // credenciales tiene el correo y envía UN mensaje con el nombre del
        // sitio. La confirmación sólo se muestra si el servidor la aceptó.
        if (resendIn > 0) return;
        const out = await requestAccessRecovery(email, afterLogin || currentReturnPath());
        if (!out.ok) { setError(out.error); return; }
        setLoginOk(out.message || RECOVERY_CONFIRMATION);
        setRecoverySent(true);
        setResendIn(out.cooldownSeconds || RESEND_COOLDOWN_SECONDS);
        return;
      }

      const response = await fetch(`${import.meta.env.VITE_API_URL || '/api'}/auth/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, remember }),
      });
      const data = await response.json();

      // La cuenta existe pero nunca eligió contraseña: se pasa a la pantalla
      // de recuperación con el correo puesto, en vez de dejarlo probando
      // credenciales que no van a funcionar.
      if (!response.ok && data?.needsPassword) {
        setLoginMode('forgot');
        setLoginNotice(data.error);
        return;
      }
      if (!response.ok) throw new Error(data?.error || 'Correo o contraseña incorrectos.');

      // TODAS las identidades que abren esas credenciales (v4.711). Un mismo
      // rotario puede tener proyecto Y asistencia al evento: se guardan las dos
      // sesiones, cada una en su llave, y el encabezado ofrece los dos paneles.
      // `sessions` es aditivo — un servidor anterior no lo manda y entonces se
      // usa la identidad de primer nivel, que es lo que había.
      const abiertas: any[] = Array.isArray(data.sessions) && data.sessions.length
        ? data.sessions
        : [data];

      let entroEnPlataforma = false;
      for (const s of abiertas) {
        if (s.realm === 'portal') {
          localStorage.setItem(PORTAL_TOKEN_KEY, s.token);
          setJustLinked(true);
        } else if (s.realm === 'attendee') {
          localStorage.setItem(ATTENDEE_TOKEN_KEY, s.token);
        } else {
          login(s.token, s.user);
          entroEnPlataforma = true;
        }
        emitLoginSuccess({ realm: s.realm });
      }

      closeLoginModal();

      // v4.1337 — El destino pedido (`next`) sólo se respeta si este ingreso
      // abrió la identidad dueña de esa pantalla. Una asistente al evento que
      // entraba desde /mi-proyecto volvía a /mi-proyecto, que sin sesión del
      // club pinta «Ingresa a tu panel» aunque ella ya estuviera dentro. En ese
      // caso manda el destino que calculó el servidor (su propio panel).
      const realmsAbiertos = new Set<string>(abiertas.map((s: any) => s.realm || 'platform'));
      const dueñoDelDestino = realmOwningPath(afterLogin);
      // Un administrador del sitio puede tener su proyecto con las mismas
      // credenciales: esa sesión llega un instante después
      // (`tryProjectFairLogin`) y /mi-proyecto la recoge sola.
      const alcanzable = !dueñoDelDestino || realmsAbiertos.has(dueñoDelDestino)
        || (dueñoDelDestino === 'portal' && entroEnPlataforma);
      const destinoPedido = afterLogin && alcanzable ? afterLogin : null;
      const target = destinoPedido || data.redirect || '/';

      if (entroEnPlataforma) {
        // Un administrador del sitio puede además haber postulado un proyecto
        // con OTRAS credenciales. Se consulta por su correo, sin sacarlo de su
        // panel de control.
        void tryProjectFairLogin().then(ok => setJustLinked(prev => prev || ok));
        if (data.warning) { navigate('/'); return; }
      }
      navigate(target);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Otra pantalla pide la sesión (p. ej. /mi-proyecto sin token): se abre ESTE
  // formulario, el único del sitio, en vez de que cada pantalla dibuje el suyo.
  useEffect(() => onOpenLoginModal(opts => {
    setError(''); setLoginOk('');
    setLoginNotice(opts.reason || '');
    setLoginMode(opts.mode || 'login');
    setRecoverySent(false);
    setAfterLogin(opts.next || null);
    if (opts.email) setEmail(opts.email);
    setLoginModalOpen(true);
  }), []);

  // v4.1440 — Cuenta regresiva de «Reenviar enlace».
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn(v => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  // v4.1440 — Volver de /restablecer: la página dejó en la pestaña el correo y
  // el destino; se abre el ingreso aquí, con el correo puesto, y al entrar se
  // sigue a la página donde la persona estaba (p. ej. el formulario del club).
  useEffect(() => {
    const pending = takePendingLogin();
    if (!pending) return;
    setError(''); setLoginOk(''); setLoginMode('login');
    setLoginNotice(pending.notice);
    setAfterLogin(pending.next || null);
    if (pending.email) setEmail(pending.email);
    setLoginModalOpen(true);
  }, []);

  // Categorías especiales de socios (Honorarios / Gobernadores / Autores): cada
  // enlace aparece en el desplegable solo si el club tiene miembros de esa
  // categoría, y no está ocultada explícitamente desde el panel.
  const clubMembers = (((club as any)?.members) || []) as any[];
  // El desplegable «Sobre Nosotros» sale del CRITERIO (v4.1022), no de una
  // lista escrita acá: es el mismo catálogo que pinta el editor del panel, así
  // que una entrada nueva aparece en los dos sitios a la vez. Cada ítem se
  // puede apagar desde Configuración → Identidad.
  //
  // Las tres categorías especiales siguen necesitando las DOS cosas —que haya
  // socios de esa categoría y que su interruptor esté encendido—, y su dato
  // sigue viviendo donde vivía: no se duplicó en el ajuste nuevo.
  const sobreNosotrosItems = resolveAboutMenu({
    menu: (club as any)?.aboutMenu,
    club: club as any,
    hasMembersOf: key => clubMembers.some(m => memberHasCategory(m, key)),
  });
  // Con todas las entradas apagadas, «Sobre Nosotros» sería un botón que abre
  // un recuadro vacío: peor que no tenerlo (v4.650). El panel avisa y ofrece
  // la salida —apagarlo en «Menú Principal»—, pero el menú tiene que degradar
  // bien igual, sin depender de que alguien haya leído el aviso.
  const hasAboutItems = sobreNosotrosItems.length > 0;

  // Render de un ítem fijo del menú en escritorio (para el orden unificado).
  const renderFixedDesktop = (key: string) => {
    switch (key) {
      case 'inicio':
        return <Link key="inicio" to="/" className="text-rotary-blue font-medium text-sm hover:text-rotary-gold transition-colors"><T>Inicio</T></Link>;
      case 'sobreNosotros':
        if (!hasAboutItems) return null;
        return (
          <div key="sobreNosotros" className="relative" ref={sobreNosotrosRef}>
            <button onClick={() => setSobreNosotrosOpen(!sobreNosotrosOpen)} className="flex items-center text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors">
              <T>Sobre Nosotros</T> <ChevronDown className={`w-4 h-4 ml-1 transition-transform ${sobreNosotrosOpen ? 'rotate-180' : ''}`} />
            </button>
            {sobreNosotrosOpen && (
              <div className="absolute top-full left-0 mt-2 w-64 bg-white rounded-lg shadow-lg border border-gray-100 py-2 z-50">
                {sobreNosotrosItems.map((item, index) => (
                  <Link key={index} to={item.href} className="flex items-center justify-between px-4 py-2 text-sm text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors" onClick={() => setSobreNosotrosOpen(false)}>
                    {item.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        );
      case 'proyectos':
        return <Link key="proyectos" to="/proyectos" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Proyectos</T></Link>;
      case 'noticias':
        return <Link key="noticias" to="/blog" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Noticias</T></Link>;
      case 'eventos':
        return <Link key="eventos" to="/eventos" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Eventos</T></Link>;
      case 'contacto':
        return <Link key="contacto" to="/contacto" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Contacto</T></Link>;
      default:
        return null;
    }
  };

  // Render de un ítem fijo del menú en móvil (para el orden unificado).
  const renderFixedMobile = (key: string) => {
    switch (key) {
      case 'inicio':
        return <Link key="inicio" to="/" className="text-rotary-blue" onClick={() => setMobileMenuOpen(false)}>Inicio</Link>;
      case 'sobreNosotros':
        if (!hasAboutItems) return null;
        return (
          <div key="sobreNosotros" className="pl-4 border-l-2 border-gray-200 space-y-2">
            <p className="text-xs text-gray-400 uppercase font-semibold">Sobre Nosotros</p>
            {sobreNosotrosItems.map((item, index) => (
              <Link key={index} to={item.href} className="block text-gray-600 text-sm" onClick={() => setMobileMenuOpen(false)}>{item.label}</Link>
            ))}
          </div>
        );
      case 'proyectos':
        return <Link key="proyectos" to="/proyectos" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Proyectos</Link>;
      case 'noticias':
        return <Link key="noticias" to="/blog" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Noticias</Link>;
      case 'eventos':
        return <Link key="eventos" to="/eventos" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Eventos</Link>;
      case 'contacto':
        return <Link key="contacto" to="/contacto" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Contacto</Link>;
      default:
        return null;
    }
  };

  const renderCustomDesktop = (item: { label?: string; href?: string; external?: boolean; openInNewTab?: boolean }, idx: number) => {
    const target = resolveNavTarget(item);
    return target.isExternal ? (
      <a
        key={`c-${idx}`}
        href={target.href}
        target={target.target}
        rel={target.rel}
        className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors flex items-center gap-1"
      >
        <span>{item.label}</span>
        {target.target === '_blank' && <ExternalLink className="w-3 h-3 text-gray-400 opacity-70" />}
      </a>
    ) : (
      <Link key={`c-${idx}`} to={target.href} className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors">
        {item.label}
      </Link>
    );
  };

  const renderCustomMobile = (item: { label?: string; href?: string; external?: boolean; openInNewTab?: boolean }, idx: number) => {
    const target = resolveNavTarget(item);
    return target.isExternal ? (
      <a
        key={`cm-${idx}`}
        href={target.href}
        target={target.target}
        rel={target.rel}
        className="text-gray-600 flex items-center justify-between"
        onClick={() => setMobileMenuOpen(false)}
      >
        <span>{item.label}</span>
        {target.target === '_blank' && <ExternalLink className="w-3.5 h-3.5 text-gray-400" />}
      </a>
    ) : (
      <Link key={`cm-${idx}`} to={target.href} className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>
        {item.label}
      </Link>
    );
  };

  // Subcomponente de desplegable multinivel para escritorio
  const DesktopNavDropdown: React.FC<{ item: NavTreeItem; idx: number }> = ({ item, idx }) => {
    const [open, setOpen] = useState(false);
    const [activeFlyout, setActiveFlyout] = useState<string | null>(null);
    const timeoutRef = useRef<any>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);

    const handleMouseEnter = () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setOpen(true);
    };

    const handleMouseLeave = () => {
      timeoutRef.current = setTimeout(() => {
        setOpen(false);
        setActiveFlyout(null);
      }, 180);
    };

    useEffect(() => {
      const handleOutside = (e: MouseEvent) => {
        if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
          setOpen(false);
          setActiveFlyout(null);
        }
      };
      const handleKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setOpen(false);
          setActiveFlyout(null);
        }
      };
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('keydown', handleKey);
      return () => {
        document.removeEventListener('mousedown', handleOutside);
        document.removeEventListener('keydown', handleKey);
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
      };
    }, []);

    return (
      <div
        key={`dd-${item.id || idx}`}
        ref={dropdownRef}
        className="relative"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-haspopup="true"
          className="flex items-center gap-1 text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors py-1 cursor-pointer focus:outline-none focus:text-rotary-blue"
        >
          <span>{item.label}</span>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${open ? 'rotate-180 text-rotary-blue' : 'text-gray-400'}`} />
        </button>

        {open && (
          <div
            role="menu"
            aria-orientation="vertical"
            className="absolute top-full left-0 mt-2 min-w-[240px] max-w-[340px] bg-white rounded-2xl shadow-xl border border-gray-100 py-2.5 z-50 animate-in fade-in slide-in-from-top-1 duration-150"
          >
            {item.children.map((child, cIdx) => {
              const hasSub = child.children && child.children.length > 0;
              const isFlyoutOpen = activeFlyout === child.id;

              if (!hasSub) {
                const target = resolveNavTarget(child);
                return target.isExternal ? (
                  <a
                    key={child.id || cIdx}
                    href={target.href}
                    target={target.target}
                    rel={target.rel}
                    role="menuitem"
                    className="flex items-center justify-between px-4 py-2 text-xs text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors font-medium"
                    onClick={() => setOpen(false)}
                  >
                    <span>{child.label}</span>
                    <ExternalLink className="w-3 h-3 text-gray-400 ml-1.5 flex-shrink-0" />
                  </a>
                ) : (
                  <Link
                    key={child.id || cIdx}
                    to={target.href}
                    role="menuitem"
                    className="flex items-center justify-between px-4 py-2 text-xs text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors font-medium"
                    onClick={() => setOpen(false)}
                  >
                    <span>{child.label}</span>
                  </Link>
                );
              }

              return (
                <div
                  key={child.id || cIdx}
                  className="relative group/sub"
                  onMouseEnter={() => setActiveFlyout(child.id)}
                  onMouseLeave={() => setActiveFlyout(null)}
                >
                  <button
                    type="button"
                    onClick={() => setActiveFlyout(isFlyoutOpen ? null : child.id)}
                    className="w-full flex items-center justify-between px-4 py-2 text-xs text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors font-medium text-left"
                  >
                    <span>{child.label}</span>
                    <ChevronRight className="w-3.5 h-3.5 text-gray-400 ml-auto" />
                  </button>

                  {isFlyoutOpen && (
                    <div
                      role="menu"
                      className="absolute left-full top-0 ml-1 min-w-[220px] max-w-[320px] bg-white rounded-2xl shadow-xl border border-gray-100 py-2.5 z-50 animate-in fade-in slide-in-from-left-1 duration-150"
                    >
                      {child.children.map((grandChild, gcIdx) => {
                        const target = resolveNavTarget(grandChild);
                        return target.isExternal ? (
                          <a
                            key={grandChild.id || gcIdx}
                            href={target.href}
                            target={target.target}
                            rel={target.rel}
                            role="menuitem"
                            className="flex items-center justify-between px-4 py-2 text-xs text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors font-medium"
                            onClick={() => { setOpen(false); setActiveFlyout(null); }}
                          >
                            <span>{grandChild.label}</span>
                            <ExternalLink className="w-3 h-3 text-gray-400 ml-1.5 flex-shrink-0" />
                          </a>
                        ) : (
                          <Link
                            key={grandChild.id || gcIdx}
                            to={target.href}
                            role="menuitem"
                            className="flex items-center justify-between px-4 py-2 text-xs text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors font-medium"
                            onClick={() => { setOpen(false); setActiveFlyout(null); }}
                          >
                            <span>{grandChild.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // Subcomponente de acordeón multinivel para móvil (interacción 100% táctil)
  const MobileNavAccordion: React.FC<{ item: NavTreeItem; idx: number; onNavigate: () => void }> = ({ item, idx, onNavigate }) => {
    const [open, setOpen] = useState(false);
    const [expandedChildIds, setExpandedChildIds] = useState<Record<string, boolean>>({});

    return (
      <div key={`macc-${item.id || idx}`} className="space-y-1">
        <div className="flex items-center justify-between">
          {item.href && item.href !== '#' && item.href !== '/' ? (() => {
            const target = resolveNavTarget(item);
            return target.isExternal ? (
              <a
                href={target.href}
                target={target.target}
                rel={target.rel}
                className="text-gray-700 hover:text-rotary-blue font-medium py-1.5 flex-1 flex items-center justify-between pr-2"
                onClick={onNavigate}
              >
                <span>{item.label}</span>
                <ExternalLink className="w-3.5 h-3.5 text-gray-400" />
              </a>
            ) : (
              <Link
                to={target.href}
                className="text-gray-700 hover:text-rotary-blue font-medium py-1.5 flex-1"
                onClick={onNavigate}
              >
                {item.label}
              </Link>
            );
          })() : (
            <button
              type="button"
              onClick={() => setOpen(!open)}
              className="text-gray-700 hover:text-rotary-blue font-medium py-1.5 flex-1 text-left"
            >
              {item.label}
            </button>
          )}

          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="p-1.5 text-gray-400 hover:text-rotary-blue transition-colors"
            aria-expanded={open}
            aria-label={`Desplegar submenú de ${item.label}`}
          >
            <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${open ? 'rotate-180 text-rotary-blue' : ''}`} />
          </button>
        </div>

        {open && (
          <div className="pl-4 border-l-2 border-gray-200 space-y-2 py-1 animate-in fade-in duration-150">
            {item.children.map((child, cIdx) => {
              const hasSub = child.children && child.children.length > 0;
              const isChildOpen = !!expandedChildIds[child.id];

              if (!hasSub) {
                const target = resolveNavTarget(child);
                return target.isExternal ? (
                  <a
                    key={child.id || cIdx}
                    href={target.href}
                    target={target.target}
                    rel={target.rel}
                    className="flex items-center justify-between text-gray-600 text-sm py-1 hover:text-rotary-blue"
                    onClick={onNavigate}
                  >
                    <span>{child.label}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-gray-400" />
                  </a>
                ) : (
                  <Link
                    key={child.id || cIdx}
                    to={target.href}
                    className="block text-gray-600 text-sm py-1 hover:text-rotary-blue"
                    onClick={onNavigate}
                  >
                    {child.label}
                  </Link>
                );
              }

              return (
                <div key={child.id || cIdx} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-500 uppercase font-semibold">{child.label}</span>
                    <button
                      type="button"
                      onClick={() => setExpandedChildIds(p => ({ ...p, [child.id]: !p[child.id] }))}
                      className="p-1 text-gray-400"
                    >
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isChildOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                  {isChildOpen && (
                    <div className="pl-3 border-l-2 border-indigo-200 space-y-1 py-1">
                      {child.children.map((grandChild, gcIdx) => {
                        const target = resolveNavTarget(grandChild);
                        return target.isExternal ? (
                          <a
                            key={grandChild.id || gcIdx}
                            href={target.href}
                            target={target.target}
                            rel={target.rel}
                            className="flex items-center justify-between text-gray-600 text-xs py-1 hover:text-rotary-blue"
                            onClick={onNavigate}
                          >
                            <span>{grandChild.label}</span>
                            <ExternalLink className="w-3 text-gray-400" />
                          </a>
                        ) : (
                          <Link
                            key={grandChild.id || gcIdx}
                            to={target.href}
                            className="block text-gray-600 text-xs py-1 hover:text-rotary-blue"
                            onClick={onNavigate}
                          >
                            {grandChild.label}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // La barra es `sticky`, así que esto tiene que dar lo MISMO que
  // `ExpirationBanner`: con dos condiciones escritas por separado, el menú se
  // monta encima del aviso y no lo nota nadie.
  const showBannerOffset = showsExpirationBanner(club) && bannerVisible;

  return (
    <>
    {/* Barra superior estilo Rotary.org: enlaces externos + selector de idioma */}
    <div className="bg-rotary-topbar text-white relative z-[60]" data-no-translate>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-end gap-6 sm:gap-8 py-4 text-sm">
          <a
            href="https://www.endpolio.org"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:flex items-center gap-1.5 font-bold text-white hover:text-white/80 transition-colors"
          >
            Endpolio.org <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href="https://my.rotary.org"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:flex items-center gap-1.5 font-bold text-white hover:text-white/80 transition-colors"
          >
            My Rotary <ExternalLink className="w-3.5 h-3.5" />
          </a>

          {/* Selector de idioma */}
          <div className="relative" ref={languageRef}>
            <button
              onClick={() => setLanguageOpen(!languageOpen)}
              className="flex items-center gap-1.5 font-bold text-white hover:text-white/80 transition-colors"
            >
              <Globe className="w-4 h-4" />
              <span>{currentLanguage.name}</span>
              <ChevronDown className={`w-4 h-4 transition-transform ${languageOpen ? 'rotate-180' : ''}`} />
            </button>

            {languageOpen && (
              <div className="absolute top-full right-0 mt-2 w-48 bg-white rounded-lg shadow-lg border border-gray-100 py-2 z-[70]">
                {languageList.map((l) => (
                  <button
                    key={l.code}
                    onClick={() => { setLang(l.code); setLanguageOpen(false); }}
                    className={`w-full flex items-center gap-3 px-4 py-1.5 text-sm hover:bg-sky-50 transition-colors ${currentLanguage.code === l.code ? 'text-rotary-blue font-medium' : 'text-gray-700'}`}
                  >
                    <div className="w-5 h-3.5 overflow-hidden rounded-sm flex-shrink-0 shadow-sm border border-black/5">
                      <img
                        src={`https://flagcdn.com/w40/${l.flag}.png`}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <span>{l.name}</span>
                    {currentLanguage.code === l.code && (
                      <span className="ml-auto w-2 h-2 bg-rotary-blue rounded-full"></span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>

    <nav className={`bg-white shadow-sm sticky ${showBannerOffset ? 'top-11' : 'top-0'} z-50 transition-all duration-300`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between min-h-[4rem] py-2 cursor-default">
          {/* Logo */}
          <Link to="/" className="flex items-center gap-3">
            {headerLogo ? (
              <div className="relative flex items-center" style={{ width: `${club.logoHeaderSize ?? 200}px`, maxWidth: '100%' }}>
                <img src={headerLogo} alt={club.name} className="w-full h-auto max-h-[100px] object-contain object-left" />
              </div>
            ) : (
              <>
                <div className="w-10 h-10">
                  <svg viewBox="0 0 100 100" className="w-full h-full">
                    <circle cx="50" cy="50" r="45" fill="none" stroke="hsl(210 100% 25%)" strokeWidth="3" />
                    <circle cx="50" cy="50" r="15" fill="hsl(210 100% 25%)" />
                    <path d="M50 5 L50 35 M50 65 L50 95 M5 50 L35 50 M65 50 L95 50" stroke="hsl(210 100% 25%)" strokeWidth="3" />
                    <path d="M22 22 L43 43 M57 57 L78 78 M78 22 L57 43 M43 57 L22 78" stroke="#F5A623" strokeWidth="3" />
                  </svg>
                </div>
                <div className="flex flex-col">
                  <span className="text-rotary-blue font-bold text-sm leading-tight">Rotary Club</span>
                  <span className="text-rotary-blue text-xs leading-tight">{club.name.replace(/^Rotary Club\s+/i, '')}</span>
                </div>
              </>
            )}
          </Link>

          {/* Desktop Navigation */}
          <div className="hidden md:flex items-center space-x-6">
            {useOrderedNav && (
              <>
                {navTree.map((item, idx) =>
                  item.children && item.children.length > 0
                    ? <DesktopNavDropdown key={item.id || idx} item={item} idx={idx} />
                    : item.kind === 'custom'
                    ? renderCustomDesktop(item, idx)
                    : renderFixedDesktop(item.key || '')
                )}
                {club.storeActive && <Link to="/tienda" className="text-rotary-blue font-bold text-sm tracking-wide bg-rotary-blue/5 px-4 py-1.5 rounded-full hover:bg-rotary-blue/10 transition-colors">Tienda</Link>}
              </>
            )}
            {!useOrderedNav && (<>
            {showNav('inicio') && <Link to="/" className="text-rotary-blue font-medium text-sm hover:text-rotary-gold transition-colors"><T>Inicio</T></Link>}

            {((club as any)?.type === 'association' || (club as any)?.type === 'Programa de Intercambio' || isRyeSite) ? (
              <>
                <Link to="/quienes-somos" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Sobre Rotary</T></Link>
                <Link to="/intercambio-jovenes" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Intercambios</T></Link>
                <Link to="/rotex" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Rotex</T></Link>
                <Link to="/eventos" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Eventos</T></Link>
                <Link to="/blog" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Noticias</T></Link>
              </>
            ) : (
              <>
                {/* Sobre Nosotros Dropdown */}
                {showNav('sobreNosotros') && hasAboutItems && (
                <div className="relative" ref={sobreNosotrosRef}>
                  <button
                    onClick={() => setSobreNosotrosOpen(!sobreNosotrosOpen)}
                    className="flex items-center text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"
                  >
                    <T>Sobre Nosotros</T> <ChevronDown className={`w-4 h-4 ml-1 transition-transform ${sobreNosotrosOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {sobreNosotrosOpen && (
                    <div className="absolute top-full left-0 mt-2 w-64 bg-white rounded-lg shadow-lg border border-gray-100 py-2 z-50">
                      {sobreNosotrosItems.map((item, index) => (
                        <Link
                          key={index}
                          to={item.href}
                          className="flex items-center justify-between px-4 py-2 text-sm text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors"
                          onClick={() => setSobreNosotrosOpen(false)}
                        >
                          {item.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
                )}

                {showNav('proyectos') && <Link to="/proyectos" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Proyectos</T></Link>}
                {/* Programas (v4.1280): sólo si este sitio muestra alguno (vinculación del distrito o activación del club). */}
                {(club.programsNav?.count || 0) > 0 ? (
                  <Link to={club.programsNav?.single ? `/programas/${club.programsNav.single.slug}` : '/programas'} className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Programas</T></Link>
                ) : null}
                {showNav('noticias') && <Link to="/blog" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Noticias</T></Link>}

                {(showNav('eventos') && (isEventSite || (club.eventsCount && club.eventsCount > 0))) ? (
                  <Link to="/eventos" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Eventos</T></Link>
                ) : null}

                {club.storeActive ? (
                  <Link to="/tienda" className="text-rotary-blue font-bold text-sm tracking-wide bg-rotary-blue/5 px-4 py-1.5 rounded-full hover:bg-rotary-blue/10 transition-colors">Tienda</Link>
                ) : null}
              </>
            )}


            {showNav('contacto') && <Link to="/contacto" className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors"><T>Contacto</T></Link>}

            {/* Ítems adicionales del menú (Evento/Convención) */}
            {extraNav.map((it, i) => {
              const target = resolveNavTarget(it);
              return target.isExternal ? (
                <a key={`x-${i}`} href={target.href} target={target.target} rel={target.rel} className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors flex items-center gap-1">
                  <span>{it.label}</span>
                  {target.target === '_blank' && <ExternalLink className="w-3 h-3 text-gray-400 opacity-70" />}
                </a>
              ) : (
                <Link key={`x-${i}`} to={target.href} className="text-gray-600 font-medium text-sm hover:text-rotary-blue transition-colors">{it.label}</Link>
              );
            })}
            </>)}
          </div>

          {/* Right Side Icons */}
          <div className="flex items-center space-x-4">
            {/* CTAs del header (configurables por sitio): default Contribuye + Únete a un club */}
            {visibleHeaderCtas.map(withLanguageAwareRegistration).map((cta, i) => {
              const cls = `hidden lg:inline-flex ${CTA_SHAPE} ${cta.cls}`;
              const content = cta.isCustomLabel ? cta.label : <T>{cta.label}</T>;
              // Un enlace al PROPIO sitio se navega en la misma pestaña,
              // aunque esté configurado con la dirección completa.
              const target = ctaTarget(cta.url);
              return target.external
                ? <a key={i} href={target.to} target="_blank" rel="noopener noreferrer" className={cls}>{content}</a>
                : <Link key={i} to={target.to} className={cls}>{content}</Link>;
            })}

            <button
              onClick={() => setSearchOpen(true)}
              className="text-gray-600 hover:text-rotary-blue transition-colors"
            >
              <Search className="w-[18px] h-[18px]" strokeWidth={2} />
            </button>
            {club.storeActive && (
              <button
                onClick={() => setCartOpen(true)}
                className="text-gray-600 hover:text-rotary-blue transition-colors relative"
              >
                <ShoppingCart className="w-[18px] h-[18px]" strokeWidth={2} />
                {itemCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 bg-rose-500 text-white text-[10px] font-black w-4 h-4 rounded-full flex items-center justify-center shadow-sm">
                    {itemCount}
                  </span>
                )}
              </button>
            )}
            {signedIn ? (
              <div
                className="relative"
                onMouseEnter={() => setUserMenuOpen(true)}
                onMouseLeave={() => setUserMenuOpen(false)}
              >
                {/* Avatar Button */}
                <button className="flex items-center justify-center w-8 h-8 rounded-full bg-rotary-blue text-white font-bold text-xs shadow-sm hover:bg-rotary-blue/90 transition-all ring-2 ring-white hover:ring-rotary-gold" title={avatarEmail ? `Conectado como ${avatarEmail}` : 'Perfil'}>
                  {initialsOf({ name: avatarName, email: avatarEmail })}
                </button>

                {/* Dropdown */}
                {userMenuOpen && (
                  <div className="absolute right-0 top-full pt-2 w-56 z-50">
                    <div className="bg-white rounded-xl shadow-xl border border-gray-100 overflow-hidden">
                      {/* User info header */}
                      <div className="px-4 py-3 bg-gray-50 border-b border-gray-100">
                        <p className="text-xs font-bold text-gray-800 truncate">{avatarName || 'Usuario'}</p>
                        <p className="text-[11px] text-gray-400 truncate">{avatarEmail}</p>
                        {avatarOrg && <p className="text-[11px] text-gray-400 truncate">{avatarOrg}</p>}
                        {avatarRole && (
                          <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-rotary-blue">{avatarRole}</p>
                        )}
                      </div>
                      {/* Actions */}
                      <div className="py-1">
{/* Quien postuló un proyecto entra primero a formularlo. Si además
                            administra el sitio, conserva debajo su panel de control;
                            si sólo es postulante, ese acceso no aparece. */}
                        {hasProjectPanel && (
                          <Link
                            to={PROJECT_FAIR_PORTAL_PATH}
                            className="flex items-center gap-3 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors"
                            onClick={() => setUserMenuOpen(false)}
                          >
                            <span className="w-2 h-2 rounded-full bg-sky-400 flex-shrink-0"></span>
                            Mi Proyecto
                          </Link>
                        )}
                        {/* La misma persona puede llevar los dos roles: gestiona
                            su proyecto y además asiste al evento. */}
                        {attendeeSession && (
                          <Link
                            to={attendeeSession.path}
                            className="flex items-center gap-3 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors"
                            onClick={() => setUserMenuOpen(false)}
                          >
                            <span className="w-2 h-2 rounded-full bg-amber-400 flex-shrink-0"></span>
                            {attendeeSession.menu}
                          </Link>
                        )}
                        {canManageSite && (
                          <Link
                            to="/admin/dashboard"
                            className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 hover:bg-sky-50 hover:text-rotary-blue transition-colors"
                            onClick={() => setUserMenuOpen(false)}
                          >
                            <span className="w-2 h-2 rounded-full bg-green-400 flex-shrink-0"></span>
                            Panel de Control
                          </Link>
                        )}
                        <button
                          onClick={signOut}
                          className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-500 hover:bg-red-50 transition-colors"
                        >
                          <span className="w-2 h-2 rounded-full bg-red-400 flex-shrink-0"></span>
                          Cerrar Sesión
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                onClick={() => setLoginModalOpen(true)}
                /* `sm` y no `lg` como los CTA: entre md y lg el menú móvil ya no
                   se muestra (`md:hidden`), así que esconderlo hasta lg dejaría
                   esa franja sin ninguna forma de iniciar sesión.
                   El contorno va con `ring-inset` y no con `border`: un borde
                   sumaría 2 px al alto y el botón dejaría de alinear con los CTA. */
                className={`hidden sm:inline-flex ${CTA_SHAPE} bg-white text-rotary-blue ring-1 ring-inset ring-rotary-blue/25 hover:bg-rotary-blue hover:text-white hover:ring-rotary-blue`}
              >
                <LogIn className="w-4 h-4" />
                <T>Iniciar sesión</T>
              </button>
            )}

            {/* Mobile Menu Button */}
            <button
              className="md:hidden text-gray-600"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden py-4 border-t">
            <div className="flex flex-col space-y-3 font-medium">
              {useOrderedNav && (
                <>
                  {navTree.map((item, idx) =>
                    item.children && item.children.length > 0
                      ? <MobileNavAccordion key={item.id || idx} item={item} idx={idx} onNavigate={() => setMobileMenuOpen(false)} />
                      : item.kind === 'custom'
                      ? renderCustomMobile(item, idx)
                      : renderFixedMobile(item.key || '')
                  )}
                  {club.storeActive && <Link to="/tienda" className="text-rotary-blue font-bold" onClick={() => setMobileMenuOpen(false)}>Tienda</Link>}
                </>
              )}
              {!useOrderedNav && (<>
              {showNav('inicio') && <Link to="/" className="text-rotary-blue" onClick={() => setMobileMenuOpen(false)}>Inicio</Link>}

              {((club as any)?.type === 'association' || (club as any)?.type === 'Programa de Intercambio' || isRyeSite) ? (
                <>
                  <Link to="/quienes-somos" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Sobre Rotary</Link>
                  <Link to="/intercambio-jovenes" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Intercambios</Link>
                  <Link to="/rotex" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Rotex</Link>
                  <Link to="/eventos" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Eventos</Link>
                  <Link to="/blog" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Noticias</Link>
                </>
              ) : (
                <>
                  {/* Sobre Nosotros en móvil */}
                  {showNav('sobreNosotros') && hasAboutItems && (
                  <div className="pl-4 border-l-2 border-gray-200 space-y-2">
                    <p className="text-xs text-gray-400 uppercase font-semibold">Sobre Nosotros</p>
                    {sobreNosotrosItems.map((item, index) => (
                      <Link
                        key={index}
                        to={item.href}
                        className="block text-gray-600 text-sm"
                        onClick={() => setMobileMenuOpen(false)}
                      >
                        {item.label}
                      </Link>
                    ))}
                  </div>
                  )}

                  {showNav('proyectos') && <Link to="/proyectos" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Proyectos</Link>}
                  {(club.programsNav?.count || 0) > 0 ? (
                    <Link to={club.programsNav?.single ? `/programas/${club.programsNav.single.slug}` : '/programas'} className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Programas</Link>
                  ) : null}
                  {showNav('noticias') && <Link to="/blog" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Noticias</Link>}

                  {(showNav('eventos') && (isEventSite || (club.eventsCount && club.eventsCount > 0))) ? (
                    <Link to="/eventos" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Eventos</Link>
                  ) : null}

                  {club.storeActive ? (
                    <Link to="/tienda" className="text-rotary-blue font-bold" onClick={() => setMobileMenuOpen(false)}>Tienda</Link>
                  ) : null}
                </>
              )}

              {showNav('contacto') && <Link to="/contacto" className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>Contacto</Link>}

              {/* Ítems adicionales del menú (Evento/Convención) */}
              {extraNav.map((it, i) => {
                const target = resolveNavTarget(it);
                return target.isExternal ? (
                  <a key={`xm-${i}`} href={target.href} target={target.target} rel={target.rel} className="text-gray-600 flex items-center justify-between" onClick={() => setMobileMenuOpen(false)}>
                    <span>{it.label}</span>
                    {target.target === '_blank' && <ExternalLink className="w-3.5 h-3.5 text-gray-400" />}
                  </a>
                ) : (
                  <Link key={`xm-${i}`} to={target.href} className="text-gray-600" onClick={() => setMobileMenuOpen(false)}>{it.label}</Link>
                );
              })}
              </>)}

              {/* CTAs del header en móvil (configurables por sitio) */}
              <div className="flex flex-col gap-2 pt-2">
                {visibleHeaderCtas.map(withLanguageAwareRegistration).map((cta, i) => {
                  const cls = `inline-flex items-center justify-center font-bold text-sm px-5 py-2.5 rounded-full transition-colors ${cta.cls}`;
                  const content = cta.isCustomLabel ? cta.label : <T>{cta.label}</T>;
                  const close = () => setMobileMenuOpen(false);
                  const target = ctaTarget(cta.url);
                  return target.external
                    ? <a key={i} href={target.to} target="_blank" rel="noopener noreferrer" onClick={close} className={cls}>{content}</a>
                    : <Link key={i} to={target.to} onClick={close} className={cls}>{content}</Link>;
                })}
              </div>

              {signedIn ? (
                <>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 truncate">{avatarEmail}</p>
                  {hasProjectPanel && (
                    <Link to={PROJECT_FAIR_PORTAL_PATH} className="font-semibold text-rotary-blue" onClick={() => setMobileMenuOpen(false)}>Mi Proyecto</Link>
                  )}
                  {attendeeSession && (
                    <Link to={attendeeSession.path} className="font-semibold text-rotary-blue" onClick={() => setMobileMenuOpen(false)}>{attendeeSession.menu}</Link>
                  )}
                  {canManageSite && (
                    <Link to="/admin/dashboard" className="text-rotary-blue" onClick={() => setMobileMenuOpen(false)}>Panel</Link>
                  )}
                  <button onClick={signOut} className="text-left text-red-500">Cerrar sesión</button>
                </>
              ) : (
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setLoginModalOpen(true);
                  }}
                  className="flex items-center gap-2 text-rotary-blue text-left"
                >
                  <LogIn className="w-4.5 h-4.5" /> <T>Iniciar sesión</T>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Login Modal */}
      {loginModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in duration-300">
            <div className="p-8">
              <div className="flex justify-between items-center mb-2">
                <h2 className="text-2xl font-bold text-rotary-blue">
                  {loginMode === 'login' ? 'Iniciar Sesión' : 'Recupera tu acceso'}
                </h2>
                <button onClick={closeLoginModal} className="text-gray-400 hover:text-gray-600">
                  <X className="w-6 h-6" />
                </button>
              </div>

              {/* Un solo acceso para las dos identidades del sitio: quien
                  ingresa no tiene por qué saber cuál le corresponde. */}
              <p className="mb-6 text-sm text-gray-500">
                {loginMode === 'login'
                  ? 'Este es el acceso a todo el sitio. Ingresa con el correo y la contraseña que creaste al registrarte y te llevamos a tu espacio.'
                  : 'Introduce el correo electrónico asociado a tu cuenta. Te enviaremos un enlace seguro para establecer una nueva contraseña.'}
              </p>

              {loginNotice && (
                <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">{loginNotice}</p>
              )}
              {loginOk && (
                <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">{loginOk}</p>
              )}

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                  <input
                    id="login-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue focus:border-transparent outline-none transition-all"
                    placeholder="tucorreo@club.org"
                  />
                </div>
                {loginMode === 'login' && (
                  <div>
                    <label htmlFor="login-password" className="block text-sm font-medium text-gray-700 mb-1">Contraseña</label>
                    <input
                      id="login-password"
                      name="password"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-rotary-blue focus:border-transparent outline-none transition-all"
                      placeholder="••••••••"
                    />
                  </div>
                )}

                {loginMode === 'login' && (
                  <label htmlFor="login-remember" className="flex cursor-pointer items-center gap-2 pt-1 text-sm text-gray-600">
                    <input
                      id="login-remember"
                      name="remember"
                      type="checkbox"
                      checked={remember}
                      onChange={(e) => setRemember(e.target.checked)}
                      className="h-4 w-4 cursor-pointer rounded border-gray-300 text-rotary-blue focus:ring-rotary-blue"
                    />
                    Mantener la sesión iniciada en este dispositivo
                  </label>
                )}

                {error && <p className="text-red-500 text-sm">{error}</p>}

                <button
                  type="submit"
                  disabled={loading || (loginMode === 'forgot' && resendIn > 0)}
                  className="w-full disabled:opacity-60 bg-rotary-blue hover:bg-rotary-blue/90 text-white font-bold py-3 rounded-lg transition-all flex items-center justify-center gap-2 mt-6"
                >
                  {loading
                    ? (loginMode === 'login' ? 'Ingresando...' : 'Enviando...')
                    : loginMode === 'login'
                      ? <>Iniciar sesión <LogIn className="w-5 h-5" /></>
                      : recoverySent
                        ? (resendIn > 0 ? `Reenviar enlace en ${resendIn} s` : 'Reenviar enlace')
                        : 'Enviar enlace de recuperación'}
                </button>

                <div className="text-center text-[13px]">
                  {loginMode === 'login' ? (
                    <button type="button" onClick={() => { setLoginMode('forgot'); setError(''); setLoginOk(''); setRecoverySent(false); }}
                      className="font-semibold text-gray-500 hover:text-gray-800">
                      Olvidé mi contraseña
                    </button>
                  ) : (
<span className="flex flex-col items-center gap-2">
                    <button type="button" onClick={() => { setLoginMode('login'); setError(''); setLoginOk(''); setLoginNotice(''); setRecoverySent(false); }}
                      className="font-semibold text-gray-500 hover:text-gray-800">
                      Volver a iniciar sesión
                    </button>
                    <a href="/contacto" onClick={closeLoginModal} className="text-gray-400 hover:text-gray-700 underline">
                      ¿No recibes el correo? Contacta a soporte
                    </a>
                    </span>
                  )}
                </div>

                {GOOGLE_LOGIN_ENABLED && loginMode === 'login' && (
                <>
                <div className="relative my-8">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-gray-100"></div>
                  </div>
                  <div className="relative flex justify-center text-sm">
                    <span className="px-2 bg-white text-gray-400 font-medium italic">O continúa con</span>
                  </div>
                </div>

                <button
                  type="button"
                  className="w-full flex items-center justify-center gap-3 px-4 py-2.5 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors font-medium text-gray-700"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                  </svg>
                  Google
                </button>
                </>
                )}
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Search Overlay */}
      {searchOpen && (
        <div className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-sm flex items-start justify-center pt-[10vh]" onClick={() => setSearchOpen(false)}>
          <div
            className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Search Input */}
            <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100">
              <Search className="w-5 h-5 text-gray-400 flex-shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Buscar noticias, proyectos, eventos..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setSearchOpen(false); }}
                className="flex-1 text-lg outline-none placeholder-gray-300"
                autoFocus
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery('')} className="text-gray-400 hover:text-gray-600">
                  <X className="w-4 h-4" />
                </button>
              )}
              <kbd className="hidden sm:inline-block text-[10px] text-gray-300 border border-gray-200 rounded px-1.5 py-0.5 font-mono">ESC</kbd>
            </div>

            {/* Results */}
            <div className="max-h-[60vh] overflow-y-auto">
              {searchLoading && (
                <div className="flex items-center justify-center py-8">
                  <div className="w-5 h-5 border-2 border-gray-200 border-t-rotary-blue rounded-full animate-spin" />
                </div>
              )}

              {!searchLoading && searchQuery.trim().length >= 2 && (
                <>
                  {searchResults.posts.length === 0 && searchResults.projects.length === 0 && searchResults.events.length === 0 ? (
                    <div className="py-12 text-center">
                      <Search className="w-10 h-10 text-gray-200 mx-auto mb-3" />
                      <p className="text-gray-400">No se encontraron resultados para "<strong>{searchQuery}</strong>"</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-50">
                      {/* Posts */}
                      {searchResults.posts.length > 0 && (
                        <div className="px-5 py-3">
                          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">Noticias</p>
                          {searchResults.posts.map((post: any) => (
                            <Link
                              key={post.id}
                              to={`/noticias/${post.id}`}
                              onClick={() => setSearchOpen(false)}
                              className="flex items-center gap-3 py-2.5 px-3 -mx-3 rounded-lg hover:bg-gray-50 transition-colors"
                            >
                              {post.coverImage && (
                                <img src={post.coverImage} alt="" className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
                              )}
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-gray-800 truncate">{post.title}</p>
                                {post.excerpt && <p className="text-xs text-gray-400 truncate">{post.excerpt}</p>}
                              </div>
                            </Link>
                          ))}
                        </div>
                      )}
                      {/* Projects */}
                      {searchResults.projects.length > 0 && (
                        <div className="px-5 py-3">
                          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">Proyectos</p>
                          {searchResults.projects.map((proj: any) => (
                            <Link
                              key={proj.id}
                              to={`/proyectos/${proj.slug || proj.id}`}
                              onClick={() => setSearchOpen(false)}
                              className="flex items-center gap-3 py-2.5 px-3 -mx-3 rounded-lg hover:bg-gray-50 transition-colors"
                            >
                              {proj.coverImage && (
                                <img src={proj.coverImage} alt="" className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
                              )}
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-gray-800 truncate">{proj.title}</p>
                                {proj.description && <p className="text-xs text-gray-400 truncate">{proj.description}</p>}
                              </div>
                            </Link>
                          ))}
                        </div>
                      )}
                      {/* Events */}
                      {searchResults.events.length > 0 && (
                        <div className="px-5 py-3">
                          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">Eventos</p>
                          {searchResults.events.map((ev: any) => (
                            <Link
                              key={ev.id}
                              to={`/calendario`}
                              onClick={() => setSearchOpen(false)}
                              className="flex items-center gap-3 py-2.5 px-3 -mx-3 rounded-lg hover:bg-gray-50 transition-colors"
                            >
                              <div className="w-10 h-10 rounded-lg bg-rotary-blue/10 flex items-center justify-center flex-shrink-0">
                                <span className="text-xs font-bold text-rotary-blue">
                                  {ev.startDate ? new Date(ev.startDate).getDate() : '?'}
                                </span>
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-gray-800 truncate">{ev.title}</p>
                                {ev.location && <p className="text-xs text-gray-400 truncate">{ev.location}</p>}
                              </div>
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {!searchLoading && searchQuery.trim().length < 2 && (
                <div className="py-10 text-center">
                  <Search className="w-8 h-8 text-gray-200 mx-auto mb-2" />
                  <p className="text-sm text-gray-300">Escribe al menos 2 caracteres para buscar</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <CartDrawer />
    </nav>
    </>
  );
};

export default Navbar;
