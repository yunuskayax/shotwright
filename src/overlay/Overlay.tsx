import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useT, withNodes } from "../lib/i18n";
import { useAppState } from "../lib/settings";
import "./overlay.css";

type Point = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };
/** A window on this monitor, in physical pixels; top-most first. */
type Win = Rect & { title: string; app: string };
type Mode = "region" | "window" | "video" | "scroll" | "text";

/** Each physical pixel is drawn this many CSS pixels wide in the magnifier. */
const LENS_PIXEL = 8;
const LENS_SIZE = 128;
/** Drags smaller than this (CSS px) count as a click, not a selection. */
const MIN_DRAG = 3;

function hashParams() {
  return new URLSearchParams(window.location.hash.split("?")[1] ?? "");
}

function monitorIndex(): number {
  return Number(hashParams().get("m") ?? 0);
}

function captureMode(): Mode {
  const m = hashParams().get("mode");
  return m === "window" || m === "video" || m === "scroll" || m === "text" ? m : "region";
}

/** "Chrome — Inbox" style label for a window. */
function windowLabel(w: Win): string {
  const app = w.app.replace(/\.exe$/i, "");
  const title = w.title.trim();
  if (!title) return app;
  if (!app || title.toLowerCase().includes(app.toLowerCase())) return title;
  return `${app} — ${title}`;
}

