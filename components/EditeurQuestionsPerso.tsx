"use client";

import { useState } from "react";
import type { QuestionPerso } from "@/lib/questions-perso";

const champ = "w-full border rounded-lg px-3 py-2 text-black bg-white";

/** Ajout de questions personnalisées (offre ou besoin client) : le résultat part dans un champ caché « questionsPerso » */
export default function EditeurQuestionsPerso({ initial = [], nom = "questionsPerso" }: { initial?: QuestionPerso[]; nom?: string }) {
  const [liste, setListe] = useState<(QuestionPerso & { optionsTexte?: string })[]>(initial.map((q) => ({ ...q, optionsTexte: (q.options || []).join(", ") })));
  const maj = (i: number, champs: Partial<QuestionPerso & { optionsTexte?: string }>) => setListe((l) => l.map((x, j) => (j === i ? { ...x, ...champs } : x)));
  const valeur = JSON.stringify(
    liste.map((x) => ({ q: x.q, type: x.type, ...(x.type === "choix" ? { options: (x.optionsTexte || "").split(",").map((s) => s.trim()).filter(Boolean) } : {}) })),
  );
  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name={nom} value={valeur} />
      {liste.map((x, i) => (
        <div key={i} className="border rounded-xl p-3 grid gap-2" style={{ gridTemplateColumns: "minmax(0, 1fr) 190px auto" }}>
          <input value={x.q} onChange={(e) => maj(i, { q: e.target.value })} placeholder={`Question ${i + 1} (ex. Avez-vous le permis B ?)`} className={champ} aria-label={`Question ${i + 1}`} />
          <select value={x.type} onChange={(e) => maj(i, { type: e.target.value as QuestionPerso["type"] })} className={champ} aria-label="Type de réponse">
            <option value="libre">Réponse libre</option>
            <option value="ouinon">Oui / Non</option>
            <option value="choix">Choix dans une liste</option>
          </select>
          <button type="button" onClick={() => setListe((l) => l.filter((_, j) => j !== i))} className="text-red-600 text-sm font-semibold px-2" aria-label={`Supprimer la question ${i + 1}`}>✕</button>
          {x.type === "choix" && (
            <input value={x.optionsTexte || ""} onChange={(e) => maj(i, { optionsTexte: e.target.value })} placeholder="Choix possibles, séparés par des virgules (2 minimum)" className={champ} style={{ gridColumn: "1 / -1" }} />
          )}
        </div>
      ))}
      {liste.length < 10 && (
        <button type="button" onClick={() => setListe((l) => [...l, { q: "", type: "libre" }])} className="self-start bg-gray-100 text-gray-800 px-4 py-2 rounded-lg font-semibold hover:bg-gray-200">
          ➕ Ajouter une question
        </button>
      )}
      <p className="text-xs text-gray-500">Ces questions s&apos;ajoutent au questionnaire du métier. Elles ne sont pas notées : vous lisez les réponses sur la fiche du candidat.</p>
    </div>
  );
}
