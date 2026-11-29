import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cashPaymentProvider } from "@/lib/payments/cash";
import { interacPaymentProvider } from "@/lib/payments/interac";
import {
  cadDollarsToCents,
  createIdempotencyKey,
  getPaymentProvider,
  listPaymentProviders,
  validateCadCents,
} from "@/lib/payments/provider";
import {
  mapStripeError,
  stripePaymentProvider,
  stripeStateFrom,
} from "@/lib/payments/stripe";
import { paymentSettingsSchema } from "@/lib/payments/schemas";
import { demoPosAdapter } from "@/lib/pos/demo";
import {
  getPosAdapter,
  getPosAdapterMode,
  parsePosAdapterMode,
} from "@/lib/pos/adapter";
import {
  createPosExportIdempotencyKey,
  escapeCsvField,
  jsonCsvPosAdapter,
} from "@/lib/pos/export";
import type { PosOrderExport } from "@/lib/pos/types";

const originalStripeKey = process.env.STRIPE_SECRET_KEY;
const originalPosAdapter = process.env.POS_ADAPTER;

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

function sampleOrder(): PosOrderExport {
  return {
    orderId: "11111111-1111-4111-8111-111111111111",
    orderNumber: 7,
    restaurantId: "22222222-2222-4222-8222-222222222222",
    orderType: "dine_in",
    status: "paid",
    currency: "CAD",
    createdAt: "2026-01-01T12:00:00.000Z",
    paidAt: "2026-01-01T12:05:00.000Z",
    tableId: null,
    tableLabel: null,
    subtotalCents: 1000,
    taxCents: 150,
    tipCents: 200,
    totalCents: 1350,
    notes: 'Note with comma, "quote", and =formula',
    payment: {
      method: "cash",
      providerRef: null,
      amountCents: 1350,
      status: "completed",
    },
    items: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        name: 'Poutine, "large"',
        sku: null,
        quantity: 1,
        unitPriceCents: 1000,
        lineTotalCents: 1000,
        notes: "=cmd|'/c calc'",
      },
    ],
  };
}

beforeEach(() => {
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.POS_ADAPTER;
});

afterEach(() => {
  restoreEnv("STRIPE_SECRET_KEY", originalStripeKey);
  restoreEnv("POS_ADAPTER", originalPosAdapter);
});

describe("provider selection and configuration status", () => {
  it("selects counter and gateway providers by id", () => {
    expect(getPaymentProvider("cash")).toBe(cashPaymentProvider);
    expect(getPaymentProvider("interac")).toBe(interacPaymentProvider);
    expect(getPaymentProvider("stripe")).toBe(stripePaymentProvider);
    expect(cashPaymentProvider.mode).toBe("counter");
    expect(interacPaymentProvider.mode).toBe("counter");
    expect(stripePaymentProvider.mode).toBe("gateway");
    expect(() => getPaymentProvider("paypal")).toThrow(
      /Unknown payment provider/,
    );
  });

  it("reports Stripe configuration without exposing the key", () => {
    const unset = listPaymentProviders();
    expect(unset.find((provider) => provider.id === "stripe")?.configured).toBe(
      false,
    );

    process.env.STRIPE_SECRET_KEY = "unit-test-key";
    const statuses = listPaymentProviders();
    expect(statuses.find((provider) => provider.id === "stripe")?.configured).toBe(
      true,
    );
    expect(JSON.stringify(statuses)).not.toContain("unit-test-key");
  });

  it("falls back to the demo POS adapter for unknown mode values", () => {
    expect(parsePosAdapterMode(undefined)).toBe("demo");
    expect(parsePosAdapterMode("unknown")).toBe("demo");
    expect(getPosAdapterMode()).toBe("demo");
    expect(getPosAdapter().id).toBe("demo");

    process.env.POS_ADAPTER = "export";
    expect(getPosAdapterMode()).toBe("export");
    expect(getPosAdapter().id).toBe("export");
  });
});

