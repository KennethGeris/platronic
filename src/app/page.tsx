import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  Armchair,
  ArrowRight,
  BarChart3,
  Check,
  ShoppingCart,
  Users,
  UtensilsCrossed,
  WifiOff,
} from "lucide-react";
import { SetupPanel } from "@/components/setup-panel";
import { SiteHeader } from "@/components/site-header";
import { buttonClasses } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/dal";
import { getSupabasePublicEnv } from "@/lib/env";

export default async function HomePage() {
  const t = await getTranslations("landing");
  const common = await getTranslations("common");
  const { configured } = getSupabasePublicEnv();

  if (configured) {
    const user = await getCurrentUser();
    if (user) {
      redirect("/dashboard");
    }
  }

  const features = [
    { icon: ShoppingCart, text: t("featureOrders") },
    { icon: UtensilsCrossed, text: t("featureMenu") },
    { icon: Armchair, text: t("featureTables") },
    { icon: Users, text: t("featureStaff") },
    { icon: WifiOff, text: t("featureOffline") },
    { icon: BarChart3, text: t("featureReports") },
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />

      <main className="flex-1">
        <section className="relative overflow-hidden border-b border-border/60">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_10%,rgba(180,83,9,0.16),transparent_45%),radial-gradient(circle_at_85%_20%,rgba(15,118,110,0.14),transparent_45%)]"
          />
          <div className="relative mx-auto grid w-full max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:py-24">
            <div className="space-y-6">
              <Badge variant="primary" className="gap-1.5 px-3 py-1">
                <span className="size-1.5 rounded-full bg-primary" />
                {t("eyebrow")}
              </Badge>
              <h1 className="max-w-2xl text-balance text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
                {t("title")}
              </h1>
              <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">
                {t("subtitle")}
              </p>

              {configured ? (
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href="/signup"
                    className={buttonClasses({ size: "lg" })}
                  >
                    {t("getStarted")}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/login"
                    className={buttonClasses({
                      variant: "outline",
                      size: "lg",
                    })}
                  >
                    {t("signIn")}
                  </Link>
                </div>
              ) : null}

              <ul className="grid gap-2 pt-2 text-sm text-muted-foreground sm:grid-cols-2">
                {[t("featureOrders"), t("featureOffline")].map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <Check
                      className="mt-0.5 size-4 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-4">
              {!configured ? <SetupPanel /> : null}

              <Card className="overflow-hidden border-border/80 bg-card/80 shadow-lg backdrop-blur">
                <CardContent className="space-y-4 p-6">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {common("appName")}
                      </p>
                      <p className="text-lg font-semibold">{t("featuresTitle")}</p>
                    </div>
                    <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
                      <UtensilsCrossed className="size-5" aria-hidden="true" />
                    </span>
                  </div>
                  <div className="grid gap-3">
                    {features.map(({ icon: Icon, text }) => (
                      <div
                        key={text}
                        className="flex items-start gap-3 rounded-md border border-border/70 bg-background/60 p-3"
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary-soft text-amber-900">
                          <Icon className="size-4" aria-hidden="true" />
                        </span>
                        <p className="text-sm leading-snug text-muted-foreground">
                          {text}
                        </p>
                      </div>
                    ))}
                  </div>
                  <Link
                    href="/r/demo-bistro/t1"
                    className={buttonClasses({
                      variant: "ghost",
                      size: "sm",
                      className: "w-full justify-between",
                    })}
                  >
                    {t("viewDemoMenu")}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
          <p className="mx-auto max-w-2xl text-center text-sm font-medium text-muted-foreground">
            {t("trustLine")}
          </p>
        </section>
      </main>

      <footer className="border-t border-border/70 bg-card/50">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>
            © {new Date().getFullYear()} {common("appName")}
          </span>
          <span>{common("tagline")}</span>
        </div>
      </footer>
    </div>
  );
}
