"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, Minus, Plus, Printer, RotateCcw, Trash } from "lucide-react";
import {
  archiveFloorTableAction,
  createFloorTableAction,
  saveFloorPlanAction,
} from "@/lib/floor-plans/actions";
import {
  chairPositions,
  clampPlacement,
  snapToGrid,
  TABLE_SHAPES,
  type FloorPlanInput,
  type FloorTablePlacement,
} from "@/lib/floor-plans/geometry";
import type {
  FloorPlanFormState,
  FloorSnapshot,
  SectionWrite,
  TablePlacementWrite,
} from "@/lib/floor-plans/types";
import {
  buildTableQrUrl,
  isTableActive,
  TABLE_STATUSES,
} from "@/lib/tables/schemas";
import type {
  DiningTableRow,
  FloorSectionRow,
  TableStatus,
} from "@/types/database";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type Props = {
  snapshot: FloorSnapshot;
  canEdit: boolean;
  restaurantName: string;
  restaurantSlug: string;
  appUrl: string;
};

type EditorPlan = FloorPlanInput;
type EditorSection = SectionWrite & { id: string };
type EditorPanel = "plan" | "sections" | "table" | "addTable";
type DragState = { id: string; offsetX: number; offsetY: number } | null;

const INITIAL_STATE: FloorPlanFormState = {};
const DEFAULT_WIDTH = 1200;
const DEFAULT_HEIGHT = 800;
const DEFAULT_GRID = 20;
const DEFAULT_SECTION_COLOR = "#f59e0b";
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const MIN_SCALE = 0.5;
const MAX_SCALE = 2;

const STATUS_COLORS: Record<TableStatus, { fill: string; stroke: string }> = {
  available: { fill: "#d1fae5", stroke: "#15803d" },
  occupied: { fill: "#fee2e2", stroke: "#b91c1c" },
  reserved: { fill: "#fef3c7", stroke: "#b45309" },
  inactive: { fill: "#e5e7eb", stroke: "#6b7280" },
};

const STATUS_VARIANTS: Record<
  TableStatus,
  "neutral" | "primary" | "success" | "warning" | "danger"
> = {
  available: "success",
  occupied: "danger",
  reserved: "warning",
  inactive: "neutral",
};

