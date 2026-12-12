import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { VIBRANT_SOFT_CLASS, type VibrantColor } from "@/lib/vibrant-colors";

export interface TileProps {
  color?: VibrantColor;
  icon: LucideIcon;
  size?: number;
  className?: string;
}

/** Colored icon tile, matching the design's `.tile.cv-{color}`. */
export function Tile({ color = "slate", icon: Icon, size = 36, className }: TileProps) {
  return (
    <span
      className={cn("inline-grid shrink-0 place-items-center", VIBRANT_SOFT_CLASS[color], className)}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.27) }}
    >
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.75} />
    </span>
  );
}
