// Shared primitives (ported from the design's components.jsx)
import { Fragment, useEffect } from "react";
import type { CSSProperties, ReactNode } from "react";
import { PPMData, type Person, type Rag } from "@/lib/ppm-data";
import { stat } from "fs";

// ============ Icons (Lucide-ish single-path) ============
const I: Record<string, ReactNode> = {
	home: <path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
	layers: (
		<>
			<path d="M12 3 2 8l10 5 10-5z" />
			<path d="m2 14 10 5 10-5" />
		</>
	),
	folder: <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
	kanban: (
		<>
			<path d="M5 3h14M6 7v13M12 7v9M18 7v6" />
		</>
	),
	gantt: (
		<>
			<path d="M4 6h7M4 12h10M4 18h6" />
		</>
	),
	sprint: <path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3" />,
	users: (
		<>
			<circle cx="9" cy="8" r="3" />
			<path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
			<path d="M17 11a3 3 0 1 0 0-6" />
			<path d="M21 20c0-2.5-1.5-4.6-4-5.5" />
		</>
	),
	clock: (
		<>
			<circle cx="12" cy="12" r="9" />
			<path d="M12 7v5l3 2" />
		</>
	),
	dollar: <path d="M12 2v20M17 7H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H7" />,
	bug: (
		<>
			<path d="M8 6a4 4 0 0 1 8 0" />
			<path d="M9 18h6v-7a3 3 0 0 0-6 0z" />
			<path d="M3 14h6M15 14h6M5 9h4M15 9h4M6 21l3-3M18 21l-3-3" />
		</>
	),
	shield: <path d="M12 2 4 5v7c0 5 3 8 8 10 5-2 8-5 8-10V5z" />,
	swap: (
		<>
			<path d="M7 7h12l-3-3" />
			<path d="M17 17H5l3 3" />
		</>
	),
	chart: (
		<>
			<path d="M3 3v18h18" />
			<path d="m7 15 4-4 3 3 5-6" />
		</>
	),
	cog: (
		<>
			<circle cx="12" cy="12" r="3" />
			<path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1A2 2 0 1 1 7 4.7l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
		</>
	),
	bell: (
		<>
			<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
			<path d="M10 21a2 2 0 0 0 4 0" />
		</>
	),
	search: (
		<>
			<circle cx="11" cy="11" r="7" />
			<path d="m20 20-3-3" />
		</>
	),
	plus: (
		<>
			<path d="M12 5v14M5 12h14" />
		</>
	),
	chevDown: <path d="m6 9 6 6 6-6" />,
	chevRight: <path d="m9 6 6 6-6 6" />,
	chevLeft: <path d="m15 6-6 6 6 6" />,
	more: (
		<>
			<circle cx="5" cy="12" r="1.5" />
			<circle cx="12" cy="12" r="1.5" />
			<circle cx="19" cy="12" r="1.5" />
		</>
	),
	filter: <path d="M3 5h18l-7 8v6l-4-2v-4z" />,
	sort: (
		<>
			<path d="M7 4v16M3 8l4-4 4 4" />
			<path d="M17 20V4M13 16l4 4 4-4" />
		</>
	),
	grid: (
		<>
			<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
		</>
	),
	list: (
		<>
			<path d="M8 6h13M8 12h13M8 18h13" />
			<circle cx="4" cy="6" r="1" />
			<circle cx="4" cy="12" r="1" />
			<circle cx="4" cy="18" r="1" />
		</>
	),
	download: (
		<>
			<path d="M12 4v12" />
			<path d="m6 12 6 6 6-6" />
			<path d="M4 20h16" />
		</>
	),
	upload: (
		<>
			<path d="M12 20V8" />
			<path d="m6 14 6-6 6 6" />
			<path d="M4 4h16" />
		</>
	),
	close: (
		<>
			<path d="M6 6 18 18M18 6 6 18" />
		</>
	),
	check: <path d="m5 12 5 5L20 7" />,
	star: <path d="m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" />,
	flag: (
		<>
			<path d="M4 21V4l8 3 8-3v11l-8 3-8-3" />
		</>
	),
	link: (
		<>
			<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" />
			<path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
		</>
	),
	bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
	triangle: <path d="M12 3 22 19H2z" />,
	diamond: <path d="M12 2 22 12 12 22 2 12z" />,
	eye: (
		<>
			<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
			<circle cx="12" cy="12" r="3" />
		</>
	),
	pin: <path d="M16 3 9 10l-4 1 8 8 1-4 7-7" />,
	arrowR: (
		<>
			<path d="M5 12h14" />
			<path d="m13 6 6 6-6 6" />
		</>
	),
	arrowUp: (
		<>
			<path d="M12 19V5" />
			<path d="m5 12 7-7 7 7" />
		</>
	),
	arrowDown: (
		<>
			<path d="M12 5v14" />
			<path d="m5 12 7 7 7-7" />
		</>
	),
	inbox: (
		<>
			<path d="M3 13h6l1 3h4l1-3h6" />
			<path d="M5 5h14l2 8v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6z" />
		</>
	),
	bookmark: <path d="M19 21 12 17 5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />,
	paperclip: <path d="M21 11.5 12 21a6 6 0 0 1-8-8l9-9a4 4 0 0 1 6 6l-9 9a2 2 0 0 1-3-3l8-8" />,
	history: (
		<>
			<path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
			<path d="M3 4v4h4" />
			<path d="M12 7v5l3 2" />
		</>
	),
	book: <path d="M4 4v15a2 2 0 0 0 2 2h14V4H8a4 4 0 0 0-4 0z" />,
	sun: (
		<>
			<circle cx="12" cy="12" r="4" />
			<path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
		</>
	),
	moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
	sliders: (
		<>
			<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
			<path d="M1 14h6M9 8h6M17 16h6" />
		</>
	),
	play: <path d="m6 4 14 8L6 20z" />,
	pause: (
		<>
			<path d="M7 4h3v16H7zM14 4h3v16h-3z" />
		</>
	),
	flagAlt: (
		<>
			<path d="M4 4v17" />
			<path d="M4 4h14l-3 5 3 5H4" />
		</>
	),
	tag: (
		<>
			<path d="M3 3h9l9 9-9 9-9-9z" />
			<circle cx="8" cy="8" r="1.5" />
		</>
	),
	sparkles: (
		<>
			<path d="M12 3v4M12 17v4M3 12h4M17 12h4" />
			<path d="m5 5 2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
		</>
	),
	target: (
		<>
			<circle cx="12" cy="12" r="9" />
			<circle cx="12" cy="12" r="5" />
			<circle cx="12" cy="12" r="1.5" />
		</>
	),
	pulse: <path d="M3 12h4l3-7 4 14 3-7h4" />,
	file: (
		<>
			<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
			<path d="M14 3v6h6" />
		</>
	),
	refresh: (
		<>
			<path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" />
			<path d="M21 3v5h-5" />
			<path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" />
			<path d="M3 21v-5h5" />
		</>
	),
	table: (
		<>
			<path d="M3 4h18v16H3z" />
			<path d="M3 10h18M9 4v16" />
		</>
	),
	map: (
		<>
			<path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2z" />
			<path d="M9 4v14M15 6v14" />
		</>
	),
	workflow: (
		<>
			<rect x="3" y="3" width="6" height="6" rx="1" />
			<rect x="15" y="3" width="6" height="6" rx="1" />
			<rect x="9" y="15" width="6" height="6" rx="1" />
			<path d="M6 9v3a3 3 0 0 0 3 3M18 9v3a3 3 0 0 1-3 3" />
		</>
	),
	building: (
		<>
			<path d="M3 21V7l8-4 8 4v14" />
			<path d="M9 21v-6h6v6M7 9h2M15 9h2M7 13h2M15 13h2" />
		</>
	),
	branch: (
		<>
			<circle cx="6" cy="4" r="2" />
			<circle cx="6" cy="20" r="2" />
			<circle cx="18" cy="12" r="2" />
			<path d="M6 6v12" />
			<path d="M6 12a6 6 0 0 0 6-6v0a6 6 0 0 0 6 6" />
		</>
	),
	pencil: (
		<>
			<path d="M12 20h9" />
			<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
		</>
	),
};

