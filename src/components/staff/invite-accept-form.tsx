"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { signOutAndContinueAction } from "@/lib/auth/actions";
import { acceptStaffInvitationAction } from "@/lib/staff/actions";
import { normalizeEmail } from "@/lib/staff/schemas";
import type {
  AcceptInviteActionState,
  InviteDetailsView,
} from "@/lib/staff/types";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const initialState: AcceptInviteActionState = {};

export function InviteAcceptForm({
  token,
  details,
  currentUserEmail,
  isSignedIn,
  timeZone,
}: {
  token: string;
  details: InviteDetailsView;
  currentUserEmail: string | null;
  isSignedIn: boolean;
  timeZone: string;
}) {
  const t = useTranslations("staffAdmin");
  const errors = useTranslations("staffAdmin.errors");
  const roles = useTranslations("roles");
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(
    acceptStaffInvitationAction,
    initialState,
  );

  const emailMismatch =
    isSignedIn &&
    normalizeEmail(currentUserEmail ?? "") !== normalizeEmail(details.email);
  const canAccept =
    details.status === "pending" && isSignedIn && !emailMismatch && !state.success;

  const signInParams = new URLSearchParams({
    next: `/invite/${token}`,
    email: details.email,
  });
  const signInHref = `/login?${signInParams.toString()}`;
  const signupHref = `/signup?${signInParams.toString()}`;

  const expiresAt = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timeZone || "UTC",
  }).format(new Date(details.expiresAt));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("acceptTitle", { restaurant: details.restaurantName })}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t("acceptSubtitle", { role: roles(details.role) })}
        </p>

        <dl className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <dt className="text-muted-foreground">{t("role")}:</dt>
            <dd>
              <Badge variant="primary">{roles(details.role)}</Badge>
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("invitedEmailLabel")}:</dt>
            <dd className="break-all font-medium">{details.email}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("expiresLabel")}:</dt>
            <dd>{expiresAt}</dd>
          </div>
        </dl>

        {state.success ? (
          <Alert variant="success">
            <p>{t("acceptedSuccess")}</p>
            {state.alreadyAccepted ? <p>{t("alreadyAccepted")}</p> : null}
            <Link href="/dashboard" className="mt-2 inline-block underline">
              {t("openDashboard")}
            </Link>
          </Alert>
        ) : null}

        {!isSignedIn ? (
          <Alert variant="warning">
            <p>{t("signInRequired")}</p>
            <p className="mt-1">
              {t("signInPrompt", { email: details.email })}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Link href={signupHref} className={buttonClasses({ size: "sm" })}>
                {t("createAccountAction")}
              </Link>
              <Link href={signInHref} className="text-sm font-semibold underline">
                {t("haveAccountAction")}
              </Link>
            </div>
          </Alert>
        ) : null}

        {isSignedIn && emailMismatch ? (
          <Alert variant="warning">
            <p>
              {t("emailMismatch", {
                currentEmail: currentUserEmail ?? "",
                email: details.email,
              })}
            </p>
            <form action={signOutAndContinueAction}>
              <input type="hidden" name="next" value={`/invite/${token}`} />
              <button type="submit" className="mt-2 text-sm font-semibold underline">
                {t("switchAccountAction")}
              </button>
            </form>
          </Alert>
        ) : null}

        {details.status === "expired" ? (
          <Alert variant="danger">{errors("expired")}</Alert>
        ) : null}
        {details.status === "revoked" ? (
          <Alert variant="danger">{errors("revoked")}</Alert>
        ) : null}
        {details.status === "accepted" && !state.success ? (
          <Alert variant="info">{t("alreadyAccepted")}</Alert>
        ) : null}

        {state.error ? (
          <Alert variant="danger">{errors(state.error)}</Alert>
        ) : null}

        <form action={formAction}>
          <input type="hidden" name="token" value={token} />
          <Button type="submit" disabled={!canAccept || pending}>
            {pending ? t("accepting") : t("acceptAction")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
