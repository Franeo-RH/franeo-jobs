import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { lireJetonSso, retourSur } from "@/lib/hub";

export const dynamic = "force-dynamic";
const DUREE = 8 * 3600;

/** GET ?jeton=… : ouverture de l'admin Jobs depuis le portail FRANEO, sans nouvelle connexion (compte ADMIN existant, même e-mail que dans le portail) */
export async function GET(request: NextRequest) {
  const page = (t: string, status = 403) => new NextResponse(`<p style="font-family:Arial;padding:24px">${t}</p>`, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
  const p = lireJetonSso(request.nextUrl.searchParams.get("jeton"));
  if (!p) return page("Lien expiré : rouvrez la page depuis le portail.", 400);
  const u = await prisma.utilisateur.findFirst({ where: { email: { equals: p.email, mode: "insensitive" }, role: "ADMIN", actif: true } });
  if (!u) return page(`Aucun compte admin Franeo Jobs avec l'adresse ${p.email.replace(/[<>&"]/g, "")}. L'e-mail de votre compte admin Jobs doit être le même que celui du portail.`);
  const res = NextResponse.redirect(`${request.nextUrl.origin}${retourSur(p.retour, "/admin/dashboard")}`);
  res.cookies.set("userId", u.id, p.integre
    ? { httpOnly: true, secure: true, sameSite: "none", partitioned: true, path: "/", maxAge: DUREE }
    : { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: DUREE });
  return res;
}
