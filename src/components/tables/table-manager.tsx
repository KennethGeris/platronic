"use client";

import { useEffect, useState, useActionState } from "react";
import { useTranslations } from "next-intl";
import { Pencil, Plus, RefreshCw } from "lucide-react";
import {
  createTableAction,
  regenerateQrTokenAction,
  setTableStatusAction,
  updateTableAction,
} from "@/lib/tables/actions";
import { TABLE_STATUSES } from "@/lib/tables/schemas";
import type { PrintableTable, TableFormState } from "@/lib/tables/types";
import type { DiningTableRow, TableStatus } from "@/types/database";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QrSheet } from "@/components/tables/qr-sheet";

type Props = {
  tables: DiningTableRow[];
  qrCodes: PrintableTable[];
  canEdit: boolean;
  restaurantName: string;
};

const initialState: TableFormState = {};

function FormFeedback({ state }: { state: TableFormState }) {
  const t = useTranslations("tablesAdmin");
  const errors = useTranslations("tablesAdmin.errors");

  if (state.error) {
    return <Alert variant="danger">{errors(state.error)}</Alert>;
  }
  if (state.success) {
    return <Alert variant="success">{t("saved")}</Alert>;
  }
  return null;
}

function TableForm({
  table,
  onDone,
}: {
  table?: DiningTableRow;
  onDone?: () => void;
}) {
  const t = useTranslations("tablesAdmin");
  const statusT = useTranslations("tablesAdmin.status");
  const common = useTranslations("common");
  const action = table ? updateTableAction : createTableAction;
  const [state, formAction, pending] = useActionState(action, initialState);
  // React resets submitted forms after the action settles; echo raw values back
  // so a validation error does not erase the attempted edit.
  const values = state.values;
  const key = table?.id ?? "new";

  useEffect(() => {
    if (state.success) {
      onDone?.();
    }
  }, [state.success, onDone]);

  return (
    <form
      action={formAction}
      className="space-y-3 rounded-lg border border-border bg-muted/30 p-4"
    >
      {table ? <input type="hidden" name="id" value={table.id} /> : null}
      <FormFeedback state={state} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor={`table-label-${key}`}>{t("label")}</Label>
          <Input
            id={`table-label-${key}`}
            name="label"
            defaultValue={values?.label ?? table?.label ?? ""}
            required
            maxLength={80}
            placeholder="T4"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`table-seats-${key}`}>{t("seats")}</Label>
          <Input
            id={`table-seats-${key}`}
            name="seats"
            type="number"
            min={1}
            max={200}
            defaultValue={values?.seats ?? table?.seats ?? 2}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`table-status-${key}`}>{t("statusLabel")}</Label>
          <select
            id={`table-status-${key}`}
            name="status"
            defaultValue={values?.status ?? table?.status ?? "available"}
            className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
          >
            {TABLE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusT(status)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? common("saving") : common("save")}
        </Button>
        {onDone ? (
          <Button type="button" size="sm" variant="outline" onClick={onDone}>
            {common("cancel")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function StatusBadge({ status }: { status: TableStatus }) {
  const statusT = useTranslations("tablesAdmin.status");
  const variant =
    status === "available"
      ? "success"
      : status === "occupied"
        ? "warning"
        : status === "reserved"
          ? "primary"
          : "neutral";

  return <Badge variant={variant}>{statusT(status)}</Badge>;
}

function StatusForm({
  table,
  status,
}: {
  table: DiningTableRow;
  status: TableStatus;
}) {
  const t = useTranslations("tablesAdmin");
  const statusT = useTranslations("tablesAdmin.status");

  return (
    <form action={setTableStatusAction}>
      <input type="hidden" name="id" value={table.id} />
      <input type="hidden" name="status" value={status} />
      <Button type="submit" size="sm" variant="outline">
        {t("markStatus", { status: statusT(status) })}
      </Button>
    </form>
  );
}

function RegenerateForm({ table }: { table: DiningTableRow }) {
  const t = useTranslations("tablesAdmin");
  const [confirming, setConfirming] = useState(false);
  const [attempt, setAttempt] = useState(0);

  if (!confirming) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          // Remount the action form so a previous success or error cannot
          // linger when this table is regenerated again.
          setAttempt((value) => value + 1);
          setConfirming(true);
        }}
      >
        <RefreshCw className="size-4" />
        {t("regenerateQr")}
      </Button>
    );
  }

  return (
    <ConfirmRegenerateForm
      key={attempt}
      table={table}
      onCancel={() => setConfirming(false)}
    />
  );
}

