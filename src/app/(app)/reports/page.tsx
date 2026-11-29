import { getLocale, getTranslations } from "next-intl/server";
import { ReportsDashboard } from "@/components/reports/reports-dashboard";
import { Alert } from "@/components/ui/alert";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/dal";
import { canViewReports } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { aggregateReport } from "@/lib/reports/aggregate";
import { loadReportData } from "@/lib/reports/repository";
import {
  parseReportRange,
  parseReportSort,
  reportWindow,
} from "@/lib/reports/schemas";

type PageProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function ReportsPage({ searchParams }: PageProps) {
  const session = await requireSession();

  if (!canAccessModule(session.role, "reports") || !canViewReports(session.role)) {
    notFound();
  }

  const t = await getTranslations("reportsUi");
  const locale = await getLocale();
  const params = await searchParams;
  const requested = Array.isArray(params.range) ? params.range[0] : params.range;
  const range = parseReportRange(requested);
  const requestedSort = Array.isArray(params.sort) ? params.sort[0] : params.sort;
  const sort = parseReportSort(requestedSort);
  const window = reportWindow(
    range,
    new Date(),
    session.restaurant.timezone || "UTC",
  );

  let summary;
  try {
    const source = await loadReportData(session.restaurant.id, window);
    summary = aggregateReport(source, window, sort, locale);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  return (
    <ReportsDashboard
      summary={summary}
      range={range}
      sort={sort}
      locale={locale}
      timeZone={session.restaurant.timezone || "UTC"}
    />
  );
}
