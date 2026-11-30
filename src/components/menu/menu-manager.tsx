"use client";

import { useEffect, useState, useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Link2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  createCategoryAction,
  createMenuModifierAction,
  createMenuItemAction,
  createMenuItemIngredientAction,
  createMenuModifierIngredientAction,
  deleteMenuItemIngredientAction,
  deleteMenuModifierIngredientAction,
  moveMenuModifierAction,
  toggleCategoryAction,
  toggleMenuModifierAction,
  toggleMenuItemAction,
  updateCategoryAction,
  updateMenuModifierAction,
  updateMenuItemAction,
  type MenuFormState,
} from "@/lib/menu/actions";
import type {
  MenuItemIngredientRow,
  MenuModifierIngredientRow,
  MenuStockAvailability,
} from "@/lib/inventory/menu-availability";
import { localizedText } from "@/lib/i18n/localized";
import { centsToInput, formatCurrency } from "@/lib/money";
import type {
  InventoryItemRow,
  MenuCategoryRow,
  MenuItemRow,
  MenuModifierRow,
} from "@/types/database";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  categories: MenuCategoryRow[];
  items: MenuItemRow[];
  modifiers: MenuModifierRow[];
  inventory: InventoryItemRow[];
  itemLinks: MenuItemIngredientRow[];
  modifierLinks: MenuModifierIngredientRow[];
  availability: MenuStockAvailability;
  defaultTaxRateBps: number;
  canEdit: boolean;
};

const initialState: MenuFormState = {};

function FormFeedback({ state }: { state: MenuFormState }) {
  const t = useTranslations("menuAdmin");
  const errors = useTranslations("menuAdmin.errors");

  if (state.error) {
    // Menu actions never return invalidModifier; that belongs to the modifier UI.
    const error = state.error === "invalidModifier" ? "generic" : state.error;
    return <Alert variant="danger">{errors(error)}</Alert>;
  }
  if (state.success) {
    return <Alert variant="success">{t("saved")}</Alert>;
  }
  return null;
}

function ModifierFeedback({ state }: { state: MenuFormState }) {
  const t = useTranslations("modifiersUi");
  const errors = useTranslations("modifiersUi.errors");

  if (state.error) {
    return <Alert variant="danger">{errors(state.error)}</Alert>;
  }
  if (state.success) {
    return <Alert variant="success">{t("saved")}</Alert>;
  }
  return null;
}

