/**
 * Which items a relations fill reads: `missing` only those with no relations
 * yet, `all` also those that have some (new relations are added after them).
 */
export type FillItemRelationsMode = 'missing' | 'all';

/**
 * DTO for filling `relations` on the items of an existing Work from each
 * item's own page, without regenerating the items.
 */
export interface FillItemRelationsDto {
	/** Only these items; every item of the Work when absent. */
	item_slugs?: string[];
	/** `missing` when absent. */
	mode?: FillItemRelationsMode;
	/** The most items the run reads; every selected item when absent. */
	limit?: number;
}

/** Answer of a started relations fill: the result lands in the Work's activity log. */
export interface FillItemRelationsResponseDto {
	status: 'started';
	message: string;
}
