// lib/buddy.ts : Buddy, l'assistant de Franeo Jobs (admin, client, candidat et visiteurs).
// 1. Il réutilise d'abord les réponses rédigées par l'équipe FRANEO RH (Communication → Buddy).
// 2. Sinon il reconnaît la demande (« mes candidatures », « candidats en attente », « offres paie Nancy »…) et agit.
// 3. Sinon il enregistre la question pour l'équipe, qui peut y répondre : Buddy redonnera cette réponse ensuite.
import { prisma } from "@/lib/prisma";
import { CATEGORIES, ETAPES, MISSIONS_OUVERTES, STATUTS_PRESENTATION, formatDate, libelleEtape } from "@/lib/constantes";
import { notifierAdmin } from "@/lib/notifications";

export type RoleBuddy = "ADMIN" | "CLIENT" | "CANDIDAT" | "PUBLIC";
export type Lien = { label: string; href: string };
export type ReponseBuddy = { reponse: string; suggestions?: string[]; liens?: Lien[]; redirection?: string; humeur?: "content" | "triste" | "normal"; nonResolue?: boolean };
export type SessionBuddy = { id: string; role: string; prenom: string; nom: string; entrepriseId: string | null; candidatId: string | null; entreprise?: { demo: boolean } | null } | null;

// ───────── Reconnaître une question (même formulée autrement) ─────────
const MOTS_VIDES = new Set(("le la les un une des de du d l a au aux et ou en dans sur pour par avec sans ce cet cette ces mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs je tu il elle on nous vous ils elles me te se y est sont suis es etes ai as avons avez ont etre avoir faire fait peut peux puis comment quoi quel quelle quels quelles qui que qu est-ce estce ne pas plus tres bien svp stp merci bonjour salut hello oui non si alors donc car mais").split(" "));
export function normaliser(texte: string): string[] {
  return Array.from(new Set(
    texte.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/)
      .map((m) => (m.length > 4 && m.endsWith("s") ? m.slice(0, -1) : m))
      .filter((m) => m.length >= 2 && !MOTS_VIDES.has(m)),
  )).sort();
}
export const cleQuestion = (texte: string) => normaliser(texte).join(" ").slice(0, 300);
function ressemblance(a: string[], b: string[]) {
  if (!a.length || !b.length) return 0;
  const B = new Set(b);
  const communs = a.filter((x) => B.has(x)).length;
  return communs / new Set([...a, ...b]).size;
}
const contient = (mots: string[], ...cles: string[]) => cles.some((c) => mots.some((m) => m.startsWith(c)));

// ───────── Réponses de l'équipe ─────────
async function reponseEquipe(message: string, role: RoleBuddy): Promise<ReponseBuddy | null> {
  const mots = normaliser(message);
  if (mots.length === 0) return null;
  const connues = await prisma.buddyQuestion.findMany({ where: { statut: "REPONDUE", reponse: { not: null } }, select: { question: true, reponse: true, lien: true, role: true }, take: 500 });
  let meilleure: (typeof connues)[number] | null = null, score = 0;
  for (const q of connues) {
    const s = ressemblance(mots, normaliser(q.question)) + (q.role === role ? 0.05 : 0);
    if (s > score) { score = s; meilleure = q; }
  }
  if (!meilleure || score < 0.6) return null;
  return { reponse: meilleure.reponse!, liens: meilleure.lien ? [{ label: "Ouvrir la page", href: meilleure.lien }] : undefined, humeur: "content" };
}

