import Image from "next/image";
import { APPS_FRANEO } from "@/lib/apps-franeo";

/** Liens rapides vers toutes les applications Franeo, chacune dans sa couleur (même rendu que Franeo RH) */
export default function AppsFraneo({ compact = false, actuelle = "JOBS" }: { compact?: boolean; actuelle?: string }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${compact ? 160 : 210}px, 1fr))`, gap: "10px" }}>
      {APPS_FRANEO.map((a) => {
        const ici = a.code === actuelle;
        return (
          <a
            key={a.code}
            href={ici ? "#" : a.url}
            target={ici ? undefined : "_blank"}
            rel="noopener noreferrer"
            aria-current={ici ? "page" : undefined}
            style={{ display: "flex", alignItems: "center", gap: "10px", background: ici ? a.fond : "#ffffff", border: `2px solid ${a.couleur}`, borderRadius: "14px", padding: compact ? "8px 10px" : "12px", textDecoration: "none", color: "#111827" }}
          >
            <span style={{ width: compact ? 34 : 44, height: compact ? 34 : 44, flexShrink: 0, borderRadius: "10px", background: a.fond, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Image src={a.logo} alt="" width={compact ? 26 : 34} height={compact ? 26 : 34} style={{ objectFit: "contain" }} />
            </span>
            <span style={{ minWidth: 0 }}>
              <span style={{ display: "block", fontWeight: 800, fontSize: compact ? "13px" : "15px", color: a.couleur }}>{a.nom}{ici ? " · ici" : " ↗"}</span>
              {!compact && <span style={{ display: "block", fontSize: "12px", color: "#6b7280" }}>{a.description}</span>}
            </span>
          </a>
        );
      })}
    </div>
  );
}
