"use client";

import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { BillPanel } from "@/components/bills/bill-panel";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  canEditBillSplits,
  canEditFloorPlan,
  canManageTableSession,
  canRecordPayments,
  canViewBillTotals,
} from "@/lib/auth/roles";
import { billableOrders } from "@/lib/bills/eligibility";
import { billBalanceCents } from "@/lib/bills/split";
import type { BillDetail } from "@/lib/bills/types";
import { fetchFloorSnapshotAction } from "@/lib/floor-plans/actions";
import {
  invalidatesBillDetail,
  LIVE_FLOOR_REALTIME_TABLES,
} from "@/lib/floor-plans/realtime";
import type { FloorSnapshot } from "@/lib/floor-plans/types";
import { formatCurrency } from "@/lib/money";
import {
  readFloorSnapshot,
  saveFloorSnapshot,
} from "@/lib/offline/floor-cache";
import {
  enqueueCloseTableSession,
  enqueueOpenTableSession,
} from "@/lib/offline/outbox";
import { createClient } from "@/lib/supabase/client";
import {
  closeTableSessionAction,
  fetchSessionDetailAction,
  linkOrderToSessionAction,
  mergeTableSessionAction,
  openTableSessionAction,
  reconcileOpenSessionOrdersAction,
  seatReservationAction,
  transferTableSessionAction,
} from "@/lib/table-sessions/actions";
import type {
  SessionDetail,
  SessionFormState,
} from "@/lib/table-sessions/types";
import { cn } from "@/lib/utils";
import type {
  DiningTableRow,
  MemberRole,
  TableSessionRow,
  TableStatus,
} from "@/types/database";

type ConnectionState = "connecting" | "live" | "offline";
type DetailState = Awaited<ReturnType<typeof fetchSessionDetailAction>> | null;

const initialSessionState: SessionFormState = {};
const LONG_STAY_MINUTES = 120;
const POLL_INTERVAL_MS = 30_000;
const selectClasses =
  "flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm";

const statusTones: Record<TableStatus, string> = {
  available: "border-emerald-300",
  reserved: "border-sky-300",
  occupied: "border-amber-400",
  inactive: "border-muted",
};

// One shared ticker for every long-stay badge. The server snapshot is zero so
// SSR markup is stable; the browser clock starts with the first subscription.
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
    }, POLL_INTERVAL_MS);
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

function statusVariant(
  status: TableStatus,
): "success" | "primary" | "warning" | "neutral" {
  if (status === "available") {
    return "success";
  }
  if (status === "reserved") {
    return "primary";
  }
  if (status === "occupied") {
    return "warning";
  }
  return "neutral";
}

function elapsedMinutes(openedAt: string, now: number): number | null {
  if (now === 0) {
    return null;
  }
  const opened = Date.parse(openedAt);
  if (!Number.isFinite(opened)) {
    return null;
  }
  return Math.max(0, Math.floor((now - opened) / 60_000));
}

function toBillDetail(detail: SessionDetail): BillDetail {
  const orders = billableOrders(detail.orders);
  const totalCents = orders.reduce(
    (sum, order) => sum + order.total_cents,
    0,
  );
  const paidCents = detail.payments
    .filter((payment) => payment.status === "completed")
    .reduce((sum, payment) => sum + payment.amount_cents, 0);

  return {
    sessionId: detail.session.id,
    totalCents,
    paidCents,
    balanceCents: billBalanceCents(totalCents, paidCents),
    orders,
    payments: detail.payments,
    splits: detail.splits,
    splitItems: detail.splitItems,
  };
}

function SessionFeedback({ state }: { state: SessionFormState }) {
  const t = useTranslations("floorView");
  const errors = useTranslations("floorView.errors");
  const sessionT = useTranslations("tableSessions");

  if (state.success) {
    return <Alert variant="success">{t("actionSaved")}</Alert>;
  }
  if (!state.error) {
    return null;
  }
  if (state.error === "alreadyClosed") {
    return <Alert variant="danger">{sessionT("alreadyClosed")}</Alert>;
  }
  if (state.error === "unpaidBalance") {
    return <Alert variant="danger">{sessionT("unpaidBalance")}</Alert>;
  }
  if (state.error === "invalidTable") {
    return <Alert variant="danger">{errors("invalidInput")}</Alert>;
  }
  return <Alert variant="danger">{errors(state.error)}</Alert>;
}

