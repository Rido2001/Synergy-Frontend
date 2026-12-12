import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { Panel } from "@/components/data-display/Panel";
import { Segmented } from "@/components/chrome/Segmented";
import { getEscalations } from "@/lib/data-api";
import { rowLink } from "@/lib/row-link";
import { allowedRouteIds } from "@/lib/permissions";
import type { RoleKey } from "@/lib/roles";
import { useSettings } from "@/context/SettingsContext";
import { REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { ExecPageMeta, ExecState, HeroStat, RagCell, useExecQuery } from "./_exec-lib";

const SEVERITY_RAG: Record<string, "R" | "A" | null> = { Critical: "R", High: "R", Medium: "A" };
// Issues needing executive awareness
const HIGH_SEVERITY = ["Critical", "High"];

/** Escalations on active projects: open issues (escalated first, then by severity), high-exposure
 *  risks and change requests in every status. Rows open the project scorecard. */
export function ExecEscalations() {
  const navigate = useNavigate();
  const q = useExecQuery("escalations", getEscalations);
  const [crStatus, setCrStatus] = useState("all");
  // Change requests as a list, or the projects with requests awaiting approval
  const [crView, setCrView] = useState<"list" | "project">("list");
  const [highOnly, setHighOnly] = useState(false);
  const crPanel = useRef<HTMLDivElement>(null);
  const { role } = useSettings();
  // Approvers go to their queue; other roles (exec, PMO) to the change request register
  const crLink = allowedRouteIds(role.id as RoleKey).has("change-request-approvals") ? "/change-request-approvals" : "/change-requests";

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="escalations" />;
  const { counts, risks, changeRequests } = q.data;
  const crProjects = q.data.crProjects ?? [];
  const issues = highOnly ? q.data.issues.filter((i) => HIGH_SEVERITY.includes(i.severity)) : q.data.issues;
  const statuses = Object.keys(counts.changeRequests).sort();
  const crs = changeRequests.filter((c) => crStatus === "all" || c.status === crStatus);
  // The approved tile lists the approved change requests below
  const showApproved = () => {
    setCrView("list");
    setCrStatus("Approved");
    crPanel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const openProject = (id: string) => id && navigate(`/scorecard/${id}`);
  const registerLink = (to: string, label: string) => (
    <Link to={to} className="inline-flex items-center gap-1 text-xs font-medium text-text-2 hover:text-text-1">
      {label} <ArrowUpRight size={12} aria-hidden />
    </Link>
  );

  return (
    <>
      <ExecPageMeta truncated={q.data.truncated}>
        <span className="text-xs text-text-3">Active projects as of {q.data.asOf} · risks and issues you can see in the registers</span>
      </ExecPageMeta>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <HeroStat label="Escalated issues" value={counts.escalatedIssues} rag={counts.escalatedIssues ? "R" : undefined} sub={`${counts.openIssues} open issues`} />
        <HeroStat label="High-exposure risks" value={counts.highRisks} rag={counts.highRisks ? "R" : undefined} sub={`${counts.openRisks} open risks`} />
        <HeroStat label="CRs pending" value={counts.changeRequests["Pending Approval"] ?? 0} sub="Awaiting approval" to={crLink} />
        <button
          type="button"
          onClick={showApproved}
          className="block h-full rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="List the approved change requests"
        >
          <HeroStat label="CRs approved" value={counts.changeRequests["Approved"] ?? 0} sub={`${counts.changeRequests["Rejected"] ?? 0} rejected · click to list`} className="h-full hover:border-border-strong" />
        </button>
      </div>

      <Panel
        title="Open issues"
        sub={`${highOnly ? "Critical and high severity" : "Escalated first, then by severity"} · click for the scorecard`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              ariaLabel="Severity"
              value={highOnly ? "high" : "all"}
              options={[
                { id: "all", label: "All" },
                { id: "high", label: "High severity" },
              ]}
              onChange={(v) => setHighOnly(v === "high")}
            />
            {registerLink("/issues", "Issue register")}
          </div>
        }
        flush
        maxBodyHeight={REPORT_TABLE_MAX_H}
      >
        {issues.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">
            {highOnly ? "No critical or high-severity issues open on active projects." : "No open issues on active projects. Issues logged in the register show here."}
          </div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Issue</th>
                <th>Project</th>
                <th className="text-center">Severity</th>
                <th>Business impact</th>
                <th>Owner</th>
                <th>Target</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((i) => (
                <tr key={i.id} {...rowLink(() => openProject(i.project.id), `Open ${i.project.name} scorecard`)}>
                  <td style={{ minWidth: 220 }}>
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
                  <td className="text-center">
                    <RagCell rag={SEVERITY_RAG[i.severity] ?? null}>{i.severity || "—"}</RagCell>
                  </td>
                  <td className="text-xs" style={{ minWidth: 180, maxWidth: 300 }}>
                    {i.businessImpact ? <span className="line-clamp-3">{i.businessImpact}</span> : <span className="text-text-3">Not recorded</span>}
                  </td>
                  <td className="whitespace-nowrap text-xs">{i.owner || "—"}</td>
                  <td className="whitespace-nowrap text-xs">{i.targetDate || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Open risks" sub="Highest exposure (probability × impact) first" actions={registerLink("/risks", "Risk register")} flush maxBodyHeight={REPORT_TABLE_MAX_H}>
          {risks.length === 0 ? (
            <div className="py-10 text-center text-sm text-text-3">No open risks on active projects.</div>
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Risk</th>
                  <th>Project</th>
                  <th className="num">Exposure</th>
                </tr>
              </thead>
              <tbody>
                {risks.map((r) => (
                  <tr key={r.id} {...rowLink(() => openProject(r.project.id), `Open ${r.project.name} scorecard`)}>
                    <td>
                      <div className="strong text-xs">{r.ref}</div>
                      <div className="line-clamp-2 text-xs text-text-2">{r.description || "—"}</div>
                    </td>
                    <td className="text-xs">{r.project.name}</td>
                    <td className="num">
                      <RagCell rag={r.high ? "R" : "A"}>{r.exposure}</RagCell>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <div ref={crPanel} className="scroll-mt-4">
          <Panel
            title="Change requests"
            sub={crView === "project" ? `${crProjects.length} project${crProjects.length === 1 ? "" : "s"} with change requests awaiting approval · click for the scorecard` : "Every submitted change request on active projects"}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  ariaLabel="Show"
                  value={crView}
                  options={[
                    { id: "list", label: "Requests" },
                    { id: "project", label: "Open by project" },
                  ]}
                  onChange={setCrView}
                />
                {crView === "list" && (
                  <Segmented ariaLabel="Status" value={crStatus} options={[{ id: "all", label: "All" }, ...statuses.map((s) => ({ id: s, label: `${s} (${counts.changeRequests[s]})` }))]} onChange={setCrStatus} />
                )}
              </div>
            }
            flush
            maxBodyHeight={REPORT_TABLE_MAX_H}
          >
            {crView === "project" ? (
              crProjects.length === 0 ? (
                <div className="py-10 text-center text-sm text-text-3">No change requests awaiting approval.</div>
              ) : (
                <table className="table wrap">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>PM</th>
                      <th className="num">Pending</th>
                      <th>Oldest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crProjects.map((p) => (
                      <tr key={p.project.id} {...rowLink(() => openProject(p.project.id), `Open ${p.project.name} scorecard`)}>
                        <td>
                          <div className="strong text-xs">{p.project.name}</div>
                          <div className="text-xs text-text-3">{p.project.ref}</div>
                        </td>
                        <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>
                        <td className="num mono-tnum">{p.pending}</td>
                        <td className="whitespace-nowrap text-xs">{p.oldest || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            ) : crs.length === 0 ? (
              <div className="py-10 text-center text-sm text-text-3">No change requests.</div>
            ) : (
              <table className="table wrap">
                <thead>
                  <tr>
                    <th>Change request</th>
                    <th>Project</th>
                    <th>Status</th>
                    <th>Cost impact</th>
                  </tr>
                </thead>
                <tbody>
                  {crs.map((c) => (
                    <tr key={c.id} {...rowLink(() => openProject(c.project.id), `Open ${c.project.name} scorecard`)}>
                      <td>
                        <div className="strong text-xs">{c.name || c.ref}</div>
                        <div className="text-xs text-text-3">
                          {c.ref}
                          {c.date ? ` · ${c.date}` : ""}
                        </div>
                      </td>
                      <td className="text-xs">{c.project.name}</td>
                      <td className="text-xs">{c.status}</td>
                      <td className="text-xs">{c.costImpact || <span className="text-text-3">Not recorded</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
