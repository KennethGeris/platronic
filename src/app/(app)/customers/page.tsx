import { getTranslations } from "next-intl/server";
import { CustomerManager } from "@/components/customers/customer-manager";
import { Alert } from "@/components/ui/alert";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant, canViewReports } from "@/lib/auth/roles";
import {
  listCustomers,
  listRecentLoyaltyTransactions,
} from "@/lib/customers/repository";
import type {
  CustomerView,
  LoyaltyTransactionView,
} from "@/lib/customers/types";
import { canAccessModule } from "@/lib/modules/access";

export default async function CustomersPage() {
  const session = await requireSession();

  if (
    !canAccessModule(session.role, "customers") ||
    !canViewReports(session.role)
  ) {
    notFound();
  }

  const t = await getTranslations("customersUi");
  let customers: CustomerView[];
  let transactions: LoyaltyTransactionView[];

  try {
    [customers, transactions] = await Promise.all([
      listCustomers(session.restaurant.id),
      listRecentLoyaltyTransactions(session.restaurant.id),
    ]);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  return (
    <CustomerManager
      customers={customers}
      transactions={transactions}
      canEdit={canViewReports(session.role)}
      canManuallyCorrect={canManageRestaurant(session.role)}
      timeZone={session.restaurant.timezone || "UTC"}
    />
  );
}
