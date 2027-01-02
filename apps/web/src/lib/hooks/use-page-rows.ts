import { useState } from 'react';

/**
 * The rows the server part of a page read, kept in the page because it changes them. `null` stands
 * for a list that could not be read: `isMissing` is true until the page was read again. What was
 * added meanwhile is part of the list that comes then.
 */
export function usePageRows<Row>(fromPage: Row[] | null) {
    const [rows, setRows] = useState<Row[]>(fromPage ?? []);
    const [isMissing, setIsMissing] = useState(fromPage === null);

    const replaceRows = (wholeList: Row[]) => {
        setRows(wholeList);
        setIsMissing(false);
    };

    if (isMissing && fromPage !== null) replaceRows(fromPage);

    return { rows, setRows, replaceRows, isMissing };
}