// ───────── Ce que Buddy sait faire, selon le profil ─────────
const AIDE: Record<RoleBuddy, { texte: string; suggestions: string[] }> = {
  ADMIN: {
    texte: "Je peux vous montrer les nouvelles candidatures, les candidats en attente de retour client, les relances, les missions ouvertes, chercher un candidat par nom ou par métier et ville, et ouvrir n'importe quelle page (pipeline, matching, présenter un candidat, créer une offre…).",
    suggestions: ["Nouvelles candidatures", "Retours clients en attente", "Questions Buddy à traiter", "Chiffres du jour"],
  },
  CLIENT: {
    texte: "Je peux vous montrer les candidats qui attendent votre retour, vos missions en cours, lancer un nouveau recrutement, exporter vos candidats ou écrire à votre consultant.",
    suggestions: ["Candidats à traiter", "Mes missions", "Nouveau recrutement", "Écrire à mon consultant"],
  },
  CANDIDAT: {
    texte: "Je peux vous dire où en sont vos candidatures, où votre CV a été envoyé, vos résultats aux questionnaires, chercher des offres (ex. « offres paie Nancy »), mettre à jour votre profil, votre CV ou vos alertes.",
    suggestions: ["Où en sont mes candidatures ?", "Où est envoyé mon CV ?", "Offres pour moi", "Modifier mon profil"],
  },
  PUBLIC: {
    texte: "Je peux chercher des offres (ex. « offres commercial Metz »), vous expliquer comment postuler, créer votre espace candidat ou déposer votre CV.",
    suggestions: ["Voir les offres", "Comment postuler ?", "Créer mon espace", "Installer l'application"],
  },
};

async function chercherOffres(mots: string[]): Promise<ReponseBuddy> {
  const metier = CATEGORIES.find((c) => mots.some((m) => m.length >= 3 && normaliser(c).some((n) => n.startsWith(m) || m.startsWith(n.slice(0, 5)))));
  const ignores = new Set(["offre", "emploi", "poste", "job", "travail", "cherche", "recherche", "trouver", "voir", "moi", "pour", ...normaliser(metier ?? "")]);
  const lieu = mots.find((m) => m.length >= 3 && !ignores.has(m) && !CATEGORIES.some((c) => normaliser(c).includes(m)));
  const offres = await prisma.offre.findMany({
    where: { statut: "PUBLIEE", ...(metier ? { categorie: metier } : {}), ...(lieu ? { lieu: { contains: lieu, mode: "insensitive" } } : {}) },
    orderBy: { publieeAt: "desc" }, take: 5,
  });
  const url = `/offres?${new URLSearchParams({ ...(metier ? { metier } : {}), ...(lieu ? { q: lieu } : {}) }).toString()}`;
  if (!offres.length) {
    return { reponse: `Je n'ai pas trouvé d'offre ${metier ? `en ${metier} ` : ""}${lieu ? `vers « ${lieu} » ` : ""}pour le moment. Déposez votre CV ou activez une alerte : vous serez prévenu dès qu'une offre arrive.`, liens: [{ label: "Toutes les offres", href: "/offres" }, { label: "Déposer mon CV", href: "/candidature-spontanee" }] };
  }
  return {
    reponse: `J'ai trouvé ${offres.length} offre${offres.length > 1 ? "s" : ""}${metier ? ` en ${metier}` : ""}${lieu ? ` vers « ${lieu} »` : ""} :\n${offres.map((o) => `• ${o.titre} — ${o.lieu} (${o.contrat})`).join("\n")}`,
    liens: [...offres.map((o) => ({ label: o.titre, href: `/offres/${o.slug}` })), { label: "Voir la liste", href: url }],
    humeur: "content",
  };
}

