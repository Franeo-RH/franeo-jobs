import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appelDuPortail, refus } from "@/lib/hub";
import { listeClients, demandesOuvertes } from "@/lib/hub-donnees";

export const dynamic = "force-dynamic";

/** GET (portail) : résumé de Franeo Jobs au format commun des apps FRANEO */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const depuis = new Date(Date.now() - 30 * 86400000);
  const [clients, demandes, contacts, buddy, sansRetour] = await Promise.all([
    listeClients(), demandesOuvertes(),
    prisma.demandeInscription.count({ where: { statut: "NOUVELLE" } }),
    prisma.buddyQuestion.count({ where: { statut: "A_TRAITER" } }),
    prisma.presentation.count({ where: { statut: "EN_ATTENTE", entreprise: { demo: false }, envoyeAt: { lt: new Date(Date.now() - 5 * 86400000) } } }),
  ]);
  const actifs = clients.filter((c) => c.actif);
  const impayes = clients.filter((c) => c.impaye > 0);
  const nb = (p: string) => demandes.filter((d) => d.id.startsWith(`${p}-`)).length;
  return NextResponse.json({
    app: "jobs", nom: "Franeo Jobs", genereLe: new Date().toISOString(),
    chiffres: { clientsActifs: actifs.length, nouveaux30j: clients.filter((c) => c.creeLe >= depuis).length, caMois: clients.reduce((t, c) => t + c.caMois, 0), impayes: impayes.reduce((t, c) => t + c.impaye, 0), nbImpayes: impayes.length },
    aTraiter: [
      ...(nb("ms") ? [{ label: "Messages de clients", n: nb("ms"), lien: "/admin/communication" }] : []),
      ...(nb("bs") ? [{ label: "Besoins clients sans offre", n: nb("bs"), lien: "/admin/missions" }] : []),
      ...(sansRetour ? [{ label: "Présentations sans retour (5 j)", n: sansRetour, lien: "/admin/presentations" }] : []),
      ...(contacts ? [{ label: "Demandes d'inscription", n: contacts, lien: "/admin/parametres/demandes" }] : []),
      ...(buddy ? [{ label: "Questions Buddy", n: buddy, lien: "/admin/communication/buddy" }] : []),
    ],
    actions: [],
    demandes: demandes.slice(0, 40).map((d) => ({ ...d, date: d.date.toISOString(), lien: d.id.startsWith("bs-") ? `/admin/missions/${d.id.slice(3)}` : "/admin/communication" })),
    clients: clients.map((c) => ({ ...c, creeLe: c.creeLe.toISOString(), lien: `/admin/clients/${c.id}` })),
    factures: [],
  });
}
