/* ============================================================
   Timesheet API layer — the network boundary for TimesheetGrid.
   These are stubs today; swap the bodies for real fetch() calls
   once the backend endpoints exist.
   ============================================================ */

import type {
	TimesheetDraftRequest,
	TimesheetLine,
	TimesheetSaveResponse,
} from "./timesheet";
import { recordTimesheets } from "./data-api";

const draftId = (year: number, month: number) =>
	`ts_${year}_${String(month + 1).padStart(2, "0")}`;

/** Persist the current entries as a draft (RECORD_TIMESHEETS, subaction "draft"). */
export const saveTimesheetDraft = async (
	payload: TimesheetDraftRequest,
): Promise<TimesheetSaveResponse> => {
	await recordTimesheets(payload, "draft");
	return { id: draftId(payload.year, payload.month), status: "draft" };
};

/** Submit the timesheet for approval (RECORD_TIMESHEETS, subaction "submit"). */
export const submitTimesheet = async (
	payload: TimesheetDraftRequest,
): Promise<TimesheetSaveResponse> => {
	await recordTimesheets(payload, "submit");
	return { id: draftId(payload.year, payload.month), status: "submitted" };
};

/**
 * Catalogue of lines a user may add to a section for the given period
 * (e.g. project tasks, pre-sales items, leave types not already on the grid).
 */
export const fetchAddableLines = async (
	sectionCode: string,
	period: { year: number; month: number },
): Promise<TimesheetLine[]> => {
	// TODO: return (await fetch(`${API_BASE}/addable?section=${sectionCode}&year=${period.year}&month=${period.month + 1}`)).json()
	console.info(`[timesheet-api] fetch addable lines`, { sectionCode, period });
	return [];
};
