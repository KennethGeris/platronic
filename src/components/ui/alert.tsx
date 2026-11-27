import { cn } from "@/lib/utils";

type AlertVariant = "info" | "success" | "warning" | "danger";

const variants: Record<AlertVariant, string> = {
  info: "border-amber-200 bg-primary-soft text-amber-950",
  success: "border-green-200 bg-success-soft text-green-950",
  warning: "border-yellow-200 bg-warning-soft text-yellow-950",
  danger: "border-red-200 bg-danger-soft text-red-950",
};

export function Alert({
  className,
  variant = "info",
  ...props
}: React.ComponentProps<"div"> & { variant?: AlertVariant }) {
  return (
    <div
      role="alert"
      className={cn(
        "rounded-md border px-4 py-3 text-sm leading-relaxed",
        variants[variant],
        className,
      )}
      {...props}
    />
  );
}
