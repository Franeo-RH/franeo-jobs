// Branchement du kit « communications du portail » sur Franeo Jobs : réglages rangés dans Parametre (clé « hub.* »).
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import type { ProfilInfos } from "@/lib/hub-com";

export const PARTIES = { messages: true, actualites: true, faq: true };
export const CIBLES = [{ value: "CLIENTS", label: "Clients (entreprises)" }, { value: "CANDIDATS", label: "Candidats" }, { value: "TOUS", label: "Clients et candidats" }];
const filtre = (debut: string, fin?: string) => ({ cle: { startsWith: debut, ...(fin ? { endsWith: fin } : {}) } });
export async function kvLire(cle: string) { return (await prisma.parametre.findUnique({ where: { cle } }))?.valeur ?? null; }
export async function kvEcrire(cle: string, valeur: string) { await prisma.parametre.upsert({ where: { cle }, create: { cle, valeur }, update: { valeur } }); }
export async function kvCles(debut: string, fin?: string) { return (await prisma.parametre.findMany({ where: filtre(debut, fin), select: { cle: true } })).map((x) => x.cle); }
export async function kvSupprimer(debut: string, fin?: string) { await prisma.parametre.deleteMany({ where: filtre(debut, fin) }); }
export async function nomEntreprise(id: string) { return (await prisma.entreprise.findFirst({ where: { id, demo: false }, select: { nom: true } }))?.nom ?? null; }
export async function profilInfos(): Promise<ProfilInfos> {
  const s = await getSession();
  if (!s) return null;
  return { id: s.id, admin: s.role === "ADMIN", cibles: s.role === "CANDIDAT" ? ["CANDIDATS"] : ["CLIENTS"], entrepriseId: s.entrepriseId, intervention: (await cookies()).has("franeo_intervention") };
}

// Codes de réduction : remise sur les honoraires facturés du mois (la suite dépend des recrutements)
export const FUTUR_CONNU = false;
export async function basesMensuelles(clientIds: string[], mois: string[]) {
  const cles = [...mois].sort();
  const [a0, m0] = cles[0].split("-").map(Number), [a1, m1] = cles[cles.length - 1].split("-").map(Number);
  const f = await prisma.facture.findMany({ where: { entrepriseId: { in: clientIds }, dateEmbauche: { gte: new Date(a0, m0 - 1, 1), lt: new Date(a1, m1, 1) } }, select: { entrepriseId: true, dateEmbauche: true, honoraires: true } });
  const out: Record<string, Record<string, number>> = {};
  for (const x of f) {
    const k = `${x.dateEmbauche.getFullYear()}-${String(x.dateEmbauche.getMonth() + 1).padStart(2, "0")}`;
    (out[x.entrepriseId] ??= {})[k] = (out[x.entrepriseId][k] ?? 0) + x.honoraires;
  }
  return out;
}