export function Icon({
	name,
	size = 16,
	stroke = 1.5,
	className = "",
	style,
}: {
	name: string;
	size?: number;
	stroke?: number;
	className?: string;
	style?: CSSProperties;
}) {
	return (
		<svg
			viewBox="0 0 24 24"
			width={size}
			height={size}
			fill="none"
			stroke="currentColor"
			strokeWidth={stroke}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={className}
			style={style}
		>
			{I[name] || null}
		</svg>
	);
}

// ============ Color identity helpers ============
export const PORTFOLIO_COLOR: Record<string, string> = {
	"PF-001": "indigo",
	"PF-002": "emerald",
	"PF-003": "fuchsia",
	"PF-004": "rose",
	"PF-005": "amber",
	"PF-006": "cyan",
};
export const PHASE_COLOR: Record<string, string> = {
	Discovery: "fuchsia",
	Design: "violet",
	Planning: "indigo",
	Build: "blue",
	UAT: "amber",
	"Go-Live": "emerald",
	Hypercare: "sky",
	Closeout: "slate",
};
export const SUBSIDIARY_COLOR: Record<string, string> = {
	us: "indigo",
	emea: "emerald",
	apac: "fuchsia",
	uk: "amber",
};
export const STATUS_COLOR: Record<string, string> = {
	"In Progress": "blue",
	Planning: "violet",
	Submitted: "amber",
	"Not Started": "slate",
	"On Hold": "amber",
	Completed: "emerald",
	Cancelled: "rose",
};

