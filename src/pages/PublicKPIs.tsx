import { useSearchParams } from "react-router-dom";
import { PublicGate, PublicContent } from "@/components/public/PublicView";

/** Enlace público de solo indicadores clave, con selección de cuáles ver. */
const PublicKPIs = () => {
  const [searchParams] = useSearchParams();
  // Enlaces anteriores usaban trees/energy/water; se conservan las mismas claves
  return (
    <PublicGate>{token => <PublicContent token={token} mode="kpis" initialKpis={searchParams.get("kpis")} />}</PublicGate>
  );
};

export default PublicKPIs;
