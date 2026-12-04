"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";

/**
 * Rubriques de l'onglet ouvert : à gauche sur ordinateur, menu déroulant sur téléphone.
 * Même structure dans toutes les apps FRANEO (kit franeo-ui.css) ; seule la couleur change.
 * `href` peut porter une requête (?filtre=retard) : le lien est actif quand chemin ET requête correspondent.
 */
export type Rubrique = { href: string; label: string; groupe?: string; badge?: number; aussi?: string[]; etiquette?: string; garderParam?: boolean };
export type Section = { titre: string; prefixes: string[]; items: Rubrique[] };

function estActif(it: Rubrique, chemin: string, requete: URLSearchParams, items: Rubrique[]) {
  const [base, q] = it.href.split("?");
  const correspond = (h: string) => chemin === h || chemin.startsWith(h + "/");
  if ((it.aussi ?? []).some(correspond)) return true;
  if (q) {
    if (chemin !== base) return false;
    return [...new URLSearchParams(q)].every(([k, v]) => requete.get(k) === v);
  }
  if (!correspond(base)) return false;
  // Sans requête : actif seulement si aucun lien plus précis (même chemin + requête, ou sous-chemin) ne l'est
  const plusPrecis = items.some((x) => x !== it && x.href !== it.href && (() => {
    const [b, qq] = x.href.split("?");
    if (qq) return chemin === b && [...new URLSearchParams(qq)].every(([k, v]) => requete.get(k) === v);
    return b.length > base.length && correspond(b);
  })());
  return !plusPrecis;
}

export default function Rubriques({ sections, param }: { sections: Section[]; param?: string }) {
  const chemin = usePathname();
  const requete = useSearchParams();
  const [ouvert, setOuvert] = useState(false);
  // Section de l'onglet ouvert : celle dont l'adresse correspond le plus précisément
  const longueur = (x: Section) => Math.max(-1, ...x.prefixes.filter((p) => chemin === p || chemin.startsWith(p + "/")).map((p) => p.length));
  const s = sections.filter((x) => longueur(x) >= 0).sort((a, b) => longueur(b) - longueur(a))[0];
  if (!s) return null;
  // Aucun lien ne correspond exactement (ex. page ouverte sans ?tab=) : le premier lien de la page est allumé
  const actif = s.items.find((it) => estActif(it, chemin, requete, s.items)) ?? s.items.find((it) => it.href.split("?")[0] === chemin);
  const valeurParam = param ? requete.get(param) : null;
  const adresse = (it: Rubrique) => (it.garderParam && param && valeurParam ? `${it.href}${it.href.includes("?") ? "&" : "?"}${param}=${encodeURIComponent(valeurParam)}` : it.href);
  const blocs: { groupe?: string; items: Rubrique[] }[] = [];
  for (const it of s.items) {
    const dernier = blocs.at(-1);
    if (dernier && dernier.groupe === it.groupe) dernier.items.push(it);
    else blocs.push({ groupe: it.groupe, items: [it] });
  }
  const total = s.items.reduce((t, it) => t + (it.badge ?? 0), 0);
  const lien = (it: Rubrique, classe: string) => {
    const [icone, ...reste] = it.label.split(" ");
    const aIcone = reste.length > 0 && !/^[\p{L}\d]/u.test(icone);
    return (
      <Link key={it.href} href={adresse(it)} onClick={() => setOuvert(false)} className={`${classe}${actif === it ? " fr-actif" : ""}`} aria-current={actif === it ? "page" : undefined}>
        {aIcone && <span className="fr-side-icone" aria-hidden="true">{icone}</span>}
        <span className="fr-side-texte">{aIcone ? reste.join(" ") : it.label}</span>
        {it.etiquette && <span className="fr-side-etiquette">{it.etiquette}</span>}
        {(it.badge ?? 0) > 0 && <span className="fr-side-badge">{it.badge}</span>}
      </Link>
    );
  };

  return (
    <>
      {/* Ordinateur : barre latérale */}
      <aside className="fr-sidebar" aria-label={s.titre}>
        <p className="fr-side-titre">{s.titre}</p>
        {blocs.map((b, i) => (
          <div key={b.groupe ?? `bloc-${i}`} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {b.groupe && <p className="fr-side-titre" style={{ marginTop: 14 }}>{b.groupe}</p>}
            {b.items.map((it) => lien(it, "fr-side-lien"))}
          </div>
        ))}
      </aside>

      {/* Téléphone : menu déroulant */}
      <div className={`fr-deroulant${ouvert ? " ouvert" : ""}`}>
        <button type="button" className="fr-deroulant-bouton" aria-expanded={ouvert} aria-haspopup="true" onClick={() => setOuvert((o) => !o)}>
          <span style={{ minWidth: 0, textAlign: "left" }}>
            <span className="fr-deroulant-petit">{s.titre}</span>
            <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{actif?.label ?? "Choisir une rubrique"}</span>
          </span>
          {total > 0 && !ouvert && <span className="fr-side-badge">{total}</span>}
          <span className="fr-deroulant-fleche" aria-hidden="true">▾</span>
        </button>
        {ouvert && (
          <>
            <div className="fr-deroulant-fond" onClick={() => setOuvert(false)} aria-hidden="true" />
            <nav className="fr-deroulant-panneau" aria-label={s.titre}>
              {blocs.map((b, i) => (
                <div key={b.groupe ?? `bloc-${i}`}>
                  {b.groupe && <p className="fr-deroulant-groupe">{b.groupe}</p>}
                  {b.items.map((it) => lien(it, "fr-deroulant-lien"))}
                </div>
              ))}
            </nav>
          </>
        )}
      </div>
    </>
  );
}
