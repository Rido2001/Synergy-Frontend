import type { ReactNode } from "react";

export interface RagDonutProps {
  g: number;
  a: number;
  r: number;
  /** Diameter in px (viewBox stays 100×100). */
  size?: number;
  /** Small caption under the center total (e.g. "PROJECTS"). */
  caption?: ReactNode;
}

/**
 * RAG (red/amber/green) donut, generalized from the `DonutRAG` pattern in
 * `routes/exec.tsx`. Pure inline SVG using the `--green/--amber/--red` tokens —
 * there is no chart library in this project.
 */
export function RagDonut({ g, a, r, size = 120, caption = "PROJECTS" }: RagDonutProps) {
  const total = g + a + r;
  const C = 2 * Math.PI * 36;
  const segs = [
    { color: "var(--green)", v: g },
    { color: "var(--amber)", v: a },
    { color: "var(--red)", v: r },
  ];
  let offset = 0;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`RAG distribution: ${g} green, ${a} amber, ${r} red`}>
      <circle cx="50" cy="50" r="36" fill="none" stroke="var(--bg-muted)" strokeWidth="14" />
      {total > 0 &&
        segs.map((s, i) => {
          if (!s.v) return null;
          const len = (s.v / total) * C;
          const el = (
            <circle
              key={i}
              cx="50"
              cy="50"
              r="36"
              fill="none"
              stroke={s.color}
              strokeWidth="14"
              strokeDasharray={`${len} ${C - len}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 50 50)"
            />
          );
          offset += len;
          return el;
        })}
      <text x="50" y="48" textAnchor="middle" fontSize="18" fontWeight="600" fill="var(--text)">
        {total}
      </text>
      {caption != null && (
        <text x="50" y="62" textAnchor="middle" fontSize="9" fill="var(--text-3)">
          {caption}
        </text>
      )}
    </svg>
  );
}
