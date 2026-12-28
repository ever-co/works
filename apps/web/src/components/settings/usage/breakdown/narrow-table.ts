/**
 * In a narrow panel a row of figures takes a second line: the name keeps the whole width and three
 * equal columns stand below it, the headings in the same order. Needs an `@container` around it.
 * Some browsers stop announcing a table whose rows are a grid, so its elements name their roles.
 */
export const NARROW_TABLE = '@max-sm:block';
export const NARROW_ROW = '@max-sm:grid @max-sm:grid-cols-3';
export const NARROW_NAME = '@max-sm:col-span-3 @max-sm:max-w-none @max-sm:pb-0.5';
export const NARROW_FIGURE = '@max-sm:ps-2 @max-sm:pt-0';