function IngredientLinks({
  parentId,
  kind,
  links,
  inventory,
  availability,
}: {
  parentId: string;
  kind: "item" | "modifier";
  links: Array<MenuItemIngredientRow | MenuModifierIngredientRow>;
  inventory: InventoryItemRow[];
  availability: MenuStockAvailability;
}) {
  const t = useTranslations("ingredientLinks");
  const createAction =
    kind === "item"
      ? createMenuItemIngredientAction
      : createMenuModifierIngredientAction;
  const deleteAction =
    kind === "item"
      ? deleteMenuItemIngredientAction
      : deleteMenuModifierIngredientAction;
  const [createState, formAction, pending] = useActionState(
    createAction,
    initialState,
  );
  const [deleteState, deleteFormAction] = useActionState(
    deleteAction,
    initialState,
  );
  const [inventoryItemId, setInventoryItemId] = useState("");
  const [quantityRequired, setQuantityRequired] = useState("1");
  const [isCore, setIsCore] = useState(false);

  const inventoryById = new Map(inventory.map((row) => [row.id, row]));
  const linkedIds = new Set(links.map((link) => link.inventory_item_id));
  const unlinkedInventory = inventory.filter(
    (row) => !linkedIds.has(row.id),
  );
  // After a successful add, revalidation removes the row from unlinkedInventory;
  // derive a cleared value without resetting state inside an effect.
  const selectedInventoryItemId = unlinkedInventory.some(
    (row) => row.id === inventoryItemId,
  )
    ? inventoryItemId
    : "";
  const lowStock =
    kind === "item"
      ? availability.lowStockItemIds.has(parentId)
      : availability.lowStockModifierIds.has(parentId);
  const outOfStock =
    kind === "item"
      ? availability.unavailableItemIds.has(parentId)
      : availability.unavailableModifierIds.has(parentId);

  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold">{t("title")}</p>
        {lowStock ? (
          <Badge variant="warning">
            <AlertTriangle className="size-3" aria-hidden="true" />
            {t("lowStock")}
          </Badge>
        ) : null}
        {outOfStock ? (
          <Badge variant="danger">{t("outOfStock")}</Badge>
        ) : null}
      </div>

      {links.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("none")}</p>
      ) : (
        <ul className="space-y-1">
          {links.map((link) => {
            const stock = inventoryById.get(link.inventory_item_id);
            const core = "is_core" in link && link.is_core;
            return (
              <li
                key={link.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-2 py-1 text-xs"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">
                    {stock?.name ?? t("missingInventory")}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {link.quantity_required} {stock?.unit ?? ""}
                  </span>
                  {core ? <Badge variant="neutral">{t("core")}</Badge> : null}
                </span>
                <form action={deleteFormAction}>
                  <input type="hidden" name="id" value={link.id} />
                  <input type="hidden" name="parentId" value={parentId} />
                  <Button
                    type="submit"
                    size="sm"
                    variant="ghost"
                    title={t("remove")}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    <span className="sr-only">{t("remove")}</span>
                  </Button>
                </form>
              </li>
            );
          })}
        </ul>
      )}

      <FormFeedback state={createState} />
      <FormFeedback state={deleteState} />
      <form action={formAction} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="parentId" value={parentId} />
        <div className="min-w-40 flex-1 space-y-1">
          <Label htmlFor={`ingredient-${kind}-${parentId}`}>
            {t("inventory")}
          </Label>
          <select
            id={`ingredient-${kind}-${parentId}`}
            name="inventoryItemId"
            value={selectedInventoryItemId}
            onChange={(event) => setInventoryItemId(event.target.value)}
            required
            className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="" disabled>
              {t("choose")}
            </option>
            {unlinkedInventory.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name} ({row.unit})
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`quantity-${kind}-${parentId}`}>
            {t("quantity")}
          </Label>
          <Input
            id={`quantity-${kind}-${parentId}`}
            name="quantityRequired"
            value={quantityRequired}
            onChange={(event) => setQuantityRequired(event.target.value)}
            inputMode="decimal"
            required
            className="w-24"
          />
        </div>
        {kind === "item" ? (
          <label className="flex h-11 items-center gap-2 text-xs">
            <input
              type="checkbox"
              name="isCore"
              value="true"
              checked={isCore}
              onChange={(event) => setIsCore(event.target.checked)}
            />
            {t("core")}
          </label>
        ) : null}
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={pending || unlinkedInventory.length === 0}
        >
          <Link2 className="size-4" aria-hidden="true" />
          {t("add")}
        </Button>
      </form>
      {inventory.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("emptyInventory")}</p>
      ) : null}
    </div>
  );
}