// ============ Tile ============
export function Tile({
	color = "slate",
	icon,
	size = 36,
	children,
	style,
}: {
	color?: string;
	icon?: string;
	size?: number;
	children?: ReactNode;
	style?: CSSProperties;
}) {
	return (
		<span
			className={`tile cv-${color}`}
			style={Object.assign(
				{ width: size, height: size, borderRadius: Math.round(size * 0.27) },
				style || {},
			)}
		>
			{icon ? <Icon name={icon} size={Math.round(size * 0.5)} /> : children}
		</span>
	);
}

export function ColorChip({
	color,
	label,
	icon,
}: {
	color: string;
	label: ReactNode;
	icon?: string;
}) {
	return (
		<span className={`tag tag-c-${color}`} style={{ paddingLeft: icon ? 4 : 7 }}>
			{icon && <Icon name={icon} size={11} />}
			{label}
		</span>
	);
}

// ============ Gradient hero band ============
export function HeroBand({
	c1,
	c2,
	c3,
	children,
	style,
}: {
	c1?: string;
	c2?: string;
	c3?: string;
	children?: ReactNode;
	style?: CSSProperties;
}) {
	return (
		<div
			className="hero-band"
			style={Object.assign(
				{ "--hero-c1": c1, "--hero-c2": c2, "--hero-c3": c3 } as CSSProperties,
				style || {},
			)}
		>
			{children}
		</div>
	);
}

export function Avatar({
	person,
	size = "sm",
}: {
	person: string | Person | null | undefined;
	size?: string;
}) {
	if (!person) return null;
	const p = typeof person === "string" ? PPMData.people.find((x) => x.id === person) : person;
	if (!p) return null;
	// deterministic hue
	const hue = (p.initials.charCodeAt(0) * 31 + p.initials.charCodeAt(1)) % 360;
	return (
		<span
			className={`avatar ${size}`}
			title={p.name}
			style={{
				background: `oklch(0.94 0.04 ${hue})`,
				color: `oklch(0.42 0.13 ${hue})`,
				borderColor: "transparent",
			}}
		>
			{p.initials}
		</span>
	);
}

