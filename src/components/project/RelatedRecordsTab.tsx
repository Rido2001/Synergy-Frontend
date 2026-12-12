// Project detail → "Related records" tab: the project's related transactions (vendor bills, expense
// reports, invoices, POs, sales orders) via GET_PROJECT_RELATED_RECORDS, server-paginated with a
// record-type filter, and its purchase requests via GET_PROJECT_PURCHASE_REQUESTS.
// PaginatedTable is presentational — this component owns the fetch.
import { useCallback, useState } from "react";
import { Icon, Tabs, Tag } from "@/components/ui-kit";
import PaginatedTable, {
	type ColumnDefinition,
	type FilterDefinition,
	type TableState,
} from "@/components/PaginatedTable";
import {
	getProjectInvoiceRequests,
	getProjectPurchaseRequests,
	getProjectRelatedRecords,
	type InvoiceRequestRow,
	type PurchaseRequestRow,
	type RelatedRecordRow,
} from "@/lib/data-api";
import { formatAmount, getAPIurl } from "@/lib/utils";
import { STATUS_COLOR } from "@/lib/status-color";
import { TransactionDetailsModal } from "@/components/project/TransactionDetailsModal";

const RECORD_TYPE_OPTIONS = [
	{ id: "VendBill", name: "Vendor Bill" },
	{ id: "ExpRept", name: "Expense Request" },
	{ id: "CustInvc", name: "Invoice" },
	{ id: "PurchOrd", name: "Purchase Order" },
	{ id: "SalesOrd", name: "Sales Order" },
	{ id: "CustCred", name: "Credit Note" },
];

const COLUMNS: ColumnDefinition<RelatedRecordRow>[] = [
	{ key: "date", header: "Date", render: (_, r) => r.date || "—" },
	{ key: "dueDate", header: "Due Date", render: (_, r) => r.dueDate || "—" },
	{ key: "type", header: "Type", render: (_, r) => r.type || "—" },
	{
		key: "ref",
		header: "Reference",
		className: "font-medium text-text-1 tabular-nums",
		render: (_, r) => r.ref || "—",
	},
	{ key: "name", header: "Name", render: (_, r) => r.name || "—" },
	{
		key: "memo",
		header: "Memo",
		className: "text-text-2 max-w-[280px] truncate",
		render: (_, r) => r.memo || "—",
	},
	{ key: "currency", header: "Currency", render: (_, r) => r.currency || "—" },
	{
		key: "transactionAmount",
		header: "Transaction Amount",
		className: "text-text-1 tabular-nums",
		render: (_, r) => formatAmount(r.transactionAmount),
	},
	{ key: "status", header: "Status", render: (_, r) => r?.status ? <Tag color={STATUS_COLOR[r?.status]}>{r.status}</Tag> : '' },
	{ key: "daysOverdue", header: "Days Overdue", render: (_, r) => r?.daysOverdue > 0 ? <span style={{ color: '#FF0000' }} >{r.daysOverdue}</span> : '' },
	{
		key: "baseAmount",
		header: "Base Amount",
		className: "text-text-1 tabular-nums",
		render: (_, r) => formatAmount(r.baseAmount),
	},
	{
		key: "pdf",
		header: "PDF",
		render: (_, r) =>
			(r.type === "Purchase Order" || r.type === "Invoice") ? (
				<button
					className="btn ghost sm"
					onClick={(e) => {
						e.stopPropagation(); // don't open the details modal
						openInvoicePdf(String(r.id));
					}}
				>
					<Icon name="download" size={13} />
					PDF
				</button>
			) : "",
	},
];

const REQ_COLUMNS: ColumnDefinition<PurchaseRequestRow>[] = [
	{ key: "date", header: "Date", render: (_, r) => r.date || "—" },
	{
		key: "ref",
		header: "Reference",
		className: "font-medium text-text-1 tabular-nums",
		render: (_, r) => r.ref || "—",
	},
	{
		key: "comment",
		header: "Comment",
		className: "text-text-2 max-w-[280px] truncate",
		render: (_, r) => r.memo || "—",
	},
	{ key: "currency", header: "Currency", render: (_, r) => r.currency || "—" },
	{
		key: "amount",
		header: "Amount",
		className: "text-text-1 tabular-nums",
		render: (_, r) => formatAmount(r.amount),
	},
	{ key: "status", header: "Status", render: (_, r) => r?.status ? <Tag color={STATUS_COLOR[r?.status]}>{r.status}</Tag> : '' },
	{ key: "lastModifiedBy", header: "Last Modified By", render: (_, r) => r.lastModifiedBy || "—" },
	{
		key: "lastModifiedDate",
		header: "Last Modified Date",
		className: "font-medium text-text-1 tabular-nums",
		render: (_, r) => r.lastModifiedDate || "—",
	}
];

const INVOICE_REQ_COLUMNS: ColumnDefinition<InvoiceRequestRow>[] = [
	{
		key: "soRef",
		header: "Sales Order",
		className: "font-medium text-text-1 tabular-nums",
		render: (_, r) => r.soRef || "—",
	},
	{ key: "requested", header: "Requested", render: (_, r) => (r.requested ? "Yes" : "—") },
	{ key: "item", header: "Item", render: (_, r) => r.item || "—" },
	{ key: "description", header: "Description", render: (_, r) => r.description || "—" },
	{
		key: "percentage",
		header: "Percentage",
		render: (_, r) => (
			<span title={r.schedule || undefined}>
				{r.percentage || "—"}
				{r.sequence ? <span className="text-text-3"> · installment {r.sequence}</span> : null}
			</span>
		),
	},
	{
		key: "amount",
		header: "Amount",
		className: "text-text-1 tabular-nums",
		render: (_, r) => formatAmount(r.amount),
	},
	{ key: "status", header: "Status", render: (_, r) => r?.status ? <Tag color={STATUS_COLOR[r?.status]}>{r.status}</Tag> : '' },
	{
		key: "invoice",
		header: "Invoice",
		className: "font-medium text-text-1 tabular-nums",
		render: (_, r) => r.invoice || "—",
	},
];

