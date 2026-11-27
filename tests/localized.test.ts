import { describe, expect, it } from "vitest";
import { localizedText } from "@/lib/i18n/localized";

describe("localizedText", () => {
  it("uses the French value when French is selected and present", () => {
    expect(localizedText("Poutine", "Poutine au fromage", true)).toBe(
      "Poutine au fromage",
    );
  });

  it("falls back to English when the French value is blank", () => {
    expect(localizedText("Poutine", "", true)).toBe("Poutine");
    expect(localizedText("Poutine", "   ", true)).toBe("Poutine");
    expect(localizedText("Poutine", null, true)).toBe("Poutine");
  });

  it("always uses English when English is selected", () => {
    expect(localizedText("Poutine", "Poutine au fromage", false)).toBe("Poutine");
  });
});
