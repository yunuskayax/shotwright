import { useEffect, useState } from "react";
import type Konva from "konva";
import { Arrow, Circle, Ellipse, Group, Image as KImage, Line, Rect, Shape as KShape, Text } from "react-konva";
import { assetUrl } from "../lib/api";
import {
  CALLOUT_PAD,
  CalloutShape,
  calloutFont,
  contrastText,
  Shape,
  stepRadius,
  textSize,
} from "./types";

/** Loaded editor images, shared by every shape that shows them. */
const assetCache = new Map<string, HTMLImageElement>();

function useAsset(id: string): HTMLImageElement | null {
  const [img, setImg] = useState(() => {
    const cached = assetCache.get(id);
    return cached?.complete ? cached : null;
  });
  useEffect(() => {
    if (img) return;
    const el = assetCache.get(id) ?? new window.Image();
    if (!assetCache.has(id)) {
      el.crossOrigin = "anonymous";
      el.src = assetUrl(id);
      assetCache.set(id, el);
    }
    if (el.complete && el.naturalWidth) setImg(el);
    else el.addEventListener("load", () => setImg(el), { once: true });
  }, [id, img]);
  return img;
}

function AssetImage(props: Omit<Konva.ImageConfig, "image"> & { asset: string }) {
  const img = useAsset(props.asset);
  // Render the node even before the picture loads, so it can be selected.
  return <KImage {...props} image={img ?? undefined} />;
}

/** Draws the bubble body and its tail as one path, in local coordinates. */
function bubblePath(ctx: Konva.Context, s: CalloutShape, tx: number, ty: number) {
  const { w, h } = s;
  const r = Math.min(14, w / 4, h / 4);
  const lx = tx - s.x;
  const ly = ty - s.y;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(w, 0, w, h, r);
  ctx.arcTo(w, h, 0, h, r);
  ctx.arcTo(0, h, 0, 0, r);
  ctx.arcTo(0, 0, w, 0, r);
  ctx.closePath();

  // The tail leaves the side facing its tip.
  const inside = lx > 0 && lx < w && ly > 0 && ly < h;
  if (!inside) {
    const half = Math.max(8, Math.min(w, h) * 0.14);
    const cx = Math.min(Math.max(lx, r + half), w - r - half);
    const cy = Math.min(Math.max(ly, r + half), h - r - half);
    const dx = lx < 0 ? -lx : lx > w ? lx - w : 0;
    const dy = ly < 0 ? -ly : ly > h ? ly - h : 0;
    // Same path as the body (no beginPath), so both fill as one shape.
    ctx.moveTo(lx, ly);
    if (dy >= dx) {
      const y = ly > h ? h - 1 : 1;
      ctx.lineTo(cx - half, y);
      ctx.lineTo(cx + half, y);
    } else {
      const x = lx > w ? w - 1 : 1;
      ctx.lineTo(x, cy - half);
      ctx.lineTo(x, cy + half);
    }
    ctx.closePath();
  }
}

type Props = {
  shape: Shape;
  /** Live tail position while its handle is dragged. */
  tail?: { x: number; y: number } | null;
  /** Pixelated copy of the base image, used by blur boxes. */
  pixelated: HTMLCanvasElement | null;
  draggable: boolean;
  onSelect?: (id: string) => void;
  onEditText?: (id: string) => void;
  onMoved?: (id: string, dx: number, dy: number, node: Konva.Node) => void;
};

const FONT = '"Segoe UI", Inter, system-ui, sans-serif';

