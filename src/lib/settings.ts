import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type Language = "system" | "en" | "tr";
export type Theme = "system" | "dark" | "light";

export type Settings = {
  language: Language;
  theme: Theme;
  regionHotkey: string;
  /** Empty when turned off. */
  windowHotkey: string;
  /** Starts and stops a recording; empty when turned off. */
  videoHotkey: string;
  textHotkey: string;
  videoFormat: "mp4" | "gif";
  videoFps: number;
  recordSystemAudio: boolean;
  recordMicrophone: boolean;
  recordCursor: boolean;
  saveDir: string | null;
  afterCapture: "editor" | "nothing";
  copyAfterCapture: boolean;
  autoCopyEdits: boolean;
  showMagnifier: boolean;
  closeToTray: boolean;
  launchAtStartup: boolean;
  checkUpdates: boolean;
};

type State = {
  settings: Settings | null;
  /** Shown when saveDir is empty. */
  defaultSaveDir: string;
  systemLocale: string;
  systemDark: boolean;
};

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

let state: State = {
  settings: null,
  defaultSaveDir: "",
  systemLocale: navigator.language || "en-US",
  systemDark: darkQuery.matches,
};
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  applyTheme();
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useAppState(): State {
  return useSyncExternalStore(subscribe, () => state);
}

export function getAppState(): State {
  return state;
}

/** "dark" or "light", after resolving "system". */
export function resolvedTheme(s: State = state): "dark" | "light" {
  const t = s.settings?.theme ?? "system";
  if (t === "system") return s.systemDark ? "dark" : "light";
  return t;
}

/** "tr" or "en", after resolving "system". */
export function resolvedLanguage(s: State = state): "tr" | "en" {
  const l = s.settings?.language ?? "system";
  if (l !== "system") return l;
  return s.systemLocale.toLowerCase().startsWith("tr") ? "tr" : "en";
}

function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme();
  root.lang = resolvedLanguage();
}

darkQuery.addEventListener("change", (e) => set({ systemDark: e.matches }));

let started = false;

/** Loads settings once per window and follows changes made in any window. */
export function initSettings() {
  if (started) return;
  started = true;
  applyTheme();
  invoke<string>("system_locale")
    .then((systemLocale) => set({ systemLocale }))
    .catch(() => {});
  invoke<Settings & { defaultSaveDir?: string }>("get_settings")
    .then(({ defaultSaveDir, ...settings }) => set({ settings, defaultSaveDir: defaultSaveDir ?? "" }))
    .catch(() => {});
  listen<Settings>("settings-changed", (e) => set({ settings: e.payload })).catch(() => {});
}

/** Saves a change. Throws the backend's message if it was refused. */
export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  if (!state.settings) throw new Error("Settings are not loaded yet");
  const next = { ...state.settings, ...patch };
  const saved = await invoke<Settings>("set_settings", { settings: next });
  set({ settings: saved });
  return saved;
}
