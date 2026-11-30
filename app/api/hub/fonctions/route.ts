import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail, refus } from "@/lib/hub";
import { EXPORTS_JOBS } from "@/lib/exports-hub";

export const dynamic = "force-dynamic";

/** GET (portail) : extractions disponibles (le reste de l'admin est natif dans le portail) */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  return NextResponse.json({ menu: [], exports: EXPORTS_JOBS, actions: [] });
}
