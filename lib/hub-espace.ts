// lib/hub-espace.ts — pages de l'espace Jobs dans le portail (GET ?vue=<onglet>.<page>) et leurs actions (POST)
// Mêmes règles que l'admin de l'app (lib/actions/*) : contrôle anti-doublon, registre anti-litiges, e-mails, honoraires à l'embauche.
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { CANAUX_DIFFUSION, MISSIONS_OUVERTES, REGLES_RELANCE, STATUTS_CANDIDAT, STATUTS_FACTURE, STATUTS_MISSION, STATUTS_OFFRE, STATUTS_PRESENTATION, TYPES_NOTE, TYPES_REGISTRE, euros, fourchette, libelleEtape, slugifier } from "@/lib/constantes";
import { scoreMatching } from "@/lib/matching";
import { journaliser, presentationAnterieure } from "@/lib/registre";
import { APP_URL, envoyerMail } from "@/lib/notifications";
import { envoyerRelance, planifierRelances, reglesActives } from "@/lib/relances";
import { donneesCv, supprimerAncienCv } from "@/lib/stockage";
import { referenceAnonyme } from "@/lib/dossier-anonyme";
import { envoyerAlertesOffre } from "@/lib/alertes";
import { nouvelleReferenceMission } from "@/lib/references";
import { QUESTIONNAIRES, scoreAjuste } from "@/lib/questionnaires";
import { CLE_BESOIN, demandesOuvertes, marquer, opt } from "@/lib/hub-donnees";
import { adminJobs, nomAdmin } from "@/lib/hub";

type P = URLSearchParams;
type Valeurs = Record<string, unknown>;
type Res = { succes?: boolean; message?: string; erreur?: string; status?: number };
const OK = (message: string): Res => ({ succes: true, message });
const KO = (erreur: string, status = 400): Res => ({ erreur, status });
const txt = (v: unknown, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : typeof v === "number" ? String(v) : "");
const ident = (v: unknown) => (/^[\w-]{1,60}$/.test(txt(v, 80)) ? txt(v, 80) : "");
const nombre = (v: unknown) => { const s = txt(v, 30).replace(/\s/g, "").replace(",", "."); const n = Number(s); return s && Number.isFinite(n) ? n : null; };
const liste = (v: unknown) => txt(v, 3000).split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
const coche = (v: unknown) => v === true || v === "oui" || v === "on" || v === "true";
const codeDe = (table: Record<string, { label: string }>, libelle: string | null) => (libelle ? Object.entries(table).find(([, x]) => x.label === libelle)?.[0] : undefined);
const nomC = (c: { prenom: string; nom: string }) => `${c.prenom} ${c.nom}`.trim();
const libMission = (m: { reference: string; poste: string }) => `${m.reference} · ${m.poste}`;
const refDuFiltre = (v: string | null) => (v ?? "").split(" · ")[0];

/** Lien « choisir mon mot de passe » (valable 7 jours) pour un contact client ou un consultant */
export async function inviter(u: { id: string; email: string; prenom: string }, titre: string, lignes: string[]) {
  const token = randomBytes(32).toString("hex");
  await prisma.tokenReset.create({ data: { token, utilisateurId: u.id, expireAt: new Date(Date.now() + 7 * 86400000) } });
  const ok = await envoyerMail({ a: u.email, sujet: titre, titre: `Bonjour ${u.prenom},`, lignes, lien: `${APP_URL}/reinitialiser-mot-de-passe?token=${token}`, bouton: "Choisir mon mot de passe" });
  return ok;
}
const mdpAleatoire = async () => bcrypt.hash(randomBytes(24).toString("hex"), 10);

/** « Embauché » : facture d'honoraires (taux du client), candidat recruté, mission pourvue quand tous les postes le sont */
async function embaucher(candidatureId: string, salaire: number, auteur: string): Promise<Res> {
  const cand = await prisma.candidature.findUnique({ where: { id: candidatureId }, include: { mission: { include: { entreprise: true } } } });
  if (!cand?.mission) return KO("Cette candidature n'est liée à aucune mission.");
  if (!(salaire > 0)) return KO("Indiquez le salaire annuel brut pour calculer les honoraires.");
  const m = cand.mission;
  const date = new Date(), fin = new Date(date);
  fin.setMonth(fin.getMonth() + m.entreprise.garantieMois);
  const honoraires = Math.round((salaire * m.entreprise.tauxHonoraires) / 100);
  await prisma.$transaction([
    prisma.candidature.update({ where: { id: cand.id }, data: { etape: "EMBAUCHE" } }),
    prisma.candidat.update({ where: { id: cand.candidatId }, data: { statut: "RECRUTE" } }),
    prisma.facture.create({ data: { missionId: m.id, candidatId: cand.candidatId, entrepriseId: m.entrepriseId, salaireAnnuel: Math.round(salaire), taux: m.entreprise.tauxHonoraires, honoraires, dateEmbauche: date, finGarantie: fin } }),
    prisma.note.create({ data: { candidatId: cand.candidatId, type: "NOTE_INTERNE", texte: `Embauché sur la mission ${m.reference} (${Math.round(salaire)} € brut/an).`, auteur } }),
  ]);
  const embauches = await prisma.candidature.count({ where: { missionId: m.id, etape: "EMBAUCHE" } });
  if (embauches >= m.nbPostes) await prisma.mission.update({ where: { id: m.id }, data: { statut: "POURVUE", dateCloture: new Date() } });
  return OK(`✓ Embauche enregistrée : honoraires de ${euros(honoraires)} à émettre`);
}

/** Ajout au pipeline d'une mission (sans doublon) */
async function ajouterAuPipeline(candidatId: string, missionId: string, auteur: string): Promise<Res> {
  if (!candidatId || !missionId) return KO("Choisissez la mission.");
  if (await prisma.candidature.findFirst({ where: { candidatId, missionId } })) return OK("Déjà dans le pipeline de cette mission");
  await prisma.candidature.create({ data: { candidatId, missionId, source: "Matching", etape: "PREQUALIFICATION" } });
  await prisma.note.create({ data: { candidatId, type: "NOTE_INTERNE", texte: "Ajouté au pipeline d'une mission.", auteur } });
  return OK("✓ Ajouté au pipeline");
}

const missionsOuvertes = () => prisma.mission.findMany({ where: { statut: { in: MISSIONS_OUVERTES }, entreprise: { demo: false } }, orderBy: { createdAt: "desc" }, include: { entreprise: { select: { nom: true } } } });

/* =========================================================
   GET : pages
   ========================================================= */
