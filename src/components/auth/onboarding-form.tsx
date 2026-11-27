"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { RestaurantFields } from "@/components/auth/restaurant-fields";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  createRestaurantAction,
  type AuthFormState,
} from "@/lib/auth/actions";

const initialState: AuthFormState = {};

export function OnboardingForm({
  hasRestaurants = false,
}: {
  hasRestaurants?: boolean;
}) {
  const t = useTranslations("onboarding");
  const auth = useTranslations("auth");
  const [state, formAction, pending] = useActionState(
    createRestaurantAction,
    initialState,
  );

  return (
    <form action={formAction} className="space-y-5">
      {state.error ? <Alert variant="danger">{auth(state.error)}</Alert> : null}

      <RestaurantFields />

      <Button type="submit" className="w-full" disabled={pending}>
        {pending
          ? auth("creating")
          : t(hasRestaurants ? "addRestaurant" : "createRestaurant")}
      </Button>
    </form>
  );
}
