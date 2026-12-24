import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, RotateCcw } from "lucide-react";
import { useT } from "../lib/i18n";
import { Settings as S, updateSettings, useAppState } from "../lib/settings";
import { checkForUpdate, useUpdate } from "../lib/updater";

export const DEFAULT_HOTKEY = "CommandOrControl+PrintScreen";
export const DEFAULT_WINDOW_HOTKEY = "Shift+PrintScreen";
export const DEFAULT_VIDEO_HOTKEY = "CommandOrControl+Shift+PrintScreen";
export const DEFAULT_TEXT_HOTKEY = "CommandOrControl+Alt+PrintScreen";

/** Shortcut as people read it: `Ctrl + PrtSc`. */
export function formatHotkey(accel: string) {
  return accel
    .replace("CommandOrControl", "Ctrl")
    .replace("PrintScreen", "PrtSc")
    .replace(/Digit(\d)/, "$1")
    .split("+")
    .join(" + ");
}

/** Turns a key event into an accelerator, or null while only modifiers are down. */
function toAccelerator(e: KeyboardEvent): string | null {
  const code = e.code;
  if (/^(Control|Shift|Alt|Meta)(Left|Right)?$/.test(code) || !code) return null;
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (e.metaKey) mods.push("Super");
  const key = code.startsWith("Key") ? code.slice(3) : code;
  const standalone = /^F\d{1,2}$/.test(key) || key === "PrintScreen";
  // Plain letters would fire while typing anywhere.
  if (!mods.length && !standalone) return null;
  return [...mods, key].join("+");
}

function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      className={`switch ${on ? "on" : ""}`}
      onClick={() => onChange(!on)}
    />
  );
}

function Segmented<V extends string>({
  value,
  options,
  onChange,
}: {
  value: V;
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? "active" : ""}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function HotkeyRecorder({
  value,
  onChange,
}: {
  value: string;
  onChange: (accel: string) => void;
}) {
  const t = useT();
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return;
    const handle = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.type === "keydown" && e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setRecording(false);
        return;
      }
      // Windows only reports PrintScreen on key up.
      if (e.type === "keyup" && e.code !== "PrintScreen") return;
      const accel = toAccelerator(e);
      if (accel) {
        setRecording(false);
        onChange(accel);
      }
    };
    window.addEventListener("keydown", handle, true);
    window.addEventListener("keyup", handle, true);
    return () => {
      window.removeEventListener("keydown", handle, true);
      window.removeEventListener("keyup", handle, true);
    };
  }, [recording, onChange]);

  return (
    <button
      className={`hotkey ${recording ? "recording" : ""}`}
      onClick={() => setRecording((r) => !r)}
      onBlur={() => setRecording(false)}
    >
      {recording ? t("set.hotkeyRecording") : value ? formatHotkey(value) : t("set.off")}
    </button>
  );
}

