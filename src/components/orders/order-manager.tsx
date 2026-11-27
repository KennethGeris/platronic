"use client";

import { startTransition, useEffect, useActionState, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { canTakeOrders } from "@/lib/auth/roles";
import {
  createOrderAction,
  fetchActiveModifiersAction,
  getActiveRestaurantIdAction,
  recordCashPaymentAction,
  updateOrderStatusAction,
  type OrderFormState,
} from "@/lib/orders/actions";
import { newClientId } from "@/lib/offline/ids";
import {
  readLatestMenuRestaurantId,
  useMenuSnapshot,
} from "@/lib/offline/menu-cache";
import { enqueueCreateOrder } from "@/lib/offline/outbox";
import type { CreateOrderPayload } from "@/lib/offline/queue-logic";
import { nextOrderStatuses } from "@/lib/orders/permissions";
import {
  effectiveUnitPriceCents,
  MAX_MODIFIERS_PER_ITEM,
  sumModifierDeltaCents,
} from "@/lib/orders/pricing";
import { encodeOrderItemRef } from "@/lib/orders/schemas";
import { centsToInput, formatCurrency } from "@/lib/money";
import type {
  DiningTableRow,
  MemberRole,
  OrderStatus,
} from "@/types/database";
import type {
  OrderWithItems,
  OrderableItem,
  PublicMenuModifier,
} from "@/lib/orders/types";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  orders: OrderWithItems[];
  items: OrderableItem[];
  tables: DiningTableRow[];
  role: MemberRole;
};

const initialState: OrderFormState = {};

function modifierDeltaFor(modifiers: PublicMenuModifier[], ids: readonly string[]) {
  try {
    return sumModifierDeltaCents(
      modifiers
        .filter((modifier) => ids.includes(modifier.id))
        .map((modifier) => ({ priceDeltaCents: modifier.priceDeltaCents })),
    );
  } catch {
    return 0;
  }
}

function itemUnitPrice(baseCents: number, deltaCents: number) {
  try {
    return effectiveUnitPriceCents(baseCents, deltaCents);
  } catch {
    return baseCents;
  }
}

function deltaLabel(cents: number, locale: string) {
  return `${cents > 0 ? "+" : ""}${formatCurrency(cents, locale)}`;
}

const statusVariant: Record<
  OrderStatus,
  "neutral" | "primary" | "success" | "warning" | "danger"
> = {
  draft: "neutral",
  placed: "primary",
  preparing: "warning",
  ready: "success",
  served: "primary",
  paid: "success",
  cancelled: "danger",
};

/** The orders page cannot be edited for this phase, so derive the tenant. */
function deriveRestaurantId(
  tables: DiningTableRow[],
  orders: OrderWithItems[],
  items: OrderableItem[],
): string | null {
  const itemWithTenant = items[0] as
    | (OrderableItem & { restaurant_id?: unknown })
    | undefined;
  return (
    tables[0]?.restaurant_id ??
    orders[0]?.restaurant_id ??
    (typeof itemWithTenant?.restaurant_id === "string"
      ? itemWithTenant.restaurant_id
      : null)
  );
}

