import type {
    ImportItemsResponse,
    ItemImportCheckResponse,
    ItemImportRow,
} from '../../../services/api.service';

/** What there is to say about one row of the file. */
export interface RowRemark {
    /** Counted from 1 without the header row, as the import of the app counts. */
    row: number;
    name: string | null;
    reasons: string[];
}

export interface FileCheck {
    rows: number;
    new: number;
    /** Rows that are an item the Work has already. */
    existing: number;
    refused: RowRemark[];
    warnings: RowRemark[];
    /** Columns of the file that no field of an item belongs to. */
    unusedColumns: string[];
}

function remarkOn(row: ItemImportRow, reasons: string[]): RowRemark {
    return { row: row.rowIndex + 1, name: row.data?.name ?? null, reasons };
}

export function readCheck(answer: ItemImportCheckResponse): FileCheck {
    const { headers, suggestedMapping, validationResults } = answer;
    const accepted = validationResults.filter((row) => row.valid);
    const refused = validationResults.filter((row) => !row.valid);
    const existing = accepted.filter((row) => row.duplicate !== undefined);
    const remarkable = accepted.filter((row) => row.warnings.length > 0);
    return {
        rows: validationResults.length,
        new: accepted.length - existing.length,
        existing: existing.length,
        refused: refused.map((row) => remarkOn(row, row.errors)),
        warnings: remarkable.map((row) => remarkOn(row, row.warnings)),
        unusedColumns: headers.filter((header) => header && !suggestedMapping[header]),
    };
}

/** The rows the import itself could not write, although the check accepted them. */
export function readFailures(rows: ItemImportRow[], { errors }: ImportItemsResponse): RowRemark[] {
    const byIndex = new Map(rows.map((row) => [row.rowIndex, row]));
    return errors.map(({ rowIndex, message }) => {
        const name = byIndex.get(rowIndex)?.data?.name ?? null;
        return { row: rowIndex + 1, name, reasons: [message] };
    });
}

/** A file without one of the needed columns refuses every row; a terminal shows the first ones. */
const LONGEST_LIST = 50;

export function describeRows(remarks: RowRemark[]): string[] {
    const lines = remarks.slice(0, LONGEST_LIST).map(({ row, name, reasons }) => {
        let label = `Row ${row}`;
        if (name) {
            label = `Row ${row} (${name})`;
        }
        return `${label}: ${reasons.join('; ')}`;
    });
    const hidden = remarks.length - lines.length;
    if (hidden > 0) {
        lines.push(`and ${hidden} more. --json lists every one of them`);
    }
    return lines;
}
