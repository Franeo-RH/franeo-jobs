import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { Carte, EnTete, Pastille, champ } from "@/components/Coquille";
import BoutonAction from "@/components/BoutonAction";
import { majMission } from "@/lib/actions/gestion";
import { majMissionComplete, supprimerMission } from "@/lib/actions/edition";
import Alerte from "@/components/Alerte";
import EditeurQuestionsPerso from "@/components/EditeurQuestionsPerso";
import { lireQuestionsPerso } from "@/lib/questions-perso";
import { CATEGORIES, CONTRATS, STATUTS_MISSION, STATUTS_OFFRE, STATUTS_PRESENTATION, fourchette, formatDate, libelleEtape } from "@/lib/constantes";

export const dynamic = "force-dynamic";

export default async function FicheMission({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const L = "block text-sm font-semibold mb-1";
  const m = await prisma.mission.findUnique({
    where: { id },
    include: {
      entreprise: true, offres: true,
      candidatures: { include: { candidat: true }, orderBy: { updatedAt: "desc" } },
      presentations: { include: { candidat: true }, orderBy: { envoyeAt: "desc" } },
    },
  });
  if (!m) notFound();
  return (
    <>
      <EnTete titre={`${m.reference} · ${m.poste}`} sous={<>{m.entreprise.nom} · {m.lieu} · {m.contrat} · {fourchette(m.salaireMin, m.salaireMax)}</>}>
        <Link href={`/admin/matching?mission=${m.id}`} className="bg-violet-600 text-white px-5 py-2 rounded-lg font-semibold hover:bg-violet-700">🎯 Matching</Link>
        <Link href={`/admin/pipeline?mission=${m.id}`} className="bg-gray-100 text-gray-800 px-5 py-2 rounded-lg font-semibold hover:bg-gray-200">🧭 Pipeline</Link>
        <Link href={`/admin/offres/nouveau?missionId=${m.id}`} className="bg-gray-100 text-gray-800 px-5 py-2 rounded-lg font-semibold hover:bg-gray-200">💼 Créer l&apos;offre</Link>
      </EnTete>

      <Alerte erreur={sp.erreur} ok={sp.ok} />
      {m.origine === "CLIENT" && (
        <p className="bg-violet-50 text-violet-900 rounded-lg px-4 py-3 mb-6">📋 Besoin déposé par <b>{m.entreprise.nom}</b> depuis son espace. « Créer l&apos;offre » reprend automatiquement toutes ses informations.</p>
      )}

      <Carte titre="Statut et suivi">
        <form action={majMission} className="flex gap-3 flex-wrap items-end">
          <input type="hidden" name="id" value={m.id} />
          <div><label className="block text-sm font-semibold mb-1">Statut</label>
            <select name="statut" defaultValue={m.statut} className={champ}>{Object.entries(STATUTS_MISSION).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
          <div><label className="block text-sm font-semibold mb-1">Consultant</label><input name="consultant" defaultValue={m.consultant ?? ""} className={champ} /></div>
          <BoutonAction>Enregistrer</BoutonAction>
        </form>
      </Carte>

      <Carte titre="Le besoin">
        <details>
          <summary className="cursor-pointer font-semibold text-violet-700 mb-3">✏️ Modifier la mission</summary>
          <form action={majMissionComplete} className="grid gap-4 mt-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <input type="hidden" name="id" value={m.id} />
            <input type="hidden" name="statut" value={m.statut} />
            <input type="hidden" name="consultant" value={m.consultant ?? ""} />
            <div><label className={L}>Poste</label><input name="poste" defaultValue={m.poste} className={champ} required /></div>
            <div><label className={L}>Lieu</label><input name="lieu" defaultValue={m.lieu} className={champ} required /></div>
            <div><label className={L}>Métier</label><select name="categorie" defaultValue={m.categorie} className={champ}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
            <div><label className={L}>Contrat</label><select name="contrat" defaultValue={m.contrat} className={champ}>{CONTRATS.map((c) => <option key={c}>{c}</option>)}</select></div>
            <div><label className={L}>Nombre de postes</label><input name="nbPostes" defaultValue={m.nbPostes} className={champ} /></div>
            <div><label className={L}>Salaire min</label><input name="salaireMin" defaultValue={m.salaireMin ?? ""} className={champ} /></div>
            <div><label className={L}>Salaire max</label><input name="salaireMax" defaultValue={m.salaireMax ?? ""} className={champ} /></div>
            <div style={{ gridColumn: "1 / -1" }}><label className={L}>Compétences</label><input name="competences" defaultValue={m.competences.join(", ")} className={champ} /></div>
            <div style={{ gridColumn: "1 / -1" }}><label className={L}>Description</label><textarea name="description" rows={4} defaultValue={m.description ?? ""} className={champ} /></div>
            <div style={{ gridColumn: "1 / -1" }}><label className={L}>Missions</label><textarea name="taches" rows={3} defaultValue={m.taches ?? ""} className={champ} /></div>
            <div style={{ gridColumn: "1 / -1" }}><label className={L}>Profil recherché</label><textarea name="profilRecherche" rows={3} defaultValue={m.profilRecherche ?? ""} className={champ} /></div>
            <div style={{ gridColumn: "1 / -1" }}><label className={L}>Avantages</label><textarea name="avantages" rows={2} defaultValue={m.avantages ?? ""} className={champ} /></div>
            <div style={{ gridColumn: "1 / -1" }}><p className={L}>Questions personnalisées</p><EditeurQuestionsPerso initial={lireQuestionsPerso(m.questionsPerso)} /></div>
            <div><BoutonAction>Enregistrer la mission</BoutonAction></div>
          </form>
        </details>
        {m.competences.length > 0 && <p className="mt-4 text-sm text-gray-600">Compétences : {m.competences.join(", ")}</p>}
        {m.description && <p className="mt-3 whitespace-pre-line">{m.description}</p>}
        {m.taches && <><h3 className="font-semibold mt-4">Missions</h3><p className="whitespace-pre-line text-gray-700">{m.taches}</p></>}
        {m.profilRecherche && <><h3 className="font-semibold mt-4">Profil recherché</h3><p className="whitespace-pre-line text-gray-700">{m.profilRecherche}</p></>}
        {m.avantages && <><h3 className="font-semibold mt-4">Avantages</h3><p className="whitespace-pre-line text-gray-700">{m.avantages}</p></>}
        {lireQuestionsPerso(m.questionsPerso).length > 0 && <p className="mt-4 text-sm text-gray-600">Questions personnalisées : {lireQuestionsPerso(m.questionsPerso).map((q) => q.q).join(" · ")}</p>}
      </Carte>

      <Carte titre={`Offres liées (${m.offres.length})`}>
        {m.offres.length === 0 ? <p className="text-gray-500">Aucune offre publiée pour cette mission.</p> : (
          <ul className="divide-y">{m.offres.map((o) => (
            <li key={o.id} className="py-2 flex justify-between"><Link href={`/admin/offres/${o.id}`} className="text-violet-700 hover:underline">{o.titre}</Link><Pastille def={STATUTS_OFFRE[o.statut]} /></li>
          ))}</ul>
        )}
      </Carte>

      <Carte titre={`Candidatures (${m.candidatures.length})`}>
        <ul className="divide-y">
          {m.candidatures.map((c) => (
            <li key={c.id} className="py-2 flex justify-between gap-3"><Link href={`/admin/candidats/${c.candidatId}`} className="text-violet-700 hover:underline">{c.candidat.prenom} {c.candidat.nom}</Link><span className="text-sm text-gray-500">{libelleEtape(c.etape)}</span></li>
          ))}
          {m.candidatures.length === 0 && <li className="py-2 text-gray-500">Aucune candidature. Utilisez le matching pour proposer des profils du vivier.</li>}
        </ul>
      </Carte>

      <Carte titre={`Présentations (${m.presentations.length})`}>
        <ul className="divide-y">
          {m.presentations.map((p) => (
            <li key={p.id} className="py-2 flex justify-between gap-3"><span>{p.candidat.prenom} {p.candidat.nom} · {formatDate(p.envoyeAt)}</span><Pastille def={STATUTS_PRESENTATION[p.statut]} /></li>
          ))}
          {m.presentations.length === 0 && <li className="py-2 text-gray-500">Aucun candidat présenté.</li>}
        </ul>
      </Carte>
      <Carte titre="Supprimer">
        <p className="text-sm text-gray-600 mb-3">Possible seulement si aucun candidat n&apos;a été présenté ni facturé sur cette mission. Sinon, passez-la en « Clôturée ».</p>
        <form action={supprimerMission}><input type="hidden" name="id" value={m.id} /><BoutonAction confirmation="Supprimer définitivement cette mission ?" className="bg-red-600 text-white px-5 py-2 rounded-lg font-semibold hover:bg-red-700">🗑️ Supprimer la mission</BoutonAction></form>
      </Carte>
    </>
  );
}