function safeInt(value: unknown, min: number, max: number, fallback: number) {
  if (value === "" || value === null || value === undefined) {
    return fallback;
  }
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function safeNumber(value: unknown, fallback: number) {
  if (value === "" || value === null || value === undefined) {
    return fallback;
  }
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function safeColor(value: string) {
  return HEX_COLOR.test(value) ? value : DEFAULT_SECTION_COLOR;
}

function sectionsFromSnapshot(rows: FloorSectionRow[]): EditorSection[] {
  return rows.map((row, index) => ({
    id: row.id,
    name: row.name,
    color: safeColor(row.color),
    sortOrder: safeInt(row.sort_order, 0, 100, index),
  }));
}

function FormFeedback({
  state,
  successMessage,
}: {
  state: FloorPlanFormState;
  successMessage: string;
}) {
  const errors = useTranslations("floorPlanAdmin.errors");

  if (state.error) {
    return <Alert variant="danger">{errors(state.error)}</Alert>;
  }
  if (state.success) {
    return <Alert variant="success">{successMessage}</Alert>;
  }
  return null;
}

function AccordionCard({
  panel,
  title,
  open,
  onToggle,
  children,
}: {
  panel: EditorPanel;
  title: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const contentId = `floor-panel-${panel}`;

  return (
    <Card>
      <CardHeader className="p-0">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={contentId}
          className="flex w-full items-center justify-between gap-3 rounded-t-lg px-5 py-4 text-left text-lg font-semibold leading-tight tracking-tight hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
        >
          <span className="min-w-0 break-words">{title}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform",
              open ? "rotate-180" : "",
            )}
          />
        </button>
      </CardHeader>
      <CardContent id={contentId} className="pt-0" hidden={!open}>
        {children}
      </CardContent>
    </Card>
  );
}

export function FloorPlanEditor({
  snapshot,
  canEdit,
  restaurantName,
  restaurantSlug,
  appUrl,
}: Props) {
  const t = useTranslations("floorPlanAdmin");
  const tablesT = useTranslations("tablesAdmin");
  const statusT = useTranslations("tablesAdmin.status");
  const common = useTranslations("common");
  const router = useRouter();

  const [plan, setPlan] = useState<EditorPlan>(() => ({
    name: snapshot.plan?.name?.trim() ? snapshot.plan.name : t("title"),
    width: safeInt(snapshot.plan?.width, 400, 5000, DEFAULT_WIDTH),
    height: safeInt(snapshot.plan?.height, 300, 4000, DEFAULT_HEIGHT),
    gridSize: safeInt(snapshot.plan?.grid_size, 10, 100, DEFAULT_GRID),
  }));
  const [sections, setSections] = useState<EditorSection[]>(() =>
    sectionsFromSnapshot(snapshot.sections),
  );
  const [tables, setTables] = useState<DiningTableRow[]>(snapshot.tables);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openPanel, setOpenPanel] = useState<EditorPanel | null>("plan");
  const [syncedSnapshotKey, setSyncedSnapshotKey] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [drag, setDrag] = useState<DragState>(null);
  const [saveState, saveAction, savePending] = useActionState(
    saveFloorPlanAction,
    INITIAL_STATE,
  );
  const [createState, createAction, createPending] = useActionState(
    createFloorTableAction,
    INITIAL_STATE,
  );

  const svgRef = useRef<SVGSVGElement | null>(null);
  const sectionSequence = useRef(0);
  const handledSaveState = useRef<FloorPlanFormState | null>(null);
  const handledCreateState = useRef<FloorPlanFormState | null>(null);

  const snapshotKey = useMemo(
    () =>
      JSON.stringify({
        ready: snapshot.ready,
        plan: snapshot.plan
          ? [
              snapshot.plan.id,
              snapshot.plan.name,
              snapshot.plan.width,
              snapshot.plan.height,
              snapshot.plan.grid_size,
              snapshot.plan.updated_at,
            ]
          : null,
        sections: snapshot.sections.map((section) => [
          section.id,
          section.name,
          section.color,
          section.sort_order,
          section.updated_at,
        ]),
        tables: snapshot.tables.map((table) => [
          table.id,
          table.x,
          table.y,
          table.width,
          table.height,
          table.shape,
          table.rotation,
          table.section_id,
          table.is_active,
          table.status,
          table.updated_at,
        ]),
      }),
    [snapshot],
  );

  useEffect(() => {
    if (!canEdit || !dirty) {
      return;
    }
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [canEdit, dirty]);

  // Server refreshes replace local drafts once the saved data actually changes.
  // Never discard a draft silently while the manager is still editing it.
  // Adjusting state during render avoids a cascading effect-driven render.
  if (!dirty && snapshotKey !== syncedSnapshotKey) {
    setSyncedSnapshotKey(snapshotKey);
    setPlan({
      name: snapshot.plan?.name?.trim() ? snapshot.plan.name : t("title"),
      width: safeInt(snapshot.plan?.width, 400, 5000, DEFAULT_WIDTH),
      height: safeInt(snapshot.plan?.height, 300, 4000, DEFAULT_HEIGHT),
      gridSize: safeInt(snapshot.plan?.grid_size, 10, 100, DEFAULT_GRID),
    });
    setSections(sectionsFromSnapshot(snapshot.sections));
    setTables(snapshot.tables);
    setSelectedId((current) =>
      current && snapshot.tables.some((table) => table.id === current)
        ? current
        : null,
    );
    setDirty(false);
  }

  useEffect(() => {
    if (!saveState.success || handledSaveState.current === saveState) {
      return;
    }
    handledSaveState.current = saveState;
    setDirty(false);
    router.refresh();
  }, [saveState, router]);

  useEffect(() => {
    if (!createState.success || handledCreateState.current === createState) {
      return;
    }
    handledCreateState.current = createState;
    router.refresh();
  }, [createState, router]);

  const sectionIndexById = useMemo(
    () =>
      new Map(
        sections.map((section, index) => [section.id, index] as const),
      ),
    [sections],
  );

  const tablesPayload = useMemo<TablePlacementWrite[]>(
    () =>
      tables.map((table) => ({
        id: table.id,
        label: table.label,
        seats: safeInt(table.seats, 1, 200, 2),
        x: safeNumber(table.x, 0),
        y: safeNumber(table.y, 0),
        width: safeNumber(table.width, DEFAULT_GRID),
        height: safeNumber(table.height, DEFAULT_GRID),
        shape: table.shape === "rectangle" ? "rectangle" : "round",
        rotation: safeNumber(table.rotation, 0),
        sectionIndex: table.section_id
          ? sectionIndexById.get(table.section_id) ?? null
          : null,
        isActive: isTableActive(table),
      })),
    [tables, sectionIndexById],
  );

  const selectedTable = tables.find((table) => table.id === selectedId) ?? null;
  const selectedSectionIndex = selectedTable?.section_id
    ? sectionIndexById.get(selectedTable.section_id)
    : undefined;

  function markDirty() {
    if (canEdit) {
      setDirty(true);
    }
  }

  function togglePanel(panel: EditorPanel) {
    setOpenPanel((current) => (current === panel ? null : panel));
  }

  function selectTable(id: string | null) {
    setSelectedId(id);
    setOpenPanel((current) =>
      id ? "table" : current === "table" ? null : current,
    );
  }

  function updatePlan(patch: Partial<EditorPlan>) {
    setPlan((current) => ({ ...current, ...patch }));
    markDirty();
  }

  function updateSection(id: string, patch: Partial<EditorSection>) {
    setSections((current) =>
      current.map((section) =>
        section.id === id ? { ...section, ...patch } : section,
      ),
    );
    markDirty();
  }

  function updateTable(id: string, patch: Partial<DiningTableRow>) {
    setTables((current) =>
      current.map((table) => (table.id === id ? { ...table, ...patch } : table)),
    );
    markDirty();
  }

  function addSection() {
    if (!canEdit) {
      return;
    }
    const id = `section-${Date.now()}-${sectionSequence.current++}`;
    setSections((current) => [
      ...current,
      {
        id,
        name: t("sectionName"),
        color: DEFAULT_SECTION_COLOR,
        sortOrder: current.length,
      },
    ]);
    markDirty();
  }

  function removeSection(id: string) {
    if (!canEdit) {
      return;
    }
    setSections((current) =>
      current
        .filter((section) => section.id !== id)
        .map((section, index) => ({ ...section, sortOrder: index })),
    );
    setTables((current) =>
      current.map((table) =>
        table.section_id === id ? { ...table, section_id: null } : table,
      ),
    );
    markDirty();
  }

  function planPoint(clientX: number, clientY: number) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { x: 0, y: 0 };
    }
    return {
      x: ((clientX - rect.left) / rect.width) * plan.width,
      y: ((clientY - rect.top) / rect.height) * plan.height,
    };
  }

  function snap(value: number) {
    try {
      return snapToGrid(value, plan.gridSize);
    } catch {
      return value;
    }
  }

  function clampTable(table: DiningTableRow): DiningTableRow {
    try {
      const placement: FloorTablePlacement = {
        id: table.id,
        label: table.label,
        seats: table.seats,
        x: table.x,
        y: table.y,
        width: table.width,
        height: table.height,
        shape: table.shape,
        rotation: table.rotation,
        isActive: isTableActive(table),
      };
      const clamped = clampPlacement(
        placement,
        plan.width,
        plan.height,
        plan.gridSize,
      );
      return {
        ...table,
        x: clamped.x,
        y: clamped.y,
        width: clamped.width,
        height: clamped.height,
        shape: clamped.shape,
        rotation: clamped.rotation,
      };
    } catch {
      return table;
    }
  }

  function handlePointerDown(
    event: ReactPointerEvent<SVGGElement>,
    table: DiningTableRow,
  ) {
    if (!canEdit) {
      return;
    }
    const point = planPoint(event.clientX, event.clientY);
    setDrag({
      id: table.id,
      offsetX: point.x - table.x,
      offsetY: point.y - table.y,
    });
    selectTable(table.id);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is an enhancement; dragging still works without it.
    }
    event.preventDefault();
  }

  function handlePointerMove(
    event: ReactPointerEvent<SVGGElement>,
    table: DiningTableRow,
  ) {
    if (!canEdit || drag?.id !== table.id) {
      return;
    }
    const point = planPoint(event.clientX, event.clientY);
    const x = snap(point.x - drag.offsetX);
    const y = snap(point.y - drag.offsetY);
    setTables((current) =>
      current.map((item) => (item.id === table.id ? { ...item, x, y } : item)),
    );
    markDirty();
  }

  function handlePointerUp(
    event: ReactPointerEvent<SVGGElement>,
    table: DiningTableRow,
  ) {
    if (drag?.id !== table.id) {
      return;
    }
    setTables((current) =>
      current.map((item) => (item.id === table.id ? clampTable(item) : item)),
    );
    setDrag(null);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // The browser may have already released the pointer.
    }
  }

  function changeZoom(delta: number) {
    setScale((current) =>
      Math.min(MAX_SCALE, Math.max(MIN_SCALE, current + delta)),
    );
  }

  const gridPatternId = "floor-plan-grid";
  const chairRadius = Math.max(5, Math.min(12, plan.gridSize / 3));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
            {canEdit && dirty ? (
              <Badge variant="warning">{t("unsaved")}</Badge>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
          <p className="text-xs text-muted-foreground">{restaurantName}</p>
        </div>
        <Link
          href="/tables"
          onClick={(event) => {
            if (!dirty) {
              return;
            }
            event.preventDefault();
            if (window.confirm(t("unsavedLeave"))) {
              router.push("/tables");
            }
          }}
          className={buttonClasses({ variant: "outline", size: "sm" })}
        >
          <Printer className="size-4" />
          {t("printQr")}
        </Link>
      </header>

      {!canEdit ? <Alert>{t("readOnly")}</Alert> : null}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <CardTitle>{plan.name}</CardTitle>
              <p className="text-xs text-muted-foreground">
                {plan.width} × {plan.height} · {plan.gridSize}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="icon"
                variant="outline"
                title={t("zoomOut")}
                aria-label={t("zoomOut")}
                disabled={scale <= MIN_SCALE}
                onClick={() => changeZoom(-0.25)}
              >
                <Minus className="size-4" />
              </Button>
              <span className="w-12 text-center text-xs font-semibold tabular-nums text-muted-foreground">
                {Math.round(scale * 100)}%
              </span>
              <Button
                type="button"
                size="icon"
                variant="outline"
                title={t("zoomIn")}
                aria-label={t("zoomIn")}
                disabled={scale >= MAX_SCALE}
                onClick={() => changeZoom(0.25)}
              >
                <Plus className="size-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="outline"
                title={t("resetZoom")}
                aria-label={t("resetZoom")}
                disabled={scale === 1}
                onClick={() => setScale(1)}
              >
                <RotateCcw className="size-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="overflow-auto rounded-lg border border-border bg-muted/20 p-2">
              <div
                className="w-max rounded-md bg-card shadow-sm"
                style={{ width: plan.width * scale, height: plan.height * scale }}
              >
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${plan.width} ${plan.height}`}
                  width="100%"
                  height="100%"
                  role="img"
                  aria-label={t("title")}
                  className="select-none"
                >
                  <defs>
                    <pattern
                      id={gridPatternId}
                      width={plan.gridSize}
                      height={plan.gridSize}
                      patternUnits="userSpaceOnUse"
                    >
                      <path
                        d={`M ${plan.gridSize} 0 L 0 0 0 ${plan.gridSize}`}
                        fill="none"
                        stroke="#d4d4d8"
                        strokeWidth={1}
                      />
                    </pattern>
                  </defs>

                  <rect
                    x={0}
                    y={0}
                    width={plan.width}
                    height={plan.height}
                    fill={`url(#${gridPatternId})`}
                    onClick={() => selectTable(null)}
                  />

                  {sections.map((section, index) => {
                    const bandWidth = plan.width / Math.max(1, sections.length);
                    const x = index * bandWidth;
                    const color = safeColor(section.color);
                    return (
                      <g key={section.id} pointerEvents="none">
                        <rect
                          x={x}
                          y={0}
                          width={bandWidth}
                          height={plan.height}
                          fill={color}
                          fillOpacity={0.07}
                          stroke={color}
                          strokeOpacity={0.4}
                          strokeWidth={2}
                        />
                        <text
                          x={x + 12}
                          y={30}
                          fill={color}
                          fontSize={18}
                          fontWeight={700}
                        >
                          {section.name}
                        </text>
                      </g>
                    );
                  })}

                  {tables.map((table) => {
                    const placement: FloorTablePlacement = {
                      id: table.id,
                      label: table.label,
                      seats: table.seats,
                      x: safeNumber(table.x, 0),
                      y: safeNumber(table.y, 0),
                      width: safeNumber(table.width, DEFAULT_GRID),
                      height: safeNumber(table.height, DEFAULT_GRID),
                      shape: table.shape === "rectangle" ? "rectangle" : "round",
                      rotation: safeNumber(table.rotation, 0),
                      isActive: isTableActive(table),
                    };
                    const centerX = placement.x + placement.width / 2;
                    const centerY = placement.y + placement.height / 2;
                    const chairs = chairPositions(placement).map((chair) => {
                      // Draw chairs just outside the table edge instead of
                      // half-hidden underneath its fill.
                      const dx = chair.x - centerX;
                      const dy = chair.y - centerY;
                      const distance = Math.hypot(dx, dy);
                      if (distance === 0) {
                        return chair;
                      }
                      const offset = chairRadius * 1.2;
                      return {
                        x: chair.x + (dx / distance) * offset,
                        y: chair.y + (dy / distance) * offset,
                      };
                    });
                    const colors = STATUS_COLORS[table.status];
                    const selected = selectedId === table.id;
                    const stroke = selected ? "#111827" : colors.stroke;

                    return (
                      <g
                        key={table.id}
                        role="button"
                        tabIndex={0}
                        aria-label={table.label}
                        transform={`rotate(${placement.rotation} ${centerX} ${centerY})`}
                        opacity={table.status === "inactive" ? 0.6 : 1}
                        className={
                          canEdit
                            ? "cursor-grab active:cursor-grabbing touch-none"
                            : "cursor-pointer"
                        }
                        onPointerDown={(event) => handlePointerDown(event, table)}
                        onPointerMove={(event) => handlePointerMove(event, table)}
                        onPointerUp={(event) => handlePointerUp(event, table)}
                        onPointerCancel={(event) => handlePointerUp(event, table)}
                        onClick={(event) => {
                          event.stopPropagation();
                          selectTable(table.id);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            selectTable(table.id);
                            return;
                          }
                          if (!canEdit) {
                            return;
                          }
                          const step = event.shiftKey
                            ? plan.gridSize * 2
                            : plan.gridSize;
                          const dx =
                            event.key === "ArrowLeft"
                              ? -step
                              : event.key === "ArrowRight"
                                ? step
                                : 0;
                          const dy =
                            event.key === "ArrowUp"
                              ? -step
                              : event.key === "ArrowDown"
                                ? step
                                : 0;
                          if (dx !== 0 || dy !== 0) {
                            event.preventDefault();
                            setTables((current) =>
                              current.map((item) =>
                                item.id === table.id
                                  ? clampTable({
                                      ...item,
                                      x: item.x + dx,
                                      y: item.y + dy,
                                    })
                                  : item,
                              ),
                            );
                            markDirty();
                          }
                        }}
                      >
                        <title>{table.label}</title>
                        {placement.shape === "round" ? (
                          <ellipse
                            cx={centerX}
                            cy={centerY}
                            rx={Math.max(1, placement.width / 2)}
                            ry={Math.max(1, placement.height / 2)}
                            fill={colors.fill}
                            stroke={stroke}
                            strokeWidth={selected ? 5 : 3}
                          />
                        ) : (
                          <rect
                            x={placement.x}
                            y={placement.y}
                            width={Math.max(1, placement.width)}
                            height={Math.max(1, placement.height)}
                            rx={8}
                            fill={colors.fill}
                            stroke={stroke}
                            strokeWidth={selected ? 5 : 3}
                          />
                        )}
                        {chairs.map((chair, index) => (
                          <circle
                            key={`${table.id}-chair-${index}`}
                            cx={chair.x}
                            cy={chair.y}
                            r={chairRadius}
                            fill="#ffffff"
                            stroke={stroke}
                            strokeWidth={2}
                            pointerEvents="none"
                          />
                        ))}
                        <text
                          x={centerX}
                          y={centerY - 5}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize={Math.max(12, Math.min(20, plan.gridSize))}
                          fontWeight={700}
                          fill="#111827"
                          pointerEvents="none"
                        >
                          {table.label}
                        </text>
                        <text
                          x={centerX}
                          y={centerY + 14}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize={Math.max(10, Math.min(14, plan.gridSize * 0.7))}
                          fill="#374151"
                          pointerEvents="none"
                        >
                          {table.seats}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{t("chairsHint")}</p>
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
              {TABLE_STATUSES.map((status) => (
                <span
                  key={status}
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <span
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: STATUS_COLORS[status].stroke }}
                  />
                  {statusT(status)}
                </span>
              ))}
            </div>
          </CardContent>
        </Card>

        <aside className="space-y-4">
          {!canEdit ? (
            <Card>
              <CardHeader>
                <CardTitle>{plan.name}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs text-muted-foreground">{t("width")}</p>
                    <p className="font-medium tabular-nums">{plan.width}</p>
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs text-muted-foreground">{t("height")}</p>
                    <p className="font-medium tabular-nums">{plan.height}</p>
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs text-muted-foreground">
                      {t("gridSize")}
                    </p>
                    <p className="font-medium tabular-nums">{plan.gridSize}</p>
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="font-semibold">{t("sections")}</p>
                  {sections.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("empty")}</p>
                  ) : (
                    <ul className="flex flex-wrap gap-2">
                      {sections.map((section) => (
                        <li
                          key={section.id}
                          className="flex items-center gap-1.5 rounded-full border border-border px-2 py-1 text-xs"
                        >
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: safeColor(section.color) }}
                          />
                          {section.name}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="space-y-2 border-t border-border pt-3">
                  <p className="font-semibold">{t("selectTable")}</p>
                  {selectedTable ? (
                    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{selectedTable.label}</span>
                        <Badge variant={STATUS_VARIANTS[selectedTable.status]}>
                          {statusT(selectedTable.status)}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground">
                        {t("x")}: {selectedTable.x} · {t("y")}: {selectedTable.y} · {t("seats")}: {selectedTable.seats}
                      </p>
                      <a
                        href={buildTableQrUrl(
                          appUrl,
                          restaurantSlug,
                          selectedTable.qr_token,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="block break-all font-semibold text-primary hover:underline"
                      >
                        {tablesT("qrLink")}
                      </a>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("selectTable")}
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              <form action={saveAction} className="space-y-4">
                <FormFeedback state={saveState} successMessage={t("saved")} />

                <AccordionCard
                  panel="plan"
                  title={t("planName")}
                  open={openPanel === "plan"}
                  onToggle={() => togglePanel("plan")}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="floor-plan-name">{t("planName")}</Label>
                      <Input
                        id="floor-plan-name"
                        value={plan.name}
                        maxLength={80}
                        required
                        onChange={(event) =>
                          updatePlan({ name: event.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="floor-plan-width">{t("width")}</Label>
                      <Input
                        id="floor-plan-width"
                        type="number"
                        min={400}
                        max={5000}
                        value={plan.width}
                        onChange={(event) =>
                          updatePlan({
                            width: safeInt(
                              event.target.value,
                              400,
                              5000,
                              plan.width,
                            ),
                          })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="floor-plan-height">{t("height")}</Label>
                      <Input
                        id="floor-plan-height"
                        type="number"
                        min={300}
                        max={4000}
                        value={plan.height}
                        onChange={(event) =>
                          updatePlan({
                            height: safeInt(
                              event.target.value,
                              300,
                              4000,
                              plan.height,
                            ),
                          })
                        }
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="floor-plan-grid">{t("gridSize")}</Label>
                      <Input
                        id="floor-plan-grid"
                        type="number"
                        min={10}
                        max={100}
                        value={plan.gridSize}
                        onChange={(event) =>
                          updatePlan({
                            gridSize: safeInt(
                              event.target.value,
                              10,
                              100,
                              plan.gridSize,
                            ),
                          })
                        }
                      />
                    </div>
                  </div>
                </AccordionCard>

                <AccordionCard
                  panel="sections"
                  title={t("sections")}
                  open={openPanel === "sections"}
                  onToggle={() => togglePanel("sections")}
                >
                  <div className="mb-3 flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={addSection}
                    >
                      <Plus className="size-4" />
                      {t("addSection")}
                    </Button>
                  </div>
                  <div className="space-y-3">
                    {sections.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{t("empty")}</p>
                    ) : (
                      sections.map((section, index) => (
                        <div
                          key={section.id}
                          className="space-y-2 rounded-md border border-border bg-muted/30 p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-muted-foreground">
                              #{index + 1}
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              title={t("remove")}
                              aria-label={t("remove")}
                              onClick={() => removeSection(section.id)}
                            >
                              <Trash className="size-4" />
                            </Button>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <div className="space-y-1.5">
                              <Label htmlFor={`section-name-${section.id}`}>
                                {t("sectionName")}
                              </Label>
                              <Input
                                id={`section-name-${section.id}`}
                                value={section.name}
                                maxLength={60}
                                required
                                onChange={(event) =>
                                  updateSection(section.id, {
                                    name: event.target.value,
                                  })
                                }
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label htmlFor={`section-color-${section.id}`}>
                                {t("sectionColor")}
                              </Label>
                              <input
                                id={`section-color-${section.id}`}
                                type="color"
                                value={section.color}
                                onChange={(event) =>
                                  updateSection(section.id, {
                                    color: safeColor(event.target.value),
                                  })
                                }
                                className="h-11 w-full cursor-pointer rounded-md border border-input bg-card p-1"
                              />
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`section-order-${section.id}`}>
                              #{index + 1}
                            </Label>
                            <Input
                              id={`section-order-${section.id}`}
                              type="number"
                              min={0}
                              max={100}
                              value={section.sortOrder}
                              onChange={(event) =>
                                updateSection(section.id, {
                                  sortOrder: safeInt(
                                    event.target.value,
                                    0,
                                    100,
                                    section.sortOrder,
                                  ),
                                })
                              }
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </AccordionCard>

                <AccordionCard
                  panel="table"
                  title={selectedTable ? selectedTable.label : t("selectTable")}
                  open={openPanel === "table"}
                  onToggle={() => togglePanel("table")}
                >
                  <div className="space-y-3">
                    {!selectedTable ? (
                      <p className="text-sm text-muted-foreground">
                        {t("selectTable")}
                      </p>
                    ) : (
                      <>
                        <div className="space-y-1.5">
                          <Label htmlFor={`table-label-${selectedTable.id}`}>
                            {t("tableLabel")}
                          </Label>
                          <Input
                            id={`table-label-${selectedTable.id}`}
                            value={selectedTable.label}
                            maxLength={80}
                            required
                            onChange={(event) =>
                              updateTable(selectedTable.id, {
                                label: event.target.value,
                              })
                            }
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={STATUS_VARIANTS[selectedTable.status]}>
                            {statusT(selectedTable.status)}
                          </Badge>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label htmlFor={`table-x-${selectedTable.id}`}>
                              {t("x")}
                            </Label>
                            <Input
                              id={`table-x-${selectedTable.id}`}
                              type="number"
                              step={plan.gridSize}
                              value={safeNumber(selectedTable.x, 0)}
                              onChange={(event) =>
                                updateTable(selectedTable.id, {
                                  x: safeInt(
                                    event.target.value,
                                    0,
                                    plan.width,
                                    selectedTable.x,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`table-y-${selectedTable.id}`}>
                              {t("y")}
                            </Label>
                            <Input
                              id={`table-y-${selectedTable.id}`}
                              type="number"
                              step={plan.gridSize}
                              value={safeNumber(selectedTable.y, 0)}
                              onChange={(event) =>
                                updateTable(selectedTable.id, {
                                  y: safeInt(
                                    event.target.value,
                                    0,
                                    plan.height,
                                    selectedTable.y,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`table-width-${selectedTable.id}`}>
                              {t("width")}
                            </Label>
                            <Input
                              id={`table-width-${selectedTable.id}`}
                              type="number"
                              min={plan.gridSize}
                              max={plan.width}
                              value={safeNumber(selectedTable.width, DEFAULT_GRID)}
                              onChange={(event) =>
                                updateTable(selectedTable.id, {
                                  width: safeInt(
                                    event.target.value,
                                    plan.gridSize,
                                    plan.width,
                                    selectedTable.width,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`table-height-${selectedTable.id}`}>
                              {t("height")}
                            </Label>
                            <Input
                              id={`table-height-${selectedTable.id}`}
                              type="number"
                              min={plan.gridSize}
                              max={plan.height}
                              value={safeNumber(selectedTable.height, DEFAULT_GRID)}
                              onChange={(event) =>
                                updateTable(selectedTable.id, {
                                  height: safeInt(
                                    event.target.value,
                                    plan.gridSize,
                                    plan.height,
                                    selectedTable.height,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`table-rotation-${selectedTable.id}`}>
                              {t("rotation")}
                            </Label>
                            <Input
                              id={`table-rotation-${selectedTable.id}`}
                              type="number"
                              min={0}
                              max={345}
                              step={15}
                              value={safeNumber(selectedTable.rotation, 0)}
                              onChange={(event) =>
                                updateTable(selectedTable.id, {
                                  rotation: safeInt(
                                    event.target.value,
                                    0,
                                    345,
                                    selectedTable.rotation,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`table-seats-${selectedTable.id}`}>
                              {t("seats")}
                            </Label>
                            <Input
                              id={`table-seats-${selectedTable.id}`}
                              type="number"
                              min={1}
                              max={200}
                              value={safeInt(selectedTable.seats, 1, 200, 2)}
                              onChange={(event) =>
                                updateTable(selectedTable.id, {
                                  seats: safeInt(
                                    event.target.value,
                                    1,
                                    200,
                                    selectedTable.seats,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`table-shape-${selectedTable.id}`}>
                              {t("shape")}
                            </Label>
                            <select
                              id={`table-shape-${selectedTable.id}`}
                              value={selectedTable.shape}
                              onChange={(event) =>
                                updateTable(selectedTable.id, {
                                  shape:
                                    event.target.value === "rectangle"
                                      ? "rectangle"
                                      : "round",
                                })
                              }
                              className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
                            >
                              {TABLE_SHAPES.map((shape) => (
                                <option key={shape} value={shape}>
                                  {t(shape)}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-1.5 sm:col-span-2">
                            <Label htmlFor={`table-section-${selectedTable.id}`}>
                              {t("sections")}
                            </Label>
                            <select
                              id={`table-section-${selectedTable.id}`}
                              value={
                                selectedSectionIndex === undefined
                                  ? ""
                                  : String(selectedSectionIndex)
                              }
                              onChange={(event) => {
                                const index =
                                  event.target.value === ""
                                    ? null
                                    : Number(event.target.value);
                                updateTable(selectedTable.id, {
                                  section_id:
                                    index === null
                                      ? null
                                      : sections[index]?.id ?? null,
                                });
                              }}
                              className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
                            >
                              <option value="">—</option>
                              {sections.map((section, index) => (
                                <option key={section.id} value={index}>
                                  {section.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label
                              htmlFor={`table-active-${selectedTable.id}`}
                              className="flex items-center gap-2 text-sm font-medium"
                            >
                              <input
                                id={`table-active-${selectedTable.id}`}
                                type="checkbox"
                                checked={isTableActive(selectedTable)}
                                onChange={(event) => {
                                  const isActive = event.target.checked;
                                  updateTable(selectedTable.id, {
                                    is_active: isActive,
                                    ...(isActive &&
                                    selectedTable.status === "inactive"
                                      ? { status: "available" as const }
                                      : {}),
                                  });
                                }}
                                className="size-4"
                              />
                              Active
                            </label>
                          </div>
                        </div>
                        <a
                          href={buildTableQrUrl(
                            appUrl,
                            restaurantSlug,
                            selectedTable.qr_token,
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="block break-all text-xs font-semibold text-primary hover:underline"
                        >
                          {tablesT("qrLink")}
                        </a>
                        <div className="border-t border-border pt-3">
                          <input
                            type="hidden"
                            name="id"
                            value={selectedTable.id}
                          />
                          <Button
                            type="submit"
                            formAction={archiveFloorTableAction}
                            formNoValidate
                            size="sm"
                            variant="danger"
                            className="w-full"
                          >
                            <Trash className="size-4" />
                            {t("remove")}
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                </AccordionCard>

                <input
                  type="hidden"
                  name="plan"
                  value={JSON.stringify(plan)}
                />
                <input
                  type="hidden"
                  name="sections"
                  value={JSON.stringify(
                    sections.map(({ name, color, sortOrder }) => ({
                      name,
                      color,
                      sortOrder,
                    })),
                  )}
                />
                <input
                  type="hidden"
                  name="tables"
                  value={JSON.stringify(tablesPayload)}
                />
                <Button type="submit" disabled={savePending} className="w-full">
                  {savePending ? common("saving") : t("savePlan")}
                </Button>
              </form>

              <AccordionCard
                panel="addTable"
                title={t("addTable")}
                open={openPanel === "addTable"}
                onToggle={() => togglePanel("addTable")}
              >
                <form action={createAction} className="space-y-3">
                  <FormFeedback
                    state={createState}
                    successMessage={tablesT("saved")}
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="new-floor-table-label">
                        {t("tableLabel")}
                      </Label>
                      <Input
                        id="new-floor-table-label"
                        name="label"
                        maxLength={80}
                        required
                        placeholder="T4"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="new-floor-table-seats">
                        {t("seats")}
                      </Label>
                      <Input
                        id="new-floor-table-seats"
                        name="seats"
                        type="number"
                        min={1}
                        max={200}
                        defaultValue={2}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="new-floor-table-shape">
                        {t("shape")}
                      </Label>
                      <select
                        id="new-floor-table-shape"
                        name="shape"
                        defaultValue="round"
                        className="flex h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
                      >
                        {TABLE_SHAPES.map((shape) => (
                          <option key={shape} value={shape}>
                            {t(shape)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <Button type="submit" disabled={createPending} className="w-full">
                    {createPending ? common("saving") : t("addTable")}
                  </Button>
                </form>
              </AccordionCard>

            </>
          )}
        </aside>
      </div>
    </div>
  );
}
