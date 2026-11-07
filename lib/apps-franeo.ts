// Les applications Franeo : un lien rapide vers chacune, dans sa couleur.
// Pour changer une adresse : modifiez ce fichier (ou la variable NEXT_PUBLIC_URL_… correspondante sur Vercel).
export type AppFraneo = { code: string; nom: string; description: string; url: string; couleur: string; fond: string; logo: string };

const u = (variable: string | undefined, defaut: string) => (variable && variable.trim()) || defaut;

export const APPS_FRANEO: AppFraneo[] = [
  { code: "RH", nom: "Franeo RH", description: "Gestion RH et paie de vos salariés.", url: u(process.env.NEXT_PUBLIC_URL_RH, "https://app.franeo-rh.com"), couleur: "#f97316", fond: "#fff7ed", logo: "/apps/rh.png" },
  { code: "JOBS", nom: "Franeo Jobs", description: "Offres, candidatures et CV.", url: u(process.env.NEXT_PUBLIC_URL_JOBS, "https://jobs.franeo-rh.com"), couleur: "#8b10f0", fond: "#f5edff", logo: "/apps/jobs.png" },
  { code: "OPTIMIZ", nom: "Franeo Optimiz", description: "Contrats fournisseurs et économies.", url: u(process.env.NEXT_PUBLIC_URL_OPTIMIZ, "https://optimz.franeo-rh.com"), couleur: "#2a6fd6", fond: "#eaf2fd", logo: "/apps/optimiz.png" },
  { code: "TRAINING", nom: "Franeo Training", description: "Formations et ressources.", url: u(process.env.NEXT_PUBLIC_URL_TRAINING, "https://training.franeo-rh.com"), couleur: "#17a34a", fond: "#e9f9ef", logo: "/apps/training.png" },
  { code: "ANALYTICS", nom: "Franeo Analytics", description: "Vos exports Excel en tableaux de bord.", url: u(process.env.NEXT_PUBLIC_URL_ANALYTICS, "https://data.franeo-rh.com"), couleur: "#dc2018", fond: "#fdecec", logo: "/apps/analytics.png" },
  { code: "CSE", nom: "Franeo CSE", description: "La plateforme du CSE.", url: u(process.env.NEXT_PUBLIC_URL_CSE, "https://cse.franeo-rh.com"), couleur: "#9a6233", fond: "#f7efe6", logo: "/apps/cse.png" },
];
