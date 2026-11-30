// Passe une adresse e-mail en compte ADMIN dans Franeo Jobs (à lancer sur votre ordinateur, dans le dossier franeo-jobs).
// Usage : node scripts/passer-admin.mjs [email] [ancien-email-admin]
//   par défaut : lucasfranchino.lf@gmail.com, ancien admin lfranchino@franeo-rh.com
// - Si l'adresse est un compte CANDIDAT : le compte candidat est supprimé (et sa fiche candidat de test si elle n'est liée à aucun dossier client).
// - Si l'ancien compte admin existe : il prend la nouvelle adresse (historique et mot de passe conservés). Sinon un compte admin est créé.
// - Affiche à la fin un lien pour choisir le mot de passe (valable 7 jours).
import { readFileSync, existsSync } from "fs";
import { randomBytes } from "crypto";

// Variables : .env, .env.local, .env.production.local (sans dépendance)
for (const f of [".env", ".env.local", ".env.production.local", ".env.development.local"]) {
  if (!existsSync(f)) continue;
  for (const l of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL introuvable. Lancez plutôt :");
  console.error('  DATABASE_URL="postgresql://…(Neon > projet Jobs > Connection string)" node scripts/passer-admin.mjs');
  process.exit(1);
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
const valide = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const email = (process.argv[2] ?? "lucasfranchino.lf@gmail.com").toLowerCase().trim();
const ancienAdmin = (process.argv[3] ?? "lfranchino@franeo-rh.com").toLowerCase().trim();
if (!valide(email)) { console.error(`Adresse invalide : ${email}`); process.exit(1); }
const trouver = (e) => prisma.utilisateur.findFirst({ where: { email: { equals: e, mode: "insensitive" } } });

try {
  let prenom = "Lucas", nom = "Franchino";
  let u = await trouver(email);

  if (u?.role === "CLIENT") {
    console.error(`${email} est le compte d'un contact client : rien n'a été modifié. Changez d'abord l'e-mail de ce contact dans Jobs.`);
    process.exit(1);
  }

  if (u?.role === "CANDIDAT") {
    prenom = u.prenom || prenom; nom = u.nom || nom;
    await prisma.utilisateur.delete({ where: { id: u.id } });
    console.log(`✓ Compte candidat ${email} supprimé.`);
    const fiche = await prisma.candidat.findFirst({ where: { OR: [...(u.candidatId ? [{ id: u.candidatId }] : []), { email: { equals: email, mode: "insensitive" } }] } });
    if (fiche) {
      try {
        await prisma.candidat.delete({ where: { id: fiche.id } });
        console.log(`✓ Fiche candidat ${fiche.prenom} ${fiche.nom} supprimée (candidatures, notes, relances comprises).`);
      } catch {
        await prisma.candidat.update({ where: { id: fiche.id }, data: { email: null } });
        console.log(`• Fiche candidat ${fiche.prenom} ${fiche.nom} conservée (déjà présentée à un client ou facturée) ; son e-mail a été retiré.`);
      }
    }
    u = null;
  }

  if (u?.role === "ADMIN") {
    if (!u.actif) await prisma.utilisateur.update({ where: { id: u.id }, data: { actif: true } });
    console.log(`✓ ${email} est déjà admin${u.actif ? "" : " (réactivé)"}.`);
  } else {
    const ancien = ancienAdmin && ancienAdmin !== email ? await trouver(ancienAdmin) : null;
    if (ancien?.role === "ADMIN") {
      u = await prisma.utilisateur.update({ where: { id: ancien.id }, data: { email, actif: true } });
      console.log(`✓ Compte admin ${ancienAdmin} → ${email} (même mot de passe, même historique).`);
    } else {
      const bcrypt = (await import("bcryptjs")).default;
      u = await prisma.utilisateur.create({ data: { email, prenom, nom, role: "ADMIN", actif: true, motDePasse: await bcrypt.hash(randomBytes(24).toString("hex"), 10) } });
      console.log(`✓ Compte admin ${email} créé.`);
    }
  }

  const token = randomBytes(32).toString("hex");
  await prisma.tokenReset.create({ data: { token, utilisateurId: u.id, expireAt: new Date(Date.now() + 7 * 86400000) } });
  const site = process.env.APP_URL && !/localhost|127\.0\.0\.1/.test(process.env.APP_URL) ? process.env.APP_URL.replace(/\/$/, "") : "https://jobs.franeo-rh.com";
  console.log(`\nMot de passe (si besoin d'une connexion directe à Jobs) : ${site}/reinitialiser-mot-de-passe?token=${token}`);
  const admins = await prisma.utilisateur.findMany({ where: { role: "ADMIN" }, select: { email: true, actif: true } });
  console.log(`Admins de Jobs : ${admins.map((a) => `${a.email}${a.actif ? "" : " (désactivé)"}`).join(", ")}`);
} catch (e) {
  console.error("Erreur :", e?.message ?? e);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