export async function lire(vue: string, p: P) {
  const q = (p.get("q") ?? "").trim();
  const id = p.get("id") ?? "";
  const maintenant = new Date();
  const ci = { contains: q, mode: "insensitive" as const };

  switch (vue) {
    case "bord.accueil": {
      const debutAnnee = new Date(maintenant.getFullYear(), 0, 1), il7j = new Date(Date.now() - 7 * 86400000), il5j = new Date(Date.now() - 5 * 86400000);
      const [publiees, vivier, nouveaux7j, ouvertes, sansRetour, factures, relances, demandes, aRelire, recentes, parSource, parMetier] = await Promise.all([
        prisma.offre.count({ where: { statut: "PUBLIEE" } }),
        prisma.candidat.count({ where: { demo: false } }), prisma.candidat.count({ where: { demo: false, createdAt: { gte: il7j } } }),
        prisma.mission.count({ where: { statut: { in: MISSIONS_OUVERTES }, entreprise: { demo: false } } }),
        prisma.presentation.findMany({ where: { statut: "EN_ATTENTE", entreprise: { demo: false } }, include: { candidat: { select: { prenom: true, nom: true } }, entreprise: { select: { nom: true } } }, orderBy: { envoyeAt: "asc" } }),
        prisma.facture.findMany({ where: { entreprise: { demo: false }, dateEmbauche: { gte: debutAnnee } }, select: { honoraires: true, statut: true } }),
        prisma.relance.count({ where: { envoyeeAt: null, prevueLe: { lte: maintenant }, candidat: { demo: false } } }),
        demandesOuvertes(),
        prisma.candidature.count({ where: { aRelire: true, candidat: { demo: false } } }),
        prisma.candidature.findMany({ where: { etape: "NOUVEAU", candidat: { demo: false }, retireeAt: null }, orderBy: { createdAt: "desc" }, take: 5, include: { candidat: { select: { id: true, prenom: true, nom: true, scoreTest: true } }, offre: { select: { titre: true } }, mission: { select: { poste: true } } } }),
        prisma.candidat.groupBy({ by: ["source"], where: { demo: false }, _count: true }),
        prisma.candidat.groupBy({ by: ["metier"], where: { demo: false }, _count: true }),
      ]);
      return {
        kpis: [
          { label: "Offres publiées", valeur: String(publiees) },
          { label: "CVthèque", valeur: String(vivier), detail: `+${nouveaux7j} sur 7 jours` },
          { label: "Missions ouvertes", valeur: String(ouvertes) },
          { label: "Présentations sans retour", valeur: String(sansRetour.length), alerte: sansRetour.some((x) => x.envoyeAt < il5j) },
          { label: `Embauches ${maintenant.getFullYear()}`, valeur: String(factures.length) },
          { label: `Honoraires ${maintenant.getFullYear()}`, valeur: euros(factures.reduce((t, f) => t + f.honoraires, 0)), detail: `${euros(factures.filter((f) => f.statut !== "PAYEE").reduce((t, f) => t + f.honoraires, 0))} non payés` },
          { label: "Relances à envoyer", valeur: String(relances) },
          { label: "Réponses libres à noter", valeur: String(aRelire), alerte: aRelire > 0 },
        ],
        aTraiter: [
          ...demandes.slice(0, 6).map((d) => ({ titre: `${d.typeLabel} : ${d.objet}`, detail: d.client.nom, lien: `/demandes?app=jobs&d=jobs:${d.id}`, date: d.date.toISOString() })),
          ...sansRetour.filter((x) => x.envoyeAt < il5j).slice(0, 5).map((x) => ({ titre: `Sans retour : ${nomC(x.candidat)}`, detail: `${x.entreprise.nom} · envoyé il y a ${Math.floor((Date.now() - x.envoyeAt.getTime()) / 86400000)} j`, vue: "presentations.registre", id: x.id, date: x.envoyeAt.toISOString() })),
          ...recentes.map((c) => ({ titre: `${nomC(c.candidat)} · ${c.offre?.titre ?? c.mission?.poste ?? "candidature spontanée"}`, detail: c.candidat.scoreTest != null ? `Score au test : ${c.candidat.scoreTest} %` : "Nouvelle candidature", vue: "candidats.cvtheque", id: c.candidat.id, date: c.createdAt.toISOString() })),
        ],
        graphiques: [
          { titre: "Candidats par source", barres: parSource.sort((a, b) => b._count - a._count).slice(0, 7).map((x) => ({ label: x.source, valeur: x._count })) },
          { titre: "Candidats par catégorie", barres: parMetier.sort((a, b) => b._count - a._count).slice(0, 8).map((x) => ({ label: x.metier, valeur: x._count })) },
        ],
        pastilles: { "missions.besoins": demandes.filter((d) => d.id.startsWith("bs-")).length },
      };
    }

    case "missions.liste": {
      const statut = codeDe(STATUTS_MISSION, p.get("f_statut"));
      const [l, clients] = await Promise.all([
        prisma.mission.findMany({ where: { entreprise: { demo: false }, ...(statut ? { statut } : {}), ...(q ? { OR: [{ poste: ci }, { reference: ci }, { lieu: ci }, { entreprise: { nom: ci } }] } : {}) }, orderBy: { createdAt: "desc" }, take: 300, include: { entreprise: { select: { nom: true } }, _count: { select: { candidatures: true, presentations: true } } } }),
        prisma.entreprise.findMany({ where: { demo: false, actif: true }, select: { id: true, nom: true }, orderBy: { nom: "asc" } }),
      ]);
      return {
        lignes: l.map((m) => ({ id: m.id, reference: m.reference, poste: m.poste, client: m.entreprise.nom, categorie: m.categorie, candidats: m._count.candidatures, presentations: m._count.presentations, creee: m.createdAt, statut: STATUTS_MISSION[m.statut]?.label ?? m.statut, lieu: m.lieu, contrat: m.contrat, salaire: fourchette(m.salaireMin, m.salaireMax), consultant: m.consultant ?? "—", origine: m.origine === "CLIENT" ? "Besoin déposé par le client" : "FRANEO RH", description: m.description ?? "" })),
        options: { client: clients.map((c) => opt(c.nom, c.id)) },
      };
    }

    case "missions.pipeline": {
      const ouvertes = await missionsOuvertes();
      const ref = refDuFiltre(p.get("f_mission"));
      const cible = ref ? await prisma.mission.findUnique({ where: { reference: ref }, select: { id: true } }) : null;
      const l = await prisma.candidature.findMany({
        where: { retireeAt: null, candidat: { demo: false }, ...(cible ? { missionId: cible.id } : { missionId: { in: ouvertes.map((m) => m.id) } }), ...(q ? { candidat: { demo: false, OR: [{ prenom: ci }, { nom: ci }] } } : {}) },
        orderBy: { updatedAt: "desc" }, take: 400, include: { candidat: true, mission: { select: { reference: true, poste: true } } },
      });
      const sel = id ? l.find((c) => c.id === id) : null;
      return {
        kpis: [{ label: cible ? "Candidatures de la mission" : "Candidatures (missions ouvertes)", valeur: String(l.length) }, { label: "Présentés", valeur: String(l.filter((c) => ["PRESENTE", "ENTRETIEN_CLIENT", "PROPOSITION", "EMBAUCHE"].includes(c.etape)).length) }, { label: "Embauchés", valeur: String(l.filter((c) => c.etape === "EMBAUCHE").length) }],
        lignes: l.map((c) => ({ id: c.id, etape: c.etape, titre: nomC(c.candidat), detail: [cible ? null : c.mission?.reference, c.scoreTest != null ? `test ${c.scoreTest} %` : null, c.candidat.disponibilite, c.source].filter(Boolean).join(" · ") })),
        ...(sel ? { fiche: { titre: nomC(sel.candidat), sousTitre: `${sel.mission ? libMission(sel.mission) : "Sans mission"} · ${libelleEtape(sel.etape)}`, sections: [{ titre: "Candidat", champs: [{ label: "Poste recherché", valeur: sel.candidat.poste ?? "—" }, { label: "Ville", valeur: sel.candidat.ville ?? "—" }, { label: "Disponibilité", valeur: sel.candidat.disponibilite ?? "—" }, { label: "Salaire souhaité", valeur: sel.candidat.salaireSouhaite ? euros(sel.candidat.salaireSouhaite) : "—" }, { label: "Score au test", valeur: sel.scoreTest != null ? `${sel.scoreTest} %` : "—" }, { label: "Source", valeur: sel.source ?? sel.candidat.source }] }] } } : {}),
        options: { f_mission: ouvertes.map(libMission) },
      };
    }

    case "missions.matching": {
      const ouvertes = await missionsOuvertes();
      const ref = refDuFiltre(p.get("f_mission"));
      const m = ref ? await prisma.mission.findUnique({ where: { reference: ref } }) : null;
      const base = { f_mission: ouvertes.map(libMission), mission: ouvertes.map((x) => opt(libMission(x), x.id)) };
      if (!m) return { kpis: [{ label: "Choisissez une mission", valeur: "↑", detail: "avec le filtre Mission" }], lignes: [], options: base };
      const deja = new Set((await prisma.candidature.findMany({ where: { missionId: m.id }, select: { candidatId: true } })).map((x) => x.candidatId));
      const cands = await prisma.candidat.findMany({ where: { demo: false, statut: { notIn: ["RECRUTE", "NON_RETENU"] }, NOT: { nom: "RGPD" }, ...(q ? { OR: [{ prenom: ci }, { nom: ci }, { ville: ci }] } : {}) }, take: 1500 });
      const scores = cands.filter((c) => !deja.has(c.id)).map((c) => ({ c, s: scoreMatching(c, m).total })).sort((a, b) => b.s - a.s).slice(0, 60);
      return {
        kpis: [{ label: "Mission", valeur: m.reference, detail: m.poste }, { label: "Déjà dans le pipeline", valeur: String(deja.size) }],
        lignes: scores.map(({ c, s }) => ({ id: c.id, candidat: nomC(c), metier: c.metier, ville: c.ville ?? "—", dispo: c.disponibilite ?? "—", statut: STATUTS_CANDIDAT[c.statut]?.label ?? c.statut, score: s })),
        options: base,
      };
    }

    case "missions.besoins": {
      const [l, vus] = await Promise.all([
        prisma.mission.findMany({ where: { origine: "CLIENT", entreprise: { demo: false }, ...(q ? { OR: [{ poste: ci }, { entreprise: { nom: ci } }] } : {}) }, orderBy: { createdAt: "desc" }, take: 200, include: { entreprise: { select: { nom: true } }, _count: { select: { offres: true } } } }),
        prisma.parametre.findMany({ where: { cle: { startsWith: "besoin_vu_" } }, select: { cle: true } }),
      ]);
      const v = new Set(vus.map((x) => x.cle.replace("besoin_vu_", "")));
      return {
        lignes: l.map((m) => ({ id: m.id, date: m.createdAt, reference: m.reference, poste: m.poste, client: m.entreprise.nom, contrat: m.contrat, offres: m._count.offres, etat: m._count.offres ? "Offre créée" : v.has(m.id) ? "Ignoré" : "Sans offre", lieu: m.lieu, description: m.description ?? "" })),
      };
    }

    case "offres.liste": {
      const statut = codeDe(STATUTS_OFFRE, p.get("f_statut"));
      const [l, ouvertes] = await Promise.all([
        prisma.offre.findMany({ where: { ...(statut ? { statut } : {}), ...(q ? { OR: [{ titre: ci }, { lieu: ci }] } : {}) }, orderBy: { createdAt: "desc" }, take: 300, include: { mission: { select: { reference: true } }, _count: { select: { candidatures: true } } } }),
        missionsOuvertes(),
      ]);
      const sel = id ? l.find((o) => o.id === id) : null;
      return {
        lignes: l.map((o) => ({ id: o.id, titre: o.titre, mission: o.mission?.reference ?? "—", questionnaire: o.questionnaire === "auto" ? "Automatique" : o.questionnaire === "aucun" ? "Aucun" : QUESTIONNAIRES[o.questionnaire]?.nom ?? o.questionnaire, candidatures: o._count.candidatures, publiee: o.publieeAt ?? "", statut: STATUTS_OFFRE[o.statut]?.label ?? o.statut, lieu: o.lieu, contrat: o.contrat, salaire: o.salaire ?? "—" })),
        ...(sel ? { fiche: { titre: sel.titre, sousTitre: `${STATUTS_OFFRE[sel.statut]?.label ?? sel.statut} · ${sel.lieu} · ${sel.contrat}`, sections: [
          { titre: "Liens de diffusion (la source de chaque candidature est enregistrée)", lignes: [...CANAUX_DIFFUSION, "Cooptation", "Réseau Franeo"].map((c) => ({ titre: c, detail: `${APP_URL}/offres/${sel.slug}?source=${encodeURIComponent(c)}` })) },
          { titre: "Annonce", champs: [{ label: "Description", valeur: sel.description.slice(0, 600) }, ...(sel.salaire ? [{ label: "Salaire", valeur: sel.salaire }] : []), { label: "Candidatures", valeur: String(sel._count.candidatures) }] },
        ] } } : {}),
        options: { mission: ouvertes.map((m) => opt(`${libMission(m)} (${m.entreprise.nom})`, m.id)) },
      };
    }

    case "offres.questionnaires": {
      const g = await prisma.candidature.groupBy({ by: ["questionnaire"], where: { questionnaire: { not: null }, candidat: { demo: false } }, _count: true, _avg: { scoreTest: true, dureeTestSec: true } });
      const aRelire = await prisma.candidature.groupBy({ by: ["questionnaire"], where: { aRelire: true, candidat: { demo: false } }, _count: true });
      return {
        lignes: Object.values(QUESTIONNAIRES).map((qz) => { const x = g.find((y) => y.questionnaire === qz.cle); return { id: qz.cle, nom: qz.nom, passages: x?._count ?? 0, scoreMoyen: x?._avg.scoreTest != null ? Math.round(x._avg.scoreTest) : "", aRelire: aRelire.find((y) => y.questionnaire === qz.cle)?._count ?? 0, duree: x?._avg.dureeTestSec ? `${Math.round(x._avg.dureeTestSec / 60)} min` : "—" }; }).sort((a, b) => b.passages - a.passages),
      };
    }

    case "offres.sourcing": {
      const l = await prisma.candidature.findMany({ where: { candidat: { demo: false } }, select: { source: true, etape: true, candidat: { select: { source: true } } }, take: 20000 });
      const g = new Map<string, { n: number; pres: number; emb: number }>();
      for (const c of l) { const s = c.source || c.candidat.source || "Autre"; const x = g.get(s) ?? { n: 0, pres: 0, emb: 0 }; x.n++; if (["PRESENTE", "ENTRETIEN_CLIENT", "PROPOSITION", "EMBAUCHE"].includes(c.etape)) x.pres++; if (c.etape === "EMBAUCHE") x.emb++; g.set(s, x); }
      return { lignes: [...g.entries()].sort((a, b) => b[1].n - a[1].n).map(([s, x]) => ({ id: s, source: s, candidatures: x.n, presentes: x.pres, embauches: x.emb, taux: x.n ? Math.round((x.emb / x.n) * 100) : 0 })) };
    }

    case "candidats.cvtheque": {
      const statut = codeDe(STATUTS_CANDIDAT, p.get("f_statut")), metier = p.get("f_metier"), source = p.get("f_source");
      const [l, ouvertes] = await Promise.all([
        prisma.candidat.findMany({ where: { demo: false, ...(statut ? { statut } : {}), ...(metier ? { metier } : {}), ...(source ? { source } : {}), ...(q ? { OR: [{ prenom: ci }, { nom: ci }, { poste: ci }, { ville: ci }, { email: ci }] } : {}) }, orderBy: { createdAt: "desc" }, take: 500 }),
        missionsOuvertes(),
      ]);
      const sel = id ? await prisma.candidat.findUnique({ where: { id }, include: {
        candidatures: { orderBy: { createdAt: "desc" }, include: { mission: { select: { reference: true, poste: true } }, offre: { select: { titre: true } } } },
        entretiens: { orderBy: { date: "desc" } }, presentations: { orderBy: { envoyeAt: "desc" }, include: { entreprise: { select: { nom: true } }, mission: { select: { reference: true } } } },
        notes: { orderBy: { createdAt: "desc" }, take: 15 }, compte: { select: { actif: true } },
      } }) : null;
      return {
        lignes: l.map((c) => ({ id: c.id, nom: nomC(c), poste: c.poste ?? "—", metier: c.metier, ville: c.ville ?? "—", source: c.source, score: c.scoreTest ?? "", dispo: c.disponibilite ?? "—", statut: STATUTS_CANDIDAT[c.statut]?.label ?? c.statut })),
        ...(sel ? { fiche: {
          titre: nomC(sel), sousTitre: `${STATUTS_CANDIDAT[sel.statut]?.label ?? sel.statut} · ${sel.poste ?? sel.metier}${sel.compte ? (sel.compte.actif ? " · espace candidat actif" : " · espace candidat invité") : ""}`,
          sections: [
            { titre: "Coordonnées et profil", champs: [{ label: "E-mail", valeur: sel.email ?? "—" }, { label: "Téléphone", valeur: sel.telephone ?? "—" }, { label: "Ville", valeur: sel.ville ?? "—" }, { label: "Mobilité", valeur: sel.mobilite ?? "—" }, { label: "Expérience", valeur: sel.experience ?? "—" }, { label: "Niveau", valeur: sel.niveau ?? "—" }, { label: "Disponibilité", valeur: sel.disponibilite ?? "—" }, { label: "Salaire souhaité", valeur: sel.salaireSouhaite ? euros(sel.salaireSouhaite) : "—" }, { label: "Compétences", valeur: sel.competences.join(", ") || "—" }, { label: "CV", valeur: sel.cvNom ?? "aucun" }, { label: "Accord RGPD", valeur: sel.consentementAt ? sel.consentementAt.toLocaleDateString("fr-FR") : "non" }] },
            { titre: "Candidatures et tests", lignes: sel.candidatures.length ? sel.candidatures.map((c) => ({ titre: `${c.mission ? libMission(c.mission) : c.offre?.titre ?? "Spontanée"} · ${libelleEtape(c.etape)}`, detail: [c.scoreTest != null ? `test ${c.scoreTest} %` : null, c.aRelire ? "réponse libre à noter" : null, c.noteLibre != null ? `réponse libre ${c.noteLibre}/5` : null, c.dureeTestSec ? `${Math.round(c.dureeTestSec / 60)} min` : null, c.retireeAt ? "retirée par le candidat" : null].filter(Boolean).join(" · "), date: c.createdAt.toISOString() })) : [{ titre: "Aucune candidature" }] },
            { titre: "Entretiens FRANEO", lignes: sel.entretiens.length ? sel.entretiens.map((e) => ({ titre: `${e.score}/100 · ${e.consultant}`, detail: `Compétences ${e.competences} · Expérience ${e.experience} · Motivation ${e.motivation} · Communication ${e.communication} · Adéquation ${e.adequation}${e.commentaires ? ` · ${e.commentaires}` : ""}`, date: e.date.toISOString() })) : [{ titre: "Aucun entretien" }] },
            { titre: "Présentations", lignes: sel.presentations.length ? sel.presentations.map((x) => ({ titre: `${x.entreprise.nom} · ${x.mission.reference}`, detail: `${STATUTS_PRESENTATION[x.statut]?.label ?? x.statut}${x.anonyme ? " · anonyme" : ""}`, date: x.envoyeAt.toISOString() })) : [{ titre: "Jamais présenté" }] },
            { titre: "Journal", lignes: sel.notes.length ? sel.notes.map((n) => ({ titre: `${TYPES_NOTE[n.type] ?? n.type} · ${n.auteur}`, detail: n.texte, date: n.createdAt.toISOString() })) : [{ titre: "Journal vide" }] },
          ],
        } } : {}),
        options: {
          candidature: sel ? sel.candidatures.filter((c) => c.scoreTest != null || c.aRelire).map((c) => opt(`${c.mission ? libMission(c.mission) : c.offre?.titre ?? "Spontanée"}${c.aRelire ? " (à noter)" : ""}`, c.id)) : [],
          mission: ouvertes.map((m) => opt(`${libMission(m)} (${m.entreprise.nom})`, m.id)),
        },
      };
    }

    case "candidats.relances": {
      const etat = p.get("f_etat");
      const [l, regles] = await Promise.all([
        prisma.relance.findMany({ where: { candidat: { demo: false, ...(q ? { OR: [{ prenom: ci }, { nom: ci }] } : {}) }, ...(etat === "À envoyer" ? { envoyeeAt: null, prevueLe: { lte: maintenant } } : etat === "Prévues" ? { envoyeeAt: null, prevueLe: { gt: maintenant } } : etat === "Envoyées" ? { envoyeeAt: { not: null } } : {}) }, orderBy: { prevueLe: "asc" }, take: 400, include: { candidat: { select: { prenom: true, nom: true, email: true } } } }),
        reglesActives(),
      ]);
      return {
        kpis: Object.entries(REGLES_RELANCE).map(([k, r]) => ({ label: `${r.titre} · ${r.objectif}`, valeur: regles[k] ? "Activée" : "Désactivée" })),
        lignes: l.map((r) => ({ id: r.id, candidat: nomC(r.candidat), relance: REGLES_RELANCE[r.regle]?.titre ?? r.regle, prevue: r.prevueLe, statut: r.envoyeeAt ? "Envoyée" : !r.candidat.email ? "Sans e-mail" : r.prevueLe <= maintenant ? "À envoyer" : "Prévue" })),
      };
    }

    case "presentations.registre": {
      const statut = codeDe(STATUTS_PRESENTATION, p.get("f_retour"));
      const l = await prisma.presentation.findMany({ where: { entreprise: { demo: false }, ...(statut ? { statut } : {}), ...(q ? { OR: [{ candidat: { OR: [{ prenom: ci }, { nom: ci }] } }, { entreprise: { nom: ci } }, { mission: { reference: ci } }] } : {}) }, orderBy: { envoyeAt: "desc" }, take: 300, include: { candidat: { select: { prenom: true, nom: true } }, entreprise: { select: { nom: true } }, mission: { select: { reference: true, poste: true } } } });
      return {
        kpis: [{ label: "Présentations", valeur: String(l.length) }, { label: "Sans retour", valeur: String(l.filter((x) => x.statut === "EN_ATTENTE").length), alerte: l.some((x) => x.statut === "EN_ATTENTE") }, { label: "Retenus", valeur: String(l.filter((x) => x.statut === "RETENU").length) }],
        lignes: l.map((x) => ({ id: x.id, candidat: `${nomC(x.candidat)}${x.anonyme ? " (anonyme)" : ""}`, client: x.entreprise.nom, mission: `${x.mission.reference} · ${x.mission.poste}`, envoye: x.envoyeAt, ouvert: x.ouvertAt ?? "", cv: x.cvTelechargeAt ?? "", retour: STATUTS_PRESENTATION[x.statut]?.label ?? x.statut, consultant: x.consultant, destinataires: x.destinataires.join(", "), motif: x.motifRefus ?? "", feedback: x.feedback ?? "" })),
      };
    }

    case "presentations.journal": {
      const type = codeDe(TYPES_REGISTRE, p.get("f_type"));
      const l = await prisma.journalRegistre.findMany({ where: { ...(type ? { type } : {}), ...(q ? { OR: [{ detail: ci }, { acteur: ci }] } : {}) }, orderBy: { createdAt: "desc" }, take: 300 });
      const ents = await prisma.entreprise.findMany({ where: { id: { in: [...new Set(l.map((x) => x.entrepriseId).filter((x): x is string => !!x))] } }, select: { id: true, nom: true, demo: true } });
      return {
        lignes: l.filter((x) => !ents.find((e) => e.id === x.entrepriseId)?.demo).map((x) => ({ id: x.id, date: x.createdAt, type: `${TYPES_REGISTRE[x.type]?.icone ?? ""} ${TYPES_REGISTRE[x.type]?.label ?? x.type}`.trim(), detail: x.detail, client: ents.find((e) => e.id === x.entrepriseId)?.nom ?? "—", acteur: x.acteur })),
      };
    }

    case "facturation.factures": {
      const statut = codeDe(STATUTS_FACTURE, p.get("f_statut"));
      const l = await prisma.facture.findMany({ where: { entreprise: { demo: false }, ...(statut ? { statut } : {}), ...(q ? { OR: [{ entreprise: { nom: ci } }, { candidat: { OR: [{ prenom: ci }, { nom: ci }] } }] } : {}) }, orderBy: { dateEmbauche: "desc" }, include: { entreprise: { select: { nom: true } }, candidat: { select: { prenom: true, nom: true } }, mission: { select: { reference: true, poste: true } } } });
      const somme = (s: string) => euros(l.filter((f) => f.statut === s).reduce((t, f) => t + f.honoraires, 0));
      return {
        kpis: [{ label: "À émettre", valeur: somme("A_EMETTRE"), alerte: l.some((f) => f.statut === "A_EMETTRE") }, { label: "Envoyées", valeur: somme("ENVOYEE") }, { label: "Payées", valeur: somme("PAYEE") }],
        lignes: l.map((f) => ({ id: f.id, date: f.dateEmbauche, client: f.entreprise.nom, candidat: nomC(f.candidat), mission: `${f.mission.reference} · ${f.mission.poste}`, montant: f.honoraires, garantie: f.finGarantie, statut: STATUTS_FACTURE[f.statut]?.label ?? f.statut, salaire: euros(f.salaireAnnuel), taux: `${f.taux} %` })),
      };
    }

    case "parametres.equipe": {
      const l = await prisma.utilisateur.findMany({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });
      return { lignes: l.map((u) => ({ id: u.id, nom: nomC(u), email: u.email, statut: u.actif ? "Actif" : "Désactivé", creee: u.createdAt })) };
    }
    case "parametres.outils": return { lignes: [] };
  }
  return null;
}

