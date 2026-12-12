// Create Issue — logs a project issue via CREATE_PROJECT_ISSUE.
import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { PageHead, Card } from "@/components/ui-kit";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { toast } from "@/lib/toast";
import { required } from "@/lib/validation";
import { useFormValidation } from "@/hooks/useFormValidation";
import { useRiskIssueAccess } from "@/hooks/useRiskIssueAccess";
import {
  createProjectIssue,
  getEmployees,
  getProjectRisks,
  getRiskIssueCategories,
  type CreateIssueInput,
  type NamedRef,
} from "@/lib/data-api";
import { ISSUE_SEVERITY, ISSUE_STATUS } from "@/lib/risk-issue";

const blank = (): NamedRef => ({ id: "", name: "" });
const toItem = (r: NamedRef): DropdownItem => ({ id: r.id, name: r.name });

interface Form {
  dateRaised: string;
  project: NamedRef;
  linkedRisk: NamedRef;
  category: NamedRef;
  description: string;
  severity: string;
  status: string;
  assignedTo: NamedRef;
  resolutionPlan: string;
  businessImpact: string;
  targetResolutionDate: string;
  resolutionDate: string;
  escalated: boolean;
  additionalComments: string;
}

const SCHEMA = {
  project: required("Select a project"),
  description: required("Describe the issue"),
};

