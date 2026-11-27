import { Brand } from "@/components/brand";

/** Public promotion header. Staff access lives on the separate portal host. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center px-4 sm:px-6">
        <Brand />
      </div>
    </header>
  );
}