function ConfirmRegenerateForm({
  table,
  onCancel,
}: {
  table: DiningTableRow;
  onCancel: () => void;
}) {
  const t = useTranslations("tablesAdmin");
  const errors = useTranslations("tablesAdmin.errors");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    regenerateQrTokenAction,
    initialState,
  );

  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
      <p className="text-sm">{t("regenerateQrWarning")}</p>
      {state.error ? (
        <Alert variant="danger">{errors(state.error)}</Alert>
      ) : null}
      {state.success ? (
        <Alert variant="success">{t("qrRegenerated")}</Alert>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <form action={formAction}>
          <input type="hidden" name="id" value={table.id} />
          <Button
            type="submit"
            size="sm"
            variant="danger"
            disabled={pending || Boolean(state.success)}
          >
            {pending ? common("saving") : t("regenerateQrConfirm")}
          </Button>
        </form>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onCancel}
          disabled={pending}
        >
          {state.success ? common("done") : common("cancel")}
        </Button>
      </div>
    </div>
  );
}

export function TableManager({
  tables,
  qrCodes,
  canEdit,
  restaurantName,
}: Props) {
  const t = useTranslations("tablesAdmin");
  const [editingId, setEditingId] = useState<string | null>(null);
  const qrByTable = new Map(qrCodes.map((code) => [code.id, code]));

  return (
    <div className="space-y-8">
      <div className="tables-admin-print-hide space-y-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
            <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
          </div>
          {canEdit ? (
            <details className="w-full max-w-lg">
              <summary className={buttonClasses({ size: "sm" })}>
                <Plus className="size-4" />
                {t("addTable")}
              </summary>
              <div className="mt-2">
                <TableForm />
              </div>
            </details>
          ) : null}
        </header>

        {!canEdit ? <Alert>{t("readOnly")}</Alert> : null}

        {tables.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              {t("empty")}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {tables.map((table) => {
              const qr = qrByTable.get(table.id);

              if (editingId === table.id && canEdit) {
                return (
                  <Card key={table.id}>
                    <CardContent className="pt-5">
                      <TableForm
                        table={table}
                        onDone={() => setEditingId(null)}
                      />
                    </CardContent>
                  </Card>
                );
              }

              return (
                <Card key={table.id}>
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-lg">{table.label}</CardTitle>
                      <StatusBadge status={table.status} />
                    </div>
                    {canEdit ? (
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          title={t("edit")}
                          onClick={() => setEditingId(table.id)}
                        >
                          <Pencil className="size-4" />
                          <span className="sr-only">{t("edit")}</span>
                        </Button>
                      </div>
                    ) : null}
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      {t("seats")}: {table.seats}
                    </p>
                    <div className="space-y-1 text-sm">
                      <p>
                        <span className="text-muted-foreground">
                          {t("qrToken")}:{" "}
                        </span>
                        <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                          {table.qr_token}
                        </code>
                      </p>
                      {qr ? (
                        <a
                          href={qr.qrUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="break-all text-xs font-semibold text-primary hover:underline"
                        >
                          {t("qrLink")}
                        </a>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {t("noQrLink")}
                        </p>
                      )}
                    </div>
                    {canEdit ? <RegenerateForm table={table} /> : null}
                    {canEdit ? (
                      <div className="flex flex-wrap gap-1 border-t border-border pt-3">
                        {TABLE_STATUSES.filter(
                          (status) => status !== table.status,
                        ).map((status) => (
                          <StatusForm
                            key={status}
                            table={table}
                            status={status}
                          />
                        ))}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <QrSheet tables={qrCodes} restaurantName={restaurantName} />
    </div>
  );
}
