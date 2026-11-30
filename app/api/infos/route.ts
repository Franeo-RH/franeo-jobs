import { NextRequest, NextResponse } from "next/server";
import { PARTIES, profilInfos } from "@/lib/hub-com-app";
import { etatMaintenance, idsLus, lireActualites, lireFaq, lireMaintenance, lireMessages, marquerLu, messagesVisibles } from "@/lib/hub-com";

export const dynamic = "force-dynamic";

/** GET : maintenance, messages non lus, actualités et FAQ publiés depuis le portail FRANEO pour la personne connectée */
export async function GET() {
  const [m, p] = await Promise.all([lireMaintenance(), profilInfos().catch(() => null)]);
  const maintenance = etatMaintenance(m);
  if (!p || p.admin) return NextResponse.json({ maintenance, admin: !!p?.admin, connecte: !!p, messages: [], actualites: [], faq: [] });
  const [messages, actualites, faq, lus] = await Promise.all([PARTIES.messages ? lireMessages() : [], PARTIES.actualites ? lireActualites() : [], PARTIES.faq ? lireFaq() : [], PARTIES.messages ? idsLus(p.id) : new Set<string>()]);
  return NextResponse.json({
    maintenance, admin: false, connecte: true,
    messages: messagesVisibles(messages, p).filter((x) => !lus.has(x.id)).map(({ id, titre, contenu, importante, publieLe, date }) => ({ id, titre, contenu, importante, date: publieLe ?? date })),
    actualites: actualites.slice(0, 30),
    faq: faq.sort((a, b) => a.theme.localeCompare(b.theme) || a.ordre - b.ordre),
  });
}

/** POST { lu: id } : message lu (pas pendant une intervention FRANEO dans l'espace du client) */
export async function POST(request: NextRequest) {
  const p = await profilInfos().catch(() => null);
  if (!p) return NextResponse.json({ erreur: "Non connecté" }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  if (typeof b.lu === "string" && b.lu && !p.admin && !p.intervention) await marquerLu(p.id, b.lu.slice(0, 40));
  return NextResponse.json({ succes: true });
}
