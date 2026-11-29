"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  updateRestaurantSettingsAction,
  type SettingsFormState,
} from "@/lib/settings/actions";
import { CANADIAN_TIMEZONES } from "@/lib/settings/schemas";
import type { RestaurantRow } from "@/types/database";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: SettingsFormState = {};

export function SettingsForm({ restaurant }: { restaurant: RestaurantRow }) {
  const t = useTranslations("settingsAdmin");
  const errors = useTranslations("settingsAdmin.errors");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    updateRestaurantSettingsAction,
    initialState,
  );
  // A submitted form is reset after the action resolves. Feed raw values back
  // as defaults on failure so validation errors do not erase the user's input.
  const values = state.values;

  return (
    <form action={formAction} className="max-w-2xl space-y-6">
      {state.error ? (
        <Alert variant="danger">{errors(state.error)}</Alert>
      ) : null}
      {state.success ? (
        <Alert variant="success">{t("saved")}</Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("identityTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="settings-name">{t("name")}</Label>
            <Input
              id="settings-name"
              name="name"
              defaultValue={values?.name ?? restaurant.name}
              required
              minLength={2}
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-slug">{t("slug")}</Label>
            <Input
              id="settings-slug"
              name="slug"
              defaultValue={values?.slug ?? restaurant.slug}
              required
              maxLength={80}
            />
            <p className="text-xs text-muted-foreground">{t("slugHint")}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-address">{t("address")}</Label>
            <Input
              id="settings-address"
              name="address"
              defaultValue={values?.address ?? restaurant.address ?? ""}
              maxLength={200}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-phone">{t("phone")}</Label>
            <Input
              id="settings-phone"
              name="phone"
              defaultValue={values?.phone ?? restaurant.phone ?? ""}
              maxLength={30}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("localizationTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="settings-timezone">{t("timezone")}</Label>
              <select
                id="settings-timezone"
                name="timezone"
                defaultValue={values?.timezone ?? restaurant.timezone}
                className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
              >
                {CANADIAN_TIMEZONES.map((timezone) => (
                  <option key={timezone} value={timezone}>
                    {timezone}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settings-defaultLocale">
                {t("defaultLocale")}
              </Label>
              <select
                id="settings-defaultLocale"
                name="defaultLocale"
                defaultValue={values?.defaultLocale ?? restaurant.default_locale}
                className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
              >
                <option value="en">{common("english")}</option>
                <option value="fr">{common("french")}</option>
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-currency">{t("currency")}</Label>
            <Input id="settings-currency" value="CAD" readOnly />
            <input type="hidden" name="currency" value="CAD" />
            <p className="text-xs text-muted-foreground">{t("currencyHint")}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("taxTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="settings-defaultTaxRate">
              {t("defaultTaxRate")}
            </Label>
            <Input
              id="settings-defaultTaxRate"
              name="defaultTaxRatePercent"
              type="number"
              min={0}
              max={30}
              step="0.01"
              defaultValue={
                values?.defaultTaxRatePercent ??
                String(restaurant.default_tax_rate_bps / 100)
              }
              required
            />
            <p className="text-xs text-muted-foreground">{t("taxRateHint")}</p>
            <p className="text-xs text-muted-foreground">{t("taxHistoryHint")}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("publicTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              name="isPublished"
              defaultChecked={values ? values.isPublished : restaurant.is_published}
              className="size-4"
            />
            {t("isPublished")}
          </label>
          <p className="text-xs text-muted-foreground">{t("publishHint")}</p>
          <Button type="submit" disabled={pending}>
            {pending ? common("saving") : common("save")}
          </Button>
        </CardContent>
      </Card>
    </form>
  );
}
