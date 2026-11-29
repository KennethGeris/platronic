import { z } from "zod";

export const BILL_SPLIT_MODES = ["even", "byItem", "byGuest"] as const;
export type BillSplitMode = (typeof BILL_SPLIT_MODES)[number];

export type BillItemInput = {
  id: string;
  quantity: number;
  lineTotalCents: number;
};

export type BillSplitAssignment = {
  orderItemId: string;
  splitIndex: number;
  quantity?: number;
};

export const MAX_SPLIT_COUNT = 50;

/** A text field can be empty mid-edit; only whole in-range counts are usable. */
export function parseSplitCount(text: string): number {
  const value = Number(text);
  return Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_SPLIT_COUNT
    ? value
    : 1;
}

/** Keep an existing assignment usable after the split count is reduced. */
export function clampSplitIndex(index: number, splitCount: number): number {
  return Math.min(Math.max(index, 0), splitCount - 1);
}

function assertSplitCount(count: number): void {
  if (!Number.isInteger(count) || count < 1 || count > MAX_SPLIT_COUNT) {
    throw new RangeError("Split count must be an integer between 1 and 50");
  }
}

function assertMoney(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer number of cents`);
  }
}

/** Divide integer cents evenly; every leftover cent goes to the last split. */
export function calculateEvenSplits(totalCents: number, count: number): number[] {
  assertSplitCount(count);
  assertMoney(totalCents, "Total");

  const base = Math.floor(totalCents / count);
  const splits = new Array<number>(count).fill(base);
  splits[count - 1] = totalCents - base * (count - 1);
  return splits;
}

/**
 * Assign order items to splits. An assignment without `quantity` gives the
 * whole line to its split; quantity-bearing assignments divide the line in
 * proportion to the assigned units, with the rounding remainder on the last
 * assignment for that line.
 */
export function calculateItemSplits(
  items: readonly BillItemInput[],
  assignments: readonly BillSplitAssignment[],
  count: number,
): number[] {
  assertSplitCount(count);
  const splits = new Array<number>(count).fill(0);

  const itemsById = new Map<string, BillItemInput>();
  for (const item of items) {
    if (!item || typeof item.id !== "string" || item.id.length === 0) {
      throw new RangeError("Bill item id is required");
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new RangeError("Bill item quantity must be a positive integer");
    }
    assertMoney(item.lineTotalCents, "Bill item line total");
    itemsById.set(item.id, item);
  }

  const byItemId = new Map<string, BillSplitAssignment[]>();
  for (const assignment of assignments) {
    if (!assignment || typeof assignment.orderItemId !== "string") {
      throw new RangeError("Invalid bill split assignment");
    }
    const item = itemsById.get(assignment.orderItemId);
    if (!item) {
      throw new RangeError(`Unknown order item id: ${assignment.orderItemId}`);
    }
    if (
      !Number.isInteger(assignment.splitIndex) ||
      assignment.splitIndex < 0 ||
      assignment.splitIndex >= count
    ) {
      throw new RangeError("Bill split index is out of range");
    }
    if (assignment.quantity !== undefined) {
      if (
        !Number.isInteger(assignment.quantity) ||
        assignment.quantity < 1 ||
        assignment.quantity > item.quantity
      ) {
        throw new RangeError("Assigned quantity is out of range");
      }
    }
    const existing = byItemId.get(assignment.orderItemId);
    if (existing) {
      existing.push(assignment);
    } else {
      byItemId.set(assignment.orderItemId, [assignment]);
    }
  }

  for (const item of items) {
    const itemAssignments = byItemId.get(item.id);
    if (!itemAssignments || itemAssignments.length === 0) {
      throw new RangeError(`Unassigned bill item: ${item.id}`);
    }

    const quantityAssignments = itemAssignments.filter(
      (assignment): assignment is BillSplitAssignment & { quantity: number } =>
        assignment.quantity !== undefined,
    );

    if (
      quantityAssignments.length > 0 &&
      quantityAssignments.length !== itemAssignments.length
    ) {
      throw new RangeError(`Mixed assignment styles for bill item: ${item.id}`);
    }

    if (quantityAssignments.length === 0) {
      if (itemAssignments.length !== 1) {
        throw new RangeError(`Duplicate whole-item assignment: ${item.id}`);
      }
      splits[itemAssignments[0].splitIndex] += item.lineTotalCents;
      continue;
    }

    const assignedUnits = quantityAssignments.reduce(
      (sum, assignment) => sum + assignment.quantity,
      0,
    );
    if (assignedUnits > item.quantity) {
      throw new RangeError(`Assigned quantity exceeds bill item: ${item.id}`);
    }

    let allocatedCents = 0;
    for (const [index, assignment] of quantityAssignments.entries()) {
      let shareCents: number;
      if (index === quantityAssignments.length - 1) {
        shareCents = item.lineTotalCents - allocatedCents;
      } else {
        const product = item.lineTotalCents * assignment.quantity;
        if (!Number.isSafeInteger(product)) {
          throw new RangeError("Bill item amount overflow");
        }
        shareCents = Math.floor(product / item.quantity);
        allocatedCents += shareCents;
      }
      splits[assignment.splitIndex] += shareCents;
    }
  }

  return splits;
}

/** Guest-numbered splits use the same item assignment rules as by-item. */
export function calculateGuestSplits(
  items: readonly BillItemInput[],
  assignments: readonly BillSplitAssignment[],
  count: number,
): number[] {
  return calculateItemSplits(items, assignments, count);
}

/** Amount still owing, never negative. */
export function billBalanceCents(totalCents: number, paidCents: number): number {
  return Math.max(0, totalCents - paidCents);
}

/** A settled bill has no tender left to record and no split work left to do. */
export function billIsSettled(balanceCents: number): boolean {
  return balanceCents <= 0;
}

export const billSplitAssignmentSchema = z.object({
  orderItemId: z.string().min(1),
  splitIndex: z.number().int().min(0).max(MAX_SPLIT_COUNT - 1),
  quantity: z.number().int().min(1).optional(),
});

export const billSplitSchema = z
  .object({
    mode: z.enum(BILL_SPLIT_MODES),
    splitCount: z.number().int().min(1).max(MAX_SPLIT_COUNT),
    assignments: z.array(billSplitAssignmentSchema).optional(),
  })
  .superRefine((value, ctx) => {
    for (const [index, assignment] of (value.assignments ?? []).entries()) {
      if (assignment.splitIndex >= value.splitCount) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["assignments", index, "splitIndex"],
          message: "Split index is outside the split count",
        });
      }
    }
  });

export type BillSplitInput = z.infer<typeof billSplitSchema>;