function ModifierForm({
  menuItemId,
  modifier,
  onDone,
}: {
  menuItemId: string;
  modifier?: MenuModifierRow;
  onDone: () => void;
}) {
  const t = useTranslations("modifiersUi");
  const common = useTranslations("common");
  const action = modifier ? updateMenuModifierAction : createMenuModifierAction;
  const [state, formAction, pending] = useActionState(action, initialState);
  // React resets submitted forms after the action settles; echo raw values back
  // so a validation error does not erase the modification draft.
  const modifierValues = state.modifierValues;
  const key = modifier?.id ?? "new";
  const [isDefault, setIsDefault] = useState(modifier?.is_default ?? false);

  useEffect(() => {
    if (state.success) {
      onDone();
    }
  }, [state.success, onDone]);

  return (
    <form action={formAction} className="space-y-3 rounded-md border border-border bg-card p-3">
      <input type="hidden" name="menuItemId" value={menuItemId} />
      {modifier ? <input type="hidden" name="id" value={modifier.id} /> : null}
      <ModifierFeedback state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`modifier-nameEn-${key}`}>{t("nameEn")}</Label>
          <Input
            id={`modifier-nameEn-${key}`}
            name="nameEn"
            defaultValue={modifierValues?.nameEn ?? modifier?.name_en ?? ""}
            required
            maxLength={80}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`modifier-nameFr-${key}`}>{t("nameFr")}</Label>
          <Input
            id={`modifier-nameFr-${key}`}
            name="nameFr"
            defaultValue={modifierValues?.nameFr ?? modifier?.name_fr ?? ""}
            maxLength={80}
          />
        </div>
      </div>
      <label className="flex items-start gap-2 text-sm font-medium">
        <input
          type="checkbox"
          name="isDefault"
          checked={isDefault}
          onChange={(event) => setIsDefault(event.target.checked)}
          className="mt-1 size-4"
        />
        <span>
          {t("defaultOn")}
          <span className="block text-xs font-normal text-muted-foreground">
            {t("defaultOnHint")}
          </span>
        </span>
      </label>
      {isDefault ? (
        <div className="space-y-1.5">
          <Label htmlFor={`modifier-remove-${key}`}>{t("removeDelta")}</Label>
          <Input
            id={`modifier-remove-${key}`}
            name="removeDelta"
            type="text"
            inputMode="decimal"
            defaultValue={
              modifierValues?.removeDelta ??
              (modifier ? centsToInput(modifier.remove_delta_cents) : "0.00")
            }
            required
          />
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor={`modifier-delta-${key}`}>{t("priceDelta")}</Label>
          <Input
            id={`modifier-delta-${key}`}
            name="priceDelta"
            type="text"
            inputMode="decimal"
            defaultValue={
              modifierValues?.priceDelta ??
              (modifier ? centsToInput(modifier.price_delta_cents) : "0.00")
            }
            required
          />
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? common("saving") : common("save")}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>
          {common("cancel")}
        </Button>
      </div>
    </form>
  );
}