/* =========================================================
   POST : actions des pages
   ========================================================= */
export async function agir(b: { vue?: string; action?: string; id?: string; ids?: string[]; valeurs?: Valeurs; email?: string }): Promise<Res> {
  const v = b.valeurs ?? {};
  const id = ident(b.id);
  const cle = `${b.vue}:${b.action}`;
  const a = await adminJobs(b.email);
  const auteur = a ? nomAdmin(a) : "FRANEO RH";
  try {
    switch (cle) {
      /* ----- Missions ----- */
      case "missions.liste:creer": return creerMission(ident(v.client), v);
      case "missions.liste:modifier": {
        const m = await prisma.mission.findUnique({ where: { id } });
        if (!m) return KO("Mission introuvable", 404);
        const n = (k: string) => (txt(v[k]) ? nombre(v[k]) : undefined);
        await prisma.mission.update({ where: { id }, data: {
          ...(txt(v.poste) ? { poste: txt(v.poste, 160) } : {}), ...(txt(v.lieu) ? { lieu: txt(v.lieu, 120) } : {}), ...(txt(v.categorie) ? { categorie: txt(v.categorie, 60) } : {}), ...(txt(v.contrat) ? { contrat: txt(v.contrat, 30) } : {}),
          ...(n("nbPostes") ? { nbPostes: Math.max(1, Math.round(n("nbPostes")!)) } : {}), ...(n("salaireMin") !== undefined ? { salaireMin: n("salaireMin") } : {}), ...(n("salaireMax") !== undefined ? { salaireMax: n("salaireMax") } : {}),
          ...(txt(v.competences) ? { competences: liste(v.competences) } : {}), ...(["description", "taches", "profilRecherche", "avantages", "consultant"] as const).reduce((o, k) => (typeof v[k] === "string" && txt(v[k]) ? { ...o, [k]: txt(v[k], 5000) } : o), {}),
        } });
        return OK("✓ Mission modifiée");
      }
      case "missions.liste:statut": {
        const statut = txt(v.statut);
        if (!STATUTS_MISSION[statut]) return KO("Statut inconnu");
        await prisma.mission.update({ where: { id }, data: { statut, dateCloture: statut === "POURVUE" || statut === "CLOTUREE" ? new Date() : null } });
        return OK(`✓ Mission : ${STATUTS_MISSION[statut].label}`);
      }
      case "missions.liste:supprimer": {
        const [pres, fact] = await Promise.all([prisma.presentation.count({ where: { missionId: id } }), prisma.facture.count({ where: { missionId: id } })]);
        if (pres || fact) return KO("Cette mission a des présentations ou des factures (registre anti-litiges) : elle ne peut pas être supprimée. Passez-la en « Clôturée ».", 409);
        await prisma.mission.delete({ where: { id } });
        return OK("Mission supprimée");
      }
      case "missions.pipeline:etape": {
        const etape = txt(v.etape);
        if (!libelleEtape(etape) || libelleEtape(etape) === etape) return KO("Étape inconnue");
        const c = await prisma.candidature.findUnique({ where: { id }, include: { candidat: true, mission: true } });
        if (!c) return KO("Candidature introuvable", 404);
        if (etape === "EMBAUCHE") {
          const salaire = c.candidat.salaireSouhaite ?? c.mission?.salaireMax ?? c.mission?.salaireMin ?? 0;
          if (!salaire) return KO("Pour « Embauché », ouvrez la fiche et utilisez « Marquer embauché » avec le salaire (il sert au calcul des honoraires).");
          return embaucher(id, salaire, auteur);
        }
        await prisma.candidature.update({ where: { id }, data: { etape } });
        const carte: Record<string, string> = { PRESENTABLE: "PRESENTABLE", ENTRETIEN_FRANEO: "ENTRETIEN_REALISE", PREQUALIFICATION: "A_CONTACTER", REFUSE: "NON_RETENU" };
        if (carte[etape]) await prisma.candidat.update({ where: { id: c.candidatId }, data: { statut: carte[etape], dernierContact: new Date() } });
        await prisma.note.create({ data: { candidatId: c.candidatId, type: "NOTE_INTERNE", texte: `Pipeline : étape « ${libelleEtape(etape)} »`, auteur } });
        return OK(`✓ ${libelleEtape(etape)}`);
      }
      case "missions.pipeline:embauche": return embaucher(id, nombre(v.salaire) ?? 0, auteur);
      case "missions.pipeline:retirer": await prisma.candidature.delete({ where: { id } }); return OK("Candidature retirée du pipeline");
      case "missions.matching:pipeline.ajouter": return ajouterAuPipeline(id, ident(v.mission), auteur);
      case "missions.besoins:offre.creer": {
        const m = await prisma.mission.findUnique({ where: { id } });
        if (!m) return KO("Besoin introuvable", 404);
        await prisma.offre.create({ data: { slug: await slugUnique(m.poste), titre: m.poste, lieu: m.lieu, description: m.description || `${m.poste} (${m.contrat}) à ${m.lieu}.`, missionId: m.id, categorie: m.categorie, contrat: m.contrat, salaire: m.salaireMin || m.salaireMax ? fourchette(m.salaireMin, m.salaireMax) : null, taches: m.taches, profil: m.profilRecherche, competences: m.competences, avantages: m.avantages, questionsPerso: (m.questionsPerso ?? undefined) as Prisma.InputJsonValue | undefined, statut: "BROUILLON" } });
        await marquer(CLE_BESOIN(m.id), "1");
        return OK("✓ Offre créée en brouillon : relisez-la dans Offres, puis publiez-la");
      }
      case "missions.besoins:ignorer": await marquer(CLE_BESOIN(id), "1"); return OK("Besoin marqué traité");

      /* ----- Offres ----- */
      case "offres.liste:creer": {
        const titre = txt(v.titre, 160), lieu = txt(v.lieu, 120), description = txt(v.description, 10000);
        if (!titre || !lieu || !description) return KO("Titre, lieu et description sont obligatoires.");
        const publier = coche(v.publier);
        const o = await prisma.offre.create({ data: { slug: await slugUnique(titre), titre, lieu, description, missionId: ident(v.mission) || null, categorie: txt(v.categorie, 60) || "Autres", contrat: txt(v.contrat, 30) || "CDI", salaire: txt(v.salaire, 60) || null, taches: txt(v.taches, 5000) || null, profil: txt(v.profil, 5000) || null, competences: liste(v.competences), avantages: txt(v.avantages, 3000) || null, questionnaire: txt(v.questionnaire, 30) || "auto", seuilTest: Math.max(0, Math.min(100, Math.round(nombre(v.seuilTest) ?? 0))), statut: publier ? "PUBLIEE" : "BROUILLON", publieeAt: publier ? new Date() : null, diffusion: CANAUX_DIFFUSION } });
        const alertes = publier ? await envoyerAlertesOffre(o.id) : 0;
        return OK(publier ? `✓ Offre publiée${alertes ? ` · ${alertes} candidat(s) prévenu(s)` : ""}` : "✓ Offre créée en brouillon");
      }
      case "offres.liste:statut": {
        const statut = txt(v.statut);
        if (!STATUTS_OFFRE[statut]) return KO("Statut inconnu");
        const o = await prisma.offre.findUnique({ where: { id } });
        if (!o) return KO("Offre introuvable", 404);
        await prisma.offre.update({ where: { id }, data: { statut, publieeAt: statut === "PUBLIEE" && !o.publieeAt ? new Date() : o.publieeAt } });
        const alertes = statut === "PUBLIEE" && !o.publieeAt ? await envoyerAlertesOffre(id) : 0;
        return OK(`✓ Offre : ${STATUTS_OFFRE[statut].label}${alertes ? ` · ${alertes} candidat(s) prévenu(s)` : ""}`);
      }
      case "offres.liste:modifier": {
        const champs = ["titre", "lieu", "categorie", "contrat", "salaire", "description", "taches", "profil", "avantages", "questionnaire"] as const;
        const data: Record<string, unknown> = {};
        for (const k of champs) if (txt(v[k])) data[k] = txt(v[k], 10000);
        if (txt(v.competences)) data.competences = liste(v.competences);
        if (txt(v.seuilTest)) data.seuilTest = Math.max(0, Math.min(100, Math.round(nombre(v.seuilTest) ?? 0)));
        await prisma.offre.update({ where: { id }, data: data as Prisma.OffreUpdateInput });
        return OK("✓ Offre modifiée");
      }
      case "offres.liste:supprimer": await prisma.offre.delete({ where: { id } }); return OK("Offre supprimée (les candidatures restent dans la CVthèque)");

      /* ----- Candidats ----- */
      case "candidats.cvtheque:creer": {
        const prenom = txt(v.prenom, 80), nom = txt(v.nom, 80), email = txt(v.email, 200).toLowerCase() || null;
        if (!prenom || !nom) return KO("Prénom et nom sont obligatoires.");
        if (email) { const ex = await prisma.candidat.findUnique({ where: { email } }); if (ex) return KO(`Ce candidat existe déjà : ${nomC(ex)}. Cherchez-le dans la CVthèque.`, 409); }
        const f = Array.isArray(v.cv) ? (v.cv[0] as { nom?: string; type?: string; contenu?: string } | undefined) : undefined;
        if (f?.contenu && Buffer.from(f.contenu, "base64").length > 4_000_000) return KO("CV trop lourd (4 Mo maximum).");
        const cv = f?.contenu && f.nom ? await donneesCv({ nom: f.nom.slice(0, 200), type: f.type || "application/pdf", data: new Uint8Array(Buffer.from(f.contenu, "base64")) }) : {};
        const c = await prisma.candidat.create({ data: { prenom, nom, email, telephone: txt(v.telephone, 30) || null, ville: txt(v.ville, 80) || null, metier: txt(v.metier, 60) || "Autres", poste: txt(v.poste, 120) || null, competences: liste(v.competences), disponibilite: txt(v.disponibilite, 40) || null, salaireSouhaite: nombre(v.salaireSouhaite) ? Math.round(nombre(v.salaireSouhaite)!) : null, source: txt(v.source, 60) || "Import manuel", consentementAt: coche(v.consentement) ? new Date() : null, ...cv } });
        await prisma.note.create({ data: { candidatId: c.id, type: "NOTE_INTERNE", texte: "Candidat ajouté depuis le portail.", auteur } });
        if (email) await planifierRelances(c.id);
        return OK(`✓ ${nomC(c)} ajouté à la CVthèque`);
      }
      case "candidats.cvtheque:statut": {
        const statut = txt(v.statut);
        if (!STATUTS_CANDIDAT[statut]) return KO("Statut inconnu");
        const avant = await prisma.candidat.findUnique({ where: { id } });
        if (!avant) return KO("Candidat introuvable", 404);
        await prisma.candidat.update({ where: { id }, data: { statut, dernierContact: new Date() } });
        await prisma.note.create({ data: { candidatId: id, type: "NOTE_INTERNE", texte: `Statut : ${avant.statut} → ${statut}`, auteur } });
        return OK(`✓ Statut : ${STATUTS_CANDIDAT[statut].label}`);
      }
      case "candidats.cvtheque:acces": {
        const { compteDuCandidat, envoyerLienMotDePasse } = await import("@/lib/comptes-candidat");
        const compte = await compteDuCandidat(id);
        if (!compte) return KO("Ce candidat n'a pas d'adresse e-mail (ou elle appartient à un autre type de compte).", 409);
        await envoyerLienMotDePasse(compte, compte.actif ? "oubli" : "invitation");
        await prisma.note.create({ data: { candidatId: id, type: "ECHANGE", texte: `Lien d'accès à l'espace candidat envoyé à ${compte.email}.`, auteur } });
        return OK(`✓ Lien envoyé à ${compte.email}`);
      }
      case "candidats.cvtheque:note.libre": {
        const note = Math.max(0, Math.min(5, Math.round(nombre(v.note) ?? 0)));
        const c = await prisma.candidature.findFirst({ where: { id: ident(v.candidature), candidatId: id } });
        if (!c) return KO("Choisissez la candidature.");
        await prisma.candidature.update({ where: { id: c.id }, data: { noteLibre: note, commentaireTest: txt(v.commentaire, 2000) || null, aRelire: false } });
        const final = scoreAjuste(c.scoreTest, note);
        if (final != null) await prisma.candidat.update({ where: { id }, data: { scoreTest: final } });
        await prisma.note.create({ data: { candidatId: id, type: "NOTE_INTERNE", texte: `Réponse libre notée ${note}/5${final != null ? ` · score final ${final}/100` : ""}.`, auteur } });
        return OK(`✓ Réponse libre notée${final != null ? ` · score final ${final} %` : ""}`);
      }
      case "candidats.cvtheque:entretien": {
        const n = (k: string) => Math.max(0, Math.min(5, Math.round(nombre(v[k]) ?? 0)));
        const [competences, experience, motivation, communication, adequation] = ["competences", "experience", "motivation", "communication", "adequation"].map(n);
        const score = Math.round(((competences + experience + motivation + communication + adequation) / 25) * 100);
        await prisma.entretien.create({ data: { candidatId: id, consultant: auteur, dureeMin: nombre(v.dureeMin) ? Math.round(nombre(v.dureeMin)!) : null, commentaires: txt(v.commentaires, 5000) || null, competences, experience, motivation, communication, adequation, score } });
        const c = await prisma.candidat.findUnique({ where: { id } });
        if (c && ["NOUVEAU", "A_CONTACTER"].includes(c.statut)) await prisma.candidat.update({ where: { id }, data: { statut: "ENTRETIEN_REALISE", dernierContact: new Date() } });
        await prisma.note.create({ data: { candidatId: id, type: "NOTE_INTERNE", texte: `Entretien FRANEO réalisé — grille ${score}/100.`, auteur } });
        return OK(`✓ Entretien enregistré : ${score}/100`);
      }
      case "candidats.cvtheque:journal": {
        const texte = txt(v.texte, 5000);
        if (!texte) return KO("Écrivez le texte.");
        const type = TYPES_NOTE[txt(v.type)] ? txt(v.type) : "COMMENTAIRE";
        await prisma.note.create({ data: { candidatId: id, texte, type, auteur } });
        await prisma.candidat.update({ where: { id }, data: { dernierContact: new Date() } });
        return OK("✓ Ajouté au journal");
      }
      case "candidats.cvtheque:pipeline.ajouter": return ajouterAuPipeline(id, ident(v.mission), auteur);
      case "candidats.cvtheque:presenter": return presenter(id, ident(v.mission), v, auteur);
      case "candidats.cvtheque:anonymiser": {
        await supprimerAncienCv(id);
        await prisma.candidat.update({ where: { id }, data: { prenom: "Anonymisé", nom: "RGPD", email: null, telephone: null, ville: null, linkedin: null, competences: [], cvNom: null, cvType: null, cvData: null, cvCle: null, statut: "NON_RETENU", poste: null, mobilite: null, salaireSouhaite: null } });
        await prisma.note.deleteMany({ where: { candidatId: id } });
        await prisma.relance.deleteMany({ where: { candidatId: id } });
        await prisma.utilisateur.deleteMany({ where: { candidatId: id } });
        await prisma.note.create({ data: { candidatId: id, type: "NOTE_INTERNE", texte: "Données personnelles effacées (RGPD).", auteur } });
        return OK("Candidat anonymisé");
      }
      case "candidats.cvtheque:supprimer": {
        const [pres, fact] = await Promise.all([prisma.presentation.count({ where: { candidatId: id } }), prisma.facture.count({ where: { candidatId: id } })]);
        if (pres || fact) return KO("Ce candidat a été présenté à un client : sa fiche doit rester au registre. Utilisez « Anonymiser (RGPD) ».", 409);
        await supprimerAncienCv(id);
        await prisma.candidat.delete({ where: { id } });
        return OK("Candidat supprimé, avec son espace, ses notes, candidatures et relances");
      }
      case "candidats.relances:envoyer": return (await envoyerRelance(id)) ? OK("✓ Relance envoyée") : KO("Relance impossible : déjà envoyée, candidat sans e-mail, recruté ou non retenu.", 409);
      case "candidats.relances:annuler": await prisma.relance.delete({ where: { id } }); return OK("Relance retirée");
      case "candidats.relances:regle": {
        const regle = txt(v.regle);
        if (!REGLES_RELANCE[regle]) return KO("Règle inconnue");
        const actif = txt(v.etat) !== "non";
        await prisma.parametre.upsert({ where: { cle: `relance_${regle}` }, create: { cle: `relance_${regle}`, valeur: actif ? "1" : "0" }, update: { valeur: actif ? "1" : "0" } });
        return OK(`✓ Relance ${REGLES_RELANCE[regle].titre} ${actif ? "activée" : "désactivée"}`);
      }

      /* ----- Présentations ----- */
      case "presentations.registre:relancer": {
        const x = await prisma.presentation.findUnique({ where: { id }, include: { mission: true, candidat: true, entreprise: true } });
        if (!x) return KO("Présentation introuvable", 404);
        if (x.statut !== "EN_ATTENTE") return KO("Le client a déjà répondu.", 409);
        if (!x.destinataires.length || x.entreprise.demo) return KO("Aucun destinataire pour cette présentation.", 409);
        await envoyerMail({ a: x.destinataires, sujet: `Votre avis sur le candidat pour « ${x.mission.poste} »`, titre: "Un candidat attend votre retour", lignes: [`Nous vous avons présenté un candidat le ${x.envoyeAt.toLocaleDateString("fr-FR")} pour le poste « ${x.mission.poste} ».`, "Votre retour en un clic nous aide à avancer rapidement : retenu, à revoir ou refusé."], lien: `/client/candidats/${x.id}`, bouton: "Donner mon avis" });
        await journaliser({ type: "ECHANGE", detail: `Relance du client pour la présentation de la mission ${x.mission.reference}`, acteur: `${auteur} (FRANEO RH)`, presentationId: x.id, candidatId: x.candidatId, entrepriseId: x.entrepriseId });
        return OK("✓ Client relancé");
      }
      case "presentations.registre:retour": {
        const statut = txt(v.statut);
        if (!["RETENU", "REFUSE", "A_REVOIR"].includes(statut)) return KO("Choisissez le retour.");
        const motif = txt(v.motif, 200), feedback = txt(v.feedback, 3000);
        if (statut === "REFUSE" && !motif) return KO("Indiquez le motif du refus.");
        const x = await prisma.presentation.findUnique({ where: { id } });
        if (!x) return KO("Présentation introuvable", 404);
        await prisma.presentation.update({ where: { id }, data: { statut, motifRefus: statut === "REFUSE" ? motif : null, feedback: feedback || null, retourAt: new Date() } });
        const libelle = { RETENU: "Retenu", REFUSE: "Refusé", A_REVOIR: "À revoir" }[statut as "RETENU"];
        await journaliser({ type: "REPONSE", detail: `${libelle}${statut === "REFUSE" ? ` — motif : ${motif}` : ""}${feedback ? ` — « ${feedback} »` : ""} (retour du client saisi par FRANEO RH)`, acteur: `${auteur} (FRANEO RH)`, presentationId: id, candidatId: x.candidatId, entrepriseId: x.entrepriseId });
        const c = await prisma.candidature.findFirst({ where: { candidatId: x.candidatId, missionId: x.missionId } });
        if (c && statut === "RETENU" && c.etape === "PRESENTE") await prisma.candidature.update({ where: { id: c.id }, data: { etape: "ENTRETIEN_CLIENT" } });
        if (c && statut === "REFUSE") await prisma.candidature.update({ where: { id: c.id }, data: { etape: "REFUSE" } });
        return OK(`✓ Retour enregistré : ${libelle}`);
      }

      /* ----- Honoraires ----- */
      case "facturation.factures:envoyee":
      case "facturation.factures:payee":
        await prisma.facture.update({ where: { id }, data: { statut: b.action === "payee" ? "PAYEE" : "ENVOYEE" } });
        return OK(b.action === "payee" ? "✓ Marquée payée" : "✓ Marquée envoyée");
      case "facturation.factures:modifier": {
        const f = await prisma.facture.findUnique({ where: { id } });
        if (!f) return KO("Facture introuvable", 404);
        const salaire = nombre(v.salaireAnnuel) ?? f.salaireAnnuel, taux = nombre(v.taux) ?? f.taux;
        const d = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(txt(v[k])) ? new Date(`${txt(v[k])}T12:00:00`) : undefined);
        await prisma.facture.update({ where: { id }, data: { salaireAnnuel: Math.round(salaire), taux, honoraires: Math.round((salaire * taux) / 100), ...(d("dateEmbauche") ? { dateEmbauche: d("dateEmbauche") } : {}), ...(d("finGarantie") ? { finGarantie: d("finGarantie") } : {}) } });
        return OK(`✓ Honoraires recalculés : ${euros(Math.round((salaire * taux) / 100))}`);
      }
      case "facturation.factures:supprimer": await prisma.facture.delete({ where: { id } }); return OK("Facture supprimée");

      /* ----- Paramètres ----- */
      case "parametres.equipe:creer": {
        const email = txt(v.email, 200).toLowerCase(), prenom = txt(v.prenom, 80) || "Consultant";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return KO("E-mail invalide.");
        if (await prisma.utilisateur.findUnique({ where: { email } })) return KO("Cet e-mail a déjà un compte.", 409);
        const u = await prisma.utilisateur.create({ data: { email, prenom, nom: txt(v.nom, 80), role: "ADMIN", motDePasse: await mdpAleatoire() } });
        const ok = await inviter(u, "Votre accès à l'admin Franeo Jobs", ["FRANEO RH vous a ouvert un accès à l'administration de Franeo Jobs.", "Choisissez votre mot de passe (lien valable 7 jours)."]);
        return OK(ok ? `✓ Consultant ajouté : lien envoyé à ${email}` : "✓ Consultant ajouté (e-mail non configuré : pas de lien envoyé)");
      }
      case "parametres.equipe:activer":
      case "parametres.equipe:desactiver": {
        if (b.action === "desactiver" && (await prisma.utilisateur.count({ where: { role: "ADMIN", actif: true, id: { not: id } } })) === 0) return KO("Il doit rester au moins un consultant actif.", 409);
        await prisma.utilisateur.updateMany({ where: { id, role: "ADMIN" }, data: { actif: b.action === "activer" } });
        return OK(b.action === "activer" ? "✓ Consultant activé" : "Consultant désactivé");
      }
      case "parametres.equipe:supprimer": {
        if ((await prisma.utilisateur.count({ where: { role: "ADMIN", id: { not: id } } })) === 0) return KO("Impossible de supprimer le dernier consultant.", 409);
        await prisma.utilisateur.deleteMany({ where: { id, role: "ADMIN" } });
        return OK("Consultant supprimé");
      }
      case "parametres.outils:rgpd.purger": {
        const limite = new Date(); limite.setMonth(limite.getMonth() - 24);
        const anciens = await prisma.candidat.findMany({ where: { demo: false, dernierContact: { lt: limite }, NOT: { nom: "RGPD" } }, select: { id: true } });
        for (const { id: cid } of anciens) {
          await supprimerAncienCv(cid);
          await prisma.candidat.update({ where: { id: cid }, data: { prenom: "Anonymisé", nom: "RGPD", email: null, telephone: null, ville: null, linkedin: null, competences: [], cvNom: null, cvType: null, cvData: null, cvCle: null, statut: "NON_RETENU", poste: null, mobilite: null, salaireSouhaite: null } });
          await prisma.note.deleteMany({ where: { candidatId: cid } });
          await prisma.relance.deleteMany({ where: { candidatId: cid } });
          await prisma.utilisateur.deleteMany({ where: { candidatId: cid } });
          await prisma.note.create({ data: { candidatId: cid, type: "NOTE_INTERNE", texte: `Effacement automatique après 24 mois sans contact (lancé par ${auteur} depuis le portail).`, auteur } });
        }
        return OK(`✓ ${anciens.length} profil(s) anonymisé(s)`);
      }
      case "parametres.outils:stockage.tester": { const { testerR2 } = await import("@/lib/stockage"); const r = await testerR2(); return r === "OK" ? OK("✓ Connexion au stockage réussie") : KO(r, 502); }
      case "parametres.outils:stockage.migrer": { const { migrerVersR2 } = await import("@/lib/stockage"); const r = await migrerVersR2(); return OK(`✓ ${r.deplaces} CV déplacé(s). ${r.restants ? `Il en reste ${r.restants} : relancez.` : "Terminé."}`); }
      case "parametres.outils:demo.reset": { const { reinitialiserDemo } = await import("@/lib/demo"); await reinitialiserDemo(); return OK("✓ Démo remise à zéro"); }
    }
  } catch (e) {
    console.error("hub espace jobs", cle, e);
    return KO("Action impossible : l'élément n'existe plus ou des éléments y sont encore rattachés.", 409);
  }
  return KO("Action pas encore reliée", 404);
}

