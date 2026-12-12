import { useEffect, useState } from "react";
import { Loader2, ExternalLink } from "lucide-react";
import { ConfirmDialog, Empty, PageHead } from "@/components/ui-kit";
import { ScheduleBuilder } from "@/components/ScheduleBuilder";
import { ScheduleStatusBanner } from "@/components/ScheduleStatusBanner";
import type { Row, SubmittedRow } from "@/components/ScheduleBuilder";

import { toast } from "sonner";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { getProjects, getProjectSchedules, createProjectSchedules, ProjectTask } from "@/lib/data-api";
import type { SchedulesProgress } from "@/lib/data-api";
import { DepType, Link } from "@/components/PredecessorModal";
import SearchDropdown, { DropdownItem } from "@/components/SearchDropdown";
import { isNonWorkingDay } from "@/lib/workweek";
import { usePermission } from "@/context/UserContext";

const REL: DepType[] = ["FS", "SS", "FF", "SF"];

export function toIso(date: string): string {
    if (!date) return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
    const [d, m, y] = date.split("/");
    if (!d || !m || !y) return "";
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

export function mapApiTasksToRows(data: ProjectTask[]): Row[] {
    const byParent = new Map<string, ProjectTask[]>();
    const ids = new Set(data.map((t) => t.id));
    for (const t of data) {
        const key = t.parent?.id && ids.has(t.parent.id) ? t.parent.id : "";
        if (!byParent.has(key)) byParent.set(key, []);
        byParent.get(key)!.push(t);
    }

    const toLinks = (t: ProjectTask): Link[] =>
        (t.predecessors ?? [])
            .filter((p) => p.predecessor?.id && ids.has(p.predecessor.id))
            .map((p) => ({
                id: p.predecessor.id,
                type: (REL.includes(p.type?.id as DepType) ? p.type.id : "FS") as DepType,
                lag: Number(p.lagTime) || 0,
            }));

    const workSpan = (s: string, e: string) => {
        let n = 0;
        const d = new Date(`${s}T00:00:00Z`);
        const end = new Date(`${e}T00:00:00Z`);
        while (d.getTime() <= end.getTime()) {
            if (!isNonWorkingDay(d.toISOString().slice(0, 10))) n++;
            d.setUTCDate(d.getUTCDate() + 1);
        }
        return n;
    };

    const durationOf = (t: ProjectTask): number => {
        if (t.isMilestones) return 0;
        
        const s = toIso(t.startDate);
        const e = toIso(t.endDate);
        if (s && e) {
            const span = workSpan(s, e);
            if (span > 0) return span;
        }
        const days = Number(t.totalDays);
        if (Number.isFinite(days) && days > 0) return days;

        return 1;
    };

    const rows: Row[] = [];
    const walk = (parentId: string, level: number) => {
        for (const t of byParent.get(parentId) ?? []) {
            rows.push({
                uid: t.id,
                name: t.name,
                duration: durationOf(t),
                start: toIso(t.startDate),
                level,
                predecessors: toLinks(t),
                actualHours: Number(t.actualHours) || 0,
                isNonBillable: t.nonBillable === true || t.nonBillable === "T",
                resources: (t.allocations ?? []).map((a) => ({
                    key: a.allocationId,
                    allocationId: a.allocationId,
                    resourceType: a.resourceType === "2" ? "2" : "1",
                    resource: a.resource?.id ? { id: a.resource.id, name: a.resource.name } : null,
                    billingItem: a.billingItem?.id ? { id: a.billingItem.id, name: a.billingItem.name } : null,
                    startDate: toIso(a.startDate),
                    estimatedWork: Number(a.estimatedWork) || 0,
                    endDate: toIso(a.endDate),
                    allocation: a.allocation ?? null,
                    allocationType: a.allocationType === "2" ? "2" : "1",
                    notes: a.notes ?? "",
                    department: a.department?.id ? { id: String(a.department.id), name: a.department.name } : null,
                })),
            });
            walk(t.id, level + 1);
        }
    };

    walk("", 0);
    return rows;
}

function fetchProjects(q: string): Promise<DropdownItem[]> {
    return getProjects({ page: 1, pageSize: 50, search: q.trim() || undefined, active: true }).then((r) =>
        r.data.map((p) => ({ id: p.id, name: p.name, description: p.ref })),
    );
}

export default function SchedulePage() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const qc = useQueryClient();
    // Only the Project Manager assigns resources; PMO / portfolio managers edit tasks only.
    const canAssign = usePermission("resources:assign");
    const projId = searchParams.get('projId');
    const projName = searchParams.get('projName');

    const [project, setProject] = useState<any>({
        id: projId,
        name: projName
    });
    const [initialRows, setInitialRows] = useState<Row[]>([]);
    const [progress, setProgress] = useState<SchedulesProgress>({ status: "", message: "" });
    const [loading, setLoading] = useState(false);
    /** The builder has unsaved edits, so switching project asks first. */
    const [dirty, setDirty] = useState(false);
    const [pendingProject, setPendingProject] = useState<{ id?: string | number | undefined; name?: string | undefined } | null>(null);

    const selectProject = (item: { id?: string | number | undefined; name?: string | undefined }) => {
        if (dirty && item.id !== project.id) setPendingProject(item);
        else setProject(item);
    };

    useEffect(() => {
        if (!project.id) return;

        let cancelled = false;
        setLoading(true);
        getProjectSchedules({ projectId: project.id })
            .then((res) => {
                if (cancelled) return;
                const rows = mapApiTasksToRows(res.data);
                setInitialRows(rows.length ? rows : []);
                setProgress(res.schedulesProgress);
            })
            .catch(() => {
                if (!cancelled) {
                    setInitialRows([]);
                    setProgress({ status: "", message: "" });
                    toast.error("Could not load existing tasks");
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [project.id]);


    const handleSubmit = async ({
        projectId: pid,
        rows,
        deleted,
        order,
    }: {
        projectId: string;
        rows: SubmittedRow[];
        deleted: SubmittedRow[];
        order: string[];
    }) => {
        const payload = {
            projectId: pid,
            savedAt: new Date().toISOString(),
            rows,
            deleted,
            order,
        };
        await createProjectSchedules(payload);
        // Back to the project, which shows the schedule processing status (schedulesProgress)
        await qc.invalidateQueries({ queryKey: ["project", pid] });
        navigate(`/projects/${pid}`);
    };

    return (
        <>
            <PageHead
                crumbs={[
                    <a key="projects" href="#/projects">Projects</a>,
                    ...(project.id ? [<a key="project" href={`#/projects/${project.id}`}>{project.name || "Project"}</a>] : []),
                    "Schedule builder",
                ]}
                title={project.name ? `Schedule · ${project.name}` : "Schedule builder"}
                subtitle="Plan tasks, dependencies and resources, then save them to NetSuite."
            />

            <div className="page-body">
                <div className="flex gap-2 mb-3">
                    <SearchDropdown
                        queryKey="ct-project"
                        size="sm"
                        placeholder="Search projects…"
                        value={project.name || undefined}
                        initialFetch={false}
                        fetchFn={fetchProjects}
                        onSelect={(item) => selectProject(item ?? { id: undefined, name: undefined })}
                    />

                    {/* New tab: in-app navigation can't be intercepted (HashRouter), so leaving would drop unsaved edits. */}
                    {project.id && (
                        <a href={`#/projects/${project.id}`} target="_blank" rel="noreferrer" className="btn sm">
                            <ExternalLink size={12} />
                            Open project
                        </a>
                    )}

                    {loading && <Loader2 className="spin" size={16} />}
                </div>

                {project.id && <ScheduleStatusBanner progress={progress} />}

                {project.id ? (
                    <ScheduleBuilder
                        key={`${project.id}-${loading}`}
                        projectId={project.id}
                        initialRows={initialRows}
                        loading={loading}
                        onSubmit={handleSubmit}
                        onDirtyChange={setDirty}
                        resourcesReadOnly={!canAssign}
                    />
                ) : (
                    <div className="card">
                        <Empty
                            icon="gantt"
                            title="Select a project to build its schedule"
                            sub="Search for a project above. Its existing tasks load into the grid so you can edit, add and link them."
                        />
                    </div>
                )}
            </div>

            <ConfirmDialog
                open={!!pendingProject}
                title="Discard unsaved changes?"
                message={`The schedule for "${project.name || "this project"}" has unsaved changes. Switching project discards them.`}
                confirmLabel="Discard and switch"
                danger
                onClose={() => setPendingProject(null)}
                onConfirm={() => {
                    if (pendingProject) setProject(pendingProject);
                    setDirty(false);
                    setPendingProject(null);
                }}
            />
        </>
    );
}
