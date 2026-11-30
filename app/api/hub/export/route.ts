import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail, appelInterne, erreur, refus } from "@/lib/hub";
import { EXPORTS_JOBS } from "@/lib/exports-hub";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET (portail) ?id=&email= : fichier Excel produit par l'export existant de l'admin Jobs */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const p = request.nextUrl.searchParams;
  const def = EXPORTS_JOBS.find((e) => e.id === p.get("id"));
  if (!def) return erreur("Extraction inconnue", 404);
  const r = await appelInterne(request.nextUrl.origin, p.get("email"), `/api/export?type=${def.id}`);
  if (!r) return erreur("Aucun compte ADMIN actif dans Franeo Jobs pour produire l'extraction.", 409);
  if (!r.ok) return erreur(`Extraction impossible (${r.status})`, r.status);
  return new NextResponse(r.body, { headers: { "Content-Type": r.headers.get("content-type") || "application/octet-stream", "Content-Disposition": r.headers.get("content-disposition") || `attachment; filename="jobs-${def.id}.xlsx"`, "Cache-Control": "no-store" } });
}
