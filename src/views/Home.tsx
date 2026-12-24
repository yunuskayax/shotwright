import { AppWindow, ArrowDownToLine, ScanText, Copy, FolderOpen, ImagePlus, Pencil, Play, Scan, Video } from "lucide-react";
import { api, captureUrl, CaptureItem, CaptureMode, formatTime } from "../lib/api";
import { useT, withNodes } from "../lib/i18n";
import { resolvedLanguage, useAppState } from "../lib/settings";
import { DEFAULT_HOTKEY, DEFAULT_TEXT_HOTKEY, DEFAULT_VIDEO_HOTKEY, DEFAULT_WINDOW_HOTKEY } from "./Settings";

type Props = {
  items: CaptureItem[];
  /** Show only the newest captures, with the capture cards above. */
  compact: boolean;
  onCapture: (mode: CaptureMode) => void;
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
  const videoHotkey = app.settings ? app.settings.videoHotkey : DEFAULT_VIDEO_HOTKEY;
  const textHotkey = app.settings ? app.settings.textHotkey : DEFAULT_TEXT_HOTKEY;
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
            <button className="capture-card" onClick={() => onCapture("video")}>
              <span className="card-icon rec">
                <Video size={20} />
              </span>
              <span className="card-title">{t("home.video")}</span>
              <span className="card-hint">{t("home.videoHint")}</span>
              {videoHotkey && (
                <span className="card-key">
                  <Keys accel={videoHotkey} />
                </span>
              )}
            </button>
            <button className="capture-card" onClick={() => onCapture("scroll")}>
              <span className="card-icon">
                <ArrowDownToLine size={20} />
              </span>
              <span className="card-title">{t("home.scroll")}</span>
              <span className="card-hint">{t("home.scrollHint")}</span>
            </button>
            <button className="capture-card" onClick={() => onCapture("text")}>
              <span className="card-icon">
                <ScanText size={20} />
              </span>
              <span className="card-title">{t("home.text")}</span>
              <span className="card-hint">{t("home.textHint")}</span>
              {textHotkey && (
                <span className="card-key">
                  <Keys accel={textHotkey} />
                </span>
              )}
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
                  {item.kind === "video" ? (
                    <video src={`${captureUrl(item)}#t=0.5`} muted preload="metadata" />
                  ) : (
                    <img src={captureUrl(item)} alt={item.fileName} loading="lazy" draggable={false} />
                  )}
                  {item.kind !== "image" && (
                    <span className="kind-badge">
                      <Play size={11} fill="currentColor" /> {item.kind === "gif" ? "GIF" : "MP4"}
                    </span>
                  )}
                  <div className="thumb-actions" onClick={(e) => e.stopPropagation()}>
                    <button title={item.kind === "image" ? t("common.edit") : t("video.play")} onClick={() => onEdit(item)}>
                      {item.kind === "image" ? <Pencil size={15} /> : <Play size={15} />}
                    </button>
                    {item.kind === "image" && (
                      <button title={t("common.copy")} onClick={() => copy(item)}>
                        <Copy size={15} />
                      </button>
                    )}
                    <button title={t("common.showInFolder")} onClick={() => api.reveal(item.fileName)}>
                      <FolderOpen size={15} />
                    </button>
                  </div>
                </div>
                <div className="meta">
                  <span>{item.width > 0 ? `${item.width} × ${item.height}` : item.kind.toUpperCase()}</span>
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
