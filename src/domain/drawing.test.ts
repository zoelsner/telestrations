import { describe, expect, it } from "vitest";

import {
  CANVAS_SIZE,
  clearDrawing,
  commitStroke,
  createDrawingHistory,
  createStroke,
  redoDrawingChange,
  undoDrawingChange,
} from "./drawing";

describe("drawing domain", () => {
  it("uses a stable canvas coordinate space for exported drawings", () => {
    expect(CANVAS_SIZE).toEqual({ width: 960, height: 720 });
  });

  it("tracks strokes through undo, redo, and undo-safe clear", () => {
    const stroke = createStroke({
      color: "#111827",
      id: "stroke-1",
      point: { x: 120, y: 140, t: 10 },
      startedAt: 10,
      width: 8,
    });

    const withStroke = commitStroke(createDrawingHistory(), stroke);
    expect(withStroke.strokes).toHaveLength(1);
    expect(withStroke.canUndo).toBe(true);
    expect(withStroke.canRedo).toBe(false);

    const undone = undoDrawingChange(withStroke);
    expect(undone.strokes).toHaveLength(0);
    expect(undone.canUndo).toBe(false);
    expect(undone.canRedo).toBe(true);

    const redone = redoDrawingChange(undone);
    expect(redone.strokes).toHaveLength(1);
    expect(redone.canUndo).toBe(true);
    expect(redone.canRedo).toBe(false);

    const cleared = clearDrawing(redone);
    expect(cleared.strokes).toHaveLength(0);
    expect(cleared.canUndo).toBe(true);

    const restored = undoDrawingChange(cleared);
    expect(restored.strokes).toHaveLength(1);
  });

  it("isolates committed strokes from subsequent caller mutations while preserving undo snapshots", () => {
    const firstStroke = createStroke({
      color: "#111827",
      id: "stroke-1",
      point: { x: 10, y: 20, t: 1 },
      startedAt: 1,
      width: 4,
    });
    const afterFirst = commitStroke(createDrawingHistory(), firstStroke);

    // Mutate the original stroke object after committing it.
    firstStroke.points.push({ x: 999, y: 999, t: 2 });

    const secondStroke = createStroke({
      color: "#ef4444",
      id: "stroke-2",
      point: { x: 30, y: 40, t: 3 },
      startedAt: 3,
      width: 8,
    });
    const afterSecond = commitStroke(afterFirst, secondStroke);

    expect(afterFirst.strokes[0]?.points).toHaveLength(1);
    expect(afterSecond.strokes).toHaveLength(2);
    expect(undoDrawingChange(afterSecond).strokes).toEqual(afterFirst.strokes);
    expect(redoDrawingChange(undoDrawingChange(afterSecond)).strokes).toEqual(afterSecond.strokes);
  });
});