async function intentionsCandidat(mots: string[], s: NonNullable<SessionBuddy>): Promise<ReponseBuddy | null> {
  const id = s.candidatId!;
  if (contient(mots, "cv") && contient(mots, "envoy", "ou", "entreprise", "present", "transmi")) {
    const pres = await prisma.presentation.findMany({ where: { candidatId: id }, include: { entreprise: { select: { nom: true } }, mission: { select: { poste: true } } }, orderBy: { envoyeAt: "desc" } });
    if (!pres.length) return { reponse: "Votre CV n'a pas encore été transmis à une entreprise. Votre consultant le fera dès qu'une mission correspond à votre profil.", liens: [{ label: "Mon suivi", href: "/candidat" }] };
    return { reponse: `Votre profil a été présenté ${pres.length} fois :\n${pres.map((p) => `• ${p.entreprise.nom} — ${p.mission.poste}, le ${formatDate(p.envoyeAt)} : ${({ EN_ATTENTE: "en attente de réponse", A_REVOIR: "en réflexion", RETENU: "retenu pour la suite 🎉", REFUSE: "non retenu" } as Record<string, string>)[p.statut] ?? p.statut}`).join("\n")}`, liens: [{ label: "Voir le détail", href: "/candidat" }] };
  }
  if (contient(mots, "cv") && contient(mots, "change", "modif", "remplac", "nouveau", "ajout", "depos", "mettre")) return { reponse: "Vous pouvez remplacer votre CV dans « Mes informations » (PDF ou Word, 5 Mo maximum). Je vous y emmène.", redirection: "/candidat/profil" };
  if (contient(mots, "candidature", "avancement", "etape", "suivi", "ou en")) {
    const cands = await prisma.candidature.findMany({ where: { candidatId: id }, include: { offre: { select: { titre: true } }, mission: { select: { poste: true } } }, orderBy: { createdAt: "desc" }, take: 8 });
    if (!cands.length) return { reponse: "Vous n'avez pas encore de candidature. Voulez-vous voir les offres du moment ?", suggestions: ["Offres pour moi"], liens: [{ label: "Voir les offres", href: "/offres" }] };
    return { reponse: `Vos candidatures :\n${cands.map((c) => `• ${c.offre?.titre ?? c.mission?.poste ?? "Candidature spontanée"} : ${c.retireeAt ? "retirée" : libelleEtape(c.etape)}`).join("\n")}`, liens: [{ label: "Mon suivi détaillé", href: "/candidat" }] };
  }
  if (contient(mots, "resultat", "score", "note", "questionnaire", "test")) {
    const c = await prisma.candidature.findMany({ where: { candidatId: id, scoreTest: { not: null } }, include: { offre: { select: { titre: true } } }, orderBy: { createdAt: "desc" }, take: 5 });
    if (!c.length) return { reponse: "Vous n'avez pas encore passé de questionnaire. Il est proposé automatiquement quand vous postulez à une offre." };
    return { reponse: `Vos résultats :\n${c.map((x) => `• ${x.offre?.titre ?? "Candidature spontanée"} : ${x.scoreTest}/100`).join("\n")}\nLe détail par thème est dans votre suivi.`, liens: [{ label: "Mon suivi", href: "/candidat" }] };
  }
  if (contient(mots, "alerte", "prevenir", "notif")) return { reponse: "Les alertes emploi se règlent dans « Mes informations » : cochez vos métiers et vous recevez un e-mail à chaque nouvelle offre.", redirection: "/candidat/profil" };
  if (contient(mots, "telephone", "adresse", "profil", "information", "info", "linkedin", "disponib", "salaire", "coordonn")) return { reponse: "Vous pouvez modifier vos informations (téléphone, ville, LinkedIn, disponibilité, salaire…) dans « Mes informations ». Je vous y emmène.", redirection: "/candidat/profil" };
  if (contient(mots, "retir", "annul")) return { reponse: "Pour retirer une candidature : ouvrez « Mon suivi », puis « Retirer ma candidature » sous la candidature concernée.", liens: [{ label: "Mon suivi", href: "/candidat" }] };
  if (contient(mots, "supprim") && contient(mots, "compte", "espace", "donnee")) return { reponse: "Vous pouvez supprimer votre espace et vos données en bas de la page « Mes informations ». C'est définitif.", liens: [{ label: "Mes informations", href: "/candidat/profil" }] };
  if (contient(mots, "offre", "emploi", "poste", "job")) {
    const c = await prisma.candidat.findUnique({ where: { id }, select: { metier: true, ville: true } });
    const utiles = mots.filter((m) => !["offre", "emploi", "poste", "job", "moi", "pour", "voir"].includes(m));
    const complements = utiles.length ? utiles : [...normaliser(c?.metier ?? ""), ...normaliser(c?.ville ?? "")];
    return chercherOffres(complements);
  }
  return null;
}

