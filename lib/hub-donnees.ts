// lib/hub-donnees.ts — données communes des routes /api/hub : clients, honoraires, demandes à traiter
import { prisma } from "@/lib/prisma";
import { MISSIONS_OUVERTES } from "@/lib/constantes";

export const court = (t: string | null | undefined, n = 220) => { const s = (t || "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
export const opt = (libelle: string, valeur: string) => `${libelle.replace(/::/g, ":")}::${valeur}`;
export const debutMois = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), 1);
/** Un message d'échange écrit par l'équipe (et non par le client) */
export const deFraneo = (acteur: string) => acteur.endsWith("(FRANEO RH)");

/** Marqueurs « lu / traité » (le registre des échanges ne se modifie jamais : l'état est gardé à part, dans Parametre) */
export const CLE_LU = (entrepriseId: string) => `echange_lu_${entrepriseId}`;
export const CLE_BESOIN = (missionId: string) => `besoin_vu_${missionId}`;
export async function marquer(cle: string, valeur: string | null) {
  if (valeur === null) await prisma.parametre.deleteMany({ where: { cle } });
  else await prisma.parametre.upsert({ where: { cle }, create: { cle, valeur }, update: { valeur } });
}

export async function listeClients() {
  const mois = debutMois();
  const l = await prisma.entreprise.findMany({
    where: { demo: false }, orderBy: { nom: "asc" },
    include: { utilisateurs: { where: { role: "CLIENT" }, select: { id: true } }, missions: { where: { statut: { in: MISSIONS_OUVERTES } }, select: { id: true } }, factures: { select: { honoraires: true, statut: true, dateEmbauche: true } } },
  });
  return l.map((e) => ({
    id: e.id, nom: e.nom, siret: e.siret, email: e.email, telephone: e.telephone, ville: e.ville,
    actif: e.actif, motif: e.actif ? null : "Suspendu", creeLe: e.createdAt,
    offre: `Honoraires ${e.tauxHonoraires} % · garantie ${e.garantieMois} mois${e.missions.length ? ` · ${e.missions.length} mission(s) ouverte(s)` : ""}`,
    salaries: null, comptes: e.utilisateurs.length,
    caMois: e.factures.filter((f) => f.dateEmbauche >= mois).reduce((t, f) => t + f.honoraires, 0),
    impaye: e.factures.filter((f) => f.statut === "ENVOYEE").reduce((t, f) => t + f.honoraires, 0),
  }));
}

type Demande = { id: string; type: string; typeLabel: string; objet: string; detail: string; client: { id: string; nom: string }; date: Date; statut: string; messages: number; repondre?: boolean };

/** Demandes à traiter, avec leur préfixe : ms échanges avec un client · bs besoin de recrutement déposé par un client */
export async function demandesOuvertes(traitees = false): Promise<Demande[]> {
  const [echanges, lus, besoins, vus] = await Promise.all([
    prisma.journalRegistre.findMany({ where: { type: "ECHANGE", entrepriseId: { not: null } }, orderBy: { createdAt: "desc" }, take: 2000, select: { entrepriseId: true, acteur: true, detail: true, createdAt: true } }),
    prisma.parametre.findMany({ where: { cle: { startsWith: "echange_lu_" } } }),
    prisma.mission.findMany({ where: { origine: "CLIENT", entreprise: { demo: false } }, orderBy: { createdAt: "desc" }, take: 200, include: { entreprise: { select: { id: true, nom: true } }, _count: { select: { offres: true } } } }),
    prisma.parametre.findMany({ where: { cle: { startsWith: "besoin_vu_" } }, select: { cle: true } }),
  ]);
  const lu = new Map(lus.map((p) => [p.cle.replace("echange_lu_", ""), new Date(p.valeur)]));
  const vusSet = new Set(vus.map((p) => p.cle.replace("besoin_vu_", "")));
  // Échanges groupés par client
  const parClient = new Map<string, typeof echanges>();
  for (const m of echanges) parClient.set(m.entrepriseId!, [...(parClient.get(m.entrepriseId!) ?? []), m]);
  const ents = await prisma.entreprise.findMany({ where: { id: { in: [...parClient.keys()] }, demo: false }, select: { id: true, nom: true } });
  const ms: Demande[] = [];
  for (const e of ents) {
    const l = parClient.get(e.id)!;
    const dernierClient = l.find((m) => !deFraneo(m.acteur));
    const ouverte = !!dernierClient && dernierClient.createdAt > (lu.get(e.id) ?? new Date(0)) && !deFraneo(l[0].acteur);
    if (ouverte === traitees) continue;
    ms.push({ id: `ms-${e.id}`, type: "ECHANGE", typeLabel: "Échange", objet: `Message de ${e.nom}`, detail: court(l[0].detail), client: { id: e.id, nom: e.nom }, date: l[0].createdAt, statut: ouverte ? "À répondre" : "Répondu", messages: l.length, repondre: true });
  }
  const bs: Demande[] = besoins
    .filter((m) => { const ouvert = !vusSet.has(m.id) && m._count.offres === 0 && MISSIONS_OUVERTES.includes(m.statut); return traitees ? !ouvert : ouvert; })
    .map((m) => ({ id: `bs-${m.id}`, type: "BESOIN", typeLabel: "Besoin de recrutement", objet: `${m.poste} (${m.lieu})`, detail: court(`${m.reference} · ${m.contrat} · ${m.nbPostes} poste(s)${m.description ? ` · ${m.description}` : ""}`), client: { id: m.entreprise.id, nom: m.entreprise.nom }, date: m.createdAt, statut: m._count.offres ? "Offre créée" : vusSet.has(m.id) ? "Traité" : "Sans offre", messages: 0, repondre: true }));
  return [...ms, ...bs].sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, traitees ? 60 : 300);
}
