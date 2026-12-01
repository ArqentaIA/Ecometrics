import { useQuery } from "@tanstack/react-query";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import { fetchCaptures } from "@/lib/capturesRepo";
import type { CaptureFacts } from "@/lib/captureCalc";

const load = async (year: number): Promise<CaptureFacts[]> => {
  const { data, error } = await fetchCaptures({ year, estado: "confirmadas" });
  if (error) throw new Error(error);
  return data.filter(c => c.cantidad > 0);
};

/**
 * Operaciones confirmadas del año elegido y del anterior (para comparar el
 * mismo período). Solo para roles con lectura global.
 */
export function useExecutiveData(year: number, enabled: boolean) {
  const { captureVersion } = useEcoMetrics();
  const current = useQuery({ queryKey: ["exec-captures", year, captureVersion], queryFn: () => load(year), enabled });
  const previous = useQuery({ queryKey: ["exec-captures", year - 1, captureVersion], queryFn: () => load(year - 1), enabled });
  return {
    current: current.data ?? [],
    previous: previous.data ?? [],
    loading: current.isLoading || previous.isLoading,
    error: (current.error ?? previous.error) as Error | null,
    refetch: () => { current.refetch(); previous.refetch(); },
    updatedAt: current.dataUpdatedAt,
  };
}
