import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { appelDuPortail, erreur, ok, refus } from "@/lib/hub";
import { inviter } from "@/lib/hub-espace";

export const dynamic = "force-dynamic";
// Contrat commun des apps FRANEO : comptes (consultants, contacts clients, candidats) gérés depuis le portail.
const TYPES: Record<string, string> = { ADMIN: "Équipe FRANEO", CLIENT: "Client · contact", CANDIDAT: "Candidat" };

/** GET ?q=&type=ADMIN|CLIENT|CANDIDAT : comptes (hors démo) */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const p = request.nextUrl.searchParams;
  const q = (p.get("q") ?? "").trim(), type = p.get("type");
  const l = await prisma.utilisateur.findMany({
    where: { ...(type && TYPES[type] ? { role: type } : {}), NOT: [{ entreprise: { is: { demo: true } } }, { candidat: { is: { demo: true } } }], ...(q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { prenom: { contains: q, mode: "insensitive" } }, { nom: { contains: q, mode: "insensitive" } }, { entreprise: { is: { nom: { contains: q, mode: "insensitive" } } } }] } : {}) },
    orderBy: [{ role: "asc" }, { email: "asc" }], take: 2000,
    select: { id: true, email: true, prenom: true, nom: true, role: true, actif: true, createdAt: true, entreprise: { select: { id: true, nom: true } } },
  });
  return NextResponse.json({ comptes: l.map((u) => ({ id: u.id, email: u.email, nom: `${u.prenom} ${u.nom}`.trim(), type: u.role, typeLabel: TYPES[u.role] ?? u.role, client: u.entreprise ? { id: u.entreprise.id, nom: u.entreprise.nom } : null, actif: u.actif, derniereConnexion: null, creeLe: u.createdAt })) });
}

/** POST { action: lien | activer | desactiver | admin.creer, id?, email?, nom? } */
export async function POST(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  if (b.action === "admin.creer") {
    const email = String(b.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erreur("E-mail invalide.");
    const deja = await prisma.utilisateur.findUnique({ where: { email } });
    if (deja) return deja.role === "ADMIN" ? ok("Accès admin déjà présent") : erreur(`Cette adresse est déjà un compte ${TYPES[deja.role] ?? deja.role} dans Jobs : changez d'abord l'e-mail de ce compte.`, 409);
    const [prenom, ...reste] = String(b.nom ?? "Consultant").trim().slice(0, 80).split(" ");
    await prisma.utilisateur.create({ data: { email, prenom: prenom || "Consultant", nom: reste.join(" "), role: "ADMIN", motDePasse: await bcrypt.hash(randomBytes(24).toString("hex"), 10) } });
    return ok("✓ Accès admin créé (ouverture depuis le portail ; « Mot de passe oublié » pour une connexion directe)");
  }
  const u = await prisma.utilisateur.findUnique({ where: { id: String(b.id ?? "") } });
  if (!u) return erreur("Compte introuvable", 404);
  if (b.action === "lien") {
    const envoye = await inviter(u, "Choisissez votre mot de passe Franeo Jobs", ["Voici un lien pour choisir votre mot de passe Franeo Jobs (valable 7 jours)."]);
    return envoye ? ok(`✓ Lien envoyé à ${u.email}`) : erreur("E-mail non envoyé : vérifiez RESEND_API_KEY dans Jobs.", 502);
  }
  if (b.action === "activer" || b.action === "desactiver") {
    const actif = b.action === "activer";
    if (!actif && u.role === "ADMIN" && (await prisma.utilisateur.count({ where: { role: "ADMIN", actif: true, id: { not: u.id } } })) === 0) return erreur("Il doit rester au moins un admin actif.", 409);
    await prisma.utilisateur.update({ where: { id: u.id }, data: { actif } });
    return ok(actif ? "✓ Compte activé" : "Compte désactivé");
  }
  return erreur("Action inconnue");
}
