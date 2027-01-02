/**
 * Text files whose Content-Type a browser leaves out, or names after the program that opens them
 * (a `.csv` on a computer with a spreadsheet program).
 */
const TEXT_TYPE_BY_ENDING: ReadonlyMap<string, string> = new Map([
    ['txt', 'text/plain'],
    ['md', 'text/markdown'],
    ['markdown', 'text/markdown'],
    ['csv', 'text/csv'],
    ['tsv', 'text/tab-separated-values'],
    ['json', 'application/json'],
    ['yaml', 'text/yaml'],
    ['yml', 'text/yaml'],
]);

/** The Content-Type of an uploaded file, lowercased and without parameters. */
export function typeOfUpload(name: string, declared: string | undefined): string {
    const ending = name.split('.').at(-1)?.toLowerCase() ?? '';
    const textType = TEXT_TYPE_BY_ENDING.get(ending);
    if (textType) return textType;
    const [type] = (declared ?? '').split(';');
    return type.trim().toLowerCase();
}
