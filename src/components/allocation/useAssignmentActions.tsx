// Create / edit / remove wiring shared by the Board, Table and People views: one editor
// modal, busy state per assignment, and success toasts with Undo.
import { useState } from "react";
import { toast } from "sonner";
import { AssignmentEditor, type AssignmentDraft } from "@/components/allocation/AssignmentEditor";
import type { AllocationAssignment, AllocationResource, AllocationTask } from "@/lib/allocation-data";

type Options = {
  tasks: AllocationTask[];
  resources: AllocationResource[];
  assignments: AllocationAssignment[];
  onCreate: (draft: AssignmentDraft) => void | Promise<void>;
  onUpdate: (assignment: AllocationAssignment) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  /** View only (not the Project Manager): writes are no-ops and the editor opens read-only. */
  readOnly?: boolean;
};

export type AssignmentActions = ReturnType<typeof useAssignmentActions>;

export function useAssignmentActions({ tasks, resources, assignments, onCreate, onUpdate, onDelete, readOnly = false }: Options) {
  const [editor, setEditor] = useState<{ task: AllocationTask; draft: AssignmentDraft } | null>(null);
  /** Assignment ids currently being persisted, so their rows/bars can show a busy state. */
  const [savingIds, setSavingIds] = useState<string[]>([]);

  const nameOf = (a: { resourceId: string; resourceName?: string }) =>
    resources.find((r) => r.id === a.resourceId)?.name || a.resourceName || "Resource";

  async function withSaving<T>(id: string, run: () => Promise<T> | T) {
    setSavingIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
    try {
      return await Promise.resolve(run());
    } finally {
      setSavingIds((ids) => ids.filter((x) => x !== id));
    }
  }

  async function commitUpdate(next: AllocationAssignment, previous: AllocationAssignment, message: string) {
    if (readOnly) return;
    await withSaving(next.id, () => onUpdate(next));
    toast.success(message, {
      action: { label: "Undo", onClick: () => void withSaving(previous.id, () => onUpdate(previous)) },
    });
  }

  function openNew(task: AllocationTask, range?: { start: string; end: string }) {
    if (readOnly) return;
    setEditor({
      task,
      draft: {
        taskId: task.id,
        resourceId: "",
        resourceName: "",
        role: "",
        start: range?.start ?? task.start,
        end: range?.end ?? task.end,
      },
    });
  }

  function openEdit(a: AllocationAssignment) {
    const task = tasks.find((t) => t.id === a.taskId);
    if (task) setEditor({ task, draft: { ...a } });
  }

  async function remove(a: AllocationAssignment) {
    if (readOnly) return;
    await Promise.resolve(onDelete(a.id));
    toast.success(`${nameOf(a)} removed from the task`, {
      action: { label: "Undo", onClick: () => void onCreate({ ...a }) },
    });
  }

  const element = editor && (
    <AssignmentEditor
      task={editor.task}
      draft={editor.draft}
      resources={resources}
      assignments={assignments}
      readOnly={readOnly}
      onClose={() => setEditor(null)}
      onSave={async (draft) => {
        const previous = draft.id ? assignments.find((a) => a.id === draft.id) : undefined;
        if (previous) {
          await commitUpdate(draft as AllocationAssignment, previous, `${nameOf(draft)} updated`);
        } else {
          // Keep the modal open (with its saving spinner) until the create resolves;
          // the page adds an optimistic row and reverts on error.
          await Promise.resolve(onCreate(draft));
          toast.success(`${nameOf(draft)} assigned to “${editor.task.name}”`);
        }
        setEditor(null);
      }}
      onDelete={async (id) => {
        const removed = assignments.find((a) => a.id === id);
        if (removed) await remove(removed);
        setEditor(null);
      }}
    />
  );

  return { openNew, openEdit, remove, commitUpdate, savingIds, nameOf, element, readOnly };
}
