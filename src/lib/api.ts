import { convertFileSrc, invoke } from "@tauri-apps/api/core";

export type CaptureItem = {
  kind: "image" | "video" | "gif";
  fileName: string;
  path: string;
  width: number;
  height: number;
  createdMs: number;
};

/** URL of a saved capture (as edited). */
/** Length of a recording and the times a cut can start at. */
export interface MediaInfo {
  durationMs: number;
  cutPointsMs: number[];
}

export const captureUrl = (item: CaptureItem) =>
  convertFileSrc(`capture/${item.fileName}`, "shot") + `?v=${item.createdMs}`;

/** URL of the unedited image of a capture. */
export const originalUrl = (fileName: string) =>
  convertFileSrc(`original/${fileName}`, "shot") + `?v=${Date.now()}`;

/** An image placed into a capture in the editor. */
export type Asset = { id: string; width: number; height: number };

export const assetUrl = (id: string) => convertFileSrc(`asset/${id}`, "shot");

export type CaptureMode = "region" | "window" | "video" | "scroll" | "text";

export const api = {
  version: () => invoke<string>("app_version"),
  startCapture: (mode: CaptureMode = "region") => invoke<void>("start_capture", { mode }),
  list: () => invoke<CaptureItem[]>("list_captures"),
  mediaInfo: (fileName: string) => invoke<MediaInfo>("media_info", { fileName }),
  trimVideo: (fileName: string, startMs: number, endMs: number, replace: boolean) =>
    invoke<CaptureItem>("trim_video", { fileName, startMs, endMs, replace }),
  copyText: (text: string) => invoke<void>("copy_text", { text }),
  open: (fileName: string) => invoke<void>("open_capture", { fileName }),
  reveal: (fileName: string) => invoke<void>("reveal_capture", { fileName }),
  copy: (fileName: string) => invoke<void>("copy_capture", { fileName }),
  openFolder: () => invoke<void>("open_captures_folder"),
  loadDoc: (fileName: string) => invoke<string | null>("load_doc", { fileName }),
  saveDoc: (fileName: string, doc: string) => invoke<void>("save_doc", { fileName, doc }),
  /** Saves edited PNG bytes over the capture, and copies them if asked. */
  saveEdited: (fileName: string, png: Uint8Array, copy: boolean) =>
    invoke<CaptureItem>("save_edited", png, {
      headers: { "x-file-name": encodeURIComponent(fileName), "x-copy": copy ? "1" : "0" },
    }),
  saveAsset: (bytes: Uint8Array) => invoke<Asset>("save_asset", bytes),
  assetFromClipboard: () => invoke<Asset>("asset_from_clipboard"),
};

export function formatTime(ms: number, locale?: string) {
  return new Date(ms).toLocaleString(locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
