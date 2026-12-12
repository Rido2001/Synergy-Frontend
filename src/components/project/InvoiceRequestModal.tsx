// Invoice request modal: lists the project's sales-order lines with their billing-schedule splits
// (GET_INVOICE_REQUEST_LINES), lets the user tick open splits, add comments/attachments, and emails
// the request (SEND_INVOICE_REQUEST_EMAIL). Mirrors PurchaseRequestModal — same flow, invoice endpoints.
import { useEffect, useMemo, useRef, useState } from "react";
import { Paperclip, UploadCloud, X, FileText, Search } from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { fileSize, formatAmount } from "@/lib/utils";
import { toast } from "@/lib/toast";
import {
	getInvoiceRequestLines,
	sendInvoiceRequestEmail,
	type InvoiceRequestLine,
	type InvoiceRequestSplit,
} from "@/lib/data-api";
import { FilterDropdown } from "@/components/FilterDropdown";
import { Tag } from "@/components/ui-kit";

const MAX_ATTACHMENTS = 5;
// Restricted to the MIME types the backend can store (helpers.MIME_TYPE).
const ATTACH_ACCEPT = ".pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg";

/** Read a File to raw base64 (no `data:` prefix) — the shape SEND_INVOICE_REQUEST_EMAIL expects. */
function readAsBase64(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const result = reader.result as string;
			const comma = result.indexOf(",");
			resolve(comma >= 0 ? result.slice(comma + 1) : result);
		};
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(file);
	});
}

/** A split already requested or invoiced can't be requested again. */
const isLocked = (s: InvoiceRequestSplit) => s.requested || !!s.invoice;

/** One sales-order line: a group header row, then a selectable row per visible billing split. */
function LineRows({
	line,
	splits,
	checked,
	onToggle,
}: {
	line: InvoiceRequestLine;
	splits: InvoiceRequestSplit[];
	checked: Set<string>;
	onToggle: (s: InvoiceRequestSplit) => void;
}) {
	const lineTotal = line.splits.reduce((sum, s) => sum + s.amount, 0);
	return (
		<>
			<tr style={{ background: "var(--bg-subtle)" }}>
				<td colSpan={4}>
					<span className="strong">{line.tranRef}</span> · {line.item.name}
					{line.description && <span className="muted"> — {line.description}</span>}
				</td>
				<td className="num mono-tnum strong">{formatAmount(lineTotal)}</td>
				<td />
			</tr>
			{splits.map((s) => {
				const locked = isLocked(s);
				const on = checked.has(s.id);
				return (
					<tr
						key={s.id}
						onClick={() => onToggle(s)}
						style={{ cursor: locked ? "not-allowed" : "pointer", opacity: on ? 1 : locked ? 0.5 : 0.75 }}
					>
						<td onClick={(e) => e.stopPropagation()}>
							<input
								type="checkbox"
								checked={on}
								disabled={locked}
								onChange={() => onToggle(s)}
								aria-label={`Select ${line.item.name} split ${s.sequence}`}
							/>
						</td>
						<td className={on ? "strong" : ""}>
							Split {s.sequence} of {line.splits.length}
						</td>
						<td className="muted">{s.schedule || "—"}</td>
						<td className="num mono-tnum muted">{s.percentage}%</td>
						<td className="num mono-tnum">{formatAmount(s.amount)}</td>
						<td>
							{s.invoice ? (
								<Tag color="green">Invoiced · {s.invoice.name}</Tag>
							) : s.requested ? (
								<Tag color="blue">Requested</Tag>
							) : (
								<Tag color="slate">Open</Tag>
							)}
						</td>
					</tr>
				);
			})}
		</>
	);
}

