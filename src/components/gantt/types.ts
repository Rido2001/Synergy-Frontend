import type { ReactNode } from "react";

/** Generic, domain-agnostic data model for the timeline chart.
 *  The data layer carries NO colour information — the chart derives every colour
 *  from row depth and status, or from the `colorFor` prop supplied by the page. */

export type BarVariant = "solid" | "soft" | "rail";

export type GanttBar = {
  id?: string;
  /** ISO date (YYYY-MM-DD), inclusive. */
  start: string;
  /** ISO date (YYYY-MM-DD), inclusive. */
  end: string;
  label?: string;
  /** Small text pinned to the right of the bar when there is room. */
  meta?: string;
  /** Visual treatment. Defaults to the row depth's treatment. */
  variant?: BarVariant;
  /** Legacy shorthand: sets both text and (tinted) background when no explicit colours are supplied. */
  color?: string;
  /** Explicit bar background colour (hex), e.g. "#2563eb". Takes precedence over `color`. */
  backgroundColor?: string;
  /** Explicit text / icon colour (hex), e.g. "#ffffff". Takes precedence over `color`. */
  textColor?: string;
  /** 0-100 progress track drawn inside solid bars. */
  progress?: number;
  /** Task type — drives the kind-based colour palette (summary/task/milestone). */
  kind?: "summary" | "milestone" | "task";
  /** Planned dates (ISO). Drawn as a thin bar under the main bar, with the schedule variance. */
  baseline?: { start: string; end: string };
  title?: string;
};

export type GanttBadge = {
  /** Status text, e.g. "In progress". Drives the pill colour via the status map. */
  text: string;
};

/** What a row represents. Drives row height, typography and bar colour. */
export type GanttRowKind = "summary" | "task" | "milestone" | "resource";

/** One flat row. Hierarchy comes from `parentId`, so any API list maps directly. */
export type GanttRow = {
  id: string;
  parentId?: string | null;
  /** Row type. Falls back to the `isSummaryTask` / `isMilestones` flags. */
  kind?: GanttRowKind;
  label: string;
  /** Right-aligned secondary text in the label column. */
  meta?: string;
  /** Status pill shown in the label column. */
  badge?: GanttBadge;
  /** Short chip (initials, code) shown before the label. */
  chip?: string;
  /** Bars on the timeline. Omit to derive a span from descendants. */
  bars?: GanttBar[];
  /** Extra text included in search matching. */
  searchText?: string;
  /** Overrides the computed sort value for this row (any non-default sort). */
  sortValue?: string | number;
  /** Open on first render (defaults to true for top-level rows). */
  defaultOpen?: boolean;
  /** Marks the row as a summary/parent task — drives kind-based colouring. */
  isSummaryTask?: boolean;
  /** Marks the row as a milestone — drives kind-based colouring. */
  isMilestones?: boolean;
  /** Page-specific fields read by `columns` and `renderTooltip`; the chart never reads it. */
  data?: Record<string, unknown>;
};

/** An extra column in the left grid, after the name. */
export type GanttColumn = {
  id: string;
  header: string;
  /** Width in px. */
  width: number;
  align?: "left" | "right" | "center";
  render: (row: GanttRow, depth: number) => ReactNode;
};

/** Presentation-only: legend entries are configured by the page, not the API. */
export type GanttLegendItem = {
  label: string;
  colorToken?: string;
  variant?: BarVariant;
  /** Draw the swatch as a milestone diamond instead of a bar chip. */
  shape?: "diamond";
};

/** Standard scheduling relationship between two rows. */
export type GanttDependencyType = "FS" | "FF" | "SS" | "SF";

export type GanttDependency = {
  id?: string;
  /** Row where the dependency starts. */
  fromRowId: string;
  /** Row the arrow points to. */
  toRowId: string;
  /** Finish-to-Start, Finish-to-Finish, Start-to-Start, or Start-to-Finish. */
  type: GanttDependencyType;
};
