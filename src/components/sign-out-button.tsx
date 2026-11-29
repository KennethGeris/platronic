"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { LogOut } from "lucide-react";
import { signOutAction } from "@/lib/auth/actions";
import { clearOfflineData } from "@/lib/offline/menu-cache";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  const t = useTranslations("common");
  const [queueBlocked, setQueueBlocked] = useState(false);

  return (
    <div className="flex flex-col items-end">
      <form
        action={async () => {
          try {
            const pending = await clearOfflineData();
            if (pending > 0) {
              setQueueBlocked(true);
              return;
            }
          } catch {
            // Never block sign-out on a browser storage failure.
          }
          setQueueBlocked(false);
          await signOutAction();
        }}
      >
        <Button
          type="submit"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground"
        >
          <LogOut className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">{t("signOut")}</span>
          <span className="sr-only sm:hidden">{t("signOut")}</span>
        </Button>
      </form>
      {queueBlocked ? (
        <p role="alert" className="px-2 text-xs text-destructive">
          {t("signOutQueuePending")}
        </p>
      ) : null}
    </div>
  );
}
