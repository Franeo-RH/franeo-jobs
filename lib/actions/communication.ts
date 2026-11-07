"use server";
// Communication : réponses aux clients et réponses apprises par Buddy.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { exigerAdmin } from "@/lib/session";
import { journaliser } from "@/lib/registre";
import { envoyerMail } from "@/lib/notifications";
import { cleQuestion } from "@/lib/buddy";
import { txt, vers } from "./outils";

const nomAdmin = (s: { prenom: string; nom: string }) => `${s.prenom} ${s.nom}`.trim();
const lienSur = (l: string) => (l.startsWith("/") && !l.startsWith("//") ? l : null);

export async function repondreClient(fd: FormData) {
  const s = await exigerAdmin();
  const entrepriseId = txt(fd, "entrepriseId");
  const message = txt(fd, "message");
  if (!message) redirect(vers("/admin/communication", "Écrivez votre réponse."));
  const e = await prisma.entreprise.findUnique({ where: { id: entrepriseId }, include: { utilisateurs: { where: { actif: true } } } });
  if (!e) redirect("/admin/communication");
  await journaliser({ type: "ECHANGE", detail: message.slice(0, 1500), acteur: `${nomAdmin(s)} (FRANEO RH)`, entrepriseId });
  if (!e!.demo && e!.utilisateurs.length) {
    await envoyerMail({ a: e!.utilisateurs.map((u) => u.email), sujet: "Nouveau message de FRANEO RH", titre: "Votre consultant vous répond", lignes: [message], lien: "/client/echanges", bouton: "Voir les échanges" });
  }
  revalidatePath("/admin/communication");
  redirect("/admin/communication?ok=Réponse envoyée ✅");
}

export async function repondreBuddy(fd: FormData) {
  await exigerAdmin();
  const id = txt(fd, "id");
  const reponse = txt(fd, "reponse");
  if (!reponse) redirect(vers("/admin/communication/buddy", "Écrivez la réponse que Buddy donnera."));
  const question = txt(fd, "question");
  await prisma.buddyQuestion.update({
    where: { id },
    data: { reponse, lien: lienSur(txt(fd, "lien")), statut: "REPONDUE", reponduAt: new Date(), ...(question ? { question, cle: cleQuestion(question) } : {}) },
  });
  revalidatePath("/admin/communication/buddy");
  redirect("/admin/communication/buddy?ok=Réponse enregistrée : Buddy la donnera désormais ✅");
}

export async function ajouterReponseBuddy(fd: FormData) {
  const s = await exigerAdmin();
  const question = txt(fd, "question");
  const reponse = txt(fd, "reponse");
  if (!question || !reponse) redirect(vers("/admin/communication/buddy", "La question et la réponse sont obligatoires."));
  await prisma.buddyQuestion.create({ data: { question, cle: cleQuestion(question), reponse, lien: lienSur(txt(fd, "lien")), statut: "REPONDUE", role: txt(fd, "role") || "PUBLIC", auteur: nomAdmin(s), reponduAt: new Date() } });
  revalidatePath("/admin/communication/buddy");
  redirect("/admin/communication/buddy?ok=Réponse ajoutée ✅");
}

export async function ignorerBuddy(fd: FormData) {
  await exigerAdmin();
  await prisma.buddyQuestion.update({ where: { id: txt(fd, "id") }, data: { statut: "IGNOREE" } });
  revalidatePath("/admin/communication/buddy");
}

export async function supprimerBuddy(fd: FormData) {
  await exigerAdmin();
  await prisma.buddyQuestion.delete({ where: { id: txt(fd, "id") } });
  revalidatePath("/admin/communication/buddy");
}
