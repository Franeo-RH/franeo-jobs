"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

// Ce que FRANEO publie depuis son portail : maintenance (annonce puis blocage), messages à lire, actualités et FAQ.
type Infos = {
  maintenance: { bloque: boolean; annonce: boolean; message: string | null; debut: string | null; fin: string | null };
  admin: boolean;
  connecte: boolean;
  messages: { id: string; titre: string; contenu: string; importante: boolean; date: string }[];
  actualites: { id: string; titre: string; contenu: string; thematique: string; date: string }[];
  faq: { id: string; theme: string; question: string; reponse: string }[];
};

const quand = (d: string | null) => (d ? new Date(d).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full", timeStyle: "short" }) : "");
const jour = (d: string) => new Date(d).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric" });
const ORANGE = "#f97316";
const carte: React.CSSProperties = { background: "#fff", color: "#111827", borderRadius: 16, boxShadow: "0 18px 50px rgba(15,23,42,.18)", border: "1px solid #e5e7eb", fontFamily: "inherit" };
const bouton: React.CSSProperties = { background: ORANGE, color: "#fff", border: "none", borderRadius: 999, padding: "8px 16px", fontWeight: 700, cursor: "pointer", fontSize: 14 };
const discret: React.CSSProperties = { background: "transparent", color: "#6b7280", border: "none", cursor: "pointer", fontSize: 18, lineHeight: 1 };

/**
 * À placer une fois dans le layout racine. « libres » : débuts d'adresse où rien n'est affiché
 * (pages admin, connexion) ; l'équipe FRANEO garde toujours l'accès pendant une maintenance.
 */
export default function InfosFraneo({ libres = [] }: { libres?: string[] }) {
  const chemin = usePathname() ?? "/";
  const [infos, setInfos] = useState<Infos | null>(null);
  const [vus, setVus] = useState<string[]>([]);
  const [panneau, setPanneau] = useState<null | "actualites" | "faq">(null);
  const [annonceFermee, setAnnonceFermee] = useState(false);
  const libre = libres.some((p) => chemin === p || chemin.startsWith(p.endsWith("/") ? p : p + "/")) || chemin.startsWith("/api");

  const charger = useCallback(() => {
    fetch("/api/infos", { cache: "no-store", credentials: "same-origin" }).then((r) => (r.ok && r.headers.get("content-type")?.includes("json") ? r.json() : null)).then((d) => d && setInfos(d)).catch(() => {});
  }, []);
  useEffect(() => { charger(); const t = setInterval(charger, 5 * 60_000); return () => clearInterval(t); }, [charger]);
  useEffect(() => { try { setAnnonceFermee(sessionStorage.getItem("franeo-annonce") === (infos?.maintenance.debut ?? "")); } catch {} }, [infos?.maintenance.debut]);

  if (!infos || libre || infos.admin) return null;
  const m = infos.maintenance;

  if (m.bloque) {
    return (
      <div role="alertdialog" aria-live="assertive" style={{ position: "fixed", inset: 0, zIndex: 2147483000, background: "linear-gradient(160deg,#fff7ed,#fff)", display: "grid", placeItems: "center", padding: 24 }}>
        <div style={{ ...carte, maxWidth: 460, padding: 32, textAlign: "center" }}>
          <div style={{ fontSize: 44 }}>🛠️</div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: "12px 0 8px" }}>Maintenance en cours</h1>
          <p style={{ color: "#4b5563", margin: 0 }}>{m.message || "Nous améliorons l'application. Merci de votre patience."}</p>
          {m.fin && <p style={{ color: "#4b5563", marginTop: 10 }}>Retour prévu : <b>{quand(m.fin)}</b></p>}
          <button type="button" style={{ ...bouton, marginTop: 20 }} onClick={() => location.reload()}>Réessayer</button>
        </div>
      </div>
    );
  }

  const lire = (id: string) => { setVus((v) => [...v, id]); fetch("/api/infos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lu: id }) }).catch(() => {}); };
  const restants = infos.messages.filter((x) => !vus.includes(x.id));
  const important = restants.find((x) => x.importante);
  const simples = restants.filter((x) => !x.importante).slice(0, 3);
  const aide = infos.connecte && (infos.actualites.length > 0 || infos.faq.length > 0);
  const themes = [...new Set(infos.faq.map((q) => q.theme))];

  return (
    <>
      {m.annonce && !annonceFermee && (
        <div role="status" style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 2147482000, background: "#fff7ed", borderBottom: "1px solid #fed7aa", color: "#9a3412", padding: "8px 44px 8px 16px", fontSize: 14, textAlign: "center" }}>
          🛠️ Maintenance prévue le <b>{quand(m.debut)}</b>{m.fin ? <> jusqu&apos;au {quand(m.fin)}</> : null}.{m.message ? ` ${m.message}` : ""}
          <button type="button" aria-label="Fermer" style={{ ...discret, position: "absolute", right: 12, top: 6, color: "#9a3412" }} onClick={() => { setAnnonceFermee(true); try { sessionStorage.setItem("franeo-annonce", m.debut ?? ""); } catch {} }}>×</button>
        </div>
      )}

      {important && (
        <div role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, zIndex: 2147481000, background: "rgba(15,23,42,.45)", display: "grid", placeItems: "center", padding: 20 }}>
          <div style={{ ...carte, maxWidth: 520, width: "100%", padding: 24, maxHeight: "85vh", overflow: "auto" }}>
            <p style={{ color: ORANGE, fontWeight: 800, fontSize: 12, textTransform: "uppercase", letterSpacing: ".06em", margin: 0 }}>Message important de FRANEO</p>
            <h2 style={{ fontSize: 20, fontWeight: 800, margin: "6px 0 10px" }}>{important.titre}</h2>
            <p style={{ whiteSpace: "pre-wrap", color: "#374151", margin: 0 }}>{important.contenu}</p>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}><button type="button" style={bouton} onClick={() => lire(important.id)}>J&apos;ai lu</button></div>
          </div>
        </div>
      )}

      {simples.length > 0 && (
        <div style={{ position: "fixed", left: 16, bottom: aide ? 84 : 16, zIndex: 2147480000, display: "grid", gap: 10, width: "min(360px, calc(100vw - 32px))" }}>
          {simples.map((x) => (
            <div key={x.id} role="status" style={{ ...carte, padding: "14px 16px", borderLeft: `4px solid ${ORANGE}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <b style={{ fontSize: 15 }}>{x.titre}</b>
                <button type="button" aria-label="J'ai lu" title="J'ai lu" style={discret} onClick={() => lire(x.id)}>×</button>
              </div>
              <p style={{ whiteSpace: "pre-wrap", color: "#4b5563", fontSize: 14, margin: "6px 0 0", maxHeight: 160, overflow: "auto" }}>{x.contenu}</p>
            </div>
          ))}
        </div>
      )}

      {aide && (
        <>
          <button type="button" onClick={() => setPanneau(panneau ? null : infos.actualites.length ? "actualites" : "faq")} aria-label="Actualités et questions fréquentes" title="Actualités et questions fréquentes"
            style={{ position: "fixed", left: 16, bottom: 16, zIndex: 2147480000, width: 52, height: 52, borderRadius: 999, border: "none", background: "#111827", color: "#fff", fontSize: 22, cursor: "pointer", boxShadow: "0 10px 30px rgba(15,23,42,.3)" }}>
            {panneau ? "×" : "📰"}
          </button>
          {panneau && (
            <div style={{ ...carte, position: "fixed", left: 16, bottom: 80, zIndex: 2147480001, width: "min(400px, calc(100vw - 32px))", maxHeight: "min(70vh, 600px)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
              <div style={{ display: "flex", gap: 6, padding: 10, borderBottom: "1px solid #f3f4f6" }}>
                {infos.actualites.length > 0 && <button type="button" onClick={() => setPanneau("actualites")} style={{ ...bouton, padding: "6px 14px", background: panneau === "actualites" ? ORANGE : "#f3f4f6", color: panneau === "actualites" ? "#fff" : "#374151" }}>📰 Actualités</button>}
                {infos.faq.length > 0 && <button type="button" onClick={() => setPanneau("faq")} style={{ ...bouton, padding: "6px 14px", background: panneau === "faq" ? ORANGE : "#f3f4f6", color: panneau === "faq" ? "#fff" : "#374151" }}>❓ Questions fréquentes</button>}
              </div>
              <div style={{ overflow: "auto", padding: "6px 14px 14px" }}>
                {panneau === "actualites" && infos.actualites.map((a) => (
                  <details key={a.id} style={{ borderBottom: "1px solid #f3f4f6", padding: "10px 0" }}>
                    <summary style={{ cursor: "pointer", listStyle: "none" }}>
                      <span style={{ fontSize: 12, color: "#6b7280" }}>{jour(a.date)} · {a.thematique}</span><br /><b style={{ fontSize: 15 }}>{a.titre}</b>
                    </summary>
                    <p style={{ whiteSpace: "pre-wrap", color: "#374151", fontSize: 14, margin: "8px 0 0" }}>{a.contenu}</p>
                  </details>
                ))}
                {panneau === "faq" && themes.map((t) => (
                  <div key={t} style={{ marginTop: 10 }}>
                    <p style={{ fontSize: 12, fontWeight: 800, color: ORANGE, textTransform: "uppercase", letterSpacing: ".05em", margin: "4px 0" }}>{t}</p>
                    {infos.faq.filter((q) => q.theme === t).map((q) => (
                      <details key={q.id} style={{ borderBottom: "1px solid #f3f4f6", padding: "8px 0" }}>
                        <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 14 }}>{q.question}</summary>
                        <p style={{ whiteSpace: "pre-wrap", color: "#374151", fontSize: 14, margin: "6px 0 0" }}>{q.reponse}</p>
                      </details>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
