"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ShoppingBasket } from "lucide-react";
import { localizedText } from "@/lib/i18n/localized";
import { formatCurrency } from "@/lib/money";
import {
  effectiveSelectedIds,
  isModifierSelected,
  nextModifierSelectionCounts,
} from "@/lib/orders/modifier-selection";
import {
  appliedModifierDeltaCents,
  calculateOrderTotalsWithTip,
  effectiveUnitPriceCents,
  MAX_MODIFIERS_PER_ITEM,
  resolveTaxRateBps,
  sumModifierDeltaCents,
} from "@/lib/orders/pricing";
import {
  NO_TIP,
  normalizeTipInput,
  TIP_PERCENT_PRESETS,
  type TipInput,
} from "@/lib/orders/tips";
import type {
  PublicMenuCategory,
  PublicMenuItem,
  PublicMenuModifier,
} from "@/lib/orders/types";
import type { ErrorCode } from "@/lib/orders/public-errors";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  mode: "qr" | "online";
  slug: string;
  tableToken?: string;
  tableLabel?: string;
  restaurantName: string;
  defaultTaxRateBps: number;
  categories: PublicMenuCategory[];
  items: PublicMenuItem[];
};

type SubmitStatus = "idle" | "submitting" | "success" | "error";

type SelectedLine = {
  item: PublicMenuItem;
  quantity: number;
  modifierIds: string[];
  removedModifierIds: string[];
  deltaCents: number;
};

function deltaCentsFor(modifiers: PublicMenuModifier[], ids: readonly string[]) {
  try {
    return sumModifierDeltaCents(
      modifiers.map((modifier) => ({
        priceDeltaCents: appliedModifierDeltaCents(
          modifier,
          ids.includes(modifier.id),
        ),
      })),
    );
  } catch {
    return 0;
  }
}

function unitPriceFor(baseCents: number, deltaCents: number) {
  try {
    return effectiveUnitPriceCents(baseCents, deltaCents);
  } catch {
    return baseCents;
  }
}

function deltaLabel(cents: number, locale: string) {
  return `${cents > 0 ? "+" : ""}${formatCurrency(cents, locale)}`;
}

