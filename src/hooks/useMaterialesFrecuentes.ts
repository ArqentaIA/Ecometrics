import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { frecuenciaPorMaterial } from "@/lib/capturaOrden";

/** Frecuencia de cada material en las operaciones vigentes más recientes del cliente (solo para ordenar la lista). */
export function useMaterialesFrecuentes(clienteId: string | null) {
  const { data } = useQuery({
    queryKey: ["materiales-frecuentes", clienteId],
    enabled: !!clienteId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await (supabase.from("material_captures") as any)
        .select("material_code")
        .eq("cliente_id", clienteId)
        .neq("status", "anulado")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw new Error(error.message);
      return frecuenciaPorMaterial(((data ?? []) as { material_code: string }[]).map(r => r.material_code));
    },
  });
  return data ?? {};
}
