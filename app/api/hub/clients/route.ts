import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail, refus } from "@/lib/hub";
import { listeClients } from "@/lib/hub-donnees";

export const dynamic = "force-dynamic";

/** GET (portail) : clients de Franeo Jobs (hors démo) */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  return NextResponse.json({ clients: await listeClients() });
}
