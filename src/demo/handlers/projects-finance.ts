// Project money records: related transactions and their details, purchase requests, sales-order
// billing splits and the purchase / invoice request flows.
import type {
  InvoiceRequestRow,
  NamedRef,
  PurchaseRequestLine,
  PurchaseRequestRow,
  RelatedRecordRow,
  TransactionDetails,
  TransactionLineItem,
} from "@/lib/data-api";
import { TODAY, addDays, fmtDmy } from "../clock";
import {
  VAT,
  W,
  customerRef,
  nextId,
  personRef,
  type Project,
  type SoLine,
} from "../world";
import { daysOverdue, openAmount } from "../world/metrics";
import { addFiles } from "./projects-files";
import { VAT_CODE, notFound, pctText, projectRef, round2, scopedProject, writeBlocked } from "./projects-common";
import { SO_LINE_COST } from "./projects-wbs";
import { fail, matches, ok, paginate, type HandlerMap } from "./types";

const TYPE_LABEL: Record<string, string> = {
  SalesOrd: "Sales Order",
  CustInvc: "Invoice",
  PurchOrd: "Purchase Order",
  VendBill: "Bill",
  ExpRept: "Expense Report",
};
const RECORD_TYPE: Record<string, string> = {
  SalesOrd: "salesorder",
  CustInvc: "invoice",
  PurchOrd: "purchaseorder",
  VendBill: "vendorbill",
  ExpRept: "expensereport",
};
const EXPENSE_STATUS = { 1: "Pending Supervisor Approval", 2: "Approved by Accounting", 3: "Rejected by Supervisor" };
const SAR: NamedRef = { id: "1", name: "SAR" };
const NONE: NamedRef = { id: "", name: "" };
const SUBCONTRACT_ITEM: NamedRef = { id: "507", name: "Subcontractor Services" };

interface Tx {
  id: string;
  type: string;
  ref: string;
  date: string;
  dueDate: string;
  entity: NamedRef;
  memo: string;
  status: string;
  gross: number;
  daysOverdue: number;
  items: TransactionLineItem[];
}

function item(id: string, it: NamedRef, desc: string, qty: number, amount: number, extra: Partial<TransactionLineItem> = {}): TransactionLineItem {
  const taxAmount = round2(amount * VAT);
  return { id, desc, item: it, qty, qtyInvoiced: 0, rate: qty ? round2(amount / qty) : 0, amount, taxAmount, grossAmount: amount + taxAmount, taxCodes: VAT_CODE, units: NONE, ...extra };
}

/** Vendor bills are derived from the billed part of each purchase order. */
const billId = (poId: string) => String(Number(poId) + 1000);
const soLines = (projectId: string) => W.salesOrders.filter((s) => s.projectId === projectId).flatMap((s) => s.lines);
const resoldItem = (projectId: string) => soLines(projectId).find((l) => l.agent)?.item ?? SUBCONTRACT_ITEM;

