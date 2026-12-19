import { useSyncExternalStore } from "react";
import { check, Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "none" }
  | { kind: "available"; version: string; notes?: string }
  | { kind: "downloading"; percent: number }
  | { kind: "installing" }
  | { kind: "error"; message: string };

let state: UpdateState = { kind: "idle" };
let pending: Update | null = null;
const listeners = new Set<() => void>();

function set(next: UpdateState) {
  state = next;
  listeners.forEach((l) => l());
}

export function useUpdate(): UpdateState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Asks GitHub Releases for a newer version. `quiet` hides errors. */
export async function checkForUpdate(quiet = false) {
  if (state.kind === "checking" || state.kind === "downloading" || state.kind === "installing") return;
  set({ kind: "checking" });
  try {
    pending = await check();
    set(pending ? { kind: "available", version: pending.version, notes: pending.body } : { kind: "none" });
  } catch (e) {
    set(quiet ? { kind: "idle" } : { kind: "error", message: String(e) });
  }
}

/** Downloads and installs the pending update, then restarts the app. */
export async function installUpdate() {
  if (!pending) return;
  let total = 0;
  let done = 0;
  try {
    await pending.downloadAndInstall((event) => {
      if (event.event === "Started") total = event.data.contentLength ?? 0;
      if (event.event === "Progress") {
        done += event.data.chunkLength;
        set({ kind: "downloading", percent: total ? Math.min(100, Math.round((done / total) * 100)) : 0 });
      }
      if (event.event === "Finished") set({ kind: "installing" });
    });
    await relaunch();
  } catch (e) {
    set({ kind: "error", message: String(e) });
  }
}
