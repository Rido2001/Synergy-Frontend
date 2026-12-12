import { initialsFromName } from "@/lib/heatmap";

/** Initials avatar for a resource that isn't in PPMData (same deterministic hue as ui-kit Avatar). */
export function PersonAvatar({ name, size = "" }: { name: string; size?: "" | "md" }) {
  const initials = initialsFromName(name);
  const hue = (initials.charCodeAt(0) * 31 + (initials.charCodeAt(1) || 0)) % 360;
  return (
    <span
      className={`avatar ${size} shrink-0`}
      aria-hidden
      style={{ background: `oklch(0.94 0.04 ${hue})`, color: `oklch(0.42 0.13 ${hue})`, borderColor: "transparent" }}
    >
      {initials}
    </span>
  );
}
