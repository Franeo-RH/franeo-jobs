// lib/hub.ts — raccordement de Franeo Jobs au portail admin FRANEO (même fonctionnement que les autres apps) :
// le portail appelle les routes /api/hub/* avec « Authorization: Bearer <HUB_SECRET> » (32 caractères minimum,
// identique à APP_JOBS_SECRET dans le portail).
import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const secret = () => process.env.HUB_SECRET || "";
export const hubActif = () => secret().length >= 32;
const egal = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/** En-tête « Authorization: Bearer <HUB_SECRET> » envoyé par le portail */
export function appelDuPortail(authorization: string | null): boolean {
  if (!hubActif() || !authorization?.startsWith("Bearer ")) return false;
  return egal(authorization.slice(7), secret());
}
export const refus = () => NextResponse.json({ erreur: "Non autorisé" }, { status: 401 });
export const erreur = (m: string, status = 400) => NextResponse.json({ erreur: m }, { status });
export const ok = (message?: string, extra: Record<string, unknown> = {}) => NextResponse.json({ succes: true, ...(message ? { message } : {}), ...extra });

const utilises = new Map<string, number>(); // jetons déjà utilisés (ils expirent en 60 s)
export type JetonSso = { email: string; nom?: string; app: string; exp: number; n: string; client?: string; integre?: boolean; retour?: string };

/** Jeton signé par le portail (HMAC « sso:<corps> » avec HUB_SECRET), valable 60 s, utilisable une seule fois */
export function lireJetonSso(jeton: string | null): JetonSso | null {
  if (!hubActif() || !jeton || jeton.length > 1500) return null;
  const [corps, sig] = jeton.split(".");
  if (!corps || !sig) return null;
  if (!egal(sig, crypto.createHmac("sha256", secret()).update(`sso:${corps}`).digest("base64url"))) return null;
  let p: JetonSso;
  try { p = JSON.parse(Buffer.from(corps, "base64url").toString()); } catch { return null; }
  if (p.app !== "jobs" || typeof p.email !== "string" || typeof p.n !== "string" || !(p.exp * 1000 > Date.now())) return null;
  const maintenant = Date.now();
  for (const [k, t] of utilises) if (t < maintenant) utilises.delete(k);
  if (utilises.has(p.n)) return null;
  utilises.set(p.n, p.exp * 1000);
  return p;
}
/** Chemin de retour interne uniquement */
export const retourSur = (r: string | undefined, defaut: string) => (r && /^\/(?!\/)[\w\-/?=&%.]*$/.test(r) ? r : defaut);

/** Compte ADMIN de Jobs au nom duquel le portail agit : celui de l'admin connecté au portail, sinon le premier admin actif */
export async function adminJobs(email?: string | null) {
  const parEmail = email ? await prisma.utilisateur.findFirst({ where: { email: { equals: email, mode: "insensitive" }, role: "ADMIN", actif: true } }) : null;
  return parEmail ?? prisma.utilisateur.findFirst({ where: { role: "ADMIN", actif: true }, orderBy: { createdAt: "asc" } });
}
export const nomAdmin = (s: { prenom: string; nom: string }) => `${s.prenom} ${s.nom}`.trim();

/** Appel d'une route existante de l'app (exports, CV) avec une session admin (même serveur) */
export async function appelInterne(origine: string, email: string | null, chemin: string) {
  const a = await adminJobs(email);
  if (!a) return null;
  return fetch(`${origine}${chemin}`, { headers: { Cookie: `userId=${a.id}` }, cache: "no-store", signal: AbortSignal.timeout(50000) }).catch(() => null);
}
