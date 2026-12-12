/**
 * The "vibrant v2" color system from the Versos-PPM design — 14 hues, each
 * with a soft (tint) variant, registered as Tailwind utilities in styles.css
 * (--color-c-{name} / --color-c-{name}-soft). Shared across Tile, ColorChip,
 * and Card's colored-rail variant so the color list lives in one place.
 */
export type VibrantColor =
  | "indigo" | "blue" | "sky" | "cyan" | "teal" | "emerald" | "lime"
  | "amber" | "orange" | "rose" | "pink" | "fuchsia" | "violet" | "slate";

export const VIBRANT_COLORS: VibrantColor[] = [
  "indigo", "blue", "sky", "cyan", "teal", "emerald", "lime",
  "amber", "orange", "rose", "pink", "fuchsia", "violet", "slate",
];

/** `bg-c-{color}-soft text-c-{color}` — used by Tile and ColorChip. */
export const VIBRANT_SOFT_CLASS: Record<VibrantColor, string> = {
  indigo: "bg-c-indigo-soft text-c-indigo",
  blue: "bg-c-blue-soft text-c-blue",
  sky: "bg-c-sky-soft text-c-sky",
  cyan: "bg-c-cyan-soft text-c-cyan",
  teal: "bg-c-teal-soft text-c-teal",
  emerald: "bg-c-emerald-soft text-c-emerald",
  lime: "bg-c-lime-soft text-c-lime",
  amber: "bg-c-amber-soft text-c-amber",
  orange: "bg-c-orange-soft text-c-orange",
  rose: "bg-c-rose-soft text-c-rose",
  pink: "bg-c-pink-soft text-c-pink",
  fuchsia: "bg-c-fuchsia-soft text-c-fuchsia",
  violet: "bg-c-violet-soft text-c-violet",
  slate: "bg-c-slate-soft text-c-slate",
};

/** `border-l-c-{color}` — used by Card's rail variant. */
export const VIBRANT_RAIL_CLASS: Record<VibrantColor, string> = {
  indigo: "border-l-c-indigo",
  blue: "border-l-c-blue",
  sky: "border-l-c-sky",
  cyan: "border-l-c-cyan",
  teal: "border-l-c-teal",
  emerald: "border-l-c-emerald",
  lime: "border-l-c-lime",
  amber: "border-l-c-amber",
  orange: "border-l-c-orange",
  rose: "border-l-c-rose",
  pink: "border-l-c-pink",
  fuchsia: "border-l-c-fuchsia",
  violet: "border-l-c-violet",
  slate: "border-l-c-slate",
};
