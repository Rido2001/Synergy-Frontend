// Create Risk — logs a project risk via CREATE_PROJECT_RISK.
import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { PageHead, Card, Tag } from "@/components/ui-kit";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { toast } from "@/lib/toast";
import { required } from "@/lib/validation";
import { useFormValidation } from "@/hooks/useFormValidation";
import { useRiskIssueAccess } from "@/hooks/useRiskIssueAccess";
import {
  createProjectRisk,
  getEmployees,
  getRiskIssueCategories,
  type CreateRiskInput,
  type NamedRef,
} from "@/lib/data-api";
import { RISK_STATUS, SCALE, scoreBand } from "@/lib/risk-issue";

const blank = (): NamedRef => ({ id: "", name: "" });
const toItem = (r: NamedRef): DropdownItem => ({ id: r.id, name: r.name });

interface Form {
  dateRaised: string;
  project: NamedRef;
  category: NamedRef;
  description: string;
  probability: number;
  impact: number;
  personAccountable: NamedRef;
  status: string;
  mitigationActions: string;
  contingencyPlan: string;
  additionalComments: string;
}

const SCHEMA = {
  project: required("Select a project"),
  description: required("Describe the risk"),
};

export default function CreateRisk() {
  const access = useRiskIssueAccess();
  const navigate = useNavigate();
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [searchParams] = useSearchParams();
  const projId = searchParams.get("projId");
  const projName = searchParams.get("projName") || "";
  // Return to the originating project when launched from there, else the risk register.
  const backTo = projId ? `/projects/${projId}` : "/risks";

  const [form, setForm] = useState<Form>({
    dateRaised: today,
    project: projId ? { id: projId, name: projName } : blank(),
    category: blank(),
    description: "",
    probability: 3,
    impact: 3,
    personAccountable: blank(),
    status: "Open",
    mitigationActions: "",
    contingencyPlan: "",
    additionalComments: "",
  });

  const validation = useFormValidation(form, SCHEMA);
  const field = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    validation.touch(k);
  };

  const score = form.probability * form.impact;
  const band = scoreBand(score);

  const mutation = useMutation({
    mutationFn: (input: CreateRiskInput) => createProjectRisk(input),
    onSuccess: (res) => {
      toast.success("Risk logged", res.ref ? `Ref ${res.ref}` : undefined);
      navigate(backTo);
    },
    onError: (err) => toast.error("Couldn't log risk", err instanceof Error ? err.message : "Please try again."),
  });

  function submit() {
    if (!validation.valid) {
      validation.touchAll();
      return;
    }
    mutation.mutate({
      dateRaised: form.dateRaised,
      project: form.project.id,
      category: form.category.id,
      description: form.description.trim(),
      probability: form.probability,
      impact: form.impact,
      personAccountable: form.personAccountable.id,
      status: RISK_STATUS[form.status] ?? "",
      mitigationAction: form.mitigationActions.trim(),
      contingencyPlan: form.contingencyPlan.trim(),
      additionalComments: form.additionalComments.trim(),
    });
  }

  const fetchProjects = (q: string) => access.fetchProjects(q).then((r) => r.map(toItem));
  const fetchCategories = (q: string) => getRiskIssueCategories(q.trim() || undefined).then((r) => r.map(toItem));
  const fetchPeople = (q: string) => getEmployees({ q: q.trim() || undefined }).then((r) => r.map(toItem));

  return (
    <>
      <PageHead
        crumbs={["Governance", "Risk log"]}
        title="New risk"
        subtitle="Capture the risk, score the exposure and agree the response."
        actions={
          <div className="flex items-center gap-2">
            <button className="btn" onClick={() => navigate(backTo)}>
              <ArrowLeft size={14} /> Back
            </button>
            <button className="btn primary" onClick={submit} disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save risk"}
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
                queryKey="risk-project"
                size="sm"
                placeholder="Select project…"
                refetchAllOnOpen
                fetchFn={fetchProjects}
                value={form.project.name || undefined}
                error={!!validation.errorFor("project")}
                onSelect={(item) => field("project", item ? { id: String(item.id), name: item.name } : blank())}
              />
              <FieldError msg={validation.errorFor("project")} />
            </label>
            <label className="field">
              <span className="field-label">Category</span>
              <SearchDropdown
                queryKey="risk-category"
                size="sm"
                placeholder="Select category…"
                refetchAllOnOpen
                fetchFn={fetchCategories}
                value={form.category.name || undefined}
                onSelect={(item) => field("category", item ? { id: String(item.id), name: item.name } : blank())}
              />
            </label>
            <label className="field">
              <span className="field-label">Owner</span>
              {access.canManage ? (
                <SearchDropdown
                  queryKey="risk-owner"
                  size="sm"
                  placeholder="Person accountable…"
                  refetchAllOnOpen
                  fetchFn={fetchPeople}
                  value={form.personAccountable.name || undefined}
                  onSelect={(item) => field("personAccountable", item ? { id: String(item.id), name: item.name } : blank())}
                />
              ) : (
                <span className="notes-hint">The project manager will be set as owner.</span>
              )}
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="field-label">Description *</span>
              <textarea
                className="inp"
                rows={3}
                placeholder="Because of X, Y may happen, resulting in Z"
                value={form.description}
                onChange={(e) => field("description", e.target.value)}
              />
              <FieldError msg={validation.errorFor("description")} />
            </label>
          </div>
        </Card>

        <Card title="Assessment" subtitle="Likelihood × impact on a 1–5 scale" style={{ marginBottom: 16 }}>
          <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, 1fr)", gap: 14 }}>
            <label className="field">
              <span className="field-label">Likelihood</span>
              <select className="sel" value={form.probability} onChange={(e) => field("probability", Number(e.target.value))}>
                {SCALE.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Impact</span>
              <select className="sel" value={form.impact} onChange={(e) => field("impact", Number(e.target.value))}>
                {SCALE.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <div className="field">
              <span className="field-label">Risk score</span>
              <div className="flex items-center gap-2" style={{ height: 36 }}>
                <span className="mono-tnum strong" style={{ fontSize: 20 }}>{score}</span>
                <Tag color={band.tone}>{band.label}</Tag>
              </div>
            </div>
            <label className="field">
              <span className="field-label">Status</span>
              <select className="sel" value={form.status} onChange={(e) => field("status", e.target.value)}>
                {Object.keys(RISK_STATUS).map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="field-label">Mitigation actions</span>
              <textarea className="inp" rows={2} value={form.mitigationActions} onChange={(e) => field("mitigationActions", e.target.value)} />
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="field-label">Contingency plan</span>
              <textarea className="inp" rows={2} value={form.contingencyPlan} onChange={(e) => field("contingencyPlan", e.target.value)} />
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
