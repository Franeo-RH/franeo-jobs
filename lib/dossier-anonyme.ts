// lib/dossier-anonyme.ts : « CV anonymisé » en un clic.
// Un PDF propre au format FRANEO RH, sans nom, e-mail, téléphone, adresse ni LinkedIn, à envoyer à un client.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { prisma } from "@/lib/prisma";
import { QUESTIONNAIRES, scoreAjuste } from "@/lib/questionnaires";
import { euros, formatDate } from "@/lib/constantes";

/** Référence anonyme stable d'un candidat (ex. C-4F7A2) */
export const referenceAnonyme = (candidatId: string) => `C-${candidatId.slice(-5).toUpperCase()}`;

// Les polices standard du PDF ne connaissent pas les emojis ni certains signes : on les retire
const SURS = new Set("€’‘“”–—…œŒ•".split(""));
const propre = (s: string | null | undefined) =>
  (s || "").replace(/\r/g, "").replace(/[\u202f\u00a0]/g, " ").split("").map((c) => (c.charCodeAt(0) < 256 || SURS.has(c) ? c : "")).join("").trim();

const VIOLET = rgb(0.486, 0.227, 0.929);
const GRIS = rgb(0.42, 0.45, 0.5);

export async function dossierAnonymePdf(candidatId: string, missionId?: string | null): Promise<Uint8Array | null> {
  const c = await prisma.candidat.findUnique({
    where: { id: candidatId },
    include: {
      entretiens: { orderBy: { date: "desc" }, take: 1 },
      candidatures: { where: { scoreTest: { not: null } }, orderBy: { createdAt: "desc" }, take: 1 },
      presentations: { where: missionId ? { missionId } : {}, orderBy: { envoyeAt: "desc" }, take: 1 },
    },
  });
  if (!c) return null;
  const mission = missionId ? await prisma.mission.findUnique({ where: { id: missionId } }) : null;
  const pres = c.presentations[0];

  const doc = await PDFDocument.create();
  doc.setTitle(`Dossier ${referenceAnonyme(c.id)} — FRANEO RH`);
  doc.setAuthor("FRANEO RH");
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595.28, 841.89]);
  const marge = 50;
  let y = 790;

  const nouvellePageSiBesoin = (h: number) => {
    if (y - h < 60) { page = doc.addPage([595.28, 841.89]); y = 790; }
  };
  const ecrire = (texte: string, opts: { taille?: number; police?: PDFFont; couleur?: ReturnType<typeof rgb>; retrait?: number } = {}) => {
    const taille = opts.taille ?? 10.5, police = opts.police ?? normal, largeurMax = 595.28 - marge * 2 - (opts.retrait ?? 0);
    for (const paragraphe of propre(texte).split("\n")) {
      const mots = paragraphe.split(/\s+/);
      let ligne = "";
      const sortir = (l: string) => { nouvellePageSiBesoin(taille + 4); (page as PDFPage).drawText(l, { x: marge + (opts.retrait ?? 0), y, size: taille, font: police, color: opts.couleur ?? rgb(0.07, 0.09, 0.15) }); y -= taille + 4; };
      for (const m of mots) {
        const essai = ligne ? `${ligne} ${m}` : m;
        if (police.widthOfTextAtSize(essai, taille) > largeurMax && ligne) { sortir(ligne); ligne = m; } else ligne = essai;
      }
      if (ligne) sortir(ligne);
    }
  };
  const titre = (t: string) => { y -= 8; nouvellePageSiBesoin(30); page.drawText(propre(t), { x: marge, y, size: 13, font: gras, color: VIOLET }); y -= 6; page.drawLine({ start: { x: marge, y }, end: { x: 545, y }, thickness: 1, color: rgb(0.87, 0.84, 1) }); y -= 14; };
  const ligneInfo = (label: string, valeur: string | null | undefined) => {
    if (!valeur) return;
    nouvellePageSiBesoin(16);
    page.drawText(propre(label), { x: marge, y, size: 10, font: gras, color: GRIS });
    ecrire(valeur, { retrait: 150 });
  };

  // En-tête
  page.drawRectangle({ x: 0, y: 800, width: 595.28, height: 42, color: rgb(0, 0, 0) });
  page.drawText("FRANEO RH", { x: marge, y: 815, size: 14, font: gras, color: rgb(0.77, 0.71, 0.99) });
  page.drawText("Dossier candidat anonymisé", { x: 330, y: 815, size: 11, font: normal, color: rgb(1, 1, 1) });
  y = 770;
  page.drawText(`Candidat ${referenceAnonyme(c.id)}`, { x: marge, y, size: 22, font: gras, color: rgb(0.07, 0.09, 0.15) });
  y -= 22;
  ecrire(propre([c.poste || c.metier, mission ? `pour le poste « ${mission.poste} »` : ""].filter(Boolean).join(" · ")), { taille: 12, couleur: GRIS });
  y -= 6;

  titre("Profil");
  ligneInfo("Métier", c.metier);
  ligneInfo("Poste recherché", c.poste);
  ligneInfo("Expérience", c.experience);
  ligneInfo("Niveau d'études", c.niveau);
  ligneInfo("Secteur géographique", c.mobilite || (c.ville ? "Région de " + c.ville.split(/[ ,]/)[0] : null));
  ligneInfo("Disponibilité", [c.disponibilite, c.preavis ? `préavis : ${c.preavis}` : ""].filter(Boolean).join(" · "));
  ligneInfo("Télétravail", c.teletravail);
  ligneInfo("Prétentions", c.salaireSouhaite ? `${euros(c.salaireSouhaite)} brut annuel` : null);
  if (c.competences.length) ligneInfo("Compétences", c.competences.join(", "));

  const test = c.candidatures[0];
  if (test?.scoreTest != null) {
    titre("Questionnaire de présélection");
    ligneInfo("Questionnaire", QUESTIONNAIRES[test.questionnaire ?? ""]?.nom ?? "—");
    ligneInfo("Score", `${scoreAjuste(test.scoreTest, test.noteLibre)} / 100`);
    const axes = (test.axes ?? {}) as Record<string, number>;
    for (const [k, v] of Object.entries(axes)) ligneInfo(k, `${v} / 100`);
  }
  const e = c.entretiens[0];
  if (e) {
    titre("Entretien FRANEO RH");
    ligneInfo("Date", formatDate(e.date));
    ligneInfo("Évaluation", `${e.score} / 100 (compétences ${e.competences}/5, expérience ${e.experience}/5, motivation ${e.motivation}/5, communication ${e.communication}/5, adéquation ${e.adequation}/5)`);
  }
  if (pres && (pres.avis || pres.synthese)) {
    titre("L'avis du consultant");
    if (pres.avis) ecrire(pres.avis);
    if (pres.synthese) { y -= 4; ecrire(pres.synthese); }
  }
  y -= 10;
  ecrire("Les coordonnées du candidat et son CV complet vous sont transmis dès que vous le retenez dans votre espace Franeo Jobs.", { taille: 9, couleur: GRIS });
  ecrire(`Document établi par FRANEO RH le ${formatDate(new Date())}. Confidentiel.`, { taille: 9, couleur: GRIS });
  return doc.save();
}

/** Nom affiché au client : masqué tant qu'une présentation anonyme n'est pas « Retenu » */
export function nomPourClient(p: { anonyme: boolean; statut: string; candidat: { id: string; prenom: string; nom: string } }) {
  return p.anonyme && p.statut !== "RETENU" ? `Candidat ${referenceAnonyme(p.candidat.id)}` : `${p.candidat.prenom} ${p.candidat.nom}`;
}
