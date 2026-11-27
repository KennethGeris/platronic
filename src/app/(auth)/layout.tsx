import { getTranslations } from "next-intl/server";
import { Brand } from "@/components/brand";
import { LocaleSwitcher } from "@/components/locale-switcher";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const common = await getTranslations("common");

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-border/70 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <Brand />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:py-14">
        <div className="w-full max-w-md">{children}</div>
      </main>
      <footer className="border-t border-border/60">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <span className="text-xs text-muted-foreground">
            {common("appName")}
          </span>
          <LocaleSwitcher />
        </div>
      </footer>
    </div>
  );
}
