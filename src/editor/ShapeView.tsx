import type Konva from "konva";
import { Arrow, Circle, Ellipse, Group, Image as KImage, Line, Rect, Text } from "react-konva";
import { Shape, stepRadius, textSize } from "./types";

type Props = {
  shape: Shape;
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
