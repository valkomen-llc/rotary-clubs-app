import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Sparkles, Eye, EyeOff, Loader2, ArrowRight } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

export default function AppLogin() {
    const { login } = useAuth();
    const navigate = useNavigate();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const reauth = (() => { try { return new URLSearchParams(window.location.search).get('reauth') === '1'; } catch { return false; } })();
    const [reauthDone, setReauthDone] = useState(false);
    const LOGO_CACHE_KEY = 'cp_platform_logo';
    const cached = (() => { try { return JSON.parse(localStorage.getItem(LOGO_CACHE_KEY) || 'null'); } catch { return null; } })();
    const [platformLogo, setPlatformLogo] = useState<string | null>(cached?.url || null);
    const [platformLogoSize, setPlatformLogoSize] = useState<number>(cached?.size || 48);
    const [logoReady, setLogoReady] = useState(!!cached);

    const getApiUrl = () => {
        const envApi = import.meta.env.VITE_API_URL;
        if (envApi && envApi !== "/api") return envApi.replace(/\/$/, "");
        return `${window.location.origin}/api`;
    };

    useEffect(() => {
        const apiUrl = getApiUrl();
        fetch(`${apiUrl}/platform-config/logo`)
            .then(r => r.json())
            .then(data => {
                const url = data.url || null;
                const size = data.size || 48;
                setPlatformLogo(url);
                setPlatformLogoSize(size);
                try { localStorage.setItem(LOGO_CACHE_KEY, JSON.stringify({ url, size })); } catch { }
            })
            .catch(() => {})
            .finally(() => setLogoReady(true));
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            const apiUrl = import.meta.env.VITE_API_URL || '/api';
            const resp = await fetch(`${apiUrl}/auth/login`.replace(/\/+/g, '/').replace(':/', '://'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
            });
            const data = await resp.json();
            if (!resp.ok) {
                setError(data.error || 'Correo o contraseña incorrectos.');
                return;
            }
            login(data.token, data.user);
            // ── Reingreso desde una sesión vencida (v4.1406) ──
            //
            // La pestaña que se quedó sin sesión abrió ésta con `?reauth=1`.
            // El token nuevo ya está en `localStorage` y aquélla lo toma sola
            // (evento `storage`), así que acá no se navega al panel: se dice
            // que puede volver y se intenta cerrar esta pestaña.
            if (reauth) {
                setReauthDone(true);
                try { window.close(); } catch { /* el navegador puede negarse */ }
                return;
            }
            // ⚠️ EL DESTINO LO DECIDE EL SERVIDOR (v4.1093). Acá vivía un
            // `if (data.user?.role === 'editor')`, o sea una segunda verdad
            // sobre a dónde entra cada rol: la puerta del encabezado
            // (`/auth/session`) ya lo resolvía por su cuenta y las dos
            // contestaban cosas distintas sobre la misma persona. El respaldo
            // conserva lo de siempre para un servidor que todavía no lo mande.
            navigate(data.redirect || '/admin/dashboard');
        } catch {
            setError('Error de conexión. Por favor intenta de nuevo.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-rotary-concrete bg-gradient-to-br from-blue-50 to-white flex items-center justify-center p-6">
            <div className="w-full max-w-md">
                {/* Header */}
                <div className="text-center mb-8">
                    <div className="flex items-center justify-center gap-2.5 mb-4" style={{ minHeight: '40px' }}>
                        {platformLogo ? (
                            <img src={platformLogo} alt="ClubPlatform" style={{ height: platformLogoSize + 'px', width: 'auto', maxWidth: '320px' }} />
                        ) : (
                            <div className="flex flex-col items-center gap-2">
                                <img src="/images/platform_logo_premium.png" alt="ClubPlatform Premium" className="h-16 w-auto object-contain" />
                                <div className="flex items-center gap-2">
                                    <Sparkles className="w-4 h-4 text-amber-500" />
                                    <span className="font-black text-gray-900 text-xl">ClubPlatform</span>
                                </div>
                            </div>
                        )}
                    </div>
                    <h1 className="text-3xl font-normal text-gray-900 mb-2">Panel de Administración</h1>
                    <p className="text-gray-500">Accede al panel de control</p>
                </div>

                {/* Card */}
                <div className="bg-white rounded-3xl shadow-xl border border-gray-100 overflow-hidden">
                    <div className="bg-gradient-to-r from-gray-50 to-gray-50/50 px-8 py-5 border-b border-gray-100">
                        <h2 className="text-lg font-black text-gray-900">{reauth ? 'Renueva tu sesión' : 'Iniciar Sesión'}</h2>
                        <p className="text-xs text-gray-400 mt-0.5">
                            {reauth
                                ? 'Tu sesión venció. Al ingresar, la pestaña donde estabas sigue con lo que tenías en pantalla.'
                                : 'Ingresa tus credenciales para continuar'}
                        </p>
                    </div>

                    {reauthDone ? (
                        <div className="p-8 text-center space-y-2">
                            <p className="text-base font-black text-emerald-600">Sesión renovada</p>
                            <p className="text-sm text-gray-500">
                                Vuelve a la pestaña donde estabas y reintenta lo que falló. Esta pestaña ya se puede cerrar.
                            </p>
                        </div>
                    ) : (
                    <form onSubmit={handleSubmit} className="p-8 space-y-5">
                        <div>
                            <label className="block text-sm font-bold text-gray-700 mb-2">
                                Correo Electrónico
                            </label>
                            <input
                                type="email"
                                value={email}
                                onChange={e => setEmail(e.target.value)}
                                required
                                className="w-full px-4 py-3.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#013388]/20 focus:border-[#013388] transition-all"
                                placeholder="admin@tuclub.org"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-bold text-gray-700 mb-2">
                                Contraseña
                            </label>
                            <div className="relative">
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    value={password}
                                    onChange={e => setPassword(e.target.value)}
                                    required
                                    className="w-full px-4 py-3.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#013388]/20 focus:border-[#013388] transition-all pr-12"
                                    placeholder="••••••••"
                                />
                                <button type="button" onClick={() => setShowPassword(v => !v)}
                                    className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors">
                                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                            </div>
                        </div>

                        {error && (
                            <div className="bg-red-50 border border-red-100 text-red-600 text-sm px-4 py-3 rounded-xl">
                                {error}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full flex items-center justify-center gap-2 bg-[#019fcb] text-white font-bold py-3.5 rounded-xl hover:bg-[#017da3] transition-all shadow-lg shadow-blue-900/20 disabled:opacity-60 text-sm"
                        >
                            {loading
                                ? <><Loader2 className="w-4 h-4 animate-spin" /> Ingresando...</>
                                : <>Ingresar al Panel <ArrowRight className="w-4 h-4" /></>
                            }
                        </button>

                        <div className="text-center pt-2">
                            <p className="text-gray-400 text-xs">
                                ¿Aún no tienes cuenta?{' '}
                                <Link to="/registro" className="text-[#019fcb] font-bold hover:underline">
                                    Crear website
                                </Link>
                            </p>
                        </div>
                    </form>
                    )}
                </div>

                <p className="text-center text-gray-400 text-[11px] mt-6">
                    © {new Date().getFullYear()} ClubPlatform — Plataforma de marketing digital para Rotary · Por <a href="https://app.clubplatform.org/" target="_blank" rel="noopener noreferrer" className="font-bold hover:text-gray-600 transition-colors">Club Platform for Rotary</a>
                </p>
            </div>
        </div>
    );
}
