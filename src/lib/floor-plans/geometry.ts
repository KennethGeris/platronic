import { z } from "zod";

export const TABLE_SHAPES = ["round", "rectangle"] as const;
export type TableShape = (typeof TABLE_SHAPES)[number];

export type FloorTablePlacement = {
  id: string;
  label: string;
  seats: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: TableShape;
  rotation: number;
  isActive: boolean;
};

export type FloorSectionPlacement = {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
};

export type ChairPosition = { x: number; y: number };

const ROTATION_STEP = 15;
const MAX_ROTATION = 345;

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Round a plan coordinate to the nearest grid line. */
export function snapToGrid(value: number, gridSize: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(gridSize) || gridSize <= 0) {
    throw new RangeError("Value must be finite and grid size must be positive");
  }
  return Math.round(value / gridSize) * gridSize;
}

/**
 * Keep a table fully inside the plan: coordinates are snapped to the grid and
 * clamped to a one-grid-cell margin, while rotation snaps to 15-degree steps
 * in the 0–345 degree range. Oversized tables are reduced to the available
 * area so the margin still holds.
 */
export function clampPlacement(
  placement: FloorTablePlacement,
  planWidth: number,
  planHeight: number,
  gridSize: number,
): FloorTablePlacement {
  if (
    !Number.isFinite(planWidth) ||
    !Number.isFinite(planHeight) ||
    planWidth <= 0 ||
    planHeight <= 0
  ) {
    throw new RangeError("Plan dimensions must be positive finite numbers");
  }
  if (!Number.isFinite(gridSize) || gridSize <= 0) {
    throw new RangeError("Grid size must be a positive finite number");
  }
  for (const key of ["x", "y", "width", "height", "rotation"] as const) {
    if (!Number.isFinite(placement[key])) {
      throw new RangeError(`Placement ${key} must be a finite number`);
    }
  }

  const margin = gridSize;
  const width = clampNumber(placement.width, gridSize, Math.max(gridSize, planWidth - margin * 2));
  const height = clampNumber(
    placement.height,
    gridSize,
    Math.max(gridSize, planHeight - margin * 2),
  );
  const maxX = Math.max(margin, planWidth - margin - width);
  const maxY = Math.max(margin, planHeight - margin - height);

  const x = clampNumber(snapToGrid(placement.x, gridSize), margin, maxX);
  const y = clampNumber(snapToGrid(placement.y, gridSize), margin, maxY);
  const snappedRotation =
    Math.round(placement.rotation / ROTATION_STEP) * ROTATION_STEP;
  const rotation = clampNumber(snappedRotation, 0, MAX_ROTATION);

  return { ...placement, x, y, width, height, rotation };
}

/**
 * Deterministic plan-space chair points derived from a table's seat count.
 * Round tables get evenly spaced points on the rendered ellipse; rectangular
 * tables get points distributed around the perimeter, offset so no chair sits
 * exactly on a corner.
 */
export function chairPositions(placement: FloorTablePlacement): ChairPosition[] {
  const seatCount = Number.isFinite(placement.seats)
    ? Math.max(0, Math.floor(placement.seats))
    : 0;
  if (seatCount === 0) {
    return [];
  }

  const centerX = placement.x + placement.width / 2;
  const centerY = placement.y + placement.height / 2;

  if (placement.shape === "round") {
    // The table is drawn as an ellipse using the full width and height, so the
    // chairs must follow that boundary rather than the smaller inscribed circle.
    const radiusX = Math.max(0, placement.width) / 2;
    const radiusY = Math.max(0, placement.height) / 2;
    return Array.from({ length: seatCount }, (_, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / seatCount;
      return {
        x: centerX + radiusX * Math.cos(angle),
        y: centerY + radiusY * Math.sin(angle),
      };
    });
  }

  const width = Math.max(0, placement.width);
  const height = Math.max(0, placement.height);
  const perimeter = 2 * (width + height);
  if (perimeter === 0) {
    return Array.from({ length: seatCount }, () => ({ x: centerX, y: centerY }));
  }

  return Array.from({ length: seatCount }, (_, index) => {
    const distance = ((index + 0.5) / seatCount) * perimeter;
    if (distance < width) {
      return { x: placement.x + distance, y: placement.y };
    }
    if (distance < width + height) {
      return { x: placement.x + width, y: placement.y + (distance - width) };
    }
    if (distance < 2 * width + height) {
      return {
        x: placement.x + (2 * width + height - distance),
        y: placement.y + height,
      };
    }
    return { x: placement.x, y: placement.y + (perimeter - distance) };
  });
}

export const floorPlanSchema = z.object({
  name: z.string().trim().min(1).max(80),
  width: z.number().int().min(400).max(5000),
  height: z.number().int().min(300).max(4000),
  gridSize: z.number().int().min(10).max(100),
});

/** Placement payload accepted by the save action; labels can be renamed here. */
export const tablePlacementSchema = z.object({
  id: z.string().uuid(),
  label: z.string().trim().min(1).max(80),
  seats: z.coerce.number().int().min(1).max(200),
  x: z.coerce.number(),
  y: z.coerce.number(),
  width: z.coerce.number(),
  height: z.coerce.number(),
  shape: z.enum(TABLE_SHAPES),
  rotation: z.coerce.number(),
  sectionIndex: z.union([z.null(), z.coerce.number().int().min(0).max(100)]),
  isActive: z.boolean(),
});

export type FloorPlanInput = z.infer<typeof floorPlanSchema>;
