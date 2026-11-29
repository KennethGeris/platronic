import "server-only";

import { demoPosAdapter } from "./demo";
import { jsonCsvPosAdapter } from "./export";
import type { PosAdapter, PosAdapterMode } from "./types";

export function parsePosAdapterMode(value: string | undefined): PosAdapterMode {
  return value?.trim().toLowerCase() === "export" ? "export" : "demo";
}

/** Env-only selection. Unknown values fall back to the safe demo adapter. */
export function getPosAdapterMode(): PosAdapterMode {
  return parsePosAdapterMode(process.env.POS_ADAPTER);
}

export function getPosAdapter(
  mode: PosAdapterMode = getPosAdapterMode(),
): PosAdapter {
  return mode === "export" ? jsonCsvPosAdapter : demoPosAdapter;
}

/** Boolean only: the optional URL itself is never surfaced in the UI. */
export function isPosExportUrlConfigured(): boolean {
  return (
    typeof process !== "undefined" &&
    Boolean(process.env.POS_EXPORT_URL?.trim())
  );
}

/**
 * Env config is a capability gate; the tenant's saved setting decides whether
 * that capability is actually used. An owner who selects Demo must never get a
 * real export just because the host is configured for export.
 */
export function getEffectivePosMode(
  restaurantMode: PosAdapterMode | null | undefined,
): PosAdapterMode {
  const envAllowsExport =
    getPosAdapterMode() === "export" && isPosExportUrlConfigured();
  return envAllowsExport && restaurantMode === "export" ? "export" : "demo";
}
