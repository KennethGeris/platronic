"use client";

import { useTranslations } from "next-intl";
import { LogOut } from "lucide-react";
import { signOutAction } from "@/lib/auth/actions";
import { clearOfflineData } from "@/lib/offline/menu-cache";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  const t = useTranslations("common");

  return (
    <form
      action={async () => {
        try {
          await clearOfflineData();
        } catch {
          // Never block sign-out on a browser storage failure.
        }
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
  );
}
