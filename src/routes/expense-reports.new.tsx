// Create Expense Report — dedicated page. Header (subsidiary / purpose / date / currency)
// + repeatable expense lines. Every dropdown is the app's SearchDropdown, wired to the
// real backend; currency defaults from the selected subsidiary, and the per-line
// category / class / department / location lookups are scoped to that subsidiary.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { PageHead, Icon, Card, Empty } from "@/components/ui-kit";
import AttachmentPicker, { readAsBase64 } from "@/components/AttachmentPicker";
import { FileAttachments } from "@/components/FileAttachments";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { formatAmount } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { required } from "@/lib/validation";
import { useFormValidation } from "@/hooks/useFormValidation";
import {
	createExpenseReport,
	getExpenseReport,
	getCurrencies,
	getExpenseCategories,
	getAssignedProjects,
	getDepartments,
	getMyDepartment,
	type CreateExpenseReportInput,
	type NamedRef,
} from "@/lib/data-api";

interface LineRow {
	key: number;
	category: NamedRef;
	/** Defaults to the employee's department; required. */
	department: NamedRef;
	amount: string;
	memo: string;
}

interface HeaderForm {
	subsidiary: NamedRef;
	currency: NamedRef;
	project: NamedRef;
	purpose: string;
	date: string;
}

const HEADER_SCHEMA = {
	subsidiary: required("Select a subsidiary"),
	currency: required("Select a currency"),
	project: required("Select a project"),
	purpose: required("Purpose is required"),
	date: required("Date is required"),
};

const blank = (): NamedRef => ({ id: "", name: "" });
let rowSeq = 0;
const blankRow = (department?: NamedRef | null): LineRow => ({
	key: ++rowSeq,
	category: blank(),
	department: department ? { id: department.id, name: department.name } : blank(),
	amount: "",
	memo: ""
});

const toItem = (r: NamedRef): DropdownItem => ({ id: r.id, name: r.name });
const amountValid = (v: string) => v.trim() !== "" && !Number.isNaN(Number(v)) && Number(v) > 0;
const LINES_HINT = "Each line needs a category, a department and a valid amount.";

// Receipts / supporting files (type checks + picker live in AttachmentPicker).
const MAX_ATTACHMENTS = 5;

