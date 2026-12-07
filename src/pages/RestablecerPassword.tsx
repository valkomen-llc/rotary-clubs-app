// ════════════════════════════════════════════════════════════════════
// Restablecer contraseña — /restablecer?token=…
// v4.932.0 · UNIVERSAL desde v4.1440.0
//
// Es la ÚNICA página de restablecimiento de la plataforma. El enlace del
// correo AUTH_PASSWORD_RESET llega aquí, en el dominio del sitio donde se pidió
// (rotary4281.org/restablecer?token=…), sea cual sea el módulo de origen
// (Directorio, eventos, Feria, panel). Al terminar, la persona vuelve a la
// página donde estaba —el formulario del club, su panel—, nunca a otro módulo.
//
// Abrir la página NO consume el enlace (los antivirus de correo lo abren):
// sólo «Guardar nueva contraseña». Los enlaces de versiones anteriores
// (JWT de /auth/forgot) siguen funcionando hasta vencer.
//
// Es PÚBLICA a propósito y no se indexa (`PRIVATE_PREFIXES` del SEO).
// ⚠️ NO DICE SI EL CORREO EXISTE.
// ════════════════════════════════════════════════════════════════════
import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, Mail, CheckCircle2, Loader2, Eye, EyeOff, AlertTriangle, Check } from 'lucide-react';
import { PASSWORD_MIN } from '../lib/institutionalAccess';
import { leerJson } from '../lib/leerJson';
import { requestAccessRecovery, rememberPendingLogin, RESEND_COOLDOWN_SECONDS } from '../lib/accessRecovery';

const API = (import.meta as any).env?.VITE_API_URL || '/api';
const UNIFIED_TOKEN = /^[A-Za-z0-9_-]{40,64}$/;

type Estado =
    | { kind: 'checking' }
    | { kind: 'form' }
    | { kind: 'invalid'; message: string }
    | { kind: 'done'; message: string }
    | { kind: 'request' };

