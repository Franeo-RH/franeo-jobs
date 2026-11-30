import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail, erreur, refus } from "@/lib/hub";
import { agir, agirClient, lire } from "@/lib/hub-espace";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET (portail) ?vue=<onglet>.<page>&q=&f_<filtre>=&id= : pages de l'espace Jobs */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const p = request.nextUrl.searchParams;
  const d = await lire(String(p.get("vue")), p);
  return d ? NextResponse.json(d) : erreur("Page inconnue", 404);
}

/** POST (portail) { vue, action, id?, ids?, valeurs, email } ; vue « client » : boutons propres à Jobs sur la fiche client */
export async function POST(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  const r = b.vue === "client" ? await agirClient(String(b.id ?? ""), String(b.action ?? ""), b.valeurs ?? {}, typeof b.email === "string" ? b.email : null) : await agir(b);
  if (r.erreur) return erreur(r.erreur, r.status ?? 400);
  return NextResponse.json({ succes: true, message: r.message });
}
