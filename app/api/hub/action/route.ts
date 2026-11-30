import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appelDuPortail, erreur, refus } from "@/lib/hub";

export const dynamic = "force-dynamic";
const t = (v: unknown, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** POST (portail) { action: "client.creer", params } : nouveau client créé depuis la fiche commune du portail */
export async function POST(request: NextRequest) {
  if (!appelDuPortail(request.headers.get("authorization"))) return refus();
  const b = await request.json().catch(() => ({}));
  if (b.action !== "client.creer") return erreur("Action inconnue");
  const p = (b.params ?? {}) as Record<string, unknown>;
  const nom = t(p.nom, 160);
  if (!nom) return erreur("Le nom de l'entreprise est obligatoire.");
  const contact = [t(p.prenomContact, 60), t(p.nomContact, 60)].filter(Boolean).join(" ");
  const e = await prisma.entreprise.create({ data: {
    nom, siret: t(p.siret, 20) || null, email: (t(p.emailContact) || t(p.email)).toLowerCase() || null, telephone: t(p.telephone, 30) || null,
    rue: t(p.rue) || null, codePostal: t(p.codePostal, 10) || null, ville: t(p.ville, 80) || null, contactNom: contact || null,
  } });
  return NextResponse.json({ succes: true, id: e.id, lien: `/admin/clients/${e.id}`, message: "Client créé : donnez un accès à son contact depuis la fiche" });
}
