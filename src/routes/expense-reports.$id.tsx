// Expense Report Detail — wired to the real backend (GET_EXPENSE_REPORT_DETAILS).
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHead, Card, Empty, Icon, StatusTag } from "@/components/ui-kit";
import { formatAmount } from "@/lib/utils";
import { getExpenseReport, submitExpenseReportApproval } from "@/lib/data-api";
import { usePermission } from "@/context/UserContext";
import { useAuth } from "@/context/AuthContext";
import { toast } from "@/lib/toast";
import { AlertTriangle } from "lucide-react";
import { FileAttachments } from "@/components/FileAttachments";

export default function ExpenseReportDetail() {
	const { id } = useParams();
	const navigate = useNavigate();
	const qc = useQueryClient();
	const canApprove = usePermission("expense-approve");
	const { user: authUser } = useAuth();

	const { data: report, isLoading, isError } = useQuery({
		queryKey: ["expense-report", id],
		queryFn: () => getExpenseReport(id!),
		enabled: !!id,
		retry: false,
	});

	const [rejecting, setRejecting] = useState(false);
	const [reason, setReason] = useState("");
	const [busy, setBusy] = useState<null | "APPROVE" | "REJECT">(null);

	async function decide(subaction: "APPROVE" | "REJECT", notes?: string) {
		if (!id) return;
		setBusy(subaction);
		try {
			await submitExpenseReportApproval({ subaction, id, notes });
			await qc.invalidateQueries({ queryKey: ["expense-report", id] });
			if (subaction === "APPROVE") toast.success("Expense request approved");
			else toast.warn("Expense request rejected", notes ? `Reason: ${notes}` : undefined);
			setRejecting(false);
			setReason("");
		} catch (e) {
			toast.error(e instanceof Error ? e.message : "Could not save the decision.");
		} finally {
			setBusy(null);
		}
	}

	if (isLoading) {
		return (
			<div style={{ display: "grid", placeItems: "center", height: "60vh" }}>
				<div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
			</div>
		);
	}

	if (isError || !report) {
		return (
			<div className="page-body">
				<Card>
					<Empty
						icon="dollar"
						title="Expense request not found"
						sub="We couldn't load this expense request. It may have been removed or is outside your access."
					/>
				</Card>
			</div>
		);
	}

	const total = report.lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
	const currencyName = report.currency?.name || "";
	const isPending = report.status
		? report.status.id === "1" || /pending/i.test(report.status.name)
		: false;
	const isRejected = report.status
		? report.status.id === "3" || /reject/i.test(report.status.name)
		: false;
	const isOwner = !!authUser && !!report.employee && String(authUser.id) === String(report.employee.id);

	return (
		<>
			<PageHead
				crumbs={[
					<span key="back" onClick={() => navigate("/expense-reports")} style={{ cursor: "pointer" }}>
						Expense Requests
					</span>,
				]}
				title="Expense Request"
				subtitle={
					<>
						<span>{report.employee?.name ?? "—"}</span>
						<span style={{ margin: "0 6px" }}>·</span>
						{report.subsidiary?.name ?? "—"}
						{report.date && (
							<>
								<span style={{ margin: "0 6px" }}>·</span>
								<span className="mono-tnum">{report.date}</span>
							</>
						)}
					</>
				}
				actions={
					// An employee can never approve or reject their own expense report.
					isPending && canApprove && !isOwner ? (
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
							<button className="btn primary" disabled={busy !== null} onClick={() => decide("APPROVE")}>
								<Icon name="check" size={12} />
								{busy === "APPROVE" ? "Approving…" : "Approve"}
							</button>
						</>
					) : isRejected && isOwner ? (
						<button className="btn primary" onClick={() => navigate(`/expense-reports/${id}/edit`)}>
							<Icon name="pencil" size={12} />
							Edit
						</button>
					) : undefined
				}
			/>

			{isRejected && (
				<div className="px-7 pt-5">
					<div className="flex items-start gap-2.5 px-4 py-3 rounded-md border border-destructive/30 bg-destructive/10 text-destructive text-sm">
						<AlertTriangle className="size-4 mt-0.5 shrink-0" />
						<span>
							Reject reason{report.rejectReason ? <>: {report.rejectReason}</> : "."}
						</span>
					</div>
				</div>
			)}

			<div className="page-body">
				{/* Header details */}
				<div className="card" style={{ marginBottom: 16 }}>
					<div className="card-head">
						<div className="card-title">Expense request details</div>
					</div>
					<div className="card-pad">
						<div className="form-grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
							<DetailField label="Employee" value={report.employee?.name} />
							<DetailField label="Project" value={report.project?.name} />
							<DetailField label="Subsidiary" value={report.subsidiary?.name} />
							<DetailField label="Currency" value={currencyName} />
							<DetailField label="Date" value={report.date} />
							{report.status && (
								<div className="field">
									<span className="field-label">Status</span>
									<div style={{ marginTop: 2 }}>
										<StatusTag status={report.status.name} />
									</div>
								</div>
							)}
							<div style={{ gridColumn: "1 / -1" }}>
								<DetailField label="Purpose" value={report.purpose} />
							</div>
						</div>
					</div>
				</div>

				{/* Line items */}
				<div className="card">
					<div className="card-head">
						<div>
							<div className="card-title">Expense lines</div>
							<div className="card-sub">
								{report.lines.length} line{report.lines.length === 1 ? "" : "s"}
							</div>
						</div>
					</div>
					<div style={{ overflowX: "auto" }}>
						<table className="table">
							<thead>
								<tr>
									<th>Category</th>
									<th>Memo</th>
									<th className="num">Amount</th>
									<th>Class</th>
									<th>Department</th>
									<th>Location</th>
								</tr>
							</thead>
							<tbody>
								{report.lines.length === 0 ? (
									<tr>
										<td colSpan={6} className="muted center" style={{ cursor: "default" }}>
											No expense lines.
										</td>
									</tr>
								) : (
									report.lines.map((l) => (
										<tr key={l.id} style={{ cursor: "default" }}>
											<td>{l.category?.name || "—"}</td>
											<td className="muted">{l.memo || "—"}</td>
											<td className="num">{formatAmount(l.amount)}</td>
											<td>{l.class?.name || "—"}</td>
											<td>{l.department?.name || "—"}</td>
											<td>{l.location?.name || "—"}</td>
										</tr>
									))
								)}

								{report.lines.length > 0 && (
									<tr style={{ cursor: "default" }}>
										<td />
										<td className="strong text-right">Total</td>
										<td className="num strong">
											{formatAmount(total)} {currencyName}
										</td>
										<td colSpan={3} />
									</tr>
								)}
							</tbody>
						</table>
					</div>
				</div>

				{/* Attachments */}
				<div className="card" style={{ marginTop: 16 }}>
					<div className="card-head">
						<div>
							<div className="card-title">Attachments</div>
							<div className="card-sub">
								{report.attachments?.length
									? `${report.attachments.length} file${report.attachments.length === 1 ? "" : "s"}`
									: "Receipts and supporting files"}
							</div>
						</div>
					</div>
					<div className="card-pad">
						<FileAttachments
							attachments={report.attachments ?? []}
							title="Attachments"
							emptyTitle="No attachments"
						/>
					</div>
				</div>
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
									Reject expense request
								</div>
							</div>
							<div className="muted text-xs" style={{ marginTop: 8, lineHeight: 1.5 }}>
								{report.employee?.name ?? "—"}
								{report.date ? ` — ${report.date}` : ""}. Please give a reason.
							</div>
						</div>
						<div style={{ padding: 18 }}>
							<textarea
								value={reason}
								onChange={(e) => setReason(e.target.value)}
								rows={4}
								autoFocus
								placeholder="Explain why this expense request is being rejected…"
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
								{busy === "REJECT" ? "Rejecting…" : "Reject report"}
							</button>
						</div>
					</div>
				</>
			)}
		</>
	);
}

function DetailField({ label, value }: { label: string; value?: string }) {
	return (
		<div className="field">
			<span className="field-label">{label}</span>
			<div className="strong" style={{ marginTop: 2 }}>
				{value || "—"}
			</div>
		</div>
	);
}