export function AvatarStack({
	ids = [],
	size = "sm",
	max = 4,
}: {
	ids?: string[];
	size?: string;
	max?: number;
}) {
	const shown = ids.slice(0, max);
	const extra = ids.length - max;
	return (
		<span className="avatar-stack" style={{ alignItems: "center" }}>
			{shown.map((id) => (
				<Avatar key={id} person={id} size={size} />
			))}
			{extra > 0 && (
				<span
					className={`avatar ${size}`}
					style={{ background: "var(--bg-muted)", color: "var(--text-3)", marginLeft: -6 }}
				>
					+{extra}
				</span>
			)}
		</span>
	);
}

// ============ Tag ============
export function Tag({
	children,
	color = "slate",
	dot = false,
	outline = false,
	wrap = false,
	style,
}: {
	children?: ReactNode;
	color?: string;
	dot?: boolean;
	outline?: boolean;
	/** Let long labels wrap within their container instead of overflowing on one line. */
	wrap?: boolean;
	style?: CSSProperties;
}) {
	const cls = (outline ? "tag tag-outline" : `tag tag-${color}`) + (wrap ? " tag-wrap" : "");
	return (
		<span className={cls} style={style}>
			{dot && <span className="dot" />}
			{children}
		</span>
	);
}

export function RagDot({ value }: { value: Rag }) {
	const titles: Record<Rag, string> = { G: "On Track", A: "At Risk", R: "Off Track" };
	return <span className={`rag-dot rag-${value}`} title={titles[value]} />;
}

export function RagPill({ value, label }: { value: Rag; label?: ReactNode }) {
	const labels: Record<Rag, string> = { G: "On Track", A: "At Risk", R: "Off Track" };
	return (
		<span className={`health-pill ${value}`}>
			<span className={`rag-dot rag-${value}`} />
			{label ?? labels[value]}
		</span>
	);
}

export function StatusTag({ status, wrap = false }: { status: string; wrap?: boolean }) {
	const map: Record<string, string> = {
		"In Progress": "blue",
		Planning: "violet",
		Submitted: "amber",
		"Not Started": "slate",
		"On Hold": "amber",
		Completed: "green",
		Cancelled: "red",
		Approved: "green",
		Rejected: "red",
		Pending: "amber",
		Implemented: "green",
		"Under Review": "blue",
		Open: "amber",
		Resolved: "green",
		Triage: "red",
		High: "red",
		Medium: "amber",
		Low: "slate",
		Critical: "red",
		Active: "blue",
		Achieved: "green",
		Upcoming: "slate",
		Overdue: "red",
	};

	let colorStatus = map[status]
	if ((status.toLocaleLowerCase()).includes('approve')) colorStatus = map["Approved"]
	if ((status.toLocaleLowerCase()).includes('reject')) colorStatus = map["Rejected"]
	if ((status.toLocaleLowerCase()).includes('pending')) colorStatus = map["Pending"]

	return (
		<Tag color={colorStatus || "slate"} dot wrap={wrap}>
			{status}
		</Tag>
	);
}

// ============ Progress bar ============
export function Bar({
	value,
	max = 100,
	color,
	thin,
	secondary,
}: {
	value: number;
	max?: number;
	color?: string;
	thin?: boolean;
	secondary?: number | null;
}) {
	const pctVal = Math.max(0, Math.min(100, (value / max) * 100));
	const cls = ["bar", thin ? "thin" : "", color || ""].join(" ");
	return (
		<span className={cls.trim()}>
			<i style={{ width: pctVal + "%" }} />
			{secondary != null && (
				<i
					style={{
						position: "absolute",
						top: 0,
						left: 0,
						height: "100%",
						width: Math.max(0, Math.min(100, (secondary / max) * 100)) + "%",
						background: "var(--text-4)",
						opacity: 0.35,
						borderRadius: 999,
					}}
				/>
			)}
		</span>
	);
}

