"use client";

import { Brush, Eraser, Redo2, Undo2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";

import { IconButton } from "@/components/ui";
import {
  BRUSH_SIZES,
  CANVAS_SIZE,
  clearDrawing,
  commitStroke,
  createDrawingHistory,
  createStroke,
  DEFAULT_BRUSH_SIZE,
  DEFAULT_DRAWING_COLOR,
  DRAWING_BACKGROUND_COLOR,
  DRAWING_COLORS,
  finishStroke,
  redoDrawingChange,
  type BrushSize,
  type DrawingColor,
  type DrawingHistory,
  type DrawingPoint,
  type DrawingStroke,
  undoDrawingChange,
} from "@/domain/drawing";

const colorLabels: Record<DrawingColor, string> = {
  "#111827": "black",
  "#6b7280": "gray",
  "#ef4444": "red",
  "#f97316": "orange",
  "#eab308": "yellow",
  "#22c55e": "green",
  "#2563eb": "blue",
  "#7c3aed": "purple",
};

export type DrawingBoardHandle = {
  exportPng: () => Promise<Blob | null>;
};

type ActiveStroke = {
  context: CanvasRenderingContext2D;
  pointerId: number;
  rect: DOMRect;
  stroke: DrawingStroke;
};

let fallbackStrokeId = 0;

export function DrawingBoard({
  disabled = false,
  onReadyChange,
  ref,
}: {
  disabled?: boolean;
  onReadyChange?: (ready: boolean) => void;
  ref?: Ref<DrawingBoardHandle>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<ActiveStroke | null>(null);
  const [brushSize, setBrushSize] = useState<BrushSize>(DEFAULT_BRUSH_SIZE);
  const [color, setColor] = useState<DrawingColor>(DEFAULT_DRAWING_COLOR);
  const [history, setHistory] = useState(createDrawingHistory);
  const ready = history.strokes.length > 0;

  useImperativeHandle(
    ref,
    () => ({
      async exportPng() {
        const canvas = canvasRef.current;
        if (!canvas || !ready || activeStrokeRef.current) return null;
        return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      },
    }),
    [ready],
  );

  useEffect(() => {
    onReadyChange?.(ready);
  }, [onReadyChange, ready]);

  useLayoutEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (context) fillPaper(context);
  }, []);

  useEffect(() => {
    function refreshBounds() {
      const active = activeStrokeRef.current;
      if (active) active.rect = active.context.canvas.getBoundingClientRect();
    }
    window.addEventListener("resize", refreshBounds);
    return () => window.removeEventListener("resize", refreshBounds);
  }, []);

  const cancelStroke = useCallback(() => {
    const active = activeStrokeRef.current;
    if (!active) return;

    activeStrokeRef.current = null;
    const { context, pointerId } = active;
    if (context.canvas.hasPointerCapture(pointerId)) {
      context.canvas.releasePointerCapture(pointerId);
    }
    renderDrawing(context, history.strokes);
  }, [history.strokes]);

  useLayoutEffect(() => {
    if (disabled) cancelStroke();
  }, [cancelStroke, disabled]);

  const changeHistory = useCallback(
    (change: (current: DrawingHistory) => DrawingHistory) => {
      if (disabled || activeStrokeRef.current) return;
      const next = change(history);
      const context = canvasRef.current?.getContext("2d");
      if (context && next !== history) {
        renderDrawing(context, next.strokes);
        setHistory(next);
      }
    },
    [disabled, history],
  );

  useEffect(() => {
    if (disabled) return;
    function handleShortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        !(event.metaKey || event.ctrlKey) ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest("input, textarea, select")))
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key !== "z" && !(event.ctrlKey && key === "y")) return;
      event.preventDefault();
      changeHistory(key === "y" || event.shiftKey ? redoDrawingChange : undoDrawingChange);
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [changeHistory, disabled]);

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (disabled || activeStrokeRef.current || event.button !== 0) return;
    const canvas = event.currentTarget;
    const context = canvas.getContext("2d");
    if (!context) return;

    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const rect = canvas.getBoundingClientRect();
    const startedAt = Date.now();
    const stroke = createStroke({
      color,
      id: createStrokeId(),
      point: pointFromEvent(event, rect, startedAt),
      startedAt,
      width: brushSize,
    });
    activeStrokeRef.current = { context, pointerId: event.pointerId, rect, stroke };
    startStroke(context, stroke);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const active = activeStrokeRef.current;
    if (disabled || active?.pointerId !== event.pointerId) return;
    event.preventDefault();
    // Only the private draft is mutable. commitStroke snapshots it for undo/redo.
    const { points } = active.stroke;
    points.push(pointFromEvent(event, active.rect, Date.now()));
    drawSegment(active.context, points, points.length - 1);
  }

  function endActiveStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const active = activeStrokeRef.current;
    if (disabled || active?.pointerId !== event.pointerId) return;

    // Pointer up releases capture automatically. Ignore its subsequent lost event.
    activeStrokeRef.current = null;
    const { context, stroke } = active;
    drawSegment(context, stroke.points, stroke.points.length);
    const finished = finishStroke(stroke, Date.now());
    setHistory((current) => commitStroke(current, finished));
  }

  function handlePointerCancel(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (activeStrokeRef.current?.pointerId === event.pointerId) cancelStroke();
  }

  return (
    <div className="grid min-w-0 gap-3">
      <div
        className="flex min-w-0 flex-wrap items-center justify-between gap-2"
        data-testid="drawing-toolbar"
      >
        <div className="flex items-center gap-1 sm:gap-2">
          <IconButton
            aria-pressed="true"
            className="border-transparent bg-[var(--app-ink)] text-[var(--app-cream)] hover:bg-[var(--app-ink-hover)] hover:text-[var(--app-cream)]"
            disabled={disabled}
            label="Brush tool"
          >
            <Brush size={17} />
          </IconButton>
          <IconButton
            disabled={disabled || !history.canUndo}
            label="Undo stroke"
            onClick={() => changeHistory(undoDrawingChange)}
          >
            <Undo2 size={17} />
          </IconButton>
          <IconButton
            disabled={disabled || !history.canRedo}
            label="Redo stroke"
            onClick={() => changeHistory(redoDrawingChange)}
          >
            <Redo2 size={17} />
          </IconButton>
          <IconButton
            disabled={disabled || !ready}
            label="Clear drawing"
            onClick={() => changeHistory(clearDrawing)}
          >
            <Eraser size={17} />
          </IconButton>
        </div>

        <div className="flex items-center gap-1 sm:gap-2">
          {BRUSH_SIZES.map((size) => (
            <button
              aria-label={`${size}px brush`}
              aria-pressed={brushSize === size}
              className={`inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-[9px] border-[1.5px] text-sm font-medium transition-[background-color,color,scale] focus-visible:outline-2 focus-visible:outline-[var(--app-accent)] active:scale-[0.96] disabled:opacity-60 sm:px-3 ${
                brushSize === size
                  ? "border-transparent bg-[var(--app-ink)] text-[var(--app-cream)]"
                  : "border-[var(--app-border)] bg-white text-[var(--app-muted)] hover:bg-[var(--app-soft)]"
              }`}
              disabled={disabled}
              key={size}
              onClick={() => setBrushSize(size)}
              title={`${size}px brush`}
              type="button"
            >
              <span
                aria-hidden
                className="rounded-full bg-current"
                style={{ width: size, height: size }}
              />
              <span className="hidden sm:inline">{size}px</span>
            </button>
          ))}
        </div>

        <div className="grid w-full min-w-0 grid-cols-8 lg:w-80">
          {DRAWING_COLORS.map((swatch) => (
            <button
              aria-label={`Use ${colorLabels[swatch]}`}
              aria-pressed={color === swatch}
              className="group grid h-10 min-w-0 place-items-center rounded-lg transition-transform focus-visible:outline-2 focus-visible:outline-[var(--app-accent)] active:scale-[0.96] disabled:opacity-60"
              disabled={disabled}
              key={swatch}
              onClick={() => setColor(swatch)}
              type="button"
            >
              <span
                aria-hidden
                className="h-6 w-6 rounded-full ring-[var(--app-ink)] ring-offset-2 ring-offset-[var(--paper)] transition-transform group-hover:scale-110 group-aria-pressed:ring-2"
                style={{ backgroundColor: swatch }}
              />
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[var(--app-muted)] tabular-nums">
        <output data-testid="drawing-status" id="drawing-canvas-status">
          {history.strokes.length} {history.strokes.length === 1 ? "stroke" : "strokes"}
        </output>
        <output
          data-mime-type={ready ? "image/png" : undefined}
          data-testid="drawing-export-status"
        >
          {ready ? `PNG ready - ${CANVAS_SIZE.width}x${CANVAS_SIZE.height}` : "PNG waiting"}
        </output>
      </div>

      <div
        aria-label="Drawing canvas"
        className="aspect-[4/3] w-full min-w-0 touch-none select-none overscroll-contain rounded-[14px] border-[1.5px] border-[var(--app-border)] bg-[var(--paper)] p-2 shadow-inner sm:p-4"
        data-testid="drawing-canvas"
        role="img"
      >
        <canvas
          aria-describedby="drawing-canvas-status"
          aria-label="Drawing surface"
          className="h-full w-full touch-none rounded-md bg-[var(--paper)]"
          data-testid="drawing-canvas-element"
          height={CANVAS_SIZE.height}
          onLostPointerCapture={endActiveStroke}
          onPointerCancel={handlePointerCancel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endActiveStroke}
          ref={canvasRef}
          width={CANVAS_SIZE.width}
        />
      </div>
    </div>
  );
}

function pointFromEvent(
  event: ReactPointerEvent<HTMLCanvasElement>,
  rect: DOMRect,
  timestamp: number,
): DrawingPoint {
  const pressure = event.pressure > 0 && event.pressure < 1 ? event.pressure : undefined;

  return {
    ...(pressure === undefined ? {} : { pressure }),
    t: timestamp,
    x: clamp(((event.clientX - rect.left) / rect.width) * CANVAS_SIZE.width, 0, CANVAS_SIZE.width),
    y: clamp(
      ((event.clientY - rect.top) / rect.height) * CANVAS_SIZE.height,
      0,
      CANVAS_SIZE.height,
    ),
  };
}

function fillPaper(context: CanvasRenderingContext2D) {
  context.fillStyle = DRAWING_BACKGROUND_COLOR;
  context.fillRect(0, 0, CANVAS_SIZE.width, CANVAS_SIZE.height);
}

function renderDrawing(context: CanvasRenderingContext2D, strokes: DrawingStroke[]) {
  fillPaper(context);
  for (const stroke of strokes) {
    startStroke(context, stroke);
    for (let index = 1; index <= stroke.points.length; index++) {
      drawSegment(context, stroke.points, index);
    }
  }
}

function startStroke(context: CanvasRenderingContext2D, stroke: DrawingStroke) {
  const first = stroke.points[0];
  if (!first) return;

  context.lineCap = "round";
  context.strokeStyle = stroke.color;
  context.fillStyle = stroke.color;
  context.lineWidth = stroke.width;
  context.beginPath();
  context.arc(first.x, first.y, stroke.width / 2, 0, Math.PI * 2);
  context.fill();
}

// Draw only through the latest midpoint. At lift-off, finish the last half
// segment with a straight line. History replay uses the same path as live ink.
function drawSegment(context: CanvasRenderingContext2D, points: DrawingPoint[], index: number) {
  const previous = points[index - 2];
  const current = points[index - 1];
  const next = points[index];
  if (!current || (!previous && !next)) return;

  context.beginPath();
  if (previous) {
    context.moveTo((previous.x + current.x) / 2, (previous.y + current.y) / 2);
  } else {
    context.moveTo(current.x, current.y);
  }
  if (next) {
    const x = (current.x + next.x) / 2;
    const y = (current.y + next.y) / 2;
    if (previous) context.quadraticCurveTo(current.x, current.y, x, y);
    else context.lineTo(x, y);
  } else {
    context.lineTo(current.x, current.y);
  }
  context.stroke();
}

function createStrokeId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  fallbackStrokeId += 1;
  return `stroke-${Date.now()}-${fallbackStrokeId}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}
