"use client";

import { useEffect, useActionState, useRef } from "react";
import { useTranslations } from "next-intl";
import { adjustLoyaltyPointsAction } from "@/lib/customers/actions";
import type { CustomerActionState } from "@/lib/customers/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CustomerFormFeedback } from "./customer-form-feedback";

const initialState: CustomerActionState = {};

export function LoyaltyForm({
  customerId,
  canManuallyCorrect,
}: {
  customerId: string;
  canManuallyCorrect: boolean;
}) {
  const t = useTranslations("customersUi");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    adjustLoyaltyPointsAction,
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.success) {
      formRef.current?.reset();
    }
  }, [state.success]);

  return (
    <form ref={formRef} action={formAction} className="space-y-3">
      <input type="hidden" name="customerId" value={customerId} />
      <CustomerFormFeedback state={state} success="pointsSaved" />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`points-delta-${customerId}`}>{t("pointsDelta")}</Label>
          <Input
            id={`points-delta-${customerId}`}
            name="pointsDelta"
            type="number"
            step={1}
            min={-100000}
            max={100000}
            inputMode="numeric"
            placeholder="+5"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`points-reason-${customerId}`}>{t("reason")}</Label>
          <Input
            id={`points-reason-${customerId}`}
            name="reason"
            maxLength={280}
            placeholder={t("reasonPlaceholder")}
            required
          />
        </div>
      </div>
      {canManuallyCorrect ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="manualCorrection"
            value="on"
            className="mt-1 size-4"
          />
          <span>
            {t("manualCorrection")}
            <span className="block text-xs text-muted-foreground">
              {t("manualCorrectionHint")}
            </span>
          </span>
        </label>
      ) : null}
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? common("saving") : t("adjustPoints")}
      </Button>
    </form>
  );
}
