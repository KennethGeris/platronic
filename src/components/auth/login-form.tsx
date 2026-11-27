"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signInAction, type AuthFormState } from "@/lib/auth/actions";

const initialState: AuthFormState = {};

export function LoginForm({
  next,
  defaultEmail,
}: {
  next: string;
  defaultEmail?: string | null;
}) {
  const t = useTranslations("auth");
  const common = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    signInAction,
    initialState,
  );
  const signupParams = new URLSearchParams({ next });
  if (defaultEmail) {
    signupParams.set("email", defaultEmail);
  }
  const signupHref = `/signup?${signupParams.toString()}`;

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="next" value={next} />
      {state.error ? <Alert variant="danger">{t(state.error)}</Alert> : null}

      <div className="space-y-1.5">
        <Label htmlFor="email">{common("email")}</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          defaultValue={defaultEmail ?? ""}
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
          autoComplete="current-password"
          required
        />
        {state.fieldErrors?.password?.[0] ? (
          <p className="text-xs font-medium text-danger">
            {state.fieldErrors.password[0]}
          </p>
        ) : null}
      </div>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? t("signingIn") : t("signInAction")}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        {t("noAccount")}{" "}
        <Link
          href={signupHref}
          className="font-semibold text-primary hover:underline"
        >
          {t("createAccount")}
        </Link>
      </p>
    </form>
  );
}
