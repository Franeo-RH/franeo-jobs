// POST : message envoyé à Buddy (tous les profils, visiteurs compris)
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { repondre } from "@/lib/buddy";

export const dynamic = "force-dynamic";

const essais = new Map<string, number[]>();

export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  const message = typeof b.message === "string" ? b.message : "";
  if (!message.trim()) return NextResponse.json({ reponse: "Écrivez-moi votre question 😊" });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "inconnue";
  const recents = (essais.get(ip) || []).filter((t) => Date.now() - t < 60_000);
  if (recents.length >= 30) return NextResponse.json({ reponse: "Doucement 😅 Attendez quelques secondes avant de me reposer une question." });
  recents.push(Date.now());
  essais.set(ip, recents);
  try {
    const session = await getSession();
    return NextResponse.json(await repondre(message, session));
  } catch (e) {
    console.error("Buddy :", e);
    return NextResponse.json({ reponse: "Oups, je n'arrive pas à répondre pour le moment. Réessayez dans un instant.", humeur: "triste" });
  }
}
