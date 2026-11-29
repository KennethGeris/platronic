"use client";

import { useActionState, useCallback, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  recordSessionPaymentAction,
  saveBillSplitsAction,
} from "@/lib/bills/actions";
import {
  BILL_SPLIT_MODES,
  MAX_SPLIT_COUNT,
  billIsSettled,
  calculateEvenSplits,
  clampSplitIndex,
  parseSplitCount,
  type BillSplitAssignment,
  type BillSplitMode,
} from "@/lib/bills/split";
import type { BillDetail, BillFormState } from "@/lib/bills/types";
import { shouldRotatePaymentId } from "@/lib/bills/payment-id";
import { localizedText } from "@/lib/i18n/localized";
import { centsToInput, formatCurrency } from "@/lib/money";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type BillPanelProps = {
  bill: BillDetail | null;
  canViewTotals: boolean;
  canEditSplits: boolean;
  canRecordPayments: boolean;
  paymentMethods: ("cash" | "interac")[];
  onSaved?: () => void;
};

const initialState: BillFormState = {};
const selectClasses =
  "flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm";

/** The panel is inert until a session detail has been loaded. */
export function BillPanel(props: BillPanelProps) {
  if (!props.bill) {
    return null;
  }
  return <BillPanelContent {...props} bill={props.bill} />;
}