export function PublicMenu({
  mode,
  slug,
  tableToken,
  tableLabel,
  restaurantName,
  defaultTaxRateBps,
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
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [tipMode, setTipMode] = useState<TipInput["mode"]>("none");
  const [tipPercent, setTipPercent] = useState<number>(
    TIP_PERCENT_PRESETS[1],
  );
  const [tipAmount, setTipAmount] = useState("");
  const [modifiers, setModifiers] = useState<PublicMenuModifier[]>([]);
  const [selectedModifiers, setSelectedModifiers] = useState<
    Record<string, string[]>
  >({});
  const [removedModifiers, setRemovedModifiers] = useState<
    Record<string, string[]>
  >({});
  const [status, setStatus] = useState<SubmitStatus>("idle");
  const [errorCode, setErrorCode] = useState<ErrorCode | null>(null);
  const [orderNumber, setOrderNumber] = useState<number | null>(null);
  const orderIdRef = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ slug, scope: mode });
    if (tableToken) {
      query.set("tableToken", tableToken);
    }

    void (async () => {
      try {
        const response = await fetch(`/api/public/orders?${query.toString()}`, {
          signal: controller.signal,
        });
        if (!response.ok) {
          return;
        }
        const payload = (await response.json()) as {
          modifiers?: PublicMenuModifier[];
        };
        if (!controller.signal.aborted) {
          const list = Array.isArray(payload.modifiers) ? payload.modifiers : [];
          // Default-on choices are derived as checked from this list. They are
          // never stored as selections, so a later fetch cannot silently
          // opt the guest out of an included ingredient.
          setModifiers(list);
        }
      } catch {
        // Without modifiers the existing menu still works; POST revalidates.
      }
    })();

    return () => controller.abort();
  }, [slug, mode, tableToken]);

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

  const selected = useMemo<SelectedLine[]>(
    () =>
      items
        .filter((item) => (quantities[item.id] ?? 0) > 0)
        .map((item) => {
          const modifierIds = selectedModifiers[item.id] ?? [];
          const removedModifierIds = removedModifiers[item.id] ?? [];
          const itemModifiers = modifiers.filter(
            (modifier) => modifier.menuItemId === item.id,
          );
          const effectiveIds = effectiveSelectedIds(
            itemModifiers,
            modifierIds,
            removedModifierIds,
          );
          return {
            item,
            quantity: quantities[item.id] as number,
            modifierIds,
            removedModifierIds,
            deltaCents: deltaCentsFor(itemModifiers, effectiveIds),
          };
        }),
    [items, quantities, modifiers, selectedModifiers, removedModifiers],
  );
  const selectedCount = selected.reduce((sum, line) => sum + line.quantity, 0);
  const tipInput: TipInput =
    tipMode === "percent"
      ? { mode: "percent", percent: tipPercent }
      : tipMode === "flat"
        ? { mode: "flat", amount: tipAmount }
        : NO_TIP;
  const tipSelection = normalizeTipInput(tipInput) ?? NO_TIP;
  // Display-only estimate using the same pure pricing rules as the server.
  // The POST handler re-reads prices and tax rates before storing totals.
  const totals = calculateOrderTotalsWithTip(
    selected.map((line) => ({
      unitPriceCents: line.item.priceCents,
      modifierDeltaCents: line.deltaCents,
      taxRateBps: resolveTaxRateBps(line.item.taxRateBps, defaultTaxRateBps),
      quantity: line.quantity,
    })),
    tipSelection,
  );

  // The server treats the order UUID as an idempotency key and rejects a
  // changed cart under the same ID. Any field that enters the fingerprint must
  // therefore start a new UUID, while identical retries keep the old one.
  function markCartChanged() {
    orderIdRef.current = null;
    setStatus("idle");
    setErrorCode(null);
  }

  function changeQuantity(itemId: string, delta: number) {
    markCartChanged();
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

  function toggleModifier(itemId: string, modifierId: string) {
    const modifier = modifiers.find((entry) => entry.id === modifierId);
    if (!modifier) return;

    const selectedIds = selectedModifiers[itemId] ?? [];
    const removedIds = removedModifiers[itemId] ?? [];
    const itemModifiers = modifiers.filter(
      (entry) => entry.menuItemId === itemId,
    );
    const wasSelected = isModifierSelected(modifier, selectedIds, removedIds);
    const counts = nextModifierSelectionCounts(
      itemModifiers,
      selectedIds,
      removedIds,
      modifier,
    );
    if (
      !counts ||
      counts.selectedCount + counts.removedCount > MAX_MODIFIERS_PER_ITEM
    ) {
      return;
    }

    markCartChanged();
    if (modifier.isDefault) {
      setRemovedModifiers((current) => {
        const ids = current[itemId] ?? [];
        const next = wasSelected
          ? [...ids, modifierId]
          : ids.filter((id) => id !== modifierId);
        const updated = { ...current };
        if (next.length === 0) {
          delete updated[itemId];
        } else {
          updated[itemId] = next;
        }
        return updated;
      });
      return;
    }

    setSelectedModifiers((current) => {
      const ids = current[itemId] ?? [];
      const next = wasSelected
        ? ids.filter((id) => id !== modifierId)
        : [...ids, modifierId];
      const updated = { ...current };
      if (next.length === 0) {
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

    const guest = {
      name: customerName.trim(),
      email: customerEmail.trim(),
      phone: customerPhone.trim(),
    };
    if (mode === "online" && (!guest.name || !guest.email || !guest.phone)) {
      setErrorCode("invalidInput");
      setStatus("error");
      return;
    }
    if (mode === "qr" && !tableToken) {
      setErrorCode("invalidTable");
      setStatus("error");
      return;
    }
    if (!normalizeTipInput(tipInput)) {
      setErrorCode("invalidInput");
      setStatus("error");
      return;
    }

    const orderId = orderIdRef.current ?? crypto.randomUUID();
    orderIdRef.current = orderId;
    setStatus("submitting");
    setErrorCode(null);

    const basePayload = {
      slug,
      orderId,
      items: selected.map((line) => ({
        menuItemId: line.item.id,
        quantity: line.quantity,
        modifierIds: line.modifierIds,
        removedModifierIds: line.removedModifierIds,
      })),
      notes,
      tip: tipInput,
    };
    const requestBody =
      mode === "qr"
        ? { ...basePayload, orderType: "qr", tableToken }
        : {
            ...basePayload,
            orderType: "takeout",
            customerName: guest.name,
            customerEmail: guest.email,
            customerPhone: guest.phone,
          };

    try {
      const response = await fetch("/api/public/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: ErrorCode;
        };
        // A conflict means this UUID already carries a different fingerprint.
        // Start a fresh intent instead of trapping the guest in a rejected ID.
        if (payload.error === "conflict") {
          orderIdRef.current = null;
        }
        setErrorCode(payload.error ?? "generic");
        setStatus("error");
        return;
      }

      const payload = (await response.json()) as { orderNumber?: number };
      setOrderNumber(payload.orderNumber ?? null);
      setQuantities({});
      setSelectedModifiers({});
      setRemovedModifiers({});
      setCustomerName("");
      setCustomerEmail("");
      setCustomerPhone("");
      setNotes("");
      setTipMode("none");
      setTipPercent(TIP_PERCENT_PRESETS[1]);
      setTipAmount("");
      orderIdRef.current = null;
      setStatus("success");
    } catch {
      setErrorCode("generic");
      setStatus("error");
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <ShoppingBasket className="size-3.5" aria-hidden="true" />
            {t("menuTitle")}
          </div>
          <h1 className="text-3xl font-bold tracking-tight">{restaurantName}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {mode === "qr" ? (
              <>
                <Badge variant="primary">
                  {t("tableLabel", { table: tableLabel ?? "" })}
                </Badge>
                <span>{t("assignedHint")}</span>
              </>
            ) : (
              <span>{t("onlineHint")}</span>
            )}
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
                    {localizedText(category.nameEn, category.nameFr, isFr)}
                  </h2>
                  <MenuList
                    items={categoryItems}
                    modifiers={modifiers}
                    isFr={isFr}
                    moneyLocale={moneyLocale}
                    quantities={quantities}
                    selectedModifierIds={selectedModifiers}
                    removedModifierIds={removedModifiers}
                    t={t}
                    onChangeQuantity={changeQuantity}
                    onToggleModifier={toggleModifier}
                  />
                </section>
              );
            })}
            {uncategorized.length > 0 ? (
              <section className="space-y-3">
                <h2 className="text-lg font-semibold">{t("uncategorized")}</h2>
                <MenuList
                  items={uncategorized}
                  modifiers={modifiers}
                  isFr={isFr}
                  moneyLocale={moneyLocale}
                  quantities={quantities}
                  selectedModifierIds={selectedModifiers}
                  removedModifierIds={removedModifiers}
                  t={t}
                  onChangeQuantity={changeQuantity}
                  onToggleModifier={toggleModifier}
                />
              </section>
            ) : null}
          </div>
        )}

        <p className="mt-8 text-center text-xs text-muted-foreground">
          {common("appName")} · {common("tagline")}
        </p>
      </div>

      {items.length > 0 ? (
        <div className="contents lg:block lg:h-fit lg:self-start">
          <form
            className="sticky bottom-0 -mx-4 mt-10 border-t border-border bg-card/95 px-4 py-4 backdrop-blur lg:static lg:mx-0 lg:mt-0 lg:rounded-lg lg:border lg:p-5 lg:shadow-sm lg:backdrop-blur-none"
            onSubmit={(event) => {
              event.preventDefault();
              void submitOrder();
            }}
          >
            <div className="space-y-3">
              <div className="space-y-2">
                <p className="text-sm font-semibold">
                  {selectedCount === 0
                    ? t("cartEmpty")
                    : t("cartCount", { count: selectedCount })}
                </p>
                <dl className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">{t("subtotal")}</dt>
                    <dd className="tabular-nums">
                      {formatCurrency(totals.subtotalCents, moneyLocale)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">{t("tax")}</dt>
                    <dd className="tabular-nums">
                      {formatCurrency(totals.taxCents, moneyLocale)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">{t("tip")}</dt>
                    <dd className="tabular-nums">
                      {formatCurrency(totals.tipCents, moneyLocale)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
                    <dt className="font-semibold">{t("total")}</dt>
                    <dd className="text-lg font-bold tabular-nums">
                      {formatCurrency(totals.totalCents, moneyLocale)}
                    </dd>
                  </div>
                </dl>
              </div>

              <fieldset className="space-y-2 rounded-lg border border-border p-3">
                <legend className="px-1 text-sm font-semibold">
                  {t("tipTitle")}
                </legend>
                <div className="flex flex-wrap gap-2 text-sm">
                  {(["none", "percent", "flat"] as const).map((value) => (
                    <label
                      key={value}
                      className="flex items-center gap-2 whitespace-nowrap rounded-md border border-border px-2 py-2"
                    >
                      <input
                        type="radio"
                        name="tipMode"
                        checked={tipMode === value}
                        onChange={() => {
                          markCartChanged();
                          setTipMode(value);
                        }}
                        className="size-4"
                      />
                      <span>
                        {value === "none"
                          ? t("tipNone")
                          : value === "percent"
                            ? t("tipPercent")
                            : t("tipFlat")}
                      </span>
                    </label>
                  ))}
                </div>
                {tipMode === "percent" ? (
                  <div className="flex flex-wrap gap-2">
                    {TIP_PERCENT_PRESETS.map((percent) => (
                      <label
                        key={percent}
                        className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-sm"
                      >
                        <input
                          type="radio"
                          name="tipPercent"
                          checked={tipPercent === percent}
                          onChange={() => {
                            markCartChanged();
                            setTipPercent(percent);
                          }}
                          className="size-4"
                        />
                        <span>{t("tipPercentValue", { value: percent })}</span>
                      </label>
                    ))}
                  </div>
                ) : null}
                {tipMode === "flat" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="qr-tip-amount">{t("tipFlatLabel")}</Label>
                    <Input
                      id="qr-tip-amount"
                      inputMode="decimal"
                      value={tipAmount}
                      onChange={(event) => {
                        markCartChanged();
                        setTipAmount(event.target.value);
                      }}
                      maxLength={10}
                      placeholder={t("tipFlatPlaceholder")}
                    />
                  </div>
                ) : null}
                <p className="text-xs text-muted-foreground">{t("tipHint")}</p>
              </fieldset>

              {mode === "online" ? (
                <fieldset className="space-y-3 rounded-lg border border-border p-3">
                  <legend className="px-1 text-sm font-semibold">
                    {t("contactTitle")}
                  </legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="qr-customer-name">
                        {t("guestNameLabel")}
                      </Label>
                      <Input
                        id="qr-customer-name"
                        name="customerName"
                        autoComplete="name"
                        value={customerName}
                        onChange={(event) => {
                          markCartChanged();
                          setCustomerName(event.target.value);
                        }}
                        maxLength={120}
                        placeholder={t("guestNamePlaceholder")}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="qr-customer-phone">
                        {t("guestPhoneLabel")}
                      </Label>
                      <Input
                        id="qr-customer-phone"
                        name="customerPhone"
                        type="tel"
                        autoComplete="tel"
                        value={customerPhone}
                        onChange={(event) => {
                          markCartChanged();
                          setCustomerPhone(event.target.value);
                        }}
                        maxLength={40}
                        placeholder={t("guestPhonePlaceholder")}
                        required
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="qr-customer-email">
                      {t("guestEmailLabel")}
                    </Label>
                    <Input
                      id="qr-customer-email"
                      name="customerEmail"
                      type="email"
                      autoComplete="email"
                      value={customerEmail}
                      onChange={(event) => {
                        markCartChanged();
                        setCustomerEmail(event.target.value);
                      }}
                      maxLength={254}
                      placeholder={t("guestEmailPlaceholder")}
                      required
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("contactHint")}
                  </p>
                </fieldset>
              ) : null}

              {mode === "online" ? (
                <fieldset className="space-y-2 rounded-lg border border-border p-3">
                  <legend className="px-1 text-sm font-semibold">
                    {t("paymentTitle")}
                  </legend>
                  <div className="flex items-start gap-2 rounded-md border border-dashed border-border p-3 opacity-80">
                    <input
                      id="qr-payment-card"
                      type="radio"
                      name="paymentMethod"
                      disabled
                      aria-describedby="qr-payment-card-hint"
                      className="mt-1"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <Label htmlFor="qr-payment-card">
                        {t("cardPaymentLabel")}
                      </Label>
                      <p
                        id="qr-payment-card-hint"
                        className="text-xs text-muted-foreground"
                      >
                        {t("cardPaymentHint")}
                      </p>
                    </div>
                    <Badge variant="warning" className="shrink-0">
                      {common("comingSoon")}
                    </Badge>
                  </div>
                </fieldset>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="qr-notes">{t("notesLabel")}</Label>
                <Input
                  id="qr-notes"
                  value={notes}
                  onChange={(event) => {
                    markCartChanged();
                    setNotes(event.target.value);
                  }}
                  maxLength={500}
                  placeholder={t("notesPlaceholder")}
                />
              </div>
              <Button
                type="submit"
                className="w-full"
                size="lg"
                disabled={selectedCount === 0 || status === "submitting"}
              >
                {status === "submitting" ? common("saving") : t("submit")}
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                {t("payAtCounter")}
              </p>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

type MenuListProps = {
  items: PublicMenuItem[];
  modifiers: PublicMenuModifier[];
  isFr: boolean;
  moneyLocale: string;
  quantities: Record<string, number>;
  selectedModifierIds: Record<string, string[]>;
  removedModifierIds: Record<string, string[]>;
  t: ReturnType<typeof useTranslations<"qr">>;
  onChangeQuantity: (itemId: string, delta: number) => void;
  onToggleModifier: (itemId: string, modifierId: string) => void;
};

function MenuList({
  items,
  modifiers,
  isFr,
  moneyLocale,
  quantities,
  selectedModifierIds,
  removedModifierIds,
  t,
  onChangeQuantity,
  onToggleModifier,
}: MenuListProps) {
  const m = useTranslations("modifiersUi");

  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
      {items.map((item) => {
        const name = localizedText(item.nameEn, item.nameFr, isFr);
        const description = localizedText(
          item.descriptionEn,
          item.descriptionFr,
          isFr,
        );
        const quantity = quantities[item.id] ?? 0;
        const itemModifiers = modifiers.filter(
          (modifier) => modifier.menuItemId === item.id,
        );
        const selectedIds = effectiveSelectedIds(
          itemModifiers,
          selectedModifierIds[item.id] ?? [],
          removedModifierIds[item.id] ?? [],
        );
        const deltaCents = deltaCentsFor(itemModifiers, selectedIds);

        return (
          <li
            key={item.id}
            className="relative flex items-start justify-between gap-4 p-4"
          >
            {item.isAvailable ? (
              <button
                type="button"
                onClick={() => onChangeQuantity(item.id, 1)}
                className="absolute inset-0 z-10 cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={t("addLabel", { name })}
              />
            ) : null}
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
              {item.isAvailable && itemModifiers.length > 0 ? (
                <div className="space-y-1.5 pt-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {m("choose")}
                  </p>
                  {itemModifiers.map((modifier) => (
                    <label
                      key={modifier.id}
                      className="relative z-20 flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(modifier.id)}
                          onChange={() => onToggleModifier(item.id, modifier.id)}
                          className="size-4"
                        />
                        <span>
                          {localizedText(
                            modifier.nameEn,
                            modifier.nameFr,
                            isFr,
                          )}
                        </span>
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {modifier.isDefault
                          ? selectedIds.includes(modifier.id)
                            ? m("included")
                            : deltaLabel(modifier.removeDeltaCents, moneyLocale)
                          : deltaLabel(modifier.priceDeltaCents, moneyLocale)}
                      </span>
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="shrink-0 space-y-2 text-right">
              <p className="font-semibold tabular-nums">
                {formatCurrency(
                  unitPriceFor(item.priceCents, deltaCents),
                  moneyLocale,
                )}
              </p>
              {deltaCents !== 0 ? (
                <p className="text-xs text-muted-foreground">
                  {m("priceWithModifiers")}
                </p>
              ) : null}
              {item.isAvailable ? (
                quantity === 0 ? (
                  <button
                    type="button"
                    onClick={() => onChangeQuantity(item.id, 1)}
                    className={buttonClasses({ size: "md", className: "relative z-20" })}
                    aria-label={t("addLabel", { name })}
                  >
                    {t("add")}
                  </button>
                ) : (
                  <div className="relative z-20 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeQuantity(item.id, -1)}
                      className={buttonClasses({ variant: "outline", size: "icon" })}
                      aria-label={t("decreaseLabel", { name })}
                    >
                      −
                    </button>
                    <span className="min-w-6 text-center font-semibold tabular-nums">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeQuantity(item.id, 1)}
                      className={buttonClasses({ variant: "outline", size: "icon" })}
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
