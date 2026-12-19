import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type Konva from "konva";
import { Circle as KCircle, Image as KImage, Layer, Rect, Stage, Transformer } from "react-konva";
import {
  ArrowLeft,
  ArrowUpToLine,
  Check,
  Circle,
  ClipboardPaste,
  Copy,
  Crop,
  FileImage,
  FolderOpen,
  Grid3x3,
  Highlighter,
  ImagePlus,
  ListOrdered,
  LoaderCircle,
  MessageSquare,
  Minus,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { api, Asset, CaptureItem, originalUrl } from "../lib/api";
import { Key, useT } from "../lib/i18n";
import { useAppState } from "../lib/settings";
import ShapeView from "./ShapeView";
import {
  CALLOUT_PAD,
  calloutFont,
  clampRect,
  COLORS,
  contrastText,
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

const TOOLS: { id: Tool; key: string; icon: typeof Square }[] = [
  { id: "select", key: "V", icon: MousePointer2 },
  { id: "arrow", key: "A", icon: MoveUpRight },
  { id: "rect", key: "R", icon: Square },
  { id: "ellipse", key: "E", icon: Circle },
  { id: "line", key: "L", icon: Minus },
  { id: "pen", key: "P", icon: Pencil },
  { id: "highlight", key: "H", icon: Highlighter },
  { id: "text", key: "T", icon: Type },
  { id: "callout", key: "K", icon: MessageSquare },
  { id: "step", key: "N", icon: ListOrdered },
  { id: "blur", key: "B", icon: Grid3x3 },
  { id: "crop", key: "C", icon: Crop },
];

/** Shapes that get resize handles. */
const RESIZABLE = new Set<Shape["type"]>(["rect", "ellipse", "blur", "callout", "image"]);
const BOX_DRAW = new Set<Tool>(["rect", "ellipse", "blur", "callout"]);

type Editing = {
  id: string | null;
  kind: "text" | "callout";
  x: number;
  y: number;
  w?: number;
  h?: number;
  text: string;
  color: string;
  width: number;
};
type Status = "idle" | "saving" | "saved" | "copied" | "error";

function makePixelated(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  // Blocks big enough that text underneath cannot be read back.
  const block = Math.max(14, Math.round(Math.max(w, h) / 90));
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.ceil(w / block));
  small.height = Math.max(1, Math.ceil(h / block));
  small.getContext("2d")!.drawImage(img, 0, 0, small.width, small.height);
  const big = document.createElement("canvas");
  big.width = w;
  big.height = h;
  const ctx = big.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, small.width * block, small.height * block);
  return big;
}

