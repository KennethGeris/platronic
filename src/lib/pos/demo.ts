import { createIdempotencyKey } from "@/lib/payments/types";
import type { PosAdapter, PosExportFormat } from "./types";

/** No-op adapter: keeps the POS wedge visible without exporting data. */
export const demoPosAdapter: PosAdapter = {
  id: "demo",

  async exportOrders(_orders, options) {
    const format: PosExportFormat = options?.format ?? "json";
    if (format !== "json" && format !== "csv") {
      return {
        ok: false,
        error: { code: "invalid_format", message: "Unsupported export format." },
      };
    }

    const idempotencyKey = createIdempotencyKey("pos-demo", format);
    const body =
      format === "json"
        ? JSON.stringify(
            {
              schemaVersion: 1,
              adapter: "demo",
              format,
              idempotencyKey,
              count: 0,
              orders: [],
            },
            null,
            2,
          )
        : "idempotency_key,count\r\n" +
          `${JSON.stringify(idempotencyKey)},0\r\n`;

    return {
      ok: true,
      format,
      contentType:
        format === "json"
          ? "application/json; charset=utf-8"
          : "text/csv; charset=utf-8",
      body,
      filename: `platoric-pos-demo.${format}`,
      idempotencyKey,
      count: 0,
    };
  },
};
