import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Check, Globe, Images, Scan } from "lucide-react";
import { api, CaptureItem } from "./lib/api";
import Home from "./views/Home";
import Editor from "./editor/Editor";
import "./App.css";

type View =
  | { kind: "home" }
  | { kind: "library" }
  | { kind: "editor"; item: CaptureItem; fresh: boolean; from: "home" | "library" };

function App() {
  const [version, setVersion] = useState("");
  const [items, setItems] = useState<CaptureItem[]>([]);
  const [view, setView] = useState<View>({ kind: "home" });
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((t) => (t === message ? null : t)), 2600);
  }, []);

  const refresh = useCallback(() => {
    api.list().then(setItems).catch((e) => notify(String(e)));
  }, [notify]);

  const upsert = useCallback((item: CaptureItem) => {
    setItems((prev) => [item, ...prev.filter((i) => i.fileName !== item.fileName)]);
  }, []);

  useEffect(() => {
    api.version().then(setVersion).catch(() => {});
    refresh();

    // A new capture opens straight in the editor (it is already on the clipboard).
    const unlisten = listen<CaptureItem>("capture-saved", (event) => {
      upsert(event.payload);
      setView({ kind: "editor", item: event.payload, fresh: true, from: "home" });
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [refresh, upsert]);

  const startCapture = async () => {
    try {
      await api.startCapture();
    } catch (e) {
      notify(`Capture failed: ${e}`);
    }
  };

  if (view.kind === "editor") {
    return (
      <Editor
        key={view.item.fileName}
        item={view.item}
        fresh={view.fresh}
        onBack={() => {
          setView({ kind: view.from });
          refresh();
        }}
        onSaved={upsert}
      />
    );
  }

  const edit = (item: CaptureItem) =>
    setView({ kind: "editor", item, fresh: false, from: view.kind });

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Shotwright</span>
        </div>

        <button
          className={`nav-item ${view.kind === "home" ? "active" : ""}`}
          onClick={() => setView({ kind: "home" })}
        >
          <Scan size={17} /> Capture
        </button>
        <button
          className={`nav-item ${view.kind === "library" ? "active" : ""}`}
          onClick={() => setView({ kind: "library" })}
        >
          <Images size={17} /> Library
          <span className="nav-count">{items.length || ""}</span>
        </button>

        <div className="sidebar-foot">
          <button className="link" onClick={() => openUrl("https://shotwright.dev")}>
            <Globe size={13} /> shotwright.dev
          </button>
          <span>{version && `Version ${version}`}</span>
        </div>
      </aside>

      <main className="main">
        <Home
          items={items}
          compact={view.kind === "home"}
          onCapture={startCapture}
          onEdit={edit}
          onShowAll={() => setView({ kind: "library" })}
          notify={notify}
        />
      </main>

      {toast && (
        <div className="toast">
          <Check size={15} color="var(--ok)" /> {toast}
        </div>
      )}
    </div>
  );
}

export default App;
