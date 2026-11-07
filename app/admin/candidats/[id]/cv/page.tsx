import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { EnTete } from "@/components/Coquille";

export const dynamic = "force-dynamic";

/** Consultation du CV dans l'application (PDF affiché directement, Word en téléchargement) */
export default async function VoirCv({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await prisma.candidat.findUnique({ where: { id }, select: { id: true, prenom: true, nom: true, cvNom: true, cvType: true } });
  if (!c) notFound();
  const pdf = c.cvType === "application/pdf";
  return (
    <>
      <EnTete titre={`CV de ${c.prenom} ${c.nom}`} sous={c.cvNom ?? "Aucun CV"}>
        <Link href={`/admin/candidats/${c.id}`} className="bg-gray-100 text-gray-800 px-5 py-2 rounded-lg font-semibold hover:bg-gray-200">← Fiche</Link>
        {c.cvNom && <a href={`/api/candidats/${c.id}/cv`} className="bg-gray-100 text-gray-800 px-5 py-2 rounded-lg font-semibold hover:bg-gray-200">📥 Télécharger</a>}
        <a href={`/api/candidats/${c.id}/dossier-anonyme?voir=1`} target="_blank" rel="noopener noreferrer" className="bg-violet-600 text-white px-5 py-2 rounded-lg font-semibold hover:bg-violet-700">🕶️ Version anonymisée</a>
      </EnTete>
      <div className="bg-white rounded-xl shadow p-4">
        {!c.cvNom ? <p className="text-gray-500 p-4">Ce candidat n&apos;a pas encore déposé de CV.</p>
          : pdf ? <iframe src={`/api/candidats/${c.id}/cv?voir=1`} title={`CV de ${c.prenom} ${c.nom}`} style={{ width: "100%", height: "80vh", border: 0 }} />
          : <p className="text-gray-600 p-4">Ce CV est au format Word : le navigateur ne peut pas l&apos;afficher. Utilisez « Télécharger » pour l&apos;ouvrir.</p>}
      </div>
    </>
  );
}
