import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type Konva from "konva";
import { Image as KImage, Layer, Rect, Stage, Transformer } from "react-konva";
import {
  ArrowLeft,
  Check,
  Circle,
  Copy,
  Crop,
  FolderOpen,
  Grid3x3,
  Highlighter,
  ListOrdered,
  LoaderCircle,
  Minus,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Redo2,
  Square,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { api, CaptureItem, originalUrl } from "../lib/api";
import ShapeView from "./ShapeView";
import {
  BoxShape,
  clampRect,
  COLORS,
  Doc,
  emptyDoc,
  newId,
  normalizeRect,
  Rect as R,
  Shape,
  textSize,
  Tool,
  WIDTHS,
} from "./types";
import "./editor.css";

// ---------------------------------------------------------------------------
// Undo history

type History = { doc: Doc; past: Doc[]; future: Doc[]; rev: number };
type Action = { type: "set"; doc: Doc } | { type: "undo" } | { type: "redo" } | { type: "load"; doc: Doc };

function historyReducer(h: History, a: Action): History {
  switch (a.type) {
    case "load":
      return { doc: a.doc, past: [], future: [], rev: 0 };
    case "set":
      return { doc: a.doc, past: [...h.past, h.doc].slice(-200), future: [], rev: h.rev + 1 };
    case "undo": {
      const prev = h.past[h.past.length - 1];
      if (!prev) return h;
      return { doc: prev, past: h.past.slice(0, -1), future: [h.doc, ...h.future], rev: h.rev + 1 };
    }
    case "redo": {
      const next = h.future[0];
      if (!next) return h;
      return { doc: next, past: [...h.past, h.doc], future: h.future.slice(1), rev: h.rev + 1 };
    }
  }
}

// ---------------------------------------------------------------------------
// Tools

const TOOLS: { id: Tool; label: string; key: string; icon: typeof Square }[] = [
  { id: "select", label: "Select & move", key: "V", icon: MousePointer2 },
  { id: "arrow", label: "Arrow", key: "A", icon: MoveUpRight },
  { id: "rect", label: "Rectangle", key: "R", icon: Square },
  { id: "ellipse", label: "Ellipse", key: "E", icon: Circle },
  { id: "line", label: "Line", key: "L", icon: Minus },
  { id: "pen", label: "Pen", key: "P", icon: Pencil },
  { id: "highlight", label: "Highlighter", key: "H", icon: Highlighter },
  { id: "text", label: "Text", key: "T", icon: Type },
  { id: "step", label: "Step number", key: "N", icon: ListOrdered },
  { id: "blur", label: "Blur / pixelate", key: "B", icon: Grid3x3 },
  { id: "crop", label: "Crop", key: "C", icon: Crop },
];

const BOX_TYPES = new Set<Shape["type"]>(["rect", "ellipse", "blur"]);

type Editing = { id: string | null; x: number; y: number; text: string; color: string; width: number };
type Status = "idle" | "saving" | "copied" | "error";

function makePixelated(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  // Blocks big enough that text underneath cannot be read back.
  const PIXEL_BLOCK = Math.max(14, Math.round(Math.max(w, h) / 90));
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.ceil(w / PIXEL_BLOCK));
  small.height = Math.max(1, Math.ceil(h / PIXEL_BLOCK));
  small.getContext("2d")!.drawImage(img, 0, 0, small.width, small.height);
  const big = document.createElement("canvas");
  big.width = w;
  big.height = h;
  const ctx = big.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, small.width * PIXEL_BLOCK, small.height * PIXEL_BLOCK);
  return big;
}

