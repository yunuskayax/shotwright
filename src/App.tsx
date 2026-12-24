import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Check, Globe, Images, Info, Scan, Settings2 } from "lucide-react";
import { api, CaptureItem, CaptureMode } from "./lib/api";
import { useT } from "./lib/i18n";
import { useAppState } from "./lib/settings";
import { checkForUpdate, installUpdate, useUpdate } from "./lib/updater";
import Home from "./views/Home";
import SettingsPage from "./views/Settings";
import About from "./views/About";
import Editor from "./editor/Editor";
import VideoView from "./views/VideoView";
import "./App.css";

type Page = "home" | "library" | "settings" | "about";
type View =
  | { kind: Page }
  | { kind: "editor"; item: CaptureItem; fresh: boolean; from: Page };

type CaptureEvent = { item: CaptureItem; openEditor: boolean };

function App() {
  const t = useT();
  const { settings } = useAppState();
  const update = useUpdate();
  const [version, setVersion] = useState("");
  const [items, setItems] = useState<CaptureItem[]>([]);
  const [view, setView] = useState<View>({ kind: "home" });
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((m) => (m === message ? null : m)), 2600);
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

    const unlisten = [
      // A new capture opens straight in the editor, unless turned off.
      listen<CaptureEvent>("capture-saved", ({ payload }) => {
        upsert(payload.item);
        if (payload.openEditor) {
          setView({ kind: "editor", item: payload.item, fresh: true, from: "home" });
        }
      }),
      // The tray asks for a page.
      listen<Page>("navigate", ({ payload }) => setView({ kind: payload })),
    ];
    return () => {
      unlisten.forEach((p) => p.then((fn) => fn()));
    };
  }, [refresh, upsert]);

  // The captures folder may have changed.
  const saveDir = settings?.saveDir;
  useEffect(() => {
    refresh();
  }, [saveDir, refresh]);

  // Look for a new version once, quietly, when the app starts.
  const checked = useRef(false);
  useEffect(() => {
    if (!settings || checked.current) return;
    checked.current = true;
    if (settings.checkUpdates) {
      window.setTimeout(() => checkForUpdate(true), 3000);
    }
  }, [settings]);

  const startCapture = async (mode: CaptureMode = "region") => {
    try {
      await api.startCapture(mode);
    } catch (e) {
      notify(t("home.captureFailed", { e: String(e) }));
    }
  };

  if (view.kind === "editor" && view.item.kind !== "image") {
    return (
      <VideoView
        item={view.item}
        onBack={() => {
          setView({ kind: view.from });
          refresh();
        }}
        onOpen={(item) => {
          setView({ ...view, item });
          refresh();
        }}
      />
    );
  }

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

  const page = view.kind;
  const edit = (item: CaptureItem) => setView({ kind: "editor", item, fresh: false, from: page });

  const nav: { id: Page; label: string; icon: typeof Scan; count?: number }[] = [
    { id: "home", label: t("nav.capture"), icon: Scan },
    { id: "library", label: t("nav.library"), icon: Images, count: items.length },
    { id: "settings", label: t("nav.settings"), icon: Settings2 },
    { id: "about", label: t("nav.about"), icon: Info },
  ];

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Shotwright</span>
        </div>

        {nav.map((n) => (
          <button
            key={n.id}
            className={`nav-item ${page === n.id ? "active" : ""}`}
            onClick={() => setView({ kind: n.id })}
          >
            <n.icon size={17} /> {n.label}
            {n.count ? <span className="nav-count">{n.count}</span> : null}
          </button>
        ))}

        <div className="sidebar-foot">
          {(update.kind === "available" || update.kind === "downloading" || update.kind === "installing") && (
            <div className="update-card">
              {update.kind === "available" && (
                <>
                  <strong>{t("update.available", { v: update.version })}</strong>
                  <button className="btn primary" onClick={installUpdate}>
                    {t("update.install")}
                  </button>
                </>
              )}
              {update.kind === "downloading" && (
                <>
                  <span>{t("update.downloading", { p: update.percent })}</span>
                  <div className="progress">
                    <span style={{ width: `${update.percent}%` }} />
                  </div>
                </>
              )}
              {update.kind === "installing" && <span>{t("update.installing")}</span>}
            </div>
          )}
          <button className="link" onClick={() => openUrl("https://shotwright.dev")}>
            <Globe size={13} /> shotwright.dev
          </button>
          <span>{version && t("common.version", { v: version })}</span>
        </div>
      </aside>

      <main className="main">
        {(page === "home" || page === "library") && (
          <Home
            items={items}
            compact={page === "home"}
            onCapture={startCapture}
            onEdit={edit}
            onShowAll={() => setView({ kind: "library" })}
            notify={notify}
          />
        )}
        {page === "settings" && <SettingsPage notify={notify} />}
        {page === "about" && <About />}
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
