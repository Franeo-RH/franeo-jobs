import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail } from "@/lib/hub";
import { ecrireActualites, erreur, lireActualites, nouvelId, ok, refus, texte, THEMATIQUES } from "@/lib/hub-com";

export const dynamic = "force-dynamic";
const champs = (b: Record<string, unknown>) => ({ titre: texte(b.titre, 200), contenu: texte(b.contenu, 20000), thematique: texte(b.thematique, 80) || "Général" });

/** GET (portail) : actualités publiées · POST { titre, contenu, thematique } · PUT { id, … } · DELETE ?id= */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const l = await lireActualites();
  return NextResponse.json({ thematiques: [...new Set([...THEMATIQUES, ...l.map((a) => a.thematique)])], actualites: l });
}
export async function POST(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const c = champs(await request.json().catch(() => ({})));
  if (!c.titre || !c.contenu) return erreur("Titre et contenu obligatoires");
  const id = nouvelId();
  await ecrireActualites([{ id, ...c, date: new Date().toISOString() }, ...(await lireActualites())]);
  return ok({ id });
}
export async function PUT(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  const c = champs(b);
  if (!c.titre || !c.contenu) return erreur("Titre et contenu obligatoires");
  const l = await lireActualites();
  if (!l.some((a) => a.id === b.id)) return erreur("Actualité introuvable", 404);
  await ecrireActualites(l.map((a) => (a.id === b.id ? { ...a, ...c, majLe: new Date().toISOString() } : a)));
  return ok();
}
export async function DELETE(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const id = request.nextUrl.searchParams.get("id");
  await ecrireActualites((await lireActualites()).filter((a) => a.id !== id));
  return ok();
}