function dataUrlToBytes(url: string): Uint8Array {
  const bin = atob(url.slice(url.indexOf(",") + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------------------

type Props = {
  item: CaptureItem;
  /** True right after a capture: it is already on the clipboard. */
  fresh: boolean;
  onBack: () => void;
  onSaved: (item: CaptureItem) => void;
};

export default function Editor({ item, fresh, onBack, onSaved }: Props) {
  const [hist, dispatch] = useReducer(historyReducer, {
    doc: emptyDoc(),
    past: [],
    future: [],
    rev: 0,
  });
  const doc = hist.doc;

  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [pixelated, setPixelated] = useState<HTMLCanvasElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [tool, setTool] = useState<Tool>("arrow");
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1].value);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [cropDraft, setCropDraft] = useState<R | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [status, setStatus] = useState<Status>(fresh ? "copied" : "idle");

  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState({ w: 800, h: 600 });

  // --- load image + annotation layer -------------------------------------
  useEffect(() => {
    let cancelled = false;
    setImage(null);
    setLoadError(null);
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    const loaded = new Promise<HTMLImageElement>((resolve, reject) => {
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not load the image"));
    });
    img.src = originalUrl(item.fileName);

    Promise.all([loaded, api.loadDoc(item.fileName).catch(() => null)])
      .then(([img, raw]) => {
        if (cancelled) return;
        let loadedDoc = emptyDoc();
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as Doc;
            if (parsed && Array.isArray(parsed.shapes)) loadedDoc = parsed;
          } catch {
            /* ignore a broken layer file */
          }
        }
        dispatch({ type: "load", doc: loadedDoc });
        setImage(img);
        setPixelated(makePixelated(img));
      })
      .catch((e) => !cancelled && setLoadError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [item.fileName]);

  // --- fit to the available space -----------------------------------------
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setBox({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const full: R = useMemo(
    () => ({ x: 0, y: 0, w: image?.naturalWidth ?? 1, h: image?.naturalHeight ?? 1 }),
    [image],
  );
  const view: R = tool === "crop" || !doc.crop ? full : doc.crop;
  const zoom = Math.min(1, (box.w - 64) / view.w, (box.h - 96) / view.h);

  // --- history helpers ------------------------------------------------------
  const commit = useCallback((next: Doc) => dispatch({ type: "set", doc: next }), []);
  const update = (id: string, patch: Partial<Shape>) =>
    commit({
      ...doc,
      shapes: doc.shapes.map((s) => (s.id === id ? ({ ...s, ...patch } as Shape) : s)),
    });
  const remove = (id: string) => commit({ ...doc, shapes: doc.shapes.filter((s) => s.id !== id) });

  // --- export, save, copy ---------------------------------------------------
  const exportPng = useCallback((): Uint8Array | null => {
    const stage = stageRef.current;
    if (!stage || !image) return null;
    const region = doc.crop ?? full;
    const ui = stage.find(".ui");
    ui.forEach((n) => n.hide());
    const url = stage.toDataURL({
      x: (region.x - view.x) * zoom,
      y: (region.y - view.y) * zoom,
      width: region.w * zoom,
      height: region.h * zoom,
      pixelRatio: 1 / zoom,
      mimeType: "image/png",
    });
    ui.forEach((n) => n.show());
    return dataUrlToBytes(url);
  }, [doc.crop, full, image, view.x, view.y, zoom]);

  const docRef = useRef(doc);
  docRef.current = doc;

  const save = useCallback(async () => {
    const png = exportPng();
    if (!png) return;
    setStatus("saving");
    try {
      const saved = await api.saveEdited(item.fileName, png);
      await api.saveDoc(item.fileName, JSON.stringify(docRef.current));
      setStatus("copied");
      onSaved(saved);
    } catch (e) {
      console.error(e);
      setStatus("error");
    }
  }, [exportPng, item.fileName, onSaved]);

  // Every change: copy the result to the clipboard and save it, shortly after.
  const pending = useRef(false);
  useEffect(() => {
    if (hist.rev === 0) return;
    pending.current = true;
    setStatus("saving");
    const t = window.setTimeout(() => {
      pending.current = false;
      save();
    }, 450);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hist.rev]);

  /** Leaves the editor, saving first if a change is still waiting. */
  const back = async () => {
    if (editing) commitText();
    if (pending.current) {
      pending.current = false;
      await save();
    }
    onBack();
  };

  const copyNow = async () => {
    if (hist.rev > 0) return save();
    try {
      await api.copy(item.fileName);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  };

  // --- tools -----------------------------------------------------------------
  const chooseTool = (t: Tool) => {
    setTool(t);
    setSelectedId(null);
    setCropDraft(t === "crop" ? doc.crop : null);
  };

  const chooseColor = (c: string) => {
    setColor(c);
    if (selectedId) update(selectedId, { color: c });
  };

  const chooseWidth = (w: number) => {
    setWidth(w);
    if (selectedId) update(selectedId, { width: w });
  };

  const applyCrop = () => {
    if (cropDraft && cropDraft.w > 4 && cropDraft.h > 4) {
      commit({ ...doc, crop: clampRect(cropDraft, full.w, full.h) });
    }
    setCropDraft(null);
    setTool("select");
  };

  const resetCrop = () => {
    if (doc.crop) commit({ ...doc, crop: null });
    setCropDraft(null);
  };

  // --- text editing ----------------------------------------------------------
  const commitText = () => {
    if (!editing) return;
    const text = editing.text.replace(/\s+$/, "");
    if (editing.id) {
      if (text) update(editing.id, { text });
      else remove(editing.id);
    } else if (text) {
      commit({
        ...doc,
        shapes: [
          ...doc.shapes,
          { id: newId(), type: "text", x: editing.x, y: editing.y, text, color: editing.color, width: editing.width },
        ],
      });
    }
    setEditing(null);
  };

  const editText = (id: string) => {
    const s = doc.shapes.find((x) => x.id === id);
    if (s?.type !== "text") return;
    setSelectedId(null);
    setEditing({ id, x: s.x, y: s.y, text: s.text, color: s.color, width: s.width });
  };

  // --- pointer ---------------------------------------------------------------
  const pointer = () => stageRef.current!.getRelativePointerPosition()!;

  const onDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (e.evt.button !== 0 || editing) return;
    const p = pointer();
    const onBackground = e.target === e.target.getStage() || e.target.name() === "base";

    if (tool === "select") {
      if (onBackground) setSelectedId(null);
      return;
    }
    if (tool === "text") {
      // Keep the browser from moving focus away from the new text box.
      e.evt.preventDefault();
      setEditing({ id: null, x: p.x, y: p.y, text: "", color, width });
      return;
    }
    if (tool === "step") {
      const n = Math.max(0, ...doc.shapes.map((s) => (s.type === "step" ? s.n : 0))) + 1;
      commit({ ...doc, shapes: [...doc.shapes, { id: newId(), type: "step", x: p.x, y: p.y, n, color, width }] });
      return;
    }

    start.current = p;
    if (tool === "crop") {
      setCropDraft({ x: p.x, y: p.y, w: 0, h: 0 });
      return;
    }
    const base = { id: newId(), color, width };
    if (tool === "arrow" || tool === "line") {
      setDraft({ ...base, type: tool, points: [p.x, p.y, p.x, p.y] });
    } else if (tool === "pen" || tool === "highlight") {
      setDraft({ ...base, type: tool, points: [p.x, p.y] });
    } else if (tool === "rect" || tool === "ellipse" || tool === "blur") {
      setDraft({ ...base, type: tool, x: p.x, y: p.y, w: 0, h: 0 });
    }
  };

  const onMove = () => {
    const s = start.current;
    if (!s) return;
    const p = pointer();
    if (tool === "crop") {
      const r = normalizeRect(s.x, s.y, p.x, p.y);
      setCropDraft(clampRect(r, full.w, full.h));
      return;
    }
    setDraft((d) => {
      if (!d) return d;
      switch (d.type) {
        case "arrow":
        case "line":
          return { ...d, points: [s.x, s.y, p.x, p.y] };
        case "pen":
        case "highlight":
          return { ...d, points: [...d.points, p.x, p.y] };
        case "rect":
        case "ellipse":
        case "blur":
          return { ...d, ...normalizeRect(s.x, s.y, p.x, p.y) };
        default:
          return d;
      }
    });
  };

  const onUp = useCallback(() => {
    if (!start.current) return;
    start.current = null;
    if (tool === "crop") return;
    setDraft((d) => {
      if (!d) return null;
      let ok = false;
      if (d.type === "arrow" || d.type === "line") {
        const [x1, y1, x2, y2] = d.points;
        ok = Math.hypot(x2 - x1, y2 - y1) > 4;
      } else if (d.type === "pen" || d.type === "highlight") {
        ok = d.points.length >= 4;
      } else if (BOX_TYPES.has(d.type)) {
        const b = d as BoxShape;
        ok = b.w > 3 && b.h > 3;
      }
      if (ok) dispatch({ type: "set", doc: { ...docRef.current, shapes: [...docRef.current.shapes, d] } });
      return null;
    });
  }, [tool]);

  useEffect(() => {
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, [onUp]);

  const onMoved = (id: string, nx: number, ny: number, node: Konva.Node) => {
    const s = doc.shapes.find((x) => x.id === id);
    if (!s) return;
    switch (s.type) {
      case "arrow":
      case "line":
      case "pen":
      case "highlight":
        node.position({ x: 0, y: 0 });
        update(id, { points: s.points.map((v, i) => v + (i % 2 === 0 ? nx : ny)) });
        break;
      case "ellipse":
        update(id, { x: nx - s.w / 2, y: ny - s.h / 2 });
        break;
      default:
        update(id, { x: nx, y: ny });
    }
  };

  // --- transformer for boxes --------------------------------------------------
  const selected = doc.shapes.find((s) => s.id === selectedId) ?? null;
  useEffect(() => {
    const tr = trRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    const node = selected && BOX_TYPES.has(selected.type) ? stage.findOne(`#${selected.id}`) : null;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selected, doc]);

  const onTransformEnd = (e: Konva.KonvaEventObject<Event>) => {
    const node = e.target;
    const s = doc.shapes.find((x) => x.id === node.id());
    if (!s || !BOX_TYPES.has(s.type)) return;
    const sx = node.scaleX();
    const sy = node.scaleY();
    node.scale({ x: 1, y: 1 });
    if (s.type === "ellipse") {
      const el = node as Konva.Ellipse;
      const w = el.radiusX() * 2 * sx;
      const h = el.radiusY() * 2 * sy;
      update(s.id, { x: node.x() - w / 2, y: node.y() - h / 2, w, h });
    } else {
      update(s.id, { x: node.x(), y: node.y(), w: node.width() * sx, h: node.height() * sy });
    }
  };

  // --- keyboard ----------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z" && !e.shiftKey) return e.preventDefault(), dispatch({ type: "undo" });
      if (mod && (k === "y" || (k === "z" && e.shiftKey))) return e.preventDefault(), dispatch({ type: "redo" });
      if (mod && k === "c") return e.preventDefault(), void copyNow();
      if (mod && k === "s") return e.preventDefault(), void save();
      if (mod) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        remove(selectedId);
        setSelectedId(null);
        return;
      }
      if (e.key === "Enter" && tool === "crop") return applyCrop();
      if (e.key === "Escape") {
        if (tool === "crop") return chooseTool("select");
        return setSelectedId(null);
      }
      const t = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (t) chooseTool(t.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // --- render -------------------------------------------------------------------
  const shapes = doc.shapes.filter((s) => s.id !== editing?.id);
  const stageW = Math.max(1, Math.round(view.w * zoom));
  const stageH = Math.max(1, Math.round(view.h * zoom));
  const cursor = tool === "select" ? "default" : tool === "text" ? "text" : "crosshair";

  return (
    <div className="editor">
      <header className="ed-top">
        <button className="icon-btn" onClick={back} title="Back to library">
          <ArrowLeft size={18} />
        </button>
        <div className="ed-title">
          <span className="ed-name">{item.fileName.replace(/\.png$/i, "")}</span>
          <span className="ed-dims">
            {(doc.crop ?? full).w} × {(doc.crop ?? full).h} · {Math.round(zoom * 100)}%
          </span>
        </div>

        <div className="ed-history">
          <button className="icon-btn" disabled={!hist.past.length} onClick={() => dispatch({ type: "undo" })} title="Undo (Ctrl+Z)">
            <Undo2 size={18} />
          </button>
          <button className="icon-btn" disabled={!hist.future.length} onClick={() => dispatch({ type: "redo" })} title="Redo (Ctrl+Y)">
            <Redo2 size={18} />
          </button>
        </div>

        <div className="ed-actions">
          <StatusChip status={status} />
          <button className="icon-btn" onClick={() => api.reveal(item.fileName)} title="Show in folder">
            <FolderOpen size={18} />
          </button>
          <button className="btn primary" onClick={copyNow} title="Copy (Ctrl+C)">
            <Copy size={16} /> Copy
          </button>
        </div>
      </header>

      <div className="ed-body">
        <nav className="ed-tools">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={`tool ${tool === t.id ? "active" : ""}`}
              onClick={() => chooseTool(t.id)}
              title={`${t.label} (${t.key})`}
            >
              <t.icon size={19} strokeWidth={2} />
            </button>
          ))}
        </nav>

        <div className="ed-canvas" ref={wrapRef}>
          {loadError && <div className="ed-msg">{loadError}</div>}
          {!image && !loadError && (
            <div className="ed-msg">
              <LoaderCircle className="spin" size={22} />
            </div>
          )}

          {image && (
            <div className="stage-wrap" style={{ width: stageW, height: stageH, cursor }}>
              <Stage
                ref={stageRef}
                width={stageW}
                height={stageH}
                scaleX={zoom}
                scaleY={zoom}
                x={-view.x * zoom}
                y={-view.y * zoom}
                onMouseDown={onDown}
                onMouseMove={onMove}
              >
                <Layer>
                  <KImage image={image} name="base" />
                  {shapes.map((s) => (
                    <ShapeView
                      key={s.id}
                      shape={s}
                      pixelated={pixelated}
                      draggable={tool === "select"}
                      onSelect={setSelectedId}
                      onEditText={editText}
                      onMoved={onMoved}
                    />
                  ))}
                  {draft && <ShapeView shape={draft} pixelated={pixelated} draggable={false} />}
                </Layer>
                <Layer name="ui">
                  {tool === "crop" && cropDraft && <CropMask crop={cropDraft} full={full} zoom={zoom} />}
                  <Transformer
                    ref={trRef}
                    rotateEnabled={false}
                    keepRatio={false}
                    ignoreStroke
                    anchorSize={9}
                    anchorCornerRadius={2}
                    borderStroke="#ff5a36"
                    anchorStroke="#ff5a36"
                    onTransformEnd={onTransformEnd}
                  />
                </Layer>
              </Stage>

              {editing && (
                <textarea
                  className="text-input"
                  autoFocus
                  value={editing.text}
                  placeholder="Type…"
                  rows={Math.max(1, editing.text.split("\n").length)}
                  style={{
                    left: (editing.x - view.x) * zoom,
                    top: (editing.y - view.y) * zoom,
                    fontSize: textSize(editing.width) * zoom,
                    color: editing.color,
                  }}
                  onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                  onBlur={commitText}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      commitText();
                    }
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              )}
            </div>
          )}

          {image && tool === "crop" && (
            <div className="float-bar">
              <span className="muted">
                {cropDraft ? `${cropDraft.w} × ${cropDraft.h}` : "Drag to choose the area to keep"}
              </span>
              {doc.crop && (
                <button className="btn ghost" onClick={resetCrop}>
                  Reset
                </button>
              )}
              <button className="btn ghost" onClick={() => chooseTool("select")}>
                <X size={15} /> Cancel
              </button>
              <button className="btn primary" onClick={applyCrop} disabled={!cropDraft}>
                <Check size={15} /> Apply
              </button>
            </div>
          )}

          {image && tool !== "crop" && (
            <div className="float-bar">
              <div className="swatches">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    className={`swatch ${color === c ? "active" : ""}`}
                    style={{ background: c }}
                    onClick={() => chooseColor(c)}
                    title={c}
                  />
                ))}
              </div>
              <span className="divider" />
              <div className="widths">
                {WIDTHS.map((w) => (
                  <button
                    key={w.value}
                    className={`width ${width === w.value ? "active" : ""}`}
                    onClick={() => chooseWidth(w.value)}
                    title={`Size ${w.label}`}
                  >
                    <span style={{ width: 4 + w.value * 1.4, height: 4 + w.value * 1.4 }} />
                  </button>
                ))}
              </div>
              {selected && (
                <>
                  <span className="divider" />
                  <button
                    className="btn ghost"
                    onClick={() => {
                      remove(selected.id);
                      setSelectedId(null);
                    }}
                  >
                    Delete
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatusChip({ status }: { status: Status }) {
  if (status === "idle") return null;
  if (status === "saving")
    return (
      <span className="chip">
        <LoaderCircle size={14} className="spin" /> Saving…
      </span>
    );
  if (status === "error") return <span className="chip error">Could not save</span>;
  return (
    <span className="chip ok">
      <Check size={14} /> Copied to clipboard
    </span>
  );
}

/** Darkens everything outside the crop area. */
function CropMask({ crop, full, zoom }: { crop: R; full: R; zoom: number }) {
  const shade = "rgba(0,0,0,0.55)";
  return (
    <>
      <Rect x={0} y={0} width={full.w} height={crop.y} fill={shade} listening={false} />
      <Rect x={0} y={crop.y + crop.h} width={full.w} height={full.h - crop.y - crop.h} fill={shade} listening={false} />
      <Rect x={0} y={crop.y} width={crop.x} height={crop.h} fill={shade} listening={false} />
      <Rect x={crop.x + crop.w} y={crop.y} width={full.w - crop.x - crop.w} height={crop.h} fill={shade} listening={false} />
      <Rect
        x={crop.x}
        y={crop.y}
        width={crop.w}
        height={crop.h}
        stroke="#ffffff"
        strokeWidth={1.5 / zoom}
        dash={[6 / zoom, 4 / zoom]}
        listening={false}
      />
    </>
  );
}
