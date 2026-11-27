"use client";

import { useEffect, useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  createCustomerAction,
  updateCustomerAction,
} from "@/lib/customers/actions";
import type {
  CustomerActionState,
  CustomerView,
} from "@/lib/customers/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CustomerFormFeedback } from "./customer-form-feedback";

const initialState: CustomerActionState = {};

export function CustomerForm({
  customer,
  onDone,
}: {
  customer?: CustomerView;
  onDone?: () => void;
}) {
  const t = useTranslations("customersUi");
  const common = useTranslations("common");
  const action = customer ? updateCustomerAction : createCustomerAction;
  const [state, formAction, pending] = useActionState(action, initialState);
  const key = customer?.id ?? "new";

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
      {customer ? <input type="hidden" name="id" value={customer.id} /> : null}
      <CustomerFormFeedback state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`customer-name-${key}`}>{t("name")}</Label>
          <Input
            id={`customer-name-${key}`}
            name="name"
            defaultValue={customer?.name ?? ""}
            required
            maxLength={120}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`customer-email-${key}`}>
            {common("email")} <span className="text-muted-foreground">({common("optional")})</span>
          </Label>
          <Input
            id={`customer-email-${key}`}
            name="email"
            type="email"
            defaultValue={customer?.email ?? ""}
            maxLength={254}
            placeholder="ada@example.com"
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`customer-phone-${key}`}>
          {t("phone")} <span className="text-muted-foreground">({common("optional")})</span>
        </Label>
        <Input
          id={`customer-phone-${key}`}
          name="phone"
          type="tel"
          defaultValue={customer?.phone ?? ""}
          maxLength={32}
          placeholder="6135550123"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`customer-notes-${key}`}>
          {t("notes")} <span className="text-muted-foreground">({common("optional")})</span>
        </Label>
        <Textarea
          id={`customer-notes-${key}`}
          name="notes"
          defaultValue={customer?.notes ?? ""}
          maxLength={1000}
          rows={3}
        />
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
