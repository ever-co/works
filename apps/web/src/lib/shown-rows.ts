/** `?shown=200` in the address: how many rows of a long list are on the page. */
export const SHOWN_ROWS_PARAM = 'shown';
/** `?status=blocked` in the address of a tab of Tasks: the status its list is narrowed to. */
export const TASK_STATUS_PARAM = 'status';

/** The most rows the lists accept in one read. */
const READ_LIMIT = 200;
/** Keeps a typed address from asking for a page no browser can draw. */
const MAX_SHOWN_ROWS = 5000;

/** Rows a tab of Tasks loads at first, and adds with each "Show more". */
export const SCOPED_TASKS_STEP = 100;
/** The same for the archived Agents. */
export const ARCHIVED_AGENTS_STEP = 50;

export type ShownRowsParam = string | string[] | null | undefined;

interface RowsPage<Row> {
    data: Row[];
    meta?: { total: number };
}

/** Always a whole number of steps, and never less than one. */
export function parseShownRows(param: ShownRowsParam, step: number): number {
    const text = Array.isArray(param) ? param[0] : param;
    const asked = Number.parseInt(text ?? '', 10);
    if (!Number.isFinite(asked) || asked <= step) return step;
    const steps = Math.ceil(Math.min(asked, MAX_SHOWN_ROWS) / step);
    return steps * step;
}

/** What "Show more" asks for after `param`; null once the page holds all it can. */
export function nextShownRows(param: ShownRowsParam, step: number): number | null {
    const shown = parseShownRows(param, step);
    if (shown >= MAX_SHOWN_ROWS) return null;
    return shown + step;
}

function withoutDoubles<Row extends { id: string }>(rows: Row[]): Row[] {
    const byId = new Map(rows.map((row) => [row.id, row]));
    return [...byId.values()];
}

/** The first `shown` rows of a list and how many it has in all. */
export async function readShownRows<Row extends { id: string }>(
    shown: number,
    readPage: (page: { limit: number; offset?: number }) => Promise<RowsPage<Row>>,
): Promise<{ rows: Row[]; total: number }> {
    const first = await readPage({ limit: Math.min(shown, READ_LIMIT) });
    const total = first.meta?.total ?? first.data.length;
    const wanted = Math.min(shown, total);
    const offsets: number[] = [];
    for (let offset = READ_LIMIT; offset < wanted; offset += READ_LIMIT) {
        offsets.push(offset);
    }
    const others = await Promise.all(
        offsets.map((offset) => readPage({ limit: Math.min(READ_LIMIT, wanted - offset), offset })),
    );
    const rows = [first, ...others].flatMap((page) => page.data);
    return { rows: withoutDoubles(rows), total };
}
