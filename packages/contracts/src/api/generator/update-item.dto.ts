/**
 * DTO for updating item metadata in a work
 */
export interface UpdateItemDto {
	/** Slug of the item to update */
	item_slug: string;
	/** Source URL */
	source_url?: string;
	/** Whether item is featured */
	featured?: boolean;
	/** Display order */
	order?: number;
	/** The names of all tags the item should have. An empty list takes all of them away. */
	tags?: string[];
	/** The price of a product, in a store only. `null` or an empty text takes it away. */
	price?: string | null;
	/** Whether to create a pull request */
	create_pull_request?: boolean;
	/** Long-form markdown body. When provided, replaces the existing
	 *  `data/<slug>/<slug>.md` file and mirrors onto the YAML `markdown` field. */
	markdown?: string;
}