describe("CAD cent conversion", () => {
  it("converts dollars to integer cents", () => {
    expect(cadDollarsToCents(12.5)).toBe(1250);
    expect(cadDollarsToCents("12.50")).toBe(1250);
    expect(cadDollarsToCents("12,50")).toBe(1250);
    expect(cadDollarsToCents("0.05")).toBe(5);
  });

  it("rejects invalid, negative, and sub-cent amounts", () => {
    expect(cadDollarsToCents("12.345")).toBeNull();
    expect(cadDollarsToCents(-1)).toBeNull();
    expect(cadDollarsToCents("abc")).toBeNull();
    expect(validateCadCents(1250)).toBe(true);
    expect(validateCadCents(12.5)).toBe(false);
    expect(validateCadCents(0)).toBe(false);
  });

  it("rejects non-CAD counter payments without a network call", async () => {
    const result = await cashPaymentProvider.authorize({
      restaurantId: "restaurant",
      orderId: "order",
      amountCents: 1250,
      // Deliberately not CAD; adapters must reject before contacting anyone.
      currency: "USD" as unknown as "CAD",
    });
    expect(result.ok).toBe(false);
  });
});

describe("idempotency keys", () => {
  it("generates stable, scoped keys", () => {
    const key = createIdempotencyKey("pay", "restaurant", "order", 1);
    expect(key).toBe(createIdempotencyKey("pay", "restaurant", "order", 1));
    expect(key).not.toBe(createIdempotencyKey("pos", "restaurant", "order", 1));
    expect(key).toMatch(/^pay_[a-f0-9]{32}$/);
    expect(key.length).toBeLessThanOrEqual(64);
  });

  it("changes the POS export key when any exported field changes", () => {
    const order = sampleOrder();
    const first = createPosExportIdempotencyKey([order]);
    expect(first).toBe(createPosExportIdempotencyKey([order]));
    expect(first).not.toBe(
      createPosExportIdempotencyKey([{ ...order, totalCents: 999 }]),
    );
    expect(first).not.toBe(
      createPosExportIdempotencyKey([{ ...order, tipCents: 300 }]),
    );
    expect(first).not.toBe(
      createPosExportIdempotencyKey([
        {
          ...order,
          items: [{ ...order.items[0], name: "Poutine, small" }],
        },
      ]),
    );
  });
});