function dataUrlToBytes(url: string): Uint8Array {
  const bin = atob(url.slice(url.indexOf(",") + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Default tail for a bubble: below its left part. */
const defaultTail = (r: R) => ({ tx: r.x + r.w * 0.28, ty: r.y + r.h + Math.max(26, r.h * 0.5) });

// ---------------------------------------------------------------------------

type Props = {
  item: CaptureItem;
  /** True right after a capture. */
  fresh: boolean;
  onBack: () => void;
  onSaved: (item: CaptureItem) => void;
};

export default function Editor({ item, fresh, onBack, onSaved }: Props) {
  const t = useT();
  const { settings } = useAppState();
  const autoCopy = settings?.autoCopyEdits ?? true;

  const [hist, dispatch] = useReducer(historyReducer, {
    doc: emptyDoc(),
    past: [],
    future: [],
    rev: 0,
  });
  const doc = hist.doc;
  const docRef = useRef(doc);
  docRef.current = doc;

  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [pixelated, setPixelated] = useState<HTMLCanvasElement | null>(null);
  const [loadError, setLoadError] = useState(false);

  const [tool, setTool] = useState<Tool>("arrow");
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1].value);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraftState] = useState<Shape | null>(null);
  const draftRef = useRef<Shape | null>(null);
  const [cropDraft, setCropDraft] = useState<R | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [tailDrag, setTailDrag] = useState<{ x: number; y: number } | null>(null);
  const [insertOpen, setInsertOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(
    fresh ? (settings?.copyAfterCapture === false ? "saved" : "copied") : "idle",
  );

  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState({ w: 800, h: 600 });

  const setDraft = (d: Shape | null) => {
    draftRef.current = d;
    setDraftState(d);
  };

  const flash = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice((n) => (n === message ? null : n)), 3000);
  }, []);

  // --- load image + annotation layer -------------------------------------
  useEffect(() => {
    let cancelled = false;
    setImage(null);
    setLoadError(false);
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    const loaded = new Promise<HTMLImageElement>((resolve, reject) => {
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("load"));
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
      .catch(() => !cancelled && setLoadError(true));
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
  const zoom = Math.max(0.05, Math.min(1, (box.w - 64) / view.w, (box.h - 96) / view.h));

  // --- history helpers ------------------------------------------------------
  const commit = useCallback((next: Doc) => dispatch({ type: "set", doc: next }), []);
  const update = (id: string, patch: Partial<Shape>) =>
    commit({
      ...docRef.current,
      shapes: docRef.current.shapes.map((s) => (s.id === id ? ({ ...s, ...patch } as Shape) : s)),
    });
  const remove = (id: string) =>
    commit({ ...docRef.current, shapes: docRef.current.shapes.filter((s) => s.id !== id) });
  const add = (shape: Shape) => commit({ ...docRef.current, shapes: [...docRef.current.shapes, shape] });

  // --- export, save, copy ---------------------------------------------------
  const exportPng = useCallback((): Uint8Array | null => {
    const stage = stageRef.current;
    if (!stage || !image) return null;
    const region = docRef.current.crop ?? full;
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
  }, [full, image, view.x, view.y, zoom]);

  const save = useCallback(
    async (copy: boolean) => {
      const png = exportPng();
      if (!png) return;
      setStatus("saving");
      try {
        const saved = await api.saveEdited(item.fileName, png, copy);
        await api.saveDoc(item.fileName, JSON.stringify(docRef.current));
        setStatus(copy ? "copied" : "saved");
        onSaved(saved);
      } catch (e) {
        console.error(e);
        setStatus("error");
      }
    },
    [exportPng, item.fileName, onSaved],
  );

  // Every change: save it (and copy it, if enabled) shortly after.
  const pending = useRef(false);
  useEffect(() => {
    if (hist.rev === 0) return;
    pending.current = true;
    setStatus("saving");
    const timer = window.setTimeout(() => {
      pending.current = false;
      save(autoCopy);
    }, 450);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hist.rev]);

  const copyNow = async () => {
    if (hist.rev > 0) return save(true);
    try {
      await api.copy(item.fileName);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  };

  // --- tools -----------------------------------------------------------------
  const chooseTool = (next: Tool) => {
    setTool(next);
    setSelectedId(null);
    setInsertOpen(false);
    setCropDraft(next === "crop" ? docRef.current.crop : null);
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
      commit({ ...docRef.current, crop: clampRect(cropDraft, full.w, full.h) });
    }
    setCropDraft(null);
    setTool("select");
  };

  const resetCrop = () => {
    if (docRef.current.crop) commit({ ...docRef.current, crop: null });
    setCropDraft(null);
  };

  const bringToFront = (id: string) => {
    const shapes = docRef.current.shapes;
    const s = shapes.find((x) => x.id === id);
    if (s) commit({ ...docRef.current, shapes: [...shapes.filter((x) => x.id !== id), s] });
  };

  // --- images ----------------------------------------------------------------
  const placeAsset = (asset: Asset) => {
    const max = Math.min(view.w, view.h) * 0.6;
    const scale = Math.min(1, max / Math.max(asset.width, asset.height));
    const w = Math.round(asset.width * scale);
    const h = Math.round(asset.height * scale);
    const id = newId();
    add({
      id,
      type: "image",
      asset: asset.id,
      x: Math.round(view.x + (view.w - w) / 2),
      y: Math.round(view.y + (view.h - h) / 2),
      w,
      h,
      color,
      width,
    });
    setTool("select");
    setCropDraft(null);
    setSelectedId(id);
  };

  const insertFromClipboard = async () => {
    setInsertOpen(false);
    try {
      placeAsset(await api.assetFromClipboard());
    } catch {
      flash(t("ed.noClipboardImage"));
    }
  };

  const insertFromFile = async (file: File | undefined) => {
    setInsertOpen(false);
    if (!file) return;
    try {
      placeAsset(await api.saveAsset(new Uint8Array(await file.arrayBuffer())));
    } catch {
      flash(t("ed.notImage"));
    }
  };

  // --- text editing ----------------------------------------------------------
  const commitText = () => {
    if (!editing) return;
    const text = editing.text.replace(/\s+$/, "");
    if (editing.kind === "callout") {
      if (editing.id) update(editing.id, { text });
    } else if (editing.id) {
      if (text) update(editing.id, { text });
      else remove(editing.id);
    } else if (text) {
      add({ id: newId(), type: "text", x: editing.x, y: editing.y, text, color: editing.color, width: editing.width });
    }
    setEditing(null);
  };

  const editText = (id: string) => {
    const s = docRef.current.shapes.find((x) => x.id === id);
    if (!s) return;
    setSelectedId(null);
    if (s.type === "text") {
      setEditing({ id, kind: "text", x: s.x, y: s.y, text: s.text, color: s.color, width: s.width });
    } else if (s.type === "callout") {
      setEditing({ id, kind: "callout", x: s.x, y: s.y, w: s.w, h: s.h, text: s.text, color: s.color, width: s.width });
    }
  };

  // --- pointer ---------------------------------------------------------------
  const pointer = () => stageRef.current!.getRelativePointerPosition()!;

  const onDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    setInsertOpen(false);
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
      setEditing({ id: null, kind: "text", x: p.x, y: p.y, text: "", color, width });
      return;
    }
    if (tool === "step") {
      const n = Math.max(0, ...docRef.current.shapes.map((s) => (s.type === "step" ? s.n : 0))) + 1;
      add({ id: newId(), type: "step", x: p.x, y: p.y, n, color, width });
      return;
    }

    start.current = p;
    if (tool === "crop") {
      setCropDraft({ x: p.x, y: p.y, w: 0, h: 0 });
      return;
    }
    if (tool === "callout") e.evt.preventDefault();
    const base = { id: newId(), color, width };
    if (tool === "arrow" || tool === "line") {
      setDraft({ ...base, type: tool, points: [p.x, p.y, p.x, p.y] });
    } else if (tool === "pen" || tool === "highlight") {
      setDraft({ ...base, type: tool, points: [p.x, p.y] });
    } else if (tool === "callout") {
      const r = { x: p.x, y: p.y, w: 0, h: 0 };
      setDraft({ ...base, type: "callout", text: "", ...r, ...defaultTail(r) });
    } else if (BOX_DRAW.has(tool)) {
      setDraft({ ...base, type: tool as "rect" | "ellipse" | "blur", x: p.x, y: p.y, w: 0, h: 0 });
    }
  };

  const onMove = () => {
    const s = start.current;
    if (!s) return;
    const p = pointer();
    if (tool === "crop") {
      setCropDraft(clampRect(normalizeRect(s.x, s.y, p.x, p.y), full.w, full.h));
      return;
    }
    const d = draftRef.current;
    if (!d) return;
    switch (d.type) {
      case "arrow":
      case "line":
        return setDraft({ ...d, points: [s.x, s.y, p.x, p.y] });
      case "pen":
      case "highlight":
        return setDraft({ ...d, points: [...d.points, p.x, p.y] });
      case "callout": {
        const r = normalizeRect(s.x, s.y, p.x, p.y);
        return setDraft({ ...d, ...r, ...defaultTail(r) });
      }
      case "rect":
      case "ellipse":
      case "blur":
        return setDraft({ ...d, ...normalizeRect(s.x, s.y, p.x, p.y) });
    }
  };

  const onUp = useCallback(() => {
    if (!start.current) return;
    start.current = null;
    if (tool === "crop") return;
    let d = draftRef.current;
    setDraft(null);
    if (!d) return;

    if (d.type === "callout") {
      // A click (not a drag) makes a bubble of a comfortable size.
      if (d.w < 24 || d.h < 18) {
        const r = { x: d.x, y: d.y, w: 220, h: 84 };
        d = { ...d, ...r, ...defaultTail(r) };
      }
      add(d);
      const c = d;
      setEditing({ id: c.id, kind: "callout", x: c.x, y: c.y, w: c.w, h: c.h, text: "", color: c.color, width: c.width });
      return;
    }

    let ok = false;
    if (d.type === "arrow" || d.type === "line") {
      const [x1, y1, x2, y2] = d.points;
      ok = Math.hypot(x2 - x1, y2 - y1) > 4;
    } else if (d.type === "pen" || d.type === "highlight") {
      ok = d.points.length >= 4;
    } else if (d.type === "rect" || d.type === "ellipse" || d.type === "blur") {
      ok = d.w > 3 && d.h > 3;
    }
    if (ok) add(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  useEffect(() => {
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, [onUp]);

  const onMoved = (id: string, nx: number, ny: number, node: Konva.Node) => {
    const s = docRef.current.shapes.find((x) => x.id === id);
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
      case "callout":
        // The tail moves with the bubble.
        update(id, { x: nx, y: ny, tx: s.tx + nx - s.x, ty: s.ty + ny - s.y });
        break;
      default:
        update(id, { x: nx, y: ny });
    }
  };

  // --- transformer ------------------------------------------------------------
  const selected = doc.shapes.find((s) => s.id === selectedId) ?? null;
  useEffect(() => {
    const tr = trRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    let node: Konva.Node | undefined;
    if (selected && RESIZABLE.has(selected.type) && tool === "select") {
      node = stage.findOne(selected.type === "callout" ? `#${selected.id}-body` : `#${selected.id}`);
    }
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selected, doc, tool]);

  const onTransformEnd = (e: Konva.KonvaEventObject<Event>) => {
    const node = e.target;
    const id = node.id().replace(/-body$/, "");
    const s = docRef.current.shapes.find((x) => x.id === id);
    if (!s) return;
    const sx = node.scaleX();
    const sy = node.scaleY();
    node.scale({ x: 1, y: 1 });
    if (s.type === "ellipse") {
      const el = node as Konva.Ellipse;
      const w = el.radiusX() * 2 * sx;
      const h = el.radiusY() * 2 * sy;
      update(id, { x: node.x() - w / 2, y: node.y() - h / 2, w, h });
    } else if (s.type === "callout") {
      // The body moved inside its group; fold that back into the bubble.
      const x = s.x + node.x();
      const y = s.y + node.y();
      node.position({ x: 0, y: 0 });
      update(id, { x, y, w: Math.max(30, node.width() * sx), h: Math.max(24, node.height() * sy) });
    } else if (s.type === "rect" || s.type === "blur" || s.type === "image") {
      update(id, { x: node.x(), y: node.y(), w: node.width() * sx, h: node.height() * sy });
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
      if (mod && k === "v") return e.preventDefault(), void insertFromClipboard();
      if (mod && k === "s") return e.preventDefault(), void save(true);
      if (mod) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        remove(selectedId);
        setSelectedId(null);
        return;
      }
      if (e.key === "Enter" && tool === "crop") return applyCrop();
      if (e.key === "Enter" && selected && (selected.type === "callout" || selected.type === "text")) {
        e.preventDefault();
        return editText(selected.id);
      }
      if (e.key === "Escape") {
        if (insertOpen) return setInsertOpen(false);
        if (tool === "crop") return chooseTool("select");
        return setSelectedId(null);
      }
      const found = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (found) chooseTool(found.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // --- leaving -----------------------------------------------------------------
  const back = async () => {
    if (editing) commitText();
    if (pending.current) {
      pending.current = false;
      await save(autoCopy);
    }
    onBack();
  };

  // --- render -------------------------------------------------------------------
  const shapes = doc.shapes.filter((s) => s.id !== editing?.id || editing.kind === "callout");
  const stageW = Math.max(1, Math.round(view.w * zoom));
  const stageH = Math.max(1, Math.round(view.h * zoom));
  const cursor = tool === "select" ? "default" : tool === "text" ? "text" : "crosshair";
  const shown = doc.crop ?? full;
  const tailHandle = selected?.type === "callout" && tool === "select" && !editing ? selected : null;

  return (
    <div className="editor">
      <header className="ed-top">
        <button className="icon-btn" onClick={back} title={t("ed.back")}>
          <ArrowLeft size={18} />
        </button>
        <div className="ed-title">
          <span className="ed-name">{item.fileName.replace(/\.png$/i, "")}</span>
          <span className="ed-dims">
            {shown.w} × {shown.h} · {Math.round(zoom * 100)}%
          </span>
        </div>

        <div className="ed-history">
          <button
            className="icon-btn"
            disabled={!hist.past.length}
            onClick={() => dispatch({ type: "undo" })}
            title={`${t("ed.undo")} (Ctrl+Z)`}
          >
            <Undo2 size={18} />
          </button>
          <button
            className="icon-btn"
            disabled={!hist.future.length}
            onClick={() => dispatch({ type: "redo" })}
            title={`${t("ed.redo")} (Ctrl+Y)`}
          >
            <Redo2 size={18} />
          </button>
        </div>

        <div className="ed-actions">
          {notice ? <span className="chip error">{notice}</span> : <StatusChip status={status} />}
          <button className="icon-btn" onClick={() => api.reveal(item.fileName)} title={t("common.showInFolder")}>
            <FolderOpen size={18} />
          </button>
          <button className="btn primary" onClick={copyNow} title={`${t("common.copy")} (Ctrl+C)`}>
            <Copy size={16} /> {t("common.copy")}
          </button>
        </div>
      </header>

      <div className="ed-body">
        <nav className="ed-tools">
          {TOOLS.map((tl) => (
            <button
              key={tl.id}
              className={`tool ${tool === tl.id ? "active" : ""}`}
              onClick={() => chooseTool(tl.id)}
              title={`${t(`ed.tool.${tl.id}` as Key)} (${tl.key})`}
            >
              <tl.icon size={19} strokeWidth={2} />
            </button>
          ))}
          <span className="tool-sep" />
          <div className="insert">
            <button
              className={`tool ${insertOpen ? "active-soft" : ""}`}
              onClick={() => setInsertOpen((o) => !o)}
              title={t("ed.insertImage")}
            >
              <ImagePlus size={19} strokeWidth={2} />
            </button>
            {insertOpen && (
              <div className="menu">
                <button onClick={() => fileRef.current?.click()}>
                  <FileImage size={16} /> {t("ed.fromFile")}
                </button>
                <button onClick={insertFromClipboard}>
                  <ClipboardPaste size={16} /> {t("ed.fromClipboard")} <kbd>Ctrl+V</kbd>
                </button>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,image/bmp"
              hidden
              onChange={(e) => {
                insertFromFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        </nav>

        <div className="ed-canvas" ref={wrapRef}>
          {loadError && <div className="ed-msg">{t("ed.loadFailed")}</div>}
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
                      shape={editing?.id === s.id && s.type === "callout" ? { ...s, text: "" } : s}
                      tail={s.id === selectedId ? tailDrag : null}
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
                  {tailHandle && (
                    <KCircle
                      x={tailHandle.tx}
                      y={tailHandle.ty}
                      radius={7 / zoom}
                      fill="#ffffff"
                      stroke="#ff5a36"
                      strokeWidth={2 / zoom}
                      draggable
                      onMouseDown={(e) => (e.cancelBubble = true)}
                      onDragMove={(e) => setTailDrag({ x: e.target.x(), y: e.target.y() })}
                      onDragEnd={(e) => {
                        setTailDrag(null);
                        update(tailHandle.id, { tx: e.target.x(), ty: e.target.y() });
                      }}
                    />
                  )}
                  <Transformer
                    ref={trRef}
                    rotateEnabled={false}
                    keepRatio={selected?.type === "image"}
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
                  className={`text-input ${editing.kind}`}
                  autoFocus
                  value={editing.text}
                  placeholder={t("ed.typeHere")}
                  rows={Math.max(1, editing.text.split("\n").length)}
                  style={
                    editing.kind === "callout"
                      ? {
                          left: (editing.x - view.x + CALLOUT_PAD) * zoom,
                          top: (editing.y - view.y + CALLOUT_PAD) * zoom,
                          width: Math.max(40, ((editing.w ?? 200) - CALLOUT_PAD * 2) * zoom),
                          height: Math.max(20, ((editing.h ?? 80) - CALLOUT_PAD * 2) * zoom),
                          fontSize: calloutFont(editing.width) * zoom,
                          color: contrastText(editing.color),
                        }
                      : {
                          left: (editing.x - view.x) * zoom,
                          top: (editing.y - view.y) * zoom,
                          fontSize: textSize(editing.width) * zoom,
                          color: editing.color,
                        }
                  }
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
                {cropDraft ? `${cropDraft.w} × ${cropDraft.h}` : t("ed.cropHint")}
              </span>
              {doc.crop && (
                <button className="btn ghost" onClick={resetCrop}>
                  {t("common.reset")}
                </button>
              )}
              <button className="btn ghost" onClick={() => chooseTool("select")}>
                <X size={15} /> {t("common.cancel")}
              </button>
              <button className="btn primary" onClick={applyCrop} disabled={!cropDraft}>
                <Check size={15} /> {t("common.apply")}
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
                    title={t("ed.size", { s: w.label })}
                  >
                    <span style={{ width: 4 + w.value * 1.4, height: 4 + w.value * 1.4 }} />
                  </button>
                ))}
              </div>
              {selected && (
                <>
                  <span className="divider" />
                  <button className="icon-btn" onClick={() => bringToFront(selected.id)} title={t("ed.bringFront")}>
                    <ArrowUpToLine size={17} />
                  </button>
                  <button
                    className="icon-btn"
                    onClick={() => {
                      remove(selected.id);
                      setSelectedId(null);
                    }}
                    title={`${t("common.delete")} (Del)`}
                  >
                    <Trash2 size={17} />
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
  const t = useT();
  if (status === "idle") return null;
  if (status === "saving")
    return (
      <span className="chip">
        <LoaderCircle size={14} className="spin" /> {t("ed.saving")}
      </span>
    );
  if (status === "error") return <span className="chip error">{t("ed.error")}</span>;
  return (
    <span className="chip ok">
      <Check size={14} /> {status === "copied" ? t("ed.copied") : t("ed.saved")}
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
