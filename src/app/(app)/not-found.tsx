import { ModuleLocked } from "@/components/module-locked";

/**
 * Module and role gates call notFound() so unavailable features return a real
 * 404 instead of a 200 with a locked notice. Keep the familiar staff-facing UI.
 */
export default function AppNotFound() {
  return <ModuleLocked />;
}
