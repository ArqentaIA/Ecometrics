import { useState } from "react";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import { useNavigate } from "react-router-dom";
import logoImr from "@/assets/logo-imr.png";
import logoAC from "@/assets/logo-ac-recicladores.png";

const Login = () => {
  const { login } = useEcoMetrics();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const result = await login(email, password);
    if (result.error) {
      setError(result.error);
      setLoading(false);
    } else {
      navigate("/");
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <div className="h-1.5 bg-nav" />
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-[400px]">
          <div className="irm-panel p-7">
            <div className="irm-light bg-card flex items-center justify-between gap-4 mb-6 px-4 py-3 rounded-[3px]">
              <img src={logoImr} alt="IRM Circular Intelligence" className="h-20 w-auto object-contain" />
              <img src={logoAC} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-20 w-auto object-contain" />
            </div>
            <h1 className="text-[26px] leading-tight font-semibold">Acceso a la plataforma</h1>
            <p className="text-sm text-muted-foreground mt-1 mb-6">IRM Circular Intelligence</p>

            {error && (
              <div className="irm-alert irm-alert-danger mb-4" role="alert">{error}</div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="irm-label" htmlFor="login-email">Correo electrónico</label>
                <input id="login-email" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)}
                  className="irm-input" placeholder="usuario@empresa.com" required />
              </div>
              <div>
                <label className="irm-label" htmlFor="login-password">Contraseña</label>
                <div className="flex gap-2">
                  <input id="login-password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password}
                    onChange={e => setPassword(e.target.value)} className="irm-input" required />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} aria-pressed={showPassword}
                    className="irm-btn irm-btn-secondary shrink-0">
                    {showPassword ? "Ocultar" : "Mostrar"}
                  </button>
                </div>
              </div>
              <button type="submit" disabled={loading} className="irm-btn irm-btn-primary w-full !min-h-[44px]">
                {loading ? "Verificando…" : "Iniciar sesión"}
              </button>
            </form>

            <p className="text-xs text-muted-foreground mt-5 pt-4 border-t border-rule">
              El registro es cerrado. Para obtener acceso o restablecer su contraseña, solicítelo al administrador de la plataforma.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Login;