async function slugUnique(titre: string) {
  const base = slugifier(titre) || "offre";
  for (let i = 1; ; i++) { const slug = i === 1 ? base : `${base}-${i}`; if (!(await prisma.offre.findUnique({ where: { slug } }))) return slug; }
}

async function creerMission(entrepriseId: string, v: Valeurs): Promise<Res> {
  const poste = txt(v.poste, 160), lieu = txt(v.lieu, 120);
  if (!entrepriseId || !poste || !lieu) return KO("Client, poste et lieu sont obligatoires.");
  if (!(await prisma.entreprise.findUnique({ where: { id: entrepriseId }, select: { id: true } }))) return KO("Client introuvable", 404);
  const m = await prisma.mission.create({ data: {
    reference: await nouvelleReferenceMission(), entrepriseId, poste, lieu, categorie: txt(v.categorie, 60) || "Autres", nbPostes: Math.max(1, Math.round(nombre(v.nbPostes) ?? 1)), contrat: txt(v.contrat, 30) || "CDI",
    salaireMin: nombre(v.salaireMin), salaireMax: nombre(v.salaireMax), competences: liste(v.competences), description: txt(v.description, 5000) || null, consultant: txt(v.consultant, 80) || null,
    taches: txt(v.taches, 5000) || null, profilRecherche: txt(v.profilRecherche, 5000) || null, avantages: txt(v.avantages, 3000) || null, statut: "OUVERTE",
  } });
  return OK(`✓ Mission ${m.reference} créée`);
}

