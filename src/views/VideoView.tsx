import { ArrowLeft, ExternalLink, FolderOpen } from "lucide-react";
import { api, captureUrl, CaptureItem } from "../lib/api";
import { useT } from "../lib/i18n";

/** Plays a finished recording (MP4 or GIF). */
export default function VideoView({ item, onBack }: { item: CaptureItem; onBack: () => void }) {
  const t = useT();
  const src = captureUrl(item);
  return (
    <div className="editor">
      <header className="ed-top">
        <button className="icon-btn" onClick={onBack} title={t("ed.back")}>
          <ArrowLeft size={18} />
        </button>
        <div className="ed-title">
          <span className="ed-name">{item.fileName.replace(/\.(mp4|gif)$/i, "")}</span>
          <span className="ed-dims">
            {item.kind === "gif" ? "GIF" : "MP4"}
            {item.width > 0 && ` · ${item.width} × ${item.height}`}
          </span>
        </div>
        <div className="ed-actions">
          <button className="icon-btn" onClick={() => api.reveal(item.fileName)} title={t("common.showInFolder")}>
            <FolderOpen size={18} />
          </button>
          <button className="btn" onClick={() => api.open(item.fileName)}>
            <ExternalLink size={16} /> {t("video.openPlayer")}
          </button>
        </div>
      </header>
      <div className="video-stage">
        {item.kind === "gif" ? (
          <img src={src} alt={item.fileName} />
        ) : (
          <video src={src} controls autoPlay />
        )}
      </div>
    </div>
  );
}
