import { prisma } from "@/lib/prisma";
import { Carte, Chiffre, EnTete, champ } from "@/components/Coquille";
import Alerte from "@/components/Alerte";
import BoutonAction from "@/components/BoutonAction";
import { ajouterReponseBuddy, ignorerBuddy, repondreBuddy, supprimerBuddy } from "@/lib/actions/communication";
import { formatDate } from "@/lib/constantes";

export const dynamic = "force-dynamic";

const PROFILS: Record<string, string> = { CLIENT: "Client", CANDIDAT: "Candidat", ADMIN: "Équipe", PUBLIC: "Visiteur" };

export default async function BuddyAdmin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [aTraiter, repondues] = await Promise.all([
    prisma.buddyQuestion.findMany({ where: { statut: "A_TRAITER" }, orderBy: [{ nbFois: "desc" }, { createdAt: "desc" }] }),
    prisma.buddyQuestion.findMany({ where: { statut: "REPONDUE" }, orderBy: { reponduAt: "desc" }, take: 200 }),
  ]);
  return (
    <>
      <EnTete titre="🤖 Buddy" sous="Les questions auxquelles Buddy n'a pas su répondre. Votre réponse est enregistrée : Buddy la redonne automatiquement quand la même question revient." />
      <Alerte erreur={sp.erreur} ok={sp.ok} />
      <div className="grid gap-4 mb-6" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
        <Chiffre label="À traiter" valeur={aTraiter.length} />
        <Chiffre label="Réponses apprises" valeur={repondues.length} />
      </div>

      <Carte titre="Questions à traiter">
        {aTraiter.length === 0 && <p className="text-gray-500">Aucune question en attente. 👍</p>}
        <div className="flex flex-col gap-4">
          {aTraiter.map((q) => (
            <div key={q.id} className="border rounded-xl p-4">
              <p className="text-sm text-gray-500">{PROFILS[q.role] ?? q.role} · {q.auteur ?? "—"} · {formatDate(q.createdAt)}{q.nbFois > 1 ? ` · posée ${q.nbFois} fois` : ""}</p>
              <form action={repondreBuddy} className="grid gap-2 mt-2">
                <input type="hidden" name="id" value={q.id} />
                <input name="question" defaultValue={q.question} className={champ} aria-label="Question (vous pouvez la reformuler)" />
                <textarea name="reponse" rows={3} className={champ} placeholder="La réponse que Buddy donnera" required />
                <input name="lien" className={champ} placeholder="Page à proposer (facultatif), ex. /client/missions/nouvelle" />
                <div className="flex gap-3 flex-wrap"><BoutonAction>Enregistrer la réponse</BoutonAction></div>
              </form>
              <div className="flex gap-4 mt-2">
                <form action={ignorerBuddy}><input type="hidden" name="id" value={q.id} /><BoutonAction className="text-sm text-gray-600 underline">Ignorer</BoutonAction></form>
                <form action={supprimerBuddy}><input type="hidden" name="id" value={q.id} /><BoutonAction confirmation="Supprimer cette question ?" className="text-sm text-red-600 underline">Supprimer</BoutonAction></form>
              </div>
            </div>
          ))}
        </div>
      </Carte>

      <Carte titre="Ajouter une réponse à l'avance">
        <form action={ajouterReponseBuddy} className="grid gap-2">
          <input name="question" className={champ} placeholder="Question, ex. Combien coûte un recrutement ?" required />
          <textarea name="reponse" rows={3} className={champ} placeholder="Réponse de Buddy" required />
          <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
            <input name="lien" className={champ} placeholder="Page à proposer (facultatif)" />
            <select name="role" className={champ} defaultValue="PUBLIC"><option value="PUBLIC">Pour tous</option><option value="CLIENT">Plutôt clients</option><option value="CANDIDAT">Plutôt candidats</option><option value="ADMIN">Équipe</option></select>
          </div>
          <div><BoutonAction>Ajouter</BoutonAction></div>
        </form>
      </Carte>

      <Carte titre={`Réponses apprises (${repondues.length})`}>
        <div className="flex flex-col gap-3">
          {repondues.map((q) => (
            <details key={q.id} className="border rounded-xl p-3">
              <summary className="cursor-pointer"><b>{q.question}</b> <span className="text-sm text-gray-500">· {PROFILS[q.role] ?? q.role}</span></summary>
              <form action={repondreBuddy} className="grid gap-2 mt-3">
                <input type="hidden" name="id" value={q.id} />
                <input name="question" defaultValue={q.question} className={champ} />
                <textarea name="reponse" rows={3} defaultValue={q.reponse ?? ""} className={champ} required />
                <input name="lien" defaultValue={q.lien ?? ""} className={champ} placeholder="Page à proposer (facultatif)" />
                <div><BoutonAction>Modifier</BoutonAction></div>
              </form>
              <form action={supprimerBuddy} className="mt-2"><input type="hidden" name="id" value={q.id} /><BoutonAction confirmation="Supprimer cette réponse ? Buddy ne la donnera plus." className="text-sm text-red-600 underline">Supprimer</BoutonAction></form>
            </details>
          ))}
          {repondues.length === 0 && <p className="text-gray-500">Aucune pour l&apos;instant.</p>}
        </div>
      </Carte>
    </>
  );
}
