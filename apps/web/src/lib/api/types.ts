import type { Category, Collection } from '@ever-works/contracts';

// Re-export types from contracts
export type {
    Category,
    Tag,
    Brand,
    Badge,
    ItemBadges,
    BadgeEvaluationResult,
    ItemData,
    Collection,
    ItemSourceReachabilityStatus,
    ItemSourceAccuracyStatus,
} from '@ever-works/contracts';

// Web-specific types

/** What the category and collection forms send. A priority of null means that there is none. */
export type TaxonomyEntryInput<Entry extends Category | Collection> = Partial<
    Omit<Entry, 'priority'>
> & { priority?: number | null };

export type APIResponse<T> = {
    status: 'success' | 'error' | 'pending';
} & T;

export interface MessageResponse {
    success: boolean;
    message?: string;
    response?: string;
    error?: string;
    metadata?: Record<string, unknown>;
}
