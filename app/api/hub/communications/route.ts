import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail } from "@/lib/hub";
import { CIBLES, nomEntreprise } from "@/lib/hub-com-app";
import { dateOuNull, ecrireMessages, erreur, lectures, lireMessages, nouvelId, ok, oublierLectures, refus, texte } from "@/lib/hub-com";

export const dynamic = "force-dynamic";
function champs(b: Record<string, unknown>) {
  return { titre: texte(b.titre, 200), contenu: texte(b.contenu, 5000), cible: CIBLES.some((c) => c.value === b.cible) ? String(b.cible) : CIBLES[0].value, importante: !!b.importante, publieLe: dateOuNull(b.publieLe), expireLe: dateOuNull(b.expireLe) };
}

/** GET (portail) : messages affichés dans l'app, avec lectures · POST · PUT { id, … } · DELETE ?id= */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const l = await lireMessages();
  const n = await Promise.all(l.map((m) => lectures(m.id)));
  return NextResponse.json({ cibles: CIBLES, communications: l.map((m, i) => ({ ...m, lectures: n[i] })) });
}
export async function POST(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  const c = champs(b);
  if (!c.titre || !c.contenu) return erreur("Titre et message obligatoires");
  if (c.publieLe && c.expireLe && c.expireLe <= c.publieLe) return erreur("La date de retrait doit être après la date de publication.");
  let entrepriseId: string | null = null, entreprise: string | null = null;
  if (b.entrepriseId) {
    entreprise = await nomEntreprise(String(b.entrepriseId));
    if (!entreprise) return erreur("Client introuvable dans cette app", 404);
    entrepriseId = String(b.entrepriseId);
  }
  const id = nouvelId();
  await ecrireMessages([{ id, ...c, entrepriseId, entreprise, date: new Date().toISOString() }, ...(await lireMessages())]);
  return ok({ id });
}
export async function PUT(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  const c = champs(b);
  if (!c.titre || !c.contenu) return erreur("Titre et message obligatoires");
  if (c.publieLe && c.expireLe && c.expireLe <= c.publieLe) return erreur("La date de retrait doit être après la date de publication.");
  const l = await lireMessages();
  if (!l.some((m) => m.id === b.id)) return erreur("Message introuvable", 404);
  await ecrireMessages(l.map((m) => (m.id === b.id ? { ...m, ...c, majLe: new Date().toISOString() } : m)));
  return ok();
}
export async function DELETE(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const id = request.nextUrl.searchParams.get("id") ?? "";
  await ecrireMessages((await lireMessages()).filter((m) => m.id !== id));
  if (id) await oublierLectures(id).catch(() => null);
  return ok();
}
