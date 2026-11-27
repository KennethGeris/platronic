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
import { LocaleSwitcher } from "@/components/locale-switcher";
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

  const flowSteps = [
    {
      icon: ShoppingCart,
      title: t("flowOrderTitle"),
      body: t("flowOrderBody"),
    },
    {
      icon: UtensilsCrossed,
      title: t("flowKitchenTitle"),
      body: t("flowKitchenBody"),
    },
    {
      icon: Armchair,
      title: t("flowCounterTitle"),
      body: t("flowCounterBody"),
    },
    {
      icon: BarChart3,
      title: t("flowReportsTitle"),
      body: t("flowReportsBody"),
    },
  ];

  const values = [
    {
      icon: ArrowRight,
      title: t("valuePosTitle"),
      body: t("valuePosBody"),
    },
    {
      icon: Check,
      title: t("valueFeeTitle"),
      body: t("valueFeeBody"),
    },
    {
      icon: Users,
      title: t("valueSetupTitle"),
      body: t("valueSetupBody"),
    },
    {
      icon: WifiOff,
      title: t("valueOfflineTitle"),
      body: t("valueOfflineBody"),
    },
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

              <ul className="grid gap-2 pt-2 text-sm text-muted-foreground sm:grid-cols-3">
                {[t("valuePosTitle"), t("valueFeeTitle"), t("valueSetupTitle")].map(
                  (line) => (
                    <li key={line} className="flex items-start gap-2">
                      <Check
                        className="mt-0.5 size-4 shrink-0 text-accent"
                        aria-hidden="true"
                      />
                      <span>{line}</span>
                    </li>
                  ),
                )}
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

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              {t("flowEyebrow")}
            </p>
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              {t("flowTitle")}
            </h2>
            <p className="text-lg leading-relaxed text-muted-foreground">
              {t("flowBody")}
            </p>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-4">
            {flowSteps.map(({ icon: Icon, title, body }, index) => (
              <Card
                key={title}
                className="border-border/70 bg-card/70 shadow-sm"
              >
                <CardContent className="space-y-3 p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold tracking-widest text-muted-foreground/70">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="grid size-9 place-items-center rounded-md bg-primary-soft text-amber-900">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                  </div>
                  <h3 className="text-base font-semibold">{title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {body}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section className="border-y border-border/60 bg-card/40">
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
                {common("tagline")}
              </p>
              <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                {t("valueTitle")}
              </h2>
              <p className="text-lg leading-relaxed text-muted-foreground">
                {t("valueBody")}
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {values.map(({ icon: Icon, title, body }) => (
                <div
                  key={title}
                  className="flex gap-3 rounded-lg border border-border/70 bg-background/70 p-4"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-md bg-accent text-accent-foreground">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-1">
                    <h3 className="font-semibold">{title}</h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <Card className="relative overflow-hidden border-primary/20 bg-primary text-primary-foreground">
            <CardContent className="flex flex-col gap-6 p-8 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-xl space-y-2">
                <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  {t("ctaTitle")}
                </h2>
                <p className="text-sm leading-relaxed text-primary-foreground/80">
                  {t("ctaBody")}
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                {configured ? (
                  <Link
                    href="/signup"
                    className={buttonClasses({
                      variant: "outline",
                      size: "lg",
                      className: "border-primary-foreground/40 bg-card text-foreground hover:bg-card/90",
                    })}
                  >
                    {t("getStarted")}
                  </Link>
                ) : null}
                <Link
                  href="/r/demo-bistro/t1"
                  className={buttonClasses({
                    variant: "outline",
                    size: "lg",
                    className: "border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground",
                  })}
                >
                  {t("viewDemoMenu")}
                </Link>
              </div>
            </CardContent>
          </Card>
          <p className="mt-6 text-center text-sm text-muted-foreground">
            {t("trustLine")}
          </p>
        </section>
      </main>

      <footer className="border-t border-border/70 bg-card/50">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              {common("appName")}
            </p>
            <p className="text-xs text-muted-foreground">
              © {new Date().getFullYear()} {common("appName")} ·{" "}
              {t("footerPromise")}
            </p>
          </div>
          <LocaleSwitcher />
        </div>
      </footer>
    </div>
  );
}