export function ConsumedBar({
	actual,
	committed,
	budget,
}: {
	actual: number;
	committed: number;
	budget: number;
}) {
	const a = (actual / budget) * 100;
	const c = (committed / budget) * 100;
	const totalPct = a + c;
	const tone = totalPct >= 90 ? "red" : totalPct >= 75 ? "amber" : "green";
	const colors: Record<string, string> = {
		red: "var(--red)",
		amber: "var(--amber)",
		green: "var(--green)",
	};
	return (
		<span className="bar" style={{ height: 6 }}>
			<i style={{ width: Math.min(100, a) + "%", background: colors[tone] }} />
			<i
				style={{
					position: "absolute",
					left: Math.min(100, a) + "%",
					top: 0,
					height: "100%",
					width: Math.min(100 - Math.min(100, a), c) + "%",
					background: colors[tone],
					opacity: 0.45,
				}}
			/>
		</span>
	);
}

// ============ KPI tile ============
export function KPI({
	label,
	value,
	sub,
	delta,
	deltaDir,
	accent,
}: {
	label: ReactNode;
	value: ReactNode;
	sub?: ReactNode;
	delta?: ReactNode;
	deltaDir?: "up" | "down" | "";
	accent?: boolean;
}) {
	return (
		<div className="kpi">
			<div className="kpi-label">{label}</div>
			<div className="kpi-value" style={accent ? { color: "var(--accent)" } : undefined}>
				{value}
			</div>
			{sub != null && <div className="muted text-xs">{sub}</div>}
			{delta != null && (
				<div className={`kpi-delta ${deltaDir || ""}`}>
					<Icon
						name={deltaDir === "up" ? "arrowUp" : deltaDir === "down" ? "arrowDown" : "pulse"}
						size={12}
					/>
					{delta}
				</div>
			)}
		</div>
	);
}

// ============ Card ============
export function Card({
	title,
	subtitle,
	actions,
	pad = true,
	children,
	style,
}: {
	title?: ReactNode;
	subtitle?: ReactNode;
	actions?: ReactNode;
	pad?: boolean;
	children?: ReactNode;
	style?: CSSProperties;
}) {
	return (
		<div className="card" style={style}>
			{(title || actions) && (
				<div className="card-head">
					<div>
						{title && <div className="card-title">{title}</div>}
						{subtitle && <div className="card-sub">{subtitle}</div>}
					</div>
					{actions && <div className="flex gap-1 items-center">{actions}</div>}
				</div>
			)}
			<div className={pad ? "card-pad" : ""}>{children}</div>
		</div>
	);
}

// ============ Page chrome ============
export function PageHead({
	title,
	subtitle,
	crumbs,
	actions,
	stack = false,
}: {
	title: ReactNode;
	subtitle?: ReactNode;
	crumbs?: ReactNode[];
	actions?: ReactNode;
	/** Force the title/subtitle above the actions at all widths (instead of the side-by-side row). */
	stack?: boolean;
}) {
	return (
		<div className={`page-head${stack ? " page-head--stack" : ""}`}>
			<div>
				{crumbs && (
					<div className="crumbs" style={{ marginBottom: 6 }}>
						{crumbs.map((c, i) => (
							<Fragment key={i}>
								{i > 0 && (
									<span className="sep">
										<Icon name="chevRight" size={12} />
									</span>
								)}
								<span className={i === crumbs.length - 1 ? "current" : ""}>{c}</span>
							</Fragment>
						))}
					</div>
				)}
				<h1 className="page-title">{title}</h1>
				{subtitle && <div className="page-subtitle">{subtitle}</div>}
			</div>
			{actions && <div className={`page-actions ${stack ? 'justify-end' : ''}`}>{actions}</div>}
		</div>
	);
}

export interface TabDef {
	id: string;
	label: ReactNode;
	count?: number | null;
}

export function Tabs({
	tabs,
	value,
	onChange,
	sticky = true,
	style,
}: {
	tabs: TabDef[];
	value: string;
	onChange: (id: string) => void;
	sticky?: boolean;
	style?: CSSProperties;
}) {
	return (
		<div
			className="page-tabs"
			style={Object.assign(sticky ? {} : { position: "static" }, style || {})}
		>
			{tabs.map((t) => (
				<div
					key={t.id}
					className={`page-tab ${value === t.id ? "active" : ""}`}
					onClick={() => onChange(t.id)}
				>
					{t.label}
					{t.count != null && <span className="count">{t.count}</span>}
				</div>
			))}
		</div>
	);
}

