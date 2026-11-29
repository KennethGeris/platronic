"use client";

import {
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  fetchKitchenSnapshotAction,
  updateKitchenOrderStatusAction,
  type KitchenActionState,
} from "@/lib/kitchen/actions";
import {
  formatElapsedTime,
  isActiveKitchenStatus,
  nextKitchenStatuses,
} from "@/lib/kitchen/schemas";
import type {
  ActiveKitchenStatus,
  KitchenSnapshot,
  KitchenTargetStatus,
} from "@/lib/kitchen/types";
import { localizedText } from "@/lib/i18n/localized";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { MemberRole } from "@/types/database";

type ConnectionState = "connecting" | "live" | "offline";

const initialActionState: KitchenActionState = {};
const POLL_INTERVAL_MS = 30_000;

// One shared ticker for every ticket. The server snapshot is fixed at zero so
// hydration matches; the browser clock starts when the store is subscribed.
let clockTick = 0;
let clockTimer: number | undefined;
const clockListeners = new Set<() => void>();

function subscribeClock(listener: () => void): () => void {
  clockListeners.add(listener);
  if (clockTimer === undefined) {
    clockTick = Date.now();
    clockTimer = window.setInterval(() => {
      clockTick = Date.now();
      for (const notify of clockListeners) {
        notify();
      }
    }, 1000);
  }

  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && clockTimer !== undefined) {
      window.clearInterval(clockTimer);
      clockTimer = undefined;
    }
  };
}

function getClockSnapshot(): number {
  return clockTick;
}

function getServerClockSnapshot(): number {
  return 0;
}

function ticketTone(status: ActiveKitchenStatus): string {
  if (status === "placed") {
    return "border-sky-400 bg-sky-100";
  }
  if (status === "preparing") {
    return "border-amber-500 bg-amber-100";
  }
  return "border-emerald-500 bg-emerald-100";
}

function TransitionButton({
  orderId,
  target,
  label,
}: {
  orderId: string;
  target: KitchenTargetStatus;
  label: string;
}) {
  const t = useTranslations("kitchenDisplay");
  const [state, formAction, pending] = useActionState(
    updateKitchenOrderStatusAction,
    initialActionState,
  );

  return (
    <form action={formAction} className="min-w-0">
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="status" value={target} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-xl bg-slate-950 px-5 py-3 text-lg font-black text-white shadow-sm transition-colors hover:bg-slate-800 disabled:opacity-60"
      >
        {label}
      </button>
      {state.error ? (
        <p role="alert" className="mt-1 text-xs font-bold text-red-800">
          {t("updateError")}
        </p>
      ) : null}
    </form>
  );
}

