"use client";

import {
  startTransition,
  useEffect,
  useActionState,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { canRecordPayments, canTakeOrders } from "@/lib/auth/roles";
import {
  createOrderAction,
  fetchActiveModifiersAction,
  recordCashPaymentAction,
  updateOrderStatusAction,
  type OrderFormState,
} from "@/lib/orders/actions";
import { newClientId } from "@/lib/offline/ids";
import { useMenuSnapshot } from "@/lib/offline/menu-cache";
import { enqueueCreateOrder } from "@/lib/offline/outbox";
import type { CreateOrderPayload } from "@/lib/offline/queue-logic";
import {
  ORDER_LIST_VIEWS,
  type OrderListView,
} from "@/lib/orders/filters";
import { outstandingCents } from "@/lib/orders/payment-balance";
import { nextOrderStatuses } from "@/lib/orders/permissions";
import {
  effectiveSelectedIds,
  nextModifierSelectionCounts,
} from "@/lib/orders/modifier-selection";
import {
  appliedModifierDeltaCents,
  effectiveUnitPriceCents,
  MAX_MODIFIERS_PER_ITEM,
  sumModifierDeltaCents,
} from "@/lib/orders/pricing";
import { encodeOrderItemRef } from "@/lib/orders/schemas";
import { localizedText } from "@/lib/i18n/localized";
import { centsToInput, formatCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";
import type {
  DiningTableRow,
  EnabledPaymentMethod,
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
  /** From the server session, never inferred from cached rows. */
  restaurantId: string;
  /** Owner-managed counter methods; card checkout is not in the guest cart. */
  paymentMethods: readonly EnabledPaymentMethod[];
  view: OrderListView;
  /** Restaurant timezone for absolute created/updated timestamps. */
  timeZone: string;
};

const initialState: OrderFormState = {};

function formatOrderTime(
  iso: string | null | undefined,
  locale: string,
  timeZone: string,
): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(date);
}

function modifierDeltaFor(modifiers: PublicMenuModifier[], ids: readonly string[]) {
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
  const [orderType, setOrderType] = useState<"dine_in" | "takeout">("dine_in");
  const [selectedModifiers, setSelectedModifiers] = useState<
    Record<string, string[]>
  >({});
  // Default-on choices start checked from the server list; only opt-outs are
  // stored. Offline snapshots carry the same list.
  const [removedDefaults, setRemovedDefaults] = useState<
    Record<string, string[]>
  >({});
  const formRef = useRef<HTMLFormElement | null>(null);
  const handledOrderId = useRef<string | null>(null);

  // This form submits manually so the quantities and notes are uncontrolled.
  // Clear them once the order is saved, otherwise a second click would create
  // the same ticket again under a fresh idempotency id.
  useEffect(() => {
    if (
      !state.success ||
      !state.orderId ||
      handledOrderId.current === state.orderId
    ) {
      return;
    }
    handledOrderId.current = state.orderId;
    formRef.current?.reset();
    setSelectedModifiers({});
    setRemovedDefaults({});
    setQueued(false);
  }, [state.success, state.orderId]);

  const modifiersByItem = useMemo(() => {
    const map = new Map<string, PublicMenuModifier[]>();
    for (const modifier of modifiers) {
      const list = map.get(modifier.menuItemId) ?? [];
      list.push(modifier);
      map.set(modifier.menuItemId, list);
    }
    return map;
  }, [modifiers]);

  const occupiedTables = useMemo(
    () => tables.filter((table) => table.is_active && table.status === "occupied"),
    [tables],
  );

  function selectedIdsFor(itemId: string): string[] {
    return effectiveSelectedIds(
      modifiersByItem.get(itemId) ?? [],
      selectedModifiers[itemId] ?? [],
      removedDefaults[itemId] ?? [],
    );
  }

  // The field name carries the staff member's raw intent, including explicit
  // default-on opt-outs. Effective selections are only for display pricing;
  // omitting removals here would let the server re-add and re-charge them.
  function itemRefFor(itemId: string): string {
    return encodeOrderItemRef(
      itemId,
      selectedModifiers[itemId] ?? [],
      removedDefaults[itemId] ?? [],
    );
  }

  function toggleModifier(itemId: string, modifierId: string) {
    const modifier = modifiers.find((entry) => entry.id === modifierId);
    if (!modifier) return;

    const selectedIds = selectedModifiers[itemId] ?? [];
    const removedIds = removedDefaults[itemId] ?? [];
    const counts = nextModifierSelectionCounts(
      modifiersByItem.get(itemId) ?? [],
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

    if (modifier.isDefault) {
      setRemovedDefaults((current) => {
        const ids = current[itemId] ?? [];
        const next = ids.includes(modifierId)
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
      return;
    }

    setSelectedModifiers((current) => {
      const ids = current[itemId] ?? [];
      const next = ids.includes(modifierId)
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
        tableId:
          formData.get("orderType") === "takeout"
            ? null
            : String(formData.get("tableId") ?? "") || null,
        notes: String(formData.get("notes") ?? ""),
        items: [],
      };

      for (const item of items) {
        // The outbox only stores { id, quantity }; modifier IDs ride in the id
        // reference so the replayed FormData stays server-priced and idempotent.
        const ref = itemRefFor(item.id);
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
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className="space-y-4 rounded-lg border border-border bg-muted/30 p-4"
    >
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
            value={orderType}
            onChange={(event) =>
              setOrderType(event.target.value === "takeout" ? "takeout" : "dine_in")
            }
            className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="dine_in">{types("dine_in")}</option>
            <option value="takeout">{types("takeout")}</option>
          </select>
        </div>
        {orderType === "dine_in" ? (
          <div className="space-y-1.5">
            <Label htmlFor="order-table">{t("table")}</Label>
            <select
              id="order-table"
              name="tableId"
              defaultValue=""
              required
              className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="" disabled>
                {t("noTable")}
              </option>
              {occupiedTables.map((table) => (
                <option key={table.id} value={table.id}>
                  {table.label}
                </option>
              ))}
            </select>
            {occupiedTables.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("noOccupiedTables")}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold">{t("items")}</p>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noMenuItems")}</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {items.map((item) => {
              const itemModifiers = modifiersByItem.get(item.id) ?? [];
              const selectedIds = selectedIdsFor(item.id);
              const deltaCents = modifierDeltaFor(itemModifiers, selectedIds);
              const ref = itemRefFor(item.id);

              return (
                <div
                  key={item.id}
                  className="space-y-2 rounded-md border border-border bg-card px-3 py-2 text-sm"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {localizedText(item.name_en, item.name_fr, isFrench)}
                    </span>
                    <Input
                      type="number"
                      name={`item-${ref}`}
                      min={0}
                      max={99}
                      defaultValue={0}
                      className="h-9 w-16 px-2 text-center"
                      aria-label={t("quantityAria", {
                        item: localizedText(item.name_en, item.name_fr, isFrench),
                      })}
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
                              {localizedText(
                                modifier.nameEn,
                                modifier.nameFr,
                                isFrench,
                              )}
                            </span>
                          </label>
                          <span className="tabular-nums text-muted-foreground">
                            {modifier.isDefault
                              ? selectedIds.includes(modifier.id)
                                ? mod("included")
                                : deltaLabel(modifier.removeDeltaCents, moneyLocale)
                              : deltaLabel(modifier.priceDeltaCents, moneyLocale)}
                          </span>
                        </div>
                      ))}
                      {selectedIds.length > 0 || deltaCents !== 0 ? (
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
  defaultAmountCents,
  methods,
}: {
  orderId: string;
  defaultAmountCents: number;
  methods: readonly ("cash" | "interac")[];
}) {
  const t = useTranslations("orderAdmin");
  const errors = useTranslations("orderAdmin.errors");
  const methodLabels = useTranslations("orderAdmin.methods");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    recordCashPaymentAction,
    initialState,
  );
  // Stable per form instance: a double submit replays the same payment instead
  // of recording the same cash twice.
  const [paymentId] = useState(() => crypto.randomUUID());

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      {state.error ? <Alert variant="danger">{errors(state.error)}</Alert> : null}
      {state.success ? <Alert variant="success">{t("paymentSaved")}</Alert> : null}
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="paymentId" value={paymentId} />
      {methods.length > 1 ? (
        <div className="space-y-1.5">
          <Label htmlFor={`pay-method-${orderId}`}>{t("paymentMethod")}</Label>
          <select
            id={`pay-method-${orderId}`}
            name="method"
            defaultValue={methods[0]}
            className="flex h-11 rounded-md border border-input bg-card px-3 text-sm"
          >
            {methods.map((method) => (
              <option key={method} value={method}>
                {methodLabels(method)}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <input type="hidden" name="method" value={methods[0] ?? "cash"} />
      )}
      <div className="space-y-1.5">
        <Label htmlFor={`pay-${orderId}`}>{t("cashAmount")}</Label>
        <Input
          id={`pay-${orderId}`}
          name="amount"
          inputMode="decimal"
          defaultValue={centsToInput(defaultAmountCents)}
          className="w-32"
        />
      </div>
      <Button
        type="submit"
        size="sm"
        disabled={pending || defaultAmountCents <= 0}
      >
        {pending ? common("saving") : t("recordPayment")}
      </Button>
    </form>
  );
}

export function OrderManager({
  orders,
  items,
  tables,
  role,
  restaurantId,
  paymentMethods,
  view,
  timeZone,
}: Props) {
  const t = useTranslations("orderAdmin");
  const statuses = useTranslations("orderAdmin.status");
  const types = useTranslations("orderAdmin.type");
  const filters = useTranslations("orderAdmin.filters");
  const locale = useLocale();
  const moneyLocale = locale.startsWith("fr") ? "fr-CA" : "en-CA";
  const isFrench = locale.startsWith("fr");
  const tableLabels = new Map(tables.map((table) => [table.id, table.label]));
  const counterMethods = paymentMethods.filter(
    (method): method is "cash" | "interac" =>
      method === "cash" || method === "interac",
  );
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
  const [liveModifiers, setLiveModifiers] = useState<PublicMenuModifier[]>([]);
  const snapshotModifiers = useMemo(
    () => menuSnapshot.data?.modifiers ?? [],
    [menuSnapshot.data?.modifiers],
  );
  // Live rows win; the cached snapshot is the offline fallback. Both are
  // server-authoritative DTOs, so neither can supply a client-set price.
  const modifiers = useMemo(() => {
    const byId = new Map<string, PublicMenuModifier>();
    for (const modifier of [...snapshotModifiers, ...liveModifiers]) {
      byId.set(modifier.id, modifier);
    }
    return [...byId.values()];
  }, [snapshotModifiers, liveModifiers]);

  useEffect(() => {
    if (!restaurantId || typeof window === "undefined" || !navigator.onLine) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const rows = await fetchActiveModifiersAction();
        if (!cancelled) {
          setLiveModifiers(rows);
        }
      } catch {
        // The cached modifier list still works when the refresh fails.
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

      <nav
        aria-label={filters("label")}
        className="flex flex-wrap gap-2 rounded-lg border border-border bg-card p-1.5"
      >
        {ORDER_LIST_VIEWS.map((option) => (
          <Link
            key={option}
            href={`/orders?view=${option}`}
            aria-current={view === option ? "page" : undefined}
            className={cn(
              "inline-flex items-center rounded-md px-3 py-2 text-sm font-semibold transition-colors",
              view === option
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {filters(option)}
          </Link>
        ))}
      </nav>

      {orders.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            {view === "all" ? t("empty") : t("emptyFiltered")}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const transitions = nextOrderStatuses(role, order.status).filter(
              (status) => status !== "paid",
            );
            const remainingCents = outstandingCents(
              order.total_cents,
              order.paid_cents,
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
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      {t("createdAt")}: {" "}
                      {formatOrderTime(order.created_at, locale, timeZone)}
                    </span>
                    <span>
                      {t("updatedAt")}: {" "}
                      {formatOrderTime(order.updated_at, locale, timeZone)}
                    </span>
                  </div>
                  {order.customer_name ||
                  order.customer_email ||
                  order.customer_phone ? (
                    <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                      <p className="font-semibold">{t("guestContact")}</p>
                      {order.customer_name ? (
                        <p>
                          {t("guestName")}: {order.customer_name}
                        </p>
                      ) : null}
                      {order.customer_phone ? (
                        <p>
                          {t("guestPhone")}: {order.customer_phone}
                        </p>
                      ) : null}
                      {order.customer_email ? (
                        <p className="break-all">
                          {t("guestEmail")}: {order.customer_email}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {order.items.length > 0 ? (
                    <ul className="divide-y divide-border rounded-md border border-border">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-start justify-between gap-3 px-3 py-2 text-sm"
                        >
                          <span>
                            {item.quantity} ×{" "}
                            {localizedText(item.name_en, item.name_fr, isFrench)}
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
                  {order.tip_cents > 0 ? (
                    <p className="text-right text-sm text-muted-foreground">
                      {t("tip", {
                        amount: formatCurrency(order.tip_cents, moneyLocale),
                      })}
                    </p>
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
                  {order.status === "served" &&
                  canRecordPayments(role) &&
                  counterMethods.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-sm text-muted-foreground">
                        {t("outstanding")}: {" "}
                        {formatCurrency(remainingCents, moneyLocale)}
                      </p>
                      {/* A completed tender changes the balance; remount so the
                          hidden payment ID and amount field both move to the
                          next outstanding amount instead of replaying the
                          first attempt with conflicting values. */}
                      <PaymentForm
                        key={`${order.id}-${remainingCents}`}
                        orderId={order.id}
                        defaultAmountCents={remainingCents}
                        methods={counterMethods}
                      />
                    </div>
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
