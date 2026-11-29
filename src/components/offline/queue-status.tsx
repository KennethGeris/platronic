"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { discardExhaustedOutboxEntries } from "@/lib/offline/outbox";
import {
  getQueueSnapshot,
  getServerQueueSnapshot,
  subscribeQueue,
} from "@/lib/offline/queue-events";
import { retryFailedOutboxEntries } from "@/lib/offline/sync";

export function QueueStatus() {
  const t = useTranslations("offlineQueue");
  const queue = useSyncExternalStore(
    subscribeQueue,
    getQueueSnapshot,
    getServerQueueSnapshot,
  );

  if (
    queue.pending === 0 &&
    queue.failed === 0 &&
    !queue.syncing &&
    !queue.lastError
  ) {
    return null;
  }

  return (
    <div className="fixed bottom-4 right-4 z-40 w-[min(22rem,calc(100vw-2rem))]">
      <Alert variant={queue.failed > 0 ? "danger" : "warning"}>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold">{t("title")}</p>
            {queue.syncing ? (
              <span className="text-xs font-medium">{t("syncing")}</span>
            ) : null}
          </div>

          {queue.pending > 0 ? (
            <p className="text-sm">{t("pending", { count: queue.pending })}</p>
          ) : null}
          {queue.failed > 0 ? (
            <p className="text-sm">{t("failed", { count: queue.failed })}</p>
          ) : null}
          {!queue.online ? <p className="text-sm">{t("offline")}</p> : null}
          {queue.lastError ? (
            <p className="text-xs text-muted-foreground">
              {t("lastError", { error: queue.lastError })}
            </p>
          ) : null}

          {queue.failed > queue.exhausted && queue.online ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void retryFailedOutboxEntries()}
            >
              {t("retry")}
            </Button>
          ) : null}
          {queue.exhausted > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="danger"
              onClick={() => {
                if (window.confirm(t("discardConfirm"))) {
                  void discardExhaustedOutboxEntries();
                }
              }}
            >
              {t("discard", { count: queue.exhausted })}
            </Button>
          ) : null}
        </div>
      </Alert>
    </div>
  );
}
