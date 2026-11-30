// Extractions de Franeo Jobs proposées dans le portail : mêmes fichiers que dans l'admin (/api/export?type=…)
type Param = "mois" | "entreprise";
export const EXPORTS_JOBS = [
  { id: "clients", label: "Clients", groupe: "Clients & facturation", params: [] as Param[] },
  { id: "facturation", label: "Honoraires", groupe: "Clients & facturation", params: [] as Param[] },
  { id: "missions", label: "Missions", groupe: "Recrutement", params: [] as Param[] },
  { id: "offres", label: "Offres", groupe: "Recrutement", params: [] as Param[] },
  { id: "pipeline", label: "Pipeline des candidatures", groupe: "Recrutement", params: [] as Param[] },
  { id: "candidats", label: "CVthèque", groupe: "Recrutement", params: [] as Param[] },
  { id: "presentations", label: "Présentations", groupe: "Registre anti-litiges", params: [] as Param[] },
  { id: "registre", label: "Registre anti-litiges", groupe: "Registre anti-litiges", params: [] as Param[] },
];