async function intentionsClient(mots: string[], s: NonNullable<SessionBuddy>): Promise<ReponseBuddy | null> {
  const e = s.entrepriseId!;
  if (contient(mots, "attente", "traiter", "retour", "repondre", "nouveau candidat", "candidat")) {
    const pres = await prisma.presentation.findMany({ where: { entrepriseId: e, statut: "EN_ATTENTE" }, include: { candidat: true, mission: true }, orderBy: { envoyeAt: "desc" }, take: 8 });
    const { nomPourClient } = await import("@/lib/dossier-anonyme");
    if (!pres.length) return { reponse: "Aucun candidat n'attend votre retour. 👍", liens: [{ label: "Tous mes candidats", href: "/client/candidats" }], humeur: "content" };
    return { reponse: `${pres.length} candidat${pres.length > 1 ? "s attendent" : " attend"} votre retour :\n${pres.map((p) => `• ${nomPourClient(p)} — ${p.mission.poste} (reçu le ${formatDate(p.envoyeAt)})`).join("\n")}`, liens: pres.map((p) => ({ label: nomPourClient(p), href: `/client/candidats/${p.id}` })) };
  }
  if (contient(mots, "nouveau", "lancer", "recrut", "besoin", "creer", "publier") ) return { reponse: "Décrivez votre besoin : FRANEO RH rédige et publie l'offre, puis vous présente les meilleurs candidats. Je vous ouvre le formulaire.", redirection: "/client/missions/nouvelle" };
  if (contient(mots, "mission", "recrutement en cours", "poste")) {
    const ms = await prisma.mission.findMany({ where: { entrepriseId: e, statut: { in: MISSIONS_OUVERTES } }, include: { _count: { select: { presentations: true } } }, orderBy: { createdAt: "desc" } });
    if (!ms.length) return { reponse: "Vous n'avez pas de recrutement en cours. Voulez-vous en lancer un ?", suggestions: ["Nouveau recrutement"] };
    return { reponse: `Vos recrutements en cours :\n${ms.map((m) => `• ${m.reference} — ${m.poste} (${m._count.presentations} candidat${m._count.presentations > 1 ? "s" : ""} présenté${m._count.presentations > 1 ? "s" : ""})`).join("\n")}`, liens: ms.map((m) => ({ label: m.poste, href: `/client/missions/${m.id}` })) };
  }
  if (contient(mots, "export", "excel", "telecharg")) return { reponse: "Le bouton vert « Exporter » de la page Candidats télécharge la liste complète au format Excel.", redirection: "/client/candidats" };
  if (contient(mots, "consultant", "message", "contact", "ecrire", "joindre", "appeler")) return { reponse: "Écrivez à votre consultant depuis « Échanges » : il reçoit votre message tout de suite.", redirection: "/client/echanges" };
  if (contient(mots, "mot", "passe", "mdp")) return { reponse: "Vous pouvez changer votre mot de passe ici.", redirection: "/client/profil" };
  if (contient(mots, "anonym")) return { reponse: "Quand un candidat vous est présenté en anonyme, vous voyez « Candidat C-… » et recevez un dossier sans coordonnées. Cliquez « Retenir » : son nom, ses coordonnées et son CV complet sont débloqués aussitôt." };
  return null;
}

