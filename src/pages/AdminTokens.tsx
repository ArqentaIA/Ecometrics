import { useState, useEffect, useCallback } from "react";
import { format, differenceInDays, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import { useUserRole } from "@/hooks/useUserRole";
import { supabase } from "@/integrations/supabase/client";
import Navigation from "@/components/Navigation";
import PageHeader from "@/components/PageHeader";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface PublicToken {
  id: string;
  token: string;
  cliente: string;
  pin: string;
  activo: boolean;
  fecha_creacion: string;
  notas: string | null;
  fecha_vencimiento: string | null;
}

const BASE_URL = "https://www.irm-ici.site/public-dashboard";
const KPIS_URL = "https://www.irm-ici.site/public-kpis";

const generateToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
};

const generatePin = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  return Array.from(bytes, b => b.toString(10).padStart(3, "0")).join("").slice(0, 6);
};

const ExpiryBadge = ({ fecha }: { fecha: string | null }) => {
  if (!fecha) return <span className="text-muted-foreground text-[13px]">Sin vencimiento</span>;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expDate = parseISO(fecha);
  const days = differenceInDays(expDate, today);
  const label = format(expDate, "dd MMM yyyy", { locale: es });

  if (days < 0) return <span className="text-destructive font-semibold text-[13px]">Venció {label}</span>;
  if (days <= 7) return <span className="text-warning font-semibold text-[13px]">Vence {label} · {days === 0 ? "hoy" : `${days} d`}</span>;
  return <span className="text-[13px] font-normal">Hasta {label}</span>;
};

const DatePickerField = ({
  value,
  onChange,
  placeholder = "Seleccionar fecha",
}: {
  value: Date | undefined;
  onChange: (d: Date | undefined) => void;
  placeholder?: string;
}) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button
        variant="outline"
        className={cn(
          "w-full justify-start text-left font-normal text-sm h-[38px] border-input",
          !value && "text-muted-foreground"
        )}
      >
        <CalendarIcon className="mr-2 h-3.5 w-3.5" />
        {value ? format(value, "dd MMM yyyy", { locale: es }) : placeholder}
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-auto p-0" align="start">
      <Calendar
        mode="single"
        selected={value}
        onSelect={onChange}
        initialFocus
        className="p-3 pointer-events-auto"
        disabled={(date) => date < new Date()}
      />
    </PopoverContent>
  </Popover>
);