function useRestaurantId(
  tables: DiningTableRow[],
  orders: OrderWithItems[],
  items: OrderableItem[],
): string | null {
  const [restaurantId, setRestaurantId] = useState<string | null>(() =>
    deriveRestaurantId(tables, orders, items),
  );

  useEffect(() => {
    if (restaurantId || typeof window === "undefined") {
      return;
    }

    let cancelled = false;
    void (async () => {
      const cached = await readLatestMenuRestaurantId().catch(() => null);
      if (cancelled || cached) {
        if (cached && !cancelled) {
          setRestaurantId(cached);
        }
        return;
      }
      if (!navigator.onLine) {
        return;
      }
      try {
        const id = await getActiveRestaurantIdAction();
        if (!cancelled) {
          setRestaurantId(id);
        }
      } catch {
        // Offline fallback: the sign-out purge still protects shared devices.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [restaurantId, tables, orders, items]);

  return restaurantId;
}

function CreateOrderForm({
  items,
  tables,
  restaurantId,
  menuCached,
  modifiers,
}: {
  items: OrderableItem[];
  tables: DiningTableRow[];
  restaurantId: string | null;
  menuCached: boolean;
  modifiers: PublicMenuModifier[];
}) {
  const t = useTranslations("orderAdmin");
  const types = useTranslations("orderAdmin.type");
  const errors = useTranslations("orderAdmin.errors");
  const mod = useTranslations("modifiersUi");
  const offline = useTranslations("offlineQueue");
  const common = useTranslations("common");
  const locale = useLocale();
  const isFrench = locale.startsWith("fr");
  const moneyLocale = isFrench ? "fr-CA" : "en-CA";
  const [state, formAction, pending] = useActionState(
    createOrderAction,
    initialState,
  );
  const [queued, setQueued] = useState(false);
  const [queueFailed, setQueueFailed] = useState(false);
  const [selectedModifiers, setSelectedModifiers] = useState<
    Record<string, string[]>
  >({});

  const modifiersByItem = useMemo(() => {
    const map = new Map<string, PublicMenuModifier[]>();
    for (const modifier of modifiers) {
      const list = map.get(modifier.menuItemId) ?? [];
      list.push(modifier);
      map.set(modifier.menuItemId, list);
    }
    return map;
  }, [modifiers]);

  function toggleModifier(itemId: string, modifierId: string) {
    setSelectedModifiers((current) => {
      const ids = current[itemId] ?? [];
      const next = ids.includes(modifierId)
        ? ids.filter((id) => id !== modifierId)
        : ids.length >= MAX_MODIFIERS_PER_ITEM
          ? ids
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

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQueued(false);
    setQueueFailed(false);

    const formData = new FormData(event.currentTarget);
    const orderId = newClientId();
    const clientCreatedAt = new Date().toISOString();
    formData.set("id", orderId);
    formData.set("orderId", orderId);
    formData.set("clientCreatedAt", clientCreatedAt);

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      if (!restaurantId) {
        setQueueFailed(true);
        return;
      }

      const payload: CreateOrderPayload = {
        orderId,
        clientCreatedAt,
        orderType:
          formData.get("orderType") === "takeout" ? "takeout" : "dine_in",
        tableId: String(formData.get("tableId") ?? "") || null,
        notes: String(formData.get("notes") ?? ""),
        items: [],
      };

      for (const item of items) {
        // The outbox only stores { id, quantity }; modifier IDs ride in the id
        // reference so the replayed FormData stays server-priced and idempotent.
        const ref = encodeOrderItemRef(item.id, selectedModifiers[item.id] ?? []);
        const quantity = Number(formData.get(`item-${ref}`) ?? 0);
        if (Number.isInteger(quantity) && quantity > 0) {
          payload.items.push({ id: ref, quantity });
        }
      }
      if (payload.items.length === 0) {
        return;
      }

      try {
        await enqueueCreateOrder(payload, restaurantId);
        setQueued(true);
      } catch {
        setQueueFailed(true);
      }
      return;
    }

    startTransition(() => {
      formAction(formData);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-lg border border-border bg-muted/30 p-4">
      {state.error ? (
        <Alert variant="danger">
          {state.error === "invalidModifier"
            ? mod("errors.invalidModifier")
            : errors(state.error)}
        </Alert>
      ) : null}
      {state.success ? <Alert variant="success">{t("created")}</Alert> : null}
      {queued ? <Alert variant="warning">{offline("queued")}</Alert> : null}
      {queueFailed ? <Alert variant="danger">{offline("queueUnavailable")}</Alert> : null}
      {menuCached ? (
        <p className="text-xs text-muted-foreground">{offline("menuCached")}</p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="order-type">{t("orderType")}</Label>
          <select
            id="order-type"
            name="orderType"
            className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="dine_in">{types("dine_in")}</option>
            <option value="takeout">{types("takeout")}</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="order-table">{t("table")}</Label>
          <select
            id="order-table"
            name="tableId"
            className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="">{t("noTable")}</option>
            {tables.map((table) => (
              <option key={table.id} value={table.id}>
                {table.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold">{t("items")}</p>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noMenuItems")}</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {items.map((item) => {
              const itemModifiers = modifiersByItem.get(item.id) ?? [];
              const selectedIds = selectedModifiers[item.id] ?? [];
              const deltaCents = modifierDeltaFor(itemModifiers, selectedIds);
              const ref = encodeOrderItemRef(item.id, selectedIds);

              return (
                <div
                  key={item.id}
                  className="space-y-2 rounded-md border border-border bg-card px-3 py-2 text-sm"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {isFrench ? item.name_fr : item.name_en}
                    </span>
                    <Input
                      type="number"
                      name={`item-${ref}`}
                      min={0}
                      max={99}
                      defaultValue={0}
                      className="h-9 w-16 px-2 text-center"
                      aria-label={item.name_en}
                    />
                  </div>
                  {itemModifiers.length > 0 ? (
                    <div className="space-y-1 border-t border-border pt-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {mod("choose")}
                      </p>
                      {itemModifiers.map((modifier) => (
                        <div
                          key={modifier.id}
                          className="flex items-center justify-between gap-2"
                        >
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(modifier.id)}
                              onChange={() => toggleModifier(item.id, modifier.id)}
                              className="size-4"
                            />
                            <span>
                              {isFrench ? modifier.nameFr : modifier.nameEn}
                            </span>
                          </label>
                          {selectedIds.includes(modifier.id) ? (
                            <input
                              type="hidden"
                              name={`modifier-${item.id}`}
                              value={modifier.id}
                            />
                          ) : null}
                          <span className="tabular-nums text-muted-foreground">
                            {deltaLabel(modifier.priceDeltaCents, moneyLocale)}
                          </span>
                        </div>
                      ))}
                      {selectedIds.length > 0 ? (
                        <p className="text-xs text-muted-foreground">
                          {mod("priceWithModifiers")}:{" "}
                          {formatCurrency(
                            itemUnitPrice(item.price_cents, deltaCents),
                            moneyLocale,
                          )}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="order-notes">{t("notes")}</Label>
        <Input id="order-notes" name="notes" maxLength={500} />
      </div>

      <Button type="submit" disabled={pending || items.length === 0}>
        {pending ? common("saving") : t("create")}
      </Button>
    </form>
  );
}

function PaymentForm({
  orderId,
  amountCents,
}: {
  orderId: string;
  amountCents: number;
}) {
  const t = useTranslations("orderAdmin");
  const errors = useTranslations("orderAdmin.errors");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    recordCashPaymentAction,
    initialState,
  );

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      {state.error ? <Alert variant="danger">{errors(state.error)}</Alert> : null}
      {state.success ? <Alert variant="success">{t("paymentSaved")}</Alert> : null}
      <input type="hidden" name="orderId" value={orderId} />
      <div className="space-y-1.5">
        <Label htmlFor={`pay-${orderId}`}>{t("cashAmount")}</Label>
        <Input
          id={`pay-${orderId}`}
          name="amount"
          inputMode="decimal"
          defaultValue={centsToInput(amountCents)}
          className="w-32"
        />
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? common("saving") : t("recordPayment")}
      </Button>
    </form>
  );
}

export function OrderManager({ orders, items, tables, role }: Props) {
  const t = useTranslations("orderAdmin");
  const statuses = useTranslations("orderAdmin.status");
  const types = useTranslations("orderAdmin.type");
  const locale = useLocale();
  const moneyLocale = locale.startsWith("fr") ? "fr-CA" : "en-CA";
  const isFrench = locale.startsWith("fr");
  const tableLabels = new Map(tables.map((table) => [table.id, table.label]));
  const restaurantId = useRestaurantId(tables, orders, items);
  const menuSnapshot = useMenuSnapshot(restaurantId);
  const snapshotItems: OrderableItem[] = (menuSnapshot.data?.items ?? [])
    .filter((item) => item.is_active && item.is_available)
    .map((item) => ({
      id: item.id,
      name_en: item.name_en,
      name_fr: item.name_fr,
      price_cents: item.price_cents,
      tax_rate_bps: item.tax_rate_bps,
    }));
  const formItems = items.length > 0 ? items : snapshotItems;
  const [modifiers, setModifiers] = useState<PublicMenuModifier[]>([]);

  useEffect(() => {
    if (!restaurantId || typeof window === "undefined" || !navigator.onLine) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const rows = await fetchActiveModifiersAction();
        if (!cancelled) {
          setModifiers(rows);
        }
      } catch {
        // The order form still works without modifier choices.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        {canTakeOrders(role) ? (
          <details className="w-full max-w-xl">
            <summary className={buttonClasses({ size: "sm" })}>{t("newOrder")}</summary>
            <div className="mt-3">
              <CreateOrderForm
                items={formItems}
                tables={tables}
                restaurantId={restaurantId}
                menuCached={Boolean(menuSnapshot.data?.cachedAt)}
                modifiers={modifiers}
              />
            </div>
          </details>
        ) : null}
      </header>

      {orders.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            {t("empty")}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const transitions = nextOrderStatuses(role, order.status).filter(
              (status) => status !== "paid",
            );
            return (
              <Card key={order.id}>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-base">
                      {t("orderNumber", { number: order.order_number })}
                    </CardTitle>
                    <Badge variant={statusVariant[order.status]}>
                      {statuses(order.status)}
                    </Badge>
                    <Badge variant="neutral">{types(order.order_type)}</Badge>
                    {order.table_id ? (
                      <Badge variant="primary">
                        {t("tableLabel", {
                          table: tableLabels.get(order.table_id) ?? "—",
                        })}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="font-semibold tabular-nums">
                    {formatCurrency(order.total_cents, moneyLocale)}
                  </p>
                </CardHeader>
                <CardContent className="space-y-4">
                  {order.items.length > 0 ? (
                    <ul className="divide-y divide-border rounded-md border border-border">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-start justify-between gap-3 px-3 py-2 text-sm"
                        >
                          <span>
                            {item.quantity} ×{" "}
                            {isFrench ? item.name_fr : item.name_en}
                            {item.notes ? (
                              <span className="block text-xs text-muted-foreground">
                                {item.notes}
                              </span>
                            ) : null}
                          </span>
                          <span className="tabular-nums">
                            {formatCurrency(item.line_total_cents, moneyLocale)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {order.notes ? (
                    <p className="text-sm text-muted-foreground">{order.notes}</p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    {transitions.map((status) => (
                      <form key={status} action={updateOrderStatusAction}>
                        <input type="hidden" name="id" value={order.id} />
                        <input type="hidden" name="status" value={status} />
                        <Button type="submit" size="sm" variant="outline">
                          {t("moveTo", { status: statuses(status) })}
                        </Button>
                      </form>
                    ))}
                  </div>
                  {(order.status === "served" || order.status === "ready") &&
                  canTakeOrders(role) ? (
                    <PaymentForm orderId={order.id} amountCents={order.total_cents} />
                  ) : null}
                  {order.status === "paid" ? (
                    <p className="text-sm font-semibold text-green-800">
                      {statuses("paid")}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
