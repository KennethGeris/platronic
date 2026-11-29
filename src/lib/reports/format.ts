/**
 * Report windows are built from restaurant-local midnight. Render them with an
 * explicit timezone so server output matches the browser during hydration and
 * the label reflects the restaurant's day boundary instead of the viewer's.
 */
export function formatReportDateRange(
  from: string,
  to: string,
  locale: string,
  timeZone: string,
): string {
  const formatter = new Intl.DateTimeFormat(locale === "fr" ? "fr-CA" : "en-CA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timeZone || "UTC",
  });
  return `${formatter.format(new Date(from))} – ${formatter.format(new Date(to))}`;
}
