"use client";

import { useEffect, useState, useActionState } from "react";
import { useTranslations } from "next-intl";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  createReservationAction,
  deleteReservationAction,
  setReservationStatusAction,
  updateReservationAction,
} from "@/lib/reservations/actions";
import {
  RESERVATION_STATUSES,
  canDeleteReservation,
  isActiveReservationStatus,
  isArchivedReservationStatus,
  toDateTimeLocal,
} from "@/lib/reservations/schemas";
import type {
  ReservationFormState,
  ReservationWithTable,
} from "@/lib/reservations/types";
import type { ReservationStatus } from "@/types/database";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type TableOption = { id: string; label: string; seats: number };

type Props = {
  upcoming: ReservationWithTable[];
  past: ReservationWithTable[];
  tables: TableOption[];
  timeZone: string;
  locale: string;
  defaultDateTime: string;
  now: string;
  canManage: boolean;
};

const initialState: ReservationFormState = {};

const statusVariant: Record<
  ReservationStatus,
  "neutral" | "primary" | "success" | "warning" | "danger"
> = {
  pending: "warning",
  confirmed: "primary",
  seated: "success",
  cancelled: "neutral",
  no_show: "danger",
};

function formatDateTime(iso: string, locale: string, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat(
    locale === "fr" ? "fr-CA" : "en-CA",
    { dateStyle: "medium", timeStyle: "short", timeZone },
  );
  return formatter.format(new Date(iso));
}

function FormFeedback({ state }: { state: ReservationFormState }) {
  const t = useTranslations("reservationsAdmin");
  const errors = useTranslations("reservationsAdmin.errors");

  if (state.error) {
    return <Alert variant="danger">{errors(state.error)}</Alert>;
  }
  if (state.success) {
    return <Alert variant="success">{t("saved")}</Alert>;
  }
  return null;
}

function StatusBadge({ status }: { status: ReservationStatus }) {
  const statusT = useTranslations("reservationsAdmin.status");
  return <Badge variant={statusVariant[status]}>{statusT(status)}</Badge>;
}

