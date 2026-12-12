import { cn } from "@/lib/utils";

export type AvatarSize = "sm" | "md" | "lg" | "xl";

const SIZE_PX: Record<AvatarSize, number> = { sm: 22, md: 26, lg: 32, xl: 40 };
const SIZE_FONT: Record<AvatarSize, number> = { sm: 10.5, md: 11, lg: 12, xl: 14 };

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function hueOf(initials: string): number {
  const a = initials.charCodeAt(0) || 0;
  const b = initials.charCodeAt(1) || a;
  return (a * 31 + b) % 360;
}

export interface AvatarProps {
  name: string;
  size?: AvatarSize;
  className?: string;
}

/** Initials avatar with a deterministic hue per name, matching the design's `.avatar`. */
export function Avatar({ name, size = "sm", className }: AvatarProps) {
  const initials = initialsOf(name);
  const hue = hueOf(initials);
  return (
    <span
      title={name}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full border border-border font-semibold shadow-[inset_0_0_0_1px_rgba(0,0,0,0.04)]",
        className,
      )}
      style={{
        width: SIZE_PX[size],
        height: SIZE_PX[size],
        fontSize: SIZE_FONT[size],
        background: `oklch(0.94 0.04 ${hue})`,
        color: `oklch(0.42 0.13 ${hue})`,
      }}
    >
      {initials}
    </span>
  );
}

export interface AvatarStackProps {
  names: string[];
  size?: AvatarSize;
  max?: number;
  className?: string;
}

/** Overlapping avatar stack with a "+N" overflow badge, matching `.avatar-stack`. */
export function AvatarStack({ names, size = "sm", max = 4, className }: AvatarStackProps) {
  const shown = names.slice(0, max);
  const extra = names.length - max;
  return (
    <span className={cn("inline-flex items-center", className)}>
      {shown.map((name, i) => (
        <span key={`${name}-${i}`} className={i > 0 ? "-ml-1.5" : undefined}>
          <Avatar name={name} size={size} />
        </span>
      ))}
      {extra > 0 && (
        <span
          className="-ml-1.5 inline-grid shrink-0 place-items-center rounded-full border border-border bg-bg-muted font-semibold text-text-3"
          style={{ width: SIZE_PX[size], height: SIZE_PX[size], fontSize: SIZE_FONT[size] }}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}
