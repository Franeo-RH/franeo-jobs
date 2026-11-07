import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { exigerClient } from "@/lib/session";
import { Carte, EnTete, Pastille } from "@/components/Coquille";
import Alerte from "@/components/Alerte";
import BoutonAction from "@/components/BoutonAction";
import { annulerBesoinClient } from "@/lib/actions/edition";
import { nomPourClient } from "@/lib/dossier-anonyme";
import { STATUTS_MISSION, STATUTS_PRESENTATION, fourchette, formatDate } from "@/lib/constantes";

export const dynamic = "force-dynamic";

export default async function MissionClient({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await exigerClient();
  const { id } = await params;
  const m = await prisma.mission.findFirst({ where: { id, entrepriseId: s.entrepriseId }, include: { presentations: { include: { candidat: true }, orderBy: { envoyeAt: "desc" } } } });
  if (!m) notFound();
  return (
    <>
      <EnTete titre={`${m.reference} · ${m.poste}`} sous={<><Pastille def={STATUTS_MISSION[m.statut]} /> · {m.lieu} · {m.contrat} · {fourchette(m.salaireMin, m.salaireMax)}</>} />
      <Alerte ok={sp.ok ? "Votre besoin a bien été transmis à FRANEO RH ✅ Votre consultant prépare l'offre d'emploi." : undefined} />
      {(m.description || m.competences.length > 0) && (
        <Carte titre="Le besoin">
          {m.description && <p className="whitespace-pre-line">{m.description}</p>}
          {m.taches && <><h3 className="font-semibold mt-4">Missions</h3><p className="whitespace-pre-line text-gray-700">{m.taches}</p></>}
          {m.profilRecherche && <><h3 className="font-semibold mt-4">Profil recherché</h3><p className="whitespace-pre-line text-gray-700">{m.profilRecherche}</p></>}
          {m.competences.length > 0 && <p className="mt-3 text-sm text-gray-600">Compétences : {m.competences.join(", ")}</p>}
        </Carte>
      )}
      <Carte titre={`Candidats présentés (${m.presentations.length})`}>
        <ul className="divide-y">
          {m.presentations.map((p) => (
            <li key={p.id} className="py-3 flex justify-between gap-3">
              <Link href={`/client/candidats/${p.id}`} className="text-violet-700 font-semibold hover:underline">{nomPourClient(p)} <span className="text-sm text-gray-500 font-normal">· {formatDate(p.envoyeAt)}</span></Link>
              <Pastille def={STATUTS_PRESENTATION[p.statut]} />
            </li>
          ))}
          {m.presentations.length === 0 && <li className="py-3 text-gray-500">Pas encore de candidat présenté sur cette mission.</li>}
        </ul>
      </Carte>
      {m.statut !== "CLOTUREE" && m.statut !== "POURVUE" && (
        <Carte titre="Annuler ce recrutement">
          <p className="text-sm text-gray-600 mb-3">Le recrutement est clôturé et l&apos;offre retirée du site. Les candidats déjà présentés restent visibles.</p>
          <form action={annulerBesoinClient}><input type="hidden" name="id" value={m.id} /><BoutonAction confirmation="Annuler ce recrutement ?" className="bg-white text-red-600 border border-red-300 px-5 py-2 rounded-lg font-semibold hover:bg-red-50">Annuler le recrutement</BoutonAction></form>
        </Carte>
      )}
    </>
  );
}
