import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Check,
  Circle,
  Plus,
  Receipt,
  ShoppingCart,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSession } from "@/lib/auth/dal";
import {
  canManageInventory,
  canManageRestaurant,
  canViewReports,
  landingPathForRole,
} from "@/lib/auth/roles";
import { isLowStock } from "@/lib/inventory/stock";
import { canAccessModule } from "@/lib/modules/access";
import { reportWindow } from "@/lib/reports/schemas";
import { formatCurrency } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import type { OrderStatus } from "@/types/database";

const statusVariant: Record<
  OrderStatus,
  "neutral" | "primary" | "success" | "warning" | "danger"
> = {
  draft: "neutral",
  placed: "primary",
  preparing: "warning",
  ready: "success",
  served: "neutral",
  paid: "success",
  cancelled: "danger",
};

function StatCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
}) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 p-5">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <p className="text-2xl font-bold tracking-tight">{value}</p>
        </div>
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary-soft text-amber-900">
          <Icon className="size-5" aria-hidden="true" />
        </span>
      </CardContent>
    </Card>
  );
}

export default async function DashboardPage() {
  const session = await requireSession();
  if (session.role === "kitchen") {
    redirect(landingPathForRole(session.role));
  }

  const canSeeOrders = canAccessModule(session.role, "orders");
  const canEditMenuItems = canAccessModule(session.role, "menu");
  const canSeeReports = canViewReports(session.role);
  const canSeeStock = canManageInventory(session.role);
  const canInviteStaff = canAccessModule(session.role, "staff");
  const canQuickStart = canManageRestaurant(session.role);

  const t = await getTranslations("dashboard");
  const common = await getTranslations("common");
  const statuses = await getTranslations("statuses");
  const orderTypes = await getTranslations("orderTypes");
  const setup = await getTranslations("setup");
  const locale = await getLocale();
  const moneyLocale = locale === "fr" ? "fr-CA" : "en-CA";

  const supabase = await createClient();
  const restaurantId = session.restaurant.id;

  // Match the Reports page: "today" starts at the restaurant's local midnight,
  // not the server's. Otherwise the two views disagree about the same day.
  const todayStart = reportWindow(
    "today",
    new Date(),
    session.restaurant.timezone || "UTC",
  ).from.toISOString();

  const [ordersResult, inventoryResult, menuResult, tablesResult, staffResult, recentResult] =
    await Promise.all([
      supabase
        .from("orders")
        .select("id,status,total_cents,created_at")
        .eq("restaurant_id", restaurantId)
        .gte("created_at", todayStart),
      supabase
        .from("inventory_items")
        .select("id,name,quantity,low_stock_threshold,unit")
        .eq("restaurant_id", restaurantId),
      supabase
        .from("menu_items")
        .select("id", { count: "exact", head: true })
        .eq("restaurant_id", restaurantId),
      supabase
        .from("dining_tables")
        .select("id", { count: "exact", head: true })
        .eq("restaurant_id", restaurantId),
      supabase
        .from("memberships")
        .select("id", { count: "exact", head: true })
        .eq("restaurant_id", restaurantId)
        .eq("is_active", true),
      supabase
        .from("orders")
        .select("id,order_number,status,total_cents,order_type,created_at")
        .eq("restaurant_id", restaurantId)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

  const schemaMissing = Boolean(
    menuResult.error &&
      (menuResult.error.code === "42P01" ||
        menuResult.error.message.toLowerCase().includes("does not exist")),
  );

  // Supabase reports query failures as `{ data: null, error }`. Without this
  // check an outage renders as zero orders, $0 revenue, and unchecked setup
  // steps, which looks like an empty restaurant rather than a failed load.
  const queryErrors = [
    ordersResult.error,
    inventoryResult.error,
    menuResult.error,
    tablesResult.error,
    staffResult.error,
    recentResult.error,
  ].filter((queryError): queryError is NonNullable<typeof queryError> =>
    Boolean(queryError),
  );
  if (!schemaMissing && queryErrors.length > 0) {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  const orders = ordersResult.data ?? [];
  const inventory = inventoryResult.data ?? [];
  const recentOrders = recentResult.data ?? [];

  const todayOrders = orders.length;
  const todayRevenue = orders
    .filter((order) => order.status === "paid")
    .reduce((sum, order) => sum + order.total_cents, 0);
  const openOrders = orders.filter((order) =>
    ["placed", "preparing", "ready", "served"].includes(order.status),
  ).length;
  const lowStock = inventory.filter((item) =>
    isLowStock(item.quantity, item.low_stock_threshold),
  ).length;

  const menuCount = menuResult.count ?? 0;
  const tableCount = tablesResult.count ?? 0;
  const staffCount = staffResult.count ?? 0;

  const steps = [
    {
      done: menuCount > 0,
      label: t("stepMenu"),
      href: "/menu",
      module: "menu" as const,
    },
    {
      done: tableCount > 0,
      label: t("stepTables"),
      href: "/tables",
      module: "tables" as const,
    },
    {
      done: staffCount > 1,
      label: t("stepStaff"),
      href: "/staff",
      module: "staff" as const,
    },
    {
      done: tableCount > 0 && session.restaurant.is_published,
      label: t("stepQr"),
      href: "/tables",
      module: "tables" as const,
    },
  ].filter((step) => canAccessModule(session.role, step.module));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("greeting", {
              name:
                (session.user.user_metadata?.full_name as string | undefined) ??
                session.user.email?.split("@")[0] ??
                "",
            })}{" "}
            {t("subtitle", { restaurant: session.restaurant.name })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canQuickStart ? (
            <Link
              href="/quick-start"
              className={buttonClasses({
                variant: "secondary",
                size: "sm",
                className: "gap-1.5",
              })}
            >
              <Check className="size-4" aria-hidden="true" />
              {t("openQuickStart")}
            </Link>
          ) : null}
          {canSeeOrders ? (
            <Link
              href="/orders"
              className={buttonClasses({ size: "sm", className: "gap-1.5" })}
            >
              <Plus className="size-4" aria-hidden="true" />
              {t("newOrder")}
            </Link>
          ) : null}
          {canEditMenuItems ? (
            <Link
              href="/menu"
              className={buttonClasses({
                variant: "outline",
                size: "sm",
                className: "gap-1.5",
              })}
            >
              <UtensilsCrossed className="size-4" aria-hidden="true" />
              {t("addMenuItem")}
            </Link>
          ) : null}
        </div>
      </div>

      {schemaMissing ? (
        <Alert variant="warning">
          <p className="font-semibold">{setup("title")}</p>
          <p className="mt-1">{setup("body")}</p>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t("todayOrders")}
          value={String(todayOrders)}
          icon={ShoppingCart}
        />
        {canSeeReports ? (
          <StatCard
            label={t("todayRevenue")}
            value={formatCurrency(todayRevenue, moneyLocale)}
            icon={Receipt}
          />
        ) : null}
        <StatCard
          label={t("openOrders")}
          value={String(openOrders)}
          icon={BarChart3}
        />
        {canSeeStock ? (
          <StatCard
            label={t("lowStock")}
            value={String(lowStock)}
            icon={Boxes}
          />
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>{t("gettingStarted")}</CardTitle>
            <Badge variant="primary">
              {steps.filter((step) => step.done).length}/{steps.length}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-1">
            {steps.map((step) => (
              <Link
                key={step.label}
                href={step.href}
                className="flex items-center gap-3 rounded-md px-2 py-2.5 text-sm transition-colors hover:bg-muted"
              >
                {step.done ? (
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-success-soft text-success">
                    <Check className="size-3.5" aria-hidden="true" />
                  </span>
                ) : (
                  <Circle
                    className="size-6 shrink-0 text-muted-foreground/50"
                    aria-hidden="true"
                  />
                )}
                <span
                  className={
                    step.done
                      ? "text-muted-foreground line-through"
                      : "font-medium"
                  }
                >
                  {step.label}
                </span>
                <ArrowRight
                  className="ml-auto size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("quickActions")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {canSeeOrders ? (
              <Link
                href="/orders"
                className={buttonClasses({
                  variant: "outline",
                  className: "justify-start gap-2",
                })}
              >
                <ShoppingCart className="size-4" aria-hidden="true" />
                {t("newOrder")}
              </Link>
            ) : null}
            {canEditMenuItems ? (
              <Link
                href="/menu"
                className={buttonClasses({
                  variant: "outline",
                  className: "justify-start gap-2",
                })}
              >
                <UtensilsCrossed className="size-4" aria-hidden="true" />
                {t("addMenuItem")}
              </Link>
            ) : null}
            {canSeeReports ? (
              <Link
                href="/reports"
                className={buttonClasses({
                  variant: "outline",
                  className: "justify-start gap-2",
                })}
              >
                <BarChart3 className="size-4" aria-hidden="true" />
                {t("viewReports")}
              </Link>
            ) : null}
            {canInviteStaff ? (
              <Link
                href="/staff"
                className={buttonClasses({
                  variant: "outline",
                  className: "justify-start gap-2",
                })}
              >
                <Users className="size-4" aria-hidden="true" />
                {t("stepStaff")}
              </Link>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {canSeeOrders ? (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>{t("recentOrders")}</CardTitle>
            <Link
              href="/orders"
              className="text-xs font-semibold text-primary hover:underline"
            >
              {common("viewAll")} →
            </Link>
          </CardHeader>
          <CardContent>
            {recentOrders.length === 0 ? (
              <p className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                {t("noOrders")}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="py-2 pr-3 font-semibold">
                        {t("orderNumber")}
                      </th>
                      <th className="py-2 pr-3 font-semibold">{t("type")}</th>
                      <th className="py-2 pr-3 font-semibold">{t("status")}</th>
                      <th className="py-2 pr-3 text-right font-semibold">
                        {t("total")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentOrders.map((order) => (
                      <tr
                        key={order.id}
                        className="border-b border-border/60 last:border-0"
                      >
                        <td className="py-2.5 pr-3 font-mono text-xs">
                          #{order.order_number}
                        </td>
                        <td className="py-2.5 pr-3">
                          {orderTypes(order.order_type)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={statusVariant[order.status]}>
                            {statuses(order.status)}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold">
                          {formatCurrency(order.total_cents, moneyLocale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