const AdminTokens = () => {
  const { user } = useEcoMetrics();
  const { role, loading: roleLoading } = useUserRole(user);
  const { toast } = useToast();

  const [tokens, setTokens] = useState<PublicToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [newCliente, setNewCliente] = useState("");
  const [newNotas, setNewNotas] = useState("");
  const [newPin, setNewPin] = useState(() => generatePin());
  const [newFechaVenc, setNewFechaVenc] = useState<Date | undefined>();
  const [saving, setSaving] = useState(false);
  const [editingPin, setEditingPin] = useState<string | null>(null);
  const [editPinValue, setEditPinValue] = useState("");

  const isAdmin = role === "admin" || role === "administrador" || role === "direccion";

  const fetchTokens = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("public_tokens" as any)
      .select("*")
      .order("fecha_creacion", { ascending: false });
    setTokens((data as any as PublicToken[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isAdmin) fetchTokens();
  }, [isAdmin, fetchTokens]);

  const toggleActive = async (t: PublicToken) => {
    await supabase
      .from("public_tokens" as any)
      .update({ activo: !t.activo } as any)
      .eq("id", t.id);
    setTokens(prev => prev.map(x => x.id === t.id ? { ...x, activo: !x.activo } : x));
    toast({ title: t.activo ? "Token desactivado" : "Token activado" });
  };

  const copyUrl = (token: string) => {
    navigator.clipboard.writeText(`${BASE_URL}?token=${token}`);
    toast({ title: "URL copiada al portapapeles" });
  };

  const copyKpisUrl = (token: string) => {
    navigator.clipboard.writeText(`${KPIS_URL}?token=${token}`);
    toast({ title: "URL solo KPIs copiada", description: "El cliente podrá elegir qué indicadores ver." });
  };

  const handleCreate = async () => {
    if (!newCliente.trim() || !newPin.trim() || !newFechaVenc) return;
    setSaving(true);
    const token = generateToken();
    const { error } = await supabase.from("public_tokens" as any).insert({
      token,
      cliente: newCliente.trim(),
      pin: newPin.trim(),
      notas: newNotas.trim() || null,
      fecha_vencimiento: format(newFechaVenc, "yyyy-MM-dd"),
    } as any);
    if (error) {
      toast({ title: "Error al crear token", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Token creado exitosamente" });
      setNewCliente("");
      setNewNotas("");
      setNewPin(generatePin());
      setNewFechaVenc(undefined);
      setShowForm(false);
      fetchTokens();
    }
    setSaving(false);
  };

  const savePin = async (t: PublicToken) => {
    if (!editPinValue.trim()) return;
    await supabase
      .from("public_tokens" as any)
      .update({ pin: editPinValue.trim() } as any)
      .eq("id", t.id);
    setTokens(prev => prev.map(x => x.id === t.id ? { ...x, pin: editPinValue.trim() } : x));
    setEditingPin(null);
    toast({ title: "PIN actualizado" });
  };

  const updateExpiry = async (t: PublicToken, date: Date | undefined) => {
    const val = date ? format(date, "yyyy-MM-dd") : null;
    await supabase
      .from("public_tokens" as any)
      .update({ fecha_vencimiento: val } as any)
      .eq("id", t.id);
    setTokens(prev => prev.map(x => x.id === t.id ? { ...x, fecha_vencimiento: val } : x));
    toast({ title: "Fecha de vencimiento actualizada" });
  };

  if (roleLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <span className="text-muted-foreground">Verificando permisos…</span>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen">
        <Navigation />
        <main className="irm-page">
          <PageHeader module="Tokens" title="Accesos públicos" />
          <div className="irm-alert irm-alert-danger" role="alert">Acceso restringido a Administrador y Dirección.</div>
        </main>
      </div>
    );
  }

  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const vencido = (t: PublicToken) => !!t.fecha_vencimiento && differenceInDays(parseISO(t.fecha_vencimiento), hoy) < 0;
  const faltaCrear = !newCliente.trim() ? "Indique el destinatario." : !newPin.trim() ? "Indique un PIN." : !newFechaVenc ? "Seleccione la fecha de vencimiento." : null;

  return (
    <div className="min-h-screen">
      <Navigation />

      <main className="irm-page">
        <PageHeader
          module="Tokens"
          title="Accesos públicos"
          context="Enlaces de solo lectura para destinatarios externos, protegidos con PIN y fecha de vencimiento."
          actions={
            <button onClick={() => setShowForm(!showForm)} className={`irm-btn ${showForm ? "irm-btn-secondary" : "irm-btn-primary"}`} aria-expanded={showForm}>
              {showForm ? "Cancelar" : "Nuevo acceso"}
            </button>
          }
        />

        {showForm && (
          <section aria-labelledby="tok-nuevo" className="irm-panel mb-4">
            <div className="irm-panel-head"><h2 id="tok-nuevo" className="irm-panel-title">Nuevo acceso</h2></div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 p-4">
              <div>
                <label className="irm-label" htmlFor="tok-cliente">Destinatario (obligatorio)</label>
                <input id="tok-cliente" value={newCliente} onChange={e => setNewCliente(e.target.value)} placeholder="Ej: Empresa ABC" className="irm-input" maxLength={100} />
              </div>
              <div>
                <label className="irm-label" htmlFor="tok-pin">PIN de acceso (obligatorio)</label>
                <div className="flex gap-2">
                  <input id="tok-pin" value={newPin} onChange={e => setNewPin(e.target.value)} className="irm-input font-mono tracking-widest" maxLength={20} />
                  <button type="button" onClick={() => setNewPin(generatePin())} className="irm-btn irm-btn-secondary shrink-0">Generar</button>
                </div>
              </div>
              <div>
                <span className="irm-label">Vencimiento (obligatorio)</span>
                <DatePickerField value={newFechaVenc} onChange={setNewFechaVenc} />
              </div>
              <div>
                <label className="irm-label" htmlFor="tok-notas">Notas (opcional)</label>
                <input id="tok-notas" value={newNotas} onChange={e => setNewNotas(e.target.value)} placeholder="Ej: Contrato anual" className="irm-input" maxLength={255} />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-t border-border">
              <button onClick={handleCreate} disabled={saving || !!faltaCrear} className="irm-btn irm-btn-primary">
                {saving ? "Guardando…" : "Crear acceso"}
              </button>
              {faltaCrear && <span className="text-xs text-warning font-medium">{faltaCrear}</span>}
            </div>
          </section>
        )}

        <section aria-labelledby="tok-tabla" className="irm-panel">
          <div className="irm-panel-head">
            <h2 id="tok-tabla" className="irm-panel-title">Accesos emitidos</h2>
            <span className="text-sm text-muted-foreground tabular-nums">{loading ? "Cargando…" : `${tokens.length} accesos`}</span>
          </div>
          {loading ? (
            <p className="irm-empty" role="status">Cargando accesos…</p>
          ) : tokens.length === 0 ? (
            <p className="irm-empty">Aún no hay accesos creados.</p>
          ) : (
            <div className="irm-table-wrap">
              <table className="irm-table irm-table-stack" style={{ minWidth: 1080 }}>
                <thead>
                  <tr>
                    <th>Destinatario</th>
                    <th>Alcance</th>
                    <th>Estado</th>
                    <th>Vigencia</th>
                    <th>PIN</th>
                    <th>Token · creación</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {tokens.map(t => (
                    <tr key={t.id}>
                      <td data-label="Destinatario">
                        <span className="font-medium">{t.cliente}</span>
                        {t.notas && <span className="block text-xs text-muted-foreground">{t.notas}</span>}
                      </td>
                      <td data-label="Alcance" className="text-[13px]">
                        Solo lectura
                        <span className="block text-xs text-muted-foreground">Dashboard público o solo indicadores, según el enlace</span>
                      </td>
                      <td data-label="Estado">
                        {!t.activo
                          ? <span className="irm-tag irm-tag-neutral">Inactivo</span>
                          : vencido(t)
                            ? <span className="irm-tag irm-tag-danger">Vencido</span>
                            : <span className="irm-tag irm-tag-ok">Activo</span>}
                      </td>
                      <td data-label="Vigencia">
                        <Popover>
                          <PopoverTrigger asChild>
                            <button className="irm-btn irm-btn-ghost irm-btn-sm !px-1.5" title="Cambiar fecha de vencimiento">
                              <ExpiryBadge fecha={t.fecha_vencimiento} />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                              mode="single"
                              selected={t.fecha_vencimiento ? parseISO(t.fecha_vencimiento) : undefined}
                              onSelect={(d) => updateExpiry(t, d)}
                              initialFocus
                              className="p-3 pointer-events-auto"
                            />
                          </PopoverContent>
                        </Popover>
                      </td>
                      <td data-label="PIN">
                        {editingPin === t.id ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              aria-label={`PIN de ${t.cliente}`}
                              value={editPinValue}
                              onChange={e => setEditPinValue(e.target.value)}
                              className="irm-input !min-h-[32px] font-mono tracking-widest !w-24"
                              maxLength={20}
                              autoFocus
                              onKeyDown={e => e.key === "Enter" && savePin(t)}
                            />
                            <button onClick={() => savePin(t)} className="irm-btn irm-btn-primary irm-btn-sm">Guardar</button>
                            <button onClick={() => setEditingPin(null)} className="irm-btn irm-btn-ghost irm-btn-sm">Cancelar</button>
                          </div>
                        ) : (
                          <button
                            className="irm-btn irm-btn-ghost irm-btn-sm font-mono !px-1.5"
                            onClick={() => { setEditingPin(t.id); setEditPinValue(t.pin); }}
                            title="Editar PIN"
                          >
                            {t.pin || "Sin PIN"}
                          </button>
                        )}
                      </td>
                      <td data-label="Token · creación">
                        <code className="text-xs">{t.token.slice(0, 12)}…</code>
                        <span className="block text-xs text-muted-foreground">
                          {new Date(t.fecha_creacion).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" })}
                        </span>
                      </td>
                      <td data-label="">
                        <div className="flex flex-wrap gap-1.5">
                          <button onClick={() => copyUrl(t.token)} className="irm-btn irm-btn-secondary irm-btn-sm" title="Copiar enlace al dashboard público completo">
                            Copiar enlace completo
                          </button>
                          <button onClick={() => copyKpisUrl(t.token)} className="irm-btn irm-btn-secondary irm-btn-sm" title="Copiar enlace a solo indicadores clave">
                            Copiar enlace de indicadores
                          </button>
                          <button onClick={() => toggleActive(t)} className={`irm-btn irm-btn-sm ${t.activo ? "irm-btn-danger" : "irm-btn-primary"}`}>
                            {t.activo ? "Desactivar" : "Activar"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};

export default AdminTokens;
