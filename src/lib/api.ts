import { convertFileSrc, invoke } from "@tauri-apps/api/core";

export type CaptureItem = {
  fileName: string;
  path: string;
  width: number;
  height: number;
  createdMs: number;
};

/** URL of a saved capture (as edited). */
export const captureUrl = (item: CaptureItem) =>
  convertFileSrc(`capture/${item.fileName}`, "shot") + `?v=${item.createdMs}`;

/** URL of the unedited image of a capture. */
export const originalUrl = (fileName: string) =>
  convertFileSrc(`original/${fileName}`, "shot") + `?v=${Date.now()}`;

export const api = {
  version: () => invoke<string>("app_version"),
  startCapture: () => invoke<void>("start_capture"),
  list: () => invoke<CaptureItem[]>("list_captures"),
  open: (fileName: string) => invoke<void>("open_capture", { fileName }),
  reveal: (fileName: string) => invoke<void>("reveal_capture", { fileName }),
  copy: (fileName: string) => invoke<void>("copy_capture", { fileName }),
  openFolder: () => invoke<void>("open_captures_folder"),
  loadDoc: (fileName: string) => invoke<string | null>("load_doc", { fileName }),
  saveDoc: (fileName: string, doc: string) => invoke<void>("save_doc", { fileName, doc }),
  /** Saves edited PNG bytes over the capture and copies them to the clipboard. */
  saveEdited: (fileName: string, png: Uint8Array) =>
    invoke<CaptureItem>("save_edited", png, {
      headers: { "x-file-name": encodeURIComponent(fileName) },
    }),
};

export function formatTime(ms: number) {
  return new Date(ms).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
