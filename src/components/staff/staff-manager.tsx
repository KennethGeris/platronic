"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Copy } from "lucide-react";
import {
  changeStaffRoleAction,
  inviteStaffAction,
  revokeStaffInvitationAction,
  setStaffActiveAction,
} from "@/lib/staff/actions";
import {
  ASSIGNABLE_ROLES,
  INVITED_ROLES,
} from "@/lib/staff/schemas";
import type {
  InvitationStatus,
  StaffActionState,
  StaffInvitationView,
  StaffMemberView,
} from "@/lib/staff/types";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: StaffActionState = {};

const selectClass =
  "flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm";
const readOnlyInputClass =
  "flex h-10 w-full rounded-md border border-input bg-muted px-3 text-xs";

function formatDate(locale: string, iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    // An explicit restaurant timezone keeps server and browser output identical
    // while showing a time that matches the invitation's workspace.
    timeZone: timeZone || "UTC",
  }).format(new Date(iso));
}

function CopyLinkButton({ value }: { value: string }) {
  const t = useTranslations("staffAdmin");
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFailed(false);
    } catch {
      setCopied(false);
      setFailed(true);
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          readOnly
          value={value}
          aria-label={t("inviteLinkLabel")}
          onFocus={(event) => event.target.select()}
          className={readOnlyInputClass}
        />
        <Button type="button" size="sm" variant="outline" onClick={copy}>
          <Copy className="size-4" />
          {copied ? t("copied") : t("copyLink")}
        </Button>
      </div>
      {failed ? <p className="text-xs text-red-700">{t("copyFailed")}</p> : null}
    </div>
  );
}

