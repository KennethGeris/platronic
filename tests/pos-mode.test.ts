import { afterEach, describe, expect, it } from "vitest";
import { getEffectivePosMode } from "@/lib/pos/adapter";

const originalAdapter = process.env.POS_ADAPTER;
const originalUrl = process.env.POS_EXPORT_URL;

afterEach(() => {
  if (originalAdapter === undefined) {
    delete process.env.POS_ADAPTER;
  } else {
    process.env.POS_ADAPTER = originalAdapter;
  }
  if (originalUrl === undefined) {
    delete process.env.POS_EXPORT_URL;
  } else {
    process.env.POS_EXPORT_URL = originalUrl;
  }
});

describe("getEffectivePosMode", () => {
  it("exports only when the host allows it and the tenant opted in", () => {
    process.env.POS_ADAPTER = "export";
    process.env.POS_EXPORT_URL = "https://pos.example.com/orders";

    expect(getEffectivePosMode("export")).toBe("export");
    expect(getEffectivePosMode("demo")).toBe("demo");
  });

  it("falls back to demo when the host gate is missing", () => {
    process.env.POS_ADAPTER = "demo";
    process.env.POS_EXPORT_URL = "https://pos.example.com/orders";

    expect(getEffectivePosMode("export")).toBe("demo");
  });

  it("falls back to demo when no export destination is configured", () => {
    process.env.POS_ADAPTER = "export";
    delete process.env.POS_EXPORT_URL;

    expect(getEffectivePosMode("export")).toBe("demo");
  });
});
