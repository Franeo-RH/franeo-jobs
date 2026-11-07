// POST (public) : création de l'espace candidat. Le compte n'est activé qu'après un clic dans l'e-mail reçu,
// pour qu'on ne puisse pas ouvrir l'espace de quelqu'un d'autre avec son adresse.
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { envoyerActivation } from "@/lib/comptes-candidat";
import { CATEGORIES } from "@/lib/constantes";

const essais = new Map<string, number[]>();

export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  if (b.siteWeb) return NextResponse.json({ succes: true });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "inconnue";
  const recents = (essais.get(ip) || []).filter((t) => Date.now() - t < 3600_000);
  if (recents.length >= 6) return NextResponse.json({ erreur: "Trop de tentatives, réessayez plus tard." }, { status: 429 });
  recents.push(Date.now());
  essais.set(ip, recents);

  const t = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const prenom = t(b.prenom), nom = t(b.nom), email = t(b.email, 160).toLowerCase(), mdp = typeof b.motDePasse === "string" ? b.motDePasse : "";
  const telephone = t(b.telephone, 30), ville = t(b.ville, 80), metier = t(b.metier, 60), poste = t(b.poste, 120);
  const linkedin = t(b.linkedin, 200), disponibilite = t(b.disponibilite, 40);
  if (!prenom || !nom || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ erreur: "Prénom, nom et un e-mail valide sont obligatoires." }, { status: 400 });
  if (telephone.replace(/\D/g, "").length < 9) return NextResponse.json({ erreur: "Indiquez un numéro de téléphone valide." }, { status: 400 });
  if (!ville || !metier) return NextResponse.json({ erreur: "La ville et le métier sont obligatoires." }, { status: 400 });
  if (linkedin && !/linkedin\.com\//i.test(linkedin)) return NextResponse.json({ erreur: "Le lien LinkedIn doit être une adresse linkedin.com." }, { status: 400 });
  if (mdp.length < 8) return NextResponse.json({ erreur: "Le mot de passe doit faire 8 caractères minimum." }, { status: 400 });
  if (!b.consentement) return NextResponse.json({ erreur: "Cochez la case de consentement." }, { status: 400 });

  const existant = await prisma.utilisateur.findUnique({ where: { email } });
  if (existant && (existant.actif || existant.role !== "CANDIDAT")) {
    // Même réponse que pour un succès : on ne révèle pas qu'un compte existe déjà
    return NextResponse.json({ succes: true });
  }

  // Fiche CVthèque : on reprend celle qui existe (le candidat a déjà postulé) ou on en crée une
  const infos = {
    telephone, ville, metier: (CATEGORIES as readonly string[]).includes(metier) ? metier : "Autres",
    ...(poste ? { poste } : {}), ...(linkedin ? { linkedin } : {}), ...(disponibilite ? { disponibilite } : {}),
  };
  let candidat = await prisma.candidat.findUnique({ where: { email } });
  candidat = candidat
    ? await prisma.candidat.update({ where: { id: candidat.id }, data: { ...infos, consentementAt: new Date(), dernierContact: new Date() } })
    : await prisma.candidat.create({ data: { prenom, nom, email, ...infos, source: "Site Franeo Jobs", consentementAt: new Date() } });
  const motDePasse = await bcrypt.hash(mdp, 10);
  const compte = existant
    ? await prisma.utilisateur.update({ where: { id: existant.id }, data: { motDePasse, prenom, nom, candidatId: candidat.id } })
    : await prisma.utilisateur.create({ data: { email, motDePasse, prenom, nom, role: "CANDIDAT", actif: false, candidatId: candidat.id } });
  await envoyerActivation(compte, typeof b.retour === "string" ? b.retour : null);
  return NextResponse.json({ succes: true });
}
