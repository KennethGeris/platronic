import { describe, expect, it } from "vitest";
import {
  TABLE_SHAPES,
  chairPositions,
  clampPlacement,
  floorPlanSchema,
  snapToGrid,
  tablePlacementSchema,
  type FloorTablePlacement,
} from "@/lib/floor-plans/geometry";

const basePlacement: FloorTablePlacement = {
  id: "table-1",
  label: "T1",
  seats: 4,
  x: 123,
  y: 137,
  width: 100,
  height: 60,
  shape: "round",
  rotation: 22,
  isActive: true,
};

describe("TABLE_SHAPES", () => {
  it("supports round and rectangle tables", () => {
    expect(TABLE_SHAPES).toEqual(["round", "rectangle"]);
  });
});

describe("snapToGrid", () => {
  it("rounds to the nearest grid line", () => {
    expect(snapToGrid(13, 10)).toBe(10);
    expect(snapToGrid(16, 10)).toBe(20);
    expect(snapToGrid(15, 10)).toBe(20);
    expect(snapToGrid(-13, 10)).toBe(-10);
    expect(snapToGrid(123, 25)).toBe(125);
  });

  it("rejects non-finite values and non-positive grids", () => {
    expect(() => snapToGrid(10, 0)).toThrow(RangeError);
    expect(() => snapToGrid(10, -10)).toThrow(RangeError);
    expect(() => snapToGrid(Number.NaN, 10)).toThrow(RangeError);
  });
});

describe("clampPlacement", () => {
  it("snaps coordinates and rotation while preserving identity fields", () => {
    const clamped = clampPlacement(basePlacement, 800, 600, 10);
    expect(clamped).toEqual({
      ...basePlacement,
      x: 120,
      y: 140,
      rotation: 15,
    });
  });

  it("keeps tables inside the plan with a one-cell margin", () => {
    const clamped = clampPlacement(
      { ...basePlacement, x: 790, y: 599 },
      800,
      600,
      10,
    );
    expect(clamped.x).toBe(690);
    expect(clamped.y).toBe(530);
    expect(clamped.x + clamped.width).toBeLessThanOrEqual(800 - 10);
    expect(clamped.y + clamped.height).toBeLessThanOrEqual(600 - 10);
  });

  it("lifts negative coordinates and shrinks oversized tables", () => {
    const clamped = clampPlacement(
      { ...basePlacement, x: -50, y: -25, width: 900, height: 700 },
      800,
      600,
      10,
    );
    expect(clamped.x).toBe(10);
    expect(clamped.y).toBe(10);
    expect(clamped.width).toBe(780);
    expect(clamped.height).toBe(580);
    expect(clamped.x + clamped.width).toBe(790);
    expect(clamped.y + clamped.height).toBe(590);
  });

  it("clamps rotation to 15-degree steps in the 0-345 range", () => {
    expect(clampPlacement({ ...basePlacement, rotation: -22 }, 800, 600, 10).rotation).toBe(0);
    expect(clampPlacement({ ...basePlacement, rotation: 350 }, 800, 600, 10).rotation).toBe(345);
    expect(clampPlacement({ ...basePlacement, rotation: 400 }, 800, 600, 10).rotation).toBe(345);
    expect(clampPlacement({ ...basePlacement, rotation: 31 }, 800, 600, 10).rotation).toBe(30);
  });

  it("rejects invalid plan dimensions, grids, and placement values", () => {
    expect(() => clampPlacement(basePlacement, 0, 600, 10)).toThrow(RangeError);
    expect(() => clampPlacement(basePlacement, 800, -1, 10)).toThrow(RangeError);
    expect(() => clampPlacement(basePlacement, 800, 600, 0)).toThrow(RangeError);
    expect(() =>
      clampPlacement({ ...basePlacement, x: Number.NaN }, 800, 600, 10),
    ).toThrow(RangeError);
    expect(() =>
      clampPlacement({ ...basePlacement, rotation: Number.POSITIVE_INFINITY }, 800, 600, 10),
    ).toThrow(RangeError);
  });
});

