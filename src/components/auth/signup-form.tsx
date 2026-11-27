"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { RestaurantFields } from "@/components/auth/restaurant-fields";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signUpAction, type AuthFormState } from "@/lib/auth/actions";

const initialState: AuthFormState = {};

export type InviteSignupDetails = {
  email: string;
  restaurantName: string;
};

export function SignUpForm({
  next,
  invite,
  defaultEmail,
}: {
  next: string;
  invite?: InviteSignupDetails | null;
  defaultEmail?: string | null;
}) {
  const t = useTranslations("auth");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    signUpAction,
    initialState,
  );
  const signInParams = new URLSearchParams({ next });
  if (invite?.email) {
    signInParams.set("email", invite.email);
  }
  const signInHref = `/login?${signInParams.toString()}`;

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="next" value={next} />
      {state.error ? <Alert variant="danger">{t(state.error)}</Alert> : null}
      {state.checkEmail ? (
        <Alert variant="success">{t("confirmEmail")}</Alert>
      ) : null}

      {invite ? null : <RestaurantFields />}

      <div className="space-y-1.5">
        <Label htmlFor="fullName">{common("fullName")}</Label>
        <Input
          id="fullName"
          name="fullName"
          autoComplete="name"
          required
          minLength={2}
          maxLength={80}
        />
        {state.fieldErrors?.fullName?.[0] ? (
          <p className="text-xs font-medium text-danger">
            {state.fieldErrors.fullName[0]}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="email">{common("email")}</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          defaultValue={invite?.email ?? defaultEmail ?? ""}
          required
        />
        {state.fieldErrors?.email?.[0] ? (
          <p className="text-xs font-medium text-danger">
            {state.fieldErrors.email[0]}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="password">{common("password")}</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={72}
        />
        <p className="text-xs text-muted-foreground">{t("passwordHint")}</p>
        {state.fieldErrors?.password?.[0] ? (
          <p className="text-xs font-medium text-danger">
            {state.fieldErrors.password[0]}
          </p>
        ) : null}
      </div>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? t("creating") : t("createAccount")}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        {t("haveAccount")}{" "}
        <Link
          href={signInHref}
          className="font-semibold text-primary hover:underline"
        >
          {t("signInAction")}
        </Link>
      </p>
    </form>
  );
}
