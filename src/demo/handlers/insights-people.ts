// People figures of the insight pages: utilisation (submitted hours against capacity, by
// category), timesheet compliance and the department rows that combine them with project rollups.
import type {
  ExecComplianceTotals,
  ExecDepartmentRow,
  ExecPersonCompliance,
  ExecPersonUtil,
  ExecProjectRow,
  ExecUtilTotals,
  TimeStatus,
  UtilBreakdown,
  UtilBucket,
} from "@/lib/data-api";
import { countWorkingDays, firstOfMonth, lastOfMonth, maxIso, minIso, monthKey } from "../clock";
import { W, department, departmentRef, project, type AdminItem, type Employee } from "../world";
import { worst, type Rag } from "../world/metrics";
import {
  CURRENT,
  aggregate,
  byRevenueThenName,
  groupBy,
  pct,
  selectProjects,
  sum,
  type Filters,
} from "./insights-core";

const HOURS_PER_DAY = 8;

export const utilisationRag = (p: number | null): Rag | null =>
  p == null ? null : p > 100 ? "R" : p < 60 ? "A" : "G";
export const complianceRag = (p: number | null): Rag | null =>
  p == null ? null : p >= 95 ? "G" : p >= 85 ? "A" : "R";
const bucketOf = (p: number): UtilBucket =>
  p <= 0 ? "idle" : p < 60 ? "under" : p <= 100 ? "optimal" : "over";

/** Working days employed (hire / release dates) between two dates. */
export const employedDays = (e: Employee, from: string, to: string) =>
  countWorkingDays(maxIso(from, e.hireDate), minIso(to, e.releaseDate ?? to));

/** The app's admin time types (_exec-utilisation ADMIN_TYPES) for the world's admin items, so
 *  the Vacation and Training categories pick them up. */
export function adminLabel(item: AdminItem | undefined): string {
  if (!item) return "Other";
  if (item.category === "vacation") return "Vacation";
  if (item.category === "training")
    return /external/i.test(item.name) ? "External Training" : "Internal Training";
  return item.name === "Travelling" ? "Travel" : item.name;
}
const adminItem = (id?: string) => W.adminItems.find((a) => a.id === id);

const SUBMITTED = ["pending", "approved"];

/** Project resources in project-related departments employed in the period, narrowed by the
 *  filters; with a project or customer filter, those who booked time to it. */
export function resourcesFor(f: Filters): Employee[] {
  const to = f.actualEnd >= f.start ? f.actualEnd : f.end;
  let booked: Set<string> | null = null;
  if (f.project || f.customer) {
    const ids = new Set(
      selectProjects(
        { ...f, subsidiary: "", departments: [], employee: "", accountManager: "" },
        { anyDate: true },
      ).map((p) => p.id),
    );
    booked = new Set(
      W.timeLines
        .filter(
          (l) =>
            l.projectId &&
            ids.has(l.projectId) &&
            Object.keys(l.entries).some((d) => d >= f.start && d <= to),
        )
        .map((l) => l.employeeId),
    );
  }
  return W.employees.filter(
    (e) =>
      e.jobResource &&
      department(e.departmentId)?.projectRelated &&
      (!f.subsidiary || e.subsidiaryId === f.subsidiary) &&
      (!f.departments.length || f.departments.includes(e.departmentId)) &&
      (!f.employee || e.id === f.employee) &&
      (!booked || booked.has(e.id)) &&
      employedDays(e, f.start, to) > 0,
  );
}

// ---- Utilisation ----

interface Hours {
  capacity: number;
  actual: number;
  billable: number;
  project: number;
  planned: number;
}
const emptyHours = (): Hours => ({ capacity: 0, actual: 0, billable: 0, project: 0, planned: 0 });
export const emptyBreakdown = (): UtilBreakdown => ({
  billableProject: 0,
  nonBillableProject: 0,
  presales: 0,
  admin: {},
});

export interface UtilPerson {
  e: Employee;
  total: Hours;
  months: Map<string, Hours>;
  breakdown: UtilBreakdown;
}

/** Each elapsed month's dates inside the period, up to today. */
const monthRanges = (f: Filters) =>
  f.elapsed
    .map((m) => ({
      m,
      from: maxIso(firstOfMonth(m), f.start),
      to: minIso(lastOfMonth(m), f.actualEnd),
    }))
    .filter((r) => r.from <= r.to);

/** Submitted hours (pending + approved), billable (project tasks not flagged non-billable), project
 *  and planned (allocations spread over their working days) against capacity, per person and month.
 *  `byMonth` collects the company breakdown per month. */