export function KitchenBoard({
  snapshot,
  tenantId,
  role,
}: {
  snapshot: KitchenSnapshot;
  tenantId: string;
  role: MemberRole;
}) {
  const t = useTranslations("kitchenDisplay");
  const statuses = useTranslations("statuses");
  const locale = useLocale();
  const isFrench = locale.startsWith("fr");

  const [orders, setOrders] = useState(snapshot.orders);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const refreshSequence = useRef(0);

  // Adopt fresh server data without remounting. A remount tears down and
  // re-creates the realtime channel on every ticket transition, which can drop
  // events from other staff during the teardown window.
  const snapshotKey = useMemo(
    () =>
      snapshot.orders
        .map((order) => `${order.id}:${order.status}:${order.updated_at}`)
        .join("|"),
    [snapshot.orders],
  );
  const [syncedSnapshotKey, setSyncedSnapshotKey] = useState(snapshotKey);
  if (snapshotKey !== syncedSnapshotKey) {
    setSyncedSnapshotKey(snapshotKey);
    setOrders(snapshot.orders);
    setRefreshFailed(false);
  }
  const now = useSyncExternalStore(
    subscribeClock,
    getClockSnapshot,
    getServerClockSnapshot,
  );

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    try {
      const next = await fetchKitchenSnapshotAction();
      if (sequence !== refreshSequence.current) {
        return;
      }
      setOrders(next.orders);
      setRefreshFailed(false);
    } catch {
      if (sequence === refreshSequence.current) {
        setRefreshFailed(true);
      }
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    let client: ReturnType<typeof createClient> | undefined;
    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | undefined;

    try {
      client = createClient();
      channel = client
        .channel(`kitchen:${tenantId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "orders",
            filter: `restaurant_id=eq.${tenantId}`,
          },
          () => {
            void refresh();
          },
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "order_items",
            // Stable tenant filter: the channel never churns when the order set
            // changes, so item inserts are not missed during a resubscribe.
            filter: `restaurant_id=eq.${tenantId}`,
          },
          () => {
            void refresh();
          },
        )
        .subscribe((status) => {
          if (disposed) {
            return;
          }
          if (status === "SUBSCRIBED") {
            setConnection("live");
            // Events sent while the channel was down are not replayed, so a
            // wall display must resync as soon as it reconnects.
            void refresh();
          } else if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            setConnection("offline");
          } else {
            setConnection("connecting");
          }
        });
    } catch {
      if (!disposed) {
        queueMicrotask(() => {
          if (!disposed) {
            setConnection("offline");
          }
        });
      }
    }

    return () => {
      disposed = true;
      if (client && channel) {
        void client.removeChannel(channel);
      }
    };
  }, [tenantId, refresh]);

  // A wall-mounted display cannot wait for someone to click Refresh when the
  // channel drops. Poll only while realtime is unavailable and the tab is
  // visible so background clients do not keep hitting the server.
  useEffect(() => {
    if (connection === "live" || typeof document === "undefined") {
      return;
    }
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [connection, refresh]);

  const transitionLabels: Record<KitchenTargetStatus, string> = {
    preparing: t("startPreparing"),
    ready: t("markReady"),
    served: t("markServed"),
  };
  const connectionLabel =
    connection === "live"
      ? t("realtimeLive")
      : connection === "connecting"
        ? t("realtimeConnecting")
        : t("realtimeOffline");

  return (
    <div className="min-h-dvh rounded-2xl bg-slate-950 p-4 text-slate-50 sm:p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">
            {t("title")}
          </h1>
          <p className="text-base text-slate-300">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span
            aria-live="polite"
            className={cn(
              "rounded-full px-4 py-2 text-sm font-bold",
              connection === "live"
                ? "bg-emerald-400/20 text-emerald-200"
                : "bg-amber-400/20 text-amber-100",
            )}
          >
            {connectionLabel}
          </span>
          {connection !== "live" || refreshFailed ? (
            <button
              type="button"
              onClick={() => void refresh()}
              className="rounded-full border-2 border-slate-400 px-4 py-2 text-sm font-bold text-slate-100 transition-colors hover:bg-slate-800"
            >
              {t("refresh")}
            </button>
          ) : null}
        </div>
      </header>

      {refreshFailed ? (
        <p
          role="alert"
          className="mb-4 rounded-xl border-2 border-red-400 bg-red-950 px-4 py-3 text-base font-bold text-red-100"
        >
          {t("loadError")}
        </p>
      ) : null}

      {orders.length === 0 ? (
        <div className="rounded-2xl border-4 border-dashed border-slate-700 p-10 text-center text-2xl font-bold text-slate-300">
          {t("empty")}
        </div>
      ) : (
        <ol
          aria-label={t("title")}
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {orders.map((order) => {
            const tone = isActiveKitchenStatus(order.status)
              ? ticketTone(order.status)
              : ticketTone("placed");
            return (
              <li
                key={order.id}
                className={cn(
                  "flex min-h-72 flex-col gap-4 rounded-2xl border-4 p-5 text-slate-950 shadow-xl",
                  tone,
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-black uppercase tracking-widest text-slate-700">
                      {statuses(order.status)}
                    </p>
                    <p className="text-4xl font-black leading-tight sm:text-5xl">
                      {t("orderNumber", { number: order.order_number })}
                    </p>
                    <p className="mt-1 text-2xl font-extrabold">
                      {order.tableLabel
                        ? t("tableLabel", { table: order.tableLabel })
                        : t("noTable")}
                    </p>
                    {order.customer_name || order.customer_phone ? (
                      <p className="mt-1 text-lg font-bold text-slate-800">
                        {[order.customer_name, order.customer_phone]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                      {t("elapsedLabel")}
                    </p>
                    <p className="text-3xl font-black tabular-nums">
                      {now === 0
                        ? "—"
                        : formatElapsedTime(order.created_at, now)}
                    </p>
                  </div>
                </div>

                {order.notes ? (
                  <p className="rounded-lg bg-amber-300 px-3 py-2 text-lg font-black text-amber-950">
                    {order.notes}
                  </p>
                ) : null}

                <div>
                  <p className="text-sm font-black uppercase tracking-wide text-slate-700">
                    {t("items")}
                  </p>
                  {order.items.length === 0 ? (
                    <p className="py-2 text-lg font-semibold text-slate-700">
                      {t("noItems")}
                    </p>
                  ) : (
                    <ul className="mt-1 divide-y divide-slate-900/10">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-start justify-between gap-3 py-2"
                        >
                          <span className="text-xl font-bold">
                            <span className="mr-2 rounded-md bg-slate-900 px-2 py-0.5 text-base font-black text-white">
                              {item.quantity}×
                            </span>
                            {localizedText(item.name_en, item.name_fr, isFrench)}
                          </span>
                          {item.notes ? (
                            <span className="text-sm font-bold text-amber-900">
                              {item.notes}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="mt-auto flex flex-wrap gap-2">
                  {nextKitchenStatuses(role, order.status).map((target) => (
                    <TransitionButton
                      key={target}
                      orderId={order.id}
                      target={target}
                      label={transitionLabels[target]}
                    />
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
