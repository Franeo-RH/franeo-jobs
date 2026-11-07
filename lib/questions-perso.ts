// lib/questions-perso.ts : questions personnalisées d'une offre (ajoutées par FRANEO RH ou par le client).
export type QuestionPerso = { q: string; type: "libre" | "ouinon" | "choix"; options?: string[] };

export const TYPES_QUESTION_PERSO: Record<QuestionPerso["type"], string> = {
  libre: "Réponse libre",
  ouinon: "Oui / Non",
  choix: "Choix dans une liste",
};

/** Lecture sûre (données venant d'un formulaire ou de la base) : 10 questions maximum */
export function lireQuestionsPerso(brut: unknown): QuestionPerso[] {
  let v = brut;
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => {
      const o = x as Record<string, unknown>;
      const q = typeof o?.q === "string" ? o.q.trim().slice(0, 300) : "";
      const type = o?.type === "ouinon" || o?.type === "choix" ? o.type : "libre";
      const options = Array.isArray(o?.options) ? (o.options as unknown[]).map((s) => String(s).trim().slice(0, 100)).filter(Boolean).slice(0, 8) : [];
      return { q, type, ...(type === "choix" ? { options } : {}) } as QuestionPerso;
    })
    .filter((x) => x.q && (x.type !== "choix" || (x.options?.length ?? 0) >= 2))
    .slice(0, 10);
}

/** Réponses du candidat, alignées sur les questions */
export function lireReponsesPerso(brut: unknown, questions: QuestionPerso[]): string[] {
  let v = brut;
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { v = []; }
  }
  const liste = Array.isArray(v) ? v : [];
  return questions.map((_, i) => (typeof liste[i] === "string" ? (liste[i] as string).slice(0, 1500) : ""));
}

/** Valeur prête à enregistrer dans un champ Json de Prisma */
export const jsonQuestionsPerso = (brut: unknown) => JSON.parse(JSON.stringify(lireQuestionsPerso(brut))) as import("@prisma/client").Prisma.InputJsonValue;
