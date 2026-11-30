import { PublicGate, PublicContent } from "@/components/public/PublicView";

/** Dashboard público completo: indicadores y detalle por material, con token y PIN. */
const PublicDashboard = () => (
  <PublicGate>{token => <PublicContent token={token} mode="full" />}</PublicGate>
);

export default PublicDashboard;
