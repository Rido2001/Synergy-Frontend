// Timesheet Details — an approver's read-only view of a resource's monthly timesheet for
// one project. Uses the same TimesheetGrid as the entry screen (just not editable), plus
// the approve/reject header.
import { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHead, Icon } from "@/components/ui-kit";
import { TimesheetGrid } from "@/components/TimesheetGrid";
import {
	getTimesheetDetails,
	submitTimesheetApproval,
} from "@/lib/data-api";
import { approvedKeysFromEntries, entriesFromApi, memosFromApi, MONTH_NAMES } from "@/lib/timesheet";
import { toast } from "@/lib/toast";

export default function TimesheetDetail({ viewOnly = false }: { viewOnly?: boolean }) {
	const { resource = "" } = useParams();
	const [sp] = useSearchParams();
	const navigate = useNavigate();
	const qc = useQueryClient();
	const now = new Date();

	// The list drills in for a read-only view (no project / approval context); the
	// approvals queue drills in to approve or reject.
	// `from=own` comes from the Own Timesheet list (whole month, no project);
	// `from=dashboard` from the Department Leader dashboard's Time Reporting table;
	// `from=utilisation` from the Resource Utilisation page's logged-time drill-down.
	const fromOwn = sp.get("from") === "own";
	const fromDashboard = sp.get("from") === "dashboard";
	const fromUtilisation = sp.get("from") === "utilisation";
	const backTo = !viewOnly
		? "/approvals"
		: fromOwn
			? "/my-timesheets"
			: fromDashboard
				? "/"
				: fromUtilisation
					? "/exec/resources"
					: "/timesheets";
	const backLabel = !viewOnly
		? "Timesheet Approvals"
		: fromOwn
			? "Own Timesheet"
			: fromDashboard
				? "Dashboard"
				: fromUtilisation
					? "Resource Utilisation"
					: "Resource Timesheets";

	const year = sp.get("year") !== null ? Number(sp.get("year")) : now.getFullYear();
	const month = sp.get("month") !== null ? Number(sp.get("month")) : now.getMonth(); // 0-indexed
	const resourceName = sp.get("name") || `Resource #${resource}`;
	const project = sp.get("project") || "";
	const projectName = sp.get("projectName") || "";

	const detailQ = useQuery({
		queryKey: ["ts-detail", resource, year, month, project],
		queryFn: () => getTimesheetDetails({ resource, year, month, project }),
		enabled: !!resource,
	});

	const payload = detailQ.data;
	const initialEntries = useMemo(() => entriesFromApi(payload?.entries ?? []), [payload]);
	const initialMemos = useMemo(() => memosFromApi(payload?.entries ?? []), [payload]);
	const approvedKeys = useMemo(() => approvedKeysFromEntries(payload?.entries ?? []), [payload]);

	const [rejecting, setRejecting] = useState(false);
	const [reason, setReason] = useState("");
	const [busy, setBusy] = useState<null | "APPROVE" | "REJECT">(null);

	async function decide(subaction: "APPROVE" | "REJECT", notes?: string) {
		setBusy(subaction);
		try {
			await submitTimesheetApproval({ subaction, resource, project, year, month, notes });
			await Promise.all([
				qc.invalidateQueries({ queryKey: ["timesheet-pending-approval"] }),
				qc.invalidateQueries({ queryKey: ["ts-detail", resource, year, month, project] }),
			]);
			if (subaction === "APPROVE")
				toast.success(
					`${projectName || "Timesheet"} approved`,
					"Hours posted to project actuals",
				);
			else
				toast.warn(
					`${projectName || "Timesheet"} rejected`,
					notes ? `Reason: ${notes}` : undefined,
				);
			setRejecting(false);
			setReason("");
			navigate("/approvals");
		} catch (e) {
			toast.error(e instanceof Error ? e.message : "Could not save the decision.");
		} finally {
			setBusy(null);
		}
	}

	return (
		<>
			<PageHead
				title={resourceName}
				subtitle={
					<span className="flex items-center gap-2" style={{ flexWrap: "wrap" }}>
						{projectName && <span>{projectName}</span>}
						{projectName && <span>·</span>}
						<span>
							{MONTH_NAMES[month]} {year}
						</span>
					</span>
				}
				crumbs={[
					<span key="back" onClick={() => navigate(backTo)} style={{ cursor: "pointer" }}>
						{backLabel}
					</span>,
					resourceName,
				]}
				actions={
					viewOnly ? undefined : (
						<>
							<button
								className="btn danger"
								disabled={busy !== null}
								onClick={() => {
									setReason("");
									setRejecting(true);
								}}
							>
								<Icon name="close" size={12} />
								Reject
							</button>
							<button
								className="btn primary"
								disabled={busy !== null || !project}
								onClick={() => decide("APPROVE")}
							>
								<Icon name="check" size={12} />
								{busy === "APPROVE" ? "Approving…" : "Approve"}
							</button>
						</>
					)
				}
			/>

			<div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
				{detailQ.isLoading ? (
					<div style={{ display: "grid", placeItems: "center", padding: 48 }}>
						<div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
					</div>
				) : detailQ.isError || !payload ? (
					<div className="muted" style={{ padding: 40, textAlign: "center" }}>
						{detailQ.error instanceof Error
							? detailQ.error.message
							: "Couldn't load this timesheet."}
					</div>
				) : (
					<>
						{/* Same grid as the entry screen — read-only */}
						<TimesheetGrid
							comments={payload.comments}
							sections={payload.sections}
							initialEntries={initialEntries}
							initialMemos={initialMemos}
							approvedKeys={approvedKeys}
							initialYear={payload.year}
							initialMonth={payload.month}
							status={payload.status}
							readOnly
							showHeader={false}
						/>
					</>
				)}
			</div>

			{rejecting && (
				<>
					<div className="scrim" onClick={() => setRejecting(false)} />
					<div className="modal" style={{ width: 480 }}>
						<div style={{ padding: 18, borderBottom: "1px solid var(--border)" }}>
							<div className="flex items-center gap-2">
								<span className="tile cv-rose">
									<Icon name="triangle" size={14} />
								</span>
								<div className="strong" style={{ fontSize: 15 }}>
									Reject {projectName || "timesheet"}
								</div>
							</div>
							<div className="muted text-xs" style={{ marginTop: 8, lineHeight: 1.5 }}>
								{resourceName} — {MONTH_NAMES[month]} {year}. Please give a reason.
							</div>
						</div>
						<div style={{ padding: 18 }}>
							<textarea
								value={reason}
								onChange={(e) => setReason(e.target.value)}
								rows={4}
								autoFocus
								placeholder="Explain what needs to be corrected…"
								style={{
									width: "100%",
									padding: 10,
									fontFamily: "inherit",
									fontSize: 13,
									lineHeight: 1.5,
									border: "1px solid var(--border)",
									borderRadius: 6,
									background: "var(--bg)",
									color: "var(--text)",
									resize: "vertical",
									outline: "none",
								}}
							/>
						</div>
						<div
							style={{
								padding: "12px 18px",
								borderTop: "1px solid var(--border)",
								display: "flex",
								alignItems: "center",
								gap: 8,
								background: "var(--bg-subtle)",
							}}
						>
							<span className="spacer" />
							<button className="btn" onClick={() => setRejecting(false)}>
								Cancel
							</button>
							<button
								className="btn danger"
								disabled={!reason.trim() || busy !== null}
								onClick={() => void decide("REJECT", reason.trim())}
							>
								{busy === "REJECT" ? "Rejecting…" : "Reject timesheet"}
							</button>
						</div>
					</div>
				</>
			)}
		</>
	);
}
