import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail } from "@/lib/hub";
import { ecrireFaq, erreur, lireFaq, nouvelId, ok, refus, texte } from "@/lib/hub-com";

export const dynamic = "force-dynamic";
const champs = (b: Record<string, unknown>) => ({ theme: texte(b.theme, 80) || "Général", question: texte(b.question, 300), reponse: texte(b.reponse, 5000) });

/** GET (portail) : FAQ par thème · POST { theme, question, reponse } · PUT { id, … } · DELETE ?id= */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const l = (await lireFaq()).sort((a, b) => a.theme.localeCompare(b.theme) || a.ordre - b.ordre);
  return NextResponse.json({ themes: [...new Set(["Général", ...l.map((q) => q.theme)])], faq: l });
}
export async function POST(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const c = champs(await request.json().catch(() => ({})));
  if (!c.question || !c.reponse) return erreur("Question et réponse obligatoires.");
  const l = await lireFaq();
  await ecrireFaq([...l, { id: nouvelId(), ...c, ordre: l.filter((q) => q.theme === c.theme).length }]);
  return ok();
}
export async function PUT(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  const c = champs(b);
  if (!c.question || !c.reponse) return erreur("Question et réponse obligatoires.");
  const l = await lireFaq();
  if (!l.some((q) => q.id === b.id)) return erreur("Question introuvable", 404);
  await ecrireFaq(l.map((q) => (q.id === b.id ? { ...q, ...c } : q)));
  return ok();
}
export async function DELETE(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const id = request.nextUrl.searchParams.get("id");
  await ecrireFaq((await lireFaq()).filter((q) => q.id !== id));
  return ok();
}
