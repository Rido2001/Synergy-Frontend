import { scoreBand } from "@/lib/risk-issue";

/** Circular risk-score gauge (likelihood x impact, 1-25). Ported from the design prototype. */
export function ScoreRing({ score, max = 25 }: { score: number; max?: number }) {
  const band = scoreBand(score);
  const color = band.tone === "red" ? "var(--red)" : band.tone === "amber" ? "var(--amber)" : "var(--green)";
  const r = 34;
  const c = 2 * Math.PI * r;
  const frac = Math.min(1, max > 0 ? score / max : 0);
  return (
    <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden>
      <circle cx="46" cy="46" r={r} fill="none" stroke="var(--border)" strokeWidth="10" />
      <circle
        cx="46"
        cy="46"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${c * frac} ${c}`}
        transform="rotate(-90 46 46)"
      />
      <text x="46" y="52" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--text-1)">
        {score}
      </text>
    </svg>
  );
}
