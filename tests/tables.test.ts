import { describe, expect, it } from "vitest";
import {
  buildTableQrUrl,
  isTableActive,
  qrTokenSchema,
  tableFormValues,
  tableSchema,
  tableStatusInputSchema,
  tableStatusSchema,
} from "@/lib/tables/schemas";

const tableInput = {
  label: "  T4  ",
  seats: "4",
  status: "available",
};

describe("tableSchema", () => {
  it("trims labels and coerces positive seat counts", () => {
    const parsed = tableSchema.safeParse(tableInput);

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toEqual({ label: "T4", seats: 4, status: "available" });
  });

  it("defaults the status to available", () => {
    const parsed = tableSchema.parse({ label: "T5", seats: 2 });
    expect(parsed.status).toBe("available");
  });

  it("rejects empty labels and non-positive or fractional seats", () => {
    expect(
      tableSchema.safeParse({ ...tableInput, label: "   " }).success,
    ).toBe(false);
    expect(tableSchema.safeParse({ ...tableInput, seats: "0" }).success).toBe(
      false,
    );
    expect(tableSchema.safeParse({ ...tableInput, seats: "-2" }).success).toBe(
      false,
    );
    expect(tableSchema.safeParse({ ...tableInput, seats: "1.5" }).success).toBe(
      false,
    );
  });
});

describe("tableFormValues", () => {
  it("keeps raw invalid seats and labels", () => {
    const data = new FormData();
    data.set("label", "  T4  ");
    data.set("seats", "1.5");
    data.set("status", "reserved");

    expect(tableFormValues(data)).toEqual({
      label: "  T4  ",
      seats: "1.5",
      status: "reserved",
    });
  });

  it("uses form defaults for missing fields", () => {
    expect(tableFormValues(new FormData())).toEqual({
      label: "",
      seats: "2",
      status: "available",
    });
  });
});

describe("tableStatusSchema", () => {
  it("accepts known statuses and rejects unknown ones", () => {
    for (const status of ["available", "occupied", "reserved", "inactive"]) {
      expect(tableStatusSchema.safeParse(status).success).toBe(true);
    }
    expect(tableStatusSchema.safeParse("deleted").success).toBe(false);
  });

  it("validates status mutations with a table id", () => {
    expect(
      tableStatusInputSchema.safeParse({
        id: "44444444-4444-4444-8444-444444444401",
        status: "inactive",
      }).success,
    ).toBe(true);
    expect(
      tableStatusInputSchema.safeParse({
        id: "not-a-uuid",
        status: "inactive",
      }).success,
    ).toBe(false);
  });
});

describe("isTableActive", () => {
  it("treats a status-archived table as inactive even if the flag is stale", () => {
    expect(
      isTableActive({ is_active: true, status: "inactive" }),
    ).toBe(false);
  });

  it("keeps other statuses active only while the flag is set", () => {
    expect(isTableActive({ is_active: true, status: "occupied" })).toBe(true);
    expect(isTableActive({ is_active: false, status: "available" })).toBe(false);
  });
});

describe("qrTokenSchema", () => {
  it("accepts generated hex tokens", () => {
    expect(qrTokenSchema.safeParse("a".repeat(24)).success).toBe(true);
  });

  it("rejects empty or unsafe tokens", () => {
    expect(qrTokenSchema.safeParse("").success).toBe(false);
    expect(qrTokenSchema.safeParse("bad token").success).toBe(false);
    expect(qrTokenSchema.safeParse("../../admin").success).toBe(false);
  });
});

describe("buildTableQrUrl", () => {
  it("builds an absolute URL and normalizes a trailing slash", () => {
    expect(buildTableQrUrl("https://example.com/", "demo-bistro", "t1")).toBe(
      "https://example.com/r/demo-bistro/t1",
    );
  });
});
