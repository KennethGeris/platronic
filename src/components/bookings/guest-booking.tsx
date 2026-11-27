"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  CalendarCheck,
  Check,
  Clock3,
  Minus,
  Plus,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatBookingDayParts,
  formatBookingTime,
  getBookingDayDates,
} from "@/lib/bookings/dates";
import {
  BOOKING_ERROR_CODES,
  bookingAvailabilitySchema,
  createBookingResultSchema,
  type BookingConfirmation,
  type BookingErrorCode,
  type BookingSlot,
} from "@/lib/bookings/schemas";
import {
  getDaySchedule,
  isDateClosed,
  type ClosureInput,
  type WeeklyHourInput,
} from "@/lib/hours/schedule";
import { cn } from "@/lib/utils";

const REFRESH_INTERVAL_MS = 20_000;

type Props = {
  slug: string;
  restaurantName: string;
  today: string;
  locale: string;
  orderHref: string | null;
  weeklyHours: WeeklyHourInput[];
  closures: ClosureInput[];
};

function isBookingError(value: unknown): value is BookingErrorCode {
  return (
    typeof value === "string" &&
    (BOOKING_ERROR_CODES as readonly string[]).includes(value)
  );
}

function bookingErrorFromResponse(body: unknown): BookingErrorCode {
  if (typeof body === "object" && body !== null && "error" in body) {
    const code = (body as { error: unknown }).error;
    if (isBookingError(code)) {
      return code;
    }
  }
  return "generic";
}

