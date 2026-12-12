// Reference-data lookups: work calendar, subsidiaries, departments, people, customers and lists.
import { HOLIDAYS, NON_WORKING_DAY_NAMES, TODAY, WORKING_DAY_NAMES } from "../clock";
import { W, employee, project, refOf, type Ref } from "../world";
import { ok, matches, truthy, type HandlerMap } from "./types";

const named = (rows: Ref[], q?: string) => rows.filter((r) => matches(q, r.name)).map(refOf);

export const lookups: HandlerMap = {
  GET_WORK_CALENDAR: () =>
    ok({
      workingDay: WORKING_DAY_NAMES,
      nonWorkingDay: NON_WORKING_DAY_NAMES,
      holidays: HOLIDAYS.filter((h) => h.date >= `${TODAY.slice(0, 4)}-01-01`),
    }),

  GET_SUBSIDIARIES: ({ params }) =>
    ok(W.subsidiaries.filter((s) => matches(params.q, s.name)).map((s) => ({ id: s.id, name: s.name, currency: { id: "1", name: s.currency } }))),

  // internalProjectDept: only departments that run projects (the New Project picker)
  GET_DEPARTMENTS: ({ params }) =>
    ok(named(params.internalProjectDept === "true" ? W.departments.filter((d) => d.projectRelated) : W.departments, params.q)),

  GET_EMPLOYEES: ({ params }) => {
    let rows = W.employees.filter((e) => truthy(params.includeLeavers) || !e.releaseDate);
    if (params.type === "pm") rows = rows.filter((e) => e.roles.includes("project_manager"));
    if (params.type === "am") rows = rows.filter((e) => e.salesRep);
    if (params.type === "pr") rows = rows.filter((e) => e.jobResource);
    return ok(rows.filter((e) => matches(params.q, e.name)).map(refOf));
  },

  GET_CUSTOMERS: ({ params }) =>
    ok(
      W.customers
        .filter((c) => (!params.subsidiary || c.subsidiaryId === params.subsidiary) && matches(params.q, c.name))
        .map((c) => ({ ...refOf(c), accountManager: refOf(employee(c.amId)) })),
    ),

  GET_PROJECT_CLASSIFICATION: ({ params }) => ok(named(W.classifications, params.q)),
  GET_ACTIVITY_CODES: ({ params }) => ok(named(W.activityCodes, params.q)),
  GET_PROJECT_RISK_ISSUE_CATEGORY: ({ params }) => ok(named(W.riskIssueCategories, params.q)),
  GET_LESSONS_LEARNED_CLASSIFICATION: ({ params }) => ok(named(W.lessonClassifications, params.q)),
  GET_PROJECT_FILE_CATEGORY: ({ params }) => ok(named(W.projectFileCategories, params.q)),
  GET_CLASSES: ({ params }) => ok(params.subsidiary ? named(W.classes, params.q) : []),
  GET_LOCATIONS: ({ params }) => ok(params.subsidiary ? named(W.locations, params.q) : []),

  GET_CURRENCIES: ({ params }) =>
    ok(W.currencies.filter((c) => matches(params.q, c.name)).map((c) => ({ id: c.id, name: c.name, description: c.symbol }))),

  GET_EXPENSE_CATEGORIES: ({ params }) =>
    ok(params.subsidiary ? W.expenseCategories.filter((c) => matches(params.q, c.name)).map((c) => ({ id: c.id, name: c.name, description: c.description })) : []),

  GET_MY_DEPARTMENT: ({ params, session }) => {
    const e = employee(params.employeeId || session.employeeId);
    const d = W.departments.find((x) => x.id === e?.departmentId);
    return ok(d ? refOf(d) : null);
  },

  /** Internal (employees who book time) or External (vendors) resources for allocations. */
  GET_RESOURCES: ({ params }) => {
    const rows: Ref[] = params.resourceType === "2" ? W.vendors : W.employees.filter((e) => e.jobResource && !e.releaseDate);
    return ok(rows.filter((r) => matches(params.q, r.name)).map(refOf));
  },

  GET_ALLOCATION_BILLING_ITEM: ({ params }) => {
    const external = !truthy(params.isInternalResource);
    const rows = W.billingItems.filter((b) => (external ? b.id === "507" : b.id !== "507"));
    return ok(rows.filter((b) => matches(params.q, b.name)).map(refOf));
  },

  GET_PROJECT_DEPARTMENTS: ({ params }) => {
    const p = project(params.projectId);
    const ids = p?.departmentIds.length ? p.departmentIds : W.departments.filter((d) => d.projectRelated).map((d) => d.id);
    return ok(ids.map((id) => refOf(W.departments.find((d) => d.id === id))));
  },
};
