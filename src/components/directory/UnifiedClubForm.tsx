import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  CheckCircle2, ArrowLeft, ArrowRight, Save, Plus, Trash2,
  Heart, Check, Loader2, Info, Building2
} from 'lucide-react';
import { toast } from 'sonner';
import { PublicStepNav, PublicFormCard } from '../common/PublicInstitutionalComponents';
import { flagEmoji } from '../../lib/countryPhones';
// v4.1306 — Un solo componente de carga (logo, portada, galería) con
// confirmación del servidor, progreso, reintento y persistencia en el borrador.
import { ClubMediaUploader, ClubGalleryUploader } from './ClubMediaUploader';
import type { ClubMediaAuth } from '../../lib/clubMediaUpload';
import { stripSecrets } from '../../lib/clubMediaSpec';
import { leerJson } from '../../lib/leerJson';
// v4.1438 — Sección C: la cuenta de Club Platform dentro del formulario.
import { ClubAccountSection, type AccountIdentity } from './ClubAccountSection';
import { TOKEN_KEY } from '../../lib/siteSession';
import { positionLabel, positionsFor, MI_CLUB_PATH, type SelfServicePublicConfig } from '../../lib/clubRepresentationSpec';

const API = import.meta.env.VITE_API_URL || '/api';

/** La sesión de participante, si la hay: el borrador y el envío quedan en esa cuenta. */
const accountHeaders = (): Record<string, string> => {
  try {
    const t = localStorage.getItem(TOKEN_KEY.attendee);
    return t ? { Authorization: `Bearer ${t}` } : {};
  } catch { return {}; }
};

const PASOS = [
  { id: 'identificacion', label: 'Identificación y Contacto', shortLabel: 'Identificación' },
  { id: 'identidad', label: 'Identidad Institucional', shortLabel: 'Identidad' },
  { id: 'liderazgo', label: 'Liderazgo y Membresía', shortLabel: 'Liderazgo' },
  { id: 'proyectos', label: 'Proyectos y Actividades', shortLabel: 'Proyectos' },
  { id: 'multimedia', label: 'Galería Multimedia', shortLabel: 'Multimedia' },
  { id: 'revision', label: 'Revisión y Envío', shortLabel: 'Revisión' }
];

const AREAS_DE_INTERES = [
  'Paz y prevención de conflictos',
  'Prevención y tratamiento de enfermedades',
  'Agua, saneamiento e higiene',
  'Salud materno-infantil',
  'Educación básica e alfabetización',
  'Desarrollo económico de la comunidad',
  'Medioambiente',
  'Juventud y Nuevas Generaciones'
];

interface BoardMember {
  id: string;
  name: string;
  role: string;
  email?: string;
  phone?: string;
  photoUrl?: string;
}

interface ProjectItem {
  id: string;
  title: string;
  description: string;
  impact?: string;
  year?: string;
  linkUrl?: string;
}

export interface ClubFormData {
  // Paso 1: Identificación y Contacto
  districtNumber: number;
  organizationType: 'rotary' | 'rotaract' | 'interact';
  submissionType: 'create' | 'update';
  profileId?: string;
  officialName: string;
  shortName: string;
  city: string;
  state: string;

  // Club Rotario Patrocinador (Rotaract e Interact)
  sponsorClubId?: string;
  sponsorClubName?: string;
  sponsorClubOther?: string;

  // Contacto y Reuniones (Integrados en Paso 1)
  meetingAddress: string;
  meetingSchedule: string;
  contactEmail: string;
  contactPhone: string;
  contactCountryCode: string;
  websiteUrl: string;
  socialMedia: {
    facebook?: string;
    instagram?: string;
    linkedin?: string;
    youtube?: string;
    tiktok?: string;
  };

  // Paso 2: Identidad Institucional
  foundationYear: string;
  motto: string;
  description: string;
  history: string;
  mission: string;
  vision: string;
  serviceAreas: string[];
  logoUrl: string;
  coverImageUrl: string;

  // Paso 3: Liderazgo y Membresía
  currentPresident: string;
  rotaryPeriod: string;
  boardMembers: BoardMember[];
  memberCount: string;
  youthPrograms: string;
  joinInfo: string;

  // Paso 4: Proyectos y Actividades
  featuredProjects: ProjectItem[];

  // Paso 5: Galería Multimedia
  gallery: Array<{ url: string; caption?: string; isMain?: boolean }>;
  videoLinks: string[];

  // Paso 6: Revisión y Envío
  applicantName: string;
  applicantEmail: string;
  applicantPhone: string;
  applicantRole: string;
  dataConsent: boolean;
  draftToken?: string;
  // v4.1438 — cargo de quien tiene la cuenta (Sección C). No es una credencial.
  accountPosition?: string;
  accountPositionOther?: string;
  password?: string;
  confirmPassword?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
}

const INITIAL_FORM: ClubFormData = {
  districtNumber: 4281,
  organizationType: 'rotary',
  submissionType: 'update',
  officialName: '',
  shortName: '',
  city: '',
  state: '',
  sponsorClubId: '',
  sponsorClubName: '',
  sponsorClubOther: '',
  meetingAddress: '',
  meetingSchedule: '',
  contactEmail: '',
  contactPhone: '',
  contactCountryCode: 'CO',
  websiteUrl: '',
  socialMedia: {},
  foundationYear: '',
  motto: '',
  description: '',
  history: '',
  mission: '',
  vision: '',
  serviceAreas: [],
  logoUrl: '',
  coverImageUrl: '',
  currentPresident: '',
  rotaryPeriod: '2026–2027',
  boardMembers: [],
  memberCount: '',
  youthPrograms: '',
  joinInfo: '',
  featuredProjects: [],
  gallery: [],
  videoLinks: [],
  applicantName: '',
  applicantEmail: '',
  applicantPhone: '',
  applicantRole: '',
  dataConsent: true,
  accountPosition: '',
  accountPositionOther: '',
  password: '',
  confirmPassword: '',
  utmSource: '',
  utmMedium: '',
  utmCampaign: '',
  utmContent: ''
};

