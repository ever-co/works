/**
 * DTO for submitting a new item to a work
 *
 * Note: Either `category` (single) or `categories` (array) must be provided.
 * The backend validates this with conditional validation.
 */
export interface SubmitItemDto {
	/** Item name */
	name: string;
	/** Item description */
	description: string;
	/**
	 * Source URL for the item. Required, except in a Work whose items are pages of its own
	 * site (a blog, a website, a knowledge base): left out there, the item gets its site path.
	 */
	source_url?: string;
	/** Primary category (required if categories is not provided) */
	category?: string;
	/** Additional categories (required if category is not provided) */
	categories?: string[];
	/** Tags for the item */
	tags?: string[];
	/** Whether item is featured */
	featured?: boolean;
	/** Display order */
	order?: number;
	/** Whether to pay and publish immediately */
	pay_and_publish_now?: boolean;
	/** URL-friendly slug */
	slug?: string;
	/** Write over the item that already has this slug. Off by default: the new item gets the next free slug. */
	replace_existing?: boolean;
	/** The price of a product as it is shown, for example `$24.00`, in a store only. */
	price?: string | null;
	/** Brand name */
	brand?: string;
	/** Brand logo URL */
	brand_logo_url?: string;
	/** Item images */
	images?: string[];
	/** Id of the collection the item is put in. The Work must have it. */
	collection?: string;
	/** Whether to create a pull request */
	create_pull_request?: boolean;
	/** Long-form markdown body. Written to `data/<slug>/<slug>.md` and mirrored
	 *  on the YAML `markdown` field. When omitted, the generator falls back
	 *  to a stub built from name + description + source_url (when one was sent). */
	markdown?: string;
}
