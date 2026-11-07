// Référence de mission : M-2026-001, M-2026-002…
import { prisma } from "@/lib/prisma";

export async function nouvelleReferenceMission() {
  const annee = new Date().getFullYear();
  const derniere = await prisma.mission.findFirst({ where: { reference: { startsWith: `M-${annee}-` } }, orderBy: { reference: "desc" }, select: { reference: true } });
  const n = derniere ? parseInt(derniere.reference.split("-")[2], 10) + 1 : 1;
  return `M-${annee}-${String(n).padStart(3, "0")}`;
}