function ReservationForm({
  reservation,
  tables,
  timeZone,
  defaultDateTime,
  onDone,
}: {
  reservation?: ReservationWithTable;
  tables: TableOption[];
  timeZone: string;
  defaultDateTime: string;
  onDone?: () => void;
}) {
  const t = useTranslations("reservationsAdmin");
  const statusT = useTranslations("reservationsAdmin.status");
  const common = useTranslations("common");
  const action = reservation ? updateReservationAction : createReservationAction;
  const [state, formAction, pending] = useActionState(action, initialState);
  // React resets submitted forms after the action settles; echo raw values back
  // so a validation error does not erase the booking draft.
  const values = state.values;
  const key = reservation?.id ?? "new";

  useEffect(() => {
    if (state.success) {
      onDone?.();
    }
  }, [state.success, onDone]);

  const tableOptions =
    reservation?.table_id &&
    !tables.some((table) => table.id === reservation.table_id)
      ? [...tables, reservation.table].filter(
          (table): table is TableOption => table !== null,
        )
      : tables;

  return (
    <form
      action={formAction}
      className="space-y-3 rounded-lg border border-border bg-muted/30 p-4"
    >
      {reservation ? <input type="hidden" name="id" value={reservation.id} /> : null}
      <FormFeedback state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`reservation-name-${key}`}>{t("customerName")}</Label>
          <Input
            id={`reservation-name-${key}`}
            name="customerName"
            defaultValue={values?.customerName ?? reservation?.customer_name ?? ""}
            required
            maxLength={120}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`reservation-phone-${key}`}>{t("customerPhone")}</Label>
          <Input
            id={`reservation-phone-${key}`}
            name="customerPhone"
            type="tel"
            defaultValue={values?.customerPhone ?? reservation?.customer_phone ?? ""}
            maxLength={40}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`reservation-party-${key}`}>{t("partySize")}</Label>
          <Input
            id={`reservation-party-${key}`}
            name="partySize"
            type="number"
            min={1}
            max={200}
            defaultValue={values?.partySize ?? reservation?.party_size ?? 2}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`reservation-time-${key}`}>{t("dateTime")}</Label>
          <Input
            id={`reservation-time-${key}`}
            name="reservedAt"
            type="datetime-local"
            defaultValue={
              values?.reservedAt ??
              (reservation
                ? toDateTimeLocal(new Date(reservation.reserved_at), timeZone)
                : defaultDateTime)
            }
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`reservation-duration-${key}`}>{t("duration")}</Label>
          <Input
            id={`reservation-duration-${key}`}
            name="durationMinutes"
            type="number"
            min={15}
            max={480}
            step={15}
            defaultValue={values?.durationMinutes ?? reservation?.duration_minutes ?? 90}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`reservation-table-${key}`}>{t("table")}</Label>
          <select
            id={`reservation-table-${key}`}
            name="tableId"
            defaultValue={values?.tableId ?? reservation?.table_id ?? ""}
            className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="">{t("noTable")}</option>
            {tableOptions.map((table) => (
              <option key={table.id} value={table.id}>
                {t("tableOption", { table: table.label, seats: table.seats })}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`reservation-status-${key}`}>{t("statusLabel")}</Label>
          <select
            id={`reservation-status-${key}`}
            name="status"
            defaultValue={values?.status ?? reservation?.status ?? "pending"}
            className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
          >
            {RESERVATION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusT(status)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`reservation-notes-${key}`}>{t("notes")}</Label>
          <Textarea
            id={`reservation-notes-${key}`}
            name="notes"
            defaultValue={values?.notes ?? reservation?.notes ?? ""}
            maxLength={1000}
          />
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

function ReservationCard({
  reservation,
  tables,
  timeZone,
  locale,
  defaultDateTime,
  now,
  canManage,
}: {
  reservation: ReservationWithTable;
  tables: TableOption[];
  timeZone: string;
  locale: string;
  defaultDateTime: string;
  now: string;
  canManage: boolean;
}) {
  const t = useTranslations("reservationsAdmin");
  const statusT = useTranslations("reservationsAdmin.status");
  const [editing, setEditing] = useState(false);

  if (editing && canManage) {
    return (
      <Card>
        <CardContent className="pt-5">
          <ReservationForm
            reservation={reservation}
            tables={tables}
            timeZone={timeZone}
            defaultDateTime={defaultDateTime}
            onDone={() => setEditing(false)}
          />
        </CardContent>
      </Card>
    );
  }

  const canDelete = canDeleteReservation(reservation, new Date(now));

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-lg">{reservation.customer_name}</CardTitle>
          <StatusBadge status={reservation.status} />
        </div>
        {canManage ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title={t("edit")}
            onClick={() => setEditing(true)}
          >
            <Pencil className="size-4" />
            <span className="sr-only">{t("edit")}</span>
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p className="font-medium">
          {formatDateTime(reservation.reserved_at, locale, timeZone)}
        </p>
        <p className="text-muted-foreground">
          {t("partySize")}: {reservation.party_size} · {t("duration")}:{" "}
          {reservation.duration_minutes} {t("minutes")}
        </p>
        <p className="text-muted-foreground">
          {t("table")}:{" "}
          {reservation.table
            ? t("tableOption", {
                table: reservation.table.label,
                seats: reservation.table.seats,
              })
            : t("noTable")}
        </p>
        {reservation.customer_phone ? (
          <p className="text-muted-foreground">
            {t("customerPhone")}: {reservation.customer_phone}
          </p>
        ) : null}
        {reservation.notes ? (
          <p className="whitespace-pre-wrap rounded-md bg-muted p-2 text-xs">
            {reservation.notes}
          </p>
        ) : null}

        {canManage ? (
          <div className="flex flex-wrap gap-1 border-t border-border pt-3">
            {RESERVATION_STATUSES.filter(
              (status) =>
                status !== reservation.status &&
                !(
                  isArchivedReservationStatus(reservation.status) &&
                  isActiveReservationStatus(status)
                ),
            ).map((status) => (
              <form key={status} action={setReservationStatusAction}>
                <input type="hidden" name="id" value={reservation.id} />
                <input type="hidden" name="status" value={status} />
                <Button type="submit" size="sm" variant="outline">
                  {t("markStatus", { status: statusT(status) })}
                </Button>
              </form>
            ))}
            {canDelete ? (
              <form
                action={deleteReservationAction}
                onSubmit={(event) => {
                  if (!window.confirm(t("confirmDelete"))) {
                    event.preventDefault();
                  }
                }}
              >
                <input type="hidden" name="id" value={reservation.id} />
                <Button type="submit" size="sm" variant="danger">
                  <Trash2 className="size-4" />
                  {t("delete")}
                </Button>
              </form>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function ReservationManager({
  upcoming,
  past,
  tables,
  timeZone,
  locale,
  defaultDateTime,
  now,
  canManage,
}: Props) {
  const t = useTranslations("reservationsAdmin");

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        {canManage ? (
          <details className="w-full max-w-xl">
            <summary className={buttonClasses({ size: "sm" })}>
              <Plus className="size-4" />
              {t("addReservation")}
            </summary>
            <div className="mt-2">
              <ReservationForm
                tables={tables}
                timeZone={timeZone}
                defaultDateTime={defaultDateTime}
              />
            </div>
          </details>
        ) : null}
      </header>

      {!canManage ? <Alert>{t("readOnly")}</Alert> : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">{t("upcoming")}</h2>
        {upcoming.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              {t("emptyUpcoming")}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {upcoming.map((reservation) => (
              <ReservationCard
                key={reservation.id}
                reservation={reservation}
                tables={tables}
                timeZone={timeZone}
                locale={locale}
                defaultDateTime={defaultDateTime}
                now={now}
                canManage={canManage}
              />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">{t("past")}</h2>
        {past.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              {t("emptyPast")}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {past.map((reservation) => (
              <ReservationCard
                key={reservation.id}
                reservation={reservation}
                tables={tables}
                timeZone={timeZone}
                locale={locale}
                defaultDateTime={defaultDateTime}
                now={now}
                canManage={canManage}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
