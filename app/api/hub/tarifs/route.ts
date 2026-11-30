import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appelDuPortail, refus } from "@/lib/hub";

export const dynamic = "force-dynamic";

/** GET (portail) : honoraires de recrutement (taux et garantie propres à chaque client, modifiables sur sa fiche) */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const l = await prisma.entreprise.groupBy({ by: ["tauxHonoraires", "garantieMois"], where: { demo: false }, _count: true, orderBy: { tauxHonoraires: "asc" } });
  return NextResponse.json({
    lectureSeule: true,
    note: "Franeo Jobs facture des honoraires à l'embauche : un pourcentage du salaire annuel brut, avec une garantie de remplacement. Le taux et la garantie se règlent client par client (fiche client › Honoraires et garantie). Valeurs par défaut d'un nouveau client : 20 % et 3 mois.",
    groupes: [{ id: "honoraires", titre: "Honoraires de recrutement en vigueur", offres: (l.length ? l : [{ tauxHonoraires: 20, garantieMois: 3, _count: 0 }]).map((x) => ({
      id: `${x.tauxHonoraires}-${x.garantieMois}`, nom: `${x.tauxHonoraires} % · garantie ${x.garantieMois} mois`, clients: x._count,
      champs: [{ cle: "taux", label: "Honoraires", type: "texte", valeur: `${x.tauxHonoraires} % du salaire annuel brut` }, { cle: "garantie", label: "Garantie", type: "texte", valeur: `${x.garantieMois} mois` }],
    })) }],
  });
}