async function intentionsAdmin(mots: string[], message: string): Promise<ReponseBuddy | null> {
  if (contient(mots, "buddy") || (contient(mots, "question") && contient(mots, "traiter", "attente", "reponse"))) {
    const n = await prisma.buddyQuestion.count({ where: { statut: "A_TRAITER" } });
    return { reponse: n ? `${n} question${n > 1 ? "s" : ""} posée${n > 1 ? "s" : ""} à Buddy attend${n > 1 ? "ent" : ""} votre réponse.` : "Aucune question en attente. 👍", redirection: n ? "/admin/communication/buddy" : undefined };
  }
  if (contient(mots, "nouvelle", "recu", "derniere") && contient(mots, "candidature", "candidat", "cv")) {
    const c = await prisma.candidature.findMany({ where: { etape: "NOUVEAU", retireeAt: null, candidat: { demo: false } }, include: { candidat: true, offre: { select: { titre: true } } }, orderBy: { createdAt: "desc" }, take: 8 });
    if (!c.length) return { reponse: "Aucune nouvelle candidature à traiter. 👍", humeur: "content" };
    return { reponse: `${c.length} nouvelle${c.length > 1 ? "s" : ""} candidature${c.length > 1 ? "s" : ""} :\n${c.map((x) => `• ${x.candidat.prenom} ${x.candidat.nom} — ${x.offre?.titre ?? "spontanée"}${x.scoreTest != null ? ` · test ${x.scoreTest}/100` : ""}`).join("\n")}`, liens: c.map((x) => ({ label: `${x.candidat.prenom} ${x.candidat.nom}`, href: `/admin/candidats/${x.candidatId}` })) };
  }
  if (contient(mots, "retour", "attente") && contient(mots, "client", "presentation")) {
    const p = await prisma.presentation.findMany({ where: { statut: "EN_ATTENTE", entreprise: { demo: false } }, include: { candidat: true, entreprise: true }, orderBy: { envoyeAt: "asc" }, take: 10 });
    if (!p.length) return { reponse: "Aucune présentation en attente de retour client." };
    return { reponse: `${p.length} présentation${p.length > 1 ? "s" : ""} sans retour :\n${p.map((x) => `• ${x.candidat.prenom} ${x.candidat.nom} → ${x.entreprise.nom}, envoyé le ${formatDate(x.envoyeAt)}${x.consulteAt ? " (consulté)" : " (pas encore consulté)"}`).join("\n")}`, liens: [{ label: "Registre des présentations", href: "/admin/presentations?statut=EN_ATTENTE" }] };
  }
  if (contient(mots, "chiffre", "stat", "resume", "jour", "bilan")) {
    const [cand, nouv, miss, att] = await Promise.all([
      prisma.candidat.count({ where: { demo: false } }),
      prisma.candidature.count({ where: { etape: "NOUVEAU", retireeAt: null, candidat: { demo: false } } }),
      prisma.mission.count({ where: { statut: { in: MISSIONS_OUVERTES }, entreprise: { demo: false } } }),
      prisma.presentation.count({ where: { statut: "EN_ATTENTE", entreprise: { demo: false } } }),
    ]);
    return { reponse: `Aujourd'hui : ${cand} candidats dans la CVthèque, ${nouv} nouvelle(s) candidature(s) à traiter, ${miss} mission(s) ouverte(s), ${att} présentation(s) en attente de retour client.`, liens: [{ label: "Dashboard", href: "/admin/dashboard" }] };
  }
  if (contient(mots, "relance")) return { reponse: "Voici les relances automatiques J+7, J+30 et J+90.", redirection: "/admin/relances" };
  if (contient(mots, "pipeline", "kanban")) return { reponse: "J'ouvre le pipeline.", redirection: "/admin/pipeline" };
  if (contient(mots, "matching", "match")) return { reponse: "J'ouvre le matching candidats / missions.", redirection: "/admin/matching" };
  if (contient(mots, "present", "envoyer") && contient(mots, "candidat", "client", "dossier")) return { reponse: "J'ouvre « Présenter un candidat » (avec contrôle anti-doublon).", redirection: "/admin/presentations/nouvelle" };
  if (contient(mots, "creer", "nouvelle", "publier", "ajouter") && contient(mots, "offre")) return { reponse: "J'ouvre la création d'une offre.", redirection: "/admin/offres/nouveau" };
  if (contient(mots, "creer", "nouvelle", "ajouter") && contient(mots, "mission")) return { reponse: "J'ouvre la création d'une mission.", redirection: "/admin/missions/nouveau" };
  if (contient(mots, "creer", "ajouter", "nouveau") && contient(mots, "client", "entreprise")) return { reponse: "J'ouvre l'ajout d'un client.", redirection: "/admin/clients/nouveau" };
  if (contient(mots, "factur", "honorair")) return { reponse: "J'ouvre la facturation.", redirection: "/admin/facturation" };
  if (contient(mots, "stockage", "ovh", "r2")) return { reponse: "J'ouvre les réglages du stockage des CV.", redirection: "/admin/parametres/stockage" };
  // « candidat Dupont », « trouve Marie », « candidats paie Nancy »
  if (contient(mots, "candidat", "cherche", "trouve", "profil", "fiche")) {
    const metier = CATEGORIES.find((c) => mots.some((m) => normaliser(c).some((n) => n.startsWith(m.slice(0, 5)))));
    const restes = mots.filter((m) => !["candidat", "cherche", "chercher", "trouve", "trouver", "profil", "fiche", "candidats"].includes(m) && !normaliser(metier ?? "").includes(m));
    if (!metier && restes.length) {
      const terme = restes.join(" ");
      const c = await prisma.candidat.findMany({ where: { demo: false, OR: restes.flatMap((r) => [{ nom: { contains: r, mode: "insensitive" as const } }, { prenom: { contains: r, mode: "insensitive" as const } }, { email: { contains: r, mode: "insensitive" as const } }]) }, take: 6 });
      if (c.length) return { reponse: `Candidat${c.length > 1 ? "s" : ""} trouvé${c.length > 1 ? "s" : ""} pour « ${terme} » :`, liens: c.map((x) => ({ label: `${x.prenom} ${x.nom} (${x.metier})`, href: `/admin/candidats/${x.id}` })) };
    }
    const params = new URLSearchParams({ ...(metier ? { metier } : {}), ...(restes[0] ? { ville: restes[0] } : {}) });
    const n = await prisma.candidat.count({ where: { demo: false, ...(metier ? { metier } : {}), ...(restes[0] ? { ville: { contains: restes[0], mode: "insensitive" } } : {}) } });
    return { reponse: `${n} candidat${n > 1 ? "s" : ""}${metier ? ` en ${metier}` : ""}${restes[0] ? ` à ${restes[0]}` : ""} dans la CVthèque.`, redirection: `/admin/candidats?${params.toString()}` };
  }
  void message;
  return null;
}

