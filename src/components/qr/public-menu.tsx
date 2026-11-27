"use client";

import { useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ShoppingBasket } from "lucide-react";
import { formatCurrency } from "@/lib/money";
import type {
  PublicMenuCategory,
  PublicMenuItem,
} from "@/lib/orders/types";
import type { ErrorCode } from "@/lib/orders/public-errors";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  slug: string;
  tableToken: string;
  restaurantName: string;
  tableLabel: string;
  categories: PublicMenuCategory[];
  items: PublicMenuItem[];
};

type SubmitStatus = "idle" | "submitting" | "success" | "error";

export function PublicMenu({
  slug,
  tableToken,
  restaurantName,
  tableLabel,
  categories,
  items,
}: Props) {
  const t = useTranslations("qr");
  const common = useTranslations("common");
  const errors = useTranslations("qr.errors");
  const locale = useLocale();
  const moneyLocale = locale.startsWith("fr") ? "fr-CA" : "en-CA";
  const isFr = locale.startsWith("fr");

  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<SubmitStatus>("idle");
  const [errorCode, setErrorCode] = useState<ErrorCode | null>(null);
  const [orderNumber, setOrderNumber] = useState<number | null>(null);
  const orderIdRef = useRef<string | null>(null);

  const itemsByCategory = useMemo(() => {
    const map = new Map<string, PublicMenuItem[]>();
    for (const item of items) {
      const key = item.categoryId ?? "uncategorized";
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [items]);
  const uncategorized = itemsByCategory.get("uncategorized") ?? [];

  const selected = useMemo(
    () =>
      items
        .filter((item) => (quantities[item.id] ?? 0) > 0)
        .map((item) => ({ item, quantity: quantities[item.id] })),
    [items, quantities],
  );
  const selectedCount = selected.reduce((sum, line) => sum + line.quantity, 0);
  const totalCents = selected.reduce(
    (sum, line) => sum + line.item.priceCents * line.quantity,
    0,
  );

  function changeQuantity(itemId: string, delta: number) {
    setStatus("idle");
    setQuantities((current) => {
      const next = Math.max(0, Math.min(99, (current[itemId] ?? 0) + delta));
      const updated = { ...current };
      if (next === 0) {
        delete updated[itemId];
      } else {
        updated[itemId] = next;
      }
      return updated;
    });
  }

  async function submitOrder() {
    if (selected.length === 0 || status === "submitting") {
      return;
    }

    const orderId = orderIdRef.current ?? crypto.randomUUID();
    orderIdRef.current = orderId;
    setStatus("submitting");
    setErrorCode(null);

    try {
      const response = await fetch("/api/public/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          tableToken,
          orderId,
          items: selected.map(({ item, quantity }) => ({
            menuItemId: item.id,
            quantity,
          })),
          notes,
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: ErrorCode;
        };
        setErrorCode(payload.error ?? "generic");
        setStatus("error");
        return;
      }

      const payload = (await response.json()) as { orderNumber?: number };
      setOrderNumber(payload.orderNumber ?? null);
      setQuantities({});
      setNotes("");
      orderIdRef.current = null;
      setStatus("success");
    } catch {
      setErrorCode("generic");
      setStatus("error");
    }
  }

  return (
    <>
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <ShoppingBasket className="size-3.5" aria-hidden="true" />
          {t("menuTitle")}
        </div>
        <h1 className="text-3xl font-bold tracking-tight">{restaurantName}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="primary">
            {t("tableLabel", { table: tableLabel })}
          </Badge>
          <span>{t("payAtCounter")}</span>
        </div>
      </div>

      {status === "success" ? (
        <Alert variant="success" className="mt-6">
          {orderNumber === null
            ? t("orderPlacedWithoutNumber")
            : t("orderPlaced", { number: orderNumber })}
        </Alert>
      ) : null}
      {status === "error" && errorCode ? (
        <Alert variant="danger" className="mt-6">
          {errors(errorCode)}
        </Alert>
      ) : null}

      {items.length === 0 ? (
        <p className="mt-10 rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <div className="mt-8 space-y-8">
          {categories.map((category) => {
            const categoryItems = itemsByCategory.get(category.id) ?? [];
            if (categoryItems.length === 0) {
              return null;
            }
            return (
              <section key={category.id} className="space-y-3">
                <h2 className="text-lg font-semibold">
                  {isFr ? category.nameFr : category.nameEn}
                </h2>
                <MenuList
                  items={categoryItems}
                  isFr={isFr}
                  moneyLocale={moneyLocale}
                  quantities={quantities}
                  t={t}
                  onChangeQuantity={changeQuantity}
                />
              </section>
            );
          })}
          {uncategorized.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">{t("uncategorized")}</h2>
              <MenuList
                items={uncategorized}
                isFr={isFr}
                moneyLocale={moneyLocale}
                quantities={quantities}
                t={t}
                onChangeQuantity={changeQuantity}
              />
            </section>
          ) : null}
        </div>
      )}

      {items.length > 0 ? (
        <div className="sticky bottom-0 -mx-4 mt-10 border-t border-border bg-card/95 px-4 py-4 backdrop-blur">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold">
                {selectedCount === 0
                  ? t("cartEmpty")
                  : t("cartCount", { count: selectedCount })}
              </p>
              <p className="text-lg font-bold tabular-nums">
                {formatCurrency(totalCents, moneyLocale)}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qr-notes">{t("notesLabel")}</Label>
              <Input
                id="qr-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={500}
                placeholder={t("notesPlaceholder")}
              />
            </div>
            <Button
              type="button"
              className="w-full"
              size="lg"
              disabled={selectedCount === 0 || status === "submitting"}
              onClick={submitOrder}
            >
              {status === "submitting" ? common("saving") : t("submit")}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              {t("payAtCounter")}
            </p>
          </div>
        </div>
      ) : null}

      <p className="mt-8 text-center text-xs text-muted-foreground">
        {common("appName")} · {common("tagline")}
      </p>
    </>
  );
}

