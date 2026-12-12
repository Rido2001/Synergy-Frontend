import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Panel } from "@/components/data-display/Panel";
import type { BudgetActivityLine } from "@/lib/data-api";
import { fmtMoney } from "@/lib/utils";

export const AXIS = { fontSize: 11, fill: "var(--text-3)" } as const;

export const tooltipStyle = {
  background: "var(--surface-elev)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--text-1)",
};

/** Exact amount, matching the cost lines table (2 decimals, thousands separators). */
const fmtAmount = (v: unknown) =>
  Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Approved vs actual/committed per activity code. Fed by GET_BUDGET_PER_ACTIVITY_CODE. */
export function ActivityCostChart({ lines }: { lines: BudgetActivityLine[] }) {
  const data = lines.map((l) => ({
    code: l.activityCode?.name || l.activityCode?.id || "—",
    Approved: l.approved,
    Actual: l.actual,
    Committed: l.committed,
  }));

  return (
    <Panel title="Cost by activity code" sub="WBS budget vs GL actual cost (ex-tax) and open purchase orders">
      <div style={{ width: "100%", height: 250 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="code" tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={fmtMoney} />
            <Tooltip contentStyle={tooltipStyle} formatter={fmtAmount} cursor={{ fill: "var(--blue-soft)", opacity: 0.3 }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="Approved" fill="var(--slate)" radius={[3, 3, 0, 0]} barSize={14} />
            <Bar dataKey="Actual" name="Actual (GL, ex-tax)" stackId="s" fill="var(--blue)" barSize={14} />
            <Bar dataKey="Committed" name="Committed (open POs)" stackId="s" fill="var(--amber)" radius={[3, 3, 0, 0]} barSize={14} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}
