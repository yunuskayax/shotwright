import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useT, withNodes } from "../lib/i18n";
import { useAppState } from "../lib/settings";
import "./overlay.css";

type Point = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };

/** Each physical pixel is drawn this many CSS pixels wide in the magnifier. */
const LENS_PIXEL = 8;
const LENS_SIZE = 128;
/** Drags smaller than this (CSS px) count as a click, not a selection. */
const MIN_DRAG = 3;

function monitorIndex(): number {
  const query = window.location.hash.split("?")[1] ?? "";
  return Number(new URLSearchParams(query).get("m") ?? 0);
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
  const src = useRef(convertFileSrc(`frozen/${monitor}`, "shot")).current;
  const imgRef = useRef<HTMLImageElement>(null);

  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [cursor, setCursor] = useState<Point | null>(null);
  const [anchor, setAnchor] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);

  /** CSS px → physical px of the frozen image. */
  const scale = natural.w ? natural.w / window.innerWidth : 1;
  const toPhysical = (v: number) => Math.round(v * scale);

  const selection = anchor && cursor ? normalize(anchor, cursor) : null;

  const finish = useCallback(
    async (rect: Rect) => {
      if (busy) return;
      setBusy(true);
      try {
        await invoke("finish_capture", {
          monitor,
          x: toPhysical(rect.x),
          y: toPhysical(rect.y),
          width: Math.max(1, toPhysical(rect.w)),
          height: Math.max(1, toPhysical(rect.h)),
        });
      } catch (e) {
        console.error(e);
        await invoke("cancel_capture");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busy, monitor, scale],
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
    if (rect.w >= MIN_DRAG && rect.h >= MIN_DRAG) finish(rect);
  };

  return (
    <div
      className="overlay"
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
      ) : (
        <div className="dim" />
      )}

      {cursor && !selection && (
        <>
          <div className="guide guide-x" style={{ top: cursor.y }} />
          <div className="guide guide-y" style={{ left: cursor.x }} />
        </>
      )}

      {showMagnifier && cursor && natural.w > 0 && !busy && (
        <Magnifier
          src={src}
          cursor={cursor}
          physical={{ x: toPhysical(cursor.x), y: toPhysical(cursor.y) }}
          natural={natural}
        />
      )}

      {!anchor && !busy && (
        <div className="help">
          {withNodes(t("ov.help"), { enter: <kbd>Enter</kbd>, esc: <kbd>Esc</kbd> })}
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