export default function CreateExpenseReport() {
	const navigate = useNavigate();
	const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

	// When a route :id is present we're editing an existing (rejected) report: load it,
	// prefill the form, and resubmit through the same CREATE_EXPENSE_REPORTS action (which
	// resets it to Pending Approval server-side).
	const { id: editId } = useParams();
	const editing = !!editId;
	const editQuery = useQuery({
		queryKey: ["expense-report", editId],
		queryFn: () => getExpenseReport(editId!),
		enabled: editing,
		retry: false,
	});

	const [form, setForm] = useState<HeaderForm>({
		subsidiary: blank(),
		currency: blank(),
		project: blank(),
		purpose: "",
		date: today,
	});
	const [lines, setLines] = useState<LineRow[]>([blankRow()]);
	// The employee's department: the default on every line (the user can pick another)
	const myDepartmentQuery = useQuery({ queryKey: ["my-department"], queryFn: () => getMyDepartment(), staleTime: 1000 * 60 * 10 });
	const defaultDepartment = myDepartmentQuery.data ?? null;
	// Internal project: every line uses the project's department and it can't be changed (backend enforces it too)
	const [lockedDept, setLockedDept] = useState<NamedRef | null>(null);
	const lineDefault = lockedDept ?? defaultDepartment;
	const [touchedRows, setTouchedRows] = useState<Set<number>>(new Set());
	const [activeId, setActiveId] = useState<number | null>(null);
	const [files, setFiles] = useState<File[]>([]);

	// Prefill once from the loaded report. Set state directly (not via onSubsidiarySelect,
	// whose reset logic would wipe the prefilled lines).
	const prefilledRef = useRef(false);
	useEffect(() => {
		const d = editQuery.data;
		if (!editing || prefilledRef.current || !d) return;
		prefilledRef.current = true;
		setForm({
			subsidiary: { id: d.subsidiary?.id ?? "", name: d.subsidiary?.name ?? "" },
			currency: { id: d.currency?.id ?? "", name: d.currency?.name ?? "" },
			project: { id: d.project?.id ?? "", name: d.project?.name ?? "" },
			purpose: d.purpose ?? "",
			date: d.date || today,
		});
		setLines(
			d.lines.length
				? d.lines.map((l) => ({
					key: ++rowSeq,
					category: { id: l.category?.id ?? "", name: l.category?.name ?? "" },
					department: { id: l.department?.id ?? "", name: l.department?.name ?? "" },
					amount: l.amount != null ? String(l.amount) : "",
					memo: l.memo ?? ""
				}))
				: [blankRow()],
		);
		const internalDeptId = d.project?.internalDepartment;
		if (internalDeptId) {
			const name = d.lines.find((l) => l.department?.id === internalDeptId)?.department?.name ?? "";
			setLockedDept({ id: internalDeptId, name });
		}
	}, [editing, editQuery.data, today]);

	// Lines still without a department take the employee's when it (or the report being edited) loads.
	// Runs after the prefill above; a department the user clears later is not refilled.
	useEffect(() => {
		if (!lineDefault) return;
		setLines((prev) =>
			prev.some((l) => !l.department.id)
				? prev.map((l) => (l.department.id ? l : { ...l, department: { id: lineDefault.id, name: lineDefault.name } }))
				: prev,
		);
	}, [lineDefault, editQuery.data]);

	const validation = useFormValidation(form, HEADER_SCHEMA);

	const total = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
	const linesValid =
		lines.length > 0 && lines.every((l) => !!l.category.id && !!l.department.id && amountValid(l.amount));
	const mutation = useMutation({
		mutationFn: async (input: CreateExpenseReportInput) => {
			const documents = files.length
				? await Promise.all(
					files.map(async (f) => ({ name: f.name, type: f.type, base64: await readAsBase64(f) })),
				)
				: undefined;
			return createExpenseReport({ ...input, documents });
		},
		onSuccess: (res) => {
			if (editing) {
				toast.success("Expense request resubmitted", "It's back in the approval queue.");
				navigate(`/expense-reports/${editId}`);
			} else {
				toast.success("Expense request created", res.ref ? `Ref ${res.ref}` : undefined);
				navigate("/expense-reports");
			}
		},
		onError: (err) => {
			toast.error(
				editing ? "Couldn't resubmit expense request" : "Couldn't create expense request",
				err instanceof Error ? err.message : "Please try again.",
			);
		},
	});
	const canSubmit = validation.valid && linesValid && !mutation.isPending;

	function field<K extends keyof HeaderForm>(k: K, v: HeaderForm[K]) {
		setForm((prev) => ({ ...prev, [k]: v }));
		validation.touch(k);
	}

	function touchRow(key: number) {
		setTouchedRows((s) => (s.has(key) ? s : new Set(s).add(key)));
	}
	function updateRow(key: number, patch: Partial<LineRow>) {
		setLines((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
		touchRow(key);
	}
	function addRow() {
		setLines((prev) => [...prev, blankRow(lineDefault)]);
	}
	function insertAfter(key: number) {
		const row = blankRow(lineDefault);
		setLines((prev) => {
			const idx = prev.findIndex((r) => r.key === key);
			return idx === -1
				? [...prev, row]
				: [...prev.slice(0, idx + 1), row, ...prev.slice(idx + 1)];
		});
		setActiveId(row.key);
	}
	function removeRow(key: number) {
		setLines((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
		setActiveId((id) => (id === key ? null : id));
	}


	const fetchCategories = (q: string) => getExpenseCategories({ subsidiary: form?.subsidiary?.id || '', q: q.trim() || undefined }).then((r) => r.map(toItem));
	const fetchCurrencies = (q: string) => getCurrencies(q.trim() || undefined).then((r) => r.map(toItem));
	const fetchDepartments = (q: string) =>
		getDepartments({ subsidiary: form.subsidiary.id || undefined, q: q.trim() || undefined, fetchAll: true }).then((r) => r.map(toItem));
	const fetchProjects = (q: string) => getAssignedProjects(q.trim()).then((r) => r);

	function submit() {
		if (!canSubmit) {
			validation.touchAll();
			setTouchedRows(new Set(lines.map((r) => r.key)));
			if (!linesValid) toast.error("Fix the expense lines", LINES_HINT);
			return;
		}
		const input: CreateExpenseReportInput = {
			// Always sent so create + edit POST an identical shape; "" means create (backend treats a falsy id as create).
			id: editing && editId ? editId : "",
			currency: form.currency.id,
			currencySymbol: form.currency.name,
			project: form.project,
			purpose: form.purpose.trim(),
			date: form.date,
			lines: lines.map((l) => ({
				category: l.category.id,
				department: l.department.id,
				amount: Number(l.amount) || 0,
				memo: l.memo.trim() || undefined,
			})),
		};
		mutation.mutate(input);
	}

	if (editing && editQuery.isLoading) {
		return (
			<div style={{ display: "grid", placeItems: "center", height: "60vh" }}>
				<div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
			</div>
		);
	}

	if (editing && (editQuery.isError || !editQuery.data)) {
		return (
			<div className="page-body">
				<Card>
					<Empty
						icon="dollar"
						title="Expense request not found"
						sub="We couldn't load this expense request to edit. It may have been removed or is outside your access."
					/>
				</Card>
			</div>
		);
	}

	return (
		<>
			<PageHead
				crumbs={["Expense Requests"]}
				title={editing ? "Edit Expense Request" : "New Expense Request"}
				subtitle={
					editing
						? "Update the details and resubmit for approval"
						: "Create an expense request and submit it for approval"
				}
			/>

			<div className="page-body">
				{/* Header details */}
				<div className="card" style={{ marginBottom: 16 }}>
					<div className="card-head">
						<div className="card-title">Expense request details</div>
					</div>
					<div className="card-pad">
						<div className="form-grid" style={{ gridTemplateColumns: "repeat(3, 1fr)", gap: 14 }}>
							<label className="field" style={{ gridColumn: "span 1" }}>
								<span className="field-label">Project *</span>
								<SearchDropdown
									queryKey="er-project"
									size="sm"
									placeholder="Select project…"
									refetchAllOnOpen
									fetchFn={fetchProjects}
									value={form.project.name || undefined}
									error={!!validation.errorFor("project")}
									onSelect={(item) => {
										if (!item) return;
										const subsidiary = (item as any).subsidiary;
										const currency = (item as any).currency;
										const internalDept: NamedRef | null = (item as any).internalDepartment ?? null;
										// Internal project → all lines take its department; leaving one → back to the employee's
										const nextDept = internalDept ?? (lockedDept ? defaultDepartment : null);
										if (nextDept) setLines((prev) => prev.map((l) => ({ ...l, department: { id: nextDept.id, name: nextDept.name } })));
										setLockedDept(internalDept);

										setForm((prev) => ({
											...prev,
											currency: { id: String(currency.id), name: currency.name },
											subsidiary: { id: String(subsidiary.id), name: subsidiary.name },
											project: { id: String(item.id), name: item.name },
										}));
									}}
								/>
								<FieldError msg={validation.errorFor("project")} />
							</label>


							<label className="field" style={{ gridColumn: "span 1" }}>
								<span className="field-label">Date *</span>
								<input
									className="inp"
									type="date"
									value={form.date}
									onChange={(e) => field("date", e.target.value)}
								/>
								<FieldError msg={validation.errorFor("date")} />
							</label>

							<label className="field" style={{ gridColumn: "span 1" }}>
								<span className="field-label">Currency *</span>
								<SearchDropdown
									queryKey="er-currency"
									size="sm"
									placeholder="Select currency…"
									fetchFn={fetchCurrencies}
									value={form.currency.name || undefined}
									error={!!validation.errorFor("currency")}
									onSelect={(item) =>
										field("currency", item ? { id: String(item.id), name: item.name } : blank())
									}
								/>
								<FieldError msg={validation.errorFor("currency")} />
							</label>

							<label className="field" style={{ gridColumn: "span 1" }}>
								<span className="field-label">Purpose *</span>
								<input
									className="inp"
									placeholder="e.g. Client workshop in London"
									value={form.purpose}
									onChange={(e) => field("purpose", e.target.value)}
								/>
								<FieldError msg={validation.errorFor("purpose")} />
							</label>
						</div>
					</div>
				</div>

				{/* Attachments */}
				<div className="card" style={{ marginBottom: 16 }}>
					<div className="card-head">
						<div>
							<div className="card-title">Attachments</div>
							<div className="card-sub">
								Receipts or supporting files{files.length ? ` — ${files.length}/${MAX_ATTACHMENTS}` : ""}
							</div>
						</div>
					</div>
					<div className="card-pad">
						{editing && (editQuery.data?.attachments?.length ?? 0) > 0 && (
							<div style={{ marginBottom: 12 }}>
								<div className="field-label" style={{ marginBottom: 6 }}>
									Current attachments
								</div>
								<FileAttachments
									attachments={editQuery.data!.attachments!}
									title="Attachments"
									emptyTitle="No attachments"
								/>
							</div>
						)}
						<AttachmentPicker files={files} onChange={setFiles} max={MAX_ATTACHMENTS} />
					</div>
				</div>

				{/* Line items */}
				<div className="card">
					<div className="card-head">
						<div>
							<div className="card-title">Expense lines</div>
							<div className="card-sub">
								{lines.length} line{lines.length === 1 ? "" : "s"}
								{lockedDept && " · Internal project: department is set from the project"}
							</div>
						</div>
						<button className="btn sm" onClick={addRow}>
							<Icon name="plus" size={12} />
							Add line
						</button>
					</div>

					<div className="exp-table-wrap">
						<table className="table exp-table">
							<thead>
								<tr>
									<th style={{ minWidth: 180 }}>Category *</th>
									<th style={{ minWidth: 180 }}>Department *</th>
									<th style={{ minWidth: 110 }}>Amount *</th>
									<th style={{ minWidth: 180 }}>Memo</th>
								</tr>
							</thead>
							<tbody>
								{lines.map((row) => {
									const touched = touchedRows.has(row.key);
									const catErr = touched && !row.category.id;
									const deptErr = touched && !row.department.id;
									const amtErr = touched && !amountValid(row.amount);
									return (
										<Fragment key={row.key}>
											<tr onFocusCapture={() => setActiveId(row.key)}>
												<td>
													<SearchDropdown
														key={`cat-${row.key}-${form.subsidiary.id}`}
														queryKey={`er-cat-${row.key}-${form.subsidiary.id}`}
														size="sm"
														placeholder={form.subsidiary.id ? "Category…" : "Select subsidiary first"}
														fetchFn={fetchCategories}
														value={row.category.name || undefined}
														error={catErr}
														onSelect={(item) =>
															updateRow(row.key, { category: item ? { id: String(item.id), name: item.name } : blank(), memo: item?.description || row.memo })
														}
													/>
												</td>
												<td>
													<SearchDropdown
														key={`dept-${row.key}-${form.subsidiary.id}`}
														queryKey={`er-dept-${form.subsidiary.id}`}
														size="sm"
														placeholder="Department…"
														disabled={!!lockedDept}
														refetchAllOnOpen
														fetchFn={fetchDepartments}
														value={row.department.name || undefined}
														error={deptErr}
														onSelect={(item) =>
															updateRow(row.key, { department: item ? { id: String(item.id), name: item.name } : blank() })
														}
													/>
												</td>
												<td>
													<input
														className="inp num-inp"
														type="number"
														min={0}
														step="0.01"
														placeholder="0.00"
														value={row.amount}
														onChange={(e) => updateRow(row.key, { amount: e.target.value })}
														style={amtErr ? { borderColor: "var(--red)" } : undefined}
													/>
												</td>
												<td>
													<input
														className="inp"
														placeholder="Memo"
														value={row.memo}
														onChange={(e) => updateRow(row.key, { memo: e.target.value })}
													/>
												</td>
											</tr>
											{activeId === row.key && (
												<tr className="row-actions-row">
													<td colSpan={6}>
														<div className="row-actions">
															<button className="btn sm" onClick={() => insertAfter(row.key)}>
																<Icon name="plus" size={12} />
																Add
															</button>
															<span className="row-actions-sep" />
															<button className="btn ghost sm" onClick={() => setActiveId(null)}>
																Cancel
															</button>
															<span className="spacer" />
															<button
																className="btn ghost sm danger"
																onClick={() => removeRow(row.key)}
																disabled={lines.length === 1}
															>
																<Icon name="close" size={12} />
																Remove
															</button>
														</div>
													</td>
												</tr>
											)}
										</Fragment>
									);
								})}
							</tbody>
						</table>
					</div>

					{/* Footer */}
					<div
						style={{
							display: "flex",
							alignItems: "center",
							gap: 10,
							padding: "12px 14px",
							background: "var(--bg-subtle)",
						}}
					>
						<span className="muted text-xs">{LINES_HINT}</span>
						<span className="spacer" />
						<span className="strong mono-tnum">
							Total: {formatAmount(total)} {form.currency.name}
						</span>
						<button
							className="btn primary"
							onClick={submit}
							disabled={mutation.isPending}
							style={!canSubmit ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
						>
							{editing
								? mutation.isPending
									? "Resubmitting…"
									: "Resubmit expense request"
								: mutation.isPending
									? "Submitting…"
									: "Submit expense request"}
						</button>
					</div>
				</div>
			</div>
		</>
	);
}

function FieldError({ msg }: { msg?: string }) {
	if (!msg) return null;
	return (
		<div className="text-xs" style={{ marginTop: 4, color: "var(--red)" }}>
			{msg}
		</div>
	);
}
