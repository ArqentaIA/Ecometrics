import React, { createContext, useContext, useState, useMemo, useCallback, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User, Session } from "@supabase/supabase-js";
import { toast } from "@/hooks/use-toast";
import {
  CatalogMaterial,
  CalculatedKPIs,
  VersionedFactor,
  calculateIndicators,
  buildCaptureSnapshot,
  esPorPieza,
  resolveDraftPrice,
} from "@/lib/calculationEngine";
import { useUserRole, type AppRole, type RolePermissions } from "@/hooks/useUserRole";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
export interface MaterialEntry {
  material: CatalogMaterial;
  kg: number;
  kpis: CalculatedKPIs;
  isConfirmed: boolean;
}

export interface KPITotals {
  arboles: number;
  co2: number;
  energia: number;
  agua: number;
  kgBrutos: number;
  kgNetos: number;
  economicImpact: number;
  /** Cantidad registrada por pieza (no participa en kg) */
  piezas?: number;
}

/** Borrador de una NUEVA operación. opId es su identidad estable: se conserva en reintentos. */
interface Draft {
  kg: number;
  /** undefined = sin tocar (precio de catálogo) · null = pendiente · número = capturado */
  cost?: number | null;
  proveedor: string;
  opId: string;
}

const PENDING_KEY = "ecometrics_pending_captures";
const newOpId = () => crypto.randomUUID();
/** Clave única violada: la operación ya estaba guardada (reintento). */
export const isAlreadySaved = (err: { code?: string } | null | undefined) => err?.code === "23505";

interface EcoMetricsState {
  isLoggedIn: boolean;
  user: User | null;
  userRole: AppRole | null;
  roleLabel: string;
  permissions: RolePermissions;
  roleLoading: boolean;
  login: (email: string, password: string) => Promise<{ error: string | null }>;
  logout: () => Promise<void>;
  currentMonth: number;
  currentYear: number;
  setCurrentMonth: (m: number) => void;
  setCurrentYear: (y: number) => void;
  catalog: CatalogMaterial[];
  catalogLoading: boolean;
  versionedFactors: Record<string, VersionedFactor>;
  materialEntries: MaterialEntry[];
  setMaterialKg: (code: string, kg: number) => void;
  setCostPerKg: (code: string, cost: number | null) => void;
  costPerKgMap: Record<string, number | null>;
  proveedorMap: Record<string, string>;
  setProveedor: (code: string, proveedor: string) => void;
  clearAll: () => void;
  kpiTotals: KPITotals;
  totalKg: number;
  refreshData: () => void;
  lastUpdated: Date;
  captureVersion: number;
  savingCapture: boolean;
  saveCapture: (code: string) => Promise<{ error: string | null }>;
  selectedClienteId: string | null;
  setSelectedClienteId: (id: string | null) => void;
  pendingIncidencias: number;
  loadCaptures: () => Promise<void>;
  /** Clave del alcance activo de captura: cliente + año + mes */
  captureScopeKey: string;
}

const EcoMetricsContext = createContext<EcoMetricsState | null>(null);

const EMPTY_TOTALS: KPITotals = { arboles: 0, co2: 0, energia: 0, agua: 0, kgBrutos: 0, kgNetos: 0, economicImpact: 0 };

