import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { Carte, Chiffre, EnTete, champ } from "@/components/Coquille";
import Alerte from "@/components/Alerte";
import BoutonAction from "@/components/BoutonAction";
import { repondreClient } from "@/lib/actions/communication";
import { formatDateHeure } from "@/lib/constantes";

export const dynamic = "force-dynamic";

export default async function Communication({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [messages, aTraiter, entreprises] = await Promise.all([
    prisma.journalRegistre.findMany({ where: { type: "ECHANGE", entrepriseId: { not: null } }, orderBy: { createdAt: "desc" }, take: 150 }),
    prisma.buddyQuestion.count({ where: { statut: "A_TRAITER" } }),
    prisma.entreprise.findMany({ where: { demo: false }, select: { id: true, nom: true }, orderBy: { nom: "asc" } }),
  ]);
  const noms = new Map(entreprises.map((e) => [e.id, e.nom]));
  const visibles = messages.filter((m) => noms.has(m.entrepriseId!));
  // Une conversation par client, la plus récente en premier
  const parClient = new Map<string, typeof visibles>();
  for (const m of visibles) parClient.set(m.entrepriseId!, [...(parClient.get(m.entrepriseId!) || []), m]);

  return (
    <>
      <EnTete titre="Communication" sous="Les messages de vos clients et les questions posées à Buddy" />
      <Alerte erreur={sp.erreur} ok={sp.ok} />
      <div className="grid gap-4 mb-6" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
        <Chiffre label="Conversations clients" valeur={parClient.size} />
        <Chiffre label="Questions Buddy à traiter" valeur={aTraiter} note={aTraiter ? "Buddy attend votre réponse" : undefined} href="/admin/communication/buddy" />
      </div>
      {parClient.size === 0 && <Carte><p className="text-gray-500">Aucun message client pour le moment.</p></Carte>}
      {[...parClient.entries()].map(([entrepriseId, fil]) => (
        <Carte key={entrepriseId} titre={noms.get(entrepriseId) ?? "Client"}>
          <ul className="flex flex-col gap-3 mb-4">
            {fil.slice(0, 8).reverse().map((m) => {
              const nous = m.acteur.includes("FRANEO RH");
              return (
                <li key={m.id} className={`rounded-xl px-4 py-3 max-w-2xl ${nous ? "bg-violet-50 self-end" : "bg-gray-100"}`}>
                  <p className="text-xs text-gray-500">{formatDateHeure(m.createdAt)} · {m.acteur}</p>
                  <p className="whitespace-pre-line">{m.detail}</p>
                </li>
              );
            })}
          </ul>
          <form action={repondreClient} className="flex gap-3 flex-wrap">
            <input type="hidden" name="entrepriseId" value={entrepriseId} />
            <input name="message" className={champ} style={{ flex: 1, minWidth: 240 }} placeholder="Votre réponse (envoyée par e-mail et visible dans son espace)" required />
            <BoutonAction>Répondre</BoutonAction>
          </form>
          <Link href={`/admin/clients/${entrepriseId}`} className="text-sm text-violet-700 underline mt-2 inline-block">Fiche client</Link>
        </Carte>
      ))}
    </>
  );
}
