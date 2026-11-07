"use server";
// Modifier et supprimer, partout. Règle : ce qui figure au registre anti-litiges (présentations, factures)
// ne se supprime pas ; on propose alors de suspendre, clôturer ou anonymiser.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { exigerAdmin, exigerClient } from "@/lib/session";
import { supprimerAncienCv } from "@/lib/stockage";
import { jsonQuestionsPerso } from "@/lib/questions-perso";
import { liste, nbr, txt, vers } from "./outils";

const nomAdmin = (s: { prenom: string; nom: string }) => `${s.prenom} ${s.nom}`.trim();

// ───────── Clients ─────────
export async function supprimerClient(fd: FormData) {
  await exigerAdmin();
  const id = txt(fd, "id");
  const [pres, fact] = await Promise.all([prisma.presentation.count({ where: { entrepriseId: id } }), prisma.facture.count({ where: { entrepriseId: id } })]);
  if (pres || fact) redirect(vers(`/admin/clients/${id}`, "Ce client a des présentations ou des factures (registre anti-litiges) : il ne peut pas être supprimé. Utilisez « Suspendre »."));
  await prisma.entreprise.delete({ where: { id } });
  revalidatePath("/admin/clients");
  redirect("/admin/clients");
}

export async function supprimerAcces(fd: FormData) {
  const s = await exigerAdmin();
  const id = txt(fd, "id");
  if (id === s.id) return;
  const u = await prisma.utilisateur.delete({ where: { id } });
  if (u.entrepriseId) revalidatePath(`/admin/clients/${u.entrepriseId}`);
  revalidatePath("/admin/parametres/equipe");
}

// ───────── Missions ─────────
export async function majMissionComplete(fd: FormData) {
  await exigerAdmin();
  const id = txt(fd, "id");
  const statut = txt(fd, "statut");
  await prisma.mission.update({
    where: { id },
    data: {
      poste: txt(fd, "poste"), lieu: txt(fd, "lieu"), categorie: txt(fd, "categorie") || "Autres", contrat: txt(fd, "contrat") || "CDI",
      nbPostes: Math.max(1, Math.round(nbr(fd, "nbPostes") ?? 1)), salaireMin: nbr(fd, "salaireMin"), salaireMax: nbr(fd, "salaireMax"),
      competences: liste(fd, "competences"), description: txt(fd, "description") || null, taches: txt(fd, "taches") || null,
      profilRecherche: txt(fd, "profilRecherche") || null, avantages: txt(fd, "avantages") || null,
      questionsPerso: jsonQuestionsPerso(txt(fd, "questionsPerso")), consultant: txt(fd, "consultant") || null, statut,
      dateCloture: statut === "POURVUE" || statut === "CLOTUREE" ? new Date() : null,
    },
  });
  revalidatePath(`/admin/missions/${id}`);
  revalidatePath("/admin/missions");
  redirect(`/admin/missions/${id}?ok=1`);
}

export async function supprimerMission(fd: FormData) {
  await exigerAdmin();
  const id = txt(fd, "id");
  const [pres, fact] = await Promise.all([prisma.presentation.count({ where: { missionId: id } }), prisma.facture.count({ where: { missionId: id } })]);
  if (pres || fact) redirect(vers(`/admin/missions/${id}`, "Cette mission a des présentations ou des factures : elle ne peut pas être supprimée. Passez-la en « Clôturée »."));
  await prisma.mission.delete({ where: { id } });
  revalidatePath("/admin/missions");
  redirect("/admin/missions");
}

// ───────── Offres ─────────
export async function supprimerOffre(fd: FormData) {
  await exigerAdmin();
  await prisma.offre.delete({ where: { id: txt(fd, "id") } });
  revalidatePath("/admin/offres");
  revalidatePath("/offres");
  redirect("/admin/offres");
}