function ModifierPanel({
  menuItem,
  modifiers,
  isFrench,
  moneyLocale,
  inventory,
  modifierLinks,
  availability,
}: {
  menuItem: MenuItemRow;
  modifiers: MenuModifierRow[];
  isFrench: boolean;
  moneyLocale: string;
  inventory: InventoryItemRow[];
  modifierLinks: MenuModifierIngredientRow[];
  availability: MenuStockAvailability;
}) {
  const t = useTranslations("modifiersUi");
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const itemModifiers = modifiers
    .filter((modifier) => modifier.menu_item_id === menuItem.id)
    .sort(
      (a, b) =>
        a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
    );
  const deltaLabel = (cents: number) =>
    `${cents > 0 ? "+" : ""}${formatCurrency(cents, moneyLocale)}`;

  return (
    <div className="mt-3 space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">{t("title")}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setEditingId(null);
            setAdding(true);
          }}
        >
          <Plus className="size-4" />
          {t("add")}
        </Button>
      </div>

      {adding ? (
        <ModifierForm
          menuItemId={menuItem.id}
          onDone={() => setAdding(false)}
        />
      ) : null}

      {itemModifiers.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="space-y-2">
          {itemModifiers.map((modifier) =>
            editingId === modifier.id ? (
              <li key={modifier.id}>
                <ModifierForm
                  menuItemId={menuItem.id}
                  modifier={modifier}
                  onDone={() => setEditingId(null)}
                />
              </li>
            ) : (
              <li
                key={modifier.id}
                className="space-y-3 rounded-md border border-border bg-card px-3 py-2 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {localizedText(modifier.name_en, modifier.name_fr, isFrench)}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {modifier.is_default
                        ? `${t("included")} · ${deltaLabel(modifier.remove_delta_cents)}`
                        : deltaLabel(modifier.price_delta_cents)}
                    </span>
                    {modifier.is_default ? <Badge>{t("defaultOn")}</Badge> : null}
                    {!modifier.is_active ? <Badge>{t("archived")}</Badge> : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <form action={moveMenuModifierAction}>
                      <input type="hidden" name="id" value={modifier.id} />
                      <input type="hidden" name="menuItemId" value={menuItem.id} />
                      <input type="hidden" name="direction" value="up" />
                      <Button type="submit" size="sm" variant="ghost" title={t("up")}>
                        <ArrowUp className="size-4" />
                        <span className="sr-only">{t("up")}</span>
                      </Button>
                    </form>
                    <form action={moveMenuModifierAction}>
                      <input type="hidden" name="id" value={modifier.id} />
                      <input type="hidden" name="menuItemId" value={menuItem.id} />
                      <input type="hidden" name="direction" value="down" />
                      <Button type="submit" size="sm" variant="ghost" title={t("down")}>
                        <ArrowDown className="size-4" />
                        <span className="sr-only">{t("down")}</span>
                      </Button>
                    </form>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      title={t("edit")}
                      onClick={() => {
                        setAdding(false);
                        setEditingId(modifier.id);
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <ToggleForm
                      action={toggleMenuModifierAction}
                      id={modifier.id}
                      menuItemId={menuItem.id}
                      value={String(!modifier.is_active)}
                      label={modifier.is_active ? t("archive") : t("restore")}
                      icon={
                        modifier.is_active ? (
                          <Archive className="size-4" />
                        ) : (
                          <RotateCcw className="size-4" />
                        )
                      }
                    />
                  </div>
                </div>
                <IngredientLinks
                  kind="modifier"
                  parentId={modifier.id}
                  links={modifierLinks.filter(
                    (link) => link.menu_modifier_id === modifier.id,
                  )}
                  inventory={inventory}
                  availability={availability}
                />
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function CategoryForm({
  category,
  onDone,
}: {
  category?: MenuCategoryRow;
  onDone?: () => void;
}) {
  const t = useTranslations("menuAdmin");
  const common = useTranslations("common");
  const action = category ? updateCategoryAction : createCategoryAction;
  const [state, formAction, pending] = useActionState(action, initialState);
  const values = state.values;

  useEffect(() => {
    if (state.success) {
      onDone?.();
    }
  }, [state.success, onDone]);

  return (
    <form action={formAction} className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
      {category ? <input type="hidden" name="id" value={category.id} /> : null}
      <FormFeedback state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`nameEn-${category?.id ?? "new"}`}>{t("nameEn")}</Label>
          <Input
            id={`nameEn-${category?.id ?? "new"}`}
            name="nameEn"
            defaultValue={values?.nameEn ?? category?.name_en ?? ""}
            required
            maxLength={80}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`nameFr-${category?.id ?? "new"}`}>{t("nameFr")}</Label>
          <Input
            id={`nameFr-${category?.id ?? "new"}`}
            name="nameFr"
            defaultValue={values?.nameFr ?? category?.name_fr ?? ""}
            maxLength={80}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`sort-${category?.id ?? "new"}`}>{t("sortOrder")}</Label>
        <Input
          id={`sort-${category?.id ?? "new"}`}
          name="sortOrder"
          type="number"
          min={0}
          max={9999}
          defaultValue={values?.sortOrder ?? category?.sort_order ?? 0}
        />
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

function ItemForm({
  categories,
  defaultCategoryId,
  defaultTaxRateBps,
  item,
  onDone,
}: {
  categories: MenuCategoryRow[];
  defaultCategoryId?: string;
  defaultTaxRateBps: number;
  item?: MenuItemRow;
  onDone?: () => void;
}) {
  const t = useTranslations("menuAdmin");
  const common = useTranslations("common");
  const action = item ? updateMenuItemAction : createMenuItemAction;
  const key = item?.id ?? defaultCategoryId ?? "new";
  const [state, formAction, pending] = useActionState(action, initialState);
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
          <Label htmlFor={`item-nameEn-${key}`}>{t("nameEn")}</Label>
          <Input
            id={`item-nameEn-${key}`}
            name="nameEn"
            defaultValue={values?.nameEn ?? item?.name_en ?? ""}
            required
            maxLength={80}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`item-nameFr-${key}`}>{t("nameFr")}</Label>
          <Input
            id={`item-nameFr-${key}`}
            name="nameFr"
            defaultValue={values?.nameFr ?? item?.name_fr ?? ""}
            maxLength={80}
          />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`item-descEn-${key}`}>{t("descriptionEn")}</Label>
          <Input
            id={`item-descEn-${key}`}
            name="descriptionEn"
            defaultValue={values?.descriptionEn ?? item?.description_en ?? ""}
            maxLength={500}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`item-descFr-${key}`}>{t("descriptionFr")}</Label>
          <Input
            id={`item-descFr-${key}`}
            name="descriptionFr"
            defaultValue={values?.descriptionFr ?? item?.description_fr ?? ""}
            maxLength={500}
          />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor={`item-category-${key}`}>{t("category")}</Label>
          <select
            id={`item-category-${key}`}
            name="categoryId"
            defaultValue={
              values?.categoryId ?? item?.category_id ?? defaultCategoryId ?? ""
            }
            className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="">{t("uncategorized")}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name_en}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`item-price-${key}`}>{t("price")}</Label>
          <Input
            id={`item-price-${key}`}
            name="price"
            type="text"
            inputMode="decimal"
            defaultValue={
              values?.price ?? (item ? centsToInput(item.price_cents) : "0.00")
            }
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`item-tax-${key}`}>{t("taxRate")}</Label>
          <Input
            id={`item-tax-${key}`}
            name="taxRatePercent"
            type="number"
            min={0}
            max={30}
            step="0.01"
            defaultValue={
              values?.taxRatePercent ??
              (item?.tax_rate_bps == null ? "" : item.tax_rate_bps / 100)
            }
            placeholder={String(defaultTaxRateBps / 100)}
          />
          <p className="text-xs text-muted-foreground">
            {t("taxRateHint", { rate: defaultTaxRateBps / 100 })}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`item-sort-${key}`}>{t("sortOrder")}</Label>
          <Input
            id={`item-sort-${key}`}
            name="sortOrder"
            type="number"
            min={0}
            max={9999}
            defaultValue={values?.sortOrder ?? item?.sort_order ?? 0}
          />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          name="isAvailable"
          defaultChecked={values ? values.isAvailable : (item?.is_available ?? true)}
          className="size-4"
        />
        {t("available")}
      </label>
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

