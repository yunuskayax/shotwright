import { AppWindow, Copy, FolderOpen, ImagePlus, Pencil, Scan, Video } from "lucide-react";
import { api, captureUrl, CaptureItem, formatTime } from "../lib/api";
import { useT, withNodes } from "../lib/i18n";
import { resolvedLanguage, useAppState } from "../lib/settings";
import { DEFAULT_HOTKEY, DEFAULT_WINDOW_HOTKEY } from "./Settings";

type Props = {
  items: CaptureItem[];
  /** Show only the newest captures, with the capture cards above. */
  compact: boolean;
  onCapture: (mode: "region" | "window") => void;
  onEdit: (item: CaptureItem) => void;
  onShowAll: () => void;
  notify: (message: string) => void;
};

const RECENT = 8;

/** A shortcut as key caps: Ctrl + PrtSc. */
function Keys({ accel }: { accel: string }) {
  const parts = accel
    .replace("CommandOrControl", "Ctrl")
    .replace("PrintScreen", "PrtSc")
    .replace(/Digit(\d)/, "$1")
    .split("+");
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 && " + "}
          <kbd>{p}</kbd>
        </span>
      ))}
    </>
  );
}

export default function Home({ items, compact, onCapture, onEdit, onShowAll, notify }: Props) {
  const t = useT();
  const app = useAppState();
  const locale = resolvedLanguage(app) === "tr" ? "tr-TR" : "en-US";
  const hotkey = app.settings?.regionHotkey ?? DEFAULT_HOTKEY;
  const windowHotkey = app.settings ? app.settings.windowHotkey : DEFAULT_WINDOW_HOTKEY;
  const shown = compact ? items.slice(0, RECENT) : items;

  const copy = async (item: CaptureItem) => {
    try {
      await api.copy(item.fileName);
      notify(t("common.copied"));
    } catch (e) {
      notify(String(e));
    }
  };

  return (
    <div className="home">
      {compact && (
        <section>
          <h1>{t("home.title")}</h1>
          <p className="sub">{t("home.subtitle")}</p>

          <div className="capture-grid">
            <button className="capture-card hero" onClick={() => onCapture("region")}>
              <span className="card-icon">
                <Scan size={20} />
              </span>
              <span className="card-title">{t("home.region")}</span>
              <span className="card-hint">{withNodes(t("home.regionHint"), { enter: <kbd>Enter</kbd> })}</span>
              <span className="card-key">
                <Keys accel={hotkey} />
              </span>
            </button>
            <button className="capture-card" onClick={() => onCapture("window")}>
              <span className="card-icon">
                <AppWindow size={20} />
              </span>
              <span className="card-title">{t("home.window")}</span>
              <span className="card-hint">{t("home.windowHint")}</span>
              {windowHotkey && (
                <span className="card-key">
                  <Keys accel={windowHotkey} />
                </span>
              )}
            </button>
            <button className="capture-card" disabled>
              <span className="soon">{t("common.soon")}</span>
              <span className="card-icon">
                <Video size={20} />
              </span>
              <span className="card-title">{t("home.video")}</span>
              <span className="card-hint">{t("home.videoHint")}</span>
            </button>
          </div>
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>{compact ? t("home.recent") : t("home.library")}</h2>
          <div>
            {compact && items.length > RECENT && (
              <button className="btn ghost" onClick={onShowAll}>
                {t("home.viewAll", { n: items.length })}
              </button>
            )}
            <button className="btn ghost" onClick={() => api.openFolder().catch((e) => notify(String(e)))}>
              <FolderOpen size={16} /> {t("common.openFolder")}
            </button>
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="empty">
            <ImagePlus className="empty-icon" size={34} strokeWidth={1.5} />
            <div>{withNodes(t("home.empty"), { key: <Keys accel={hotkey} /> })}</div>
          </div>
        ) : (
          <ul className="grid">
            {shown.map((item) => (
              <li key={item.fileName} className="card">
                <div
                  className="thumb"
                  role="button"
                  tabIndex={0}
                  title={t("common.edit")}
                  onClick={() => onEdit(item)}
                  onKeyDown={(e) => e.key === "Enter" && onEdit(item)}
                >
                  <img src={captureUrl(item)} alt={item.fileName} loading="lazy" draggable={false} />
                  <div className="thumb-actions" onClick={(e) => e.stopPropagation()}>
                    <button title={t("common.edit")} onClick={() => onEdit(item)}>
                      <Pencil size={15} />
                    </button>
                    <button title={t("common.copy")} onClick={() => copy(item)}>
                      <Copy size={15} />
                    </button>
                    <button title={t("common.showInFolder")} onClick={() => api.reveal(item.fileName)}>
                      <FolderOpen size={15} />
                    </button>
                  </div>
                </div>
                <div className="meta">
                  <span>
                    {item.width} × {item.height}
                  </span>
                  <span className="muted">{formatTime(item.createdMs, locale)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