export default function CreateIssue() {
  const access = useRiskIssueAccess();
  const navigate = useNavigate();
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [searchParams] = useSearchParams();
  const projId = searchParams.get("projId");
  const projName = searchParams.get("projName") || "";
  // Return to the originating project when launched from there, else the issue log.
  const backTo = projId ? `/projects/${projId}` : "/issues";

  const [form, setForm] = useState<Form>({
    dateRaised: today,
    project: projId ? { id: projId, name: projName } : blank(),
    linkedRisk: blank(),
    category: blank(),
    description: "",
    severity: "Medium",
    status: "Open",
    assignedTo: blank(),
    resolutionPlan: "",
    businessImpact: "",
    targetResolutionDate: "",
    resolutionDate: "",
    escalated: false,
    additionalComments: "",
  });

  const validation = useFormValidation(form, SCHEMA);
  const field = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    validation.touch(k);
  };

  const mutation = useMutation({
    mutationFn: (input: CreateIssueInput) => createProjectIssue(input),
    onSuccess: (res) => {
      toast.success("Issue logged", res.ref ? `Ref ${res.ref}` : undefined);
      navigate(backTo);
    },
    onError: (err) => toast.error("Couldn't log issue", err instanceof Error ? err.message : "Please try again."),
  });

  function submit() {
    if (!validation.valid) {
      validation.touchAll();
      return;
    }
    mutation.mutate({
      dateRaised: form.dateRaised,
      project: form.project.id,
      status: ISSUE_STATUS[form.status] ?? "",
      linkedRisk: form.linkedRisk.id,
      category: form.category.id,
      description: form.description.trim(),
      severity: ISSUE_SEVERITY[form.severity] ?? "",
      assignedTo: form.assignedTo.id,
      resolutionPlan: form.resolutionPlan.trim(),
      businessImpact: form.businessImpact.trim(),
      targetResolutionDate: form.targetResolutionDate,
      resolutionDate: form.resolutionDate,
      escalationFlag: form.escalated,
      additionalComments: form.additionalComments.trim(),
    });
  }

  const fetchProjects = (q: string) => access.fetchProjects(q).then((r) => r.map(toItem));
  const fetchCategories = (q: string) => getRiskIssueCategories(q.trim() || undefined).then((r) => r.map(toItem));
  const fetchPeople = (q: string) => getEmployees({ q: q.trim() || undefined }).then((r) => r.map(toItem));
  const fetchRisks = (q: string, projectId?: string, isLinkedRisks?: boolean) =>
    getProjectRisks({ page: 1, pageSize: 20, search: q.trim() || undefined, projectId, isLinkedRisks }).then((r) =>
      r.data.map((x) => ({ id: x.id, name: `${x.ref} — ${x.description.slice(0, 40)}` })),
    );

  return (
    <>
      <PageHead
        crumbs={["Governance", "Issue log"]}
        title="New issue"
        subtitle="Record what happened, how severe it is, who owns it and how it will be resolved."
        actions={
          <div className="flex items-center gap-2">
            <button className="btn" onClick={() => navigate(backTo)}>
              <ArrowLeft size={14} /> Back
            </button>
            <button className="btn primary" onClick={submit} disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save issue"}
            </button>
          </div>
        }
      />

      <div className="page-body">
        <Card title="Identification" style={{ marginBottom: 16 }}>
          <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, 1fr)", gap: 14 }}>
            <label className="field">
              <span className="field-label">Date raised</span>
              <input className="inp" type="date" value={form.dateRaised} onChange={(e) => field("dateRaised", e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Project *</span>
              <SearchDropdown
                queryKey="issue-project"
                size="sm"
                placeholder="Select project…"
                refetchAllOnOpen
                fetchFn={fetchProjects}
                value={form.project.name || undefined}
                error={!!validation.errorFor("project")}
                onSelect={(item) => {
                  const next = item ? { id: String(item.id), name: item.name } : blank();
                  // A linked risk must belong to the issue's project: drop it when the project changes
                  if (next.id !== form.project.id) field("linkedRisk", blank());
                  field("project", next);
                }}
              />
              <FieldError msg={validation.errorFor("project")} />
            </label>
            <label className="field">
              <span className="field-label">Linked risk</span>
              <SearchDropdown
                queryKey={`issue-linked-risk-${form?.project?.id || '-'}`}
                size="sm"
                placeholder={form.project.id ? "Link a risk…" : "Select a project first"}
                refetchAllOnOpen
                disabled={!form.project.id}
                fetchFn={(q) => fetchRisks(q, form.project.id, true)}
                value={form.linkedRisk.name}
                onSelect={(item) => field("linkedRisk", item ? { id: String(item.id), name: item.name } : blank())}
              />
            </label>
            <label className="field">
              <span className="field-label">Category</span>
              <SearchDropdown
                queryKey="issue-category"
                size="sm"
                placeholder="Select category…"
                refetchAllOnOpen
                fetchFn={fetchCategories}
                value={form.category.name || undefined}
                onSelect={(item) => field("category", item ? { id: String(item.id), name: item.name } : blank())}
              />
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="field-label">Description *</span>
              <textarea className="inp" rows={3} value={form.description} onChange={(e) => field("description", e.target.value)} />
              <FieldError msg={validation.errorFor("description")} />
            </label>
          </div>
        </Card>

        <Card title="Assessment" style={{ marginBottom: 16 }}>
          <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, 1fr)", gap: 14 }}>
            <label className="field">
              <span className="field-label">Severity</span>
              <select className="sel" value={form.severity} onChange={(e) => field("severity", e.target.value)}>
                {Object.keys(ISSUE_SEVERITY).map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Status</span>
              <select
                className="sel"
                value={form.status}
                onChange={(e) => {
                  field("status", e.target.value);
                  // Closing stamps today's resolution date (the server does the same)
                  if (e.target.value === "Closed") field("resolutionDate", today);
                }}
              >
                {Object.keys(ISSUE_STATUS).map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Escalated</span>
              <select className="sel" value={form.escalated ? "Yes" : "No"} onChange={(e) => field("escalated", e.target.value === "Yes")}>
                <option>No</option>
                <option>Yes</option>
              </select>
            </label>
          </div>
        </Card>

        <Card title="Resolution">
          <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, 1fr)", gap: 14 }}>
            <label className="field">
              <span className="field-label">Owner</span>
              {access.canManage ? (
                <SearchDropdown
                  queryKey="issue-owner"
                  size="sm"
                  placeholder="Assigned to…"
                  refetchAllOnOpen
                  fetchFn={fetchPeople}
                  value={form.assignedTo.name || undefined}
                  onSelect={(item) => field("assignedTo", item ? { id: String(item.id), name: item.name } : blank())}
                />
              ) : (
                <span className="notes-hint">The project manager will be set as owner.</span>
              )}
            </label>
            <label className="field">
              <span className="field-label">Target resolution date</span>
              <input className="inp" type="date" value={form.targetResolutionDate} onChange={(e) => field("targetResolutionDate", e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Resolution date</span>
              <input
                className="inp"
                type="date"
                value={form.resolutionDate}
                disabled={form.status === "Closed"}
                onChange={(e) => field("resolutionDate", e.target.value)}
              />
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="field-label">Business impact</span>
              <textarea
                className="inp"
                rows={2}
                value={form.businessImpact}
                placeholder="Effect on the client, revenue, schedule or delivery"
                onChange={(e) => field("businessImpact", e.target.value)}
              />
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="field-label">Action / resolution plan</span>
              <textarea className="inp" rows={2} value={form.resolutionPlan} onChange={(e) => field("resolutionPlan", e.target.value)} />
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="field-label">Additional comments</span>
              <textarea className="inp" rows={2} value={form.additionalComments} onChange={(e) => field("additionalComments", e.target.value)} />
            </label>
          </div>
        </Card>
      </div>
    </>
  );
}

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <div className="text-xs" style={{ marginTop: 4, color: "var(--red)" }}>{msg}</div>;
}