function ToggleForm({
  action,
  id,
  field,
  menuItemId,
  value,
  label,
  icon,
}: {
  action: typeof toggleCategoryAction;
  id: string;
  field?: string;
  menuItemId?: string;
  value: string;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      {field ? <input type="hidden" name="field" value={field} /> : null}
      {menuItemId ? (
        <input type="hidden" name="menuItemId" value={menuItemId} />
      ) : null}
      <input type="hidden" name="value" value={value} />
      <input type="hidden" name="isActive" value={value} />
      <Button type="submit" size="sm" variant="ghost" title={label}>
        {icon}
        <span className="sr-only">{label}</span>
      </Button>
    </form>
  );
}

export function MenuManager({
  categories,
  items,
  modifiers,
  inventory,
  itemLinks,
  modifierLinks,
  availability,
  defaultTaxRateBps,
  canEdit,
}: Props) {
  const t = useTranslations("menuAdmin");
  const ingredientT = useTranslations("ingredientLinks");
  const locale = useLocale();
  const isFrench = locale.startsWith("fr");
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  const moneyLocale = isFrench ? "fr-CA" : "en-CA";
  const money = (cents: number) => formatCurrency(cents, moneyLocale);

  const renderItem = (item: MenuItemRow) => {
    if (editingItemId === item.id && canEdit) {
      return (
        <li key={item.id} className="py-3">
          <ItemForm
            categories={categories}
            defaultTaxRateBps={defaultTaxRateBps}
            item={item}
            onDone={() => setEditingItemId(null)}
          />
        </li>
      );
    }

    return (
      <li key={item.id} className="space-y-3 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">
                {localizedText(item.name_en, item.name_fr, isFrench)}
              </p>
              {!item.is_active ? (
                <Badge variant="neutral">{t("archived")}</Badge>
              ) : null}
              {!item.is_available ? (
                <Badge variant="warning">{t("unavailable")}</Badge>
              ) : null}
              {availability.lowStockItemIds.has(item.id) ? (
                <Badge variant="warning">
                  <AlertTriangle className="size-3" aria-hidden="true" />
                  {ingredientT("lowStock")}
                </Badge>
              ) : null}
              {availability.unavailableItemIds.has(item.id) ? (
                <Badge variant="danger">{ingredientT("outOfStock")}</Badge>
              ) : null}
            </div>
            {item.description_en || item.description_fr ? (
              <p className="text-sm text-muted-foreground">
                {localizedText(item.description_en, item.description_fr, isFrench)}
              </p>
            ) : null}
            <p className="text-sm font-semibold">{money(item.price_cents)}</p>
          </div>
          {canEdit ? (
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                title={t("edit")}
                onClick={() => setEditingItemId(item.id)}
              >
                <Pencil className="size-4" />
              </Button>
              <ToggleForm
                action={toggleMenuItemAction}
                id={item.id}
                field="is_available"
                value={String(!item.is_available)}
                label={item.is_available ? t("markUnavailable") : t("markAvailable")}
                icon={
                  item.is_available ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )
                }
              />
              <ToggleForm
                action={toggleMenuItemAction}
                id={item.id}
                field="is_active"
                value={String(!item.is_active)}
                label={item.is_active ? t("archive") : t("restore")}
                icon={
                  item.is_active ? (
                    <Archive className="size-4" />
                  ) : (
                    <RotateCcw className="size-4" />
                  )
                }
              />
            </div>
          ) : null}
        </div>
        {canEdit ? (
          <>
            <ModifierPanel
              menuItem={item}
              modifiers={modifiers}
              isFrench={isFrench}
              moneyLocale={moneyLocale}
              inventory={inventory}
              modifierLinks={modifierLinks}
              availability={availability}
            />
            <IngredientLinks
              kind="item"
              parentId={item.id}
              links={itemLinks.filter(
                (link) => link.menu_item_id === item.id,
              )}
              inventory={inventory}
              availability={availability}
            />
          </>
        ) : null}
      </li>
    );
  };

  const uncategorized = items.filter((item) => !item.category_id);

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
              {t("addCategory")}
            </summary>
            <div className="mt-2">
              <CategoryForm />
            </div>
          </details>
        ) : null}
      </header>

      {!canEdit ? <Alert>{t("readOnly")}</Alert> : null}

      {categories.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            {t("emptyCategories")}
          </CardContent>
        </Card>
      ) : null}

      {categories.map((category) => {
        const categoryItems = items.filter(
          (item) => item.category_id === category.id,
        );
        return (
          <Card key={category.id}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CardTitle className="text-lg">
                  {localizedText(category.name_en, category.name_fr, isFrench)}
                </CardTitle>
                {!category.is_active ? <Badge>{t("archived")}</Badge> : null}
              </div>
              {canEdit ? (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    title={t("edit")}
                    onClick={() => setEditingCategoryId(category.id)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <ToggleForm
                    action={toggleCategoryAction}
                    id={category.id}
                    value={String(!category.is_active)}
                    label={category.is_active ? t("archive") : t("restore")}
                    icon={
                      category.is_active ? (
                        <Archive className="size-4" />
                      ) : (
                        <RotateCcw className="size-4" />
                      )
                    }
                  />
                </div>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              {editingCategoryId === category.id ? (
                <CategoryForm
                  category={category}
                  onDone={() => setEditingCategoryId(null)}
                />
              ) : null}
              {categoryItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("emptyItems")}</p>
              ) : (
                <ul className="divide-y divide-border">{categoryItems.map(renderItem)}</ul>
              )}
              {canEdit ? (
                <details>
                  <summary className={buttonClasses({ variant: "outline", size: "sm" })}>
                    <Plus className="size-4" />
                    {t("addItem")}
                  </summary>
                  <div className="mt-3">
                    <ItemForm
                      categories={categories}
                      defaultCategoryId={category.id}
                      defaultTaxRateBps={defaultTaxRateBps}
                    />
                  </div>
                </details>
              ) : null}
            </CardContent>
          </Card>
        );
      })}

      {uncategorized.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t("uncategorized")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">{uncategorized.map(renderItem)}</ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
