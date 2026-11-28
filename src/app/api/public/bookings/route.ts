import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";
import {
  createPublicBooking,
  getPublicBookingAvailability,
} from "@/lib/bookings/repository";
import {
  bookingAvailabilityQuerySchema,
  publicBookingSchema,
  type BookingErrorCode,
} from "@/lib/bookings/schemas";
import {
  isSameOrigin,
  isTrustedHost,
  requestIpFromHeaders,
  requestProtocol,
  trustProxyHeaders,
} from "@/lib/orders/public-request";
import {
  allowRequest,
  createPublicReadRateLimitStore,
  createPublicWriteRateLimitStore,
} from "@/lib/rate-limit";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

function errorResponse(code: BookingErrorCode, status: number) {
  return Response.json({ error: code }, { status, headers: NO_STORE });
}

function bookingStatus(error: BookingErrorCode): number {
  if (error === "forbidden") return 403;
  if (error === "rateLimited") return 429;
  if (error === "restaurantUnavailable") return 404;
  if (
    error === "slotUnavailable" ||
    error === "invalidSlot" ||
    error === "closedDate"
  ) {
    return 409;
  }
  return 400;
}

/** Guest reads reject a foreign Origin; browser GETs often omit it entirely. */
function isForeignRead(request: NextRequest): boolean {
  if (!isTrustedHost(request.nextUrl.host)) {
    return true;
  }
  const origin = request.headers.get("origin");
  return Boolean(
    origin &&
      !isSameOrigin(origin, request.nextUrl.host, requestProtocol(request)),
  );
}

export async function GET(request: NextRequest) {
  if (isForeignRead(request)) {
    return errorResponse("forbidden", 403);
  }

  const parsed = bookingAvailabilityQuerySchema.safeParse({
    slug: request.nextUrl.searchParams.get("slug"),
    date: request.nextUrl.searchParams.get("date"),
    party: request.nextUrl.searchParams.get("party"),
  });
  if (!parsed.success) {
    return errorResponse("invalidInput", 400);
  }

  if (
    !(await allowRequest(
      `public-booking-read:${parsed.data.slug}:${requestIpFromHeaders(request.headers)}`,
      createPublicReadRateLimitStore(),
    ))
  ) {
    return errorResponse("rateLimited", 429);
  }

  try {
    const availability = await getPublicBookingAvailability(parsed.data);
    if (!availability) {
      return errorResponse("restaurantUnavailable", 404);
    }
    return Response.json(availability, { headers: NO_STORE });
  } catch {
    return errorResponse("generic", 500);
  }
}

export async function POST(request: NextRequest) {
  const trustProxy = trustProxyHeaders();
  if (
    !isTrustedHost(request.nextUrl.host) ||
    !isSameOrigin(
      request.headers.get("origin"),
      request.nextUrl.host,
      requestProtocol(request, trustProxy),
    )
  ) {
    return errorResponse("forbidden", 403);
  }

  // A public write must be attributable in production. The edge overwrites
  // X-Real-IP; fail closed rather than sharing one anonymous rate-limit bucket.
  const ip = requestIpFromHeaders(request.headers, trustProxy);
  if (process.env.NODE_ENV === "production" && ip === "unknown") {
    return errorResponse("forbidden", 403);
  }
  if (
    !(await allowRequest(
      `public-booking:${ip}`,
      createPublicWriteRateLimitStore(),
    ))
  ) {
    return errorResponse("rateLimited", 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("invalidInput", 400);
  }

  const parsed = publicBookingSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalidInput", 400);
  }

  try {
    const result = await createPublicBooking(parsed.data);
    if (!result.ok) {
      return errorResponse(result.error, bookingStatus(result.error));
    }

    // The reservation appears on the staff board immediately, and the guest
    // page refreshes its live slots on the next visit.
    revalidatePath("/reservations");
    revalidatePath("/dashboard");
    revalidatePath(`/r/${parsed.data.slug}/book`);

    return Response.json(
      { ok: true, replayed: result.replayed, booking: result.booking },
      {
        status: result.replayed ? 200 : 201,
        headers: NO_STORE,
      },
    );
  } catch {
    return errorResponse("generic", 500);
  }
}
