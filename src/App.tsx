import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";

type CaptureMode = {
  id: string;
  label: string;
  hint: string;
  shortcut: string;
};

const MODES: CaptureMode[] = [
  { id: "region", label: "Region", hint: "Drag to select an area", shortcut: "Ctrl+Shift+S" },
  { id: "window", label: "Window", hint: "Click a window to capture it", shortcut: "Ctrl+Shift+W" },
  { id: "screen", label: "Full screen", hint: "Capture the whole monitor", shortcut: "PrtSc" },
  { id: "video", label: "Video", hint: "Record an area of the screen", shortcut: "Ctrl+Shift+R" },
];

function App() {
  const [version, setVersion] = useState("");

  useEffect(() => {
    invoke<string>("app_version")
      .then(setVersion)
      .catch(() => setVersion(""));
  }, []);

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
              <button key={m.id} className="mode" disabled title="Coming soon">
                <span className="mode-label">{m.label}</span>
                <span className="mode-hint">{m.hint}</span>
                <kbd>{m.shortcut}</kbd>
              </button>
            ))}
          </div>
        </section>

        <section className="library">
          <h2>Library</h2>
          <p className="empty">Your captures will appear here.</p>
        </section>
      </main>
    </div>
  );
}

export default App;
