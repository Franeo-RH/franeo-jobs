import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appelDuPortail, refus } from "@/lib/hub";
import { lignesRemises, lireRemises } from "@/lib/hub-remises";

export const dynamic = "force-dynamic";

/** GET ?mois=AAAA-MM (portail) : honoraires des embauches du mois, par client, à reporter dans Abby */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const q = request.nextUrl.searchParams.get("mois") || "";
  const now = new Date();
  const mois = /^\d{4}-\d{2}$/.test(q) ? q : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const [a, m] = mois.split("-").map(Number);
  const l = await prisma.facture.findMany({ where: { dateEmbauche: { gte: new Date(a, m - 1, 1), lt: new Date(a, m, 1) }, entreprise: { demo: false } }, include: { entreprise: { select: { id: true, nom: true } }, candidat: { select: { prenom: true, nom: true } }, mission: { select: { reference: true, poste: true } } }, orderBy: { dateEmbauche: "asc" } });
  const remises = await lireRemises(); // codes de réduction et remises gérés depuis le portail (sur les honoraires du mois)
  const parClient = new Map<string, typeof l>();
  for (const f of l) parClient.set(f.entrepriseId, [...(parClient.get(f.entrepriseId) ?? []), f]);
  return NextResponse.json({
    mois,
    factures: [...parClient.values()].map((fs) => {
      const avant = fs.reduce((t, f) => t + f.honoraires, 0);
      const lignes = [...fs.map((f) => ({ libelle: `Honoraires de recrutement : ${f.mission.poste} (${f.mission.reference}) · ${f.candidat.prenom} ${f.candidat.nom} · ${f.taux} % de ${f.salaireAnnuel.toLocaleString("fr-FR")} €`, quantite: 1, prixUnitaire: f.honoraires, total: f.honoraires, remise: false })), ...lignesRemises(remises, fs[0].entreprise.id, mois, avant)];
      return {
      clientId: fs[0].entreprise.id, client: fs[0].entreprise.nom, lignes,
      total: Math.round(lignes.reduce((t, x) => t + x.total, 0) * 100) / 100, generee: fs.every((f) => f.statut !== "A_EMETTRE"), statut: fs.every((f) => f.statut === "PAYEE") ? "PAYEE" : fs.some((f) => f.statut === "ENVOYEE") ? "ENVOYEE" : null,
      };
    }),
  });
}
