// lib/comptes-candidat.ts : liens envoyés par e-mail aux candidats (activation, invitation, mot de passe).
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { APP_URL, envoyerMail } from "@/lib/notifications";

const pageSure = (r?: string | null) => (r && r.startsWith("/") && !r.startsWith("//") ? r : "");

async function nouveauJeton(utilisateurId: string, heures: number) {
  const token = randomBytes(32).toString("hex");
  await prisma.tokenReset.create({ data: { token, utilisateurId, expireAt: new Date(Date.now() + heures * 3600_000) } });
  return token;
}

/** Lien d'activation (compte créé par le candidat lui-même) */
export async function envoyerActivation(compte: { id: string; email: string; prenom: string }, retour?: string | null) {
  const token = await nouveauJeton(compte.id, 48);
  const r = pageSure(retour);
  const lien = `${APP_URL}/api/candidat/activer?token=${token}${r ? `&retour=${encodeURIComponent(r)}` : ""}`;
  const ok = await envoyerMail({
    a: compte.email, sujet: "Activez votre espace candidat Franeo Jobs", titre: `Bonjour ${compte.prenom},`,
    lignes: ["Cliquez sur le bouton pour activer votre espace candidat (lien valable 48 heures).", "Vous pourrez ensuite postuler aux offres, suivre vos candidatures et mettre à jour votre profil."],
    lien, bouton: "Activer mon espace",
  });
  if (!ok) console.log(`[Franeo Jobs] E-mail non configuré. Lien d'activation pour ${compte.email} : ${lien}`);
  return ok;
}

/** Lien pour choisir un mot de passe : invitation par l'équipe ou mot de passe oublié. Active aussi le compte. */
export async function envoyerLienMotDePasse(compte: { id: string; email: string; prenom: string }, motif: "invitation" | "oubli") {
  const token = await nouveauJeton(compte.id, motif === "invitation" ? 7 * 24 : 1);
  const lien = `${APP_URL}/reinitialiser-mot-de-passe?token=${token}`;
  const ok = await envoyerMail({
    a: compte.email,
    sujet: motif === "invitation" ? "Votre espace candidat Franeo Jobs vous attend" : "Réinitialisation de votre mot de passe Franeo Jobs",
    titre: `Bonjour ${compte.prenom},`,
    lignes: motif === "invitation"
      ? ["FRANEO RH vous a ouvert un espace candidat.", "Choisissez votre mot de passe (lien valable 7 jours) : vous pourrez ensuite suivre vos candidatures, voir où votre CV est envoyé et mettre à jour votre profil."]
      : ["Vous avez demandé à réinitialiser votre mot de passe. Ce lien est valable 1 heure.", "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message."],
    lien, bouton: motif === "invitation" ? "Créer mon mot de passe" : "Choisir un nouveau mot de passe",
  });
  if (!ok) console.log(`[Franeo Jobs] E-mail non configuré. Lien pour ${compte.email} : ${lien}`);
  return ok;
}

/** Compte candidat lié à une fiche (créé si besoin, inactif jusqu'au choix du mot de passe) */
export async function compteDuCandidat(candidatId: string) {
  const c = await prisma.candidat.findUnique({ where: { id: candidatId }, include: { compte: true } });
  if (!c || !c.email) return null;
  if (c.compte) return c.compte;
  const deja = await prisma.utilisateur.findUnique({ where: { email: c.email } });
  if (deja) return deja.role === "CANDIDAT" ? await prisma.utilisateur.update({ where: { id: deja.id }, data: { candidatId: c.id } }) : null;
  return prisma.utilisateur.create({
    data: { email: c.email, prenom: c.prenom, nom: c.nom, role: "CANDIDAT", actif: false, candidatId: c.id, motDePasse: await bcrypt.hash(randomBytes(24).toString("hex"), 10) },
  });
}