/** Every related transaction of a project, as GET_PROJECT_RELATED_RECORDS / GET_TRANSACTION_DETAILS see it. */
function transactionsOf(p: Project): Tx[] {
  const out: Tx[] = [];
  const customer = customerRef(p);
  for (const so of W.salesOrders.filter((s) => s.projectId === p.id)) {
    const net = so.lines.reduce((s, l) => s + l.amount, 0);
    const invoicedPct = (l: SoLine) => l.splits.filter((x) => x.status === "Invoiced").reduce((s, x) => s + x.pct, 0);
    out.push({
      id: so.id, type: "SalesOrd", ref: so.ref, date: so.date, dueDate: "", entity: customer, memo: p.opportunity,
      status: so.lines.every((l) => l.splits.every((x) => x.status === "Invoiced")) ? "Billed" : "Pending Billing",
      gross: round2(net * (1 + VAT)), daysOverdue: 0,
      items: so.lines.map((l) => {
        const cost = SO_LINE_COST.get(l.id) ?? 0;
        return item(l.id, l.item, l.description, l.qty, l.amount, {
          qtyInvoiced: round2((l.qty * invoicedPct(l)) / 100),
          estUnitCost: round2(cost / l.qty),
          estExtendedCost: cost,
        });
      }),
    });
  }
  for (const inv of W.invoices.filter((i) => i.projectId === p.id)) {
    const billed = soLines(p.id).flatMap((l) => l.splits.filter((s) => s.invoiceId === inv.id).map((s) => ({ l, s })));
    out.push({
      id: inv.id, type: "CustInvc", ref: inv.ref, date: inv.date, dueDate: inv.dueDate, entity: customer,
      memo: billed[0]?.s.schedule ?? "", status: openAmount(inv) > 0 ? "Open" : "Paid In Full",
      gross: inv.amount + inv.tax, daysOverdue: daysOverdue(inv),
      items: billed.map(({ l, s }) => item(s.id, l.item, l.description, 1, s.amount)),
    });
  }
  for (const po of W.purchaseOrders.filter((x) => x.projectId === p.id)) {
    const vendor = personRef(po.vendorId);
    const it = po.vendorId === "2004" ? resoldItem(p.id) : SUBCONTRACT_ITEM;
    const fullyBilled = po.billed >= po.amount;
    out.push({
      id: po.id, type: "PurchOrd", ref: po.ref, date: po.date, dueDate: "", entity: vendor, memo: po.description,
      status: fullyBilled ? "Fully Billed" : "Pending Bill", gross: round2(po.amount * (1 + VAT)), daysOverdue: 0,
      items: [item(`${po.id}-1`, it, po.description, 1, po.amount, { qtyInvoiced: fullyBilled ? 1 : 0 })],
    });
    if (po.billed > 0) {
      const date = addDays(po.date, 14);
      const due = addDays(date, 30);
      out.push({
        id: billId(po.id), type: "VendBill", ref: `BILL-${po.ref.slice(3)}`, date, dueDate: due, entity: vendor,
        memo: `${po.description} (${po.ref})`, status: due < TODAY ? "Paid In Full" : "Open",
        gross: round2(po.billed * (1 + VAT)), daysOverdue: 0,
        items: [item(`${billId(po.id)}-1`, it, po.description, 1, po.billed)],
      });
    }
  }
  for (const er of W.expenses.filter((e) => e.projectId === p.id)) {
    out.push({
      id: er.id, type: "ExpRept", ref: er.ref, date: er.date, dueDate: "", entity: personRef(er.employeeId), memo: er.purpose,
      status: EXPENSE_STATUS[er.statusId], gross: er.lines.reduce((s, l) => s + l.amount, 0), daysOverdue: 0,
      // Expense lines carry a category, no item or quantity
      items: er.lines.map((l) => ({ ...item(l.id, NONE, l.memo, 0, l.amount), taxAmount: 0, grossAmount: l.amount, taxCodes: NONE })),
    });
  }
  return out;
}

/** The project a transaction id belongs to (invoices, sales orders, POs, bills, expense reports). */
function transactionProject(id: string): string | undefined {
  return (
    W.invoices.find((i) => i.id === id)?.projectId ??
    W.salesOrders.find((s) => s.id === id)?.projectId ??
    W.purchaseOrders.find((po) => po.id === id || billId(po.id) === id)?.projectId ??
    W.expenses.find((e) => e.id === id)?.projectId
  );
}

const soLine = (id: string) => W.salesOrders.flatMap((s) => s.lines).find((l) => l.id === id);
const licencePo = (projectId: string) => W.purchaseOrders.find((po) => po.projectId === projectId && po.vendorId === "2004");
/** Items grouped by a key, in first-seen order. */
function groupBy<T>(items: T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of items) out.set(key(x), [...(out.get(key(x)) ?? []), x]);
  return out;
}

const nextRef = (refs: string[], prefix: string) =>
  `${prefix}-${String(Math.max(0, ...refs.map((r) => Number(r.split("-")[1]) || 0)) + 1).padStart(4, "0")}`;