type MenuListProps = {
  items: PublicMenuItem[];
  isFr: boolean;
  moneyLocale: string;
  quantities: Record<string, number>;
  t: ReturnType<typeof useTranslations<"qr">>;
  onChangeQuantity: (itemId: string, delta: number) => void;
};

function MenuList({
  items,
  isFr,
  moneyLocale,
  quantities,
  t,
  onChangeQuantity,
}: MenuListProps) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
      {items.map((item) => {
        const name = isFr ? item.nameFr : item.nameEn;
        const description = isFr ? item.descriptionFr : item.descriptionEn;
        const quantity = quantities[item.id] ?? 0;

        return (
          <li key={item.id} className="flex items-start justify-between gap-4 p-4">
            <div className="min-w-0 space-y-1">
              <p
                className={
                  item.isAvailable
                    ? "font-medium"
                    : "font-medium text-muted-foreground line-through"
                }
              >
                {name}
              </p>
              {description ? (
                <p className="text-sm leading-snug text-muted-foreground">
                  {description}
                </p>
              ) : null}
              {!item.isAvailable ? (
                <Badge variant="warning">{t("unavailable")}</Badge>
              ) : null}
            </div>
            <div className="shrink-0 space-y-2 text-right">
              <p className="font-semibold tabular-nums">
                {formatCurrency(item.priceCents, moneyLocale)}
              </p>
              {item.isAvailable ? (
                quantity === 0 ? (
                  <button
                    type="button"
                    onClick={() => onChangeQuantity(item.id, 1)}
                    className={buttonClasses({ size: "sm" })}
                    aria-label={t("addLabel", { name })}
                  >
                    {t("add")}
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeQuantity(item.id, -1)}
                      className={buttonClasses({ variant: "outline", size: "sm" })}
                      aria-label={t("decreaseLabel", { name })}
                    >
                      −
                    </button>
                    <span className="min-w-5 text-center font-semibold tabular-nums">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeQuantity(item.id, 1)}
                      className={buttonClasses({ variant: "outline", size: "sm" })}
                      aria-label={t("increaseLabel", { name })}
                    >
                      +
                    </button>
                  </div>
                )
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