/** Présentation à un client, avec contrôle anti-doublon, registre, e-mails au client (ouverture suivie) et au candidat */
async function presenter(candidatId: string, missionId: string, v: Valeurs, auteur: string): Promise<Res> {
  const mission = await prisma.mission.findUnique({ where: { id: missionId }, include: { entreprise: { include: { utilisateurs: { where: { actif: true, role: "CLIENT" } } } } } });
  const candidat = await prisma.candidat.findUnique({ where: { id: candidatId } });
  if (!mission || !candidat) return KO("Choisissez un candidat et une mission.");
  const e = mission.entreprise;
  const anterieure = await presentationAnterieure(candidatId, e.id);
  const motif = txt(v.motif, 1000);
  if (anterieure && !motif) return KO(`Déjà présenté à ${e.nom} le ${anterieure.envoyeAt.toLocaleDateString("fr-FR")} (mission ${anterieure.mission.reference}) : indiquez le motif d'une nouvelle présentation.`, 409);
  const dest = liste(v.destinataires).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  const emails = dest.length ? dest : e.utilisateurs.map((u) => u.email);
  const anonyme = coche(v.anonyme);
  const pr = await prisma.presentation.create({ data: { candidatId, missionId, entrepriseId: e.id, consultant: auteur, destinataires: emails, avis: txt(v.avis, 3000) || null, synthese: txt(v.synthese, 5000) || null, anonyme } });
  const nomVisible = anonyme ? `Candidat ${referenceAnonyme(candidatId)}` : nomC(candidat);
  await journaliser({ type: "ENVOI", detail: `Dossier de ${nomVisible}${anonyme ? " (anonymisé)" : ""} envoyé pour la mission ${mission.reference} (${mission.poste}) à ${emails.join(", ") || "aucun destinataire"}`, acteur: auteur, presentationId: pr.id, candidatId, entrepriseId: e.id });
  if (anterieure) await journaliser({ type: "DOUBLON_FORCE", detail: `Candidat déjà présenté le ${anterieure.envoyeAt.toLocaleDateString("fr-FR")} (mission ${anterieure.mission.reference}). Motif : ${motif}`, acteur: auteur, presentationId: pr.id, candidatId, entrepriseId: e.id });
  const cand = await prisma.candidature.findFirst({ where: { candidatId, missionId } });
  if (cand) await prisma.candidature.update({ where: { id: cand.id }, data: { etape: "PRESENTE" } });
  else await prisma.candidature.create({ data: { candidatId, missionId, etape: "PRESENTE", source: "Présentation directe" } });
  await prisma.candidat.update({ where: { id: candidatId }, data: { statut: "PRESENTABLE", dernierContact: new Date() } });
  if (mission.statut === "OUVERTE" || mission.statut === "EN_SOURCING") await prisma.mission.update({ where: { id: missionId }, data: { statut: "EN_PRESENTATION" } });
  await prisma.note.create({ data: { candidatId, type: "NOTE_INTERNE", texte: `Présenté à ${e.nom} (mission ${mission.reference}) depuis le portail.`, auteur } });
  if (emails.length && !e.demo) {
    await envoyerMail({ a: emails, sujet: `Nouveau candidat pour « ${mission.poste} »`, titre: "Un candidat vous est présenté", lignes: [`${anonyme ? nomVisible : `${candidat.prenom} ${candidat.nom.charAt(0)}.`} — ${candidat.poste || candidat.metier}`, pr.avis ? `Avis du consultant : ${pr.avis}` : "Retrouvez son dossier complet et donnez votre retour en un clic.", ...(anonyme ? ["Le dossier est anonymisé : les coordonnées et le CV complet vous sont transmis dès que vous retenez le candidat."] : [])], lien: `/client/candidats/${pr.id}`, bouton: "Consulter le dossier", pixelSuivi: `${APP_URL}/api/suivi/${pr.id}` });
  }
  if (candidat.email && v.prevenir !== false && txt(v.prevenir) !== "non") {
    await envoyerMail({ a: candidat.email, sujet: `Votre profil a été présenté pour « ${mission.poste} »`, titre: `Bonjour ${candidat.prenom},`, lignes: [`Bonne nouvelle : FRANEO RH vient de présenter votre profil à une entreprise pour le poste « ${mission.poste} » (${mission.lieu}).`, "Vous suivez sa réponse en direct depuis votre espace candidat. Nous revenons vers vous dès que l'entreprise a donné son avis."], lien: "/candidat", bouton: "Suivre ma candidature" });
  }
  return OK(`✓ Présenté à ${e.nom}${emails.length ? ` (${emails.length} destinataire(s))` : " · aucun contact actif : pensez à lui donner un accès"}`);
}