function BillPanelContent({
  bill,
  canViewTotals,
  canEditSplits,
  canRecordPayments,
  paymentMethods,
  onSaved,
}: BillPanelProps & { bill: BillDetail }) {
  const t = useTranslations("billAdmin");
  const errors = useTranslations("billAdmin.errors");
  const methodLabels = useTranslations("orderAdmin.methods");
  const floorT = useTranslations("floorView");
  const sessionT = useTranslations("tableSessions");
  const locale = useLocale();
  const isFrench = locale.startsWith("fr");
  const moneyLocale = isFrench ? "fr-CA" : "en-CA";
  const settled = billIsSettled(bill.balanceCents);
  // Stable until a tender completes: a repeated submit replays the same id,
  // then the next partial payment gets its own idempotency key.
  const [paymentId, setPaymentId] = useState(() => crypto.randomUUID());

  const handleSplitAction = useCallback(
    async (previous: BillFormState, formData: FormData) => {
      const result = await saveBillSplitsAction(previous, formData);
      if (result.success) {
        onSaved?.();
      }
      return result;
    },
    [onSaved],
  );
  const handlePaymentAction = useCallback(
    async (previous: BillFormState, formData: FormData) => {
      const result = await recordSessionPaymentAction(previous, formData);
      if (result.success) {
        onSaved?.();
      }
      if (shouldRotatePaymentId(result)) {
        setPaymentId(crypto.randomUUID());
      }
      return result;
    },
    [onSaved],
  );

  const [splitState, splitAction, splitPending] = useActionState(
    handleSplitAction,
    initialState,
  );
  const [paymentState, paymentAction, paymentPending] = useActionState(
    handlePaymentAction,
    initialState,
  );
  const [mode, setMode] = useState<BillSplitMode>("even");
  // Keep the raw text while editing so clearing the field does not snap the
  // count to 1, but submit and preview only a validated whole number.
  const [splitCountText, setSplitCountText] = useState("2");
  const splitCount = parseSplitCount(splitCountText);
  const [assignments, setAssignments] = useState<Record<string, number>>({});

  const items = useMemo(
    () => bill.orders.flatMap((order) => order.items),
    [bill.orders],
  );
  const splitIndexes = useMemo(
    () => Array.from({ length: splitCount }, (_, index) => index),
    [splitCount],
  );
  const assignmentList: BillSplitAssignment[] = useMemo(
    () =>
      mode === "even"
        ? []
        : items.map((item) => ({
            orderItemId: item.id,
            // Shrinking the count must not leave assignments pointing past it.
            splitIndex: clampSplitIndex(assignments[item.id] ?? 0, splitCount),
          })),
    [mode, items, assignments, splitCount],
  );
  const evenPreview = useMemo(() => {
    if (!canViewTotals || mode !== "even") {
      return [];
    }
    try {
      // The split RPC derives amounts from the outstanding balance, so the
      // preview must do the same after a partial payment.
      return calculateEvenSplits(bill.balanceCents, splitCount);
    } catch {
      return [];
    }
  }, [canViewTotals, mode, bill.balanceCents, splitCount]);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base">{t("title")}</CardTitle>
        <Badge variant="neutral">{sessionT("orders")}: {bill.orders.length}</Badge>
      </CardHeader>
      <CardContent className="space-y-5">
        {canViewTotals ? (
          <dl className="grid grid-cols-1 gap-3 rounded-md border border-border bg-muted/40 p-3 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("total")}
              </dt>
              <dd className="text-lg font-bold tabular-nums">
                {formatCurrency(bill.totalCents, moneyLocale)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("paidTotal")}
              </dt>
              <dd className="text-lg font-bold tabular-nums">
                {formatCurrency(bill.paidCents, moneyLocale)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("outstanding")}
              </dt>
              <dd className="text-lg font-bold tabular-nums">
                {formatCurrency(bill.balanceCents, moneyLocale)}
              </dd>
            </div>
          </dl>
        ) : null}

        {settled ? (
          <p className="text-sm font-medium text-emerald-700">{t("settled")}</p>
        ) : null}

        {bill.splits.length > 0 ? (
          <ul className="divide-y divide-border rounded-md border border-border">
            {bill.splits.map((split) => (
              <li
                key={split.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <span className="font-semibold">{split.label}</span>
                <span className="flex items-center gap-2">
                  {canViewTotals ? (
                    <span className="tabular-nums">
                      {formatCurrency(split.amount_cents, moneyLocale)}
                    </span>
                  ) : null}
                  {split.status === "paid" ? (
                    <Badge variant="success">{t("paid")}</Badge>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {canEditSplits && !settled ? (
          <form action={splitAction} className="space-y-3 rounded-md border border-border bg-muted/30 p-4">
            <input type="hidden" name="sessionId" value={bill.sessionId} />
            <input type="hidden" name="splitCount" value={splitCount} />
            <input
              type="hidden"
              name="assignments"
              value={JSON.stringify(assignmentList)}
            />
            {splitState.error ? (
              <Alert variant="danger">{errors(splitState.error)}</Alert>
            ) : null}
            {splitState.success ? (
              <Alert variant="success">{t("splitSaved")}</Alert>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`bill-mode-${bill.sessionId}`}>{t("mode")}</Label>
                <select
                  id={`bill-mode-${bill.sessionId}`}
                  name="mode"
                  value={mode}
                  onChange={(event) =>
                    setMode(event.target.value as BillSplitMode)
                  }
                  className={selectClasses}
                >
                  {BILL_SPLIT_MODES.map((splitMode) => (
                    <option key={splitMode} value={splitMode}>
                      {t(splitMode)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`bill-count-${bill.sessionId}`}>
                  {t("splitCount")}
                </Label>
                <Input
                  id={`bill-count-${bill.sessionId}`}
                  name="splitCountInput"
                  type="number"
                  min={1}
                  max={MAX_SPLIT_COUNT}
                  value={splitCountText}
                  onChange={(event) => setSplitCountText(event.target.value)}
                  onBlur={() => setSplitCountText(String(splitCount))}
                  required
                />
              </div>
            </div>

            {mode === "even" ? (
              evenPreview.length > 0 ? (
                <ul className="grid gap-1 text-sm sm:grid-cols-2">
                  {evenPreview.map((amount, index) => (
                    <li key={index} className="tabular-nums">
                      {t("splitLabel", { number: index + 1 })}:{" "}
                      {formatCurrency(amount, moneyLocale)}
                    </li>
                  ))}
                </ul>
              ) : null
            ) : (
              <div className="space-y-2">
                <p className="text-sm font-semibold">{t("assignItem")}</p>
                {items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {sessionT("noOrders")}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {items.map((item) => {
                      const label = localizedText(
                        item.name_en,
                        item.name_fr,
                        isFrench,
                      );
                      return (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-sm"
                        >
                          <span className="min-w-0 truncate">
                            {label} × {item.quantity}
                          </span>
                          <select
                            aria-label={`${t("assignItem")}: ${label}`}
                            value={clampSplitIndex(
                              assignments[item.id] ?? 0,
                              splitCount,
                            )}
                            onChange={(event) =>
                              setAssignments((current) => ({
                                ...current,
                                [item.id]: Number(event.target.value),
                              }))
                            }
                            className="h-10 w-36 rounded-md border border-input bg-card px-2 text-sm"
                          >
                            {splitIndexes.map((index) => (
                              <option key={index} value={index}>
                                {t("splitLabel", { number: index + 1 })}
                              </option>
                            ))}
                          </select>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            <Button type="submit" size="sm" disabled={splitPending}>
              {t("recalculate")}
            </Button>
          </form>
        ) : null}

        {canRecordPayments && !settled ? (
          <form
            action={paymentAction}
            className="space-y-3 rounded-md border border-border bg-muted/30 p-4"
          >
            <input type="hidden" name="sessionId" value={bill.sessionId} />
            <input type="hidden" name="paymentId" value={paymentId} />
            {paymentState.error ? (
              <Alert variant="danger">{errors(paymentState.error)}</Alert>
            ) : null}
            {paymentState.success ? (
              <Alert variant="success">{floorT("actionSaved")}</Alert>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`bill-order-${bill.sessionId}`}>
                  {sessionT("orders")}
                </Label>
                <select
                  id={`bill-order-${bill.sessionId}`}
                  name="orderId"
                  className={selectClasses}
                  required
                >
                  {bill.orders.map((order) => (
                    <option key={order.id} value={order.id}>
                      #{order.order_number}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`bill-split-${bill.sessionId}`}>
                  {t("splitCount")}
                </Label>
                <select
                  id={`bill-split-${bill.sessionId}`}
                  name="splitId"
                  className={selectClasses}
                >
                  <option value="">—</option>
                  {bill.splits.map((split) => (
                    <option key={split.id} value={split.id}>
                      {split.label}
                      {canViewTotals
                        ? ` · ${formatCurrency(split.amount_cents, moneyLocale)}`
                        : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`bill-method-${bill.sessionId}`}>
                  {t("paymentMethod")}
                </Label>
                <select
                  id={`bill-method-${bill.sessionId}`}
                  name="method"
                  className={selectClasses}
                  defaultValue={paymentMethods[0] ?? "cash"}
                >
                  {paymentMethods.map((method) => (
                    <option key={method} value={method}>
                      {methodLabels(method)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`bill-amount-${bill.sessionId}`}>
                  {t("paymentAmount")}
                </Label>
                <Input
                  key={`${paymentId}-${bill.balanceCents}`}
                  id={`bill-amount-${bill.sessionId}`}
                  name="amount"
                  inputMode="decimal"
                  defaultValue={centsToInput(bill.balanceCents)}
                  required
                />
              </div>
            </div>

            <Button type="submit" size="sm" disabled={paymentPending}>
              {t("recordPayment")}
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
