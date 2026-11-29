import { describe, expect, it } from "vitest";
import { formatReportDateRange } from "@/lib/reports/format";

describe("formatReportDateRange", () => {
  const from = "2026-11-23T05:00:00.000Z";
  const to = "2026-11-29T05:27:00.000Z";

  it("renders the restaurant's local day boundary", () => {
    const label = formatReportDateRange(from, to, "en", "America/Toronto");

    expect(label).toContain("Nov 23, 2026, 12:00 a.m.");
    expect(label).toContain("Nov 29, 2026, 12:27 a.m.");
  });

  it("does not depend on the viewer's timezone", () => {
    const toronto = formatReportDateRange(from, to, "en", "America/Toronto");
    const utc = formatReportDateRange(from, to, "en", "UTC");

    expect(utc).toContain("Nov 23, 2026, 5:00 a.m.");
    expect(toronto).not.toBe(utc);
  });
});