// ───────── Candidats ─────────
export async function majIdentiteCandidat(fd: FormData) {
  const s = await exigerAdmin();
  const id = txt(fd, "id");
  const email = txt(fd, "email").toLowerCase() || null;
  if (email) {
    const autre = await prisma.candidat.findUnique({ where: { email } });
    if (autre && autre.id !== id) redirect(vers(`/admin/candidats/${id}`, "Cette adresse e-mail appartient déjà à un autre candidat."));
  }
  await prisma.candidat.update({
    where: { id },
    data: {
      prenom: txt(fd, "prenom"), nom: txt(fd, "nom"), email, telephone: txt(fd, "telephone") || null, ville: txt(fd, "ville") || null,
      linkedin: txt(fd, "linkedin") || null, experience: txt(fd, "experience") || null, niveau: txt(fd, "niveau") || null,
      mobilite: txt(fd, "mobilite") || null, teletravail: txt(fd, "teletravail") || null, preavis: txt(fd, "preavis") || null,
      source: txt(fd, "source") || undefined,
    },
  });
  await prisma.note.create({ data: { candidatId: id, type: "NOTE_INTERNE", texte: "Coordonnées modifiées.", auteur: nomAdmin(s) } });
  revalidatePath(`/admin/candidats/${id}`);
  redirect(`/admin/candidats/${id}?ok=1`);
}

export async function supprimerCandidat(fd: FormData) {
  await exigerAdmin();
  const id = txt(fd, "id");
  const [pres, fact] = await Promise.all([prisma.presentation.count({ where: { candidatId: id } }), prisma.facture.count({ where: { candidatId: id } })]);
  if (pres || fact) redirect(vers(`/admin/candidats/${id}`, "Ce candidat a été présenté à un client : sa fiche doit rester au registre. Utilisez « Anonymiser » pour effacer ses données personnelles."));
  await supprimerAncienCv(id);
  await prisma.candidat.delete({ where: { id } }); // supprime aussi son espace candidat, ses notes, candidatures et relances
  revalidatePath("/admin/candidats");
  redirect("/admin/candidats");
}

export async function supprimerNote(fd: FormData) {
  await exigerAdmin();
  const n = await prisma.note.delete({ where: { id: txt(fd, "id") } });
  revalidatePath(`/admin/candidats/${n.candidatId}`);
}

export async function supprimerEntretien(fd: FormData) {
  await exigerAdmin();
  const e = await prisma.entretien.delete({ where: { id: txt(fd, "id") } });
  revalidatePath(`/admin/candidats/${e.candidatId}`);
}

export async function supprimerCandidature(fd: FormData) {
  await exigerAdmin();
  const c = await prisma.candidature.delete({ where: { id: txt(fd, "id") } });
  revalidatePath(`/admin/candidats/${c.candidatId}`);
  revalidatePath("/admin/pipeline");
}

// ───────── Facturation ─────────
export async function majFacture(fd: FormData) {
  await exigerAdmin();
  const id = txt(fd, "id");
  const salaire = Math.round(nbr(fd, "salaireAnnuel") ?? 0);
  const taux = nbr(fd, "taux") ?? 0;
  const embauche = txt(fd, "dateEmbauche") ? new Date(txt(fd, "dateEmbauche")) : undefined;
  const fin = txt(fd, "finGarantie") ? new Date(txt(fd, "finGarantie")) : undefined;
  await prisma.facture.update({
    where: { id },
    data: { salaireAnnuel: salaire, taux, honoraires: Math.round((salaire * taux) / 100), ...(embauche ? { dateEmbauche: embauche } : {}), ...(fin ? { finGarantie: fin } : {}), statut: txt(fd, "statut") || undefined },
  });
  revalidatePath("/admin/facturation");
}

export async function supprimerFacture(fd: FormData) {
  await exigerAdmin();
  await prisma.facture.delete({ where: { id: txt(fd, "id") } });
  revalidatePath("/admin/facturation");
}

// ───────── Demandes d'accès ─────────
export async function supprimerDemande(fd: FormData) {
  await exigerAdmin();
  await prisma.demandeInscription.delete({ where: { id: txt(fd, "id") } });
  revalidatePath("/admin/parametres/demandes");
}

// ───────── Côté client : annuler un besoin qui n'a pas encore donné lieu à une présentation ─────────
export async function annulerBesoinClient(fd: FormData) {
  const s = await exigerClient();
  const id = txt(fd, "id");
  const m = await prisma.mission.findFirst({ where: { id, entrepriseId: s.entrepriseId }, include: { _count: { select: { presentations: true } } } });
  if (!m) redirect("/client/missions");
  await prisma.mission.update({ where: { id }, data: { statut: "CLOTUREE", dateCloture: new Date() } });
  await prisma.offre.updateMany({ where: { missionId: id, statut: "PUBLIEE" }, data: { statut: "SUSPENDUE" } });
  revalidatePath("/client/missions");
  redirect("/client/missions");
}
