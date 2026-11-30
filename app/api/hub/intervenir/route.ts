import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { lireJetonSso } from "@/lib/hub";

export const dynamic = "force-dynamic";
const COOKIE_INTERVENTION = "franeo_intervention";
const DUREE = 2 * 3600; // 2 h

/**
 * GET ?jeton=… : un admin FRANEO (compte ADMIN existant dans Jobs, venu du portail) intervient dans l'espace d'un client,
 * connecté comme son premier contact actif. Cookies « partitionnés » : ils n'agissent que dans le portail.
 * GET ?fin=1 : termine l'intervention.
 */
export async function GET(request: NextRequest) {
  const page = (t: string, status = 400) => new NextResponse(`<p style="font-family:Arial;padding:24px">${t}</p>`, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
  const cookie = { httpOnly: true, secure: true, sameSite: "none" as const, partitioned: true, path: "/" };
  if (request.nextUrl.searchParams.get("fin") === "1") {
    const res = page("Intervention terminée.", 200);
    res.cookies.set("userId", "", { ...cookie, maxAge: 0 });
    res.cookies.set(COOKIE_INTERVENTION, "", { ...cookie, httpOnly: false, maxAge: 0 });
    return res;
  }
  const p = lireJetonSso(request.nextUrl.searchParams.get("jeton"));
  if (!p || !p.client) return page("Lien expiré : relancez l'intervention depuis le portail.");
  const admin = await prisma.utilisateur.findFirst({ where: { email: { equals: p.email, mode: "insensitive" }, role: "ADMIN", actif: true } });
  if (!admin) return page("Aucun compte admin Franeo Jobs avec votre adresse : il doit avoir le même e-mail que dans le portail.", 403);
  const e = await prisma.entreprise.findUnique({ where: { id: p.client }, select: { nom: true, actif: true } });
  if (!e) return page("Client introuvable.", 404);
  if (!e.actif) return page("Ce client est suspendu : réactivez-le d'abord pour ouvrir son espace.");
  const u = await prisma.utilisateur.findFirst({ where: { entrepriseId: p.client, role: "CLIENT", actif: true }, orderBy: { createdAt: "asc" } });
  if (!u) return page("Ce client n'a pas encore de contact avec un accès actif : donnez-lui un accès d'abord.");
  const res = NextResponse.redirect(`${request.nextUrl.origin}/client/dashboard`);
  res.cookies.set("userId", u.id, { ...cookie, maxAge: DUREE });
  res.cookies.set(COOKIE_INTERVENTION, encodeURIComponent(`${p.nom || admin.email}|${u.prenom} ${u.nom}`.trim()), { ...cookie, httpOnly: false, maxAge: DUREE });
  console.log(`[intervention] ${admin.email} dans l'espace de ${u.email} (${e.nom})`);
  return res;
}
