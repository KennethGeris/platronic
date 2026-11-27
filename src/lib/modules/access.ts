import {
  DEFAULT_ENABLED_MODULES,
  MODULES,
  type ModuleDefinition,
  type ModuleId,
} from "./registry";
import type { MemberRole } from "@/types/database";

/**
 * Pure authorization check. `enabledIds` is optional so a future per-tenant
 * module table can be passed in without changing callers. Core modules ignore
 * the override and remain available.
 */
export function canAccessModule(
  role: MemberRole,
  id: ModuleId,
  enabledIds: Iterable<ModuleId> = DEFAULT_ENABLED_MODULES,
): boolean {
  const definition = MODULES.find((entry) => entry.id === id);
  if (!definition || !definition.allowedRoles.includes(role)) {
    return false;
  }

  if (definition.core) {
    return true;
  }

  return new Set(enabledIds).has(id);
}

export function modulesForRole(
  role: MemberRole,
  enabledIds: Iterable<ModuleId> = DEFAULT_ENABLED_MODULES,
): ModuleDefinition[] {
  return MODULES.filter((module) => canAccessModule(role, module.id, enabledIds));
}