export const UnifiedClubForm: React.FC = () => {
  const [params] = useSearchParams();
  const [currentStep, setCurrentStep] = useState(0);
  const [formData, setFormData] = useState<ClubFormData>(INITIAL_FORM);
  const [catalogClubs, setCatalogClubs] = useState<Array<{ name: string; display: string; slug: string }>>([]);
  const [existingProfiles, setExistingProfiles] = useState<any[]>([]);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{ trackingNumber: string; submissionId: string; hasPortalAccess?: boolean; withAccount?: boolean; message?: string } | null>(null);
  // v4.1438 — política de autogestión del distrito (Sección C).
  const [selfService, setSelfService] = useState<SelfServicePublicConfig | null>(null);
  // v4.1306 — Borrador en el servidor: la llave de los archivos subidos.
  // `draftTokenRef` es la verdad inmediata (el estado llega un render tarde);
  // `draftPromiseRef` evita crear dos borradores si dos archivos arrancan a la
  // vez.
  const draftTokenRef = useRef<string | undefined>(undefined);
  const draftPromiseRef = useRef<Promise<string> | null>(null);
  const formRef = useRef<ClubFormData>(INITIAL_FORM);
  formRef.current = formData;
  const stepRef = useRef(0);
  stepRef.current = currentStep;
  const [autosave, setAutosave] = useState<{ state: 'idle' | 'saving' | 'saved' | 'error'; at?: Date }>({ state: 'idle' });

  // Cargar configuración de distrito y catálogo inicial
  useEffect(() => {
    let active = true;
    const fetchConfig = async () => {
      try {
        const res = await fetch(`${API}/district-clubs/config?district=4281`);
        if (!res.ok) throw new Error('Error al cargar catálogo distrital');
        const data = await res.json();
        if (active && data.ok) {
          setCatalogClubs(data.officialCatalog || []);
        }

        // v4.1438 — ¿Este distrito tiene la autogestión habilitada?
        try {
          const ss = await fetch(`${API}/district-clubs/self-service/config?district=4281`);
          const { data: ssData } = await leerJson<any>(ss);
          if (active && ss.ok && ssData?.ok) setSelfService(ssData.config);
        } catch { /* sin la sección C el formulario funciona como siempre */ }

        // Cargar perfiles existentes para verificar si ya existe perfil
        const resPublic = await fetch(`${API}/district-clubs/public?district=4281`);
        if (resPublic.ok) {
          const pubData = await resPublic.json();
          if (active && pubData.ok) {
            setExistingProfiles(pubData.clubs || []);
          }
        }
      } catch (err) {
        console.warn('Config fetch warning:', err);
      } finally {
        if (active) setLoadingConfig(false);
      }
    };
    fetchConfig();
    return () => { active = false; };
  }, []);

  // Lista exclusiva de clubes rotarios para selección de patrocinador (Rotaract / Interact)
  const rotarySponsorList = useMemo(() => {
    const map = new Map<string, { id?: string; name: string; display: string }>();
    catalogClubs.forEach(c => {
      map.set(c.name.toLowerCase(), { name: c.name, display: c.display || `Club Rotario ${c.name}` });
    });
    existingProfiles
      .filter(p => p.organizationType === 'rotary' || !p.organizationType)
      .forEach(p => {
        const key = (p.shortName || p.officialName).toLowerCase();
        if (!map.has(key)) {
          map.set(key, { id: p.id, name: p.shortName || p.officialName, display: p.officialName });
        } else {
          const existing = map.get(key)!;
          if (p.id) existing.id = p.id;
        }
      });
    return Array.from(map.values()).sort((a, b) => a.display.localeCompare(b.display));
  }, [catalogClubs, existingProfiles]);

  // Perfiles existentes del mismo subtipo (Rotaract o Interact) para actualización
  const existingSubtypeProfiles = useMemo(() => {
    if (formData.organizationType === 'rotary') return [];
    return existingProfiles.filter(p => p.organizationType === formData.organizationType);
  }, [existingProfiles, formData.organizationType]);

  // Pre-cargar desde borrador si existe en URL o LocalStorage y capturar UTMs
  useEffect(() => {
    const utmSource = params.get('utm_source') || '';
    const utmMedium = params.get('utm_medium') || '';
    const utmCampaign = params.get('utm_campaign') || '';
    const utmContent = params.get('utm_content') || '';
    if (utmSource || utmCampaign) {
      setFormData(prev => ({
        ...prev,
        utmSource: utmSource || prev.utmSource,
        utmMedium: utmMedium || prev.utmMedium,
        utmCampaign: utmCampaign || prev.utmCampaign,
        utmContent: utmContent || prev.utmContent
      }));
    }

    const draftToken = params.get('draft') || localStorage.getItem('district_club_form_draft_token');
    if (draftToken) {
      fetch(`${API}/district-clubs/draft/${encodeURIComponent(draftToken)}`)
        .then(async r => ({ ok: r.ok, status: r.status, data: (await leerJson<any>(r)).data }))
        .then(({ ok, status, data }) => {
          if (ok && data?.ok && data.payload && (!data.status || data.status === 'borrador')) {
            draftTokenRef.current = draftToken;
            setFormData(prev => ({ ...prev, ...stripSecrets(data.payload), password: '', confirmPassword: '', draftToken }));
            toast.info('Borrador previo recuperado automáticamente, con sus archivos.');
          } else if (status === 404 || (data?.status && data.status !== 'borrador')) {
            // Borrador inexistente o ya enviado: no se sigue escribiendo en él.
            localStorage.removeItem('district_club_form_draft_token');
          }
        })
        .catch(() => {});
    }
  }, [params]);

  // Pre-seleccionar club si viene en parámetro de URL (?club=slug-o-nombre)
  useEffect(() => {
    const preClub = params.get('club') || params.get('clubSlug');
    if (preClub && (catalogClubs.length > 0 || existingProfiles.length > 0)) {
      const match = catalogClubs.find(c => c.slug === preClub || c.name.toLowerCase().includes(preClub.toLowerCase())) ||
                    existingProfiles.find(p => p.slug === preClub || p.officialName.toLowerCase().includes(preClub.toLowerCase()));
      if (match) {
        handleSelectOfficialClub(match.name || match.officialName);
      }
    }
  }, [params, catalogClubs, existingProfiles]);

  // Si seleccionan un club del catálogo que ya tiene perfil en Distrito 4281
  const handleSelectOfficialClub = (selectedName: string) => {
    const matchedProfile = existingProfiles.find(p =>
      p.officialName.toLowerCase() === selectedName.toLowerCase() ||
      p.shortName.toLowerCase() === selectedName.toLowerCase() ||
      selectedName.toLowerCase().includes(p.shortName.toLowerCase())
    );

    if (matchedProfile) {
      setFormData(prev => ({
        ...prev,
        submissionType: 'update',
        profileId: matchedProfile.id,
        officialName: matchedProfile.officialName,
        shortName: matchedProfile.shortName,
        city: matchedProfile.city || prev.city,
        state: matchedProfile.state || prev.state,
        sponsorClubId: matchedProfile.sponsorClubId || prev.sponsorClubId,
        sponsorClubName: matchedProfile.sponsorClubName || prev.sponsorClubName,
        description: matchedProfile.description || prev.description,
        history: matchedProfile.history || prev.history,
        foundationYear: matchedProfile.foundationYear ? String(matchedProfile.foundationYear) : prev.foundationYear,
        logoUrl: matchedProfile.logoUrl || prev.logoUrl,
        coverImageUrl: matchedProfile.coverImageUrl || prev.coverImageUrl,
        currentPresident: matchedProfile.currentPresident || prev.currentPresident,
        rotaryPeriod: matchedProfile.rotaryPeriod || '2026–2027',
        meetingAddress: matchedProfile.meetingAddress || prev.meetingAddress,
        meetingSchedule: matchedProfile.meetingSchedule || prev.meetingSchedule,
        contactEmail: matchedProfile.contactEmail || prev.contactEmail,
        contactPhone: matchedProfile.contactPhone || prev.contactPhone,
        websiteUrl: matchedProfile.websiteUrl || prev.websiteUrl,
        socialMedia: matchedProfile.socialMedia || prev.socialMedia,
        serviceAreas: Array.isArray(matchedProfile.serviceAreas) ? matchedProfile.serviceAreas : prev.serviceAreas
      }));
      toast.success(`Perfil institucional encontrado para ${matchedProfile.officialName}. Los datos se han prellenado para su actualización.`);
    } else {
      setFormData(prev => ({
        ...prev,
        submissionType: 'create',
        profileId: undefined,
        officialName: selectedName.startsWith('Club Rotario') || selectedName.startsWith('Rotary') ? selectedName : `Club Rotario ${selectedName}`,
        shortName: selectedName.replace(/^(Club Rotario |Rotary Club |Rotary )/i, '')
      }));
    }
  };

  // Cargar ficha existente para Rotaract o Interact
  const handleSelectExistingProfile = (matchedProfile: any) => {
    setFormData(prev => ({
      ...prev,
      submissionType: 'update',
      profileId: matchedProfile.id,
      officialName: matchedProfile.officialName,
      shortName: matchedProfile.shortName,
      city: matchedProfile.city || prev.city,
      state: matchedProfile.state || prev.state,
      sponsorClubId: matchedProfile.sponsorClubId || prev.sponsorClubId,
      sponsorClubName: matchedProfile.sponsorClubName || prev.sponsorClubName,
      description: matchedProfile.description || prev.description,
      history: matchedProfile.history || prev.history,
      foundationYear: matchedProfile.foundationYear ? String(matchedProfile.foundationYear) : prev.foundationYear,
      logoUrl: matchedProfile.logoUrl || prev.logoUrl,
      coverImageUrl: matchedProfile.coverImageUrl || prev.coverImageUrl,
      currentPresident: matchedProfile.currentPresident || prev.currentPresident,
      rotaryPeriod: matchedProfile.rotaryPeriod || '2026–2027',
      meetingAddress: matchedProfile.meetingAddress || prev.meetingAddress,
      meetingSchedule: matchedProfile.meetingSchedule || prev.meetingSchedule,
      contactEmail: matchedProfile.contactEmail || prev.contactEmail,
      contactPhone: matchedProfile.contactPhone || prev.contactPhone,
      websiteUrl: matchedProfile.websiteUrl || prev.websiteUrl,
      socialMedia: matchedProfile.socialMedia || prev.socialMedia,
      serviceAreas: Array.isArray(matchedProfile.serviceAreas) ? matchedProfile.serviceAreas : prev.serviceAreas
    }));
    toast.success(`Ficha institucional cargada para ${matchedProfile.officialName}.`);
  };

  // Seleccionar club rotario patrocinador (exclusivo para Rotaract e Interact)
  const handleSelectSponsorClub = (selectedSponsorName: string) => {
    if (!selectedSponsorName) {
      setFormData(prev => ({
        ...prev,
        sponsorClubId: undefined,
        sponsorClubName: '',
        sponsorClubOther: ''
      }));
      return;
    }

    if (selectedSponsorName === '__other__') {
      setFormData(prev => ({
        ...prev,
        sponsorClubId: undefined,
        sponsorClubName: '__other__',
        sponsorClubOther: prev.sponsorClubOther || ''
      }));
      return;
    }

    // Buscar en perfiles existentes para vincular el ID si está registrado
    const matched = existingProfiles.find(p =>
      (p.organizationType === 'rotary' || !p.organizationType) &&
      (p.officialName.toLowerCase() === selectedSponsorName.toLowerCase() ||
       p.shortName.toLowerCase() === selectedSponsorName.toLowerCase() ||
       selectedSponsorName.toLowerCase().includes(p.shortName.toLowerCase()))
    );

    const officialSponsorName = selectedSponsorName.startsWith('Club Rotario') || selectedSponsorName.startsWith('Rotary')
      ? selectedSponsorName
      : `Club Rotario ${selectedSponsorName}`;

    // REGLA FUNDAMENTAL: Seleccionar patrocinador NO reemplaza los datos del club que se registra
    setFormData(prev => ({
      ...prev,
      sponsorClubId: matched?.id || undefined,
      sponsorClubName: officialSponsorName,
      sponsorClubOther: ''
    }));
    toast.success(`Club rotario patrocinador seleccionado: ${officialSponsorName}`);
  };

  // Cambio dinámico de tipo de club preservando datos ingresados
  const handleOrganizationTypeChange = (newType: 'rotary' | 'rotaract' | 'interact') => {
    if (newType === formData.organizationType) return;

    setFormData(prev => {
      let newOfficialName = prev.officialName;
      let newShortName = prev.shortName;

      // Adaptar prefijo del nombre si corresponde sin borrar texto personalizado
      if (!newOfficialName) {
        if (newType === 'rotary') newOfficialName = '';
        else if (newType === 'rotaract') newOfficialName = 'Club Rotaract ';
        else if (newType === 'interact') newOfficialName = 'Club Interact ';
      } else {
        if (newType === 'rotaract' && newOfficialName.toLowerCase().startsWith('club rotario')) {
          newOfficialName = newOfficialName.replace(/^club rotario\s*/i, 'Club Rotaract ');
        } else if (newType === 'interact' && newOfficialName.toLowerCase().startsWith('club rotario')) {
          newOfficialName = newOfficialName.replace(/^club rotario\s*/i, 'Club Interact ');
        } else if (newType === 'rotary' && (newOfficialName.toLowerCase().startsWith('club rotaract') || newOfficialName.toLowerCase().startsWith('club interact'))) {
          newOfficialName = newOfficialName.replace(/^(club rotaract|club interact)\s*/i, 'Club Rotario ');
        }
      }

      return {
        ...prev,
        organizationType: newType,
        officialName: newOfficialName,
        shortName: newShortName,
        // Rotary no requiere patrocinador; Rotaract e Interact conservan patrocinador si ya fue elegido
        sponsorClubId: newType === 'rotary' ? undefined : prev.sponsorClubId,
        sponsorClubName: newType === 'rotary' ? undefined : prev.sponsorClubName,
        sponsorClubOther: newType === 'rotary' ? undefined : prev.sponsorClubOther,
        profileId: newType === prev.organizationType ? prev.profileId : undefined,
      };
    });
  };

  // Guardar el borrador en el servidor (manual o automático). El token lo
  // genera el SERVIDOR (v4.1306): es la llave del borrador y de sus archivos.
  // La contraseña del portal nunca viaja en un borrador.
  const persistDraft = useCallback(async (): Promise<string> => {
    const current = formRef.current;
    const res = await fetch(`${API}/district-clubs/draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...accountHeaders() },
      body: JSON.stringify({
        draftToken: draftTokenRef.current || undefined,
        payload: stripSecrets({ ...current, draftToken: draftTokenRef.current }),
        stepReached: stepRef.current + 1,
        utmSource: current.utmSource || params.get('utm_source'),
        utmMedium: current.utmMedium || params.get('utm_medium'),
        utmCampaign: current.utmCampaign || params.get('utm_campaign'),
        utmContent: current.utmContent || params.get('utm_content')
      })
    });
    const { data } = await leerJson<any>(res);
    if (!res.ok || !data?.ok || !data.draftToken) throw new Error(data?.error || 'No se pudo guardar el borrador.');
    draftTokenRef.current = data.draftToken;
    localStorage.setItem('district_club_form_draft_token', data.draftToken);
    setFormData(prev => (prev.draftToken === data.draftToken ? prev : { ...prev, draftToken: data.draftToken }));
    setAutosave({ state: 'saved', at: new Date() });
    return data.draftToken as string;
  }, [params]);

  /** El token del borrador; lo crea si todavía no existe (una sola vez). */
  const ensureDraft = useCallback(async (): Promise<string> => {
    if (draftTokenRef.current) return draftTokenRef.current;
    if (!draftPromiseRef.current) {
      draftPromiseRef.current = persistDraft().finally(() => { draftPromiseRef.current = null; });
    }
    return draftPromiseRef.current;
  }, [persistDraft]);

  const mediaAuth = useMemo<ClubMediaAuth>(() => ({ context: 'borrador', ensureDraft }), [ensureDraft]);

  // v4.1438 — Sección C. El cargo declarado también es el «cargo» del solicitante.
  const handleAccountPosition = useCallback((key: string, other: string) => {
    setFormData(prev => {
      const positions = positionsFor(selfService?.positions, prev.organizationType);
      return { ...prev, accountPosition: key, accountPositionOther: other, applicantRole: key ? positionLabel(key, other, positions) : prev.applicantRole };
    });
  }, [selfService?.positions]);

  /** Con la sesión abierta: los datos de la persona y el borrador pasan a su cuenta. */
  const handleAccountSignedIn = useCallback((identity: AccountIdentity) => {
    setFormData(prev => ({
      ...prev,
      applicantName: prev.applicantName || identity.name || '',
      applicantEmail: prev.applicantEmail || identity.email || ''
    }));
    const token = draftTokenRef.current;
    if (token) {
      fetch(`${API}/district-clubs/me/drafts/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...accountHeaders() },
        body: JSON.stringify({ draftToken: token })
      }).catch(() => {});
    }
  }, []);

  const handleSaveDraft = async () => {
    try {
      setAutosave({ state: 'saving' });
      await persistDraft();
      toast.success('Borrador guardado correctamente. Puedes reanudar en cualquier momento.');
    } catch {
      setAutosave({ state: 'error' });
      toast.error('No se pudo guardar el borrador.');
    }
  };

  // Guardado AUTOMÁTICO (v4.1306) una vez que el borrador existe: casi
  // inmediato cuando cambia un archivo (para que quede asociado aunque se
  // cierre el navegador), y con pausa para el texto.
  const draftSignature = useMemo(() => JSON.stringify(stripSecrets(formData)), [formData]);
  const mediaSignature = useMemo(
    () => JSON.stringify([formData.logoUrl, formData.coverImageUrl, formData.gallery]),
    [formData.logoUrl, formData.coverImageUrl, formData.gallery]
  );
  const lastMediaSignatureRef = useRef(mediaSignature);
  const lastSavedSignatureRef = useRef('');
  useEffect(() => {
    if (!draftTokenRef.current || submitResult || isSubmitting) return;
    if (draftSignature === lastSavedSignatureRef.current) return;
    const mediaChanged = mediaSignature !== lastMediaSignatureRef.current;
    const timer = setTimeout(() => {
      lastMediaSignatureRef.current = mediaSignature;
      lastSavedSignatureRef.current = draftSignature;
      setAutosave({ state: 'saving' });
      persistDraft().catch(() => {
        lastSavedSignatureRef.current = '';
        setAutosave({ state: 'error' });
      });
    }, mediaChanged ? 400 : 3000);
    return () => clearTimeout(timer);
  }, [draftSignature, mediaSignature, persistDraft, submitResult, isSubmitting]);

  // Validaciones antes de avanzar paso
  const validateStep = (step: number): boolean => {
    if (step === 0) {
      if (!formData.officialName.trim()) {
        toast.error('Por favor escribe o selecciona el nombre del club.');
        return false;
      }
      if (!formData.city.trim()) {
        toast.error('Por favor indica la ciudad o municipio sede del club.');
        return false;
      }

      // Validar club rotario patrocinador para Interact (obligatorio según normativa Rotary)
      if (formData.organizationType === 'interact') {
        const sponsor = (formData.sponsorClubName === '__other__' ? formData.sponsorClubOther : formData.sponsorClubName) || '';
        if (!sponsor.trim()) {
          toast.error('Para clubes Interact es obligatorio seleccionar o indicar el Club Rotario Patrocinador.');
          return false;
        }
      }

      // Si es Rotaract y seleccionó "__other__", verificar que no quede en blanco
      if (formData.organizationType === 'rotaract' && formData.sponsorClubName === '__other__') {
        if (!formData.sponsorClubOther?.trim()) {
          toast.error('Por favor escribe el nombre del club rotario patrocinador para revisión administrativa.');
          return false;
        }
      }

      // Validación Sección B: Canales de contacto obligatorios (al menos uno autorizado)
      if (!formData.contactEmail.trim() && !formData.contactPhone.trim()) {
        toast.error('Por favor ingresa al menos un canal de contacto autorizado (correo electrónico o teléfono/WhatsApp).');
        return false;
      }
      if (formData.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.contactEmail.trim())) {
        toast.error('Por favor ingresa un correo electrónico de contacto válido.');
        return false;
      }
    }
    if (step === 1) {
      if (!formData.description.trim()) {
        toast.error('Por favor ingresa una breve descripción o propósito institucional.');
        return false;
      }
    }
    if (step === 2) {
      if (!formData.currentPresident.trim()) {
        toast.error('Por favor indica el nombre del presidente actual del club.');
        return false;
      }
    }
    // Paso 3 (Proyectos) y Paso 4 (Multimedia) son opcionales
    if (step === 5) {
      if (!formData.applicantName.trim() || !formData.applicantEmail.trim()) {
        toast.error('Por favor ingresa tu nombre y correo como persona responsable de la solicitud.');
        return false;
      }
      // v4.1438 — Si el distrito exige la cuenta, se pide ANTES de enviar.
      if (selfService?.enabled && selfService.authMode === 'required' && !accountHeaders().Authorization) {
        toast.error('Para enviar la solicitud, crea tu cuenta o inicia sesión en la Sección C del paso 1.');
        setCurrentStep(0);
        setTimeout(() => document.getElementById('seccion-cuenta')?.scrollIntoView({ behavior: 'smooth' }), 150);
        return false;
      }
      if (!formData.dataConsent) {
        toast.error('Debes confirmar la autorización para publicar la información institucional.');
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (validateStep(currentStep)) {
      // Desde el primer paso completo, el formulario tiene borrador en el
      // servidor: se puede cerrar y retomar otro día (con sus archivos).
      ensureDraft().catch(() => setAutosave({ state: 'error' }));
      setCurrentStep(prev => Math.min(PASOS.length - 1, prev + 1));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrev = () => {
    setCurrentStep(prev => Math.max(0, prev - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Enviar formulario final
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep(5)) return;

    setIsSubmitting(true);
    try {
      const res = await fetch(`${API}/district-clubs/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...accountHeaders() },
        // El token del borrador viaja para que el servidor vincule a la
        // solicitud los archivos subidos en ESTE borrador (y sólo esos).
        body: JSON.stringify({ ...formData, draftToken: draftTokenRef.current || formData.draftToken })
      });
      const { data: parsed } = await leerJson<any>(res);
      const data = parsed || {};
      if (data.code === 'AUTH_REQUIRED' || data.code === 'EMAIL_NOT_VERIFIED') {
        setCurrentStep(0);
        setTimeout(() => document.getElementById('seccion-cuenta')?.scrollIntoView({ behavior: 'smooth' }), 150);
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Error al enviar la solicitud');
      }

      setSubmitResult({
        trackingNumber: data.trackingNumber,
        submissionId: data.submissionId,
        hasPortalAccess: false,
        withAccount: !!data.withAccount,
        message: data.message
      });
      localStorage.removeItem('district_club_form_draft_token');
      draftTokenRef.current = undefined;
      toast.success('¡Solicitud enviada exitosamente!');
    } catch (err: any) {
      toast.error(err.message || 'Error al procesar la solicitud.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // PANTALLA DE CARGA INICIAL
  if (loadingConfig) {
    return (
      <PublicFormCard className="text-center py-20 px-6">
        <Loader2 className="w-10 h-10 text-rotary-blue animate-spin mx-auto mb-4" />
        <h3 className="text-base font-bold text-gray-700">Cargando catálogo oficial de clubes...</h3>
        <p className="text-xs text-gray-400 mt-1">Conectando con el Distrito 4281</p>
      </PublicFormCard>
    );
  }

  // PANTALLA DE ÉXITO
  if (submitResult) {
    return (
      <PublicFormCard className="text-center py-12 px-6">
        <div className="w-20 h-20 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-6 border border-emerald-100">
          <CheckCircle2 className="w-10 h-10 text-emerald-600" />
        </div>
        <span className="inline-block px-3 py-1 bg-rotary-blue/10 text-rotary-blue text-xs font-bold rounded-full mb-3 uppercase tracking-wider">
          Solicitud Registrada
        </span>
        <h2 className="text-3xl font-extrabold text-gray-900 mb-2">
          ¡Información Recibida con Éxito!
        </h2>
        <p className="text-gray-600 max-w-lg mx-auto mb-6 text-sm leading-relaxed">
          Hemos recibido la solicitud de actualización para <strong>{formData.officialName}</strong>. El equipo distrital revisará los datos e imágenes para publicar el perfil en el Directorio Distrital Oficial.
        </p>
        {submitResult.withAccount && (
          <p className="text-emerald-800 bg-emerald-50 border border-emerald-100 rounded-xl max-w-lg mx-auto mb-6 p-3 text-sm">
            {submitResult.message || 'Hemos recibido la información de tu club. Podrás consultar su estado desde tu panel personal.'}
          </p>
        )}

        <div className="bg-gray-50 border border-gray-200 rounded-2xl p-6 max-w-md mx-auto mb-8 text-left">
          <p className="text-xs text-gray-500 uppercase font-black tracking-wider mb-1">Número de Seguimiento</p>
          <p className="text-2xl font-mono font-bold text-rotary-blue tracking-wider">{submitResult.trackingNumber}</p>
          <div className="mt-4 pt-4 border-t border-gray-200 text-xs text-gray-600 space-y-1">
            <p><strong>Club:</strong> {formData.officialName}</p>
            <p><strong>Distrito:</strong> Distrito {formData.districtNumber}</p>
            <p><strong>Contacto notificado:</strong> {formData.applicantEmail}</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          {submitResult.withAccount ? (
            <a
              href={MI_CLUB_PATH}
              className="w-full sm:w-auto px-6 py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-md transition-all text-sm inline-flex items-center justify-center gap-2"
            >
              <Building2 className="w-4 h-4" />
              Ir a Mi Club
            </a>
          ) : (
            <Link
              to="/clubes"
              className="w-full sm:w-auto px-6 py-3.5 bg-rotary-blue hover:bg-blue-900 text-white font-bold rounded-xl shadow-md transition-all text-sm"
            >
              Ir al Directorio de Clubes
            </Link>
          )}
          <Link
            to="/clubes"
            className="w-full sm:w-auto px-6 py-3.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl transition-all text-sm text-center"
          >
            Ver Directorio Público
          </Link>
        </div>
      </PublicFormCard>
    );
  }

  return (
    <div className="space-y-6">
      {/* Barra de progreso interactiva */}
      <PublicStepNav
        steps={PASOS}
        currentStep={currentStep}
        onStepClick={(i) => {
          if (i < currentStep) setCurrentStep(i);
        }}
      />

      <form onSubmit={handleSubmit}>
        <PublicFormCard className="p-6 sm:p-10">

          {/* ════════════════════════════════════════════════════════════════
              PASO 1: IDENTIFICACIÓN Y CONTACTO
             ════════════════════════════════════════════════════════════════ */}
          {currentStep === 0 && (
            <div className="space-y-8 animate-fade-in">
              <div className="border-b border-gray-100 pb-4">
                <span className="text-xs font-black text-rotary-blue uppercase tracking-widest">Paso 1 de 6</span>
                <h3 className="text-2xl font-extrabold text-gray-900 mt-1">Identificación y Contacto</h3>
                <p className="text-sm text-gray-500">Selecciona el tipo de club, sus datos oficiales y canales institucionales de comunicación.</p>
              </div>

              {/* SECCIÓN A: Tipo e identificación del club */}
              <div className="space-y-5">
                <div className="flex items-center gap-2 pb-2 border-b border-gray-100">
                  <span className="px-2.5 py-1 bg-rotary-blue/10 text-rotary-blue font-black text-xs rounded-lg uppercase tracking-wider">
                    Sección A
                  </span>
                  <h4 className="text-sm font-black text-gray-800 uppercase tracking-wider">
                    Tipo e Identificación del Club
                  </h4>
                </div>

                {/* Selector de Tipo de Club (Rotary, Rotaract, Interact) */}
                <div>
                  <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                    Tipo de Club <span className="text-red-500">*</span>
                  </label>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { id: 'rotary', label: 'Rotary', desc: 'Club Rotario', color: 'border-rotary-blue bg-blue-50/50 text-rotary-blue' },
                      { id: 'rotaract', label: 'Rotaract', desc: 'Jóvenes Líderes (18+)', color: 'border-[#D91B5C] bg-pink-50/50 text-[#D91B5C]' },
                      { id: 'interact', label: 'Interact', desc: 'Jóvenes (12 a 18 años)', color: 'border-[#005DAA] bg-sky-50/50 text-[#005DAA]' }
                    ].map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleOrganizationTypeChange(t.id as any)}
                        className={`p-3.5 sm:p-4 rounded-2xl border-2 text-left transition-all ${
                          formData.organizationType === t.id
                            ? `${t.color} font-black shadow-sm`
                            : 'border-gray-200 bg-white hover:border-gray-300 text-gray-700'
                        }`}
                      >
                        <span className="block text-sm sm:text-base font-bold">{t.label}</span>
                        <span className="block text-[11px] text-gray-500 font-normal">{t.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* CASO A: ROTARY */}
                {formData.organizationType === 'rotary' && (
                  <div className="bg-blue-50/40 p-4 sm:p-5 rounded-2xl border border-blue-100/80 space-y-2">
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider">
                      Seleccionar Club del Catálogo Oficial Distrito 4281
                    </label>
                    <p className="text-xs text-gray-500">
                      Si tu club ya se encuentra registrado en el directorio distrital, selecciónalo para cargar automáticamente su información.
                    </p>
                    <select
                      aria-label="Seleccionar Club del Catálogo Oficial Distrito 4281"
                      value={formData.shortName}
                      onChange={(e) => handleSelectOfficialClub(e.target.value)}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-200 bg-white text-sm font-semibold outline-none focus:border-rotary-blue"
                    >
                      <option value="">-- Elige tu club de la lista oficial (o escribe abajo) --</option>
                      {catalogClubs.map(c => (
                        <option key={c.name} value={c.name}>{c.display} ({c.name})</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* CASO B & C: ROTARACT / INTERACT */}
                {formData.organizationType !== 'rotary' && (
                  <div className="space-y-4">
                    {/* Club Rotario Patrocinador */}
                    <div className="bg-amber-50/40 p-4 sm:p-5 rounded-2xl border border-amber-200/70 space-y-2">
                      <label className="block text-xs font-black text-gray-700 uppercase tracking-wider">
                        Club Rotario Patrocinador {formData.organizationType === 'interact' && <span className="text-red-500">*</span>}
                      </label>
                      <p className="text-xs text-gray-500">
                        {formData.organizationType === 'rotaract'
                          ? 'Selecciona el club rotario del Distrito 4281 que patrocina o acompaña a tu club Rotaract.'
                          : 'Selecciona el club rotario del Distrito 4281 que patrocina a tu club Interact.'}
                      </p>
                      <select
                        aria-label="Club Rotario Patrocinador"
                        value={formData.sponsorClubName || ''}
                        onChange={(e) => handleSelectSponsorClub(e.target.value)}
                        className="w-full p-3.5 rounded-xl border-2 border-gray-200 bg-white text-sm font-semibold outline-none focus:border-rotary-blue"
                      >
                        <option value="">-- Elige tu club rotario patrocinador de la lista oficial --</option>
                        {rotarySponsorList.map(c => (
                          <option key={c.name} value={c.display}>
                            {c.display}
                          </option>
                        ))}
                        <option value="__other__">-- Otro club rotario (revisión administrativa) --</option>
                      </select>

                      {formData.sponsorClubName === '__other__' && (
                        <div className="pt-2">
                          <label className="block text-[11px] font-black text-gray-600 uppercase tracking-wider mb-1">
                            Nombre del Club Rotario Patrocinador (Revisión administrativa) <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="Ej. Club Rotario Valledupar Carora"
                            value={formData.sponsorClubOther || ''}
                            onChange={(e) => setFormData({ ...formData, sponsorClubOther: e.target.value })}
                            className="w-full p-3 rounded-xl border-2 border-gray-200 bg-white text-xs font-semibold outline-none focus:border-rotary-blue"
                          />
                        </div>
                      )}

                      {formData.sponsorClubName && formData.sponsorClubName !== '__other__' && (
                        <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 px-3 py-2 rounded-xl border border-emerald-100">
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Patrocinador vinculado: <strong>{formData.sponsorClubName}</strong></span>
                        </div>
                      )}
                    </div>

                    {/* Si ya existe perfil de este Rotaract / Interact para actualizar */}
                    {existingSubtypeProfiles.length > 0 && (
                      <div className="bg-gray-50/80 p-3 sm:p-4 rounded-xl border border-gray-200">
                        <label className="block text-[11px] font-bold text-gray-600 mb-1">
                          ¿Tu club {formData.organizationType === 'rotaract' ? 'Rotaract' : 'Interact'} ya cuenta con ficha creada? Cárgala aquí para actualizarla:
                        </label>
                        <select
                          value={formData.profileId || ''}
                          onChange={(e) => {
                            const found = existingSubtypeProfiles.find(p => p.id === e.target.value);
                            if (found) handleSelectExistingProfile(found);
                          }}
                          className="w-full p-2.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold outline-none focus:border-rotary-blue"
                        >
                          <option value="">-- Seleccionar ficha existente para actualizar (opcional) --</option>
                          {existingSubtypeProfiles.map(p => (
                            <option key={p.id} value={p.id}>{p.officialName} ({p.city})</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {/* Nombre oficial y Nombre corto */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Nombre Oficial del Club <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={formData.organizationType === 'rotary' ? 'Ej. Club Rotario Tuluá' : formData.organizationType === 'rotaract' ? 'Ej. Club Rotaract Tuluá' : 'Ej. Club Interact Tuluá'}
                      value={formData.officialName}
                      onChange={(e) => setFormData({ ...formData, officialName: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Nombre Corto / Ciudad Sede
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Tuluá"
                      value={formData.shortName}
                      onChange={(e) => setFormData({ ...formData, shortName: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                </div>

                {/* Ubicación Geográfica */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Ciudad / Municipio <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Tuluá, Cali, Bogotá, Pasto..."
                      value={formData.city}
                      onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Departamento
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Valle del Cauca, Cundinamarca..."
                      value={formData.state}
                      onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                </div>
              </div>

              {/* SECCIÓN B: Información de contacto y reuniones */}
              <div className="space-y-5 pt-4 border-t border-gray-100">
                <div className="flex items-center gap-2 pb-2 border-b border-gray-100">
                  <span className="px-2.5 py-1 bg-amber-500/15 text-amber-800 font-black text-xs rounded-lg uppercase tracking-wider">
                    Sección B
                  </span>
                  <h4 className="text-sm font-black text-gray-800 uppercase tracking-wider">
                    Información de Contacto y Reuniones
                  </h4>
                </div>

                {/* Canales Oficiales: Correo y Teléfono */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Correo Electrónico Institucional
                    </label>
                    <input
                      type="email"
                      placeholder="contacto@clubrotarioejemplo.org"
                      value={formData.contactEmail}
                      onChange={(e) => setFormData({ ...formData, contactEmail: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Teléfono / WhatsApp Autorizado
                    </label>
                    <div className="flex gap-2">
                      <span className="h-full py-3.5 px-3 bg-gray-100 border border-gray-200 rounded-xl text-xs font-bold text-gray-600 flex items-center gap-1">
                        {flagEmoji(formData.contactCountryCode)} +57
                      </span>
                      <input
                        type="tel"
                        placeholder="310 123 4567"
                        value={formData.contactPhone}
                        onChange={(e) => setFormData({ ...formData, contactPhone: e.target.value })}
                        className="flex-1 p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                      />
                    </div>
                  </div>
                </div>

                {/* Sede y Horarios */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Lugar Habitual de Reunión
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Hotel Dann Carlton / Sede Campestre"
                      value={formData.meetingAddress}
                      onChange={(e) => setFormData({ ...formData, meetingAddress: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Día y Hora de Sesión
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Martes 7:00 PM (Semanal)"
                      value={formData.meetingSchedule}
                      onChange={(e) => setFormData({ ...formData, meetingSchedule: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                </div>

                {/* Sitio web y Redes */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Sitio Web Oficial
                    </label>
                    <input
                      type="url"
                      placeholder="https://..."
                      value={formData.websiteUrl}
                      onChange={(e) => setFormData({ ...formData, websiteUrl: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Instagram Oficial
                    </label>
                    <input
                      type="text"
                      placeholder="@rotarytulua"
                      value={formData.socialMedia.instagram || ''}
                      onChange={(e) => setFormData({
                        ...formData,
                        socialMedia: { ...formData.socialMedia, instagram: e.target.value }
                      })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Página de Facebook
                    </label>
                    <input
                      type="url"
                      placeholder="https://facebook.com/..."
                      value={formData.socialMedia.facebook || ''}
                      onChange={(e) => setFormData({
                        ...formData,
                        socialMedia: { ...formData.socialMedia, facebook: e.target.value }
                      })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Canal de YouTube / TikTok
                    </label>
                    <input
                      type="text"
                      placeholder="https://youtube.com/..."
                      value={formData.socialMedia.youtube || ''}
                      onChange={(e) => setFormData({
                        ...formData,
                        socialMedia: { ...formData.socialMedia, youtube: e.target.value }
                      })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                </div>
              </div>

              {/* SECCIÓN C (v4.1438): cuenta de acceso y autogestión */}
              <ClubAccountSection
                districtNumber={formData.districtNumber}
                organizationType={formData.organizationType}
                config={selfService}
                position={formData.accountPosition || ''}
                positionOther={formData.accountPositionOther || ''}
                onPositionChange={handleAccountPosition}
                onSignedIn={handleAccountSignedIn}
              />

              {/* Aviso de tipo de solicitud */}
              <div className="bg-blue-50/70 border border-blue-100 rounded-2xl p-4 flex items-start gap-3">
                <Info className="w-5 h-5 text-rotary-blue shrink-0 mt-0.5" />
                <div className="text-xs text-blue-900 leading-relaxed">
                  <strong>Directorio Centralizado Distrito 4281:</strong> Si tu club ya cuenta con un perfil, esta solicitud creará una versión de actualización que será revisada por el administrador distrital antes de su publicación automática.
                </div>
              </div>
            </div>
          )}

          {/* ════════════════════════════════════════════════════════════════
              PASO 2: IDENTIDAD INSTITUCIONAL
             ════════════════════════════════════════════════════════════════ */}
          {currentStep === 1 && (
            <div className="space-y-6 animate-fade-in">
              <div className="border-b border-gray-100 pb-4">
                <span className="text-xs font-black text-rotary-blue uppercase tracking-widest">Paso 2 de 6</span>
                <h3 className="text-2xl font-extrabold text-gray-900 mt-1">Identidad Institucional</h3>
                <p className="text-sm text-gray-500">Historia, propósito y elementos visuales del club.</p>
              </div>

              {/* Año de fundación y Lema */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                    Año o Fecha de Fundación
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. 1954"
                    value={formData.foundationYear}
                    onChange={(e) => setFormData({ ...formData, foundationYear: e.target.value })}
                    className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                    Lema o Eslogan Institucional
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Servir para Cambiar Vidas"
                    value={formData.motto}
                    onChange={(e) => setFormData({ ...formData, motto: e.target.value })}
                    className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                  />
                </div>
              </div>

              {/* Descripción breve */}
              <div>
                <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                  Descripción Institucional Breve <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Resumen del club, su vocación de servicio y presencia comunitaria..."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm outline-none focus:border-rotary-blue resize-none"
                />
              </div>

              {/* Historia del club */}
              <div>
                <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                  Historia del Club
                </label>
                <textarea
                  rows={4}
                  placeholder="Hitos, año de carta constitutiva, proyectos fundacionales y legado..."
                  value={formData.history}
                  onChange={(e) => setFormData({ ...formData, history: e.target.value })}
                  className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm outline-none focus:border-rotary-blue resize-none"
                />
              </div>

              {/* Áreas de servicio prioritarias */}
              <div>
                <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                  Áreas de Enfoque y Servicio
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {AREAS_DE_INTERES.map(area => {
                    const isSelected = formData.serviceAreas.includes(area);
                    return (
                      <button
                        key={area}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            setFormData({ ...formData, serviceAreas: formData.serviceAreas.filter(a => a !== area) });
                          } else {
                            setFormData({ ...formData, serviceAreas: [...formData.serviceAreas, area] });
                          }
                        }}
                        className={`p-2.5 px-3 rounded-xl border text-left text-xs font-bold flex items-center justify-between transition-all ${
                          isSelected ? 'bg-blue-50 border-rotary-blue text-rotary-blue' : 'bg-gray-50/60 border-gray-200 text-gray-600 hover:bg-gray-100'
                        }`}
                      >
                        <span>{area}</span>
                        {isSelected && <Check className="w-4 h-4 text-rotary-blue" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Carga de Logotipo y Portada (v4.1306: Club Media Uploader) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
                <ClubMediaUploader
                  role="logo"
                  value={formData.logoUrl}
                  onChange={(url) => setFormData(prev => ({ ...prev, logoUrl: url }))}
                  auth={mediaAuth}
                  label="Logotipo Oficial del Club"
                />
                <ClubMediaUploader
                  role="cover"
                  value={formData.coverImageUrl}
                  onChange={(url) => setFormData(prev => ({ ...prev, coverImageUrl: url }))}
                  auth={mediaAuth}
                  label="Imagen de Portada (Hero)"
                />
              </div>
            </div>
          )}

          {/* ════════════════════════════════════════════════════════════════
              PASO 3: LIDERAZGO Y MEMBRESÍA
             ════════════════════════════════════════════════════════════════ */}
          {currentStep === 2 && (
            <div className="space-y-6 animate-fade-in">
              <div className="border-b border-gray-100 pb-4">
                <span className="text-xs font-black text-rotary-blue uppercase tracking-widest">Paso 3 de 6</span>
                <h3 className="text-2xl font-extrabold text-gray-900 mt-1">Liderazgo y Membresía</h3>
                <p className="text-sm text-gray-500">Presidente actual, período rotario y miembros directivos autorizados.</p>
              </div>

              {/* Presidente y Período */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                    Presidente(a) en Ejercicio <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Nombre completo del presidente"
                    value={formData.currentPresident}
                    onChange={(e) => setFormData({ ...formData, currentPresident: e.target.value })}
                    className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                    Período Rotario
                  </label>
                  <input
                    type="text"
                    value={formData.rotaryPeriod}
                    onChange={(e) => setFormData({ ...formData, rotaryPeriod: e.target.value })}
                    className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                  />
                </div>
              </div>

              {/* Número de Socios y Programas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                    Número de Socios Activos (Opcional)
                  </label>
                  <input
                    type="number"
                    placeholder="Ej. 28"
                    value={formData.memberCount}
                    onChange={(e) => setFormData({ ...formData, memberCount: e.target.value })}
                    className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                    Programas Juveniles Patrocinados
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Rotaract Tuluá, Interact Tuluá, RYE..."
                    value={formData.youthPrograms}
                    onChange={(e) => setFormData({ ...formData, youthPrograms: e.target.value })}
                    className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                  />
                </div>
              </div>

              {/* Oportunidad de Vinculación */}
              <div>
                <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                  Información para Nuevos Socios / Voluntarios
                </label>
                <textarea
                  rows={3}
                  placeholder="¿Cómo puede una persona interesada acercarse y vincularse a las actividades del club?"
                  value={formData.joinInfo}
                  onChange={(e) => setFormData({ ...formData, joinInfo: e.target.value })}
                  className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm outline-none focus:border-rotary-blue resize-none"
                />
              </div>

              {/* Junta Directiva Dinámica */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="block text-xs font-black text-gray-700 uppercase tracking-wider">
                    Junta Directiva (Opcional)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setFormData({
                        ...formData,
                        boardMembers: [
                          ...formData.boardMembers,
                          { id: Date.now().toString(), name: '', role: 'Secretario(a)' }
                        ]
                      });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-rotary-blue hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar Miembro
                  </button>
                </div>

                {formData.boardMembers.map((member, idx) => (
                  <div key={member.id} className="flex items-center gap-2 mb-2 bg-gray-50 p-2.5 rounded-xl border border-gray-200">
                    <input
                      type="text"
                      placeholder="Nombre del directivo"
                      value={member.name}
                      onChange={(e) => {
                        const updated = [...formData.boardMembers];
                        updated[idx].name = e.target.value;
                        setFormData({ ...formData, boardMembers: updated });
                      }}
                      className="flex-1 p-2 bg-white rounded-lg border border-gray-200 text-xs font-bold outline-none"
                    />
                    <input
                      type="text"
                      placeholder="Cargo (ej. Tesorero, Imagen Pública...)"
                      value={member.role}
                      onChange={(e) => {
                        const updated = [...formData.boardMembers];
                        updated[idx].role = e.target.value;
                        setFormData({ ...formData, boardMembers: updated });
                      }}
                      className="w-1/3 p-2 bg-white rounded-lg border border-gray-200 text-xs outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setFormData({
                          ...formData,
                          boardMembers: formData.boardMembers.filter((_, i) => i !== idx)
                        });
                      }}
                      className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ════════════════════════════════════════════════════════════════
              PASO 4: PROYECTOS Y ACTIVIDADES
             ════════════════════════════════════════════════════════════════ */}
          {currentStep === 3 && (
            <div className="space-y-6 animate-fade-in">
              <div className="border-b border-gray-100 pb-4">
                <span className="text-xs font-black text-rotary-blue uppercase tracking-widest">Paso 4 de 6</span>
                <h3 className="text-2xl font-extrabold text-gray-900 mt-1">Proyectos y Actividades</h3>
                <p className="text-sm text-gray-500">Iniciativas de servicio, programas comunitarios y logros destacados.</p>
              </div>

              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-black text-gray-700 uppercase tracking-wider">
                  Iniciativas Destacadas del Club
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFormData({
                      ...formData,
                      featuredProjects: [
                        ...formData.featuredProjects,
                        { id: Date.now().toString(), title: '', description: '', impact: '' }
                      ]
                    });
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-rotary-blue hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar Proyecto
                </button>
              </div>

              {formData.featuredProjects.length === 0 ? (
                <div className="text-center py-8 bg-gray-50 border border-dashed border-gray-200 rounded-2xl">
                  <Heart className="w-8 h-8 text-gray-400 mx-auto mb-2" />
                  <p className="text-xs text-gray-500 mb-3">No has registrado proyectos destacados todavía.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setFormData({
                        ...formData,
                        featuredProjects: [{ id: Date.now().toString(), title: '', description: '', impact: '' }]
                      });
                    }}
                    className="px-4 py-2 bg-rotary-blue text-white rounded-xl text-xs font-bold"
                  >
                    Agregar Primer Proyecto
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {formData.featuredProjects.map((proj, idx) => (
                    <div key={proj.id} className="bg-gray-50 p-4 rounded-2xl border border-gray-200 space-y-3 relative">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-rotary-blue uppercase">Proyecto #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setFormData({
                              ...formData,
                              featuredProjects: formData.featuredProjects.filter((_, i) => i !== idx)
                            });
                          }}
                          className="p-1 text-red-500 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          placeholder="Título del proyecto (ej. Banco de Sillas de Ruedas)"
                          value={proj.title}
                          onChange={(e) => {
                            const updated = [...formData.featuredProjects];
                            updated[idx].title = e.target.value;
                            setFormData({ ...formData, featuredProjects: updated });
                          }}
                          className="p-2.5 bg-white border border-gray-200 rounded-xl text-xs font-bold outline-none"
                        />
                        <input
                          type="text"
                          placeholder="Impacto / Beneficiarios (ej. +500 familias beneficiadas)"
                          value={proj.impact}
                          onChange={(e) => {
                            const updated = [...formData.featuredProjects];
                            updated[idx].impact = e.target.value;
                            setFormData({ ...formData, featuredProjects: updated });
                          }}
                          className="p-2.5 bg-white border border-gray-200 rounded-xl text-xs outline-none"
                        />
                      </div>

                      <textarea
                        rows={2}
                        placeholder="Breve resumen del objetivo, desarrollo y causas atendidas..."
                        value={proj.description}
                        onChange={(e) => {
                          const updated = [...formData.featuredProjects];
                          updated[idx].description = e.target.value;
                          setFormData({ ...formData, featuredProjects: updated });
                        }}
                        className="w-full p-2.5 bg-white border border-gray-200 rounded-xl text-xs outline-none resize-none"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ════════════════════════════════════════════════════════════════
              PASO 5: GALERÍA MULTIMEDIA
             ════════════════════════════════════════════════════════════════ */}
          {currentStep === 4 && (
            <div className="space-y-6 animate-fade-in">
              <div className="border-b border-gray-100 pb-4">
                <span className="text-xs font-black text-rotary-blue uppercase tracking-widest">Paso 5 de 6</span>
                <h3 className="text-2xl font-extrabold text-gray-900 mt-1">Galería Multimedia</h3>
                <p className="text-sm text-gray-500">Fotografías institucionales de actividades y enlaces de video.</p>
              </div>

              {/* Carga múltiple de fotos (v4.1306: Club Media Uploader) */}
              <ClubGalleryUploader
                value={formData.gallery}
                onChange={(updater) => setFormData(prev => ({ ...prev, gallery: updater(prev.gallery) }))}
                auth={mediaAuth}
                label="Fotografías Institucionales"
              />

              {/* Enlaces de video (YouTube / Vimeo) */}
              <div>
                <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                  Enlaces de Video (YouTube, Vimeo o institucional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    id="new-video-url-input"
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="flex-1 p-3 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-xs outline-none focus:border-rotary-blue"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const input = document.getElementById('new-video-url-input') as HTMLInputElement;
                      if (input && input.value.trim()) {
                        setFormData({
                          ...formData,
                          videoLinks: [...formData.videoLinks, input.value.trim()]
                        });
                        input.value = '';
                      }
                    }}
                    className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold rounded-xl text-xs"
                  >
                    Agregar Enlace
                  </button>
                </div>

                {formData.videoLinks.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {formData.videoLinks.map((v, i) => (
                      <li key={i} className="flex items-center justify-between text-xs bg-gray-50 p-2 rounded-lg border border-gray-200">
                        <span className="truncate">{v}</span>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, videoLinks: formData.videoLinks.filter((_, idx) => idx !== i) })}
                          className="text-red-500 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* ════════════════════════════════════════════════════════════════
              PASO 6: REVISIÓN Y ENVÍO
             ════════════════════════════════════════════════════════════════ */}
          {currentStep === 5 && (
            <div className="space-y-6 animate-fade-in">
              <div className="border-b border-gray-100 pb-4">
                <span className="text-xs font-black text-rotary-blue uppercase tracking-widest">Paso 6 de 6</span>
                <h3 className="text-2xl font-extrabold text-gray-900 mt-1">Revisión y Autorización</h3>
                <p className="text-sm text-gray-500">Verifica la información antes de remitirla al equipo distrital.</p>
              </div>

              {/* Ficha Resumen */}
              <div className="bg-gray-50 rounded-2xl p-5 border border-gray-200 space-y-3 text-xs text-gray-700">
                <div className="flex items-center justify-between pb-3 border-b border-gray-200">
                  <div>
                    <span className="inline-block px-2 py-0.5 bg-rotary-blue text-white rounded text-[10px] font-black uppercase tracking-wider mr-2">
                      {formData.organizationType}
                    </span>
                    <strong className="text-sm text-gray-900">{formData.officialName}</strong>
                  </div>
                  <span className="text-gray-500 font-bold">{formData.city}, {formData.state || 'Distrito 4281'}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <p><strong>Presidente:</strong> {formData.currentPresident} ({formData.rotaryPeriod})</p>
                  <p><strong>Fundación:</strong> {formData.foundationYear || 'No indicada'}</p>
                  <p><strong>Reuniones:</strong> {formData.meetingSchedule || 'No indicada'} ({formData.meetingAddress || 'Por definir'})</p>
                  <p><strong>Contacto:</strong> {formData.contactEmail || formData.contactPhone || 'No indicado'}</p>
                  {formData.organizationType !== 'rotary' && (formData.sponsorClubName || formData.sponsorClubOther) && (
                    <p className="col-span-1 sm:col-span-2 text-rotary-blue font-bold">
                      <strong>Club Rotario Patrocinador:</strong> {formData.sponsorClubName === '__other__' ? formData.sponsorClubOther : formData.sponsorClubName}
                    </p>
                  )}
                </div>

                {formData.description && (
                  <p className="pt-2 border-t border-gray-200 italic text-gray-600 line-clamp-2">
                    "{formData.description}"
                  </p>
                )}
              </div>

              {/* Datos de quien solicita la actualización */}
              <div className="border-t border-gray-100 pt-4 space-y-4">
                <h4 className="text-sm font-black text-gray-800 uppercase tracking-wider">
                  Persona Responsable de la Solicitud
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Tu Nombre Completo <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Juan Pérez"
                      value={formData.applicantName}
                      onChange={(e) => setFormData({ ...formData, applicantName: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Correo Electrónico de Contacto <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="tu_correo@gmail.com"
                      value={formData.applicantEmail}
                      onChange={(e) => setFormData({ ...formData, applicantEmail: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Teléfono de Contacto
                    </label>
                    <input
                      type="tel"
                      placeholder="Ej. 312 456 7890"
                      value={formData.applicantPhone}
                      onChange={(e) => setFormData({ ...formData, applicantPhone: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-2">
                      Cargo o Rol en el Club
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Presidente, Secretario, Comité Imagen Pública..."
                      value={formData.applicantRole}
                      onChange={(e) => setFormData({ ...formData, applicantRole: e.target.value })}
                      className="w-full p-3.5 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue"
                    />
                  </div>
                </div>
              </div>

              {/* Declaración de Privacidad y Consentimiento */}
              <div className="bg-gray-50 p-4 rounded-xl border border-gray-200">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.dataConsent}
                    onChange={(e) => setFormData({ ...formData, dataConsent: e.target.checked })}
                    className="w-5 h-5 text-rotary-blue rounded border-gray-300 focus:ring-rotary-blue mt-0.5"
                  />
                  <span className="text-xs text-gray-600 leading-snug">
                    Declaro que la información y fotografías suministradas corresponden a las actividades y miembros autorizados de <strong>{formData.officialName || 'mi club'}</strong>, y autorizo a Rotary Distrito 4281 a revisarlas y publicarlas en el Directorio Distrital Oficial en internet.
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* BOTONERA DE NAVEGACIÓN INFERIOR */}
          <div className="border-t border-gray-100 pt-6 mt-8 flex items-center justify-between gap-4">
            <div>
              {currentStep > 0 && (
                <button
                  type="button"
                  onClick={handlePrev}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-bold transition-all"
                >
                  <ArrowLeft className="w-4 h-4" /> Anterior
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleSaveDraft}
                className="hidden sm:inline-flex items-center gap-1.5 px-4 py-3 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50 text-xs font-bold transition-all"
              >
                <Save className="w-4 h-4 text-gray-400" /> Guardar Borrador
              </button>

              {currentStep < PASOS.length - 1 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-rotary-blue hover:bg-blue-900 text-white text-xs font-bold shadow-md transition-all"
                >
                  Continuar <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 px-8 py-3.5 rounded-xl bg-rotary-blue hover:bg-blue-900 text-white text-sm font-black shadow-lg transition-all disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Enviando...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" /> Enviar Solicitud Oficial
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
          {/* Estado del guardado automático del borrador (v4.1306) */}
          {autosave.state !== 'idle' && (
            <p className="mt-3 text-[11px] text-right" aria-live="polite">
              {autosave.state === 'saving' && <span className="text-gray-400">Guardando borrador…</span>}
              {autosave.state === 'saved' && (
                <span className="text-emerald-700 font-bold">
                  Borrador guardado automáticamente{autosave.at ? ` · ${autosave.at.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}` : ''} — puedes cerrar y continuar otro día.
                </span>
              )}
              {autosave.state === 'error' && <span className="text-red-600 font-bold">No se pudo guardar el borrador automáticamente. Revisa tu conexión; tus datos siguen en esta página.</span>}
            </p>
          )}

        </PublicFormCard>
      </form>
    </div>
  );
};

export default UnifiedClubForm;