describe("Stripe adapter state and key safety", () => {
  it("maps captured, pending, failed, and refunded states", () => {
    expect(stripeStateFrom({ status: "succeeded" }, "requires_capture")).toBe(
      "captured",
    );
    expect(stripeStateFrom({ status: "processing" }, "requires_capture")).toBe(
      "requires_capture",
    );
    expect(stripeStateFrom({ status: "canceled" }, "captured")).toBe("failed");
    expect(
      stripeStateFrom({ status: "succeeded", refunded: true }, "captured"),
    ).toBe("refunded");
  });

  it("hashes caller idempotency keys before sending them to Stripe", async () => {
    process.env.STRIPE_SECRET_KEY = "unit-test-key";
    const originalFetch = globalThis.fetch;
    const headers: Record<string, string>[] = [];
    globalThis.fetch = vi.fn(async (_input, init) => {
      headers.push({ ...(init?.headers as Record<string, string>) });
      return new Response(
        JSON.stringify({ id: "pi_test", status: "requires_capture", amount: 1250 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    try {
      const result = await stripePaymentProvider.authorize({
        restaurantId: "restaurant",
        orderId: "order",
        amountCents: 1250,
        currency: "CAD",
        idempotencyKey: "secret-caller-note",
      });
      expect(result.ok).toBe(true);
      const key = headers[0]?.["Idempotency-Key"] ?? "";
      expect(key).toMatch(/^stripe-authorize_[a-f0-9]{32}$/);
      expect(key).not.toContain("secret-caller-note");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Stripe error mapping", () => {
  it("maps declines, auth errors, rate limits, and server errors", () => {
    const declined = mapStripeError(402, {
      error: { code: "card_declined", message: "Card declined" },
    });
    expect(declined.code).toBe("card_declined");
    expect(declined.retryable).toBe(false);
    expect(declined.statusCode).toBe(402);

    const unauthorized = mapStripeError(401, {
      error: {
        code: "invalid_api_key",
        message: "Invalid API key sk_live_secret_value",
      },
    });
    expect(unauthorized.code).toBe("unauthorized");
    expect(JSON.stringify(unauthorized)).not.toContain("sk_live_secret_value");

    const limited = mapStripeError(429, {
      error: { code: "rate_limit", message: "Slow down" },
    });
    expect(limited.code).toBe("rate_limited");
    expect(limited.retryable).toBe(true);

    expect(mapStripeError(500, null).code).toBe("provider_error");
  });
});

describe("POS CSV escaping and export", () => {
  it("quotes delimiters and guards spreadsheet formulas", () => {
    expect(escapeCsvField("a,b")).toBe('"a,b"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCsvField("=SUM(A1:A2)")).toBe('"\'=SUM(A1:A2)"');
    expect(escapeCsvField(null)).toBe('""');
  });

  it("includes the idempotency key in CSV and JSON exports", async () => {
    const order = sampleOrder();
    const csv = await jsonCsvPosAdapter.exportOrders([order], {
      format: "csv",
    });
    expect(csv.ok).toBe(true);
    if (!csv.ok) return;
    expect(csv.body).toContain(createPosExportIdempotencyKey([order]));
    expect(csv.body).toContain('"\'=cmd|\'/c calc\'"');

    const json = await jsonCsvPosAdapter.exportOrders([order]);
    expect(json.ok).toBe(true);
    if (!json.ok) return;
    expect(JSON.parse(json.body)).toMatchObject({
      schemaVersion: 2,
      adapter: "export",
      count: 1,
      orders: [{ subtotalCents: 1000, taxCents: 150, tipCents: 200, totalCents: 1350 }],
    });
  });

  it("exports tips as a separate CSV column and keeps no-item line totals clean", async () => {
    const order = sampleOrder();
    const csv = await jsonCsvPosAdapter.exportOrders([order], {
      format: "csv",
    });
    expect(csv.ok).toBe(true);
    if (!csv.ok) return;

    expect(csv.body.split("\r\n", 1)[0]).toContain("tip_cents");
    expect(csv.body).toContain('"200","1350"');

    const withoutItems = await jsonCsvPosAdapter.exportOrders(
      [{ ...order, items: [] }],
      { format: "csv" },
    );
    expect(withoutItems.ok).toBe(true);
    if (!withoutItems.ok) return;
    expect(withoutItems.body).toContain(
      '"1000","1000","150","200","1350"',
    );
    expect(withoutItems.body).not.toContain(
      '"1350","1000","150","200","1350"',
    );
  });

  it("never exports tenant orders through the demo adapter", async () => {
    const result = await demoPosAdapter.exportOrders([sampleOrder()], {
      format: "json",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.count).toBe(0);
    expect(result.body).not.toContain("Poutine");
    expect(JSON.parse(result.body)).toMatchObject({ adapter: "demo", count: 0 });
  });
});

describe("per-restaurant payment settings", () => {
  it("accepts a subset of counter methods and a POS mode", () => {
    const parsed = paymentSettingsSchema.safeParse({
      paymentMethods: ["cash", "interac"],
      posMode: "demo",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.paymentMethods).toEqual(["cash", "interac"]);
    }
  });

  it("rejects empty, duplicated, unknown, or misconfigured inputs", () => {
    expect(
      paymentSettingsSchema.safeParse({ paymentMethods: [], posMode: "demo" }).success,
    ).toBe(false);
    expect(
      paymentSettingsSchema.safeParse({
        paymentMethods: ["cash", "cash"],
        posMode: "demo",
      }).success,
    ).toBe(false);
    expect(
      paymentSettingsSchema.safeParse({
        paymentMethods: ["paypal"],
        posMode: "demo",
      }).success,
    ).toBe(false);
    expect(
      paymentSettingsSchema.safeParse({
        paymentMethods: ["cash"],
        posMode: "live",
      }).success,
    ).toBe(false);
    expect(
      paymentSettingsSchema.safeParse({
        paymentMethods: ["card"],
        posMode: "demo",
      }).success,
    ).toBe(false);
  });
});
