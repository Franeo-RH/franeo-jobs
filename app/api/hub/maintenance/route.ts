import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail } from "@/lib/hub";
import { dateOuNull, ecrireMaintenance, erreur, etatMaintenance, lireMaintenance, ok, refus, texte } from "@/lib/hub-com";

export const dynamic = "force-dynamic";

/** GET (portail) : état de la maintenance · PUT { active, message?, debut?, fin? } : bloquer, rouvrir ou programmer */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  return NextResponse.json(etatMaintenance(await lireMaintenance()));
}
export async function PUT(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  const debut = dateOuNull(b.debut), fin = dateOuNull(b.fin);
  if (debut && fin && fin <= debut) return erreur("La fin doit être après le début.");
  await ecrireMaintenance({ active: b.active === true, message: texte(b.message, 1000) || null, debut: b.active === true ? null : debut, fin });
  return ok();
}
