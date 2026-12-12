import { useEffect, useState } from "react";
import { Loader2, CheckCircle2, Clock, AlertTriangle } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ScheduleStatus, SchedulesProgress } from "@/lib/data-api";

const STATUS_META: Record<
    Exclude<ScheduleStatus, "">,
    { tone: string; Icon: LucideIcon; label: string; fallback: string }
> = {
    "In Progress": { tone: "info", Icon: Loader2, label: "Schedule processing", fallback: "Your schedule is being created in NetSuite…" },
    Pending: { tone: "warn", Icon: Clock, label: "Queued for processing", fallback: "Your schedule is queued and will be processed shortly." },
    Completed: { tone: "success", Icon: CheckCircle2, label: "Schedule created", fallback: "All tasks were created successfully." },
    Error: { tone: "error", Icon: AlertTriangle, label: "Schedule failed", fallback: "Something went wrong while creating the schedule." },
};

const COMPLETED_VISIBLE_MS = 10_000;

/** Latest schedule-builder run for a project (schedulesProgress from GET_PROJECT / GET_PROJECT_SCHEDULES).
 *  A "Completed" banner hides itself after 10 seconds. */
export function ScheduleStatusBanner({ progress }: { progress?: SchedulesProgress }) {
    const [hidden, setHidden] = useState(false);
    const status = progress?.status;
    useEffect(() => {
        setHidden(false);
        if (status !== "Completed") return;
        const timer = setTimeout(() => setHidden(true), COMPLETED_VISIBLE_MS);
        return () => clearTimeout(timer);
    }, [status]);

    const meta = progress && STATUS_META[progress.status as Exclude<ScheduleStatus, "">];
    if (!meta || hidden) return null; // blank or unknown → no banner
    const { tone, Icon, label, fallback } = meta;
    return (
        <div className={`schedule-status ${tone}`} role="status" aria-live="polite">
            <Icon size={16} className={tone === "info" ? "spin" : undefined} />
            <span className="ss-label">{label}</span>
            <span className="ss-msg">{progress.message?.trim() || fallback}</span>
        </div>
    );
}
