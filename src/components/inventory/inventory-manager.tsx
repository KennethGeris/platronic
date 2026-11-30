"use client";

import { useEffect, useState, useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  createInventoryItemAction,
  deleteInventoryItemAction,
  updateInventoryItemAction,
  type InventoryFormState,
} from "@/lib/inventory/actions";
import { formatInventoryMeasurement } from "@/lib/inventory/format";
import {
  INVENTORY_STATUS_FILTERS,
  inventoryStockStatus,
  type InventoryStatusFilter,
} from "@/lib/inventory/stock";
import { INVENTORY_UNITS, isInventoryUnit } from "@/lib/inventory/units";
import { cn } from "@/lib/utils";
import type { InventoryItemRow } from "@/types/database";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  items: InventoryItemRow[];
  canEdit: boolean;
  canDelete: boolean;
};

const initialState: InventoryFormState = {};

function FormFeedback({ state }: { state: InventoryFormState }) {
  const t = useTranslations("inventoryAdmin");
  const errors = useTranslations("inventoryAdmin.errors");

  if (state.error) {
    return <Alert variant="danger">{errors(state.error)}</Alert>;
  }
  if (state.success) {
    return <Alert variant="success">{t("saved")}</Alert>;
  }
  return null;
}

function InventoryForm({
  item,
  onDone,
}: {
  item?: InventoryItemRow;
  onDone?: () => void;
}) {
  const t = useTranslations("inventoryAdmin");
  const common = useTranslations("common");
  const action = item ? updateInventoryItemAction : createInventoryItemAction;
  const [state, formAction, pending] = useActionState(action, initialState);
  // React resets submitted forms after the action settles; echo raw values back
  // so a validation error does not erase what the user typed.
  const values = state.values;

  useEffect(() => {
    if (state.success) {
      onDone?.();
    }
  }, [state.success, onDone]);

  return (
    <form action={formAction} className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
      {item ? <input type="hidden" name="id" value={item.id} /> : null}
      <FormFeedback state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`inventory-name-${item?.id ?? "new"}`}>{t("name")}</Label>
          <Input
            id={`inventory-name-${item?.id ?? "new"}`}
            name="name"
            defaultValue={values?.name ?? item?.name ?? ""}
            required
            maxLength={80}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`inventory-unit-${item?.id ?? "new"}`}>{t("unit")}</Label>
          {(() => {
            const selectedUnit = values?.unit ?? item?.unit ?? "unit";
            const knownUnit = isInventoryUnit(selectedUnit);
            const unitOptions = knownUnit
              ? [...INVENTORY_UNITS]
              : [...INVENTORY_UNITS, selectedUnit];
            return (
              <select
                id={`inventory-unit-${item?.id ?? "new"}`}
                name="unit"
                defaultValue={selectedUnit}
                required
                className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
              >
                {unitOptions.map((unit) => (
                  <option key={unit} value={unit}>
                    {isInventoryUnit(unit) ? t(`unitOptions.${unit}`) : unit}
                  </option>
                ))}
              </select>
            );
          })()}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`inventory-quantity-${item?.id ?? "new"}`}>
            {t("quantity")}
          </Label>
          <Input
            id={`inventory-quantity-${item?.id ?? "new"}`}
            name="quantity"
            inputMode="decimal"
            defaultValue={values?.quantity ?? String(item?.quantity ?? 0)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`inventory-threshold-${item?.id ?? "new"}`}>
            {t("lowStockThreshold")}
          </Label>
          <Input
            id={`inventory-threshold-${item?.id ?? "new"}`}
            name="lowStockThreshold"
            inputMode="decimal"
            defaultValue={
              values?.lowStockThreshold ?? String(item?.low_stock_threshold ?? 0)
            }
            required
          />
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? common("saving") : common("save")}
        </Button>
        {onDone ? (
          <Button type="button" size="sm" variant="outline" onClick={onDone}>
            {common("cancel")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function InventoryManager({ items, canEdit, canDelete }: Props) {
  const t = useTranslations("inventoryAdmin");
  const locale = useLocale();
  const isFrench = locale.startsWith("fr");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] =
    useState<InventoryStatusFilter>("all");

  const quantityLocale = isFrench ? "fr-CA" : "en-CA";
  const measurement = (value: number, unit: string) =>
    formatInventoryMeasurement(value, unit, quantityLocale);

  const statusCounts: Record<InventoryStatusFilter, number> = {
    all: items.length,
    inStock: 0,
    lowStock: 0,
    outOfStock: 0,
  };
  for (const item of items) {
    const status = inventoryStockStatus(item.quantity, item.low_stock_threshold);
    statusCounts[status] += 1;
  }
  const visibleItems = items.filter(
    (item) =>
      statusFilter === "all" ||
      inventoryStockStatus(item.quantity, item.low_stock_threshold) ===
        statusFilter,
  );

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        {canEdit ? (
          <details className="w-full max-w-md">
            <summary className={buttonClasses({ size: "sm" })}>
              <Plus className="size-4" />
              {t("addItem")}
            </summary>
            <div className="mt-2">
              <InventoryForm />
            </div>
          </details>
        ) : null}
      </header>

      {!canEdit ? <Alert>{t("readOnly")}</Alert> : null}

      <nav
        aria-label={t("filters.label")}
        className="flex flex-wrap gap-2 rounded-lg border border-border bg-card p-1.5"
      >
        {INVENTORY_STATUS_FILTERS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setStatusFilter(option)}
            aria-pressed={statusFilter === option}
            className={cn(
              "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors",
              statusFilter === option
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {t(`filters.${option}`)}
            <span className="tabular-nums opacity-80">
              {statusCounts[option]}
            </span>
          </button>
        ))}
      </nav>

      {items.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            {t("empty")}
          </CardContent>
        </Card>
      ) : visibleItems.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            {t("emptyFiltered")}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {visibleItems.map((item) => {
            const status = inventoryStockStatus(
              item.quantity,
              item.low_stock_threshold,
            );
            if (editingId === item.id && canEdit) {
              return (
                <Card key={item.id}>
                  <CardContent className="p-4">
                    <InventoryForm
                      item={item}
                      onDone={() => setEditingId(null)}
                    />
                  </CardContent>
                </Card>
              );
            }

            return (
              <Card key={item.id}>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-base">{item.name}</CardTitle>
                    {status === "outOfStock" ? (
                      <Badge variant="danger">{t("outOfStock")}</Badge>
                    ) : status === "lowStock" ? (
                      <Badge variant="warning">{t("lowStock")}</Badge>
                    ) : (
                      <Badge variant="success">{t("inStock")}</Badge>
                    )}
                  </div>
                  {canEdit || canDelete ? (
                    <div className="flex items-center gap-1">
                      {canEdit ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          title={t("edit")}
                          onClick={() => setEditingId(item.id)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                      ) : null}
                      {canDelete ? (
                        <form
                          action={deleteInventoryItemAction}
                          onSubmit={(event) => {
                            if (!window.confirm(t("confirmDelete"))) {
                              event.preventDefault();
                            }
                          }}
                        >
                          <input type="hidden" name="id" value={item.id} />
                          <Button
                            type="submit"
                            size="sm"
                            variant="ghost"
                            title={t("delete")}
                          >
                            <Trash2 className="size-4" />
                            <span className="sr-only">{t("delete")}</span>
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </CardHeader>
                <CardContent className="flex flex-wrap gap-x-6 gap-y-1 p-5 pt-0 text-sm">
                  <p>
                    <span className="text-muted-foreground">{t("quantity")}: </span>
                    <span className="font-semibold">
                      {measurement(item.quantity, item.unit)}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">
                      {t("lowStockThreshold")}:{" "}
                    </span>
                    <span className="font-semibold">
                      {measurement(item.low_stock_threshold, item.unit)}
                    </span>
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
