// POST (public) : renvoie le lien d'activation d'un espace candidat pas encore activé.
// Même réponse dans tous les cas : on ne révèle pas si l'adresse existe.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { envoyerActivation } from "@/lib/comptes-candidat";

const essais = new Map<string, number[]>();

export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "inconnue";
  const recents = (essais.get(ip) || []).filter((t) => Date.now() - t < 3600_000);
  if (recents.length >= 5) return NextResponse.json({ erreur: "Trop de demandes, réessayez plus tard." }, { status: 429 });
  recents.push(Date.now());
  essais.set(ip, recents);
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  const u = email ? await prisma.utilisateur.findUnique({ where: { email } }) : null;
  if (u && u.role === "CANDIDAT" && !u.actif) {
    await prisma.tokenReset.deleteMany({ where: { utilisateurId: u.id } });
    await envoyerActivation(u, typeof b.retour === "string" ? b.retour : null);
  }
  return NextResponse.json({ succes: true });
}