describe("chairPositions", () => {
  it("returns one deterministic point per seat around a round table", () => {
    const placement: FloorTablePlacement = {
      ...basePlacement,
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      seats: 4,
      rotation: 0,
    };
    const points = chairPositions(placement);
    expect(points).toHaveLength(4);
    expect(points).toEqual(chairPositions(placement));
    expect(points[0].x).toBeCloseTo(150, 6);
    expect(points[0].y).toBeCloseTo(100, 6);
    expect(points[1].x).toBeCloseTo(200, 6);
    expect(points[2].y).toBeCloseTo(200, 6);
  });

  it("places chairs on the rendered ellipse of a non-square round table", () => {
    const placement: FloorTablePlacement = {
      ...basePlacement,
      x: 100,
      y: 100,
      width: 120,
      height: 80,
      seats: 4,
      rotation: 0,
    };
    const points = chairPositions(placement);
    const centerX = 160;
    const centerY = 140;

    expect(points).toHaveLength(4);
    expect(points[0]).toMatchObject({ x: 160, y: 100 });
    expect(points[1]).toMatchObject({ x: 220, y: 140 });
    expect(points[2]).toMatchObject({ x: 160, y: 180 });
    expect(points[3]).toMatchObject({ x: 100, y: 140 });

    for (const point of points) {
      const normalizedX = (point.x - centerX) / 60;
      const normalizedY = (point.y - centerY) / 40;
      expect(normalizedX ** 2 + normalizedY ** 2).toBeCloseTo(1, 6);
    }
  });

  it("distributes chairs on the perimeter of a rectangle", () => {
    const placement: FloorTablePlacement = {
      ...basePlacement,
      x: 200,
      y: 100,
      width: 100,
      height: 60,
      seats: 6,
      shape: "rectangle",
    };
    const points = chairPositions(placement);
    expect(points).toHaveLength(6);
    expect(new Set(points.map((point) => `${point.x}:${point.y}`)).size).toBe(6);
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(placement.x);
      expect(point.x).toBeLessThanOrEqual(placement.x + placement.width);
      expect(point.y).toBeGreaterThanOrEqual(placement.y);
      expect(point.y).toBeLessThanOrEqual(placement.y + placement.height);
    }
  });

  it("returns no points for zero or negative seats and one for a single seat", () => {
    expect(chairPositions({ ...basePlacement, seats: 0 })).toEqual([]);
    expect(chairPositions({ ...basePlacement, seats: -2 })).toEqual([]);
    expect(chairPositions({ ...basePlacement, seats: 1 })).toHaveLength(1);
  });
});

describe("floorPlanSchema", () => {
  it("accepts a plan with valid dimensions and grid", () => {
    const parsed = floorPlanSchema.parse({
      name: "  Main dining room  ",
      width: 800,
      height: 600,
      gridSize: 10,
    });
    expect(parsed).toEqual({
      name: "Main dining room",
      width: 800,
      height: 600,
      gridSize: 10,
    });
  });

  it("rejects missing names and out-of-range dimensions or grids", () => {
    const valid = { name: "Main", width: 800, height: 600, gridSize: 10 };
    expect(floorPlanSchema.safeParse({ ...valid, name: "   " }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, width: 399 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, width: 5001 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, height: 299 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, height: 4001 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, gridSize: 9 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, gridSize: 101 }).success).toBe(false);
    expect(floorPlanSchema.safeParse({ ...valid, gridSize: 12.5 }).success).toBe(false);
  });
});

describe("tablePlacementSchema", () => {
  const base = {
    id: "22222222-2222-4222-8222-222222222222",
    label: "T1",
    seats: 4,
    x: 100,
    y: 100,
    width: 80,
    height: 80,
    shape: "round",
    rotation: 0,
    sectionIndex: null,
    isActive: true,
  };

  it("accepts a renamed table label", () => {
    expect(tablePlacementSchema.parse({ ...base, label: "  Window 2  " })).toEqual({
      ...base,
      label: "Window 2",
    });
  });

  it("rejects blank and overlong labels", () => {
    expect(tablePlacementSchema.safeParse({ ...base, label: "   " }).success).toBe(false);
    expect(tablePlacementSchema.safeParse({ ...base, label: "x".repeat(81) }).success).toBe(false);
  });
});