function InviteForm() {
  const t = useTranslations("staffAdmin");
  const errors = useTranslations("staffAdmin.errors");
  const roles = useTranslations("roles");
  const [state, formAction, pending] = useActionState(
    inviteStaffAction,
    initialState,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("inviteTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("inviteSubtitle")}</p>
        {state.error ? (
          <Alert variant="danger">{errors(state.error)}</Alert>
        ) : null}
        {state.success ? (
          <Alert variant="success">{t("inviteCreated")}</Alert>
        ) : null}

        <form action={formAction} className="grid gap-4 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="staff-invite-email">{t("inviteEmail")}</Label>
            <Input
              id="staff-invite-email"
              name="email"
              type="email"
              required
              maxLength={320}
              placeholder="server@example.com"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="staff-invite-role">{t("inviteRole")}</Label>
            <select
              id="staff-invite-role"
              name="role"
              defaultValue="server"
              className={selectClass}
            >
              {INVITED_ROLES.map((role) => (
                <option key={role} value={role}>
                  {roles(role)}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? t("inviting") : t("inviteAction")}
          </Button>
        </form>

        <p className="text-xs text-muted-foreground">{t("inviteHint")}</p>
        {state.success && state.inviteUrl ? (
          <div className="space-y-2">
            <Label>{t("inviteLinkLabel")}</Label>
            <CopyLinkButton value={state.inviteUrl} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function MemberRow({
  member,
  currentUserId,
  activeOwnerCount,
}: {
  member: StaffMemberView;
  currentUserId: string;
  activeOwnerCount: number;
}) {
  const t = useTranslations("staffAdmin");
  const errors = useTranslations("staffAdmin.errors");
  const roles = useTranslations("roles");
  const [roleState, roleAction, rolePending] = useActionState(
    changeStaffRoleAction,
    initialState,
  );
  const [activeState, activeAction, activePending] = useActionState(
    setStaffActiveAction,
    initialState,
  );

  const isLastActiveOwner =
    member.role === "owner" && member.isActive && activeOwnerCount <= 1;

  return (
    <tr className="border-t border-border align-top">
      <td className="py-3 pr-3">
        <div className="font-medium">
          {member.name}
          {member.userId === currentUserId ? (
            <Badge className="ml-2" variant="primary">
              {t("you")}
            </Badge>
          ) : null}
        </div>
        <div className="text-xs text-muted-foreground">{member.email}</div>
      </td>
      <td className="py-3 pr-3">
        <form action={roleAction} className="flex flex-col gap-2">
          <input type="hidden" name="membershipId" value={member.membershipId} />
          <select
            name="role"
            defaultValue={member.role}
            aria-label={t("changeRole")}
            disabled={isLastActiveOwner || rolePending}
            className={selectClass}
          >
            {ASSIGNABLE_ROLES.map((role) => (
              <option key={role} value={role}>
                {roles(role)}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={isLastActiveOwner || rolePending}
            >
              {t("changeRole")}
            </Button>
            {roleState.success ? (
              <span className="text-xs text-muted-foreground">
                {t("roleSaved")}
              </span>
            ) : null}
          </div>
        </form>
        {roleState.error ? (
          <p className="mt-1 text-xs text-red-700">{errors(roleState.error)}</p>
        ) : null}
      </td>
      <td className="py-3 pr-3">
        <Badge variant={member.isActive ? "success" : "neutral"}>
          {member.isActive
            ? t("memberStatus.active")
            : t("memberStatus.inactive")}
        </Badge>
        <div className="mt-1 text-xs text-muted-foreground">
          {t("status")}
        </div>
      </td>
      <td className="py-3 pr-3">
        <form action={activeAction} className="space-y-2">
          <input type="hidden" name="membershipId" value={member.membershipId} />
          <input
            type="hidden"
            name="active"
            value={member.isActive ? "false" : "true"}
          />
          <Button
            type="submit"
            size="sm"
            variant={member.isActive ? "danger" : "secondary"}
            disabled={isLastActiveOwner || activePending}
          >
            {member.isActive ? t("deactivate") : t("reactivate")}
          </Button>
          {activeState.success ? (
            <span className="block text-xs text-muted-foreground">
              {t("statusSaved")}
            </span>
          ) : null}
        </form>
        {activeState.error ? (
          <p className="mt-1 text-xs text-red-700">
            {errors(activeState.error)}
          </p>
        ) : null}
      </td>
    </tr>
  );
}

const invitationBadgeVariant: Record<
  InvitationStatus,
  "primary" | "success" | "danger" | "warning"
> = {
  pending: "primary",
  accepted: "success",
  revoked: "danger",
  expired: "warning",
};

function InvitationRow({
  invitation,
  timeZone,
}: {
  invitation: StaffInvitationView;
  timeZone: string;
}) {
  const t = useTranslations("staffAdmin");
  const roles = useTranslations("roles");
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(
    revokeStaffInvitationAction,
    initialState,
  );

  return (
    <div className="space-y-3 border-t border-border py-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{invitation.email}</span>
        <Badge variant="neutral">{roles(invitation.role)}</Badge>
        <Badge variant={invitationBadgeVariant[invitation.status]}>
          {t(`inviteStatus.${invitation.status}`)}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          {t("invitedOn", {
            date: formatDate(locale, invitation.createdAt, timeZone),
          })}
        </span>
        <span>
          {t("expiresOn", {
            date: formatDate(locale, invitation.expiresAt, timeZone),
          })}
        </span>
      </div>
      <CopyLinkButton value={invitation.url} />
      {invitation.status === "pending" ? (
        <form action={formAction}>
          <input type="hidden" name="invitationId" value={invitation.id} />
          <Button type="submit" size="sm" variant="ghost" disabled={pending}>
            {t("revoke")}
          </Button>
        </form>
      ) : null}
      {state.error ? <Alert variant="danger">{t(`errors.${state.error}`)}</Alert> : null}
    </div>
  );
}

export function StaffManager({
  members,
  invitations,
  currentUserId,
  timeZone,
}: {
  members: StaffMemberView[];
  invitations: StaffInvitationView[];
  currentUserId: string;
  timeZone: string;
}) {
  const t = useTranslations("staffAdmin");
  const activeOwnerCount = members.filter(
    (member) => member.isActive && member.role === "owner",
  ).length;

  return (
    <div className="space-y-6">
      <InviteForm />

      <Card>
        <CardHeader>
          <CardTitle>{t("membersTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {activeOwnerCount <= 1 ? (
            <Alert variant="warning">{t("lastOwnerNotice")}</Alert>
          ) : null}
          {members.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("emptyMembers")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="pb-2 pr-3 font-medium">{t("name")}</th>
                    <th className="pb-2 pr-3 font-medium">{t("role")}</th>
                    <th className="pb-2 pr-3 font-medium">{t("status")}</th>
                    <th className="pb-2 font-medium">{t("actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <MemberRow
                      key={member.membershipId}
                      member={member}
                      currentUserId={currentUserId}
                      activeOwnerCount={activeOwnerCount}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("invitationsTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {invitations.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noInvitations")}</p>
          ) : (
            invitations.map((invitation) => (
              <InvitationRow
                key={invitation.id}
                invitation={invitation}
                timeZone={timeZone}
              />
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
