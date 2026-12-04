import type { Section } from "@/components/Rubriques";

/** Rubriques de chaque onglet de l'espace FRANEO RH (à gauche sur ordinateur, menu déroulant sur téléphone) */
export const SECTIONS_ADMIN: Section[] = [
  { titre: "Clients", prefixes: ["/admin/clients"], items: [
    { href: "/admin/clients", label: "🏢 Liste des clients" },
    { href: "/admin/clients/nouveau", label: "➕ Ajouter un client" },
  ] },
  { titre: "Missions", prefixes: ["/admin/missions", "/admin/pipeline", "/admin/matching"], items: [
    { href: "/admin/missions", label: "📋 Liste des missions" },
    { href: "/admin/missions/nouveau", label: "➕ Nouvelle mission" },
    { href: "/admin/pipeline", label: "🧭 Pipeline" },
    { href: "/admin/matching", label: "🎯 Matching" },
  ] },
  { titre: "Offres", prefixes: ["/admin/offres", "/admin/questionnaires", "/admin/sourcing"], items: [
    { href: "/admin/offres", label: "💼 Liste des offres" },
    { href: "/admin/offres/nouveau", label: "➕ Créer une offre" },
    { href: "/admin/questionnaires", label: "📝 Questionnaires" },
    { href: "/admin/sourcing", label: "📡 Sourcing" },
  ] },
  { titre: "Candidats", prefixes: ["/admin/candidats", "/admin/relances"], items: [
    { href: "/admin/candidats", label: "🗂️ CVthèque et vivier" },
    { href: "/admin/candidats/nouveau", label: "➕ Ajouter un candidat" },
    { href: "/admin/relances", label: "🔔 Relances automatiques" },
  ] },
  { titre: "Présentations", prefixes: ["/admin/presentations"], items: [
    { href: "/admin/presentations", label: "📤 Registre des présentations" },
    { href: "/admin/presentations/nouvelle", label: "➕ Présenter un candidat" },
    { href: "/admin/presentations/registre", label: "🔒 Journal anti-litiges" },
  ] },
  { titre: "Communication", prefixes: ["/admin/communication"], items: [
    { href: "/admin/communication", label: "💬 Messages clients" },
    { href: "/admin/communication/buddy", label: "🤖 Buddy" },
  ] },
  { titre: "Paramètres", prefixes: ["/admin/parametres"], items: [
    { href: "/admin/parametres", label: "👤 Mon compte" },
    { href: "/admin/parametres/demandes", label: "🆕 Demandes d'accès" },
    { href: "/admin/parametres/equipe", label: "👥 Équipe FRANEO RH" },
    { href: "/admin/parametres/rgpd", label: "🛡️ RGPD" },
    { href: "/admin/parametres/stockage", label: "🗄️ Stockage des CV" },
    { href: "/admin/parametres/demo", label: "🧪 Démo" },
  ] },
];