export function EcoMetricsProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth());
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());
  // Borradores de nuevas operaciones, separados por cliente + periodo
  const [drafts, setDrafts] = useState<Record<string, Record<string, Draft>>>({});
  const inFlight = React.useRef<Set<string>>(new Set());
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [savingCapture, setSavingCapture] = useState(false);
  const [captureVersion, setCaptureVersion] = useState(0);
  // Cliente activo de captura (Fase 2 — trazabilidad). Sin autoselección.
  const [selectedClienteId, setSelectedClienteId] = useState<string | null>(null);
  const [pendingIncidencias, setPendingIncidencias] = useState(0);

  // Catalog state
  const [catalog, setCatalog] = useState<CatalogMaterial[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);

  // Versioned factors (keyed by material_code → active factor)
  const [versionedFactors, setVersionedFactors] = useState<Record<string, VersionedFactor>>({});

  // ─── Auth ───
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session: Session | null) => {
        setUser(session?.user ?? null);
        setSessionReady(true);
      }
    );
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setSessionReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  // ─── Auto-logout after 5 min of inactivity ───
  useEffect(() => {
    if (!user) return;

    const INACTIVITY_TIMEOUT = 5 * 60 * 1000; // 5 minutes
    let timer: ReturnType<typeof setTimeout>;

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await supabase.auth.signOut();
        setDrafts({});
      }, INACTIVITY_TIMEOUT);
    };

    const events: Array<keyof WindowEventMap> = ["mousedown", "keydown", "mousemove", "touchstart", "scroll"];
    events.forEach(e => window.addEventListener(e, resetTimer));
    resetTimer();

    return () => {
      clearTimeout(timer);
      events.forEach(e => window.removeEventListener(e, resetTimer));
    };
  }, [user]);

  const isLoggedIn = !!user;
  const { role: userRole, roleLabel, permissions, loading: roleLoading } = useUserRole(user);

  // ─── Auto-sync pending captures from localStorage ───
  useEffect(() => {
    if (!user) return;
    const pending = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]");
    if (pending.length === 0) return;

    (async () => {
      const stillPending: any[] = [];
      let incidencias = 0;
      for (const item of pending) {
        const { _failedAt, _error, _incidencia, ...snapshot } = item;
        // Entradas antiguas sin cliente_id NO se sincronizan silenciosamente.
        if (!snapshot.cliente_id) {
          incidencias++;
          stillPending.push({ ...item, _incidencia: "SIN_CLIENTE_ID" });
          continue;
        }
        const { error } = await supabase.from("material_captures").insert(snapshot as any);
        // Si ya existe con la misma identidad, se guardó antes: no se duplica.
        if (error && !isAlreadySaved(error)) {
          stillPending.push(item);
        }
      }
      setPendingIncidencias(incidencias);
      if (incidencias > 0) {
        toast({
          title: "Capturas locales sin cliente",
          description: `${incidencias} captura(s) pendiente(s) no tienen cliente asignado y NO se sincronizaron. Requieren resolución manual.`,
          variant: "destructive",
        });
      }
      if (stillPending.length === 0) {
        localStorage.removeItem(PENDING_KEY);
        toast({ title: "Capturas pendientes sincronizadas", description: `${pending.length} captura(s) guardada(s) exitosamente.` });
        setCaptureVersion(v => v + 1);
      } else {
        localStorage.setItem(PENDING_KEY, JSON.stringify(stillPending));
        if (stillPending.length < pending.length) {
          toast({ title: "Sincronización parcial", description: `${pending.length - stillPending.length} captura(s) sincronizada(s). ${stillPending.length} aún pendiente(s).` });
          setCaptureVersion(v => v + 1);
        }
      }
    })();
  }, [user]);

  const login = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? error.message : null };
  }, []);

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
    setDrafts({});
  }, []);

  // ─── Load Catalog + Versioned Factors (Rule 2, 5, 14) ───
  // Fetch ALL active materials without filtering by impact flags.
  // No cache — fresh fetch on every mount.
  useEffect(() => {
    async function loadCatalogAndFactors() {
      setCatalogLoading(true);

      const [catalogRes, factorsRes] = await Promise.all([
        supabase
          .from("material_catalog")
          .select("*")
          .eq("is_active", true)
          .order("code"),
        supabase
          .from("material_factors")
          .select("*")
          .eq("activo", true)
          .order("version", { ascending: false }),
      ]);

      if (catalogRes.error) {
        console.error("Error loading catalog:", catalogRes.error);
        setCatalogLoading(false);
        return;
      }

      const loadedCatalog = (catalogRes.data ?? []) as unknown as CatalogMaterial[];

      // ── AUDIT CAPA 1: Respuesta cruda de BD ──
      console.log("AUDIT_DB_READ", {
        total: loadedCatalog.length,
        materiales: loadedCatalog.map(m => ({
          id: m.code,
          nombre: m.name,
          activo: (m as any).is_active,
        })),
      });

      setCatalog(loadedCatalog);

      // ── AUDIT CAPA 2: Estado asignado al Provider ──
      console.log("AUDIT_PROVIDER_STATE", {
        total: loadedCatalog.length,
        materiales: loadedCatalog.map(m => ({
          id: m.code,
          nombre: m.name,
          activo: (m as any).is_active,
        })),
      });

      // Build map: material_code → latest active factor
      const factorMap: Record<string, VersionedFactor> = {};
      (factorsRes.data ?? []).forEach((f: any) => {
        if (!factorMap[f.material_code]) {
          factorMap[f.material_code] = f as VersionedFactor;
        }
      });
      setVersionedFactors(factorMap);

      setCatalogLoading(false);
    }
    if (!sessionReady) return;
    if (user) {
      loadCatalogAndFactors();
    } else {
      setCatalog([]);
      setVersionedFactors({});
      setCatalogLoading(false);
    }
  }, [sessionReady, user]);

  // ─── Alcance de captura: cliente + periodo ───
  const captureScopeKey = `${selectedClienteId ?? "sin-cliente"}|${currentYear}|${currentMonth}`;
  const scopeDrafts = useMemo(() => drafts[captureScopeKey] ?? {}, [drafts, captureScopeKey]);

  const patchDraft = useCallback((code: string, patch: Partial<Draft>) => {
    setDrafts(prev => {
      const scope = prev[captureScopeKey] ?? {};
      const current = scope[code] ?? { kg: 0, proveedor: "", opId: newOpId() };
      return { ...prev, [captureScopeKey]: { ...scope, [code]: { ...current, ...patch } } };
    });
  }, [captureScopeKey]);

  /** La pantalla de captura siempre crea operaciones nuevas; esto solo avisa a las demás vistas. */
  const loadCaptures = useCallback(async () => {
    setLastUpdated(new Date());
    setCaptureVersion(v => v + 1);
  }, []);

  // ─── Setters ───
  const setMaterialKg = useCallback((code: string, kg: number) => patchDraft(code, { kg }), [patchDraft]);
  const setCostPerKg = useCallback((code: string, cost: number | null) => patchDraft(code, { cost }), [patchDraft]);
  const setProveedor = useCallback((code: string, proveedor: string) => patchDraft(code, { proveedor }), [patchDraft]);

  const clearAll = useCallback(() => {
    setDrafts(prev => ({ ...prev, [captureScopeKey]: {} }));
  }, [captureScopeKey]);

  const costPerKgMap: Record<string, number | null> = useMemo(() => {
    const map: Record<string, number | null> = {};
    catalog.forEach(m => { map[m.code] = resolveDraftPrice(scopeDrafts[m.code]?.cost, m.default_cost_per_kg); });
    return map;
  }, [catalog, scopeDrafts]);

  const proveedorMap: Record<string, string> = useMemo(() => {
    const map: Record<string, string> = {};
    Object.entries(scopeDrafts).forEach(([code, d]) => { if (d.proveedor) map[code] = d.proveedor; });
    return map;
  }, [scopeDrafts]);

  // ─── Save Capture (with full snapshot + versioned factors) ───
  const saveCapture = useCallback(async (code: string) => {
    if (!user) return { error: "No autenticado" };
    const material = catalog.find(m => m.code === code);
    if (!material) return { error: "Material no encontrado en catálogo" };

    const draft = scopeDrafts[code];
    const kg = draft?.kg ?? 0;
    const cost = costPerKgMap[code] ?? null;
    const porPieza = esPorPieza(material);

    // Validations
    if (kg <= 0) return { error: porPieza ? "La cantidad de piezas debe ser mayor a cero" : "El peso capturado debe ser mayor a cero" };
    if (porPieza && !Number.isInteger(kg)) return { error: "Las piezas deben capturarse en números enteros" };
    if (cost !== null && cost < 0) return { error: "El precio no puede ser negativo" };
    if (!porPieza && (material.default_yield <= 0 || material.default_yield > 1))
      return { error: "Rendimiento no válido para este material" };

    const prov = draft?.proveedor ?? "";
    if (!prov) return { error: "Debe seleccionar un proveedor" };

    // Fase 2 — trazabilidad por cliente: obligatorio y explícito
    if (!selectedClienteId) return { error: "Debe seleccionar un cliente antes de confirmar la captura" };

    // Identidad estable de la operación: doble clic o reintento no crean otra fila
    const opId = draft.opId;
    if (inFlight.current.has(opId)) return { error: "Esta operación ya se está guardando" };
    inFlight.current.add(opId);

    // Get active versioned factor
    const factor = versionedFactors[code] ?? null;

    // NOTE: Factor validation removed — missing factors result in KPI=0,
    // not a blocked confirmation. This allows SUERO and similar materials
    // to confirm even when environmental factors are pending.

    setSavingCapture(true);
    try {
      const snapshot = {
        ...buildCaptureSnapshot(material, kg, user.id, currentMonth + 1, currentYear, cost, factor, { id: opId }),
        proveedor: prov,
        capture_role: userRole ?? 'user',
        cliente_id: selectedClienteId,
      };

      // ─── Retry logic: 3 attempts, 2s delay ───
      const MAX_RETRIES = 3;
      const RETRY_DELAY = 2000;
      let lastError: string | null = null;

      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
          const { error } = await supabase
            .from("material_captures")
            .insert(snapshot as any);

          if (error && isAlreadySaved(error)) {
            // La fila ya existe con esta identidad (un intento anterior sí llegó)
            lastError = null;
            break;
          }
          if (error) {
            lastError = error.message;
            // Only retry on network-like errors, not validation errors
            const isNetworkLike = error.message.includes("network") || error.message.includes("fetch") || error.message.includes("Failed") || error.code === "PGRST000" || !error.code;
            if (isNetworkLike) {
              console.warn(`Captura intento ${attempt}/${MAX_RETRIES} falló (red):`, error.message);
              if (attempt < MAX_RETRIES) {
                await new Promise(r => setTimeout(r, RETRY_DELAY));
                continue;
              }
              // Último intento de red fallido → cae al fallback de localStorage
              break;
            }
            // Error no reintentable (validación / permisos) — no encolar
            return { error: lastError };
          }


          // Success
          lastError = null;
          break;
        } catch (networkErr: any) {
          // Catch fetch/network exceptions (e.g. offline)
          lastError = networkErr?.message ?? "Error de red desconocido";
          console.warn(`Captura intento ${attempt}/${MAX_RETRIES} excepción:`, lastError);
          if (attempt < MAX_RETRIES) {
            await new Promise(r => setTimeout(r, RETRY_DELAY));
          }
        }
      }

      // All retries exhausted — save to localStorage as fallback
      if (lastError) {
        const pending = (JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]") as any[])
          .filter(p => p.id !== opId);
        pending.push({ ...snapshot, _failedAt: new Date().toISOString(), _error: lastError });
        localStorage.setItem(PENDING_KEY, JSON.stringify(pending));

        toast({
          title: "Error al guardar captura",
          description: `No se pudo conectar después de ${MAX_RETRIES} intentos. El dato se guardó localmente y se reenviará cuando haya conexión.`,
          variant: "destructive",
        });
        return { error: "Sin conexión: la captura quedó pendiente de sincronización en este equipo." };
      }

      // Guardada: el borrador se cierra. La siguiente captura es otra operación.
      setDrafts(prev => {
        const scope = { ...(prev[captureScopeKey] ?? {}) };
        delete scope[code];
        return { ...prev, [captureScopeKey]: scope };
      });
      await loadCaptures();

      // Signal dashboard to refresh (works if already mounted)
      window.dispatchEvent(new CustomEvent('capture-confirmed'));

      return { error: null };
    } finally {
      inFlight.current.delete(opId);
      setSavingCapture(false);
    }
  }, [user, catalog, scopeDrafts, costPerKgMap, captureScopeKey, currentMonth, currentYear, loadCaptures, versionedFactors, selectedClienteId, userRole]);

  // ─── Derived: material entries with live KPIs from engine ───
  const materialEntries: MaterialEntry[] = useMemo(() =>
    catalog.map(m => {
      const kg = scopeDrafts[m.code]?.kg ?? 0;
      return {
        material: m,
        kg,
        kpis: calculateIndicators(m, kg, costPerKgMap[m.code], versionedFactors[m.code] ?? null),
        isConfirmed: false,
      };
    }),
    [catalog, scopeDrafts, costPerKgMap, versionedFactors]
  );

  // ─── Live KPI totals (for capture screen) ───
  const kpiTotals: KPITotals = useMemo(() =>
    materialEntries.reduce(
      (acc, e) => ({
        arboles: acc.arboles + e.kpis.arboles,
        co2: acc.co2 + e.kpis.co2,
        energia: acc.energia + e.kpis.energia,
        agua: acc.agua + e.kpis.agua,
        kgBrutos: acc.kgBrutos + (esPorPieza(e.material) ? 0 : e.kg),
        piezas: (acc.piezas ?? 0) + (esPorPieza(e.material) ? e.kg : 0),
        kgNetos: acc.kgNetos + e.kpis.kg_netos,
        economicImpact: acc.economicImpact + e.kpis.economic_impact,
      }),
      { ...EMPTY_TOTALS }
    ),
    [materialEntries]
  );

  const totalKg = kpiTotals.kgBrutos;

  const refreshData = useCallback(() => { loadCaptures(); }, [loadCaptures]);

  // Always render the Provider so children never lose context.
  // Components can check isLoggedIn / catalogLoading for loading states.

  return (
    <EcoMetricsContext.Provider value={{
      isLoggedIn, user, userRole, roleLabel, permissions, roleLoading,
      login, logout,
      currentMonth, currentYear, setCurrentMonth, setCurrentYear,
      catalog, catalogLoading, versionedFactors,
      materialEntries, setMaterialKg, setCostPerKg, costPerKgMap,
      selectedClienteId, setSelectedClienteId, pendingIncidencias,
      proveedorMap, setProveedor, clearAll,
      kpiTotals, totalKg,
      refreshData, lastUpdated, captureVersion,
      savingCapture, saveCapture, loadCaptures, captureScopeKey,
    }}>
      {children}
    </EcoMetricsContext.Provider>
  );
}

export function useEcoMetrics() {
  const ctx = useContext(EcoMetricsContext);
  if (!ctx) {
    // During HMR, context may temporarily be null — force a reload
    if (import.meta.hot) {
      window.location.reload();
      // Return a dummy to prevent render errors during reload
      return {} as EcoMetricsState;
    }
    throw new Error("useEcoMetrics must be used within EcoMetricsProvider");
  }
  return ctx;
}
