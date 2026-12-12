// Chart kit for the Executive Director dashboards. Recharts styling follows
// components/project/BudgetCharts.tsx; every chart takes an optional click handler so each
// bar / point / row can drill down to more detail.
import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { AXIS, tooltipStyle } from "@/components/project/BudgetCharts";
import type { ExecDepartmentRow, Rag } from "@/lib/data-api";
import { fmtMoney } from "@/lib/utils";
import { EXEC_THRESHOLDS, RAG_SOFT_VAR, RAG_VAR, RagCell, fmtPct, monthLabel } from "./_exec-lib";
import { rowLink } from "@/lib/row-link";

type Fmt = (v: number) => string;

// ---- Combo (bars + lines) -------------------------------------------------------

export interface Series {
  key: string;
  label: string;
  color: string;
  /** Bars only: series with the same stackId stack. */
  stackId?: string;
  /** Lines only: plot against the right-hand axis. */
  right?: boolean;
  dashed?: boolean;
}

/** Bars + lines over a category axis (months by default). `onIndexClick` receives the clicked
 *  datum's index, so the caller can map it back to its own row. */
export function ComboChart<T extends object>({
  data,
  xKey = "month",
  bars = [],
  lines = [],
  yFormat = fmtMoney,
  rightFormat = (v: number) => `${Math.round(v)}%`,
  band,
  height = 280,
  onIndexClick,
}: {
  data: T[];
  xKey?: string;
  bars?: Series[];
  lines?: Series[];
  yFormat?: Fmt;
  rightFormat?: Fmt;
  /** Shaded target band on the axis the lines/bars use (left unless `right`). */
  band?: { from: number; to: number; right?: boolean };
  height?: number;
  onIndexClick?: (index: number) => void;
}) {
  const hasRight = lines.some((l) => l.right);
  return (
    <div style={{ width: "100%", height }} className={onIndexClick ? "cursor-pointer" : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 6, right: hasRight ? 0 : 8, left: -10, bottom: 0 }}
          onClick={(state) => {
            const i = Number(state?.activeIndex);
            if (onIndexClick && Number.isInteger(i) && i >= 0) onIndexClick(i);
          }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey={xKey}
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            tickFormatter={xKey === "month" ? monthLabel : undefined}
            minTickGap={8}
          />
          <YAxis yAxisId="left" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={yFormat} width={56} />
          {hasRight && (
            <YAxis yAxisId="right" orientation="right" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={rightFormat} width={44} />
          )}
          {band && (
            <ReferenceArea
              yAxisId={band.right ? "right" : "left"}
              y1={band.from}
              y2={band.to}
              fill="var(--green)"
              fillOpacity={0.07}
              stroke="none"
            />
          )}
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: "var(--bg-hover)" }}
            labelFormatter={(l) => (xKey === "month" ? monthLabel(String(l)) : String(l))}
            formatter={(v, name) => {
              const s = [...bars, ...lines].find((x) => x.label === name);
              return [s?.right ? rightFormat(Number(v)) : yFormat(Number(v)), name];
            }}
          />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 10 }} iconSize={8} />
          {bars.map((b) => (
            <Bar
              key={b.key}
              yAxisId="left"
              dataKey={b.key}
              name={b.label}
              fill={b.color}
              stackId={b.stackId}
              radius={b.stackId ? 0 : [3, 3, 0, 0]}
              maxBarSize={28}
            />
          ))}
          {lines.map((l) => (
            <Line
              key={l.key}
              yAxisId={l.right ? "right" : "left"}
              dataKey={l.key}
              name={l.label}
              stroke={l.color}
              strokeWidth={2}
              strokeDasharray={l.dashed ? "5 4" : undefined}
              // A one-month period has a single point: no line to draw, so show the dot
              dot={data.length === 1 ? { r: 3, fill: l.color } : false}
              activeDot={{ r: 4 }}
              connectNulls
            />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---- Horizontal bars (one per department / customer) ---------------------------

export interface HBarDatum {
  id: string;
  name: string;
  value: number;
  rag?: Rag | null;
}

/** Single-line axis label, ellipsised to fit `width` (full text on hover) — keeps long category
 *  names from wrapping into each other. Pass as an axis `tick`. */
export function TruncatedTick({ x, y, payload, width = 150 }: { x?: number; y?: number; payload?: { value?: unknown }; width?: number }) {
  const text = String(payload?.value ?? "");
  const max = Math.max(4, Math.floor(width / 6.4));
  const shown = text.length > max ? `${text.slice(0, max - 1)}…` : text;
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fontSize={11} fill="var(--text-2)">
      <title>{text}</title>
      {shown}
    </text>
  );
}

const HBAR_ROW = 36;

/** Ranked horizontal bars, RAG-coloured, with an optional shaded target band. One line per label
 *  (long names are ellipsised) and a fixed row height so bars never crowd each other. */
export function HBarChart({
  data,
  format = fmtMoney,
  band,
  onClick,
  color = "var(--accent)",
  labelWidth = 150,
}: {
  data: HBarDatum[];
  format?: Fmt;
  band?: [number, number];
  onClick?: (d: HBarDatum) => void;
  color?: string;
  labelWidth?: number;
}) {
  if (!data.length) return <div className="py-8 text-center text-xs text-text-3">No data.</div>;
  return (
    <div style={{ width: "100%", height: data.length * HBAR_ROW + 40 }} className={onClick ? "cursor-pointer" : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          barCategoryGap={10}
          margin={{ top: 8, right: 64, left: 8, bottom: 4 }}
          onClick={(state) => {
            const i = Number(state?.activeIndex);
            if (onClick && Number.isInteger(i) && data[i]) onClick(data[i]);
          }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
          <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={format} />
          <ReferenceLine x={0} stroke="var(--border-strong)" />
          <YAxis
            type="category"
            dataKey="name"
            tick={<TruncatedTick width={labelWidth} />}
            tickLine={false}
            axisLine={false}
            width={labelWidth + 8}
            interval={0}
          />
          {band && <ReferenceArea x1={band[0]} x2={band[1]} fill="var(--green)" fillOpacity={0.08} stroke="none" />}
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--bg-hover)" }} formatter={(v) => format(Number(v))} />
          <Bar dataKey="value" name="Value" radius={[0, 3, 3, 0]} maxBarSize={18} label={{ position: "right", fontSize: 11, fill: "var(--text-2)", formatter: (v: unknown) => format(Number(v)) }}>
            {data.map((d) => (
              <Cell key={d.id || d.name} fill={d.rag ? RAG_VAR[d.rag] : color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---- Bullet bars (actual vs plan) ----------------------------------------------

export interface BulletDatum {
  id: string;
  label: string;
  actual: number;
  plan: number;
  rag?: Rag | null;
  varPct?: number | null;
}

/** Bullet rows: actual bar (RAG-coloured) against a plan tick, with the amber tolerance zone
 *  (plan −15% → −5%) shaded behind it. */
export function BulletList({ rows, onClick, format = fmtMoney }: { rows: BulletDatum[]; onClick?: (d: BulletDatum) => void; format?: Fmt }) {
  if (!rows.length) return <div className="py-8 text-center text-xs text-text-3">No plan or revenue in this period.</div>;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.actual, r.plan))) * 1.08;
  const pctOf = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r) => (
        <button
          key={r.id || r.label}
          type="button"
          onClick={onClick ? () => onClick(r) : undefined}
          disabled={!onClick}
          className="group flex flex-col gap-1 rounded-sm text-left disabled:cursor-default"
        >
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate font-medium text-text-1 group-enabled:group-hover:underline">{r.label}</span>
            <span className="shrink-0 tabular-nums text-text-3">
              <span className="font-semibold text-text-1">{format(r.actual)}</span> / {format(r.plan)}
              {r.varPct != null && (
                <span className="ml-1.5 font-medium" style={{ color: r.rag ? RAG_VAR[r.rag] : undefined }}>
                  {r.varPct >= 0 ? "+" : ""}
                  {r.varPct.toFixed(1)}%
                </span>
              )}
            </span>
          </div>
          <div className="relative h-3.5 w-full overflow-hidden rounded-[3px] bg-bg-muted">
            {r.plan > 0 && (
              <span
                className="absolute inset-y-0"
                style={{ left: pctOf(r.plan * 0.85), width: `calc(${pctOf(r.plan)} - ${pctOf(r.plan * 0.85)})`, background: "var(--amber-soft)" }}
              />
            )}
            <span
              className="absolute inset-y-[3px] left-0 rounded-[2px] transition-[width] duration-500"
              style={{ width: pctOf(r.actual), background: r.rag ? RAG_VAR[r.rag] : "var(--accent)" }}
            />
            {r.plan > 0 && <span className="absolute inset-y-0 w-[2px] bg-text-1" style={{ left: pctOf(r.plan) }} title={`Plan ${format(r.plan)}`} />}
          </div>
        </button>
      ))}
    </div>
  );
}

// ---- Treemap (two-level rollup) -------------------------------------------------

export interface TreemapGroup {
  id: string;
  name: string;
  children: { id: string; name: string; value: number; rag?: Rag | null }[];
}

interface TileProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  depth?: number;
  name?: string;
  value?: number;
  rag?: Rag | null;
  groupName?: string;
}

/** Ellipsise `text` to roughly `width` px at 11px type. */
function fitText(text: string, width: number): string {
  const max = Math.floor(width / 6.6);
  return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text;
}

/** Child tile (depth 2): RAG tint, group caption on top, name + value at the bottom. Group
 *  (depth 1) nodes are fully covered by their children, so they draw nothing. */
function TreemapTile({ x = 0, y = 0, width = 0, height = 0, depth, name, value, rag, groupName }: TileProps) {
  if (depth !== 2) return null;
  const fits = width > 64 && height > 40;
  return (
    <g>
      <rect
        x={x + 2}
        y={y + 2}
        width={Math.max(0, width - 4)}
        height={Math.max(0, height - 4)}
        rx={4}
        fill={rag ? RAG_SOFT_VAR[rag] : "var(--bg-muted)"}
        stroke={rag ? RAG_VAR[rag] : "var(--border-strong)"}
        strokeOpacity={0.5}
      />
      {fits && height > 64 && (
        <text x={x + 9} y={y + 18} fontSize={10} fontWeight={600} letterSpacing={0.4} fill="var(--text-3)" style={{ pointerEvents: "none", textTransform: "uppercase" }}>
          {fitText(groupName ?? "", width - 18)}
        </text>
      )}
      {fits && (
        <>
          <text x={x + 9} y={y + height - 24} fontSize={11} fill="var(--text-1)" style={{ pointerEvents: "none" }}>
            {fitText(String(name ?? ""), width - 18)}
          </text>
          <text x={x + 9} y={y + height - 10} fontSize={11} fontWeight={600} fill={rag ? RAG_VAR[rag] : "var(--text-2)"} style={{ pointerEvents: "none" }}>
            {fmtMoney(value ?? 0)}
          </text>
        </>
      )}
    </g>
  );
}

/** Two-level treemap: tile area = value (non-positive values are left out), tint = RAG.
 *  `onSelect` receives the clicked tile's group id and child id. */
export function RollupTreemap({ groups, onSelect, height = 320 }: { groups: TreemapGroup[]; onSelect?: (groupId: string, childId: string) => void; height?: number }) {
  const data = groups
    .map((g) => ({
      name: g.name,
      id: g.id,
      children: g.children.filter((c) => c.value > 0).map((c) => ({ name: c.name, id: c.id, groupId: g.id, groupName: g.name, size: c.value, value: c.value, rag: c.rag ?? null })),
    }))
    .filter((g) => g.children.length);
  if (!data.length) return <div className="py-8 text-center text-xs text-text-3">No revenue to map in this period.</div>;
  return (
    <div style={{ width: "100%", height }} className={onSelect ? "cursor-pointer" : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        <Treemap
          data={data}
          dataKey="size"
          isAnimationActive={false}
          content={<TreemapTile />}
          onClick={(node) => {
            const n = node as { groupId?: string; id?: string };
            if (onSelect && n?.groupId) onSelect(n.groupId, n.id ?? "");
          }}
        >
          <Tooltip contentStyle={tooltipStyle} formatter={(v) => fmtMoney(Number(v))} />
        </Treemap>
      </ResponsiveContainer>
    </div>
  );
}

// ---- Waterfall ------------------------------------------------------------------

export interface WaterfallStep {
  label: string;
  value: number;
  /** "total" bars start at zero; "delta" bars float from the running total. */
  kind: "total" | "delta";
}

/** Revenue → COGS → GP → Opex → Net bridge. */
export function WaterfallChart({ steps, height = 260 }: { steps: WaterfallStep[]; height?: number }) {
  let running = 0;
  const data = steps.map((s) => {
    if (s.kind === "total") {
      running = s.value;
      return { label: s.label, base: Math.min(0, s.value), bar: Math.abs(s.value), value: s.value, color: s.value >= 0 ? "var(--accent)" : "var(--red)" };
    }
    const start = running;
    running += s.value;
    return { label: s.label, base: Math.min(start, running), bar: Math.abs(s.value), value: s.value, color: s.value >= 0 ? "var(--green)" : "var(--red)" };
  });
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 18, right: 8, left: -10, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={0} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={fmtMoney} width={56} />
          <ReferenceLine y={0} stroke="var(--border-strong)" />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: "var(--bg-hover)" }}
            formatter={(_v, _n, item) => [fmtMoney((item?.payload as { value: number }).value), "Amount"]}
          />
          <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
          <Bar dataKey="bar" stackId="w" radius={[3, 3, 0, 0]} maxBarSize={48}>
            {data.map((d) => (
              <Cell key={d.label} fill={d.color} />
            ))}
            <LabelList dataKey="value" position="top" fontSize={11} fill="var(--text-2)" formatter={(v: unknown) => fmtMoney(Number(v))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---- Department scatter --------------------------------------------------------

/** Departments plotted utilisation % × GP %, bubble size = revenue, colour = overall RAG. */
export function UtilGpScatter({ rows, onClick, height = 300 }: { rows: ExecDepartmentRow[]; onClick?: (id: string) => void; height?: number }) {
  const data = rows
    .filter((r) => r.utilisationPct != null && r.gpPct != null)
    .map((r) => ({ id: r.id, name: r.name, x: r.utilisationPct as number, y: r.gpPct as number, z: Math.max(1, r.revenue), rag: r.overallRag }));
  if (!data.length) return <div className="py-8 text-center text-xs text-text-3">Needs both utilisation and revenue to plot.</div>;
  return (
    <div style={{ width: "100%", height }} className={onClick ? "cursor-pointer" : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 10, right: 16, left: -10, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis type="number" dataKey="x" name="Utilisation" unit="%" tick={AXIS} tickLine={false} axisLine={false} domain={[0, "auto"]} />
          <YAxis type="number" dataKey="y" name="GP" unit="%" tick={AXIS} tickLine={false} axisLine={false} width={48} />
          <ZAxis type="number" dataKey="z" range={[60, 600]} name="Revenue" />
          <ReferenceArea x1={EXEC_THRESHOLDS.utilisation.low} x2={EXEC_THRESHOLDS.utilisation.high} fill="var(--green)" fillOpacity={0.06} stroke="none" />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ strokeDasharray: "3 3" }}
            // The axes' unit="%" is appended by Recharts, so percentages are formatted without it
            formatter={(v, name) => [name === "Revenue" ? fmtMoney(Number(v)) : Number(v).toFixed(1), name]}
            labelFormatter={() => ""}
          />
          <Scatter
            data={data}
            onClick={(point) => {
              const id = (point as { payload?: { id?: string } })?.payload?.id;
              if (onClick && id != null) onClick(id);
            }}
          >
            {data.map((d) => (
              <Cell key={d.id || d.name} fill={d.rag ? RAG_VAR[d.rag] : "var(--accent)"} fillOpacity={0.7} stroke={d.rag ? RAG_VAR[d.rag] : "var(--accent)"} />
            ))}
          </Scatter>
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---- RAG matrix ----------------------------------------------------------------

export type MatrixDimension = "revenue" | "gp" | "budget" | "utilisation" | "compliance" | "onTime";

const MATRIX_COLUMNS: { id: MatrixDimension; label: string; rag: (d: ExecDepartmentRow) => Rag | null; value: (d: ExecDepartmentRow) => ReactNode; title?: (d: ExecDepartmentRow) => string }[] = [
  {
    id: "revenue",
    label: "Revenue vs plan",
    rag: (d) => d.revenueRag,
    value: (d) => (d.revenueVarPct == null ? "—" : `${d.revenueVarPct >= 0 ? "+" : ""}${d.revenueVarPct.toFixed(1)}%`),
  },
  { id: "gp", label: "GP %", rag: () => null, value: (d) => fmtPct(d.gpPct, 1) },
  { id: "budget", label: "Budget used", rag: (d) => d.budgetRag, value: (d) => fmtPct(d.consumedPct) },
  { id: "utilisation", label: "Utilisation", rag: (d) => d.utilisationRag, value: (d) => fmtPct(d.utilisationPct) },
  { id: "compliance", label: "Timesheets", rag: (d) => d.complianceRag, value: (d) => fmtPct(d.compliancePct) },
  {
    id: "onTime",
    label: "On-time",
    rag: () => null,
    value: (d) => fmtPct(d.onTimePct),
    title: (d) => `${d.completedThisYear ?? 0} project${d.completedThisYear === 1 ? "" : "s"} completed this year`,
  },
];

/** Departments × dimensions heat grid. Row click → department detail; cell click → the page for
 *  that dimension, filtered to the department. `showOnTime` adds on-time delivery of the projects
 *  completed this year (only GET_EXEC_DEPARTMENTS returns it). */
export function RagMatrix({
  rows,
  onRowClick,
  onCellClick,
  showOnTime = false,
}: {
  rows: ExecDepartmentRow[];
  onRowClick: (d: ExecDepartmentRow) => void;
  onCellClick: (d: ExecDepartmentRow, dim: MatrixDimension) => void;
  showOnTime?: boolean;
}) {
  if (!rows.length) return <div className="py-8 text-center text-xs text-text-3">No departments in this selection.</div>;
  const columns = showOnTime ? MATRIX_COLUMNS : MATRIX_COLUMNS.filter((c) => c.id !== "onTime");
  return (
    <table className="table wrap">
      <thead>
        <tr>
          <th>Department</th>
          <th className="num">Revenue</th>
          {columns.map((c) => (
            <th key={c.id} className="text-center">
              {c.label}
            </th>
          ))}
          <th className="text-center">Overall</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((d) => (
          <tr key={d.id || d.name} {...rowLink(() => onRowClick(d), `Open ${d.name}`)}>
            <td style={{ minWidth: 160 }}>
              <div className="strong">{d.name}</div>
              <div className="muted text-xs">
                {d.projectCount} project{d.projectCount === 1 ? "" : "s"} · {d.headcount} people
              </div>
            </td>
            <td className="num mono-tnum">{fmtMoney(d.revenue)}</td>
            {columns.map((c) => (
              <td key={c.id} className="text-center">
                <button
                  type="button"
                  className="rounded-[5px] transition-transform hover:scale-105"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCellClick(d, c.id);
                  }}
                >
                  <RagCell rag={c.rag(d)} title={c.title?.(d)}>
                    {c.value(d)}
                  </RagCell>
                </button>
              </td>
            ))}
            <td className="text-center">
              <RagCell rag={d.overallRag}>{d.overallRag ?? "—"}</RagCell>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
