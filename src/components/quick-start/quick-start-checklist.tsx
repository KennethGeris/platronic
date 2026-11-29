"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  Check,
  ExternalLink,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Store,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createMenuItemAction, type MenuFormState } from "@/lib/menu/actions";
import type {
  QuickStartProgress,
  QuickStartStepId,
} from "@/lib/quick-start/progress";
import { createTableAction } from "@/lib/tables/actions";
import type { TableFormState } from "@/lib/tables/types";

type QrPreview = {
  label: string;
  url: string;
  dataUrl: string;
};

type Props = {
  restaurantName: string;
  menuCount: number;
  tableCount: number;
  progress: QuickStartProgress;
  qr: QrPreview | null;
};

const initialMenuState: MenuFormState = {};
const initialTableState: TableFormState = {};

function StepCard({
  done,
  title,
  body,
  icon: Icon,
  doneLabel,
  children,
}: {
  done: boolean;
  title: string;
  body: string;
  icon: LucideIcon;
  doneLabel: string;
  children?: React.ReactNode;
}) {
  return (
    <Card className={done ? "border-success/40" : undefined}>
      <CardHeader className="flex-row items-start gap-3 space-y-0">
        <span
          className={`grid size-9 shrink-0 place-items-center rounded-full ${
            done
              ? "bg-success-soft text-success"
              : "bg-primary-soft text-amber-900"
          }`}
        >
          {done ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Icon className="size-4" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <CardTitle>{title}</CardTitle>
          <p className="text-sm text-muted-foreground">{body}</p>
        </div>
        {done ? <Badge variant="success">{doneLabel}</Badge> : null}
      </CardHeader>
      {children ? <CardContent>{children}</CardContent> : null}
    </Card>
  );
}

function FirstItemForm({ onDone }: { onDone: () => void }) {
  const t = useTranslations("quickStart");
  const common = useTranslations("common");
  const errors = useTranslations("menuAdmin.errors");
  const [name, setName] = useState("");
  const [state, formAction, pending] = useActionState(
    createMenuItemAction,
    initialMenuState,
  );
  const values = state.values;

  useEffect(() => {
    if (state.success) {
      onDone();
    }
  }, [state.success, onDone]);

  return (
    <form action={formAction} className="space-y-3">
      {state.error ? (
        <Alert variant="danger">{errors(state.error)}</Alert>
      ) : null}
      <input type="hidden" name="categoryId" value="" />
      <input type="hidden" name="nameFr" value={name} />
      <input type="hidden" name="isAvailable" value="on" />
      <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
        <div className="space-y-1.5">
          <Label htmlFor="quick-start-item-name">{t("itemName")}</Label>
          <Input
            id="quick-start-item-name"
            name="nameEn"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={80}
            placeholder={t("itemNamePlaceholder")}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="quick-start-item-price">{t("price")}</Label>
          <Input
            id="quick-start-item-price"
            name="price"
            defaultValue={values?.price}
            required
            inputMode="decimal"
            placeholder="12.50"
          />
        </div>
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? common("saving") : t("addItem")}
      </Button>
    </form>
  );
}

function FirstTableForm({ onDone }: { onDone: () => void }) {
  const t = useTranslations("quickStart");
  const common = useTranslations("common");
  const errors = useTranslations("tablesAdmin.errors");
  const [state, formAction, pending] = useActionState(
    createTableAction,
    initialTableState,
  );
  const values = state.values;

  useEffect(() => {
    if (state.success) {
      onDone();
    }
  }, [state.success, onDone]);

  return (
    <form action={formAction} className="space-y-3">
      {state.error ? (
        <Alert variant="danger">{errors(state.error)}</Alert>
      ) : null}
      <input type="hidden" name="status" value="available" />
      <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
        <div className="space-y-1.5">
          <Label htmlFor="quick-start-table-label">{t("tableLabel")}</Label>
          <Input
            id="quick-start-table-label"
            name="label"
            required
            maxLength={80}
            defaultValue={values?.label ?? t("defaultTableLabel")}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="quick-start-table-seats">{t("seats")}</Label>
          <Input
            id="quick-start-table-seats"
            name="seats"
            type="number"
            min={1}
            max={200}
            defaultValue={values?.seats ?? 2}
            required
          />
        </div>
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? common("saving") : t("addTable")}
      </Button>
    </form>
  );
}

