import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Clock3, ExternalLink, MapPin, Phone } from "lucide-react";
import {
  formatHourRange,
  googleMapsHref,
  type DaySchedule,
} from "@/lib/hours/schedule";

type Props = {
  address: string | null;
  phone?: string | null;
  locale: string;
  schedule: DaySchedule;
};

export async function GuestInfo({ address, phone, locale, schedule }: Props) {
  const t = await getTranslations("guestInfo");
  const mapsHref = googleMapsHref(address);

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm">
      <span className="inline-flex items-center gap-2">
        <Clock3 className="size-4 text-muted-foreground" aria-hidden="true" />
        <span className="font-semibold">{t("todayHours")}</span>
        {schedule.unavailable ? (
          <span className="text-muted-foreground">{t("hoursUnavailable")}</span>
        ) : schedule.closed ? (
          <span className="text-muted-foreground">
            {t("closedToday")}
            {schedule.reason ? ` — ${schedule.reason}` : ""}
          </span>
        ) : (
          <span>
            {schedule.windows
              .map((window) => formatHourRange(window, locale))
              .join(", ")}
          </span>
        )}
      </span>
      {mapsHref ? (
        <Link
          href={mapsHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 text-primary hover:underline"
        >
          <MapPin className="size-4" aria-hidden="true" />
          <span>{address}</span>
          <span className="sr-only">{t("viewOnMap")}</span>
          <ExternalLink className="size-3.5" aria-hidden="true" />
        </Link>
      ) : null}
      {phone ? (
        <a
          href={`tel:${phone.replace(/[^+\d]/g, "")}`}
          className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground"
        >
          <Phone className="size-4" aria-hidden="true" />
          <span>{phone}</span>
        </a>
      ) : null}
    </div>
  );
}
