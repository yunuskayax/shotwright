import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Bug, Code2, ExternalLink, Globe, Scale } from "lucide-react";
import { api } from "../lib/api";
import { useT } from "../lib/i18n";
import { checkForUpdate, installUpdate, useUpdate } from "../lib/updater";

const REPO = "https://github.com/yunuskayax/shotwright";

const LINKS = [
  { key: "about.website", url: "https://shotwright.dev", icon: Globe, label: "shotwright.dev" },
  { key: "about.source", url: REPO, icon: Code2, label: "github.com/yunuskayax/shotwright" },
  { key: "about.issues", url: `${REPO}/issues`, icon: Bug, label: "GitHub Issues" },
  { key: "about.license", url: `${REPO}/blob/main/LICENSE`, icon: Scale, label: "MIT" },
] as const;

const CREDITS = ["Tauri", "Rust", "React", "TypeScript", "Konva", "xcap", "Lucide icons", "Vite"];

export default function About() {
  const t = useT();
  const update = useUpdate();
  const [version, setVersion] = useState("");

  useEffect(() => {
    api.version().then(setVersion).catch(() => {});
  }, []);

  return (
    <div className="page">
      <div className="about-head">
        <span className="brand-mark about-logo" aria-hidden="true" />
        <div>
          <h1>Shotwright</h1>
          <p>{t("about.tagline")}</p>
          <p>{version && t("common.version", { v: version })}</p>
        </div>
      </div>

      <section className="group">
        <h2>{t("set.updates")}</h2>
        <div className="rows">
          <div className="row">
            <span className="row-hint">
              {update.kind === "none" && t("update.upToDate")}
              {update.kind === "available" && t("update.available", { v: update.version })}
              {update.kind === "downloading" && t("update.downloading", { p: update.percent })}
              {update.kind === "installing" && t("update.installing")}
              {update.kind === "error" && t("update.failed", { e: update.message })}
            </span>
            {update.kind === "available" ? (
              <button className="btn primary" onClick={installUpdate}>
                {t("update.install")}
              </button>
            ) : (
              <button
                className="btn"
                onClick={() => checkForUpdate()}
                disabled={["checking", "downloading", "installing"].includes(update.kind)}
              >
                {update.kind === "checking" ? t("update.checking") : t("update.check")}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="group">
        <div className="rows">
          {LINKS.map((l) => (
            <button key={l.key} className="row link-row" onClick={() => openUrl(l.url)}>
              <span className="row-text">
                <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <l.icon size={16} /> {t(l.key)}
                </span>
              </span>
              <span className="row-hint" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {l.label} <ExternalLink size={13} />
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="group">
        <h2>{t("about.builtWith")}</h2>
        <div className="rows">
          <div className="credits">
            {CREDITS.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
        </div>
      </section>

      <p className="row-hint">
        {t("about.by")} · {t("about.licenseText")}
      </p>
    </div>
  );
}
