import { NextRequest, NextResponse } from "next/server";
import { appelDuPortail } from "@/lib/hub";
import { basesMensuelles, FUTUR_CONNU, nomEntreprise } from "@/lib/hub-com-app";
import { chiffrer, ecrireCodes, ecrireRemises, lireCodes, lireRemises, moisCourant, normaliser, nouvelId, totaux, verifierCode, type CodeReduc, type RemiseApp } from "@/lib/hub-remises";

export const dynamic = "force-dynamic";
const KO = (m: string, status = 400) => NextResponse.json({ erreur: m }, { status });
const OK = (message: string) => NextResponse.json({ succes: true, message });
const nombre = (v: unknown) => { const n = Number(String(v ?? "").replace(",", ".").trim()); return Number.isFinite(n) ? n : NaN; };
const entierOuNull = (v: unknown) => (String(v ?? "").trim() ? Math.round(nombre(v)) : null);

/** GET (portail) ?vue=codes|remises|parrainages : codes de réduction, remises chiffrées (déjà accordé, à venir) */
export async function GET(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return KO("Non autorisé", 401);
  const vue = request.nextUrl.searchParams.get("vue") ?? "codes";
  if (vue === "codes") return NextResponse.json({ codes: await lireCodes() });
  if (vue === "remises") { const l = await chiffrer(await lireRemises(), basesMensuelles, FUTUR_CONNU); return NextResponse.json({ remises: l, totaux: totaux(l) }); }
  if (vue === "parrainages") return NextResponse.json({ parrainages: [], remises: [], totaux: totaux([]) }); // pas de parrainage dans cette app
  return KO("Vue inconnue");
}

/**
 * POST (portail) : code.creer { code, type, valeur, nbMois, finValidite, maxUtilisations, note } · code.actif { id, actif } · code.supprimer { id }
 * · code.appliquer { clientId, code } · remise.creer { clientId, type, valeur, debut, nbMois, libelle } · remise.supprimer { id }
 */
export async function POST(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return KO("Non autorisé", 401);
  const b = await request.json().catch(() => ({}));
  const auteur = typeof b.auteur === "string" && b.auteur ? `${b.auteur.slice(0, 80)} (portail)` : "Portail FRANEO";
  const codes = await lireCodes();
  switch (b.action) {
    case "code.creer": {
      const code = normaliser(b.code), valeur = nombre(b.valeur), nbMois = entierOuNull(b.nbMois), max = entierOuNull(b.maxUtilisations);
      if (!/^[A-Z0-9_-]{3,40}$/.test(code)) return KO("Code : 3 à 40 lettres, chiffres, - ou _.");
      if (codes.some((c) => c.code === code)) return KO("Ce code existe déjà dans cette app.", 409);
      if (!(valeur > 0) || (b.type !== "MONTANT" && valeur > 100)) return KO("Valeur : pourcentage de 1 à 100, ou montant en € par mois.");
      if (nbMois != null && !(nbMois >= 1 && nbMois <= 120)) return KO("Durée : 1 à 120 mois, ou vide pour sans fin.");
      const fin = typeof b.finValidite === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.finValidite) ? new Date(`${b.finValidite}T23:59:59`).toISOString() : null;
      const c: CodeReduc = { id: nouvelId(), code, type: b.type === "MONTANT" ? "MONTANT" : "POURCENT", valeur, nbMois, finValidite: fin, maxUtilisations: max && max > 0 ? max : null, utilisations: 0, actif: true, note: typeof b.note === "string" ? b.note.trim().slice(0, 200) || null : null, createdAt: new Date().toISOString() };
      await ecrireCodes([c, ...codes]);
      return OK(`✓ Code ${code} créé`);
    }
    case "code.actif": {
      if (!codes.some((c) => c.id === b.id)) return KO("Code introuvable", 404);
      await ecrireCodes(codes.map((c) => (c.id === b.id ? { ...c, actif: !!b.actif } : c)));
      return OK(b.actif ? "✓ Code activé" : "Code désactivé");
    }
    case "code.supprimer": {
      await ecrireCodes(codes.filter((c) => c.id !== b.id));
      return OK("Code supprimé (les remises déjà accordées restent)");
    }
    case "code.appliquer": {
      const c = codes.find((x) => x.code === normaliser(b.code));
      const refus = verifierCode(c);
      if (refus || !c) return KO(refus ?? "Code inconnu");
      const clientId = String(b.clientId ?? "");
      const client = await nomEntreprise(clientId);
      if (!client) return KO("Client introuvable dans cette app", 404);
      const remises = await lireRemises();
      const libelle = `Code promo ${c.code}`;
      if (remises.some((r) => r.clientId === clientId && r.libelle === libelle)) return KO("Ce code est déjà appliqué à ce client.", 409);
      const r: RemiseApp = { id: nouvelId(), clientId, client, libelle, motif: "CODE_PROMO", type: c.type, valeur: c.valeur, debut: moisCourant(), nbMois: c.nbMois, creePar: auteur, createdAt: new Date().toISOString() };
      await ecrireRemises([...remises, r]);
      await ecrireCodes(codes.map((x) => (x.id === c.id ? { ...x, utilisations: x.utilisations + 1 } : x)));
      return OK(`✓ ${libelle} appliqué à ${client}`);
    }
    case "remise.creer": {
      const clientId = String(b.clientId ?? "");
      const client = await nomEntreprise(clientId);
      const valeur = nombre(b.valeur), nbMois = entierOuNull(b.nbMois);
      if (!client) return KO("Client introuvable dans cette app", 404);
      if (!(valeur > 0) || (b.type !== "MONTANT" && valeur > 100)) return KO("Valeur : pourcentage de 1 à 100, ou montant en € par mois.");
      if (!/^\d{4}-\d{2}$/.test(String(b.debut ?? ""))) return KO("Mois de début invalide.");
      if (nbMois != null && !(nbMois >= 1 && nbMois <= 120)) return KO("Durée : 1 à 120 mois, ou vide pour sans fin.");
      const r: RemiseApp = { id: nouvelId(), clientId, client, libelle: typeof b.libelle === "string" && b.libelle.trim() ? b.libelle.trim().slice(0, 120) : "Geste commercial", motif: "COMMERCIALE", type: b.type === "MONTANT" ? "MONTANT" : "POURCENT", valeur, debut: String(b.debut), nbMois, creePar: auteur, createdAt: new Date().toISOString() };
      await ecrireRemises([...(await lireRemises()), r]);
      return OK(`✓ Remise ajoutée pour ${client}`);
    }
    case "remise.supprimer": {
      await ecrireRemises((await lireRemises()).filter((r) => r.id !== b.id));
      return OK("Remise supprimée");
    }
  }
  return KO("Action inconnue");
}