export function GuestBooking({
  slug,
  restaurantName,
  today,
  locale,
  orderHref,
  weeklyHours,
  closures,
}: Props) {
  const t = useTranslations("booking");
  const common = useTranslations("common");
  const dates = useMemo(() => getBookingDayDates(today), [today]);

  const [party, setParty] = useState(2);
  const [dayIndex, setDayIndex] = useState(0);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [slots, setSlots] = useState<BookingSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<BookingErrorCode | null>(null);
  const [availabilityClosed, setAvailabilityClosed] = useState(false);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<BookingErrorCode | null>(null);
  const [confirmation, setConfirmation] = useState<BookingConfirmation | null>(
    null,
  );
  const [refreshKey, setRefreshKey] = useState(0);

  const requestIdRef = useRef<string | null>(null);
  const selectedTimeRef = useRef<string | null>(null);
  const hasLoadedRef = useRef(false);
  const date = dates[dayIndex] ?? today;
  const selectedDayClosed = isDateClosed(weeklyHours, closures, date);

  const resetForNewQuery = () => {
    hasLoadedRef.current = false;
    setSlots([]);
    setAvailabilityClosed(false);
    setClosedReason(null);
    selectedTimeRef.current = null;
    setSelectedTime(null);
    setSubmitError(null);
    requestIdRef.current = null;
    setLoading(true);
  };

  useEffect(() => {
    if (confirmation) {
      return;
    }

    let active = true;
    let requestSequence = 0;

    const load = async () => {
      const currentRequest = ++requestSequence;
      if (!hasLoadedRef.current) {
        setLoading(true);
      }
      setLoadError(null);

      try {
        const params = new URLSearchParams({
          slug,
          date,
          party: String(party),
        });
        const response = await fetch(`/api/public/bookings?${params}`, {
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(
            bookingErrorFromResponse(await response.json().catch(() => null)),
          );
        }

        const parsed = bookingAvailabilitySchema.safeParse(
          await response.json(),
        );
        if (!parsed.success) {
          throw new Error("Invalid availability response");
        }
        if (!active || currentRequest !== requestSequence) {
          return;
        }

        const freshSlots = parsed.data.slots;
        const previousSelection = selectedTimeRef.current;
        setAvailabilityClosed(parsed.data.isClosed);
        setClosedReason(
          parsed.data.closedReason ??
            getDaySchedule(weeklyHours, closures, date).reason,
        );
        setSlots(freshSlots);
        if (
          previousSelection &&
          !freshSlots.some(
            (slot) => slot.time === previousSelection && slot.available,
          )
        ) {
          selectedTimeRef.current = null;
          setSelectedTime(null);
          setSubmitError("slotUnavailable");
        }
        setLastChecked(new Date());
        hasLoadedRef.current = true;
      } catch (error) {
        const code =
          error instanceof Error && isBookingError(error.message)
            ? error.message
            : "generic";
        if (active && currentRequest === requestSequence) {
          setLoadError(code);
        }
      } finally {
        if (active && currentRequest === requestSequence) {
          setLoading(false);
        }
      }
    };

    void load();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void load();
      }
    }, REFRESH_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void load();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [slug, date, party, confirmation, refreshKey, weeklyHours, closures]);

  const availableTimes = slots.filter((slot) => slot.available);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTime || !name.trim() || !phone.trim()) {
      return;
    }
    if (!requestIdRef.current) {
      requestIdRef.current = crypto.randomUUID();
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const response = await fetch("/api/public/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: requestIdRef.current,
          slug,
          date,
          time: selectedTime,
          party,
          customerName: name.trim(),
          customerPhone: phone.trim(),
          notes: notes.trim(),
        }),
      });

      const payload: unknown = await response.json();
      if (!response.ok) {
        const error = isBookingError(
          (payload as { error?: unknown } | null)?.error,
        )
          ? (payload as { error: BookingErrorCode }).error
          : "generic";
        setSubmitError(error);
        if (error === "slotUnavailable" || error === "invalidSlot") {
          selectedTimeRef.current = null;
          setSelectedTime(null);
          setRefreshKey((value) => value + 1);
        }
        return;
      }

      const parsed = createBookingResultSchema.safeParse(payload);
      if (!parsed.success || !parsed.data.ok) {
        setSubmitError(
          parsed.success && !parsed.data.ok ? parsed.data.error : "generic",
        );
        return;
      }

      setConfirmation(parsed.data.booking);
      requestIdRef.current = null;
    } catch {
      setSubmitError("generic");
    } finally {
      setSubmitting(false);
    }
  };

  const bookAgain = () => {
    setConfirmation(null);
    selectedTimeRef.current = null;
    setSelectedTime(null);
    setSlots([]);
    setLoadError(null);
    setSubmitError(null);
    setLastChecked(null);
    hasLoadedRef.current = false;
    requestIdRef.current = null;
    setRefreshKey((value) => value + 1);
  };

  const dayLabels = dates.map((value, index) => ({
    value,
    ...formatBookingDayParts(value, locale),
    isToday: index === 0,
    isTomorrow: index === 1,
    closed: isDateClosed(weeklyHours, closures, value),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("subtitle", { restaurant: restaurantName })}
          </p>
        </div>
        <Badge variant="success" className="gap-1.5">
          <span className="size-1.5 rounded-full bg-green-600" aria-hidden="true" />
          {t("live")}
        </Badge>
      </div>

      {confirmation ? (
        <Card className="border-success/40">
          <CardHeader className="space-y-2">
            <span className="grid size-11 place-items-center rounded-full bg-success-soft text-success">
              <Check className="size-5" aria-hidden="true" />
            </span>
            <CardTitle>{t("confirmedTitle")}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {t("confirmedBody")}
            </p>
          </CardHeader>
          <CardContent className="space-y-5">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md bg-muted/60 p-3">
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t("reference")}
                </dt>
                <dd className="mt-1 font-mono text-lg font-bold">
                  {confirmation.reference}
                </dd>
              </div>
              <div className="rounded-md bg-muted/60 p-3">
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t("partyLabel")}
                </dt>
                <dd className="mt-1 text-lg font-semibold">
                  {confirmation.party}
                </dd>
              </div>
              <div className="rounded-md bg-muted/60 p-3">
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t("when")}
                </dt>
                <dd className="mt-1 font-semibold">
                  {formatBookingDayParts(confirmation.date, locale).full} ·{" "}
                  {formatBookingTime(confirmation.time, locale)}
                </dd>
              </div>
              <div className="rounded-md bg-muted/60 p-3">
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t("tableLabel")}
                </dt>
                <dd className="mt-1 font-semibold">{confirmation.tableLabel}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={bookAgain}>
                <CalendarCheck className="size-4" aria-hidden="true" />
                {t("again")}
              </Button>
              {orderHref ? (
                <Link
                  href={orderHref}
                  className={buttonClasses({ size: "md" })}
                >
                  {t("backToOrder")}
                </Link>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="space-y-1">
            <CardTitle>{t("findTable")}</CardTitle>
            <p className="text-sm text-muted-foreground">{t("findTableHint")}</p>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Users className="size-4 text-muted-foreground" aria-hidden="true" />
                {t("partySize")}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label={t("fewerGuests")}
                  disabled={party <= 1}
                  onClick={() => {
                    resetForNewQuery();
                    setParty((value) => Math.max(1, value - 1));
                  }}
                >
                  <Minus className="size-4" aria-hidden="true" />
                </Button>
                <output className="w-8 text-center text-lg font-bold" aria-live="polite">
                  {party}
                </output>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label={t("moreGuests")}
                  disabled={party >= 20}
                  onClick={() => {
                    resetForNewQuery();
                    setParty((value) => Math.min(20, value + 1));
                  }}
                >
                  <Plus className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">{t("day")}</legend>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                {dayLabels.map((day, index) => (
                  <button
                    key={day.value}
                    type="button"
                    aria-pressed={index === dayIndex}
                    onClick={() => {
                      resetForNewQuery();
                      setDayIndex(index);
                    }}
                    className={cn(
                      "flex min-w-0 flex-col items-center rounded-md border px-2 py-2 text-xs transition-colors sm:text-sm",
                      index === dayIndex
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card hover:bg-muted",
                    )}
                  >
                    <span className="text-xs font-medium opacity-80">
                      {day.closed
                        ? t("closed")
                        : day.isToday
                          ? t("today")
                          : day.isTomorrow
                            ? t("tomorrow")
                            : day.weekday}
                    </span>
                    <span className="font-semibold">{day.dayMonth}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                <span>{t("time")}</span>
                {lastChecked ? (
                  <span className="text-xs font-normal text-muted-foreground">
                    {t("checkedAt", {
                      time: new Intl.DateTimeFormat(locale, {
                        hour: "numeric",
                        minute: "2-digit",
                        second: "2-digit",
                      }).format(lastChecked),
                    })}
                  </span>
                ) : null}
              </legend>

              {selectedDayClosed || availabilityClosed ? (
                <Alert>
                  {closedReason
                    ? t("closedBodyWithReason", { reason: closedReason })
                    : t("closedBody")}
                </Alert>
              ) : loading && slots.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Clock3 className="size-4 animate-pulse" aria-hidden="true" />
                  {t("loading")}
                </p>
              ) : loadError ? (
                <Alert variant="danger">
                  {loadError === "rateLimited"
                    ? t("errors.rateLimited")
                    : loadError === "restaurantUnavailable"
                      ? t("errors.restaurantUnavailable")
                      : t("loadError")}
                </Alert>
              ) : availableTimes.length === 0 ? (
                <Alert>{t("noSlots")}</Alert>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
                  {slots.map((slot) => (
                    <button
                      key={slot.time}
                      type="button"
                      disabled={!slot.available}
                      aria-pressed={selectedTime === slot.time}
                      onClick={() => {
                        selectedTimeRef.current = slot.time;
                        setSelectedTime(slot.time);
                        setSubmitError(null);
                        requestIdRef.current = null;
                      }}
                      className={cn(
                        "rounded-md border px-2 py-2 text-sm font-semibold transition-colors",
                        !slot.available
                          ? "cursor-not-allowed border-border bg-muted text-muted-foreground opacity-50 line-through"
                          : selectedTime === slot.time
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card hover:border-primary hover:text-primary",
                      )}
                    >
                      {formatBookingTime(slot.time, locale)}
                    </button>
                  ))}
                </div>
              )}
            </fieldset>

            <form onSubmit={submit} className="space-y-4 border-t border-border pt-5">
              {submitError ? (
                <Alert variant="danger">{t(`errors.${submitError}`)}</Alert>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="booking-name">{t("name")}</Label>
                  <Input
                    id="booking-name"
                    autoComplete="name"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={t("namePlaceholder")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="booking-phone">{t("phone")}</Label>
                  <Input
                    id="booking-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    required
                    minLength={3}
                    maxLength={40}
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    placeholder={t("phonePlaceholder")}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="booking-notes">{t("notes")}</Label>
                <Input
                  id="booking-notes"
                  maxLength={300}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder={t("notesPlaceholder")}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t("consent")}</p>
              <Button
                type="submit"
                size="lg"
                className="w-full sm:w-auto"
                disabled={!selectedTime || submitting || !name.trim() || !phone.trim()}
              >
                <CalendarCheck className="size-4" aria-hidden="true" />
                {submitting
                  ? common("saving")
                  : selectedTime
                    ? t("confirm", { time: formatBookingTime(selectedTime, locale) })
                    : t("pickTime")}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
