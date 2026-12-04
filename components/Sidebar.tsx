"use client";

import Rubriques from "@/components/Rubriques";
import { SECTIONS_ADMIN } from "@/lib/rubriques";

export type Role = "ADMIN" | "CLIENT" | "CANDIDAT" | "PUBLIC";

/**
 * Rubriques de l'onglet ouvert (même rendu que Franeo RH) :
 * à gauche sur ordinateur, menu déroulant sur téléphone.
 * Pages publiques, espace candidat et espace client : tout est dans la barre du haut.
 */
export default function Sidebar({ role }: { role: Role }) {
  if (role !== "ADMIN") return null;
  return <Rubriques sections={SECTIONS_ADMIN} />;
}
