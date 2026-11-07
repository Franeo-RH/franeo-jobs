import { Carte, EnTete, champ } from "@/components/Coquille";
import Alerte from "@/components/Alerte";
import BoutonAction from "@/components/BoutonAction";
import EditeurQuestionsPerso from "@/components/EditeurQuestionsPerso";
import { creerBesoinClient } from "@/lib/actions/client";
import { CATEGORIES, CONTRATS } from "@/lib/constantes";

export const dynamic = "force-dynamic";

export default async function NouveauBesoin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const L = "block text-sm font-semibold mb-1";
  return (
    <>
      <EnTete titre="Nouveau recrutement" sous="Décrivez votre besoin : FRANEO RH s'en sert pour rédiger et publier l'offre d'emploi, puis vous présente les meilleurs candidats." />
      <Alerte erreur={sp.erreur} />
      <Carte>
        <form action={creerBesoinClient} className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          <div><label className={L}>Intitulé du poste *</label><input name="poste" className={champ} required placeholder="Ex. Assistant(e) comptable" /></div>
          <div><label className={L}>Lieu de travail *</label><input name="lieu" className={champ} required placeholder="Ex. Nancy" /></div>
          <div><label className={L}>Métier</label><select name="categorie" className={champ}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label className={L}>Contrat</label><select name="contrat" className={champ}>{CONTRATS.map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label className={L}>Nombre de postes</label><input name="nbPostes" defaultValue="1" inputMode="numeric" className={champ} /></div>
          <div><label className={L}>Salaire mini (€ brut / an)</label><input name="salaireMin" inputMode="numeric" className={champ} /></div>
          <div><label className={L}>Salaire maxi (€ brut / an)</label><input name="salaireMax" inputMode="numeric" className={champ} /></div>
          <div style={{ gridColumn: "1 / -1" }}><label className={L}>Présentation du poste et de l&apos;entreprise *</label><textarea name="description" rows={4} className={champ} required /></div>
          <div style={{ gridColumn: "1 / -1" }}><label className={L}>Missions principales (une par ligne)</label><textarea name="taches" rows={4} className={champ} /></div>
          <div style={{ gridColumn: "1 / -1" }}><label className={L}>Profil recherché (une qualité par ligne)</label><textarea name="profilRecherche" rows={3} className={champ} /></div>
          <div style={{ gridColumn: "1 / -1" }}><label className={L}>Compétences indispensables (séparées par des virgules)</label><input name="competences" className={champ} /></div>
          <div style={{ gridColumn: "1 / -1" }}><label className={L}>Avantages (tickets restaurant, mutuelle, télétravail…)</label><textarea name="avantages" rows={2} className={champ} /></div>
          <div style={{ gridColumn: "1 / -1" }}>
            <p className={L}>Questions à poser aux candidats (facultatif)</p>
            <EditeurQuestionsPerso />
          </div>
          <div><BoutonAction>Envoyer mon besoin à FRANEO RH</BoutonAction></div>
        </form>
      </Carte>
    </>
  );
}
