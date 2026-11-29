"use client";

import { useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  addRestaurantClosureAction,
  deleteRestaurantClosureAction,
  updateOpeningHoursAction,
  type HoursFormState,
} from "@/lib/settings/opening-hours-actions";
import {
  WEEKDAYS,
  defaultWeeklyHours,
  normalizeWeeklyHours,
} from "@/lib/hours/schedule";
import type {
  RestaurantClosureRow,
  RestaurantOpeningHourRow,
} from "@/types/database";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: HoursFormState = {};

type Props = {
  hours: RestaurantOpeningHourRow[];
  closures: RestaurantClosureRow[];
};

function HoursFeedback({ state, savedKey }: {
  state: HoursFormState;
  savedKey: string;
}) {
  const t = useTranslations("settingsAdmin");
  const errors = useTranslations("settingsAdmin.errors");

  if (state.error) {
    return <Alert variant="danger">{errors(state.error)}</Alert>;
  }
  if (state.success) {
    return <Alert variant="success">{t(savedKey)}</Alert>;
  }
  return null;
}

export function OpeningHoursForm({ hours, closures }: Props) {
  const t = useTranslations("settingsAdmin");
  const common = useTranslations("common");
  const locale = useLocale();
  const localePrefix = locale.startsWith("fr") ? "fr" : "en";
  const defaults = normalizeWeeklyHours(hours);
  const fallback = defaultWeeklyHours();

  const [hoursState, saveHours, hoursPending] = useActionState(
    updateOpeningHoursAction,
    initialState,
  );
  const [closureState, addClosure, closurePending] = useActionState(
    addRestaurantClosureAction,
    initialState,
  );
  // React resets submitted forms after the action settles; echo raw values back
  // so a validation error does not erase the edited schedule or closure.
  const hoursValues = hoursState.values;
  const closureValues = closureState.closureValues;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("hoursTitle")}</CardTitle>
          <p className="text-sm text-muted-foreground">{t("hoursHint")}</p>
        </CardHeader>
        <CardContent>
          <form action={saveHours} className="space-y-4">
            <HoursFeedback state={hoursState} savedKey="savedHours" />
            <div className="space-y-2">
              {WEEKDAYS.map((weekday, index) => {
                const value = hoursValues?.[index] ?? defaults[index] ?? fallback[index];
                return (
                  <div
                    key={weekday.value}
                    className="grid items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 sm:grid-cols-[1fr_auto_7rem_7rem]"
                  >
                    <span className="text-sm font-medium">
                      {weekday[localePrefix]}
                    </span>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        name={`closed-${weekday.value}`}
                        defaultChecked={value.isClosed}
                        className="size-4"
                      />
                      {t("closed")}
                    </label>
                    <Input
                      name={`openTime-${weekday.value}`}
                      type="time"
                      step={1800}
                      defaultValue={value.openTime}
                      aria-label={`${weekday[localePrefix]} ${t("open")}`}
                    />
                    <Input
                      name={`closeTime-${weekday.value}`}
                      type="time"
                      step={1800}
                      defaultValue={value.closeTime}
                      aria-label={`${weekday[localePrefix]} ${t("close")}`}
                    />
                  </div>
                );
              })}
            </div>
            <Button type="submit" disabled={hoursPending}>
              {hoursPending ? common("saving") : t("saveHours")}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("closuresTitle")}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {t("closuresSubtitle")}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            action={addClosure}
            className="grid gap-3 sm:grid-cols-[11rem_11rem_1fr_auto]"
          >
            <div className="space-y-1.5">
              <Label htmlFor="closure-starts-on">{t("closedOn")}</Label>
              <Input
                id="closure-starts-on"
                name="startsOn"
                type="date"
                defaultValue={closureValues?.startsOn}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="closure-ends-on">{t("closureEndsOn")}</Label>
              <Input
                id="closure-ends-on"
                name="endsOn"
                type="date"
                defaultValue={closureValues?.endsOn}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="closure-reason">{t("closureReason")}</Label>
              <Input
                id="closure-reason"
                name="reason"
                defaultValue={closureValues?.reason}
                maxLength={80}
                placeholder={t("closureReasonPlaceholder")}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={closurePending}>
                {closurePending ? common("saving") : t("addClosure")}
              </Button>
            </div>
            <div className="sm:col-span-4">
              <HoursFeedback state={closureState} savedKey="savedClosure" />
            </div>
          </form>

          {closures.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noClosures")}</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {closures.map((closure) => (
                <li
                  key={closure.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span className="font-medium">
                    {closure.starts_on === closure.ends_on
                      ? closure.starts_on
                      : `${closure.starts_on}–${closure.ends_on}`}
                  </span>
                  <span className="text-muted-foreground">
                    {closure.reason || t("closed")}
                  </span>
                  <form action={deleteRestaurantClosureAction.bind(null, closure.id)}>
                    <Button type="submit" size="sm" variant="outline">
                      {t("removeClosure")}
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
