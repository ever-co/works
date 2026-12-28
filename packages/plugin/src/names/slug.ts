/**
 * Convert free text to a URL-safe slug.
 *
 * **Behavioural details worth knowing:**
 *
 *   - **NFKD normalisation** decomposes accented characters (`é`
 *     → `e` + combining accent), then the `[^\w-]+` strip removes
 *     the combining marks. Net: `"Café Latté"` → `"cafe-latte"`.
 *   - **CJK / Arabic / emoji disappear entirely.** `\w` is ASCII
 *     `[A-Za-z0-9_]` only, so `"日本語"` slugifies to `""`. Callers
 *     that need to support non-Latin scripts must add a Unicode
 *     transliteration pass upstream (e.g. `unidecode`) before
 *     calling this.
 *   - **`_` is preserved** — `\w` includes underscore. `"foo_bar"`
 *     stays `"foo_bar"`. URLs accept it, but if you want a strict
 *     hyphen-only slug, the caller has to post-process.
 *   - **Empty result possible** — input made entirely of stripped
 *     chars returns `""`. Callers that need a guaranteed non-empty
 *     slug must check + fall through (e.g. to a UUID).
 */
export function slugifyText(text: string): string {
	return text
		.toString()
		.normalize('NFKD') // Normalize accented characters
		.toLowerCase()
		.trim()
		.replace(/\s+/g, '-')
		.replace(/[^\w-]+/g, '')
		.replace(/--+/g, '-');
}

/**
 * Whether a text has a letter or a digit of any alphabet, so that it can name something. Signs
 * that {@link slugifyText} writes out as letters count too ("™" gives `tm`).
 */
export function hasLetterOrDigit(text: string): boolean {
	return /[\p{L}\p{N}]/u.test(text.normalize('NFKD'));
}

/** Whether {@link slugifyText} leaves out letters or digits of the text, as in "Отчёт 2026". */
export function losesLettersInSlug(text: string): boolean {
	return /(?!\w)[\p{L}\p{N}]/u.test(text.normalize('NFKD'));
}
