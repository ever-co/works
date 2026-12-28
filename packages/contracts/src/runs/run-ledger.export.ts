import { csvCell } from '../csv-cell.js';
import type { RunLedgerRow } from './run-ledger.types.js';

/** A ledger export larger than either limit is refused before its first byte. */
export const RUN_LEDGER_EXPORT_MAX_ROWS = 50_000;
export const RUN_LEDGER_EXPORT_MAX_DAYS = 92;

/** Characters of a run's summary one cell carries. */
export const RUN_LEDGER_EXPORT_SUMMARY_MAX_CHARS = 500;

/** Stable code of the refusal. */
export const RUN_LEDGER_EXPORT_TOO_LARGE_CODE = 'runs.exportTooLarge';

/** Body of the 400 an export over a limit answers with. */
export interface RunLedgerExportRefusal {
	code: typeof RUN_LEDGER_EXPORT_TOO_LARGE_CODE;
	reason: 'rows' | 'days';
	limit: number;
	actual: number;
	message: string;
}

/** One line of the export. `null` means "not measured" and stays an empty cell, never 0. */
export type RunLedgerExportRow = Pick<
	RunLedgerRow,
	| 'startedAt'
	| 'finishedAt'
	| 'createdAt'
	| 'durationMs'
	| 'agentName'
	| 'triggerKind'
	| 'status'
	| 'totalTokens'
	| 'costCents'
	| 'missionTitle'
	| 'taskTitle'
	| 'workName'
	| 'summary'
	| 'agentId'
	| 'taskId'
	| 'workId'
> & {
	/** The model that answered the run; null when no model call was recorded. */
	modelId: string | null;
	runId: string;
};

/**
 * Column order of the file. New columns go at the end, so a sheet that reads
 * the earlier ones by position keeps working.
 */
export const RUN_LEDGER_EXPORT_COLUMNS = [
	'startedAt',
	'finishedAt',
	'createdAt',
	'durationMs',
	'agentName',
	'triggerKind',
	'status',
	'modelId',
	'totalTokens',
	'costCents',
	'missionTitle',
	'taskTitle',
	'workName',
	'summary',
	'agentId',
	'taskId',
	'workId',
	'runId'
] as const satisfies readonly (keyof RunLedgerExportRow)[];

/** The header line, newline included. */
export function runLedgerExportHeader(): string {
	return `${RUN_LEDGER_EXPORT_COLUMNS.join(',')}\n`;
}

/** One run as a CSV line, newline included. */
export function runLedgerExportLine(row: RunLedgerExportRow): string {
	const cells = RUN_LEDGER_EXPORT_COLUMNS.map((column) => csvCell(row[column]));
	return `${cells.join(',')}\n`;
}
