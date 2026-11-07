// GET : « CV anonymisé » (PDF) d'un candidat. Admin : toujours. Client : seulement pour une présentation qui le concerne.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { dossierAnonymePdf, referenceAnonyme } from "@/lib/dossier-anonyme";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session || (session.role !== "ADMIN" && session.role !== "CLIENT")) return NextResponse.json({ erreur: "Non autorisé" }, { status: 401 });
  let missionId = request.nextUrl.searchParams.get("mission");
  if (session.role === "CLIENT") {
    const p = await prisma.presentation.findFirst({ where: { id: request.nextUrl.searchParams.get("presentation") || "", candidatId: id, entrepriseId: session.entrepriseId ?? "__" } });
    if (!p) return NextResponse.json({ erreur: "Non autorisé" }, { status: 403 });
    missionId = p.missionId;
  }
  const pdf = await dossierAnonymePdf(id, missionId);
  if (!pdf) return NextResponse.json({ erreur: "Candidat introuvable" }, { status: 404 });
  const inline = request.nextUrl.searchParams.get("voir") === "1";
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="Dossier-${referenceAnonyme(id)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