/* =========================================================
   POST { vue: "client" } : boutons propres à Jobs sur la fiche client du portail
   ========================================================= */
export async function agirClient(entrepriseId: string, action: string, v: Valeurs, email?: string | null): Promise<Res> {
  const e = await prisma.entreprise.findUnique({ where: { id: entrepriseId } });
  if (!e) return KO("Client introuvable", 404);
  const contact = async () => { const u = await prisma.utilisateur.findFirst({ where: { id: ident(v.utilisateur), entrepriseId, role: "CLIENT" } }); return u; };
  try {
    switch (action) {
      case "honoraires": {
        const taux = nombre(v.taux), garantie = nombre(v.garantie);
        if (taux == null || taux < 0 || taux > 100 || garantie == null || garantie < 0) return KO("Taux entre 0 et 100 %, garantie en mois.");
        await prisma.entreprise.update({ where: { id: entrepriseId }, data: { tauxHonoraires: taux, garantieMois: Math.round(garantie) } });
        return OK(`✓ Honoraires : ${taux} % · garantie ${Math.round(garantie)} mois (pour les prochaines embauches)`);
      }
      case "contact.creer": {
        const mail = txt(v.email, 200).toLowerCase(), prenom = txt(v.prenom, 80);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) || !prenom) return KO("Prénom et e-mail valides obligatoires.");
        if (await prisma.utilisateur.findUnique({ where: { email: mail } })) return KO("Cet e-mail a déjà un compte Franeo Jobs.", 409);
        const u = await prisma.utilisateur.create({ data: { email: mail, prenom, nom: txt(v.nom, 80), role: "CLIENT", entrepriseId, motDePasse: await mdpAleatoire() } });
        const ok = await inviter(u, "Votre espace recrutement Franeo Jobs", [`FRANEO RH vous a ouvert un espace pour suivre vos recrutements avec ${e.nom}.`, "Vous y verrez les candidats présentés, pourrez donner votre avis en un clic et déposer vos besoins.", "Choisissez votre mot de passe (lien valable 7 jours)."]);
        return OK(ok ? `✓ Accès créé : lien envoyé à ${mail}` : "✓ Accès créé (e-mail non configuré : envoyez un lien plus tard)");
      }
      case "contact.lien": {
        const u = await contact();
        if (!u) return KO("Contact introuvable", 404);
        const ok = await inviter(u, "Choisissez votre mot de passe Franeo Jobs", ["Voici un lien pour choisir votre mot de passe (valable 7 jours)."]);
        return ok ? OK(`✓ Lien envoyé à ${u.email}`) : KO("E-mail non envoyé : vérifiez RESEND_API_KEY dans Jobs.", 502);
      }
      case "contact.activer": {
        const u = await contact();
        if (!u) return KO("Contact introuvable", 404);
        await prisma.utilisateur.update({ where: { id: u.id }, data: { actif: txt(v.etat) !== "non" } });
        return OK(txt(v.etat) !== "non" ? `✓ Accès de ${u.email} activé` : `Accès de ${u.email} coupé`);
      }
      case "contact.supprimer": {
        const u = await contact();
        if (!u) return KO("Contact introuvable", 404);
        await prisma.utilisateur.delete({ where: { id: u.id } });
        return OK("Contact supprimé");
      }
      case "mission.creer": return creerMission(entrepriseId, v);
      case "message": {
        const message = txt(v.message, 1500);
        if (!message) return KO("Écrivez le message.");
        const a = await adminJobs(email);
        await journaliser({ type: "ECHANGE", detail: message, acteur: `${a ? nomAdmin(a) : "Équipe"} (FRANEO RH)`, entrepriseId });
        const dest = await prisma.utilisateur.findMany({ where: { entrepriseId, role: "CLIENT", actif: true }, select: { email: true } });
        if (dest.length && !e.demo) await envoyerMail({ a: dest.map((u) => u.email), sujet: "Nouveau message de FRANEO RH", titre: "Votre consultant vous écrit", lignes: [message], lien: "/client/echanges", bouton: "Voir les échanges" });
        return OK(dest.length ? "✓ Message envoyé" : "✓ Message ajouté aux échanges (aucun contact actif à prévenir)");
      }
    }
  } catch (err) {
    console.error("hub client jobs", action, err);
    return KO("Action impossible.", 409);
  }
  return KO("Action inconnue");
}