const postJson = async (path: string, body: unknown) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
        const r = await fetch(`${API}${path}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body), signal: ctrl.signal,
        });
        const { data } = await leerJson<any>(r);
        return { ok: r.ok, data: data || {} };
    } finally { clearTimeout(timer); }
};

const passwordRules = (p: string, c: string) => [
    { ok: p.length >= PASSWORD_MIN, label: `Al menos ${PASSWORD_MIN} caracteres` },
    { ok: /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(p) && /\d/.test(p), label: 'Letras y al menos un número' },
    { ok: p.length > 0 && p === c, label: 'Las dos contraseñas coinciden' },
];

const inputCls = 'w-full px-4 py-3 pr-12 bg-gray-50 rounded-2xl outline-none focus:ring-2 focus:ring-sky-200';
const btnCls = 'mt-6 w-full py-3 bg-rotary-blue text-white text-sm font-bold rounded-2xl hover:bg-rotary-blue/90 transition-all disabled:opacity-50 flex items-center justify-center gap-2';

const RestablecerPassword: React.FC = () => {
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const token = params.get('token') || '';
    const unified = UNIFIED_TOKEN.test(token);

    const [estado, setEstado] = useState<Estado>(token ? (unified ? { kind: 'checking' } : { kind: 'form' }) : { kind: 'request' });
    const [siteName, setSiteName] = useState('');
    const [maskedEmail, setMaskedEmail] = useState('');
    const [returnPath, setReturnPath] = useState('/mi-inscripcion');
    const [accountEmail, setAccountEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [show, setShow] = useState(false);
    const [email, setEmail] = useState('');
    const [enviando, setEnviando] = useState(false);
    const [aviso, setAviso] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [resendIn, setResendIn] = useState(0);

    // El enlace se COMPRUEBA sin consumirlo.
    useEffect(() => {
        if (!unified) return;
        let vivo = true;
        postJson('/auth/recover/check', { token })
            .then(({ data }) => {
                if (!vivo) return;
                if (data.siteName) setSiteName(data.siteName);
                if (data.returnPath) setReturnPath(data.returnPath);
                if (data.valid) { setMaskedEmail(data.email || ''); setEstado({ kind: 'form' }); }
                else setEstado({ kind: 'invalid', message: data.message || 'Este enlace no es válido. Solicita uno nuevo para continuar.' });
            })
            .catch(() => vivo && setEstado({ kind: 'invalid', message: 'No pudimos comprobar el enlace. Revisa tu conexión y vuelve a abrirlo.' }));
        return () => { vivo = false; };
    }, [token, unified]);

    useEffect(() => {
        if (resendIn <= 0) return;
        const t = setTimeout(() => setResendIn(v => Math.max(0, v - 1)), 1000);
        return () => clearTimeout(t);
    }, [resendIn]);

    const pedirEnlace = async (e: React.FormEvent) => {
        e.preventDefault();
        if (resendIn > 0) return;
        setEnviando(true); setError(null);
        const out = await requestAccessRecovery(email, returnPath);
        setEnviando(false);
        if (!out.ok) { setError(out.error); return; }
        setAviso(out.message);
        setResendIn(out.cooldownSeconds || RESEND_COOLDOWN_SECONDS);
    };

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        const fallas = passwordRules(password, confirm).filter(r => !r.ok);
        if (fallas.length) { setError(fallas[0].label.replace(/^Al menos/, 'La contraseña necesita al menos')); return; }
        setEnviando(true);
        try {
            const { ok, data } = await postJson(unified ? '/auth/recover/complete' : '/auth/reset',
                { token, password, passwordConfirm: confirm });
            if (!ok) {
                if (['expired', 'used', 'superseded', 'invalid'].includes(data.reason)) {
                    setEstado({ kind: 'invalid', message: data.error });
                } else setError(data.error || 'No pudimos guardar tu contraseña.');
                return;
            }
            if (data.email) setAccountEmail(data.email);
            if (data.returnPath) setReturnPath(data.returnPath);
            setPassword(''); setConfirm('');
            setEstado({ kind: 'done', message: data.message || 'Tu contraseña se ha actualizado correctamente.' });
        } catch {
            setError('No hubo respuesta del servidor. Revisa tu conexión.');
        } finally {
            setEnviando(false);
        }
    };

    const iniciarSesion = () => {
        const destino = unified ? returnPath : '/';
        rememberPendingLogin(accountEmail, destino);
        navigate(destino);
    };

    const rules = passwordRules(password, confirm);

    return (
        <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4 py-12">
            <div className="w-full max-w-md bg-white border border-gray-200 rounded-[32px] shadow-sm p-8">
                {siteName && (
                    <p className="mb-5 text-center text-sm font-bold text-gray-700">{siteName}</p>
                )}

                {estado.kind === 'checking' && (
                    <div className="py-10 flex flex-col items-center gap-3 text-gray-500 text-sm">
                        <Loader2 className="w-6 h-6 animate-spin" /> Comprobando el enlace…
                    </div>
                )}

                {estado.kind === 'done' && (
                    <div className="text-center">
                        <div className="w-14 h-14 rounded-3xl bg-emerald-50 flex items-center justify-center mx-auto">
                            <CheckCircle2 className="w-7 h-7 text-emerald-600" />
                        </div>
                        <h1 className="mt-6 text-xl font-bold text-gray-900">Contraseña actualizada</h1>
                        <p className="mt-2 text-sm text-gray-600">{estado.message}</p>
                        <button onClick={iniciarSesion} className={btnCls}>Iniciar sesión</button>
                    </div>
                )}

                {estado.kind === 'invalid' && (
                    <div>
                        <div className="w-12 h-12 rounded-2xl bg-amber-50 flex items-center justify-center">
                            <AlertTriangle className="w-6 h-6 text-amber-600" />
                        </div>
                        <h1 className="mt-5 text-xl font-bold text-gray-900">El enlace ya no está disponible</h1>
                        <p className="mt-2 text-sm text-gray-600">{estado.message}</p>
                        <button onClick={() => { setEstado({ kind: 'request' }); setError(null); }} className={btnCls}>
                            Solicitar un nuevo enlace
                        </button>
                    </div>
                )}

                {estado.kind === 'form' && (
                    <form onSubmit={guardar}>
                        <div className="w-12 h-12 rounded-2xl bg-sky-100 flex items-center justify-center">
                            <Lock className="w-6 h-6 text-rotary-blue" />
                        </div>
                        <h1 className="mt-5 text-xl font-bold text-gray-900">Crea tu nueva contraseña</h1>
                        <p className="mt-2 text-sm text-gray-600">
                            {maskedEmail ? <>Cuenta: <strong>{maskedEmail}</strong>. </> : null}
                            El enlace sólo se puede usar una vez.
                        </p>

                        <label className="block mt-6">
                            <span className="text-xs font-bold text-gray-600">Nueva contraseña</span>
                            <span className="relative block mt-2">
                                <input type={show ? 'text' : 'password'} autoComplete="new-password" value={password}
                                    onChange={e => setPassword(e.target.value)} className={inputCls} />
                                <button type="button" onClick={() => setShow(v => !v)}
                                    aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-800">
                                    {show ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                                </button>
                            </span>
                        </label>
                        <label className="block mt-4">
                            <span className="text-xs font-bold text-gray-600">Confirmar nueva contraseña</span>
                            <input type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm}
                                onChange={e => setConfirm(e.target.value)} className={`mt-2 ${inputCls}`} />
                        </label>

                        <ul className="mt-4 space-y-1">
                            {rules.map(r => (
                                <li key={r.label} className={`flex items-center gap-2 text-xs ${r.ok ? 'text-emerald-700' : 'text-gray-500'}`}>
                                    <Check className={`w-3.5 h-3.5 ${r.ok ? 'opacity-100' : 'opacity-30'}`} /> {r.label}
                                </li>
                            ))}
                        </ul>

                        {error && <p className="mt-4 text-sm text-red-600" role="alert">{error}</p>}

                        <button type="submit" disabled={enviando || rules.some(r => !r.ok)} className={btnCls}>
                            {enviando && <Loader2 className="w-4 h-4 animate-spin" />}
                            Guardar nueva contraseña
                        </button>
                    </form>
                )}

                {estado.kind === 'request' && (
                    <form onSubmit={pedirEnlace}>
                        <div className="w-12 h-12 rounded-2xl bg-sky-100 flex items-center justify-center">
                            <Mail className="w-6 h-6 text-rotary-blue" />
                        </div>
                        <h1 className="mt-5 text-xl font-bold text-gray-900">Recupera tu acceso</h1>
                        <p className="mt-2 text-sm text-gray-600">
                            Introduce el correo electrónico asociado a tu cuenta. Te enviaremos un enlace seguro para establecer una nueva contraseña.
                        </p>

                        <label className="block mt-6">
                            <span className="text-xs font-bold text-gray-600">Correo electrónico</span>
                            <input type="email" autoComplete="username" value={email} required
                                onChange={e => setEmail(e.target.value)} placeholder="tucorreo@ejemplo.org"
                                className="mt-2 w-full px-4 py-3 bg-gray-50 rounded-2xl outline-none focus:ring-2 focus:ring-sky-200" />
                        </label>

                        {aviso && (
                            <p className="mt-4 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-2xl p-3">{aviso}</p>
                        )}
                        {error && <p className="mt-4 text-sm text-red-600" role="alert">{error}</p>}

                        <button type="submit" disabled={enviando || !email || resendIn > 0} className={btnCls}>
                            {enviando && <Loader2 className="w-4 h-4 animate-spin" />}
                            {aviso ? (resendIn > 0 ? `Reenviar enlace en ${resendIn} s` : 'Reenviar enlace') : 'Enviar enlace de recuperación'}
                        </button>
                        <div className="mt-4 flex flex-col items-center gap-2 text-[13px]">
                            <button type="button" onClick={() => { rememberPendingLogin(email, returnPath || '/', ''); navigate(returnPath || '/'); }} className="font-semibold text-gray-500 hover:text-gray-800">
                                Volver a iniciar sesión
                            </button>
                            <a href="/contacto" className="text-gray-400 hover:text-gray-700 underline">¿No recibes el correo? Contacta a soporte</a>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
};

export default RestablecerPassword;
