import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Panel } from "@/components/data-display/Panel";
import { PageTabs } from "@/components/chrome/PageTabs";
import { RagPill } from "@/components/data-display/RagDot";
import { TransactionDetailsModal } from "@/components/project/TransactionDetailsModal";
import { getClientDetail, type ClientDetail, type ClientProjectRow, type Rag } from "@/lib/data-api";
import { cn, fmtMoney } from "@/lib/utils";
import { rowLink } from "@/lib/row-link";
import { REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { HBarChart } from "./_exec-charts";
import { EXEC_THRESHOLDS, ExecPageMeta, ExecState, HealthPills, HeroStat, RagCell, fmtPct, useExecFilters, useExecQuery } from "./_exec-lib";

const TABS = [
  { id: "", label: "Overview" },
  { id: "projects", label: "Projects" },
  { id: "invoices", label: "Overdue invoices" },
  { id: "changes", label: "Change requests" },
  { id: "risks", label: "Risks & issues" },
] as const;
type TabId = (typeof TABS)[number]["id"];

// Late by more than the scorecard's schedule thresholds
function deviationRag(days: number | null | undefined): Rag | null {
  if (days == null) return null;
  const t = EXEC_THRESHOLDS.scheduleDays;
  return days > t.red ? "R" : days > t.amber ? "A" : "G";
}

/** One client: KPIs and project charts (Overview), then one tab per register — projects, overdue
 *  invoices, change requests, risks & issues. Projects open their scorecard, invoices the
 *  transaction. */
export function ExecClientDetail() {
  const { id = "", tab = "" } = useParams();
  const { linkTo } = useExecFilters();
  const q = useExecQuery(`client-detail:${id}`, (p) => getClientDetail({ ...p, id }));
  const active = (TABS.some((t) => t.id === tab) ? tab : "") as TabId;

  const back = (
    <Link to={linkTo("/exec/clients")} className="inline-flex items-center gap-1 text-xs font-medium text-text-2 hover:text-text-1">
      <ArrowLeft size={13} /> All clients
    </Link>
  );

  if (q.isError || q.isLoading || !q.data)
    return (
      <>
        {back}
        <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="the client" />
      </>
    );

  const d = q.data;
  const counts: Record<TabId, number | undefined> = {
    "": undefined,
    projects: d.projects.length,
    invoices: d.overdueInvoices.length,
    changes: d.registers.changeRequests.length,
    risks: d.registers.risks.length + d.registers.issues.length,
  };

  return (
    <>
      <ExecPageMeta currency={d.currency} truncated={d.truncated} period={d.period} />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          {back}
          <h2 className="font-display text-lg font-semibold tracking-tight">{d.client.name || "Client"}</h2>
          {d.client.domain?.name && (
            <div className="text-xs text-text-3">
              {d.client.domain.name}
              {d.client.subDomain?.name ? ` · ${d.client.subDomain.name}` : ""}
            </div>
          )}
        </div>
        {d.summary.overallRag && <RagPill value={d.summary.overallRag} />}
      </div>

      <PageTabs
        className="-mx-4 overflow-x-auto px-4 md:-mx-7 md:px-7"
        tabs={TABS.map((t) => ({ label: t.label, count: counts[t.id], to: linkTo(t.id ? `/exec/clients/${id}/${t.id}` : `/exec/clients/${id}`), end: true }))}
      />

      {active === "" && <Overview d={d} />}
      {active === "projects" && <ProjectsTab rows={d.projects} />}
      {active === "invoices" && <InvoicesTab d={d} />}
      {active === "changes" && <ChangesTab d={d} />}
      {active === "risks" && <RisksTab d={d} />}
    </>
  );
}

function Overview({ d }: { d: ClientDetail }) {
  const navigate = useNavigate();
  const s = d.summary;
  const openProject = (p: { id: string }) => p.id && navigate(`/scorecard/${p.id}`);
  const late = d.projects
    .filter((p) => p.deviationDays != null && p.deviationDays !== 0)
    .sort((a, b) => (b.deviationDays ?? 0) - (a.deviationDays ?? 0))
    .slice(0, 12)
    .map((p) => ({ id: p.id, name: p.name, value: p.deviationDays ?? 0, rag: deviationRag(p.deviationDays) }));
  const budget = d.projects
    .filter((p) => p.consumedPct != null)
    .sort((a, b) => (b.consumedPct ?? 0) - (a.consumedPct ?? 0))
    .slice(0, 12)
    .map((p) => ({ id: p.id, name: p.name, value: p.consumedPct ?? 0, rag: p.budgetRag }));

  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <HeroStat label="Revenue" value={fmtMoney(s.revenue)} sub={`${s.projectCount} project${s.projectCount === 1 ? "" : "s"} in the period`} />
        <HeroStat label="Gross profit" value={fmtMoney(s.grossProfit)} rag={s.grossProfit < 0 ? "R" : undefined} sub={`${fmtPct(s.gpPct, 1)} · third-party cost only`} />
        <HeroStat label="Invoiced to date" value={fmtMoney(s.invoiced)} sub={`${fmtMoney(s.outstanding)} still open`} />
        <HeroStat label="Overdue" value={fmtMoney(s.overdue)} rag={s.overdueCount ? "A" : undefined} sub={`${s.overdueCount} invoice${s.overdueCount === 1 ? "" : "s"}`} />
        <HeroStat label="Backlog" value={fmtMoney(s.backlog)} sub="Unbilled sales orders" />
        <HeroStat label="Complete" value={fmtPct(s.completionPct)} sub={<HealthPills health={s.health} />} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Schedule deviation" sub="Forecast end against baseline, in days · late to the right · click for the scorecard">
          <HBarChart data={late} onClick={openProject} format={(v) => `${Math.round(v)}d`} labelWidth={190} />
        </Panel>
        <Panel title="Budget consumed" sub="Actual + committed cost against the cost budget · click for the scorecard">
          <HBarChart data={budget} onClick={openProject} format={(v) => `${Math.round(v)}%`} band={[0, 100]} labelWidth={190} />
        </Panel>
      </div>
    </>
  );
}

