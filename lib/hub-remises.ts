// lib/hub-remises.ts — codes de réduction et remises gérés depuis le portail FRANEO (kit commun aux apps).
// Rangés dans la table de réglages de l'app (clé → JSON) ; les remises sont déduites dans la facturation envoyée au portail.
import { randomBytes } from "crypto";
import { kvEcrire, kvLire } from "@/lib/hub-com-app";

export type CodeReduc = { id: string; code: string; type: "POURCENT" | "MONTANT"; valeur: number; nbMois: number | null; finValidite: string | null; maxUtilisations: number | null; utilisations: number; actif: boolean; note: string | null; createdAt: string };
export type RemiseApp = { id: string; clientId: string; client: string; libelle: string; motif: "CODE_PROMO" | "COMMERCIALE" | "PARRAINAGE" | "FILLEUL"; type: "POURCENT" | "MONTANT"; valeur: number; debut: string; nbMois: number | null; creePar: string; createdAt: string };
export type LigneRemise = { libelle: string; quantite: number; prixUnitaire: number; total: number; remise: true };

async function lire<T>(cle: string): Promise<T[]> { try { const v = await kvLire(cle); return v ? (JSON.parse(v) as T[]) : []; } catch { return []; } }
export const lireCodes = () => lire<CodeReduc>("hub.codes");
export const ecrireCodes = (l: CodeReduc[]) => kvEcrire("hub.codes", JSON.stringify(l.slice(0, 300)));
export const lireRemises = () => lire<RemiseApp>("hub.remises");
export const ecrireRemises = (l: RemiseApp[]) => kvEcrire("hub.remises", JSON.stringify(l.slice(0, 2000)));
export const nouvelId = () => randomBytes(8).toString("hex");
export const normaliser = (c: unknown) => String(c ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40);
export const moisCourant = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const cle = (mois: string) => { const [a, m] = mois.split("-").map(Number); return a * 12 + (m - 1); };
const versMois = (k: number) => `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`;
const arrondi = (n: number) => Math.round(n * 100) / 100;

/** Rang du mois dans la remise (1 = premier mois), ou null si elle ne s'applique pas ce mois-là */
export function rang(r: Pick<RemiseApp, "debut" | "nbMois">, mois: string) {
  const e = cle(mois) - cle(r.debut);
  if (e < 0 || (r.nbMois != null && e >= r.nbMois)) return null;
  return e + 1;
}

/** Remises d'un client pour un mois, avec leur montant ; la facture ne descend jamais sous 0 */
function detail(remises: RemiseApp[], clientId: string, mois: string, base: number) {
  let reste = base;
  const out: { r: RemiseApp; n: number; montant: number }[] = [];
  for (const r of remises.filter((x) => x.clientId === clientId)) {
    const n = rang(r, mois);
    if (n == null || reste <= 0 || !(r.valeur > 0)) continue;
    const voulu = r.type === "MONTANT" ? r.valeur : (base * Math.min(r.valeur, 100)) / 100;
    const m = arrondi(Math.min(voulu, reste));
    if (m <= 0) continue;
    reste = arrondi(reste - m);
    out.push({ r, n, montant: m });
  }
  return out;
}

/** Lignes de remise d'un client pour un mois (montants négatifs), à ajouter à sa facture */
export function lignesRemises(remises: RemiseApp[], clientId: string, mois: string, base: number): LigneRemise[] {
  return detail(remises, clientId, mois, base).map(({ r, n, montant }) => ({ libelle: `${r.libelle}${r.nbMois != null ? ` (mois ${n}/${r.nbMois})` : ""}`, quantite: 1, prixUnitaire: -montant, total: -montant, remise: true }));
}

/** Code valable ? (actif, non expiré, utilisations restantes) */
export function verifierCode(c: CodeReduc | undefined): string | null {
  if (!c) return "Code inconnu dans cette app.";
  if (!c.actif) return "Ce code n'est plus actif.";
  if (c.finValidite && new Date(c.finValidite) < new Date()) return "Ce code a expiré.";
  if (c.maxUtilisations != null && c.utilisations >= c.maxUtilisations) return "Ce code a atteint son nombre d'utilisations.";
  return null;
}

/**
 * Montants des remises : déjà accordé (du début au mois en cours, sur 24 mois au plus), par mois, et à venir.
 * bases(clientIds, mois) donne le montant facturé avant remise ; futurConnu = false quand la suite dépend de l'activité (recrutements).
 */
export async function chiffrer(remises: RemiseApp[], bases: (clientIds: string[], mois: string[]) => Promise<Record<string, Record<string, number>>>, futurConnu: boolean) {
  const courant = cle(moisCourant());
  const listeMois = new Set<string>([versMois(courant)]);
  for (const r of remises) {
    const d = cle(r.debut), f = r.nbMois != null ? d + r.nbMois - 1 : Infinity;
    for (let k = Math.max(d, courant - 23); k <= Math.min(f, courant); k++) listeMois.add(versMois(k));
  }
  const b = remises.length ? await bases([...new Set(remises.map((r) => r.clientId))], [...listeMois]) : {};
  const montant = (clientId: string, mois: string, id: string) => detail(remises, clientId, mois, b[clientId]?.[mois] ?? 0).find((x) => x.r.id === id)?.montant ?? 0;
  return remises.map((r) => {
    const d = cle(r.debut), f = r.nbMois != null ? d + r.nbMois - 1 : null;
    let accorde = 0;
    for (const m of listeMois) if (cle(m) <= courant && rang(r, m) != null) accorde += montant(r.clientId, m, r.id);
    const enCours = d <= courant && (f == null || f >= courant);
    const baseCourante = b[r.clientId]?.[versMois(courant)] ?? 0;
    const parMois = arrondi(enCours ? montant(r.clientId, versMois(courant), r.id) : r.type === "MONTANT" ? Math.min(r.valeur, baseCourante) : (baseCourante * Math.min(r.valeur, 100)) / 100);
    const moisRestants = f == null ? null : Math.max(0, f - Math.max(courant, d - 1));
    return { id: r.id, client: { id: r.clientId, nom: r.client }, libelle: r.libelle, motif: r.motif, type: r.type, valeur: r.valeur, portee: "TOUT", debut: r.debut, nbMois: r.nbMois,
      accorde: arrondi(accorde), parMois, moisRestants, aVenir: !futurConnu || moisRestants == null ? null : arrondi(parMois * moisRestants), enCours };
  });
}

export function totaux(l: Awaited<ReturnType<typeof chiffrer>>) {
  const parMotif: Record<string, { accorde: number; aVenir: number; sansFinParMois: number; nombre: number }> = {};
  for (const r of l) {
    const t = (parMotif[r.motif] ??= { accorde: 0, aVenir: 0, sansFinParMois: 0, nombre: 0 });
    t.nombre++; t.accorde = arrondi(t.accorde + r.accorde);
    if (r.aVenir != null) t.aVenir = arrondi(t.aVenir + r.aVenir); else if (r.enCours || r.nbMois == null) t.sansFinParMois = arrondi(t.sansFinParMois + r.parMois);
  }
  const s = (k: "accorde" | "aVenir" | "sansFinParMois") => arrondi(Object.values(parMotif).reduce((t, x) => t + x[k], 0));
  return { parMotif, accorde: s("accorde"), aVenir: s("aVenir"), sansFinParMois: s("sansFinParMois") };
}