function normalize(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

export default function Overlay() {
  const t = useT();
  const showMagnifier = useAppState().settings?.showMagnifier ?? true;
  const monitor = useRef(monitorIndex()).current;
  const mode = useRef(captureMode()).current;
  const src = useRef(convertFileSrc(`frozen/${monitor}`, "shot")).current;
  const imgRef = useRef<HTMLImageElement>(null);

  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [cursor, setCursor] = useState<Point | null>(null);
  const [anchor, setAnchor] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);
  const [windows, setWindows] = useState<Win[]>([]);

  useEffect(() => {
    invoke<[Mode, Win[]]>("capture_windows", { monitor })
      .then(([, list]) => setWindows(list))
      .catch(() => setWindows([]));
  }, [monitor]);

  /** CSS px → physical px of the frozen image. */
  const scale = natural.w ? natural.w / window.innerWidth : 1;
  const toPhysical = (v: number) => Math.round(v * scale);

  const selection = anchor && cursor ? normalize(anchor, cursor) : null;

  // The top-most window under the pointer (not while dragging an area).
  const hovered =
    cursor && !selection && natural.w
      ? windows.find((w) => {
          const px = cursor.x * scale;
          const py = cursor.y * scale;
          return px >= w.x && px < w.x + w.w && py >= w.y && py < w.y + w.h;
        }) ?? null
      : null;

  /** Captures a rectangle given in physical pixels. */
  const finishPhysical = useCallback(
    async (r: Rect) => {
      if (busy) return;
      setBusy(true);
      try {
        await invoke("finish_capture", {
          monitor,
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.max(1, Math.round(r.w)),
          height: Math.max(1, Math.round(r.h)),
        });
      } catch (e) {
        console.error(e);
        await invoke("cancel_capture");
      }
    },
    [busy, monitor],
  );

  /** Captures a rectangle given in CSS pixels. */
  const finish = useCallback(
    (rect: Rect) =>
      finishPhysical({
        x: rect.x * scale,
        y: rect.y * scale,
        w: rect.w * scale,
        h: rect.h * scale,
      }),
    [finishPhysical, scale],
  );

  const cancel = useCallback(() => {
    invoke("cancel_capture");
  }, []);

  useEffect(() => {
    document.documentElement.classList.add("is-overlay");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
      if (e.key === "Enter") {
        // Enter: the whole monitor.
        finish({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancel, finish]);

  const onLoad = async () => {
    const img = imgRef.current;
    if (img) setNatural({ w: img.naturalWidth, h: img.naturalHeight });
    const win = getCurrentWindow();
    await win.show();
    await win.setFocus();
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button === 2) return cancel();
    if (e.button !== 0) return;
    if (mode === "window") {
      if (hovered) finishPhysical(hovered);
      return;
    }
    const p = { x: e.clientX, y: e.clientY };
    setAnchor(p);
    setCursor(p);
  };

  const onMouseMove = (e: React.MouseEvent) => {
    setCursor({ x: e.clientX, y: e.clientY });
  };

  const onMouseUp = (e: React.MouseEvent) => {
    if (e.button !== 0 || !anchor) return;
    const rect = normalize(anchor, { x: e.clientX, y: e.clientY });
    setAnchor(null);
    if (rect.w >= MIN_DRAG && rect.h >= MIN_DRAG) return finish(rect);
    // A click, not a drag: take the window under the pointer.
    const p = { x: e.clientX * scale, y: e.clientY * scale };
    const win = windows.find((w) => p.x >= w.x && p.x < w.x + w.w && p.y >= w.y && p.y < w.y + w.h);
    if (win) finishPhysical(win);
  };

  const hl = hovered && {
    left: hovered.x / scale,
    top: hovered.y / scale,
    width: hovered.w / scale,
    height: hovered.h / scale,
  };

  return (
    <div
      className={`overlay ${mode}`}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <img
        ref={imgRef}
        className="frozen"
        src={src}
        onLoad={onLoad}
        onError={cancel}
        draggable={false}
        alt=""
      />

      {selection ? (
        <div
          className="selection"
          style={{
            left: selection.x,
            top: selection.y,
            width: selection.w,
            height: selection.h,
          }}
        >
          <span className={`size ${selection.y < 28 ? "inside" : ""}`}>
            {toPhysical(selection.w)} × {toPhysical(selection.h)}
          </span>
        </div>
      ) : hl ? (
        <div className={`win-hl ${mode}`} style={hl}>
          <span className={`win-label ${hl.top < 34 ? "inside" : ""}`}>
            <b>{windowLabel(hovered!)}</b>
            <span>
              {hovered!.w} × {hovered!.h}
            </span>
          </span>
        </div>
      ) : (
        <div className="dim" />
      )}

      {cursor && !selection && mode !== "window" && (
        <>
          <div className="guide guide-x" style={{ top: cursor.y }} />
          <div className="guide guide-y" style={{ left: cursor.x }} />
        </>
      )}

      {showMagnifier && mode !== "window" && cursor && natural.w > 0 && !busy && (
        <Magnifier
          src={src}
          cursor={cursor}
          physical={{ x: toPhysical(cursor.x), y: toPhysical(cursor.y) }}
          natural={natural}
        />
      )}

      {!anchor && !busy && (
        <div className="help">
          {withNodes(t(mode === "window" ? "ov.helpWindow" : mode === "video" ? "ov.helpVideo" : mode === "scroll" ? "ov.helpScroll" : mode === "text" ? "ov.helpText" : "ov.help"), {
            enter: <kbd>Enter</kbd>,
            esc: <kbd>Esc</kbd>,
          })}
        </div>
      )}
    </div>
  );
}

function Magnifier({
  src,
  cursor,
  physical,
  natural,
}: {
  src: string;
  cursor: Point;
  physical: Point;
  natural: { w: number; h: number };
}) {
  const half = LENS_SIZE / 2;
  // Keep the lens on screen: flip it to the other side near the edges.
  const offset = 24;
  const left =
    cursor.x + offset + LENS_SIZE > window.innerWidth
      ? cursor.x - offset - LENS_SIZE
      : cursor.x + offset;
  const top =
    cursor.y + offset + LENS_SIZE + 22 > window.innerHeight
      ? cursor.y - offset - LENS_SIZE - 22
      : cursor.y + offset;

  return (
    <div className="lens" style={{ left, top }}>
      <div
        className="lens-view"
        style={{
          width: LENS_SIZE,
          height: LENS_SIZE,
          backgroundImage: `url("${src}")`,
          backgroundSize: `${natural.w * LENS_PIXEL}px ${natural.h * LENS_PIXEL}px`,
          backgroundPosition: `${half - (physical.x + 0.5) * LENS_PIXEL}px ${
            half - (physical.y + 0.5) * LENS_PIXEL
          }px`,
        }}
      >
        <div className="lens-cross" />
      </div>
      <div className="lens-label">
        {physical.x}, {physical.y}
      </div>
    </div>
  );
}
