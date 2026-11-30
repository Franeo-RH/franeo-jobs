import { cookies } from "next/headers";

/** Bande orange en haut de l'espace client quand un admin FRANEO intervient depuis le portail (connecté à la place du client) */
export default async function BandeauIntervention() {
  const brut = (await cookies()).get("franeo_intervention")?.value;
  if (!brut) return null;
  let admin = "Un admin FRANEO", client = "";
  try { [admin, client = ""] = decodeURIComponent(brut).split("|"); } catch {}
  return (
    <div role="status" style={{ background: "#fff7ed", borderBottom: "2px solid #f97316", color: "#9a3412", padding: "8px 16px", fontSize: 14, fontWeight: 600, textAlign: "center" }}>
      🛟 {admin} intervient dans cet espace{client ? `, connecté comme ${client}` : ""}. Tout ce qui est fait ici l&apos;est au nom du client.
    </div>
  );
}
