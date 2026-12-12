// View-only modal for a related transaction. Opens when a Related Records row is
// clicked; all details come from GET_TRANSACTION_DETAILS (keyed by the row's
// transaction internal id). Renders header fields + the line-items table.
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Modal } from "@/components/overlays/Modal";
import { Empty, Icon } from "@/components/ui-kit";
import { getPurchaseRequestDetails, getTransactionDetails } from "@/lib/data-api";
import { formatAmount, getAPIurl } from "@/lib/utils";

function Field({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div>
			<div className="text-[11px] uppercase tracking-[0.04em] text-text-3">{label}</div>
			<div className="mt-0.5 text-sm text-text-1">{value || "—"}</div>
		</div>
	);
}

export function TransactionDetailsModal({
	transactionId,
	onClose,
	kind = "transaction",
}: {
	transactionId: string | null;
	onClose: () => void;
	/** "purchaseRequest" loads a purchase request (GET_PURCHASE_REQUEST_DETAILS) instead of a transaction. */
	kind?: "transaction" | "purchaseRequest";
}) {
	const open = !!transactionId;
	const isPurchaseRequest = kind === "purchaseRequest";

	const { data, isLoading, isError, error } = useQuery({
		queryKey: [isPurchaseRequest ? "purchase-request-details" : "transaction-details", transactionId],
		queryFn: () =>
			isPurchaseRequest
				? getPurchaseRequestDetails(transactionId as string)
				: getTransactionDetails(transactionId as string),
		enabled: open,
	});

	const items = data?.items ?? [];
	const isPurchaseOrder = data?.recordType === "purchaseorder";
	const isSalesOrder = data?.recordType === "salesorder";
	const isInvoice = data?.recordType === "invoice";
	const label = isPurchaseRequest ? "Purchase request" : "Transaction";

	// EXPORT_INVOICE_PDF streams the PDF (rendered with the invoice form's default template)
	// through exportCSVHandler / response.writeFile - same cookie-auth navigation as the heatmap export.
	const handleDownloadPdf = () => {
		const base = getAPIurl("data");
		if (!base || !transactionId) return; // no injected Suitelet URL (e.g. local dev without a backend)
		const url = new URL(base);
		url.searchParams.set("action", "EXPORT_INVOICE_PDF");
		url.searchParams.set("exportCSV", "T");
		url.searchParams.set("id", transactionId);
		window.open(url.toString(), "_blank");
	};

	return (
		<Modal
			open={open}
			onOpenChange={(o) => {
				if (!o) onClose();
			}}
			title={data?.ref ? `${label} ${data.ref}` : `${label} details`}
			description={data?.date || undefined}
			className="max-w-[900px]"
			footer={
				(isInvoice || isPurchaseOrder) ? (
					<button className="btn" onClick={handleDownloadPdf}>
						<Icon name="download" size={13} />
						Download PDF
					</button>
				) : undefined
			}
		>
			{isLoading && (
				<div className="flex items-center justify-center py-12">
					<div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
				</div>
			)}

			{isError && !isLoading && (
				<Empty
					icon="folder"
					title={`Couldn't load ${label.toLowerCase()}`}
					sub={error instanceof Error ? error.message : "Please try again."}
				/>
			)}

			{!isLoading && !isError && data && (
				<div className="flex flex-col gap-5">
					<div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
						<Field label="Reference" value={data.ref} />
						<Field label="Date" value={data.date} />
						<Field label="Currency" value={data.currency?.name} />
						<Field label="Project" value={data.project?.name} />
						<Field label="Name" value={data.entity?.name} />
					</div>

					<div>
						<div className="mb-2 text-[11px] font-medium uppercase tracking-[0.04em] text-text-3">
							Line items
						</div>
						<div className="overflow-x-auto rounded-md border border-border">
							<table className="w-full text-sm">
								<thead>
									<tr className="bg-bg-subtle text-left text-[11px] uppercase tracking-[0.04em] text-text-3">
										<th className="px-3 py-2 font-medium">Item</th>
										<th className="px-3 py-2 font-medium">Description</th>
										{!isPurchaseRequest && <th className="px-3 py-2 text-right font-medium">Invoiced</th>}
										<th className="px-3 py-2 text-right font-medium">Qty</th>
										<th className="px-3 py-2 font-medium">Unit</th>
										<th className="px-3 py-2 text-right font-medium">{isSalesOrder ? 'Selling Price' : 'Rate'}</th>
										<th className="px-3 py-2 text-right font-medium">Amount</th>
										<th className="px-3 py-2 text-right font-medium">VAT Amt</th>
										<th className="px-3 py-2 text-right font-medium">Gross</th>
										{isSalesOrder && (
											<>
												<th className="px-3 py-2 text-right font-medium">Unit Cost</th>
												<th className="px-3 py-2 text-right font-medium">Total Cost</th>
											</>
										)}
									</tr>
								</thead>
								<tbody className="divide-y divide-border">
									{items.map((li) => (
										<tr key={li.id}>
											<td className="whitespace-nowrap px-3 py-2 text-text-1">{li.item?.name || "—"}</td>
											<td className="max-w-[240px] px-3 py-2 text-text-2">{li.desc || "—"}</td>
											{!isPurchaseRequest && <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-text-1">{li.qtyInvoiced ?? 0}</td>}
											<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-text-1">{li.qty ?? 0}</td>
											<td className="whitespace-nowrap px-3 py-2 text-text-2 tabular-nums">{li.units.name}</td>
											<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-text-1">{formatAmount(li.rate)}</td>
											<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-text-1">{formatAmount(li.amount)}</td>
											<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-text-1">{formatAmount(li.taxAmount)}</td>
											<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-text-1">{formatAmount(li.grossAmount)}</td>
												{isSalesOrder && (
													<>
														<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-text-1">{formatAmount(li.estUnitCost ?? 0)}</td>
														<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-text-1">{formatAmount(li.estExtendedCost ?? 0)}</td>
													</>
												)}
										</tr>
									))}
									{items.length === 0 && (
										<tr>
											<td colSpan={(isSalesOrder ? 12 : 10) - (isPurchaseRequest ? 1 : 0)} className="px-3 py-8 text-center text-text-3">
												No line items.
											</td>
										</tr>
									)}
								</tbody>
							</table>
						</div>
					</div>
				</div>
			)}
		</Modal>
	);
}

export default TransactionDetailsModal;
