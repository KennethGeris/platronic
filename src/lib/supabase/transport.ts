import "server-only";

import type { createClient as CreateSupabaseClient } from "@supabase/supabase-js";

type SupabaseOptions = NonNullable<Parameters<typeof CreateSupabaseClient>[2]>;
export type RealtimeTransport = NonNullable<
  NonNullable<SupabaseOptions["realtime"]>["transport"]
>;

/**
 * Supabase JS constructs its realtime client eagerly. Node 20 has no global
 * WebSocket, so server-side clients need a transport at construction time.
 * Server code in this app never subscribes to realtime, so a closed no-op
 * socket is sufficient. Node 22 provides a native WebSocket and can replace
 * this if server-side realtime is added later.
 */
class NoopWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readonly readyState = 3;
  readonly protocol = "";
  readonly url: string;

  binaryType = "";
  bufferedAmount = 0;
  extensions = "";
  onopen: ((event: Event) => unknown) | null = null;
  onmessage: ((event: MessageEvent) => unknown) | null = null;
  onclose: ((event: CloseEvent) => unknown) | null = null;
  onerror: ((event: Event) => unknown) | null = null;

  constructor(address: string | URL) {
    this.url = String(address);
  }

  close(): void {}
  send(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
}

export const serverRealtimeTransport = NoopWebSocket as unknown as RealtimeTransport;
