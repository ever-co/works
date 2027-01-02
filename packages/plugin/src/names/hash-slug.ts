import { createHash } from 'node:crypto';
import { slugifyText } from './slug.js';

/**
 * {@link slugifyText}, or `<prefix>-<hash of the text>` when no letter or digit survives it.
 *
 * A name in Japanese, Arabic or Russian becomes `""`, and `"-"` once it has a space, so two such
 * names would share one slug. The hash gives each name its own, the same one every time.
 */
export function slugifyOrHash(text: string, prefix: string): string {
	const slug = slugifyText(text);
	if (/[a-z0-9]/.test(slug)) {
		return slug;
	}
	return hashSlug(text, prefix);
}

/** `<prefix>-<hash of the text>`: a slug that belongs to this text alone. */
export function hashSlug(text: string, prefix: string): string {
	const hash = createHash('sha256').update(text.trim()).digest('hex').slice(0, 10);
	return `${prefix}-${hash}`;
}
