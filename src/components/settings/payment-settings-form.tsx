"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  updatePaymentSettingsAction,
  type PaymentSettingsFormState,
} from "@/lib/payments/actions";
import { ENABLED_PAYMENT_METHODS } from "@/lib/payments/schemas";
import type { EnabledPaymentMethod, PosMode } from "@/types/database";

const initialState: PaymentSettingsFormState = {};

type Props = {
  methods: readonly EnabledPaymentMethod[];
  posMode: PosMode;
  stripeConfigured: boolean;
  posExportConfigured: boolean;
  ownerOnly: boolean;
};

const methodLabels = {
  cash: "providers.cash",
  card: "providers.stripe",
  interac: "providers.interac",
} as const;

/**
 * Owner controls for per-restaurant payment integrations. Secrets are never
 * accepted here; an unavailable integration is shown but cannot be enabled.
 */
export function PaymentSettingsForm({
  methods,
  posMode,
  stripeConfigured,
  posExportConfigured,
  ownerOnly,
}: Props) {
  const t = useTranslations("paymentsUi");
  const errors = useTranslations("paymentsUi.errors");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    updatePaymentSettingsAction,
    initialState,
  );

  if (ownerOnly) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("manageTitle")}</CardTitle>
          <CardDescription>{t("ownerOnly")}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <form action={formAction} className="max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle>{t("manageTitle")}</CardTitle>
          <CardDescription>{t("manageSubtitle")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {state.error ? (
            <Alert variant="danger">{errors(state.error)}</Alert>
          ) : null}
          {state.success ? <Alert variant="success">{t("saved")}</Alert> : null}

          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">
              {t("acceptedMethods")}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {ENABLED_PAYMENT_METHODS.map((method) => {
                const unavailable =
                  method === "card" && !stripeConfigured;
                return (
                  <div key={method} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <input
                        id={`payment-method-${method}`}
                        type="checkbox"
                        name="paymentMethods"
                        value={method}
                        defaultChecked={methods.includes(method)}
                        disabled={unavailable || pending}
                        className="size-4 accent-primary"
                      />
                      <Label htmlFor={`payment-method-${method}`}>
                        {t(methodLabels[method])}
                      </Label>
                    </div>
                    {unavailable ? (
                      <p className="pl-6 text-xs text-amber-600">
                        {t("cardRequiresStripe")}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">{t("methodHint")}</p>
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor="payment-pos-mode">{t("posControlTitle")}</Label>
            <select
              id="payment-pos-mode"
              name="posMode"
              defaultValue={posMode}
              disabled={pending}
              className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="demo">{t("posModeDemo")}</option>
              <option value="export" disabled={!posExportConfigured}>
                {t("posModeExport")}
              </option>
            </select>
            <p className="text-xs text-muted-foreground">
              {!posExportConfigured
                ? `${t("exportUnavailable")} ${t("posControlHint")}`
                : t("posControlHint")}
            </p>
          </div>

          <Button type="submit" disabled={pending}>
            {pending ? common("saving") : common("save")}
          </Button>
        </CardContent>
      </Card>
    </form>
  );
}
