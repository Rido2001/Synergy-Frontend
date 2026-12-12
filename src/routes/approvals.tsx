// Timesheet Approval
import { useState } from "react";
import { PageHead, Icon, Tabs, Avatar, Tag, StatusTag } from "@/components/ui-kit";
import { PPMData } from "@/lib/ppm-data";
import { fmtDateShort, personById, projectById } from "@/lib/utils";
import { toast } from "@/lib/toast";

export default function TimesheetApproval() {
  const [tab, setTab] = useState("pending");
  const [items, setItems] = useState(() => PPMData.timesheets.map((t) => ({ ...t })));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<{ action: string; ids: string[] } | null>(null); // {action, ids, reason?}

  const list =
    tab === "all"
      ? items
      : items.filter(
          (t) =>
            t.status ===
            (
              { pending: "Pending", approved: "Approved", rejected: "Rejected" } as Record<
                string,
                string
              >
            )[tab],
        );
  const allSelected = list.length > 0 && list.every((t) => selected.has(t.id));

  function approve(ids: string[]) {
    setItems(items.map((t) => (ids.includes(t.id) ? { ...t, status: "Approved" } : t)));
    setSelected(new Set());
    toast.success(
      `${ids.length} timesheet${ids.length > 1 ? "s" : ""} approved`,
      "Hours posted to project actuals (FR-603)",
    );
  }
  function reject(ids: string[], reason: string) {
    setItems(items.map((t) => (ids.includes(t.id) ? { ...t, status: "Rejected" } : t)));
    setSelected(new Set());
    toast.warn(`${ids.length} timesheet${ids.length > 1 ? "s" : ""} rejected`, `Reason: ${reason}`);
  }

  function toggleSelect(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }
  function toggleAll() {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(list.map((t) => t.id)));
  }

  return (
    <>
      <PageHead
        title="Timesheet Approvals"
        subtitle="FR-603 — review and approve or reject weekly entries"
        actions={
          <>
            {selected.size > 0 && (
              <>
                <span className="muted text-xs">{selected.size} selected</span>
                <button
                  className="btn danger sm"
                  onClick={() => setConfirm({ action: "reject", ids: [...selected] })}
                >
                  <Icon name="close" size={12} />
                  Reject
                </button>
                <button className="btn accent sm" onClick={() => approve([...selected])}>
                  <Icon name="check" size={12} />
                  Approve {selected.size}
                </button>
                <div className="v-divider" />
              </>
            )}
            <button
              className="btn"
              onClick={() => approve(items.filter((t) => t.status === "Pending").map((t) => t.id))}
            >
              <Icon name="check" size={13} />
              Approve all pending
            </button>
          </>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            id: "pending",
            label: "Pending",
            count: items.filter((t) => t.status === "Pending").length,
          },
          {
            id: "approved",
            label: "Approved",
            count: items.filter((t) => t.status === "Approved").length,
          },
          {
            id: "rejected",
            label: "Rejected",
            count: items.filter((t) => t.status === "Rejected").length,
          },
          { id: "all", label: "All", count: items.length },
        ]}
      />
      <div className="page-body">
        <div className="card" style={{ padding: 0 }}>
          <table className="table">
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    style={{ accentColor: "var(--accent)" }}
                  />
                </th>
                <th>Resource</th>
                <th>Week</th>
                <th>Project</th>
                <th className="num">Total</th>
                <th className="num">Billable</th>
                <th>Status</th>
                <th className="num">Submitted</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => {
                const p = personById(t.resource);
                const proj = projectById(t.project);
                return (
                  <tr
                    key={t.id}
                    style={{ background: selected.has(t.id) ? "var(--accent-soft)" : undefined }}
                  >
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selected.has(t.id)}
                        onChange={() => toggleSelect(t.id)}
                        style={{ accentColor: "var(--accent)" }}
                      />
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <Avatar person={p} />
                        <div>
                          <div className="strong">{p?.name}</div>
                          <div className="muted text-xs">{t.id}</div>
                        </div>
                      </div>
                    </td>
                    <td className="muted">{t.week}</td>
                    <td>
                      <Tag color="indigo" outline>
                        {proj?.code}
                      </Tag>
                    </td>
                    <td className="num mono-tnum strong">{t.total}h</td>
                    <td className="num mono-tnum">{t.billable}h</td>
                    <td>
                      <StatusTag status={t.status} />
                    </td>
                    <td className="num muted mono-tnum">{fmtDateShort(t.submitted)}</td>
                    <td>
                      {t.status === "Pending" ? (
                        <div className="flex gap-1">
                          <button
                            className="btn sm"
                            onClick={() => setConfirm({ action: "reject", ids: [t.id] })}
                          >
                            Reject
                          </button>
                          <button className="btn accent sm" onClick={() => approve([t.id])}>
                            <Icon name="check" size={11} />
                            Approve
                          </button>
                        </div>
                      ) : t.status === "Approved" ? (
                        <Tag color="green" dot>
                          Posted to actuals
                        </Tag>
                      ) : (
                        <Tag color="red" dot>
                          Returned to employee
                        </Tag>
                      )}
                    </td>
                  </tr>
                );
              })}
              {list.length === 0 && (
                <tr>
                  <td
                    colSpan={9}
                    style={{ padding: 30, textAlign: "center", color: "var(--text-3)" }}
                  >
                    Nothing here. ✓
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {confirm && (
        <RejectModal
          count={confirm.ids.length}
          onCancel={() => setConfirm(null)}
          onConfirm={(reason) => {
            reject(confirm.ids, reason);
            setConfirm(null);
          }}
        />
      )}
    </>
  );
}

function RejectModal({
  count,
  onCancel,
  onConfirm,
}: {
  count: number;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState(
    "Missing project allocation for Wednesday and Thursday — please reconcile.",
  );
  return (
    <>
      <div className="scrim" onClick={onCancel} />
      <div className="modal" style={{ width: 480 }}>
        <div style={{ padding: 18, borderBottom: "1px solid var(--border)" }}>
          <div className="flex items-center gap-2">
            <span className="tile cv-rose">
              <Icon name="triangle" size={14} />
            </span>
            <div className="strong" style={{ fontSize: 15 }}>
              Reject {count} timesheet{count > 1 ? "s" : ""}
            </div>
          </div>
          <div className="muted text-xs" style={{ marginTop: 8, lineHeight: 1.5 }}>
            FR-603 requires a mandatory rejection reason. The employee will be notified by email and
            the timesheet returned to draft.
          </div>
        </div>
        <div style={{ padding: 18 }}>
          <div className="muted text-xs" style={{ marginBottom: 6, fontWeight: 500 }}>
            Rejection reason
          </div>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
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
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn danger" onClick={() => onConfirm(reason)}>
            Reject {count}
          </button>
        </div>
      </div>
    </>
  );
}
