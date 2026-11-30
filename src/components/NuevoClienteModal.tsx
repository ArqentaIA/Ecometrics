import { useState } from "react";
import type { NuevoClienteInput } from "@/hooks/useClientes";

interface Props {
  open: boolean;
  onClose: () => void;
  onCreate: (input: NuevoClienteInput) => Promise<{ error: string | null }>;
}

const EMPTY: NuevoClienteInput = {
  nombre: "", razon_social: "", rfc: "", direccion: "",
  contacto: "", correo: "", telefono: "", tipo: "cliente", notas: "",
};

export default function NuevoClienteModal({ open, onClose, onCreate }: Props) {
  const [form, setForm] = useState<NuevoClienteInput>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const set = (k: keyof NuevoClienteInput, v: string) => setForm(p => ({ ...p, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.nombre.trim()) { setError("El nombre es obligatorio"); return; }
    setSaving(true);
    const res = await onCreate(form);
    setSaving(false);
    if (res.error) { setError(res.error); return; }
    setForm(EMPTY);
    onClose();
  };

  const field = (label: string, key: keyof NuevoClienteInput, required = false, type = "text") => (
    <div className="flex flex-col gap-1">
      <label className="irm-label !mb-0">
        {label}{required && " (obligatorio)"}
      </label>
      <input
        type={type}
        value={(form[key] as string) ?? ""}
        onChange={e => set(key, e.target.value)}
        className="irm-input"
        required={required}
        aria-label={label}
      />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center win-overlay p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto hide-scrollbar border border-border bg-card p-5 shadow-xl"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Nuevo cliente</h2>
          <button type="button" onClick={onClose} className="irm-btn irm-btn-ghost irm-btn-sm">Cerrar</button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {field("Nombre", "nombre", true)}
          {field("Razón social", "razon_social")}
          {field("RFC", "rfc")}
          {field("Tipo", "tipo")}
          {field("Contacto", "contacto")}
          {field("Correo", "correo", false, "email")}
          {field("Teléfono", "telefono")}
          {field("Dirección", "direccion")}
        </div>

        <div className="flex flex-col gap-1 mt-3">
          <label className="irm-label !mb-0" htmlFor="cli-notas">Notas</label>
          <textarea
            value={form.notas ?? ""}
            onChange={e => set("notas", e.target.value)}
            rows={2}
            id="cli-notas"
            className="irm-input py-2"
          />
        </div>

        {error && <p className="mt-3 irm-alert irm-alert-danger" role="alert">{error}</p>}

        <div className="flex justify-end gap-2 mt-5">
          <button type="button" onClick={onClose} className="irm-btn irm-btn-secondary">Cancelar</button>
          <button type="submit" disabled={saving} className="irm-btn irm-btn-primary">
            {saving ? "Guardando…" : "Guardar cliente"}
          </button>
        </div>
      </form>
    </div>
  );
}
