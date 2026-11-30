// lib/hub-com.ts — communications du portail FRANEO (kit commun aux apps) : actualités, messages dans l'app, FAQ, maintenance.
// Rangées dans la table de réglages de l'app (clé → JSON) : aucune migration de base à lancer.
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { kvCles, kvEcrire, kvLire, kvSupprimer } from "@/lib/hub-com-app";

export type Maintenance = { active: boolean; message: string | null; debut: string | null; fin: string | null };
export type Actualite = { id: string; titre: string; contenu: string; thematique: string; date: string; majLe?: string };
export type Message = { id: string; titre: string; contenu: string; cible: string; importante: boolean; entrepriseId: string | null; entreprise: string | null; publieLe: string | null; expireLe: string | null; date: string; majLe?: string };
export type QuestionFaq = { id: string; theme: string; question: string; reponse: string; ordre: number };
export type ProfilInfos = { id: string; admin: boolean; cibles: string[]; entrepriseId: string | null; intervention: boolean } | null;

export const THEMATIQUES = ["Général", "Nouveautés", "Actualité RH et sociale", "Conseils"];
const CLES = { maintenance: "hub.maintenance", actualites: "hub.actualites", messages: "hub.messages", faq: "hub.faq" } as const;
const lu = (userId: string, messageId: string) => `hub.lu.${userId}.${messageId}`;

async function lire<T>(cle: string, defaut: T): Promise<T> {
  try { const v = await kvLire(cle); return v ? (JSON.parse(v) as T) : defaut; } catch { return defaut; }
}
const ecrire = (cle: string, v: unknown) => kvEcrire(cle, JSON.stringify(v));

export const nouvelId = () => randomBytes(8).toString("hex");
export const texte = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
export const dateOuNull = (v: unknown) => { if (typeof v !== "string" || !v) return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
export const refus = () => NextResponse.json({ erreur: "Non autorisé" }, { status: 401 });
export const erreur = (m: string, status = 400) => NextResponse.json({ erreur: m }, { status });
export const ok = (extra: Record<string, unknown> = {}) => NextResponse.json({ succes: true, ...extra });

export const lireMaintenance = () => lire<Maintenance>(CLES.maintenance, { active: false, message: null, debut: null, fin: null });
export const ecrireMaintenance = (m: Maintenance) => ecrire(CLES.maintenance, m);
export const lireActualites = () => lire<Actualite[]>(CLES.actualites, []);
export const ecrireActualites = (l: Actualite[]) => ecrire(CLES.actualites, l.slice(0, 200));
export const lireMessages = () => lire<Message[]>(CLES.messages, []);
export const ecrireMessages = (l: Message[]) => ecrire(CLES.messages, l.slice(0, 200));
export const lireFaq = () => lire<QuestionFaq[]>(CLES.faq, []);
export const ecrireFaq = (l: QuestionFaq[]) => ecrire(CLES.faq, l.slice(0, 500));

/** Même règle que Franeo RH : « active » bloque tout de suite ; début/fin programment (annonce avant, blocage pendant) */
export function etatMaintenance(m: Maintenance, maintenant = new Date()) {
  const debut = m.debut ? new Date(m.debut) : null, fin = m.fin ? new Date(m.fin) : null;
  const atteinte = !!debut && debut <= maintenant && (!fin || fin > maintenant);
  return { bloque: m.active || atteinte, annonce: !m.active && !!debut && debut > maintenant, message: m.message, debut: m.debut, fin: m.fin };
}

/** Messages visibles maintenant pour ce profil (destinataires, client visé, dates) */
export function messagesVisibles(l: Message[], p: NonNullable<ProfilInfos>, maintenant = new Date()) {
  const t = maintenant.toISOString();
  return l.filter((m) => (!m.publieLe || m.publieLe <= t) && (!m.expireLe || m.expireLe > t) && (m.cible === "TOUS" || p.cibles.includes(m.cible)) && (!m.entrepriseId || m.entrepriseId === p.entrepriseId));
}
export async function idsLus(userId: string) { return new Set((await kvCles(`hub.lu.${userId}.`)).map((c) => c.slice(`hub.lu.${userId}.`.length))); }
export const marquerLu = (userId: string, messageId: string) => kvEcrire(lu(userId, messageId), new Date().toISOString());
export async function lectures(messageId: string) { return (await kvCles("hub.lu.", `.${messageId}`)).length; }
export const oublierLectures = (messageId: string) => kvSupprimer("hub.lu.", `.${messageId}`);