export const projectFinance: HandlerMap = {
  GET_PROJECT_RELATED_RECORDS: ({ params, session }) => {
    if (!params.projectId) return fail("Missing required parameter: projectId");
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    const rows = transactionsOf(p)
      .filter((t) => (!params.type || t.type === params.type) && matches(params.q, t.ref, TYPE_LABEL[t.type]))
      .sort((a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id));
    const page = paginate(rows, params, 10);
    return ok(
      page.rows.map(
        (t) =>
          ({
            id: t.id, status: t.status, date: fmtDmy(t.date), type: TYPE_LABEL[t.type], ref: t.ref, name: t.entity.name, memo: t.memo,
            currency: "SAR", transactionAmount: t.gross, baseAmount: t.gross, daysOverdue: t.daysOverdue, dueDate: fmtDmy(t.dueDate),
          }) satisfies RelatedRecordRow,
      ),
      { totalCount: page.totalCount },
    );
  },

  GET_TRANSACTION_DETAILS: ({ params, session }) => {
    if (!params.id) return fail("Missing id parameter");
    const p = scopedProject(session, transactionProject(params.id));
    const t = p && transactionsOf(p).find((x) => x.id === params.id);
    if (!p || !t) return notFound("Transaction");
    return ok({
      id: t.id, recordType: RECORD_TYPE[t.type], ref: t.ref, date: fmtDmy(t.date), project: projectRef(p), entity: t.entity, currency: SAR, items: t.items,
    } satisfies TransactionDetails);
  },

  GET_PROJECT_PURCHASE_REQUESTS: ({ params, session }) => {
    if (!params.projectId) return fail("Missing required parameter: projectId");
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    const rows = W.purchaseRequests.filter((r) => r.projectId === p.id && matches(params.q, r.ref)).sort((a, b) => a.date.localeCompare(b.date));
    const page = paginate(rows, params, 10);
    return ok(
      page.rows.map((r) => ({
        id: r.id, lastModifiedDate: fmtDmy(r.lastModified), date: fmtDmy(r.date), ref: r.ref, memo: r.comment, currency: "SAR",
        amount: round2(r.amount * (1 + VAT)), poRef: r.status === "Completed" ? (licencePo(p.id)?.ref ?? "") : "",
        lastModifiedBy: personRef(r.createdById).name, status: r.status,
      }) satisfies PurchaseRequestRow & { poRef: string }),
      { totalCount: page.totalCount },
    );
  },

  GET_PURCHASE_REQUEST_DETAILS: ({ params, session }) => {
    if (!params.id) return fail("Missing id parameter");
    const r = W.purchaseRequests.find((x) => x.id === params.id);
    const p = r && scopedProject(session, r.projectId);
    if (!r || !p) return notFound("Purchase request");
    const vendor = soLine(r.lines[0]?.soLineId ?? "")?.vendorId;
    return ok({
      id: r.id, recordType: "purchaserequest", ref: r.ref, date: fmtDmy(r.date), project: projectRef(p),
      entity: personRef(vendor), currency: SAR,
      items: r.lines.map((l, i) => {
        const so = soLine(l.soLineId);
        return item(`${r.id}-${i + 1}`, so?.item ?? NONE, so?.description ?? "", l.qty, l.amount);
      }),
    } satisfies TransactionDetails);
  },

  GET_SALES_ORDER_BILLING_SPLITS: ({ params, session }) => {
    if (!params.projectId) return fail("Missing required parameter: projectId");
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    const rows = W.salesOrders
      .filter((s) => s.projectId === p.id)
      .sort((a, b) => b.ref.localeCompare(a.ref))
      .flatMap((so) =>
        so.lines.flatMap((l) =>
          l.splits.map((s) => {
            const invoice = W.invoices.find((i) => i.id === s.invoiceId)?.ref ?? "";
            const requested = s.status === "Requested" || !!s.requestId;
            return {
              id: s.id, soRef: so.ref, requested, percentage: pctText(s.pct), schedule: s.schedule, sequence: s.n,
              item: l.item.name, description: l.description, amount: s.amount, invoice,
              status: invoice ? "Completed" : requested ? "Requested" : "Pending",
            } satisfies InvoiceRequestRow;
          }),
        ),
      )
      .filter((r) => matches(params.q, r.soRef, r.item));
    const page = paginate(rows, params, 10);
    return ok(page.rows, { totalCount: page.totalCount });
  },

  // Resold (agent) sales-order lines with a vendor; Available = SO qty − qty on purchase requests with a PO.
  GET_PURCHASE_REQUEST_LINES: ({ params, session }) => {
    if (!params.projectId) return fail("No line item found.");
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    const ordered = (lineId: string) =>
      W.purchaseRequests
        .filter((r) => r.projectId === p.id && r.status === "Completed")
        .flatMap((r) => r.lines)
        .filter((l) => l.soLineId === lineId)
        .reduce((s, l) => s + l.qty, 0);
    return ok(
      W.salesOrders
        .filter((s) => s.projectId === p.id)
        .flatMap((so) =>
          so.lines
            .filter((l) => l.agent && l.vendorId)
            .map((l) => {
              const qtyRequested = ordered(l.id);
              return {
                id: l.id, tranLineId: String(l.line), tranId: so.id, tranRef: so.ref, vendor: personRef(l.vendorId),
                item: l.item, description: l.description, subsidiary: p.subsidiaryId, skuPartNumber: "",
                unitPrice: round2((SO_LINE_COST.get(l.id) ?? 0) / l.qty), qty: l.qty, qtyRequested, qtyLeft: round2(l.qty - qtyRequested),
                department: l.departmentId, class: "3", location: "", taxSchedule: "1", country: "SA",
                applyWhTax: false, whTaxCode: "", activityCode: l.activityCodeId, whTaxRate: 0,
              } satisfies PurchaseRequestLine;
            }),
        ),
    );
  },

  SEND_PURCHASE_REQUEST_EMAIL: ({ body, session }) => {
    if (!body.project?.id) return fail("No project found.");
    const p = scopedProject(session, String(body.project.id));
    if (!p) return notFound("Project");
    const blocked = writeBlocked(p, "purchase_request");
    if (blocked) return blocked;
    if (!body.items?.length) return fail("No items found.");
    // One request per vendor
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const byVendor = groupBy(body.items as any[], (i) => String(i.vendor?.id ?? ""));
    for (const items of byVendor.values()) {
      const lines = items.map((i) => ({ soLineId: String(i.id), qty: Number(i.qty), rate: Number(i.unitPrice), amount: round2(Number(i.qty) * Number(i.unitPrice)) }));
      W.purchaseRequests.push({
        id: nextId(), ref: nextRef(W.purchaseRequests.map((r) => r.ref), "PR"), projectId: p.id, date: TODAY, comment: body.comments ?? "",
        amount: lines.reduce((s, l) => s + l.amount, 0), status: "Pending", createdById: session.employeeId, lastModified: TODAY, lines,
      });
    }
    if (body.documents?.length) addFiles(p, body.documents, session, "Purchase Request");
    return { statusCode: 200, message: "Email sent." };
  },

  GET_INVOICE_REQUEST_LINES: ({ params, session }) => {
    if (!params.projectId) return fail("No line item found.");
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    const data: Record<string, unknown> = {};
    for (const so of W.salesOrders.filter((s) => s.projectId === p.id)) {
      for (const l of so.lines) {
        data[l.id] = {
          tranid: so.id, tranRef: so.ref, item: l.item, description: l.description,
          splits: l.splits.map((s) => {
            const inv = W.invoices.find((i) => i.id === s.invoiceId);
            return {
              id: s.id, sequence: s.n, schedule: s.schedule, invoice: inv ? { id: inv.id, name: `Invoice #${inv.ref}` } : NONE,
              requested: s.status === "Requested" || !!s.requestId, percentage: pctText(s.pct), amount: s.amount,
            };
          }),
        };
      }
    }
    return ok(data);
  },

  SEND_INVOICE_REQUEST_EMAIL: ({ body, session }) => {
    if (!body.project?.id) return fail("No project found.");
    const p = scopedProject(session, String(body.project.id));
    if (!p) return notFound("Project");
    const blocked = writeBlocked(p, "billing");
    if (blocked) return blocked;
    if (!body.items?.length) return fail("No items found.");
    // One invoice request per sales order, a line per billing split
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bySo = groupBy(body.items as any[], (i) => String(i.tranId));
    for (const [soId, items] of bySo) {
      const id = nextId();
      const splitIds = items.map((i) => String(i.splitId));
      W.invoiceRequests.push({
        id, ref: nextRef(W.invoiceRequests.map((r) => r.ref), "IR"), projectId: p.id, soId, date: TODAY,
        comment: body.comments ?? "", splitIds, requestedById: session.employeeId,
      });
      for (const s of soLines(p.id).flatMap((l) => l.splits).filter((x) => splitIds.includes(x.id))) {
        s.status = "Requested";
        s.requestId = id;
      }
    }
    if (body.documents?.length) addFiles(p, body.documents, session, "Invoice Request");
    return { statusCode: 200, message: "Email sent." };
  },
};

/** Used by the closure checks: a project's sales-order totals still to bill, gross. */
export const unbilledOrders = (p: Project) =>
  W.salesOrders
    .filter((s) => s.projectId === p.id)
    .map((so) => ({
      ref: so.ref,
      date: so.date,
      unbilledAmount: round2(so.lines.flatMap((l) => l.splits).filter((s) => !s.invoiceId).reduce((n, s) => n + s.amount, 0) * (1 + VAT)),
    }))
    .filter((o) => o.unbilledAmount > 0);

