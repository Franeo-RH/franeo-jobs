import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminJobs, appelDuPortail, erreur, nomAdmin, ok, refus } from "@/lib/hub";
import { cleQuestion } from "@/lib/buddy";

export const dynamic = "force-dynamic";
const ROLES: Record<string, string> = { CLIENT: "Clients", CANDIDAT: "Candidats", ADMIN: "Équipe", PUBLIC: "Visiteurs" };

/** GET (portail) ?statut=A_TRAITER|REPONDUE|IGNOREE */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const s = request.nextUrl.searchParams.get("statut");
  const statut = ["A_TRAITER", "REPONDUE", "IGNOREE"].includes(s ?? "") ? s! : "A_TRAITER";
  const [l, comptes] = await Promise.all([prisma.buddyQuestion.findMany({ where: { statut }, orderBy: [{ nbFois: "desc" }, { createdAt: "desc" }], take: 300 }), prisma.buddyQuestion.groupBy({ by: ["statut"], _count: true })]);
  return NextResponse.json({
    compteurs: Object.fromEntries(comptes.map((c) => [c.statut, c._count])),
    questions: l.map((q) => ({ id: q.id, question: q.question, reponse: q.reponse, source: ROLES[q.role] ?? q.role, action: null, lien: q.lien, motsCles: [], occurrences: q.nbFois, statut: q.statut, majLe: q.reponduAt ?? q.createdAt, clients: [] })),
  });
}

/** POST (portail) { action: repondre | ignorer | rouvrir | supprimer | creer, id?, question?, reponse?, lien? } */
export async function POST(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  const id = String(b.id ?? "");
  const reponse = typeof b.reponse === "string" ? b.reponse.trim().slice(0, 3000) : "";
  const lien = typeof b.lien === "string" && /^\/(?!\/)/.test(b.lien.trim()) ? b.lien.trim().slice(0, 200) : null;
  try {
    switch (b.action) {
      case "repondre":
        if (!reponse) return erreur("Écrivez la réponse.");
        await prisma.buddyQuestion.update({ where: { id }, data: { reponse, lien, statut: "REPONDUE", reponduAt: new Date() } }); break;
      case "ignorer": await prisma.buddyQuestion.update({ where: { id }, data: { statut: "IGNOREE" } }); break;
      case "rouvrir": await prisma.buddyQuestion.update({ where: { id }, data: { statut: "A_TRAITER" } }); break;
      case "supprimer": await prisma.buddyQuestion.delete({ where: { id } }); break;
      case "creer": {
        const question = typeof b.question === "string" ? b.question.trim().slice(0, 300) : "";
        if (!question || !reponse) return erreur("Écrivez la question et la réponse.");
        const a = await adminJobs(typeof b.email === "string" ? b.email : null);
        await prisma.buddyQuestion.create({ data: { question, cle: cleQuestion(question), reponse, lien, statut: "REPONDUE", role: "PUBLIC", auteur: a ? nomAdmin(a) : "FRANEO RH", reponduAt: new Date() } });
        break;
      }
      default: return erreur("Action inconnue");
    }
  } catch { return erreur("Question introuvable", 404); }
  return ok();
}
