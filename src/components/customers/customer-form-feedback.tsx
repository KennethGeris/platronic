"use client";

import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/alert";
import type { CustomerActionState } from "@/lib/customers/types";

export function CustomerFormFeedback({
  state,
  success = "saved",
}: {
  state: CustomerActionState;
  success?: "saved" | "pointsSaved";
}) {
  const t = useTranslations("customersUi");
  const errors = useTranslations("customersUi.errors");

  if (state.error) {
    return <Alert variant="danger">{errors(state.error)}</Alert>;
  }
  if (state.success) {
    return <Alert variant="success">{t(success)}</Alert>;
  }
  return null;
}