function TableTile({
  table,
  session,
  minutes,
  selected,
  onSelect,
  style,
  planMode,
}: {
  table: DiningTableRow;
  session: TableSessionRow | null;
  minutes: number | null;
  selected: boolean;
  onSelect: () => void;
  style?: React.CSSProperties;
  planMode?: boolean;
}) {
  const t = useTranslations("floorView");
  const tablesT = useTranslations("tablesAdmin");
  const statusLabels: Record<TableStatus, string> = {
    available: t("legendAvailable"),
    reserved: t("legendReserved"),
    occupied: t("legendOccupied"),
    inactive: t("legendInactive"),
  };

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      style={style}
      className={cn(
        "flex flex-col items-start gap-1 rounded-lg border-2 bg-card text-left shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        statusTones[table.status],
        selected ? "z-10 ring-2 ring-primary" : "",
        planMode
          ? "absolute min-h-[5.5rem] min-w-[7rem] justify-center gap-0 overflow-visible p-2 text-center"
          : "min-h-28 w-full p-3",
      )}
    >
      <span
        className={cn(
          "w-full break-words leading-tight font-black",
          planMode ? "text-sm" : "text-sm",
        )}
      >
        {table.label}
      </span>
      <span
        className={cn(
          "text-muted-foreground",
          planMode ? "text-xs leading-snug" : "text-xs",
        )}
      >
        {tablesT("seats")}: {table.seats}
      </span>
      <Badge
        variant={statusVariant(table.status)}
        className={cn(
          "max-w-full whitespace-normal break-words text-center leading-tight",
          planMode ? "px-2 text-xs" : "",
        )}
      >
        {statusLabels[table.status]}
      </Badge>
      {session ? (
        <span
          className={cn(
            "font-semibold",
            planMode ? "text-xs leading-snug" : "text-xs",
          )}
        >
          {t("partySize")}: {session.party_size}
        </span>
      ) : null}
      {minutes !== null && minutes > LONG_STAY_MINUTES ? (
        <Badge
          variant="danger"
          className={cn(
            "max-w-full whitespace-normal break-words text-center leading-tight",
            planMode ? "px-2 text-xs" : "",
          )}
        >
          {t("legendLong")} · {minutes} {t("minutes")}
        </Badge>
      ) : null}
    </button>
  );
}

function SeatForm({
  tableId,
  tenantId,
  onSaved,
}: {
  tableId: string;
  tenantId: string;
  onSaved: () => void;
}) {
  const t = useTranslations("floorView");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    openTableSessionAction,
    initialSessionState,
  );
  const [queued, setQueued] = useState(false);
  const [queueFailed, setQueueFailed] = useState(false);

  useEffect(() => {
    if (state.success) {
      onSaved();
    }
  }, [state.success, onSaved]);

  // Mint the session id at submit time, never during render, so hydration stays
  // stable and each new seating gets a fresh, server-valid UUID.
  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQueued(false);
    setQueueFailed(false);
    const formData = new FormData(event.currentTarget);
    const sessionId = crypto.randomUUID();
    const clientCreatedAt = new Date().toISOString();

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      try {
        await enqueueOpenTableSession(
          {
            sessionId,
            tableId,
            partySize: Number(formData.get("partySize") ?? 0),
            clientCreatedAt,
          },
          tenantId,
        );
        setQueued(true);
      } catch {
        setQueueFailed(true);
      }
      return;
    }

    formData.set("sessionId", sessionId);
    formData.set("clientCreatedAt", clientCreatedAt);
    startTransition(() => {
      formAction(formData);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-md border border-border bg-muted/30 p-4">
      <SessionFeedback state={state} />
      {queued ? <Alert variant="success">{t("queued")}</Alert> : null}
      {queueFailed ? <Alert variant="danger">{t("queueFailed")}</Alert> : null}
      <input type="hidden" name="tableId" value={tableId} />
      <div className="space-y-1.5">
        <Label htmlFor={`seat-party-${tableId}`}>{t("partySize")}</Label>
        <Input
          id={`seat-party-${tableId}`}
          name="partySize"
          type="number"
          min={1}
          max={200}
          defaultValue={2}
          required
        />
      </div>
      <Button type="submit" size="md" disabled={pending}>
        {pending ? common("saving") : t("seat")}
      </Button>
    </form>
  );
}

