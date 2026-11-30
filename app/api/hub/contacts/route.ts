import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appelDuPortail, erreur, ok, refus } from "@/lib/hub";

export const dynamic = "force-dynamic";

/** GET (portail) ?statut=NOUVELLE|TRAITEE : demandes d'inscription et de contact reçues par Franeo Jobs */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const s = request.nextUrl.searchParams.get("statut");
  const [l, nouvelles, traitees] = await Promise.all([
    prisma.demandeInscription.findMany({ where: s === "NOUVELLE" ? { statut: "NOUVELLE" } : s === "TRAITEE" ? { statut: { not: "NOUVELLE" } } : {}, orderBy: { createdAt: "desc" }, take: 300 }),
    prisma.demandeInscription.count({ where: { statut: "NOUVELLE" } }), prisma.demandeInscription.count({ where: { statut: { not: "NOUVELLE" } } }),
  ]);
  return NextResponse.json({
    compteurs: { NOUVELLE: nouvelles, TRAITEE: traitees },
    contacts: l.map((d) => ({ id: d.id, type: d.type === "CONTACT" ? "CONTACT" : "INSCRIPTION", statut: d.statut === "NOUVELLE" ? "NOUVELLE" : "TRAITEE", societe: d.societe, prenom: d.prenom, nom: d.nom, email: d.email, telephone: d.telephone, effectif: null, besoins: d.type === "CONTACT" ? "Demande de contact" : "Demande d'accès entreprise", message: d.message, origine: { canal: "SITE", libelle: "Depuis Franeo Jobs" }, date: d.createdAt, lien: "/admin/parametres/demandes" })),
  });
}

/** PUT (portail) { id, statut: TRAITEE | NOUVELLE | REFUSEE } */
export async function PUT(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  if (!["TRAITEE", "NOUVELLE", "REFUSEE"].includes(b.statut)) return erreur("Statut invalide");
  const r = await prisma.demandeInscription.updateMany({ where: { id: String(b.id || "") }, data: { statut: b.statut === "NOUVELLE" ? "NOUVELLE" : b.statut, traiteeAt: b.statut === "NOUVELLE" ? null : new Date() } });
  return r.count ? ok() : erreur("Demande introuvable", 404);
}
