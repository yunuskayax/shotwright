import { AppWindow, Copy, FolderOpen, ImagePlus, Pencil, Scan, Video } from "lucide-react";
import { api, captureUrl, CaptureItem, formatTime } from "../lib/api";

type Props = {
  items: CaptureItem[];
  /** Show only the newest captures, with the capture cards above. */
  compact: boolean;
  onCapture: () => void;
  onEdit: (item: CaptureItem) => void;
  onShowAll: () => void;
  notify: (message: string) => void;
};

const RECENT = 8;

export default function Home({ items, compact, onCapture, onEdit, onShowAll, notify }: Props) {
  const shown = compact ? items.slice(0, RECENT) : items;

  const copy = async (item: CaptureItem) => {
    try {
      await api.copy(item.fileName);
      notify("Copied to clipboard");
    } catch (e) {
      notify(String(e));
    }
  };

  return (
    <div className="home">
      {compact && (
        <section>
          <h1>New capture</h1>
          <p className="sub">Capture anything on screen, mark it up, and it lands on your clipboard.</p>

          <div className="capture-grid">
            <button className="capture-card hero" onClick={onCapture}>
              <span className="card-icon">
                <Scan size={20} />
              </span>
              <span className="card-title">Region</span>
              <span className="card-hint">
                Drag to select an area. <kbd>Enter</kbd> takes the whole screen.
              </span>
              <span className="card-key">
                <kbd>Ctrl</kbd>+<kbd>PrtSc</kbd>
              </span>
            </button>
            <button className="capture-card" disabled>
              <span className="soon">Soon</span>
              <span className="card-icon">
                <AppWindow size={20} />
              </span>
              <span className="card-title">Window</span>
              <span className="card-hint">Click any window to capture it.</span>
            </button>
            <button className="capture-card" disabled>
              <span className="soon">Soon</span>
              <span className="card-icon">
                <Video size={20} />
              </span>
              <span className="card-title">Video</span>
              <span className="card-hint">Record an area of the screen as MP4 or GIF.</span>
            </button>
          </div>
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>{compact ? "Recent" : "Library"}</h2>
          <div>
            {compact && items.length > RECENT && (
              <button className="btn ghost" onClick={onShowAll}>
                View all ({items.length})
              </button>
            )}
            <button className="btn ghost" onClick={() => api.openFolder().catch((e) => notify(String(e)))}>
              <FolderOpen size={16} /> Open folder
            </button>
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="empty">
            <ImagePlus className="empty-icon" size={34} strokeWidth={1.5} />
            <div>
              No captures yet. Press <kbd>Ctrl</kbd>+<kbd>PrtSc</kbd> anywhere to take one.
            </div>
          </div>
        ) : (
          <ul className="grid">
            {shown.map((item) => (
              <li key={item.fileName} className="card">
                <div
                  className="thumb"
                  role="button"
                  tabIndex={0}
                  title="Edit"
                  onClick={() => onEdit(item)}
                  onKeyDown={(e) => e.key === "Enter" && onEdit(item)}
                >
                  <img src={captureUrl(item)} alt={item.fileName} loading="lazy" draggable={false} />
                  <div className="thumb-actions" onClick={(e) => e.stopPropagation()}>
                    <button title="Edit" onClick={() => onEdit(item)}>
                      <Pencil size={15} />
                    </button>
                    <button title="Copy" onClick={() => copy(item)}>
                      <Copy size={15} />
                    </button>
                    <button title="Show in folder" onClick={() => api.reveal(item.fileName)}>
                      <FolderOpen size={15} />
                    </button>
                  </div>
                </div>
                <div className="meta">
                  <span>
                    {item.width} × {item.height}
                  </span>
                  <span className="muted">{formatTime(item.createdMs)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