function TransferForm({
  sessionId,
  tables,
  tableLabels,
  onSaved,
}: {
  sessionId: string;
  tables: DiningTableRow[];
  tableLabels: Map<string, string>;
  onSaved: () => void;
}) {
  const t = useTranslations("floorView");
  const sessionT = useTranslations("tableSessions");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    transferTableSessionAction,
    initialSessionState,
  );

  useEffect(() => {
    if (state.success) {
      onSaved();
    }
  }, [state.success, onSaved]);

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <SessionFeedback state={state} />
      <input type="hidden" name="sessionId" value={sessionId} />
      <div className="min-w-40 flex-1 space-y-1.5">
        <Label htmlFor={`transfer-${sessionId}`}>{sessionT("toTable")}</Label>
        <select
          id={`transfer-${sessionId}`}
          name="toTableId"
          className={selectClasses}
          defaultValue=""
          required
        >
          <option value="" disabled>
            —
          </option>
          {tables.map((table) => (
            <option key={table.id} value={table.id}>
              {tableLabels.get(table.id) ?? table.label}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" size="md" variant="outline" disabled={pending || tables.length === 0}>
        {pending ? common("saving") : t("transfer")}
      </Button>
    </form>
  );
}

function MergeForm({
  sessionId,
  sessions,
  tableLabels,
  onSaved,
}: {
  sessionId: string;
  sessions: TableSessionRow[];
  tableLabels: Map<string, string>;
  onSaved: () => void;
}) {
  const t = useTranslations("floorView");
  const sessionT = useTranslations("tableSessions");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    mergeTableSessionAction,
    initialSessionState,
  );

  useEffect(() => {
    if (state.success) {
      onSaved();
    }
  }, [state.success, onSaved]);

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <SessionFeedback state={state} />
      <input type="hidden" name="sessionId" value={sessionId} />
      <div className="min-w-40 flex-1 space-y-1.5">
        <Label htmlFor={`merge-${sessionId}`}>{sessionT("withTable")}</Label>
        <select
          id={`merge-${sessionId}`}
          name="targetSessionId"
          className={selectClasses}
          defaultValue=""
          required
        >
          <option value="" disabled>
            —
          </option>
          {sessions.map((target) => (
            <option key={target.id} value={target.id}>
              {tableLabels.get(target.table_id) ?? target.table_id}
            </option>
          ))}
        </select>
      </div>
      <Button
        type="submit"
        size="md"
        variant="outline"
        disabled={pending || sessions.length === 0}
      >
        {pending ? common("saving") : t("merge")}
      </Button>
    </form>
  );
}

function CloseForm({
  sessionId,
  tenantId,
  onSaved,
}: {
  sessionId: string;
  tenantId: string;
  onSaved: () => void;
}) {
  const t = useTranslations("floorView");
  const sessionT = useTranslations("tableSessions");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    closeTableSessionAction,
    initialSessionState,
  );
  const [queued, setQueued] = useState(false);
  const [queueFailed, setQueueFailed] = useState(false);

  useEffect(() => {
    if (state.success) {
      onSaved();
    }
  }, [state.success, onSaved]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQueued(false);
    setQueueFailed(false);
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      try {
        await enqueueCloseTableSession(
          { sessionId, clientCreatedAt: new Date().toISOString() },
          tenantId,
        );
        setQueued(true);
      } catch {
        setQueueFailed(true);
      }
      return;
    }
    startTransition(() => {
      formAction(new FormData(event.currentTarget));
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-wrap items-end gap-2"
    >
      <SessionFeedback state={state} />
      {queued ? <Alert variant="success">{t("queued")}</Alert> : null}
      {queueFailed ? <Alert variant="danger">{t("queueFailed")}</Alert> : null}
      <input type="hidden" name="sessionId" value={sessionId} />
      <Button type="submit" size="md" variant="danger" disabled={pending}>
        {pending ? common("saving") : sessionT("closeSession")}
      </Button>
    </form>
  );
}

