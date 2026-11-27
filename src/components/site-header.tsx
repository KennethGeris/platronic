import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Brand } from "@/components/brand";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { buttonClasses } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth/dal";

export async function SiteHeader() {
  const t = await getTranslations("landing");
  const common = await getTranslations("common");
  const user = await getCurrentUser();

  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Brand />
        <div className="flex items-center gap-2">
          <LocaleSwitcher />
          <Link
            href={user ? "/dashboard" : "/login"}
            className={buttonClasses({ size: "sm" })}
          >
            {user ? common("open") : t("signIn")}
          </Link>
        </div>
      </div>
    </header>
  );
}