function ProjectsTab({ rows }: { rows: ClientProjectRow[] }) {
  const navigate = useNavigate();
  return (
    <Panel title="Projects" sub="Period revenue and margin · billing and backlog to date · click a project for its scorecard" flush maxBodyHeight={REPORT_TABLE_MAX_H}>
      {rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-text-3">No projects for this client in the period.</div>
      ) : (
        <table className="table wrap">
          <thead>
            <tr>
              <th>Project</th>
              <th>PM</th>
              <th className="num">Revenue</th>
              <th className="num">GP %</th>
              <th className="num">Budget used</th>
              <th className="text-center">Schedule</th>
              <th className="num">Invoiced</th>
              <th className="num">Overdue</th>
              <th className="num">Backlog</th>
              <th className="num">Risks</th>
              <th className="text-center">Overall</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} {...rowLink(() => navigate(`/scorecard/${p.id}`), `Open ${p.name} scorecard`)}>
                <td style={{ minWidth: 200 }}>
                  <div className="strong">{p.name}</div>
                  <div className="text-xs text-text-3">
                    {p.ref} · {p.status?.name || "—"}
                  </div>
                </td>
                <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>
                <td className="num mono-tnum">{fmtMoney(p.revenue)}</td>
                <td className={cn("num mono-tnum", p.grossProfit < 0 && "text-red")}>{fmtPct(p.gpPct, 1)}</td>
                <td className="num mono-tnum">{fmtPct(p.consumedPct)}</td>
                <td className="text-center">
                  <RagCell rag={deviationRag(p.deviationDays)} title={p.baselineEnd ? `Baseline ${p.baselineEnd} · forecast ${p.forecastEnd}` : undefined}>
                    {p.deviationDays == null ? "—" : p.deviationDays > 0 ? `+${p.deviationDays}d` : `${p.deviationDays}d`}
                  </RagCell>
                </td>
                <td className="num mono-tnum">{fmtMoney(p.invoiced)}</td>
                <td className={cn("num mono-tnum", p.overdue > 0 && "text-amber")}>{p.overdue ? fmtMoney(p.overdue) : "—"}</td>
                <td className="num mono-tnum">{p.backlog ? fmtMoney(p.backlog) : "—"}</td>
                <td className={cn("num mono-tnum", p.highRisks > 0 && "text-red")}>{p.openRisks || "—"}</td>
                <td className="text-center">
                  <RagCell rag={p.overallRag}>{p.overallRag ?? "—"}</RagCell>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function InvoicesTab({ d }: { d: ClientDetail }) {
  const [txId, setTxId] = useState<string | null>(null);
  const rows = d.overdueInvoices;
  return (
    <>
      <Panel title="Overdue invoices" sub="Open invoices past their due date, most overdue first · click an invoice to open it" flush maxBodyHeight={REPORT_TABLE_MAX_H}>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">Nothing overdue for this client.</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Issued</th>
                <th>Due</th>
                <th className="num">Days overdue</th>
                <th>Project</th>
                <th>PM</th>
                <th className="num">Open amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => (
                <tr key={inv.id} {...rowLink(() => setTxId(inv.id), `Open invoice ${inv.ref}`)}>
                  <td className="strong whitespace-nowrap">{inv.ref}</td>
                  <td className="whitespace-nowrap text-xs">{inv.date}</td>
                  <td className="whitespace-nowrap text-xs">{inv.dueDate}</td>
                  <td className={cn("num mono-tnum", inv.daysOverdue >= EXEC_THRESHOLDS.invoiceDays.red && "text-red")}>{inv.daysOverdue}</td>
                  <td>
                    <div className="text-xs">{inv.project.name}</div>
                    <div className="text-xs text-text-3">{inv.project.ref}</div>
                  </td>
                  <td className="whitespace-nowrap text-xs">{inv.projectManager?.name || "—"}</td>
                  <td className="num mono-tnum">{fmtMoney(inv.amountRemaining)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <TransactionDetailsModal transactionId={txId} onClose={() => setTxId(null)} />
    </>
  );
}

function ChangesTab({ d }: { d: ClientDetail }) {
  const navigate = useNavigate();
  const rows = d.registers.changeRequests;
  return (
    <Panel title="Change requests" sub="Every submitted change request on the client's projects · click for the project scorecard" flush maxBodyHeight={REPORT_TABLE_MAX_H}>
      {rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-text-3">No change requests for this client.</div>
      ) : (
        <table className="table wrap">
          <thead>
            <tr>
              <th>Change request</th>
              <th>Project</th>
              <th>Date</th>
              <th>Status</th>
              <th>Cost impact</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} {...rowLink(() => navigate(`/scorecard/${c.project.id}`), `Open ${c.project.name} scorecard`)}>
                <td>
                  <div className="strong">{c.name || c.ref}</div>
                  <div className="text-xs text-text-3">{c.ref}</div>
                </td>
                <td className="text-xs">{c.project.name}</td>
                <td className="whitespace-nowrap text-xs">{c.date || "—"}</td>
                <td className="text-xs">{c.status}</td>
                <td className="text-xs">{c.costImpact || <span className="text-text-3">Not recorded</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function RisksTab({ d }: { d: ClientDetail }) {
  const navigate = useNavigate();
  const { risks, issues } = d.registers;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Panel title="Open risks" sub="Highest exposure (probability × impact) first" flush maxBodyHeight={REPORT_TABLE_MAX_H}>
        {risks.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">No open risks you can see for this client.</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Risk</th>
                <th>Project</th>
                <th className="num">Exposure</th>
                <th>Owner</th>
              </tr>
            </thead>
            <tbody>
              {risks.map((r) => (
                <tr key={r.id} {...rowLink(() => navigate(`/scorecard/${r.project.id}`), `Open ${r.project.name} scorecard`)}>
                  <td>
                    <div className="strong text-xs">{r.ref}</div>
                    <div className="line-clamp-2 text-xs text-text-2">{r.description || "—"}</div>
                  </td>
                  <td className="text-xs">{r.project.name}</td>
                  <td className="num">
                    <RagCell rag={r.high ? "R" : "A"}>{r.exposure}</RagCell>
                  </td>
                  <td className="whitespace-nowrap text-xs">{r.owner || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Panel title="Open issues" sub="Escalated issues are marked" flush maxBodyHeight={REPORT_TABLE_MAX_H}>
        {issues.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">No open issues you can see for this client.</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Issue</th>
                <th>Project</th>
                <th>Severity</th>
                <th>Target</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((i) => (
                <tr key={i.id} {...rowLink(() => navigate(`/scorecard/${i.project.id}`), `Open ${i.project.name} scorecard`)}>
                  <td>
                    <div className="strong text-xs">
                      {i.ref}
                      {i.escalated && (
                        <span className="ml-2 rounded px-1.5 py-px text-xs" style={{ background: "var(--red-soft)", color: "var(--red)" }}>
                          Escalated
                        </span>
                      )}
                    </div>
                    <div className="line-clamp-2 text-xs text-text-2">{i.description || "—"}</div>
                  </td>
                  <td className="text-xs">{i.project.name}</td>
                  <td className="text-xs">{i.severity || "—"}</td>
                  <td className="whitespace-nowrap text-xs">{i.targetDate || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
