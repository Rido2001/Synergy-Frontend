import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Modal } from "@/components/overlays/Modal";
import { TransactionDetailsModal } from "@/components/project/TransactionDetailsModal";
import { getExecGlLines, type ExecFilters, type ExecGlLineQuery } from "@/lib/data-api";
import { fmtDate } from "@/lib/utils";
import { useExecFilters } from "./_exec-lib";
import { rowLink } from "@/lib/row-link";

/** Posting lines behind one P&L cell (first 100, newest first). A line opens the transaction.
 *  `cell.from` / `cell.to` replace the page's period (e.g. all-time balances). */
export function GlLinesModal({ cell, title, onClose }: { cell: (ExecGlLineQuery & Pick<ExecFilters, "from" | "to">) | null; title: string; onClose: () => void }) {
  const { filters } = useExecFilters();
  const [txId, setTxId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["exec", "gl-lines", filters, cell],
    queryFn: () => getExecGlLines({ ...filters, ...cell }),
    enabled: !!cell,
  });

  return (
    <>
      <Modal
        open={!!cell}
        onOpenChange={(o) => !o && onClose()}
        title={title}
        description={q.data ? `${q.data.count.toLocaleString("en-US")} posting line${q.data.count === 1 ? "" : "s"}${q.data.truncated ? " · showing the latest 100" : ""}` : undefined}
        className="max-w-[min(960px,calc(100vw-2rem))]"
      >
        <div className="max-h-[60vh] overflow-auto">
          {q.isLoading ? (
            <div className="py-10 text-center text-sm text-text-3">Loading posting lines…</div>
          ) : q.isError ? (
            <div className="py-10 text-center text-sm text-text-3">Couldn't load posting lines.</div>
          ) : !q.data?.rows.length ? (
            <div className="py-10 text-center text-sm text-text-3">No posting lines.</div>
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Transaction</th>
                  <th>Account</th>
                  <th>Name</th>
                  <th>Department</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {q.data.rows.map((r, i) => (
                  <tr key={`${r.id}-${i}`} {...rowLink(() => setTxId(r.id), `Open transaction ${r.ref}`)}>
                    <td className="whitespace-nowrap">{fmtDate(r.date)}</td>
                    <td className="whitespace-nowrap">
                      <div className="strong">{r.ref || r.id}</div>
                      <div className="muted text-xs">{r.type}</div>
                    </td>
                    <td className="text-xs" style={{ maxWidth: 200 }}>
                      {r.account}
                    </td>
                    <td className="text-xs" style={{ maxWidth: 200 }}>
                      {r.entity || "—"}
                      {r.memo && <div className="muted truncate">{r.memo}</div>}
                    </td>
                    <td className="text-xs">{r.department || "—"}</td>
                    <td className={`num mono-tnum ${r.amount < 0 ? "text-red" : ""}`}>{r.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Modal>
      <TransactionDetailsModal transactionId={txId} onClose={() => setTxId(null)} />
    </>
  );
}