async function intentionsCommunes(mots: string[], role: RoleBuddy): Promise<ReponseBuddy | null> {
  if (!mots.length || contient(mots, "aide", "help", "sai", "peux", "capable", "fonction")) return { reponse: AIDE[role].texte, suggestions: AIDE[role].suggestions };
  if (contient(mots, "install", "telephone app", "application", "iphone", "android", "mobile")) return { reponse: "Franeo Jobs s'installe sur votre téléphone comme une application, sans passer par un store. Je vous montre comment.", redirection: "/installer" };
  if (contient(mots, "passe", "mdp", "oubli", "connect")) return { reponse: role === "PUBLIC" ? "Mot de passe oublié ? Indiquez votre e-mail et vous recevez un lien pour en choisir un nouveau." : "Je vous ouvre la page pour changer votre mot de passe.", redirection: role === "PUBLIC" ? "/mot-de-passe-oublie" : role === "CLIENT" ? "/client/profil" : role === "ADMIN" ? "/admin/parametres" : "/mot-de-passe-oublie" };
  if (contient(mots, "rgpd", "donnee", "confidential", "personnel")) return { reponse: "Vos données sont conservées 24 mois après le dernier contact, hébergées en Europe (CV en France) et jamais transmises sans votre accord. Tous les détails sont ici.", liens: [{ label: "Confidentialité", href: "/confidentialite" }] };
  if (role === "PUBLIC" || role === "CANDIDAT") {
    if (contient(mots, "postul", "candidat", "comment")) return { reponse: "Pour postuler : créez votre espace candidat (gratuit, 1 minute), ouvrez une offre puis cliquez « Postuler ». Votre profil est prérempli et un court questionnaire vous est proposé.", liens: [{ label: "Créer mon espace", href: "/espace-candidat?mode=inscription" }, { label: "Voir les offres", href: "/offres" }] };
    if (contient(mots, "offre", "emploi", "poste", "job", "travail")) return chercherOffres(mots);
    if (contient(mots, "cv", "depos", "spontan")) return { reponse: "Déposez votre CV même sans offre précise : il rejoint notre CVthèque et nous vous contactons dès qu'une mission vous correspond.", redirection: "/candidature-spontanee" };
    if (contient(mots, "espace", "compte", "inscri")) return { reponse: "Je vous ouvre la création de votre espace candidat.", redirection: "/espace-candidat?mode=inscription" };
  }
  return null;
}

