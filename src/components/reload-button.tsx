"use client";

import { Button } from "@/components/ui/button";

export function ReloadButton({ label }: { label: string }) {
  return (
    <Button
      type="button"
      className="w-full"
      onClick={() => window.location.reload()}
    >
      {label}
    </Button>
  );
}