function openInvoicePdf(id: string) {
	const base = getAPIurl("data");
	if (!base) return; // no injected Suitelet URL (e.g. local dev without a backend)
	const url = new URL(base);
	url.searchParams.set("action", "EXPORT_INVOICE_PDF");
	url.searchParams.set("exportCSV", "T");
	url.searchParams.set("id", id);
	window.open(url.toString(), "_blank");
}

export function RelatedRecordsTab({ projectId }: { projectId: string }) {
	const [data, setData] = useState<RelatedRecordRow[]>([]);
	const [totalCount, setTotalCount] = useState(0);
	const [loading, setLoading] = useState(false);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [tab, setTab] = useState("transaction");

	// Purchase requests have their own list and details
	const [prData, setPrData] = useState<PurchaseRequestRow[]>([]);
	const [prTotalCount, setPrTotalCount] = useState(0);
	const [prLoading, setPrLoading] = useState(false);
	const [selectedPrId, setSelectedPrId] = useState<string | null>(null);

	// Invoice requests have their own list and details
	const [invReqData, setInvReqData] = useState<InvoiceRequestRow[]>([]);
	const [invReqTotalCount, setInvReqTotalCount] = useState(0);
	const [invReqLoading, setInvReqLoading] = useState(false);

	const handleInvReqStateChange = useCallback(
		async (state: TableState) => {
			setInvReqLoading(true);
			try {
				const res = await getProjectInvoiceRequests({
					page: state.page,
					pageSize: state.pageSize,
					search: state.search || undefined,
					projectId,
				});
				setInvReqData(res.data);
				setInvReqTotalCount(res.totalCount);
			} catch {
				setInvReqData([]);
				setInvReqTotalCount(0);
			} finally {
				setInvReqLoading(false);
			}
		},
		[projectId],
	);

	const handlePrStateChange = useCallback(
		async (state: TableState) => {
			setPrLoading(true);
			try {
				const res = await getProjectPurchaseRequests({
					page: state.page,
					pageSize: state.pageSize,
					search: state.search || undefined,
					projectId,
				});
				setPrData(res.data);
				setPrTotalCount(res.totalCount);
			} catch {
				setPrData([]);
				setPrTotalCount(0);
			} finally {
				setPrLoading(false);
			}
		},
		[projectId],
	);

	const handleStateChange = useCallback(
		async (state: TableState) => {
			setLoading(true);
			try {
				const res = await getProjectRelatedRecords({
					page: state.page,
					pageSize: state.pageSize,
					search: state.search || undefined,
					projectId,
					type: state.filters.type || undefined,
				});
				setData(res.data);
				setTotalCount(res.totalCount);
			} catch {
				setData([]);
				setTotalCount(0);
			} finally {
				setLoading(false);
			}
		},
		[projectId],
	);

	const filters: FilterDefinition[] = [
		{ key: "type", label: "Record type", options: RECORD_TYPE_OPTIONS },
	];

	return (
		<>
			<Tabs
				value={tab}
				onChange={setTab}
				tabs={[
					{ id: "transaction", label: "Transactions" },
					{ id: "purchase-req", label: "Purchase Requests" },
					{ id: "invoice-req", label: "Invoice Requests" }
				]}
			/>

			<div className="page-body">
				{tab === "transaction" && (
					<PaginatedTable
						data={data}
						totalCount={totalCount}
						columns={COLUMNS}
						filters={filters}
						searchKeys={["ref"]}
						searchPlaceholder="Search by document number…"
						loading={loading}
						onStateChange={handleStateChange}
						onRowClick={(row) => setSelectedId(String(row.id))}
						isRowClickable={(row) => !!row.id}
					/>
				)}
				{tab === "purchase-req" && (
					<PaginatedTable
						data={prData}
						totalCount={prTotalCount}
						columns={REQ_COLUMNS}
						searchKeys={["ref"]}
						searchPlaceholder="Search by request number…"
						loading={prLoading}
						onStateChange={handlePrStateChange}
						onRowClick={(row) => setSelectedPrId(String(row.id))}
						isRowClickable={(row) => !!row.id}
					/>
				)}
				{tab === "invoice-req" && (
					<PaginatedTable
						data={invReqData}
						totalCount={invReqTotalCount}
						columns={INVOICE_REQ_COLUMNS}
						searchKeys={["ref"]}
						searchPlaceholder="Search by sales order or item…"
						loading={invReqLoading}
						onStateChange={handleInvReqStateChange}
					/>
				)}

				<TransactionDetailsModal transactionId={selectedId} onClose={() => setSelectedId(null)} />
				<TransactionDetailsModal
					kind="purchaseRequest"
					transactionId={selectedPrId}
					onClose={() => setSelectedPrId(null)}
				/>
			</div>
		</>
	);
}

export default RelatedRecordsTab;
