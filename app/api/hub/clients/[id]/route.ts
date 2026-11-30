import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appelDuPortail, erreur, ok, refus } from "@/lib/hub";
import { debutMois, deFraneo, opt } from "@/lib/hub-donnees";
import { STATUTS_MISSION, STATUTS_PRESENTATION, STATUTS_FACTURE, euros } from "@/lib/constantes";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const t = (v: unknown, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** GET (portail) : fiche d'un client (format « fiche générique » du portail) */
export async function GET(request: NextRequest, { params }: Ctx) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const e = await prisma.entreprise.findUnique({ where: { id: (await params).id }, include: {
    utilisateurs: { where: { role: "CLIENT" }, orderBy: { createdAt: "asc" } },
    missions: { orderBy: { createdAt: "desc" }, take: 30, include: { _count: { select: { candidatures: true, presentations: true } } } },
    presentations: { orderBy: { envoyeAt: "desc" }, take: 20, include: { candidat: { select: { prenom: true, nom: true } }, mission: { select: { reference: true, poste: true } } } },
    factures: { orderBy: { dateEmbauche: "desc" }, include: { candidat: { select: { prenom: true, nom: true } }, mission: { select: { poste: true } } } },
  } });
  if (!e) return erreur("Client introuvable", 404);
  const echanges = await prisma.journalRegistre.findMany({ where: { entrepriseId: e.id, type: "ECHANGE" }, orderBy: { createdAt: "desc" }, take: 8 });
  const mois = debutMois();
  const duMois = e.factures.filter((f) => f.dateEmbauche >= mois);
  return NextResponse.json({
    client: {
      id: e.id, nom: e.nom, siret: e.siret, email: e.email, telephone: e.telephone, rue: e.rue, codePostal: e.codePostal, ville: e.ville,
      actif: e.actif, motif: e.actif ? null : "Accès suspendu", creeLe: e.createdAt,
      offre: `Honoraires ${e.tauxHonoraires} % du brut annuel · garantie ${e.garantieMois} mois`,
      chiffres: [
        { label: "missions ouvertes", valeur: String(e.missions.filter((m) => ["OUVERTE", "EN_SOURCING", "EN_PRESENTATION"].includes(m.statut)).length) },
        { label: "candidats présentés", valeur: String(e.presentations.length) },
        { label: "embauches", valeur: String(e.factures.length) },
        { label: "honoraires (total)", valeur: euros(e.factures.reduce((s, f) => s + f.honoraires, 0)) },
      ],
      comptes: e.utilisateurs.map((u) => ({ id: u.id, prenom: `${u.prenom} ${u.nom}`.trim(), email: u.email, role: "Contact client", actif: u.actif })),
      factureMois: { lignes: duMois.map((f) => ({ libelle: `Honoraires : ${f.candidat.prenom} ${f.candidat.nom} · ${f.mission.poste}`, quantite: 1, total: f.honoraires })), total: duMois.reduce((s, f) => s + f.honoraires, 0) },
    },
    sections: [
      { titre: "💼 Missions", lignes: e.missions.length ? e.missions.map((m) => ({ titre: `${m.reference} · ${m.poste}`, detail: `${STATUTS_MISSION[m.statut]?.label ?? m.statut} · ${m._count.candidatures} candidat(s) · ${m._count.presentations} présenté(s)${m.origine === "CLIENT" ? " · besoin déposé par le client" : ""}`, date: m.createdAt.toISOString() })) : [{ titre: "Aucune mission" }] },
      { titre: "📤 Présentations", lignes: e.presentations.length ? e.presentations.map((p) => ({ titre: `${p.candidat.prenom} ${p.candidat.nom} · ${p.mission.reference}`, detail: `${STATUTS_PRESENTATION[p.statut]?.label ?? p.statut}${p.anonyme ? " · anonyme" : ""}${p.motifRefus ? ` · ${p.motifRefus}` : ""}`, date: p.envoyeAt.toISOString() })) : [{ titre: "Aucune présentation" }] },
      { titre: "💶 Honoraires", lignes: e.factures.length ? e.factures.map((f) => ({ titre: `${euros(f.honoraires)} · ${f.candidat.prenom} ${f.candidat.nom}`, detail: `${STATUTS_FACTURE[f.statut]?.label ?? f.statut} · garantie jusqu'au ${f.finGarantie.toLocaleDateString("fr-FR")}`, date: f.dateEmbauche.toISOString() })) : [{ titre: "Aucune facture" }] },
      { titre: "✉️ Derniers échanges", lignes: echanges.length ? echanges.map((x) => ({ titre: deFraneo(x.acteur) ? "FRANEO RH" : x.acteur, detail: x.detail.slice(0, 200), date: x.createdAt.toISOString() })) : [{ titre: "Aucun échange" }] },
      ...(e.notes || e.contactNom ? [{ titre: "📝 Informations", champs: [...(e.contactNom ? [{ label: "Contact", valeur: `${e.contactNom}${e.contactPoste ? ` (${e.contactPoste})` : ""}` }] : []), ...(e.secteur ? [{ label: "Secteur", valeur: e.secteur }] : []), ...(e.notes ? [{ label: "Notes", valeur: e.notes }] : [])] }] : []),
    ],
    options: { utilisateur: e.utilisateurs.map((u) => opt(`${u.prenom} ${u.nom}`.trim() + ` · ${u.email}${u.actif ? "" : " (accès coupé)"}`, u.id)) },
  });
}

/** POST (portail) { action: infos | archiver | reactiver | supprimer, … } */
export async function POST(request: NextRequest, { params }: Ctx) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const id = (await params).id;
  const b = await request.json().catch(() => ({}));
  const e = await prisma.entreprise.findUnique({ where: { id }, include: { _count: { select: { presentations: true, factures: true } } } });
  if (!e) return erreur("Client introuvable", 404);
  switch (b.action) {
    case "infos": {
      const nom = t(b.nom, 160);
      if (!nom) return erreur("Le nom est obligatoire.");
      await prisma.entreprise.update({ where: { id }, data: { nom, siret: t(b.siret, 20) || null, email: t(b.email_client) || null, telephone: t(b.telephone, 30) || null, rue: t(b.rue) || null, codePostal: t(b.codePostal, 10) || null, ville: t(b.ville, 80) || null } });
      return ok("✓ Fiche enregistrée");
    }
    case "archiver": await prisma.entreprise.update({ where: { id }, data: { actif: false } }); return ok("Client suspendu : ses contacts n'ont plus accès");
    case "reactiver": await prisma.entreprise.update({ where: { id }, data: { actif: true } }); return ok("Client réactivé");
    case "supprimer": {
      // Registre anti-litiges : les présentations et factures prouvent qui a présenté quel candidat ; elles ne s'effacent pas.
      if (e._count.presentations || e._count.factures) return erreur(`« ${e.nom} » a ${e._count.presentations} présentation(s) et ${e._count.factures} facture(s) au registre anti-litiges : ce client ne peut pas être supprimé, suspendez-le.`, 409);
      await prisma.entreprise.delete({ where: { id } });
      return ok("Client supprimé, avec ses contacts et ses missions");
    }
  }
  return erreur("Action inconnue");
}
