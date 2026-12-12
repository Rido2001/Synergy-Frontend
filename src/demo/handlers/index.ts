// Every demo handler, keyed by Suitelet action. Each area lives in its own module.
import { dashboards } from "./dashboards";
import { governance } from "./governance";
import { insights } from "./insights";
import { lookups } from "./lookups";
import { projects } from "./projects";
import { resources } from "./resources";
import { scheduleTasks } from "./schedule-tasks";
import { timeExpense } from "./time-expense";
import type { HandlerMap } from "./types";

export const HANDLERS: HandlerMap = {
  ...lookups,
  ...projects,
  ...scheduleTasks,
  ...governance,
  ...timeExpense,
  ...resources,
  ...dashboards,
  ...insights,
};
