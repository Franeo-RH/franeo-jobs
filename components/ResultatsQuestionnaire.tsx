import { QUESTIONNAIRES, PARTIES_QUESTIONNAIRE } from "@/lib/questionnaires";
import { lireQuestionsPerso, lireReponsesPerso } from "@/lib/questions-perso";

/** Détail question par question : réponse donnée, bonne réponse, et réponses aux questions de l'entreprise */
export default function ResultatsQuestionnaire({ questionnaire, reponses, questionsPerso, reponsesPerso }: {
  questionnaire: string | null; reponses: unknown; questionsPerso?: unknown; reponsesPerso?: unknown;
}) {
  const q = questionnaire ? QUESTIONNAIRES[questionnaire] : null;
  const rep = Array.isArray(reponses) ? (reponses as unknown[]) : [];
  const qp = lireQuestionsPerso(questionsPerso);
  const rp = lireReponsesPerso(reponsesPerso, qp);
  const bonnes = q ? q.questions.filter((x, i) => x.type === "qcm" && Number(rep[i]) === x.bonne).length : 0;
  const nsp = q ? q.questions.filter((x, i) => x.type === "qcm" && rep[i] === -1).length : 0;
  const nbQcm = q ? q.questions.filter((x) => x.type === "qcm").length : 0;
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-semibold text-violet-700">
        Voir les réponses question par question{q ? ` (${bonnes}/${nbQcm} bonnes réponses${nsp ? `, ${nsp} « je ne sais pas »` : ""})` : ""}
      </summary>
      {q && (
        <ol className="mt-3 flex flex-col gap-2 list-decimal pl-5 text-sm">
          {q.questions.map((x, i) => {
            const r = rep[i];
            let donnee = "—", etat = "";
            if (x.type === "qcm") {
              donnee = r === -1 ? "🤷 Je ne sais pas" : x.options && typeof r === "number" && x.options[r] !== undefined ? x.options[r] : "Sans réponse";
              etat = Number(r) === x.bonne ? "✅" : "❌";
            } else if (x.type === "echelle") donnee = typeof r === "number" ? `${r} / 5` : "Sans réponse";
            else donnee = typeof r === "string" && r.trim() ? r : "Sans réponse";
            return (
              <li key={i}>
                <p><span className="text-xs bg-gray-100 rounded px-2 py-0.5 mr-2">{PARTIES_QUESTIONNAIRE[x.partie]}</span>{x.q}</p>
                {x.dominos && <p className="text-xs text-gray-500">Suite : {x.dominos.map(([h, b]) => `[${h}|${b}]`).join(" ")} [?]</p>}
                <p className={x.type === "libre" ? "whitespace-pre-line text-gray-700 border-l-4 border-violet-300 pl-3 mt-1" : "text-gray-700"}>
                  {etat} Réponse : <b>{donnee}</b>
                  {x.type === "qcm" && Number(r) !== x.bonne && x.options && <span className="text-green-700"> · bonne réponse : {x.options[x.bonne!]}</span>}
                </p>
              </li>
            );
          })}
        </ol>
      )}
      {qp.length > 0 && (
        <div className="mt-4">
          <p className="font-semibold text-sm">Questions de l&apos;entreprise</p>
          <ul className="mt-2 flex flex-col gap-2 text-sm">
            {qp.map((x, i) => <li key={i}><p className="text-gray-600">{x.q}</p><p className="whitespace-pre-line"><b>{rp[i] || "Sans réponse"}</b></p></li>)}
          </ul>
        </div>
      )}
    </details>
  );
}
