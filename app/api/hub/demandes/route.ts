import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminJobs, appelDuPortail, erreur, nomAdmin, ok, refus } from "@/lib/hub";
import { CLE_BESOIN, CLE_LU, deFraneo, demandesOuvertes, marquer } from "@/lib/hub-donnees";
import { journaliser } from "@/lib/registre";
import { envoyerMail } from "@/lib/notifications";

export const dynamic = "force-dynamic";
// Préfixes : ms échanges avec un client (registre, en ajout seul) · bs besoin de recrutement déposé par un client
const decouper = (cle: string) => { const [pre, ...r] = cle.split("-"); return { pre, id: r.join("-") }; };

export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const p = request.nextUrl.searchParams;
  const cle = p.get("id");
  if (!cle) return NextResponse.json({ demandes: await demandesOuvertes(p.get("etat") === "traitees") });
  const { pre, id } = decouper(cle);
  if (pre === "ms") {
    const e = await prisma.entreprise.findUnique({ where: { id }, include: { utilisateurs: { where: { role: "CLIENT", actif: true }, take: 1, select: { email: true } } } });
    if (!e) return erreur("Introuvable", 404);
    const fil = await prisma.journalRegistre.findMany({ where: { entrepriseId: id, type: "ECHANGE" }, orderBy: { createdAt: "asc" }, take: 200 });
    const dernier = fil.at(-1);
    return NextResponse.json({ demande: { id: cle, objet: `Échanges avec ${e.nom}`, texte: "Les échanges sont gardés au registre anti-litiges : ils ne peuvent être ni modifiés ni supprimés.", statut: dernier && !deFraneo(dernier.acteur) ? "À répondre" : "Répondu", entreprise: { id: e.id, nom: e.nom, email: e.utilisateurs[0]?.email ?? e.email }, date: fil[0]?.createdAt ?? e.createdAt, fil: fil.map((m) => ({ role: deFraneo(m.acteur) ? "ADMIN" : "CLIENT", auteur: deFraneo(m.acteur) ? m.acteur.replace(" (FRANEO RH)", "") : m.acteur, contenu: m.detail, date: m.createdAt })) } });
  }
  if (pre === "bs") {
    const m = await prisma.mission.findUnique({ where: { id }, include: { entreprise: { select: { id: true, nom: true, email: true } }, _count: { select: { offres: true } } } });
    if (!m) return erreur("Introuvable", 404);
    const texte = [`${m.reference} · ${m.contrat} · ${m.nbPostes} poste(s) · ${m.lieu}`, m.salaireMin || m.salaireMax ? `Salaire : ${m.salaireMin ?? "?"} à ${m.salaireMax ?? "?"} € brut/an` : "", m.description, m.taches ? `Missions : ${m.taches}` : "", m.profilRecherche ? `Profil : ${m.profilRecherche}` : "", m.competences.length ? `Compétences : ${m.competences.join(", ")}` : "", m._count.offres ? `${m._count.offres} offre(s) déjà créée(s)` : "Pas encore d'offre : créez-la depuis l'espace Jobs › Missions › Besoins clients."].filter(Boolean).join("\n");
    return NextResponse.json({ demande: { id: cle, objet: `Besoin : ${m.poste}`, texte, statut: m._count.offres ? "Offre créée" : "Sans offre", entreprise: { id: m.entreprise.id, nom: m.entreprise.nom, email: m.entreprise.email }, date: m.createdAt, fil: [] } });
  }
  return erreur("Introuvable", 404);
}

/** POST { id, action: repondre | cloturer | rouvrir, message?, email } */
export async function POST(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  const { pre, id } = decouper(String(b.id || ""));
  const message = typeof b.message === "string" ? b.message.trim().slice(0, 1500) : "";
  const action = String(b.action || "");
  if (action === "repondre" && !message) return erreur("Le message est vide.");
  const entrepriseId = pre === "ms" ? id : pre === "bs" ? (await prisma.mission.findUnique({ where: { id }, select: { entrepriseId: true } }))?.entrepriseId : null;
  if (!entrepriseId) return erreur("Demande introuvable", 404);
  if (action === "repondre" || (action === "cloturer" && message)) {
    const a = await adminJobs(typeof b.email === "string" ? b.email : null);
    const e = await prisma.entreprise.findUnique({ where: { id: entrepriseId }, include: { utilisateurs: { where: { actif: true, role: "CLIENT" } } } });
    if (!e) return erreur("Client introuvable", 404);
    await journaliser({ type: "ECHANGE", detail: message, acteur: `${a ? nomAdmin(a) : "Équipe"} (FRANEO RH)`, entrepriseId });
    if (!e.demo && e.utilisateurs.length) await envoyerMail({ a: e.utilisateurs.map((u) => u.email), sujet: "Nouveau message de FRANEO RH", titre: "Votre consultant vous répond", lignes: [message], lien: "/client/echanges", bouton: "Voir les échanges" });
  }
  if (pre === "ms") {
    if (action === "rouvrir") { await marquer(CLE_LU(id), null); return ok("Échange remis à traiter"); }
    if (action === "repondre" || action === "cloturer") { await marquer(CLE_LU(id), new Date().toISOString()); return ok(action === "cloturer" ? "Échange marqué traité" : "Réponse envoyée"); }
  }
  if (pre === "bs") {
    if (action === "rouvrir") { await marquer(CLE_BESOIN(id), null); return ok("Besoin remis à traiter"); }
    if (action === "cloturer") { await marquer(CLE_BESOIN(id), "1"); return ok("Besoin marqué traité"); }
    if (action === "repondre") return ok("Réponse envoyée au client");
  }
  return erreur("Action inconnue");
}