export function utilisation(
  f: Filters,
  people: Employee[],
  byMonth?: Map<string, UtilBreakdown>,
): UtilPerson[] {
  const ranges = monthRanges(f);
  const nonBillable = new Map(W.tasks.map((t) => [t.id, t.nonBillable]));
  const out = new Map<string, UtilPerson>();
  for (const e of people) {
    const months = new Map<string, Hours>();
    for (const r of ranges)
      months.set(r.m, { ...emptyHours(), capacity: employedDays(e, r.from, r.to) * HOURS_PER_DAY });
    out.set(e.id, { e, total: emptyHours(), months, breakdown: emptyBreakdown() });
  }
  for (const l of W.timeLines) {
    const p = out.get(l.employeeId);
    if (!p || !SUBMITTED.includes(l.status) || l.month < f.from || l.month > f.to) continue;
    for (const [day, { hours }] of Object.entries(l.entries)) {
      if (day < f.start || day > f.actualEnd) continue;
      const m = p.months.get(monthKey(day));
      const billable = l.kind === "project" && !nonBillable.get(l.taskId ?? "") ? hours : 0;
      const project = l.kind === "project" ? hours : 0;
      if (m)
        Object.assign(m, {
          actual: m.actual + hours,
          billable: m.billable + billable,
          project: m.project + project,
        });
      for (const b of [p.breakdown, byMonth?.get(monthKey(day))]) {
        if (!b) continue;
        if (l.kind === "project") {
          b.billableProject += billable;
          b.nonBillableProject += hours - billable;
        } else if (l.kind === "presales") b.presales += hours;
        else {
          const label = adminLabel(adminItem(l.adminItemId));
          b.admin[label] = (b.admin[label] ?? 0) + hours;
        }
      }
    }
  }
  for (const a of W.allocations) {
    const p = out.get(a.resourceId);
    if (!p || a.resourceType !== "1") continue;
    const perDay = a.hours / Math.max(1, countWorkingDays(a.start, a.end));
    for (const r of ranges) {
      const from = maxIso(maxIso(r.from, a.start), p.e.hireDate);
      const to = minIso(minIso(r.to, a.end), p.e.releaseDate ?? r.to);
      const m = p.months.get(r.m);
      if (m && from <= to) m.planned += countWorkingDays(from, to) * perDay;
    }
  }
  for (const p of out.values())
    for (const m of p.months.values())
      (Object.keys(m) as (keyof Hours)[]).forEach((k) => (p.total[k] += m[k]));
  return [...out.values()];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function personUtil(p: UtilPerson): ExecPersonUtil {
  const t = p.total;
  const utilisationPct = pct(t.actual, t.capacity) ?? 0;
  return {
    id: p.e.id,
    name: p.e.name,
    jobTitle: p.e.jobTitle,
    department: departmentRef(p.e.departmentId),
    hireDate: p.e.hireDate,
    releaseDate: p.e.releaseDate,
    capacity: t.capacity,
    actual: r1(t.actual),
    billable: r1(t.billable),
    project: r1(t.project),
    planned: r1(t.planned),
    utilisationPct,
    billablePct: pct(t.billable, t.capacity) ?? 0,
    projectPct: pct(t.project, t.capacity) ?? 0,
    plannedPct: pct(t.planned, t.capacity) ?? 0,
    bucket: bucketOf(utilisationPct),
    rag: utilisationRag(utilisationPct),
    breakdown: p.breakdown,
  };
}

export function sumBreakdown(list: UtilBreakdown[]): UtilBreakdown {
  const t = emptyBreakdown();
  for (const b of list) {
    t.billableProject += b.billableProject;
    t.nonBillableProject += b.nonBillableProject;
    t.presales += b.presales;
    for (const [k, h] of Object.entries(b.admin)) t.admin[k] = (t.admin[k] ?? 0) + h;
  }
  return t;
}

export function sumUtil(people: UtilPerson[], withBreakdown = false): ExecUtilTotals {
  const t = emptyHours();
  people.forEach((p) => (Object.keys(t) as (keyof Hours)[]).forEach((k) => (t[k] += p.total[k])));
  const utilisationPct = pct(t.actual, t.capacity);
  return {
    headcount: people.length,
    capacity: t.capacity,
    actual: r1(t.actual),
    billable: r1(t.billable),
    project: r1(t.project),
    planned: r1(t.planned),
    utilisationPct,
    billablePct: pct(t.billable, t.capacity),
    projectPct: pct(t.project, t.capacity),
    plannedPct: pct(t.planned, t.capacity),
    rag: utilisationRag(utilisationPct),
    ...(withBreakdown ? { breakdown: sumBreakdown(people.map((p) => p.breakdown)) } : {}),
  };
}

// ---- Compliance ----

export interface MonthCompliance {
  status: TimeStatus;
  submitted: number;
  approved: number;
  pending: number;
  expected: number;
  late: boolean;
  uncompleted: boolean;
}
export interface CompPerson {
  e: Employee;
  months: Map<string, MonthCompliance>;
  row: ExecPersonCompliance;
}

/** Compliance over the ended months of the period (latest 12): due while employed, compliant with
 *  submitted (pending or approved) hours; late = submitted after month end; uncompleted = fewer
 *  hours than working days employed × 8. */
export function compliance(
  f: Filters,
  people: Employee[],
): { months: string[]; people: CompPerson[] } {
  const months = f.elapsed.filter((m) => m < CURRENT).slice(-12);
  const list: CompPerson[] = [];
  for (const e of people) {
    const cells = new Map<string, MonthCompliance>();
    for (const m of months) {
      const days = employedDays(e, firstOfMonth(m), lastOfMonth(m));
      if (!days) continue;
      const lines = W.timeLines.filter((l) => l.employeeId === e.id && l.month === m);
      const hoursOf = (status?: string) =>
        sum(
          lines
            .filter((l) => !status || l.status === status)
            .flatMap((l) => Object.values(l.entries).map((x) => x.hours)),
        );
      const [approved, pending, total] = [hoursOf("approved"), hoursOf("pending"), hoursOf()];
      const submitted = approved + pending;
      const submittedOn = lines
        .filter((l) => SUBMITTED.includes(l.status))
        .reduce((max, l) => (l.submittedOn && l.submittedOn > max ? l.submittedOn : max), "");
      const expected = days * HOURS_PER_DAY;
      cells.set(m, {
        status:
          pending > 0
            ? "Pending"
            : approved > 0
              ? "Approved"
              : total > 0
                ? "Draft"
                : "Not Submitted",
        submitted,
        approved,
        pending,
        expected,
        late: submitted > 0 && submittedOn > lastOfMonth(m),
        uncompleted: submitted > 0 && Math.round(submitted) < expected,
      });
    }
    if (!cells.size) continue;
    const due = [...cells.entries()];
    const total = (k: "submitted" | "approved" | "pending" | "expected") =>
      sum(due.map(([, c]) => c[k]));
    const monthsSubmitted = due.filter(([, c]) => c.submitted > 0).length;
    const compliancePct = pct(monthsSubmitted, due.length);
    list.push({
      e,
      months: cells,
      row: {
        id: e.id,
        name: e.name,
        department: departmentRef(e.departmentId),
        hireDate: e.hireDate,
        releaseDate: e.releaseDate,
        monthsDue: due.length,
        monthsSubmitted,
        compliancePct,
        rag: complianceRag(compliancePct),
        submitted: total("submitted"),
        approved: total("approved"),
        pending: total("pending"),
        expected: total("expected"),
        lastStatus: due[due.length - 1][1].status,
        missingMonths: due.filter(([, c]) => !c.submitted).map(([m]) => m),
        lateMonths: due.filter(([, c]) => c.late).map(([m]) => m),
        uncompletedMonths: due.filter(([, c]) => c.uncompleted).map(([m]) => m),
      },
    });
  }
  return { months, people: list };
}

export function sumCompliance(people: CompPerson[]): ExecComplianceTotals {
  const rows = people.map((p) => p.row);
  const total = (
    k: "monthsDue" | "monthsSubmitted" | "submitted" | "approved" | "pending" | "expected",
  ) => sum(rows.map((r) => r[k]));
  const compliancePct = pct(total("monthsSubmitted"), total("monthsDue"));
  return {
    headcount: rows.length,
    resourceMonths: total("monthsDue"),
    compliantMonths: total("monthsSubmitted"),
    compliancePct,
    rag: complianceRag(compliancePct),
    submitted: total("submitted"),
    approved: total("approved"),
    pending: total("pending"),
    expected: total("expected"),
  };
}

// ---- Departments ----

/** One row per department: project rollup (each of a project's departments) plus utilisation and
 *  compliance (the person's department); overall RAG is the worst of all four. */
export function departmentRows(
  rows: ExecProjectRow[],
  util: UtilPerson[] | null,
  comp: CompPerson[] | null,
): ExecDepartmentRow[] {
  const ids = new Set([
    ...rows.flatMap((r) => project(r.id)?.departmentIds ?? []),
    ...(util ?? []).map((p) => p.e.departmentId),
    ...(comp ?? []).map((p) => p.e.departmentId),
  ]);
  const utilBy = groupBy(util ?? [], (p) => p.e.departmentId);
  const compBy = groupBy(comp ?? [], (p) => p.e.departmentId);
  return [...ids]
    .map((id): ExecDepartmentRow => {
      const people = utilBy.get(id) ?? [];
      const c = compBy.get(id) ?? [];
      const agg = aggregate(rows.filter((r) => project(r.id)?.departmentIds.includes(id)));
      const u = util ? sumUtil(people).rag : null;
      const cr = comp ? sumCompliance(c).rag : null;
      return {
        ...departmentRef(id),
        headcount: people.length || c.length,
        ...agg,
        utilisationPct: util ? sumUtil(people).utilisationPct : null,
        utilisationRag: u,
        compliancePct: comp ? sumCompliance(c).compliancePct : null,
        complianceRag: cr,
        overallRag: worst(agg.revenueRag, agg.budgetRag, u, cr),
      };
    })
    .sort(byRevenueThenName);
}