export default function SettingsPage({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const { settings, defaultSaveDir } = useAppState();
  const update = useUpdate();
  const [error, setError] = useState<string | null>(null);

  if (!settings) return null;

  const change = async (patch: Partial<S>) => {
    setError(null);
    try {
      await updateSettings(patch);
      // The text would be in the old language right after switching.
      if (!("language" in patch)) notify(t("set.saved"));
    } catch (e) {
      setError(String(e));
    }
  };

  const pickFolder = async () => {
    const dir = await open({ directory: true, defaultPath: settings.saveDir ?? defaultSaveDir });
    if (typeof dir === "string") change({ saveDir: dir });
  };

  return (
    <div className="page">
      <h1>{t("set.title")}</h1>

      <section className="group">
        <h2>{t("set.general")}</h2>
        <div className="rows">
          <div className="row">
            <span>{t("set.language")}</span>
            <Segmented
              value={settings.language}
              onChange={(language) => change({ language })}
              options={[
                { value: "system", label: t("set.language.system") },
                { value: "en", label: "English" },
                { value: "tr", label: "Türkçe" },
              ]}
            />
          </div>
          <div className="row">
            <span>{t("set.theme")}</span>
            <Segmented
              value={settings.theme}
              onChange={(theme) => change({ theme })}
              options={[
                { value: "system", label: t("set.theme.system") },
                { value: "light", label: t("set.theme.light") },
                { value: "dark", label: t("set.theme.dark") },
              ]}
            />
          </div>
          <div className="row">
            <div className="row-text">
              <span>{t("set.startup")}</span>
              <span className="row-hint">{t("set.startupHint")}</span>
            </div>
            <Switch on={settings.launchAtStartup} onChange={(v) => change({ launchAtStartup: v })} />
          </div>
          <div className="row">
            <div className="row-text">
              <span>{t("set.tray")}</span>
              <span className="row-hint">{t("set.trayHint")}</span>
            </div>
            <Switch on={settings.closeToTray} onChange={(v) => change({ closeToTray: v })} />
          </div>
        </div>
      </section>

      <section className="group">
        <h2>{t("set.capture")}</h2>
        <div className="rows">
          <div className="row">
            <div className="row-text">
              <span>{t("set.hotkey")}</span>
              <span className="row-hint">{t("set.hotkeyHint")}</span>
            </div>
            <div className="row-actions">
              <HotkeyRecorder value={settings.regionHotkey} onChange={(regionHotkey) => change({ regionHotkey })} />
              {settings.regionHotkey !== DEFAULT_HOTKEY && (
                <button
                  className="icon-btn"
                  title={t("set.hotkeyReset")}
                  onClick={() => change({ regionHotkey: DEFAULT_HOTKEY })}
                >
                  <RotateCcw size={16} />
                </button>
              )}
            </div>
          </div>
          <div className="row">
            <span>{t("set.windowHotkey")}</span>
            <div className="row-actions">
              <HotkeyRecorder value={settings.windowHotkey} onChange={(windowHotkey) => change({ windowHotkey })} />
              {settings.windowHotkey && (
                <button className="btn ghost" onClick={() => change({ windowHotkey: "" })}>
                  {t("set.off")}
                </button>
              )}
              {settings.windowHotkey !== DEFAULT_WINDOW_HOTKEY && (
                <button
                  className="icon-btn"
                  title={t("set.hotkeyReset")}
                  onClick={() => change({ windowHotkey: DEFAULT_WINDOW_HOTKEY })}
                >
                  <RotateCcw size={16} />
                </button>
              )}
            </div>
          </div>
          <div className="row">
            <span>{t("set.textHotkey")}</span>
            <div className="row-actions">
              <HotkeyRecorder value={settings.textHotkey} onChange={(textHotkey) => change({ textHotkey })} />
              {settings.textHotkey && (
                <button className="btn ghost" onClick={() => change({ textHotkey: "" })}>
                  {t("set.off")}
                </button>
              )}
              {settings.textHotkey !== DEFAULT_TEXT_HOTKEY && (
                <button
                  className="icon-btn"
                  title={t("set.hotkeyReset")}
                  onClick={() => change({ textHotkey: DEFAULT_TEXT_HOTKEY })}
                >
                  <RotateCcw size={16} />
                </button>
              )}
            </div>
          </div>
          <div className="row">
            <span>{t("set.magnifier")}</span>
            <Switch on={settings.showMagnifier} onChange={(v) => change({ showMagnifier: v })} />
          </div>
          <div className="row">
            <span>{t("set.afterCapture")}</span>
            <Segmented
              value={settings.afterCapture}
              onChange={(afterCapture) => change({ afterCapture })}
              options={[
                { value: "editor", label: t("set.after.editor") },
                { value: "nothing", label: t("set.after.nothing") },
              ]}
            />
          </div>
          <div className="row">
            <span>{t("set.copyAfter")}</span>
            <Switch on={settings.copyAfterCapture} onChange={(v) => change({ copyAfterCapture: v })} />
          </div>
          <div className="row">
            <span>{t("set.autoCopy")}</span>
            <Switch on={settings.autoCopyEdits} onChange={(v) => change({ autoCopyEdits: v })} />
          </div>
        </div>
        {error && <p className="form-error">{error}</p>}
      </section>

      <section className="group">
        <h2>{t("set.video")}</h2>
        <div className="rows">
          <div className="row">
            <div className="row-text">
              <span>{t("set.videoHotkey")}</span>
              <span className="row-hint">{t("set.videoHotkeyHint")}</span>
            </div>
            <div className="row-actions">
              <HotkeyRecorder value={settings.videoHotkey} onChange={(videoHotkey) => change({ videoHotkey })} />
              {settings.videoHotkey && (
                <button className="btn ghost" onClick={() => change({ videoHotkey: "" })}>
                  {t("set.off")}
                </button>
              )}
              {settings.videoHotkey !== DEFAULT_VIDEO_HOTKEY && (
                <button
                  className="icon-btn"
                  title={t("set.hotkeyReset")}
                  onClick={() => change({ videoHotkey: DEFAULT_VIDEO_HOTKEY })}
                >
                  <RotateCcw size={16} />
                </button>
              )}
            </div>
          </div>
          <div className="row">
            <span>{t("set.videoFormat")}</span>
            <Segmented
              value={settings.videoFormat}
              onChange={(videoFormat) => change({ videoFormat })}
              options={[
                { value: "mp4", label: "MP4" },
                { value: "gif", label: "GIF" },
              ]}
            />
          </div>
          <div className="row">
            <div className="row-text">
              <span>{t("set.videoFps")}</span>
              <span className="row-hint">{t("set.videoFpsHint")}</span>
            </div>
            <Segmented
              value={String(settings.videoFps)}
              onChange={(v) => change({ videoFps: Number(v) })}
              options={[
                { value: "15", label: "15" },
                { value: "30", label: "30" },
                { value: "60", label: "60" },
              ]}
            />
          </div>
          <div className="row">
            <span>{t("set.recordSystemAudio")}</span>
            <Switch on={settings.recordSystemAudio} onChange={(v) => change({ recordSystemAudio: v })} />
          </div>
          <div className="row">
            <span>{t("set.recordMicrophone")}</span>
            <Switch on={settings.recordMicrophone} onChange={(v) => change({ recordMicrophone: v })} />
          </div>
          <div className="row">
            <span>{t("set.recordCursor")}</span>
            <Switch on={settings.recordCursor} onChange={(v) => change({ recordCursor: v })} />
          </div>
        </div>
      </section>

      <section className="group">
        <h2>{t("set.saving")}</h2>
        <div className="rows">
          <div className="row">
            <div className="row-text">
              <span>{t("set.folder")}</span>
              <span className="row-path" title={settings.saveDir || defaultSaveDir}>
                {settings.saveDir || defaultSaveDir}
              </span>
            </div>
            <div className="row-actions">
              {settings.saveDir && (
                <button className="btn ghost" onClick={() => change({ saveDir: null })}>
                  {t("set.useDefault")}
                </button>
              )}
              <button className="btn" onClick={pickFolder}>
                <FolderOpen size={15} /> {t("set.change")}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="group">
        <h2>{t("set.updates")}</h2>
        <div className="rows">
          <div className="row">
            <span>{t("set.checkUpdates")}</span>
            <Switch on={settings.checkUpdates} onChange={(v) => change({ checkUpdates: v })} />
          </div>
          <div className="row">
            <span className="row-hint">
              {update.kind === "none" && t("update.upToDate")}
              {update.kind === "available" && t("update.available", { v: update.version })}
              {update.kind === "error" && t("update.failed", { e: update.message })}
            </span>
            <button className="btn" onClick={() => checkForUpdate()} disabled={update.kind === "checking"}>
              {update.kind === "checking" ? t("update.checking") : t("update.check")}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