export function InvoiceRequestModal({
	open,
	project,
	onClose,
	onSubmitted,
}: {
	open: boolean;
	project: { id: string; name: string; ref: string };
	onClose: () => void;
	onSubmitted: () => void;
}) {
	const [checked, setChecked] = useState<Set<string>>(new Set());
	const [query, setQuery] = useState("");
	const [items, setItems] = useState<string[]>([]);
	const [showAll, setShowAll] = useState(false);
	const [comments, setComments] = useState("");
	const [files, setFiles] = useState<File[]>([]);
	const [fileErr, setFileErr] = useState("");
	const [drag, setDrag] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (open) {
			setChecked(new Set());
			setQuery("");
			setItems([]);
			setShowAll(false);
			setComments("");
			setFiles([]);
			setFileErr("");
			setDrag(false);
			if (inputRef.current) inputRef.current.value = "";
		}
	}, [open]);

	const { data: lines = [], isLoading, isError } = useQuery({
		queryKey: ["invoice-request-lines", project.id],
		queryFn: () => getInvoiceRequestLines(project.id),
		enabled: open && !!project.id,
	});

	const itemOptions = useMemo(() => {
		const seen = new Map<string, string>();
		for (const l of lines) seen.set(l.item.id, l.item.name);
		return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
	}, [lines]);

	// By default only open splits show; lines with none left drop out.
	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		return lines
			.filter(
				(l) =>
					(!items.length || items.includes(l.item.id)) &&
					(!q || [l.tranRef, l.item.name, l.description].some((v) => v?.toLowerCase().includes(q))),
			)
			.map((line) => ({ line, splits: showAll ? line.splits : line.splits.filter((s) => !isLocked(s)) }))
			.filter(({ splits }) => splits.length > 0);
	}, [lines, query, items, showAll]);

	// Selection spans all lines, so ticked splits survive filtering.
	const selected = useMemo(
		() => lines.flatMap((l) => l.splits.filter((s) => checked.has(s.id)).map((split) => ({ line: l, split }))),
		[lines, checked],
	);
	const total = selected.reduce((s, { split }) => s + split.amount, 0);

	const mutation = useMutation({
		mutationFn: async () => {
			const documents = files.length
				? await Promise.all(
						files.map(async (f) => ({
							name: f.name,
							type: f.type,
							base64: await readAsBase64(f),
							category: "Invoice Request",
						})),
					)
				: undefined;
			return sendInvoiceRequestEmail({
				project: { id: project.id, name: project.name },
				projectName: project.name,
				items: selected.map(({ line, split }) => ({
					item: line.item,
					description: line.description,
					qty: 1,
					unitPrice: split.amount,
					amount: split.amount,
					tranId: line.tranId,
					splitId: split.id,
					percentage: split.percentage,
				})),
				totalAmount: formatAmount(total),
				documents,
				comments: comments.trim() || undefined,
			});
		},
		onSuccess: ({ emailSent }) => {
			if (emailSent) toast.success("Invoice request sent", project.ref);
			else toast.warn("Invoice request saved", "The email to Sales couldn't be sent. Let them know it's waiting.");
			onSubmitted();
		},
		onError: (e) =>
			toast.error("Couldn't send request", e instanceof Error ? e.message : "Please try again."),
	});

	if (!open) return null;

	const toggle = (s: InvoiceRequestSplit) => {
		if (isLocked(s)) return;
		setChecked((prev) => {
			const next = new Set(prev);
			if (next.has(s.id)) next.delete(s.id);
			else next.add(s.id);
			return next;
		});
	};

	const toggleItem = (v: string) => setItems((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));

	const addFiles = (list: FileList | null) => {
		if (!list?.length) return;
		const available = Math.max(0, MAX_ATTACHMENTS - files.length);
		const incoming = Array.from(list);
		setFiles((prev) => [...prev, ...incoming.slice(0, available)]);
		setFileErr(
			incoming.length > available ? `Only ${MAX_ATTACHMENTS} attachments can be added to a request.` : "",
		);
		if (inputRef.current) inputRef.current.value = "";
	};

	const canSubmit = selected.length > 0 && !mutation.isPending;

	function submit() {
		if (mutation.isPending) return;
		if (selected.length === 0) {
			toast.error("Select at least one item", "Tick the items you need before submitting.");
			return;
		}
		mutation.mutate();
	}

	return (
		<>
			{/* Scrim does not close the modal — close only via ✕ / Cancel. */}
			<div className="scrim" />
			<div className="modal modal-lg" role="dialog" aria-modal="true" aria-label="Invoice request">
				<div className="modal-head">
					<div style={{ minWidth: 0 }}>
						<div className="modal-title">Invoice request</div>
						<div className="modal-sub">
							{project.ref} · tick the billing splits to invoice
						</div>
					</div>
					<span style={{ flex: 1 }} />
					<button className="btn ghost sm" onClick={onClose} aria-label="Close" disabled={mutation.isPending}>
						✕
					</button>
				</div>

				<div className="modal-body" style={{ padding: 10 }}>
					{lines.length > 0 && (
						<div className="tasks-bar">
							<div className="board-search">
								<Search size={13} />
								<input
									className="inp bare"
									placeholder="Search order #, item or description"
									value={query}
									onChange={(e) => setQuery(e.target.value)}
								/>
								{query && (
									<button className="icon-btn xs" aria-label="Clear search" onClick={() => setQuery("")}>
										<X size={12} />
									</button>
								)}
							</div>
							<FilterDropdown
								label="Item"
								options={itemOptions}
								selected={items}
								onToggle={toggleItem}
								onClear={() => setItems([])}
							/>
							<label className="flex items-center gap-1.5 text-xs muted" style={{ whiteSpace: "nowrap" }}>
								<input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
								Show requested &amp; invoiced
							</label>
						</div>
					)}
					{isLoading ? (
						<div style={{ display: "grid", placeItems: "center", padding: 40 }}>
							<div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
						</div>
					) : isError ? (
						<div className="muted text-sm" style={{ padding: 24, textAlign: "center" }}>
							Couldn't load sales-order lines. Please try again.
						</div>
					) : lines.length === 0 ? (
						<div className="muted text-sm" style={{ padding: 24, textAlign: "center" }}>
							No billing splits are available to invoice for this project.
						</div>
					) : filtered.length === 0 ? (
						<div className="muted text-sm" style={{ padding: 24, textAlign: "center" }}>
							{showAll ? "No lines match your filters." : "No open splits match your filters."}
						</div>
					) : (
						<div className="overflow-x-auto">
							<table className="table">
								<thead>
									<tr>
										<th style={{ width: 40 }} />
										<th>Split</th>
										<th>Schedule</th>
										<th className="num">%</th>
										<th className="num">Amount</th>
										<th>Status</th>
									</tr>
								</thead>
								<tbody>
									{filtered.map(({ line, splits }) => (
										<LineRows key={line.id} line={line} splits={splits} checked={checked} onToggle={toggle} />
									))}
								</tbody>
							</table>
						</div>
					)}

					<div className="notes-body" style={{ borderTop: "1px solid var(--border)" }}>
						<label className="notes-block">
							<span className="notes-label">Additional comments</span>
							<textarea
								className="txta notes-textarea"
								rows={3}
								placeholder="Add context, billing instructions or approval notes…"
								value={comments}
								onChange={(e) => setComments(e.target.value)}
							/>
						</label>

						<div className="notes-block">
							<span className="notes-label">
								Attachments
								<em className="notes-count">
									{files.length}/{MAX_ATTACHMENTS} files
								</em>
							</span>
							<div
								className={`dropzone ${drag ? "over" : ""}`}
								onDragOver={(e) => {
									e.preventDefault();
									setDrag(true);
								}}
								onDragLeave={() => setDrag(false)}
								onDrop={(e) => {
									e.preventDefault();
									setDrag(false);
									addFiles(e.dataTransfer.files);
								}}
								onClick={() => inputRef.current?.click()}
								role="button"
								tabIndex={0}
								onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
							>
								<UploadCloud size={20} />
								<div>
									<strong>Drop attachments here</strong>
									<span className="notes-hint"> or click to browse — up to {MAX_ATTACHMENTS} files</span>
								</div>
							</div>
							<input
								ref={inputRef}
								type="file"
								multiple
								hidden
								accept={ATTACH_ACCEPT}
								onChange={(e) => addFiles(e.target.files)}
							/>
							{fileErr && <span className="notes-hint danger">{fileErr}</span>}
							{files.length > 0 && (
								<div className="attach-list">
									{files.map((f, i) => (
										<div className="attach-row" key={`${f.name}-${i}`}>
											<span className="attach-icon">
												<FileText size={16} />
											</span>
											<span className="attach-meta">
												<span className="attach-name">{f.name}</span>
												<span className="attach-sub">{fileSize(f.size)}</span>
											</span>
											<button
												className="btn ghost sm danger"
												aria-label={`Remove ${f.name}`}
												onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
											>
												<X size={14} />
											</button>
										</div>
									))}
								</div>
							)}
						</div>
					</div>
				</div>

				<div className="modal-foot">
					<span className="muted" style={{ fontSize: 13 }}>
						<Paperclip size={13} style={{ marginRight: 4, verticalAlign: -2 }} />
						{files.length} attachment{files.length === 1 ? "" : "s"} ·{" "}
						{selected.length} item{selected.length === 1 ? "" : "s"} selected · total{" "}
						<strong className="mono-tnum">{formatAmount(total)}</strong>
					</span>
					<span style={{ flex: 1 }} />
					<button className="btn" onClick={onClose} disabled={mutation.isPending}>
						Cancel
					</button>
					<button
						className="btn primary"
						disabled={mutation.isPending}
						style={!canSubmit ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
						onClick={submit}
					>
						{mutation.isPending ? "Sending…" : "Submit request"}
					</button>
				</div>
			</div>
		</>
	);
}

export default InvoiceRequestModal;
