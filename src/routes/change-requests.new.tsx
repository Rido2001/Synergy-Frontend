// Create Change Request — raises a project change request via CREATE_PROJECT_CR.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { PageHead, Card } from "@/components/ui-kit";
import AttachmentPicker, { readAsBase64 } from "@/components/AttachmentPicker";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { toast } from "@/lib/toast";
import { required } from "@/lib/validation";
import { useFormValidation } from "@/hooks/useFormValidation";
import { useUser } from "@/context/UserContext";import {
  createProjectChangeRequest,
  getManagedProjects,
  getProjects,
  type CreateChangeRequestInput,
  type NamedRef,
} from "@/lib/data-api";

const blank = (): NamedRef => ({ id: "", name: "" });
const toItem = (r: NamedRef): DropdownItem => ({ id: r.id, name: r.name });

interface Form {
  project: NamedRef;
  title: string;
  description: string;
  scopeImpact: string;
  scheduleImpact: string;
  costImpact: string;
  qualityImpact: string;
}

const SCHEMA = {
  project: required("Select a project"),
  title: required("Enter a title"),
  description: required("Describe the requested change"),
};

export default function CreateChangeRequest() {
  const navigate = useNavigate();
  const roleId = useUser().user.roleId;
  const [searchParams] = useSearchParams();
  const projId = searchParams.get("projId");
  const projName = searchParams.get("projName") || '';
  // Return to the originating project when launched from there, else the CR register.
  const backTo = projId ? `/projects/${projId}` : "/change-requests";

  const [form, setForm] = useState<Form>({
    project: projId ? { id: projId, name: projName } : blank(),
    title: "",
    description: "",
    scopeImpact: "",
    scheduleImpact: "",
    costImpact: "",
    qualityImpact: "",
  });
  const [files, setFiles] = useState<File[]>([]);

  const validation = useFormValidation(form, SCHEMA);
  const field = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    validation.touch(k);
  };

  const mutation = useMutation({
    mutationFn: async (input: CreateChangeRequestInput) => {
      const documents = files.length
        ? await Promise.all(
            files.map(async (f) => ({ name: f.name, type: f.type, base64: await readAsBase64(f) })),
          )
        : undefined;
      return createProjectChangeRequest({ ...input, documents });
    },
    onSuccess: (res, input) => {
      toast.success(
        input.subaction === "draft" ? "Change request saved as draft" : "Change request sent for approval",
        res.ref ? `Ref ${res.ref}` : undefined,
      );
      navigate(backTo);
    },
    onError: (err, input) =>
      toast.error(
        input.subaction === "draft" ? "Couldn't save change request" : "Couldn't submit change request",
        err instanceof Error ? err.message : "Please try again.",
      ),
  });
  const busy = mutation.isPending ? mutation.variables?.subaction : null;

  function submit(subaction: "draft" | "submit") {
    if (!validation.valid) {
      validation.touchAll();
      return;
    }
    mutation.mutate({
      subaction,
      project: form.project,
      title: form.title.trim(),
      description: form.description.trim(),
      scopeImpact: form.scopeImpact.trim(),
      scheduleImpact: form.scheduleImpact.trim(),
      costImpact: form.costImpact.trim(),
      qualityImpact: form.qualityImpact.trim(),
    });
  }

  // A PM raises CRs on the projects he manages; PMO / portfolio manager / admin on any project
  const fetchProjects = (q: string) =>
    roleId === "pmo" || roleId === "portfolio_manager" || roleId === "admin"
      ? getProjects({ page: 1, pageSize: 20, search: q.trim() || undefined }).then((r) =>
          r.data.map((p) => ({ id: String(p.id), name: [p.ref, p.name].filter(Boolean).join(" ") })),
        )
      : getManagedProjects(q.trim()).then((r) => r.map(toItem));

  return (
    <>
      <PageHead
        crumbs={["Governance", "Change requests", "New"]}
        title="New change request"
        subtitle="Describe the change and assess its impact on scope, schedule, cost and quality."
        actions={
          <div className="flex items-center gap-2">
            <button className="btn" onClick={() => navigate(backTo)}>
              <ArrowLeft size={14} /> Back
            </button>
            <button className="btn" onClick={() => submit("draft")} disabled={mutation.isPending}>
              {busy === "draft" ? "Saving…" : "Save as draft"}
            </button>
            <button className="btn primary" onClick={() => submit("submit")} disabled={mutation.isPending}>
              {busy === "submit" ? "Saving…" : "Send for approval"}
            </button>
          </div>
        }
      />

      <div className="page-body">
        <Card title="Change request details" style={{ marginBottom: 16 }}>
          <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, 1fr)", gap: 14 }}>
            <label className="field">
              <span className="field-label">Project *</span>
              <SearchDropdown
                queryKey="cr-project"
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
              <span className="field-label">Title *</span>
              <input
                className="inp"
                placeholder="Short summary of the change"
                value={form.title}
                onChange={(e) => field("title", e.target.value)}
              />
              <FieldError msg={validation.errorFor("title")} />
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="field-label">Description *</span>
              <textarea
                className="inp"
                rows={4}
                placeholder="What is being changed, why it is needed and what it affects"
                value={form.description}
                onChange={(e) => field("description", e.target.value)}
              />
              <FieldError msg={validation.errorFor("description")} />
            </label>
          </div>
        </Card>

        <Card title="Impact assessment" subtitle="Scope · Schedule · Cost · Quality">
          <div className="form-grid" style={{ gridTemplateColumns: "1fr", gap: 14 }}>
            <label className="field">
              <span className="field-label">Scope</span>
              <textarea className="inp" rows={3} placeholder="What is added, removed or changed" value={form.scopeImpact} onChange={(e) => field("scopeImpact", e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Schedule</span>
              <textarea className="inp" rows={3} placeholder="Effect on milestones, duration or go-live date" value={form.scheduleImpact} onChange={(e) => field("scheduleImpact", e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Cost</span>
              <textarea className="inp" rows={3} placeholder="Budget, resources or supplier cost impact" value={form.costImpact} onChange={(e) => field("costImpact", e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Quality</span>
              <textarea className="inp" rows={3} placeholder="Effect on acceptance criteria, testing or standards" value={form.qualityImpact} onChange={(e) => field("qualityImpact", e.target.value)} />
            </label>
          </div>
        </Card>

        <Card
          title="Attachments"
          subtitle={`Supporting files${files.length ? ` — ${files.length}/5` : ""}`}
          style={{ marginTop: 16 }}
        >
          <AttachmentPicker files={files} onChange={setFiles} />
        </Card>
      </div>
    </>
  );
}

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <div className="text-xs" style={{ marginTop: 4, color: "var(--red)" }}>{msg}</div>;
}
