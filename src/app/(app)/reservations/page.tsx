import { getLocale, getTranslations } from "next-intl/server";
import { ReservationManager } from "@/components/reservations/reservation-manager";
import { Alert } from "@/components/ui/alert";
import { ModuleLocked } from "@/components/module-locked";
import { requireSession } from "@/lib/auth/dal";
import { canManageReservations } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import {
  isPastReservation,
  toDateTimeLocal,
} from "@/lib/reservations/schemas";
import {
  listReservations,
  listReservableTables,
} from "@/lib/reservations/repository";

export default async function ReservationsPage() {
  const session = await requireSession();

  if (!canAccessModule(session.role, "reservations")) {
    return <ModuleLocked />;
  }

  const t = await getTranslations("reservationsAdmin");
  const locale = await getLocale();
  const now = new Date();
  const localNow = toDateTimeLocal(now, session.restaurant.timezone);
  const defaultDateTime =
    localNow ||
    new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);

  let reservations;
  let tables;
  try {
    [reservations, tables] = await Promise.all([
      listReservations(session.restaurant.id),
      listReservableTables(session.restaurant.id),
    ]);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  return (
    <ReservationManager
      upcoming={reservations.filter(
        (reservation) => !isPastReservation(reservation, now),
      )}
      past={reservations.filter((reservation) => isPastReservation(reservation, now))}
      tables={tables.map(({ id, label, seats }) => ({ id, label, seats }))}
      timeZone={session.restaurant.timezone}
      locale={locale}
      defaultDateTime={defaultDateTime}
      now={now.toISOString()}
      canManage={canManageReservations(session.role)}
    />
  );
}
