import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  bookingAvailabilitySchema,
  createBookingResultSchema,
  type BookingAvailability,
  type CreateBookingResult,
  type PublicBookingInput,
} from "./schemas";

type RpcResponse = {
  data: unknown;
  error: { message: string } | null;
};

/**
 * The generated Database type does not yet include 0010's functions. Keep the
 * RPC surface explicit and validate every response at the boundary instead of
 * casting database output straight into UI types.
 */
interface PublicBookingRpcClient {
  rpc(
    functionName: "get_public_booking_availability",
    args: { p_slug: string; p_date: string; p_party: number },
  ): Promise<RpcResponse>;
  rpc(
    functionName: "create_public_booking",
    args: {
      p_request_id: string;
      p_slug: string;
      p_local_date: string;
      p_local_time: string;
      p_party: number;
      p_customer_name: string;
      p_customer_phone: string;
      p_notes: string;
    },
  ): Promise<RpcResponse>;
}

function rpcClient(): PublicBookingRpcClient {
  return createAdminClient() as unknown as PublicBookingRpcClient;
}

/** Reads live table status and reservations through a service-role function. */
export async function getPublicBookingAvailability(input: {
  slug: string;
  date: string;
  party: number;
}): Promise<BookingAvailability | null> {
  const { data, error } = await rpcClient().rpc(
    "get_public_booking_availability",
    {
      p_slug: input.slug,
      p_date: input.date,
      p_party: input.party,
    },
  );

  if (error) {
    throw new Error(error.message);
  }
  if (data === null) {
    return null;
  }

  const parsed = bookingAvailabilitySchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid public booking availability response");
  }
  return parsed.data;
}

/** Creates a confirmed reservation atomically; retries replay by request id. */
export async function createPublicBooking(
  input: PublicBookingInput,
): Promise<CreateBookingResult> {
  const { data, error } = await rpcClient().rpc("create_public_booking", {
    p_request_id: input.requestId,
    p_slug: input.slug,
    p_local_date: input.date,
    p_local_time: input.time,
    p_party: input.party,
    p_customer_name: input.customerName,
    p_customer_phone: input.customerPhone,
    p_notes: input.notes,
  });

  if (error) {
    throw new Error(error.message);
  }

  const parsed = createBookingResultSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid public booking response");
  }
  return parsed.data;
}
