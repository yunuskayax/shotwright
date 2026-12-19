import { useCallback, useEffect, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./App.css";

type CaptureItem = {
  fileName: string;
  path: string;
  width: number;
  height: number;
  createdMs: number;
};

type CaptureMode = {
  id: string;
  label: string;
  hint: string;
  shortcut: string;
  ready: boolean;
};

const MODES: CaptureMode[] = [
  { id: "region", label: "Region", hint: "Drag to select an area · Enter for full screen", shortcut: "Ctrl+PrtSc", ready: true },
  { id: "window", label: "Window", hint: "Click a window to capture it", shortcut: "Coming soon", ready: false },
  { id: "video", label: "Video", hint: "Record an area of the screen", shortcut: "Coming soon", ready: false },
];

const thumbSrc = (item: CaptureItem) =>
  convertFileSrc(`capture/${item.fileName}`, "shot") + `?v=${item.createdMs}`;

function formatTime(ms: number) {
  return new Date(ms).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function App() {
  const [version, setVersion] = useState("");
  const [items, setItems] = useState<CaptureItem[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((t) => (t === message ? null : t)), 2600);
  }, []);

  useEffect(() => {
    invoke<string>("app_version").then(setVersion).catch(() => {});
    invoke<CaptureItem[]>("list_captures")
      .then(setItems)
      .catch((e) => notify(String(e)));

    const unlisten = listen<CaptureItem>("capture-saved", (event) => {
      setItems((prev) => [event.payload, ...prev.filter((i) => i.fileName !== event.payload.fileName)]);
      notify(`Copied to clipboard · ${event.payload.width} × ${event.payload.height}`);
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [notify]);

  const startCapture = async (mode: CaptureMode) => {
    if (!mode.ready) return;
    try {
      await invoke("start_capture");
    } catch (e) {
      notify(`Capture failed: ${e}`);
    }
  };

  const call = (command: string, item?: CaptureItem) =>
    invoke(command, item ? { fileName: item.fileName } : {}).catch((e) => notify(String(e)));

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Shotwright</span>
          {version && <span className="version">v{version}</span>}
        </div>
      </header>

      <main className="content">
        <section className="capture">
          <h1>New capture</h1>
          <div className="modes">
            {MODES.map((m) => (
              <button
                key={m.id}
                className="mode"
                disabled={!m.ready}
                onClick={() => startCapture(m)}
              >
                <span className="mode-label">{m.label}</span>
                <span className="mode-hint">{m.hint}</span>
                <kbd>{m.shortcut}</kbd>
              </button>
            ))}
          </div>
        </section>

        <section className="library">
          <div className="section-head">
            <h2>Library</h2>
            <button className="link" onClick={() => call("open_captures_folder")}>
              Open folder
            </button>
          </div>

          {items.length === 0 ? (
            <p className="empty">
              Your captures will appear here. Press <kbd>Ctrl+PrtSc</kbd> anywhere to start.
            </p>
          ) : (
            <ul className="grid">
              {items.map((item) => (
                <li key={item.fileName} className="card">
                  <button
                    className="thumb"
                    title="Open"
                    onClick={() => call("open_capture", item)}
                  >
                    <img src={thumbSrc(item)} alt={item.fileName} loading="lazy" />
                  </button>
                  <div className="meta">
                    <span>
                      {item.width} × {item.height}
                    </span>
                    <span className="muted">{formatTime(item.createdMs)}</span>
                  </div>
                  <button className="link small" onClick={() => call("reveal_capture", item)}>
                    Show in folder
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default App;
