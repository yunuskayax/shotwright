export type Tool =
  | "select"
  | "arrow"
  | "rect"
  | "ellipse"
  | "line"
  | "pen"
  | "highlight"
  | "text"
  | "step"
  | "blur"
  | "crop";

export type Rect = { x: number; y: number; w: number; h: number };

type Base = { id: string; color: string; width: number };

export type LineShape = Base & { type: "arrow" | "line"; points: number[] };
export type BoxShape = Base & { type: "rect" | "ellipse" | "blur" } & Rect;
export type StrokeShape = Base & { type: "pen" | "highlight"; points: number[] };
export type TextShape = Base & { type: "text"; x: number; y: number; text: string };
export type StepShape = Base & { type: "step"; x: number; y: number; n: number };

export type Shape = LineShape | BoxShape | StrokeShape | TextShape | StepShape;

/** Everything the user did to a capture; saved next to it so it stays editable. */
export type Doc = { version: 1; shapes: Shape[]; crop: Rect | null };

export const emptyDoc = (): Doc => ({ version: 1, shapes: [], crop: null });

export const COLORS = [
  "#ff5a36",
  "#ef4444",
  "#f59e0b",
  "#22c55e",
  "#3b82f6",
  "#a855f7",
  "#ffffff",
  "#111111",
];

export const WIDTHS = [
  { label: "S", value: 2 },
  { label: "M", value: 4 },
  { label: "L", value: 7 },
  { label: "XL", value: 12 },
];

export const textSize = (width: number) => 14 + width * 3;
export const stepRadius = (width: number) => 11 + width * 1.6;

let counter = 0;
export const newId = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): Rect {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

export function clampRect(r: Rect, w: number, h: number): Rect {
  const x = Math.max(0, Math.min(r.x, w));
  const y = Math.max(0, Math.min(r.y, h));
  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(Math.max(1, Math.min(r.w, w - x))),
    h: Math.round(Math.max(1, Math.min(r.h, h - y))),
  };
}
