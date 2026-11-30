import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import logoIRM from "@/assets/logo-imr-gris.png";
import logoAC from "@/assets/logo-ac-recicladores.png";

interface NavigationProps {
  /** Se conserva por compatibilidad; no hay avisos que mostrar en la barra */
  showBell?: boolean;
}

const Navigation = (_props: NavigationProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { logout, user, roleLabel } = useEcoMetrics();
  const [menuOpen, setMenuOpen] = useState(false);

  const isAdmin = user?.email && (roleLabel === "Administrador" || roleLabel === "Admin" || roleLabel === "Dirección");

  // El menú sigue el orden del trabajo: capturar, revisar, consultar, reportar
  const links = [
    { to: "/capture", label: "Captura" },
    { to: "/registros", label: "Registros" },
    { to: "/dashboard", label: "Dashboard" },
    { to: "/reportes", label: "Reportes" },
    { to: "/tracking-dashboard", label: "Tracking" },
    ...(isAdmin ? [{ to: "/admin/tokens", label: "Tokens" }] : []),
  ];

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <>
      {/* Cabecera compacta: marca y cuenta */}
      <div className="irm-light bg-card border-b border-border no-print">
        <div className="irm-page !pb-0 h-[76px] flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-3 min-w-0" aria-label="IRM Circular Intelligence, ir al inicio">
            <img src={logoIRM} alt="IRM Circular Intelligence" className="h-12 sm:h-16 w-auto object-contain shrink-0" />
            <span className="hidden lg:block pl-3 border-l border-border text-[13px] font-medium text-muted-foreground leading-tight">
              Circular Intelligence
            </span>
          </Link>
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={logoAC}
              alt="Asociación de Recicladores del Estado de Querétaro A.C."
              className="h-12 sm:h-16 w-auto object-contain shrink-0"
            />
            <div className="hidden md:flex flex-col items-end leading-tight min-w-0 pl-3 border-l border-border">
              <span className="text-[13px] font-medium truncate max-w-[220px]">{user?.email ?? "Usuario"}</span>
              <span className="text-xs text-muted-foreground">{roleLabel}</span>
            </div>
            <button onClick={handleLogout} className="irm-btn irm-btn-secondary irm-btn-sm">
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>

      {/* Navegación de módulos */}
      <nav className="sticky top-0 z-50 bg-nav text-nav-foreground no-print" aria-label="Módulos">
        <div className="irm-page !pb-0">
          <div className="hidden md:flex items-stretch h-11 -mx-3">
            {links.map(l => {
              const isActive = location.pathname === l.to;
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex items-center px-3.5 text-sm focus-visible:outline-white ${
                    isActive ? "text-nav-foreground font-semibold" : "text-nav-foreground/70 hover:text-nav-foreground"
                  }`}
                >
                  {l.label}
                  {isActive && <span className="absolute left-3.5 right-3.5 bottom-0 h-[2px] bg-nav-foreground" />}
                </Link>
              );
            })}
          </div>

          {/* Móvil: menú desplegable */}
          <div className="md:hidden flex items-center justify-between h-11">
            <span className="text-sm font-semibold">
              {links.find(l => l.to === location.pathname)?.label ?? "Menú"}
            </span>
            <button
              type="button"
              onClick={() => setMenuOpen(o => !o)}
              aria-expanded={menuOpen}
              aria-controls="irm-mobile-menu"
              className="h-11 px-3 -mr-3 text-sm font-medium flex items-center gap-2 focus-visible:outline-white"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
              {menuOpen ? "Cerrar" : "Módulos"}
            </button>
          </div>
          {menuOpen && (
            <ul id="irm-mobile-menu" className="md:hidden border-t border-nav-foreground/15 pb-2">
              {links.map(l => {
                const isActive = location.pathname === l.to;
                return (
                  <li key={l.to}>
                    <Link
                      to={l.to}
                      onClick={() => setMenuOpen(false)}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex items-center min-h-[44px] text-[15px] border-l-2 pl-3 ${
                        isActive ? "border-nav-foreground font-semibold" : "border-transparent text-nav-foreground/75"
                      }`}
                    >
                      {l.label}
                    </Link>
                  </li>
                );
              })}
              <li className="pt-2 mt-1 border-t border-nav-foreground/15 text-xs text-nav-foreground/70 pl-3">
                {user?.email} · {roleLabel}
              </li>
            </ul>
          )}
        </div>
      </nav>
    </>
  );
};

export default Navigation;
