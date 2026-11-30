import { create } from "zustand";
import { supabase } from "@/integrations/supabase/client";
import {
  aggregate, calculateCaptures, findPossibleDuplicates,
  type CalculatedCapture, type CaptureFacts, type Totales,
} from "@/lib/captureCalc";
import { fetchCaptures } from "@/lib/capturesRepo";

export type RegistroRow = CalculatedCapture;
export type EstadoRegistro = "confirmado" | "pendiente" | "anulado";
export const MAX_FILAS_MOSTRADAS = 100;

export const estadoDe = (f: CaptureFacts): EstadoRegistro =>
  f.status === "anulado" ? "anulado" : f.is_confirmed ? "confirmado" : "pendiente";

type Result = Promise<{ error: string | null }>;
const SIN_PERMISO = "No se aplicó el cambio: la operación pertenece a otro usuario o ya cambió de estado.";

interface RegistrosState {
  /** Todas las operaciones del año (sin límite de filas), calculadas con sus valores aplicados */
  operaciones: RegistroRow[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
  lastQueryAt: Date | null;
  /** Ids anulados en esta sesión, para "Deshacer" */
  undoStack: string[];

  cargarRegistros: (year: number, isGlobalRole: boolean, userId?: string) => Promise<void>;
  anularRegistro: (id: string, motivo?: string) => Result;
  recuperarRegistro: (id?: string) => Result;
  confirmarRegistro: (id: string) => Result;
}

const notify = () => window.dispatchEvent(new CustomEvent("capture-confirmed"));

export const useRegistrosStore = create<RegistrosState>((set, get) => {
  const patchLocal = (id: string, patch: Partial<CaptureFacts>) =>
    set(state => ({
      operaciones: calculateCaptures(
        state.operaciones.map(o => (o.facts.id === id ? { ...o.facts, ...patch } : o.facts))
      ),
    }));

  /** UPDATE dirigido a una identidad y a su estado esperado; exige que una fila haya cambiado. */
  const updateById = async (id: string, values: Record<string, unknown>, expect: (q: any) => any): Result => {
    const q = expect((supabase.from("material_captures") as any).update(values).eq("id", id));
    const { data, error } = await q.select("id");
    if (error) return { error: error.message };
    if (!data || data.length !== 1) return { error: SIN_PERMISO };
    return { error: null };
  };

  return {
    operaciones: [],
    loading: false,
    loaded: false,
    error: null,
    lastQueryAt: null,
    undoStack: [],

    cargarRegistros: async (year, isGlobalRole, userId) => {
      set({ loading: true, error: null });
      const { data, error } = await fetchCaptures({
        year, estado: "todas", userId: !isGlobalRole && userId ? userId : null,
      });
      if (error) {
        set({ error, loading: false });
        return;
      }
      set({ operaciones: calculateCaptures(data), loading: false, loaded: true, lastQueryAt: new Date() });
    },

    // Anulación reversible: la fila se conserva con su identidad, folio, cliente, fechas y cálculo.
    anularRegistro: async (id, motivo) => {
      const target = get().operaciones.find(o => o.facts.id === id)?.facts;
      if (!target) return { error: "Registro no encontrado" };
      if (target.status === "anulado") return { error: "La operación ya está anulada" };
      const { data: auth } = await supabase.auth.getUser();
      const now = new Date().toISOString();
      const res = await updateById(id, {
        status: "anulado",
        is_confirmed: false,
        status_previo: target.status,
        confirmado_previo: target.is_confirmed,
        anulado_at: now,
        anulado_por: auth.user?.id ?? null,
        anulado_motivo: motivo ?? null,
      }, q => q.neq("status", "anulado"));
      if (res.error) return res;
      patchLocal(id, { status: "anulado", is_confirmed: false, anulado_at: now });
      set(state => ({ undoStack: [id, ...state.undoStack.filter(x => x !== id)].slice(0, 10) }));
      notify();
      return { error: null };
    },

    recuperarRegistro: async (idArg) => {
      const id = idArg ?? get().undoStack[0];
      if (!id) return { error: "No hay registros para recuperar" };
      const { data, error } = await (supabase.from("material_captures") as any)
        .select("status_previo, confirmado_previo").eq("id", id).eq("status", "anulado").maybeSingle();
      if (error) return { error: error.message };
      if (!data) return { error: "La operación no está anulada o no es visible para su usuario" };
      const status = data.status_previo ?? (data.confirmado_previo ? "validado" : "pendiente");
      const is_confirmed = !!data.confirmado_previo;
      const res = await updateById(id, {
        status, is_confirmed,
        status_previo: null, confirmado_previo: null,
        anulado_at: null, anulado_por: null, anulado_motivo: null,
      }, q => q.eq("status", "anulado"));
      if (res.error) return res;
      patchLocal(id, { status, is_confirmed, anulado_at: null });
      set(state => ({ undoStack: state.undoStack.filter(x => x !== id) }));
      notify();
      return { error: null };
    },

    // Confirmar actúa sobre la operación identificada: nunca crea otra fila.
    confirmarRegistro: async (id) => {
      const { data: auth } = await supabase.auth.getUser();
      const now = new Date().toISOString();
      const res = await updateById(id, {
        is_confirmed: true, status: "validado", confirmed_at: now, confirmed_by: auth.user?.id ?? null,
      }, q => q.eq("is_confirmed", false).neq("status", "anulado"));
      if (res.error) return res;
      patchLocal(id, { is_confirmed: true, status: "validado", confirmed_at: now });
      notify();
      return { error: null };
    },
  };
});

/** Totales del periodo: SIEMPRE sobre todas las operaciones confirmadas, no sobre las filas mostradas. */
export function totalesConfirmados(ops: RegistroRow[]): Totales {
  return aggregate(ops.filter(o => estadoDe(o.facts) === "confirmado"));
}

/** Ids de operaciones confirmadas que coinciden entre sí (para investigar). */
export function idsPosiblesDuplicados(ops: RegistroRow[]): Map<string, number> {
  const map = new Map<string, number>();
  findPossibleDuplicates(ops.map(o => o.facts).filter(f => estadoDe(f) === "confirmado"))
    .forEach((group, i) => group.forEach(f => map.set(f.id, i + 1)));
  return map;
}
