import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail, appelInterne, erreur, refus } from "@/lib/hub";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET (portail) ?vue=candidats.cvtheque&id=<candidat>&quoi=cv|cv-anonyme&email= : CV ou dossier anonymisé (mêmes routes que l'admin) */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const p = request.nextUrl.searchParams;
  const id = p.get("id") ?? "";
  if (!/^[\w-]{1,60}$/.test(id)) return erreur("Candidat introuvable", 404);
  const quoi = p.get("quoi");
  const chemin = quoi === "cv" ? `/api/candidats/${id}/cv?voir=1` : quoi === "cv-anonyme" ? `/api/candidats/${id}/dossier-anonyme?voir=1` : null;
  if (!chemin) return erreur("Document inconnu", 404);
  const r = await appelInterne(request.nextUrl.origin, p.get("email"), chemin);
  if (!r) return erreur("Aucun compte ADMIN actif dans Franeo Jobs.", 409);
  if (!r.ok) { const d = await r.json().catch(() => null); return erreur(d?.erreur ?? (quoi === "cv" ? "Ce candidat n'a pas de CV." : "Dossier indisponible."), r.status); }
  return new NextResponse(r.body, { headers: { "Content-Type": r.headers.get("content-type") || "application/pdf", "Content-Disposition": r.headers.get("content-disposition") || "inline", "Cache-Control": "no-store" } });
}
