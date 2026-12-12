// Purchase request modal: lists the project's open purchase-order lines (GET_PURCHASE_REQUEST_LINES),
// lets the user tick items + set quantities, add comments/attachments, and emails the request
// (SEND_PURCHASE_REQUEST_EMAIL). Adapted from the fixture prototype — real data + in-modal submit.
import { useEffect, useMemo, useRef, useState } from "react";
import { Paperclip, UploadCloud, X, FileText } from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { fileSize, formatAmount } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { getPurchaseRequestLines, sendPurchaseRequestEmail } from "@/lib/data-api";

const MAX_ATTACHMENTS = 5;
// Restricted to the MIME types the backend can store (helpers.MIME_TYPE).
const ATTACH_ACCEPT = ".pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg";

/** Read a File to raw base64 (no `data:` prefix) — the shape SEND_PURCHASE_REQUEST_EMAIL expects. */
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

export function PurchaseRequestModal({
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
	const [qty, setQty] = useState<Record<string, number>>({});
	const [qtyDraft, setQtyDraft] = useState<Record<string, string>>({});
	const [comments, setComments] = useState("");
	const [files, setFiles] = useState<File[]>([]);
	const [fileErr, setFileErr] = useState("");
	const [drag, setDrag] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (open) {
			setChecked(new Set());
			setQty({});
			setQtyDraft({});
			setComments("");
			setFiles([]);
			setFileErr("");
			setDrag(false);
			if (inputRef.current) inputRef.current.value = "";
		}
	}, [open]);

	const { data: lines = [], isLoading, isError } = useQuery({
		queryKey: ["purchase-request-lines", project.id],
		queryFn: () => getPurchaseRequestLines(project.id),
		enabled: open && !!project.id,
	});

	const qtyOf = (id: string, qtyLeft: number) => Math.min(qtyLeft, Math.max(0.01, qty[id] ?? 1));

	const selected = useMemo(
		() => lines.filter((l) => checked.has(l.id)).map((l) => ({ line: l, qty: qtyOf(l.id, l.qtyLeft) })),
		[lines, checked, qty],
	);
	const total = selected.reduce((s, { line, qty }) => s + qty * line.unitPrice, 0);

	const mutation = useMutation({
		mutationFn: async () => {
			const documents = files.length
				? await Promise.all(
						files.map(async (f) => ({
							name: f.name,
							type: f.type,
							base64: await readAsBase64(f),
							category: "Purchase Request",
						})),
					)
				: undefined;
			return sendPurchaseRequestEmail({
				project: { id: project.id, name: project.name },
				projectName: project.name,
				items: selected.map(({ line, qty }) => ({
					id: line.id,
					tranLineId: line.tranLineId,
					tranId: line.tranId,
					vendor: line.vendor,
					item: line.item,
					skuPartNumber: line.skuPartNumber,
					description: line.description,
					department: line.department,
					class: line.class,
					location: line.location,
					activityCode: line.activityCode,
					country: line.country,
					taxSchedule: line.taxSchedule,
					subsidiary: line.subsidiary,
					applyWhTax: line.applyWhTax,
					whTaxCode: line.whTaxCode,
					whTaxRate: line.whTaxRate,
					qty,
					unitPrice: line.unitPrice,
					amount: qty * line.unitPrice,
				})),
				totalAmount: formatAmount(total),
				documents,
				comments: comments.trim() || undefined,
			});
		},
		onSuccess: () => {
			toast.success("Purchase request sent", project.ref);
			onSubmitted();
		},
		onError: (e) =>
			toast.error("Couldn't send request", e instanceof Error ? e.message : "Please try again."),
	});

	if (!open) return null;

	const toggle = (id: string) =>
		setChecked((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});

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
			<div className="modal modal-lg" role="dialog" aria-modal="true" aria-label="Purchase request">
				<div className="modal-head">
					<div style={{ minWidth: 0 }}>
						<div className="modal-title">Purchase request</div>
						<div className="modal-sub">
							{project.ref} · tick the items you need and set a quantity for each
						</div>
					</div>
					<span style={{ flex: 1 }} />
					<button className="btn ghost sm" onClick={onClose} aria-label="Close" disabled={mutation.isPending}>
						✕
					</button>
				</div>

				<div className="modal-body" style={{ padding: 10 }}>
					{isLoading ? (
						<div style={{ display: "grid", placeItems: "center", padding: 40 }}>
							<div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
						</div>
					) : isError ? (
						<div className="muted text-sm" style={{ padding: 24, textAlign: "center" }}>
							Couldn't load purchase-request lines. Please try again.
						</div>
					) : lines.length === 0 ? (
						<div className="muted text-sm" style={{ padding: 24, textAlign: "center" }}>
							No open purchase-request lines are available to request for this project.
						</div>
					) : (
						<div style={{ overflowX: 'auto' }}>
							<table className="table">
								<thead>
									<tr>
										<th style={{ width: 40 }} />
										<th>Item</th>
										<th>Description</th>
										<th className="num">Unit price</th>
										<th className="num">Available</th>
										<th style={{ width: 110 }} className="num">
											Qty
										</th>
										<th className="num">Line total</th>
									</tr>
								</thead>
								<tbody>
									{lines.map((l) => {
										const on = checked.has(l.id);
										const q = qtyOf(l.id, l.qtyLeft);
										return (
											<tr
												key={l.id}
												onClick={() => toggle(l.id)}
												style={{ cursor: "pointer", opacity: on ? 1 : 0.75 }}
											>
												<td onClick={(e) => e.stopPropagation()}>
													<input
														type="checkbox"
														checked={on}
														onChange={() => toggle(l.id)}
														aria-label={`Select ${l.item.name}`}
													/>
												</td>
												<td className={on ? "strong" : ""}>{l.item.name}</td>
												<td className="muted">{l.description || "—"}</td>
												<td className="num mono-tnum muted">{formatAmount(l.unitPrice)}</td>
												<td className="num mono-tnum muted">{l.qtyLeft}</td>
												<td className="num" onClick={(e) => e.stopPropagation()}>
													<input
														type="number"
														className="inp"
														style={{ width: 84, textAlign: "right" }}
														min={0.01}
														step={0.01}
														max={l.qtyLeft}
														disabled={!on}
														value={qtyDraft[l.id] ?? q}
														onBlur={() =>
															setQtyDraft((prev) => {
																const { [l.id]: _drop, ...rest } = prev;
																return rest;
															})
														}
														onChange={(e) => {
															const raw = e.target.value;
															setQtyDraft((prev) => ({ ...prev, [l.id]: raw }));
															setQty((prev) => ({
																...prev,
																[l.id]: Math.min(l.qtyLeft, Math.max(0.01, Number(raw) || 0.01)),
															}));
														}}
														aria-label={`Quantity for ${l.item.name}`}
													/>
												</td>
												<td className="num mono-tnum">{on ? formatAmount(q * l.unitPrice) : "—"}</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					)}

					<div className="notes-body mt-2" style={{ borderTop: "1px solid var(--border)" }}>
						<label className="notes-block">
							<span className="notes-label">Additional comments</span>
							<textarea
								className="txta notes-textarea"
								rows={3}
								placeholder="Add context, delivery instructions or approval notes…"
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

export default PurchaseRequestModal;