/** Point d'entrée : répond à un message */
export async function repondre(message: string, session: SessionBuddy): Promise<ReponseBuddy> {
  const role: RoleBuddy = session?.role === "ADMIN" || session?.role === "CLIENT" || session?.role === "CANDIDAT" ? (session.role as RoleBuddy) : "PUBLIC";
  const texte = message.trim().slice(0, 500);
  const mots = normaliser(texte);
  if (/^(bonjour|salut|hello|coucou|bonsoir)\b/i.test(texte) && mots.length <= 1) {
    return { reponse: `Bonjour${session?.prenom ? ` ${session.prenom}` : ""} ! 😊 ${AIDE[role].texte}`, suggestions: AIDE[role].suggestions, humeur: "content" };
  }
  if (/^merci/i.test(texte)) return { reponse: "Avec plaisir ! 😊", humeur: "content" };

  const equipe = await reponseEquipe(texte, role);
  if (equipe) return equipe;

  const specifique =
    role === "CANDIDAT" ? await intentionsCandidat(mots, session!) :
    role === "CLIENT" ? await intentionsClient(mots, session!) :
    role === "ADMIN" ? await intentionsAdmin(mots, texte) : null;
  if (specifique) return specifique;
  const commune = await intentionsCommunes(mots, role);
  if (commune) return commune;

  // Pas de réponse : la question part à l'équipe FRANEO RH
  await enregistrerQuestion(texte, role, session);
  return {
    reponse: "Je n'ai pas encore la réponse à cette question. Je l'ai transmise à l'équipe FRANEO RH : dès qu'elle aura répondu, je saurai vous répondre. En attendant, voici ce que je sais faire :",
    suggestions: AIDE[role].suggestions, humeur: "triste", nonResolue: true,
  };
}

async function enregistrerQuestion(question: string, role: RoleBuddy, session: SessionBuddy) {
  if (session?.entreprise?.demo) return; // la démo ne remplit pas la boîte de l'équipe
  const cle = cleQuestion(question);
  if (!cle) return;
  const ouvertes = await prisma.buddyQuestion.findMany({ where: { statut: "A_TRAITER" }, select: { id: true, question: true }, take: 300 });
  const mots = normaliser(question);
  const meme = ouvertes.find((q) => ressemblance(mots, normaliser(q.question)) >= 0.75);
  if (meme) {
    await prisma.buddyQuestion.update({ where: { id: meme.id }, data: { nbFois: { increment: 1 } } });
    return;
  }
  const auteur = session ? `${session.prenom} ${session.nom}`.trim() : "Visiteur";
  await prisma.buddyQuestion.create({ data: { question, cle, role, auteur } });
  await notifierAdmin({
    sujet: "Nouvelle question à Buddy", titre: "🤖 Buddy n'a pas su répondre",
    lignes: [`${auteur} (${({ ADMIN: "équipe", CLIENT: "client", CANDIDAT: "candidat", PUBLIC: "visiteur" } as Record<string, string>)[role]}) : « ${question} »`, "Rédigez une réponse : Buddy la redonnera automatiquement si la question revient."],
    lien: "/admin/communication/buddy",
  });
}

// Pour les écrans d'accueil du chat
export const ACCUEIL_BUDDY: Record<RoleBuddy, { message: string; suggestions: string[] }> = {
  ADMIN: { message: "👋 Bonjour ! Je suis Buddy. Je peux chercher un candidat, vous montrer les nouvelles candidatures, les retours clients en attente… Tapez « aide » pour tout voir.", suggestions: AIDE.ADMIN.suggestions },
  CLIENT: { message: "👋 Bonjour ! Je suis Buddy, votre assistant Franeo Jobs. Je peux vous montrer vos candidats, lancer un recrutement ou contacter votre consultant.", suggestions: AIDE.CLIENT.suggestions },
  CANDIDAT: { message: "👋 Bonjour ! Je suis Buddy. Je peux vous dire où en sont vos candidatures, où votre CV a été envoyé et chercher des offres pour vous.", suggestions: AIDE.CANDIDAT.suggestions },
  PUBLIC: { message: "👋 Bonjour ! Je suis Buddy. Je peux vous aider à trouver une offre, à postuler ou à déposer votre CV.", suggestions: AIDE.PUBLIC.suggestions },
};

export const ETAPES_LISIBLES = ETAPES; // (réexport pratique pour d'éventuels écrans)
export const STATUTS_RETOUR = STATUTS_PRESENTATION;
