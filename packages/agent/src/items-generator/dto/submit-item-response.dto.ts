import type { ItemData } from '@ever-works/contracts';
import type { ItemRefusalCode } from '@ever-works/contracts/api';

export interface SubmitItemResponseDto {
    status: 'success' | 'error' | 'pending';
    slug: string;
    item_name: string;
    item_slug?: string;
    /** On success: `true` when an item that had this slug was written over, `false` for a new item. */
    replaced?: boolean;
    message: string;
    /** On a refusal the screens have a text for. `message` says the same in English. */
    refusal_code?: ItemRefusalCode;
    pr_number?: number;
    pr_url?: string;
    pr_title?: string;
    pr_body?: string;
    pr_branch_name?: string;
    auto_merged?: boolean;
    direct_commit?: boolean;
    /** The created item data (available on success) for immediate client-side list update */
    item?: ItemData;
    /** After an update: the fields of the item somebody changed by hand. Runs leave them alone. */
    edited_fields?: string[];
    error_details?: string;
}