// Toolbar bar for list pages
export function ListToolbar({
	children,
	left,
	right,
}: {
	children?: ReactNode;
	left?: ReactNode;
	right?: ReactNode;
}) {
	return (
		<div className="list-toolbar">
			{left}
			{children}
			<span className="spacer" />
			{right}
		</div>
	);
}

// ============ Drawer ============
export function Drawer({
	open,
	onClose,
	children,
	width,
}: {
	open: boolean;
	onClose: () => void;
	children?: ReactNode;
	width?: number | string;
}) {
	if (!open) return null;
	return (
		<>
			<div className="scrim" onClick={onClose} />
			<aside className="drawer" style={width ? { width } : undefined}>
				{children}
			</aside>
		</>
	);
}

export function Modal({
	open,
	onClose,
	children,
}: {
	open: boolean;
	onClose: () => void;
	children?: ReactNode;
}) {
	if (!open) return null;
	return (
		<>
			<div className="scrim" onClick={onClose} />
			<div className="modal">{children}</div>
		</>
	);
}

// ============ Confirm dialog ============
export function ConfirmDialog({
	open,
	title,
	message,
	confirmLabel = "Confirm",
	cancelLabel = "Cancel",
	danger = false,
	onClose,
	onConfirm,
}: {
	open: boolean;
	title: ReactNode;
	message?: ReactNode;
	confirmLabel?: string;
	cancelLabel?: string;
	danger?: boolean;
	onClose: () => void;
	onConfirm: () => void;
}) {
	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open, onClose]);

	if (!open) return null;
	return (
		<>
			<div className="scrim" onClick={onClose} />
			<div className="modal" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Confirm"}>
				<div className="modal-head">
					<div className="modal-title">{title}</div>
					<span style={{ flex: 1 }} />
					<button className="btn ghost sm" onClick={onClose} aria-label="Close">
						✕
					</button>
				</div>
				{message != null && message !== "" && (
					<div className="modal-body">
						<p style={{ margin: 0, color: "var(--text-2)", fontSize: 13, lineHeight: 1.5 }}>{message}</p>
					</div>
				)}
				<div className="modal-foot">
					<span style={{ flex: 1 }} />
					<button className="btn" onClick={onClose}>
						{cancelLabel}
					</button>
					<button className={danger ? "btn danger" : "btn primary"} onClick={onConfirm}>
						{confirmLabel}
					</button>
				</div>
			</div>
		</>
	);
}

// ============ Empty state ============
export function Empty({
	icon = "inbox",
	title,
	sub,
	action,
}: {
	icon?: string;
	title: ReactNode;
	sub?: ReactNode;
	action?: ReactNode;
}) {
	return (
		<div style={{ textAlign: "center", padding: "60px 20px", color: "var(--text-3)" }}>
			<div
				style={{
					display: "inline-grid",
					placeItems: "center",
					width: 48,
					height: 48,
					borderRadius: 12,
					background: "var(--bg-muted)",
					marginBottom: 12,
				}}
			>
				<Icon name={icon} size={22} />
			</div>
			<div style={{ fontWeight: 500, color: "var(--text-1)", fontSize: 14 }}>{title}</div>
			{sub && <div style={{ fontSize: 12.5, marginTop: 4 }}>{sub}</div>}
			{action && <div style={{ marginTop: 16 }}>{action}</div>}
		</div>
	);
}

// ============ Permission gate ============
export function NoAccess({ role }: { role: { name: string } }) {
	return (
		<div className="page-body">
			<Empty
				icon="shield"
				title="No access to this section"
				sub={`Your role (${role.name}) doesn't include this capability. Contact your administrator to request access.`}
			/>
		</div>
	);
}

// ============ Toast ============
export function Toast({ children }: { children?: ReactNode }) {
	return <div className="toast">{children}</div>;
}