export function QuickStartChecklist({
  restaurantName,
  menuCount,
  tableCount,
  progress,
  qr,
}: Props) {
  const t = useTranslations("quickStart");
  const router = useRouter();

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () =>
      document.removeEventListener("visibilitychange", refreshWhenVisible);
  }, [router]);

  const iconForStep: Record<QuickStartStepId, LucideIcon> = {
    restaurant: Store,
    menu: UtensilsCrossed,
    table: QrCode,
    qr: QrCode,
    testOrder: ShoppingBag,
  };

  const stepProps = (id: QuickStartStepId) => ({
    done: progress.steps[id],
    icon: iconForStep[id],
    doneLabel: t("done"),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="primary">
            {t("progress", {
              completed: progress.completed,
              total: progress.total,
            })}
          </Badge>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => router.refresh()}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            {t("refresh")}
          </Button>
        </div>
      </div>

      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.percent}
      >
        <div
          className="h-full rounded-full bg-primary transition-[width]"
          style={{ width: `${progress.percent}%` }}
        />
      </div>

      <div className="space-y-4">
        <StepCard
          {...stepProps("restaurant")}
          title={t("restaurantTitle")}
          body={t("restaurantBody", { restaurant: restaurantName })}
        />

        <StepCard
          {...stepProps("menu")}
          title={t("menuTitle")}
          body={t("menuBody")}
        >
          {progress.steps.menu ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {t("menuDone", { count: menuCount })}
              </p>
              <Link
                href="/menu"
                className={buttonClasses({ variant: "outline", size: "sm" })}
              >
                {t("editMenu")}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <FirstItemForm onDone={() => router.refresh()} />
          )}
        </StepCard>

        <StepCard
          {...stepProps("table")}
          title={t("tableTitle")}
          body={t("tableBody")}
        >
          {progress.steps.table ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {t("tableDone", { count: tableCount })}
              </p>
              <Link
                href="/tables"
                className={buttonClasses({ variant: "outline", size: "sm" })}
              >
                {t("manageTables")}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <FirstTableForm onDone={() => router.refresh()} />
          )}
        </StepCard>

        <StepCard
          {...stepProps("qr")}
          title={t("qrTitle")}
          body={t("qrBody")}
        >
          {qr ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <Image
                src={qr.dataUrl}
                alt={t("qrAlt", { table: qr.label })}
                width={144}
                height={144}
                unoptimized
                className="size-36 rounded-md border border-border bg-white p-2"
              />
              <div className="min-w-0 space-y-2">
                <p className="text-sm text-muted-foreground">
                  {t("qrReady", { table: qr.label })}
                </p>
                <a
                  href={qr.url}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClasses({ variant: "outline", size: "sm" })}
                >
                  {t("openQr")}
                  <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              </div>
            </div>
          ) : (
            <Alert>{t("qrWaiting")}</Alert>
          )}
        </StepCard>

        <StepCard
          {...stepProps("testOrder")}
          title={t("testOrderTitle")}
          body={t("testOrderBody")}
        >
          <div className="space-y-3">
            {progress.steps.testOrder ? (
              <Alert variant="success">{t("orderDone")}</Alert>
            ) : (
              <>
                <Alert>{t("testHint")}</Alert>
                {qr ? (
                  <a
                    href={qr.url}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonClasses({ size: "sm" })}
                  >
                    {t("openTestOrder")}
                    <ExternalLink className="size-4" aria-hidden="true" />
                  </a>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("qrWaiting")}
                  </p>
                )}
              </>
            )}
          </div>
        </StepCard>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3">
        <p className="text-sm text-muted-foreground">
          {progress.steps.testOrder
            ? t("readyBody")
            : t("finishHint")}
        </p>
        <Link
          href="/dashboard"
          className={buttonClasses({ size: "sm" })}
        >
          {progress.steps.testOrder ? t("finish") : t("finishWithoutOrder")}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
