// ════════════════════════════════════════════════════════════════════════════
// SECCIÓN C — Cuenta de acceso y autogestión (v4.1438)
//
// Va en el paso 1 del formulario del Directorio, después de la Sección B. Crea
// la cuenta de Club Platform o abre la sesión SIN salir del formulario: el
// estado del formulario no se pierde porque no hay navegación. La cuenta es la
// misma de «Mis eventos» (no hay otra base de credenciales) y NO da acceso al
// club: el acceso lo aprueba el distrito.
//
// Los datos de ESTA sección son de la PERSONA; los de la Sección B, del CLUB.
// ════════════════════════════════════════════════════════════════════════════

import React, { useEffect, useMemo, useState } from 'react';
import { UserPlus, LogIn, ShieldCheck, Loader2, Eye, EyeOff, LogOut, History, UserCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { leerJson } from '../../lib/leerJson';
import { TOKEN_KEY, emitSessionChange, forgetSession, rememberProfile, useSiteSessions } from '../../lib/siteSession';
import { emitLoginSuccess, openLoginModal } from '../../lib/loginModal';
import {
    positionsFor, passwordProblem, MI_CLUB_PATH, type SelfServicePublicConfig,
} from '../../lib/clubRepresentationSpec';

const API = import.meta.env.VITE_API_URL || '/api';
const FETCH_TIMEOUT = 20000;

const field = 'w-full p-3 rounded-xl border-2 border-gray-100 bg-gray-50/60 text-sm font-semibold outline-none focus:border-rotary-blue';
const label = 'block text-[11px] font-black text-gray-700 uppercase tracking-wider mb-1.5';

export interface AccountIdentity { email: string; name?: string | null }

interface Props {
    districtNumber: number;
    organizationType: string;
    config: SelfServicePublicConfig | null;
    position: string;
    positionOther: string;
    onPositionChange: (key: string, other: string) => void;
    /** Ya hay sesión de participante: el formulario guarda el borrador en la cuenta. */
    onSignedIn: (identity: AccountIdentity) => void;
}

const postJson = async (path: string, body: unknown, token?: string | null) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT);
    try {
        const res = await fetch(`${API}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: JSON.stringify(body),
            signal: ctrl.signal,
        });
        const { data } = await leerJson<any>(res);
        return { res, data: data || {} };
    } finally { clearTimeout(timer); }
};

export const ClubAccountSection: React.FC<Props> = ({
    districtNumber, organizationType, config, position, positionOther, onPositionChange, onSignedIn,
}) => {
    const sessions = useSiteSessions();
    const attendee = sessions.find(s => s.realm === 'attendee') || null;
    const other = sessions.find(s => s.realm !== 'attendee') || null;

    const [mode, setMode] = useState<'create' | 'login'>('create');
    const [busy, setBusy] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [banner, setBanner] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
    const [f, setF] = useState({
        firstName: '', lastName: '', email: '', phone: '', password: '', passwordConfirm: '',
        acceptTerms: false, acceptData: false, declaresRepresentation: false, website: '',
    });
    const positions = useMemo(() => positionsFor(config?.positions, organizationType), [config?.positions, organizationType]);

    // Con sesión, el formulario se entera (para atar el borrador a la cuenta).
    const attendeeEmail = attendee?.email || '';
    useEffect(() => {
        if (attendeeEmail) onSignedIn({ email: attendeeEmail, name: attendee?.name || null });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attendeeEmail]);

    if (!config || !config.enabled || config.authMode === 'off') return null;

    const set = (k: keyof typeof f, v: string | boolean) => {
        setF(prev => ({ ...prev, [k]: v }));
        setErrors(prev => { const n = { ...prev }; delete n[k]; return n; });
    };

    const openSession = (session: any) => {
        if (!session?.token) return;
        try { localStorage.setItem(TOKEN_KEY.attendee, session.token); } catch { /* modo privado */ }
        rememberProfile('attendee', { name: session.name || null, email: session.email || null });
        emitSessionChange();
        emitLoginSuccess({ realm: 'attendee' });
    };

    const submit = async () => {
        setBanner(null);
        const errs: Record<string, string> = {};
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errs.email = 'Escribe un correo válido.';
        if (!f.password) errs.password = 'Escribe tu contraseña.';
        if (mode === 'create') {
            if (!f.firstName.trim()) errs.firstName = 'Escribe tus nombres.';
            if (!f.lastName.trim()) errs.lastName = 'Escribe tus apellidos.';
            const p = f.password ? passwordProblem(f.password) : null;
            if (p) errs.password = p;
            if (f.password !== f.passwordConfirm) errs.passwordConfirm = 'Las contraseñas no coinciden.';
            if (!f.acceptTerms) errs.acceptTerms = 'Acepta los términos de uso.';
            if (!f.acceptData) errs.acceptData = 'Autoriza el tratamiento de tus datos personales.';
            if (!f.declaresRepresentation) errs.declaresRepresentation = 'Declara que estás autorizado por tu club.';
            if (!position) errs.position = 'Selecciona tu cargo.';
        }
        setErrors(errs);
        if (Object.keys(errs).length) return;

        setBusy(true);
        try {
            const { res, data } = await postJson('/district-clubs/self-service/access', {
                mode, district: districtNumber, email: f.email.trim(), password: f.password, passwordConfirm: f.passwordConfirm,
                firstName: f.firstName.trim(), lastName: f.lastName.trim(), phone: f.phone.trim(),
                acceptTerms: f.acceptTerms, acceptData: f.acceptData, declaresRepresentation: f.declaresRepresentation,
                website: f.website,
            });
            if (res.ok && data.ok && data.session?.token) {
                openSession(data.session);
                setF(prev => ({ ...prev, password: '', passwordConfirm: '' }));
                toast.success(data.message || 'Ingresaste con tu cuenta.');
                return;
            }
            if (data.fieldErrors) setErrors(data.fieldErrors);
            if (data.status === 'exists') { setMode('login'); setBanner({ tone: 'warn', text: data.error }); return; }
            if (data.status === 'needs_password') { setBanner({ tone: 'warn', text: data.error }); return; }
            setBanner({ tone: 'error', text: data.error || 'No pudimos completar el acceso.' });
        } catch {
            setBanner({ tone: 'error', text: 'No hubo respuesta del servidor. Revisa tu conexión e inténtalo de nuevo: tu formulario sigue aquí.' });
        } finally { setBusy(false); }
    };

    const bridge = async () => {
        if (!other) return;
        setBusy(true);
        try {
            const token = localStorage.getItem(TOKEN_KEY[other.realm]);
            const { res, data } = await postJson('/district-clubs/self-service/session', {}, token);
            if (res.ok && data.ok && data.session) { openSession(data.session); toast.success('Continuaste con tu sesión.'); }
            else setBanner({ tone: 'warn', text: 'No pudimos usar esa sesión. Ingresa con tu correo y contraseña.' });
        } catch { setBanner({ tone: 'error', text: 'No hubo respuesta del servidor.' }); }
        finally { setBusy(false); }
    };

    const positionSelect = (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
                <label className={label}>Cargo dentro del club <span className="text-red-500">*</span></label>
                <select value={position} onChange={e => onPositionChange(e.target.value, positionOther)} className={field}>
                    <option value="">Selecciona tu cargo…</option>
                    {positions.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
                {errors.position && <p className="text-[11px] text-red-600 mt-1">{errors.position}</p>}
            </div>
            {position === 'otro' && (
                <div>
                    <label className={label}>¿Cuál?</label>
                    <input value={positionOther} maxLength={80} onChange={e => onPositionChange('otro', e.target.value)} className={field} placeholder="Ej. Coordinador de comunicaciones" />
                </div>
            )}
        </div>
    );

    const err = (k: string) => errors[k] ? <p className="text-[11px] text-red-600 mt-1">{errors[k]}</p> : null;

    return (
        <div className="space-y-5" id="seccion-cuenta">
            <div className="flex items-center gap-2 pb-2 border-b border-gray-100">
                <span className="px-2.5 py-1 bg-rotary-blue/10 text-rotary-blue font-black text-xs rounded-lg uppercase tracking-wider">Sección C</span>
                <h4 className="text-sm font-black text-gray-800 uppercase tracking-wider">Cuenta de acceso y autogestión</h4>
            </div>

            {attendee ? (
                <div className="border border-emerald-100 bg-emerald-50/60 rounded-2xl p-5 space-y-4">
                    <div className="flex items-start gap-3">
                        <UserCircle2 className="w-9 h-9 text-emerald-700 shrink-0" />
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-gray-900">Estás usando tu cuenta de Club Platform</p>
                            <p className="text-xs text-gray-600 truncate">{attendee.name ? `${attendee.name} · ` : ''}{attendee.email}</p>
                            <p className="text-xs text-gray-600 mt-1">Tu formulario se guarda en tu cuenta y podrás continuarlo y consultar su estado desde <a href={MI_CLUB_PATH} className="font-bold text-rotary-blue underline">Mi Club</a>.</p>
                        </div>
                        <button type="button" onClick={() => forgetSession('attendee')} className="text-xs font-bold text-gray-500 hover:text-gray-800 inline-flex items-center gap-1">
                            <LogOut className="w-3.5 h-3.5" /> Usar otra cuenta
                        </button>
                    </div>
                    {positionSelect}
                    <p className="text-[11px] text-gray-500 flex items-start gap-1.5"><ShieldCheck className="w-3.5 h-3.5 mt-0.5 shrink-0" />Enviar el formulario no te da acceso al club: el administrador distrital revisa y aprueba tu representación.</p>
                </div>
            ) : (
                <div className="border border-gray-200 rounded-2xl p-5 space-y-5">
                    <div>
                        <h5 className="text-base font-extrabold text-gray-900">Administra la identidad digital de tu club</h5>
                        <p className="text-xs text-gray-600 mt-1 leading-relaxed">
                            Crea tu cuenta para guardar este formulario, continuarlo después y, una vez el distrito apruebe tu representación, mantener actualizada la información de tu club.
                            {config.authMode === 'required' ? ' En este distrito la cuenta es necesaria para enviar la solicitud.' : ' Es opcional: también puedes enviar sin cuenta.'}
                        </p>
                    </div>

                    {other && (
                        <button type="button" onClick={bridge} disabled={busy} className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-rotary-blue text-rotary-blue text-xs font-bold hover:bg-rotary-blue/5 inline-flex items-center gap-2">
                            <LogIn className="w-4 h-4" /> Continuar con mi sesión ({other.email})
                        </button>
                    )}

                    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Cuenta de acceso">
                        {config.allowAccountCreation && (
                            <button type="button" role="radio" aria-checked={mode === 'create'} onClick={() => { setMode('create'); setBanner(null); }}
                                className={`p-3 rounded-xl border-2 text-left text-xs font-bold inline-flex items-center gap-2 ${mode === 'create' ? 'border-rotary-blue bg-rotary-blue/5 text-rotary-blue' : 'border-gray-100 text-gray-600'}`}>
                                <UserPlus className="w-4 h-4" /> Crear una cuenta
                            </button>
                        )}
                        {config.integratedLogin && (
                            <button type="button" role="radio" aria-checked={mode === 'login' || !config.allowAccountCreation} onClick={() => { setMode('login'); setBanner(null); }}
                                className={`p-3 rounded-xl border-2 text-left text-xs font-bold inline-flex items-center gap-2 ${mode === 'login' || !config.allowAccountCreation ? 'border-rotary-blue bg-rotary-blue/5 text-rotary-blue' : 'border-gray-100 text-gray-600'}`}>
                                <LogIn className="w-4 h-4" /> Ya tengo una cuenta
                            </button>
                        )}
                    </div>

                    {banner && (
                        <div className={`text-xs rounded-xl p-3 border ${banner.tone === 'error' ? 'bg-red-50 border-red-200 text-red-700' : banner.tone === 'warn' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
                            {banner.text}
                        </div>
                    )}

                    {/* Trampa para robots: oculta para las personas. */}
                    <input type="text" name="website" tabIndex={-1} autoComplete="off" value={f.website} onChange={e => set('website', e.target.value)} className="hidden" aria-hidden="true" />

                    {mode === 'create' && config.allowAccountCreation ? (
                        <div className="space-y-4">
                            <p className="text-[11px] text-gray-500">Estos son <strong>tus</strong> datos personales; los del club van en la Sección B.</p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div><label className={label}>Nombres <span className="text-red-500">*</span></label><input value={f.firstName} onChange={e => set('firstName', e.target.value)} className={field} autoComplete="given-name" />{err('firstName')}</div>
                                <div><label className={label}>Apellidos <span className="text-red-500">*</span></label><input value={f.lastName} onChange={e => set('lastName', e.target.value)} className={field} autoComplete="family-name" />{err('lastName')}</div>
                                <div><label className={label}>Correo personal <span className="text-red-500">*</span></label><input type="email" value={f.email} onChange={e => set('email', e.target.value)} className={field} autoComplete="email" />{err('email')}</div>
                                <div><label className={label}>Teléfono</label><input type="tel" value={f.phone} onChange={e => set('phone', e.target.value)} className={field} autoComplete="tel" /></div>
                            </div>
                            {positionSelect}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={label}>Contraseña <span className="text-red-500">*</span></label>
                                    <div className="relative">
                                        <input type={showPassword ? 'text' : 'password'} value={f.password} onChange={e => set('password', e.target.value)} className={`${field} pr-10`} autoComplete="new-password" />
                                        <button type="button" onClick={() => setShowPassword(v => !v)} className="absolute right-3 top-3 text-gray-400" aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>{showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
                                    </div>
                                    {err('password') || <p className="text-[11px] text-gray-400 mt-1">Mínimo 8 caracteres, con letras y números.</p>}
                                </div>
                                <div><label className={label}>Confirmar contraseña <span className="text-red-500">*</span></label><input type={showPassword ? 'text' : 'password'} value={f.passwordConfirm} onChange={e => set('passwordConfirm', e.target.value)} className={field} autoComplete="new-password" />{err('passwordConfirm')}</div>
                            </div>
                            <div className="space-y-2">
                                {([
                                    ['acceptTerms', 'Acepto los términos de uso de Club Platform.'],
                                    ['acceptData', 'Autorizo el tratamiento de mis datos personales para administrar mi cuenta y mi vínculo con el club.'],
                                    ['declaresRepresentation', 'Declaro que pertenezco al club y estoy autorizado para gestionar su información. Entiendo que el distrito verificará mi representación.'],
                                ] as const).map(([k, text]) => (
                                    <div key={k}>
                                        <label className="flex items-start gap-2.5 cursor-pointer text-xs text-gray-700">
                                            <input type="checkbox" checked={f[k] as boolean} onChange={e => set(k, e.target.checked)} className="w-4 h-4 mt-0.5 rounded border-gray-300 text-rotary-blue" />
                                            <span>{text}</span>
                                        </label>
                                        {err(k)}
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div><label className={label}>Correo</label><input type="email" value={f.email} onChange={e => set('email', e.target.value)} className={field} autoComplete="username" />{err('email')}</div>
                                <div>
                                    <label className={label}>Contraseña</label>
                                    <input type="password" value={f.password} onChange={e => set('password', e.target.value)} className={field} autoComplete="current-password"
                                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} />
                                    {err('password')}
                                </div>
                            </div>
                            <p className="text-[11px] text-gray-500">Sirve la cuenta con la que te inscribes a eventos, la del panel del sitio o la del portal anterior de clubes.
                                {' '}<button type="button" className="font-bold text-rotary-blue underline" onClick={() => openLoginModal({ mode: 'forgot', email: f.email.trim() || undefined, reason: 'Recupera tu contraseña: tu formulario seguirá en esta página.' })}>Olvidé mi contraseña</button>
                            </p>
                        </div>
                    )}

                    <button type="button" onClick={submit} disabled={busy}
                        className="w-full sm:w-auto px-6 py-3 rounded-xl bg-rotary-blue hover:bg-blue-900 text-white text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60">
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : (mode === 'create' ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />)}
                        {mode === 'create' && config.allowAccountCreation ? 'Crear mi cuenta y continuar' : 'Iniciar sesión y continuar'}
                    </button>
                </div>
            )}

            {config.historicalRecovery && (
                <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 flex items-start gap-3">
                    <History className="w-5 h-5 text-gray-500 shrink-0 mt-0.5" />
                    <div className="text-xs text-gray-700 leading-relaxed">
                        <strong>¿Ya registraste la información de tu club?</strong> Recupera tu registro anterior desde tu panel: te enviaremos un enlace al correo con que lo enviaste.
                        {' '}<a href={`${MI_CLUB_PATH}&accion=recuperar`} className="font-bold text-rotary-blue underline">Recuperar mi registro anterior</a>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ClubAccountSection;
