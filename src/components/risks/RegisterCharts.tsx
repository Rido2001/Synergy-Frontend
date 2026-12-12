import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from "recharts";
import { Card } from "@/components/ui-kit";

const tooltipStyle = {
  background: "var(--surface-elev)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--text-1)",
};

export type DonutDatum = { name: string; value: number; color: string };

/** Compact status/severity donut with a centred total and a legend. Fed real register data. */
export function StatusDonut({ title, subtitle, data }: { title: string; subtitle?: string; data: DonutDatum[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <Card title={title} subtitle={subtitle}>
      <div className="flex items-center gap-4" style={{ flexWrap: "wrap" }}>
        <div style={{ width: 170, height: 170, position: "relative" }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={data} dataKey="value" nameKey="name" innerRadius={52} outerRadius={78} paddingAngle={2} stroke="none">
                {data.map((d) => (
                  <Cell key={d.name} fill={d.color} />
                ))}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} />
            </PieChart>
          </ResponsiveContainer>
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
            <div style={{ textAlign: "center" }}>
              <div className="mono-tnum" style={{ fontSize: 22, fontWeight: 700 }}>{total}</div>
              <div className="muted text-xs">total</div>
            </div>
          </div>
        </div>
        <div style={{ display: "grid", gap: 8, minWidth: 150 }}>
          {data.map((d) => (
            <div key={d.name} className="flex items-center gap-2 text-sm">
              <i style={{ width: 10, height: 10, borderRadius: 3, background: d.color, display: "inline-block" }} />
              <span style={{ flex: 1 }}>{d.name}</span>
              <span className="mono-tnum strong">{d.value}</span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
