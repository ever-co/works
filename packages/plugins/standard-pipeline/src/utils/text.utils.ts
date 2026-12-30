import { slugifyOrHash, slugifyText } from '@ever-works/plugin/names';

export { slugifyText };

/** The slug of an item, by the rule the platform stores it under. */
export function itemSlug(name: string): string {
	return slugifyOrHash(name, 'item');
}

/**
 * Convert slug back to readable text
 */
export function unSlugifyText(slug: string): string {
	return slug
		.replace(/-/g, ' ')
		.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
}
