"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { QueueStatus } from "@/components/offline/queue-status";
import { startOutboxSync, stopOutboxSync } from "@/lib/offline/sync";

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  useEffect(() => {
    startOutboxSync();
    return stopOutboxSync;
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <QueueStatus />
      {children}
    </QueryClientProvider>
  );
}
