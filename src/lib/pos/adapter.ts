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