/** Draws one annotation. All coordinates are image pixels. */
export default function ShapeView({
  shape: s,
  tail,
  pixelated,
  draggable,
  onSelect,
  onEditText,
  onMoved,
}: Props) {
  const common = {
    id: s.id,
    name: "shape",
    draggable,
    onMouseDown: (e: Konva.KonvaEventObject<MouseEvent>) => {
      if (!draggable) return;
      e.cancelBubble = true;
      onSelect?.(s.id);
    },
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => {
      onMoved?.(s.id, e.target.x(), e.target.y(), e.target);
    },
  };

  switch (s.type) {
    case "arrow":
      return (
        <Arrow
          {...common}
          points={s.points}
          stroke={s.color}
          fill={s.color}
          strokeWidth={s.width}
          pointerLength={s.width * 3 + 8}
          pointerWidth={s.width * 3 + 8}
          lineCap="round"
          lineJoin="round"
          hitStrokeWidth={Math.max(14, s.width + 10)}
          shadowColor="rgba(0,0,0,0.35)"
          shadowBlur={4}
          shadowOffsetY={1}
        />
      );
    case "line":
      return (
        <Line
          {...common}
          points={s.points}
          stroke={s.color}
          strokeWidth={s.width}
          lineCap="round"
          hitStrokeWidth={Math.max(14, s.width + 10)}
        />
      );
    case "pen":
      return (
        <Line
          {...common}
          points={s.points}
          stroke={s.color}
          strokeWidth={s.width}
          tension={0.4}
          lineCap="round"
          lineJoin="round"
          hitStrokeWidth={Math.max(14, s.width + 10)}
        />
      );
    case "highlight":
      return (
        <Line
          {...common}
          points={s.points}
          stroke={s.color}
          strokeWidth={s.width * 4 + 10}
          opacity={0.4}
          lineCap="round"
          lineJoin="round"
          globalCompositeOperation="multiply"
        />
      );
    case "rect":
      return (
        <Rect
          {...common}
          x={s.x}
          y={s.y}
          width={s.w}
          height={s.h}
          stroke={s.color}
          strokeWidth={s.width}
          cornerRadius={Math.min(6, s.width)}
          strokeScaleEnabled={false}
          hitStrokeWidth={Math.max(14, s.width + 10)}
          fillEnabled={false}
        />
      );
    case "ellipse":
      return (
        <Ellipse
          {...common}
          x={s.x + s.w / 2}
          y={s.y + s.h / 2}
          radiusX={s.w / 2}
          radiusY={s.h / 2}
          stroke={s.color}
          strokeWidth={s.width}
          strokeScaleEnabled={false}
          hitStrokeWidth={Math.max(14, s.width + 10)}
          fillEnabled={false}
        />
      );
    case "blur":
      return pixelated ? (
        <KImage
          {...common}
          image={pixelated}
          x={s.x}
          y={s.y}
          width={s.w}
          height={s.h}
          crop={{ x: s.x, y: s.y, width: s.w, height: s.h }}
        />
      ) : null;
    case "text":
      return (
        <Text
          {...common}
          x={s.x}
          y={s.y}
          text={s.text}
          fontSize={textSize(s.width)}
          fontFamily={FONT}
          fontStyle="bold"
          fill={s.color}
          stroke={s.color === "#111111" ? "#ffffff" : "#000000"}
          strokeWidth={Math.max(1, textSize(s.width) / 14)}
          fillAfterStrokeEnabled
          lineHeight={1.2}
          onDblClick={() => onEditText?.(s.id)}
        />
      );
    case "image":
      return <AssetImage {...common} asset={s.asset} x={s.x} y={s.y} width={s.w} height={s.h} />;
    case "callout": {
      const tx = tail?.x ?? s.tx;
      const ty = tail?.y ?? s.ty;
      const font = calloutFont(s.width);
      return (
        <Group {...common} x={s.x} y={s.y} onDblClick={() => onEditText?.(s.id)}>
          <KShape
            id={`${s.id}-body`}
            width={s.w}
            height={s.h}
            fill={s.color}
            shadowColor="rgba(0,0,0,0.3)"
            shadowBlur={8}
            shadowOffsetY={2}
            sceneFunc={(ctx, shape) => {
              // Two sub-paths (body, tail) filled together, so one shadow.
              ctx.beginPath();
              bubblePath(ctx, s, tx, ty);
              ctx.fillShape(shape);
            }}
            hitFunc={(ctx, shape) => {
              ctx.beginPath();
              ctx.rect(0, 0, s.w, s.h);
              ctx.fillShape(shape);
            }}
          />
          <Text
            x={CALLOUT_PAD}
            y={CALLOUT_PAD}
            width={Math.max(1, s.w - CALLOUT_PAD * 2)}
            height={Math.max(1, s.h - CALLOUT_PAD * 2)}
            text={s.text}
            fontSize={font}
            fontFamily={FONT}
            fontStyle="600"
            lineHeight={1.25}
            align="center"
            verticalAlign="middle"
            fill={contrastText(s.color)}
            listening={false}
          />
        </Group>
      );
    }
    case "step": {
      const r = stepRadius(s.width);
      const light = s.color === "#ffffff";
      return (
        <Group {...common} x={s.x} y={s.y}>
          <Circle
            radius={r}
            fill={s.color}
            stroke="#ffffff"
            strokeWidth={2}
            shadowColor="rgba(0,0,0,0.35)"
            shadowBlur={4}
            shadowOffsetY={1}
          />
          <Text
            text={String(s.n)}
            width={r * 2}
            height={r * 2}
            offsetX={r}
            offsetY={r}
            align="center"
            verticalAlign="middle"
            fontSize={r * 1.15}
            fontFamily={FONT}
            fontStyle="bold"
            fill={light ? "#111111" : "#ffffff"}
            listening={false}
          />
        </Group>
      );
    }
  }
}