export function LiveFloorView({
  snapshot,
  tenantId,
  role,
  moneyLocale,
  paymentMethods,
  timeZone,
}: {
  snapshot: FloorSnapshot;
  tenantId: string;
  role: MemberRole;
  moneyLocale: string;
  paymentMethods: ("cash" | "interac")[];
  timeZone: string;
}) {
  const t = useTranslations("floorView");
  const planT = useTranslations("floorPlanAdmin");
  const sessionT = useTranslations("tableSessions");
  const statuses = useTranslations("statuses");
  const common = useTranslations("common");

  // Timestamps arrive in the server snapshot. Format them in the restaurant's
  // timezone so SSR and hydration agree, and staff see their own day boundary.
  const formatDateTime = (iso: string) =>
    new Intl.DateTimeFormat(moneyLocale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timeZone || "UTC",
    }).format(new Date(iso));

  const [floor, setFloor] = useState(snapshot);
  const [syncedSnapshot, setSyncedSnapshot] = useState(snapshot);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [usingCachedFloor, setUsingCachedFloor] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [detailState, setDetailState] = useState<DetailState>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailVersion, setDetailVersion] = useState(0);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const refreshSequence = useRef(0);
  const detailSequence = useRef(0);
  const now = useSyncExternalStore(
    subscribeClock,
    getClockSnapshot,
    getServerClockSnapshot,
  );

  const canManageSession = canManageTableSession(role);
  const canViewTotalsRole = canViewBillTotals(role);
  const canEditPlan = canEditFloorPlan(role);

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    try {
      const next = await fetchFloorSnapshotAction();
      if (sequence !== refreshSequence.current) {
        return;
      }
      setFloor(next);
      setRefreshFailed(false);
      setUsingCachedFloor(false);
      void saveFloorSnapshot(tenantId, next).catch(() => {
        // A full Dexie store must never block the live floor.
      });
    } catch {
      if (sequence !== refreshSequence.current) {
        return;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        try {
          const cached = await readFloorSnapshot(tenantId);
          if (cached) {
            setFloor(cached);
            setUsingCachedFloor(true);
            setRefreshFailed(false);
            return;
          }
        } catch {
          // No usable cache; surface the refresh failure below.
        }
      }
      setRefreshFailed(true);
    }
  }, [tenantId]);

  const handleSaved = useCallback(() => {
    void refresh();
    setDetailVersion((version) => version + 1);
  }, [refresh]);

  useEffect(() => {
    if (!canManageSession) {
      return;
    }
    let disposed = false;
    void (async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }
      try {
        await reconcileOpenSessionOrdersAction();
      } catch {
        // Refresh below still shows the current authoritative snapshot.
      }
      if (!disposed) {
        await refresh();
      }
    })();
    return () => {
      disposed = true;
    };
  }, [canManageSession, refresh]);

  // New server snapshots replace local realtime drafts without an effect.
  if (snapshot !== syncedSnapshot) {
    setSyncedSnapshot(snapshot);
    setFloor(snapshot);
  }

  useEffect(() => {
    let disposed = false;
    let client: ReturnType<typeof createClient> | undefined;
    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | undefined;

    try {
      client = createClient();
      channel = client.channel(`floor:${tenantId}`);
      for (const table of LIVE_FLOOR_REALTIME_TABLES) {
        channel.on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table,
            filter: `restaurant_id=eq.${tenantId}`,
          },
          (payload) => {
            void refresh();
            // The bill detail is fetched separately from the floor snapshot.
            // Order/payment/split writes must invalidate it so changes made in
            // another tab or by another staff member are not left stale.
            if (invalidatesBillDetail(payload.table)) {
              setDetailVersion((version) => version + 1);
            }
          },
        );
      }
      channel.subscribe((status) => {
        if (disposed) {
          return;
        }
        if (status === "SUBSCRIBED") {
          setConnection("live");
          // Realtime does not replay events missed during a disconnect.
          void refresh();
          // The bill detail is a separate fetch from the floor snapshot.
          setDetailVersion((version) => version + 1);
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

  // Fallback only while the realtime channel is not live, and only for a
  // visible tab, so background clients do not poll the server continuously.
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

  const selectedTable =
    floor.tables.find((table) => table.id === selectedTableId) ?? null;
  const openSession =
    floor.sessions.find(
      (session) =>
        session.table_id === selectedTableId && session.status === "open",
    ) ?? null;
  const sessionId = openSession?.id ?? null;
  if (sessionId !== detailKey) {
    setDetailKey(sessionId);
    setDetailState(null);
    setDetailLoading(sessionId !== null);
  }
  const detailCanViewTotals =
    canViewTotalsRole && detailState?.canViewTotals === true;
  const billDetail = detailState?.detail ? toBillDetail(detailState.detail) : null;

  useEffect(() => {
    if (!sessionId) {
      return;
    }
    const sequence = ++detailSequence.current;
    void (async () => {
      try {
        const result = await fetchSessionDetailAction(sessionId);
        if (sequence !== detailSequence.current) {
          return;
        }
        setDetailState(result);
      } catch {
        if (sequence === detailSequence.current) {
          setDetailState(null);
        }
      } finally {
        if (sequence === detailSequence.current) {
          setDetailLoading(false);
        }
      }
    })();
  }, [sessionId, detailVersion]);

  const tableLabels = new Map(floor.tables.map((table) => [table.id, table.label]));
  const activeReservations = floor.reservations.filter(
    (reservation) =>
      reservation.table_id === selectedTableId &&
      (reservation.status === "pending" || reservation.status === "confirmed"),
  );
  const linkedOrders = floor.orders.filter(
    (order) => sessionId !== null && order.table_session_id === sessionId,
  );
  const unlinkedOrders = floor.orders.filter(
    (order) =>
      order.table_session_id === null && order.table_id === selectedTableId,
  );
  const transferTargets = floor.tables.filter(
    (table) => table.is_active && table.id !== selectedTableId,
  );
  const mergeTargets = floor.sessions.filter(
    (session) => session.status === "open" && session.id !== sessionId,
  );
  const selectedStatusLabel = selectedTable
    ? selectedTable.status === "available"
      ? t("legendAvailable")
      : selectedTable.status === "reserved"
        ? t("legendReserved")
        : selectedTable.status === "occupied"
          ? t("legendOccupied")
          : t("legendInactive")
    : "";
  const connectionLabel =
    connection === "live"
      ? t("live")
      : connection === "connecting"
        ? t("connecting")
        : t("offline");

  const sessionByTable = new Map<string, TableSessionRow>();
  for (const session of floor.sessions) {
    if (session.status === "open") {
      sessionByTable.set(session.table_id, session);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canEditPlan ? (
            <a
              href="/floor-plan"
              className="text-sm font-semibold text-primary hover:underline"
            >
              {planT("title")}
            </a>
          ) : null}
          <span
            aria-live="polite"
            className={cn(
              "rounded-full px-3 py-1 text-xs font-bold",
              connection === "live"
                ? "bg-success-soft text-green-900"
                : connection === "connecting"
                  ? "bg-warning-soft text-yellow-900"
                  : "bg-danger-soft text-red-900",
            )}
          >
            {connectionLabel}
          </span>
          <Button
            type="button"
            size="md"
            variant="outline"
            onClick={() => void refresh()}
          >
            <RefreshCw className="size-4" />
            {t("refresh")}
          </Button>
        </div>
      </header>

      {refreshFailed ? (
        <Alert variant="danger">{t("errors.generic")}</Alert>
      ) : null}
      {usingCachedFloor ? (
        <Alert variant="warning">{t("cachedOffline")}</Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-2" aria-label={t("title")}>
        <Badge variant="success">{t("legendAvailable")}</Badge>
        <Badge variant="primary">{t("legendReserved")}</Badge>
        <Badge variant="warning">{t("legendOccupied")}</Badge>
        <Badge variant="neutral">{t("legendInactive")}</Badge>
        <Badge variant="danger">{t("legendLong")}</Badge>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)]">
        <section className="min-w-0 space-y-3">
          {!floor.plan ? (
            <Alert variant="warning">{t("noPlan")}</Alert>
          ) : null}
          {floor.tables.length === 0 ? (
            <Alert>{t("emptyTables")}</Alert>
          ) : null}

          {floor.plan && floor.tables.length > 0 ? (
            <div className="w-full overflow-x-auto rounded-lg border border-border bg-muted/30">
              <div
                className="relative min-w-[96rem] w-full"
                style={{
                  aspectRatio: `${floor.plan.width} / ${floor.plan.height}`,
                }}
              >
                {floor.tables.map((table) => {
                  const planWidth =
                    floor.plan!.width > 0 ? floor.plan!.width : 1;
                  const planHeight =
                    floor.plan!.height > 0 ? floor.plan!.height : 1;
                  const left = Math.max(
                    0,
                    Math.min(100, (table.x / planWidth) * 100),
                  );
                  const top = Math.max(
                    0,
                    Math.min(100, (table.y / planHeight) * 100),
                  );
                  const width = Math.max(
                    4,
                    Math.min(100 - left, (table.width / planWidth) * 100),
                  );
                  const height = Math.max(
                    4,
                    Math.min(100 - top, (table.height / planHeight) * 100),
                  );
                  const session = sessionByTable.get(table.id) ?? null;
                  return (
                    <TableTile
                      key={table.id}
                      table={table}
                      session={session}
                      minutes={
                        session ? elapsedMinutes(session.opened_at, now) : null
                      }
                      selected={selectedTableId === table.id}
                      onSelect={() => setSelectedTableId(table.id)}
                      planMode
                      style={{
                        left: `${left}%`,
                        top: `${top}%`,
                        width: `${width}%`,
                        height: `${height}%`,
                        transform: `rotate(${table.rotation}deg)`,
                      }}
                    />
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {floor.tables.map((table) => {
                const session = sessionByTable.get(table.id) ?? null;
                return (
                  <TableTile
                    key={table.id}
                    table={table}
                    session={session}
                    minutes={
                      session ? elapsedMinutes(session.opened_at, now) : null
                    }
                    selected={selectedTableId === table.id}
                    onSelect={() => setSelectedTableId(table.id)}
                  />
                );
              })}
            </div>
          )}
        </section>

        <aside className="min-w-0">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">
                {selectedTable ? selectedTable.label : planT("selectTable")}
              </CardTitle>
              {selectedTable ? (
                <Badge variant={statusVariant(selectedTable.status)}>
                  {selectedStatusLabel}
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              {!selectedTable ? (
                <p className="text-sm text-muted-foreground">
                  {planT("selectTable")}
                </p>
              ) : null}

              {selectedTable && !canManageSession ? (
                <Alert>{t("readOnly")}</Alert>
              ) : null}

              {selectedTable && activeReservations.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-sm font-semibold">{t("seatReservation")}</p>
                  <ul className="space-y-2">
                    {activeReservations.map((reservation) => (
                      <li
                        key={reservation.id}
                        className="rounded-md border border-border p-3 text-sm"
                      >
                        <p className="font-semibold">
                          {reservation.customer_name}
                        </p>
                        <p className="text-muted-foreground">
                          {t("partySize")}: {reservation.party_size} ·{" "}
                          {formatDateTime(reservation.reserved_at)}
                        </p>
                        {canManageSession ? (
                          <form action={seatReservationAction} className="mt-2">
                            <input
                              type="hidden"
                              name="reservationId"
                              value={reservation.id}
                            />
                            <Button type="submit" size="md" variant="outline">
                              {t("seatReservation")}
                            </Button>
                          </form>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {selectedTable && !openSession && selectedTable.is_active ? (
                canManageSession ? (
                  <SeatForm
                    tableId={selectedTable.id}
                    tenantId={tenantId}
                    onSaved={handleSaved}
                  />
                ) : null
              ) : null}

              {selectedTable && !openSession ? (
                <p className="text-sm text-muted-foreground">{t("noSession")}</p>
              ) : null}

              {openSession ? (
                <div className="space-y-4">
                  <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
                    <p>
                      <span className="text-muted-foreground">
                        {sessionT("openedAt")}:{" "}
                      </span>
                      {formatDateTime(openSession.opened_at)}
                    </p>
                    <p>
                      <span className="text-muted-foreground">
                        {sessionT("party")}:{" "}
                      </span>
                      {openSession.party_size}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-semibold">{sessionT("orders")}</p>
                    {linkedOrders.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        {sessionT("noOrders")}
                      </p>
                    ) : (
                      <ul className="divide-y divide-border rounded-md border border-border">
                        {linkedOrders.map((order) => (
                          <li
                            key={order.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                          >
                            <span className="flex items-center gap-2">
                              <span className="font-semibold">
                                #{order.order_number}
                              </span>
                              <Badge variant="neutral">
                                {statuses(order.status)}
                              </Badge>
                            </span>
                            {detailCanViewTotals ? (
                              <span className="tabular-nums">
                                {formatCurrency(order.total_cents, moneyLocale)}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {detailLoading ? (
                    <p className="text-sm text-muted-foreground">
                      {common("loading")}
                    </p>
                  ) : null}

                  <BillPanel
                    bill={billDetail}
                    canViewTotals={detailCanViewTotals}
                    canEditSplits={canEditBillSplits(role)}
                    canRecordPayments={canRecordPayments(role)}
                    paymentMethods={paymentMethods}
                    onSaved={handleSaved}
                  />

                  {canManageSession ? (
                    <div className="space-y-3 border-t border-border pt-3">
                      <div>
                        <p className="mb-2 text-sm font-semibold">
                          {sessionT("transferTitle")}
                        </p>
                        <TransferForm
                          sessionId={openSession.id}
                          tables={transferTargets}
                          tableLabels={tableLabels}
                          onSaved={handleSaved}
                        />
                      </div>
                      <div>
                        <p className="mb-2 text-sm font-semibold">
                          {sessionT("mergeTitle")}
                        </p>
                        <MergeForm
                          sessionId={openSession.id}
                          sessions={mergeTargets}
                          tableLabels={tableLabels}
                          onSaved={handleSaved}
                        />
                      </div>
                      <div>
                        <p className="mb-2 text-sm font-semibold">
                          {t("close")}
                        </p>
                        <CloseForm
                          sessionId={openSession.id}
                          tenantId={tenantId}
                          onSaved={handleSaved}
                        />
                      </div>
                      {unlinkedOrders.length > 0 ? (
                        <div>
                          <p className="mb-2 text-sm font-semibold">
                            {sessionT("linkOrder")}
                          </p>
                          <form
                            action={linkOrderToSessionAction}
                            className="flex flex-wrap items-end gap-2"
                          >
                            <input
                              type="hidden"
                              name="sessionId"
                              value={openSession.id}
                            />
                            <div className="min-w-40 flex-1 space-y-1.5">
                              <Label
                                htmlFor={`link-order-${openSession.id}`}
                                className="sr-only"
                              >
                                {sessionT("orders")}
                              </Label>
                              <select
                                id={`link-order-${openSession.id}`}
                                name="orderId"
                                className={selectClasses}
                                defaultValue=""
                                required
                              >
                                <option value="" disabled>
                                  —
                                </option>
                                {unlinkedOrders.map((order) => (
                                  <option key={order.id} value={order.id}>
                                    #{order.order_number}
                                    {order.table_id
                                      ? ` · ${tableLabels.get(order.table_id) ?? order.table_id}`
                                      : ""}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <Button type="submit" size="md" variant="outline">
                              {sessionT("linkOrder")}
                            </Button>
                          </form>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
