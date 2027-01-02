import 'server-only';
import { serverMutation, serverFetch } from './server-api';
import { APIResponse, ItemData } from './types';
import type { GeneratorFormSchema } from '@ever-works/plugin';
import type {
    ProvidersDto,
    CreateItemsGeneratorDto,
    UpdateItemsGeneratorDto,
    SubmitItemDto,
    RemoveItemDto,
    UpdateItemDto,
    CheckItemHealthDto,
    CheckItemHealthResponseDto,
    ExtractItemDetailsDto,
    FillItemRelationsDto,
    FillItemRelationsResponseDto,
    ItemRefusalCode,
} from '@ever-works/contracts/api';

// Re-export types from @ever-works/plugin for use in the web app
export type {
    PluginIcon,
    ProviderOption,
    ProviderModelSummary,
    GeneratorFormSchema,
    FormSchemaProvidersType,
    ProviderSelectionState,
    SelectableProviderCategory,
    ProviderCategoryKey,
} from '@ever-works/plugin';

export type { FormFieldDefinition, FormFieldGroup } from '@ever-works/contracts';

// Re-export DTOs from centralized contracts package
export type {
    ProvidersDto,
    CreateItemsGeneratorDto,
    UpdateItemsGeneratorDto,
    SubmitItemDto,
    RemoveItemDto,
    UpdateItemDto,
    CheckItemHealthDto,
    CheckItemHealthResponseDto,
    ExtractItemDetailsDto,
};

// Response Types
export interface ItemsGeneratorResponse {
    id: string;
    slug: string;
    status: 'success' | 'error' | 'pending' | 'skipped';
    message?: string;
    /** Why a scheduled update started nothing, with the status `skipped`. */
    reason?: ScheduledRunSkipReason;
}

export type ScheduledRunSkipReason = 'work_paused' | 'plan' | 'account_cap';

export interface ItemResponse {
    status: 'success' | 'error' | 'pending';
    slug: string;
    item_name: string;
    item_slug?: string;
    message: string;
    /** On a refusal the pages have a text for. `message` says the same in English. */
    refusal_code?: ItemRefusalCode;
    pr_number?: number;
    pr_url?: string;
    pr_title?: string;
    pr_body?: string;
    pr_branch_name?: string;
    auto_merged?: boolean;
    /** The created/updated item data (available on success) */
    item?: ItemData;
    /** After an update: the fields of the item that were changed by hand and that runs leave alone. */
    edited_fields?: string[];
}

/** What can be done with several items together. */
export type BulkItemsChange = 'delete' | 'feature' | 'unfeature';

export interface BulkItemsFailure {
    item_slug: string;
    message: string;
}

/** What one call for several items left as it was. */
export interface BulkItemsAnswer {
    failures: BulkItemsFailure[];
    /** Why the call as a whole was refused or got no answer. No item of it is in `failures` then. */
    refusal?: string;
}

export interface BulkItemsSummary {
    requested: number;
    succeeded: number;
    failed: number;
    errors: BulkItemsFailure[];
}

export interface ExtractItemDetailsResponse {
    status: 'success' | 'error';
    source_url: string;
    message: string;
    item?: ItemData;
}

export interface RegenerateMarkdownResponse {
    status: string;
    message?: string;
}

export interface ItemPicturesStarted {
    status: 'started';
    message: string;
    /** The Activity entry of the run, absent when it could not be recorded. */
    activityId?: string;
}

export interface CancelGenerationResponse {
    status: 'success';
    message: string;
    mode: 'trigger' | 'in_process' | 'stale' | 'already_finished';
}

export const itemsGeneratorAPI = {
    // Generate items
    generate: async (workId: string, data: CreateItemsGeneratorDto) => {
        return serverMutation<ItemsGeneratorResponse>({
            endpoint: `/works/${workId}/generate`,
            data,
            method: 'POST',
            wrapInData: false,
        });
    },

    checkPromptTopic: async (workId: string, prompt: string) => {
        return serverMutation<{ offTopic: boolean }>({
            endpoint: `/works/${workId}/check-prompt-topic`,
            data: { prompt },
            method: 'POST',
            wrapInData: false,
            changesNothing: true,
        });
    },

    // Update items generator
    update: async (workId: string, data: UpdateItemsGeneratorDto) => {
        return serverMutation<ItemsGeneratorResponse>({
            endpoint: `/works/${workId}/update`,
            data,
            method: 'POST',
            wrapInData: false,
        });
    },

    cancel: async (workId: string) => {
        return serverMutation<CancelGenerationResponse>({
            endpoint: `/works/${workId}/cancel-generation`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    // Submit new item
    submitItem: async (workId: string, data: SubmitItemDto) => {
        return serverMutation<ItemResponse>({
            endpoint: `/works/${workId}/submit-item`,
            data,
            method: 'POST',
            wrapInData: false,
        });
    },

    // Remove item
    removeItem: async (workId: string, data: RemoveItemDto) => {
        return serverMutation<ItemResponse>({
            endpoint: `/works/${workId}/remove-item`,
            data,
            method: 'POST',
            wrapInData: false,
        });
    },

    // Update item metadata
    updateItem: async (workId: string, data: UpdateItemDto) => {
        return serverMutation<ItemResponse>({
            endpoint: `/works/${workId}/update-item`,
            data,
            method: 'POST',
            wrapInData: false,
        });
    },

    // Delete several items, each in a commit of its own
    bulkDeleteItems: async (workId: string, itemSlugs: string[]) => {
        return serverMutation<BulkItemsSummary>({
            endpoint: `/works/${workId}/items/bulk-delete`,
            data: { item_slugs: itemSlugs },
            method: 'POST',
            wrapInData: false,
        });
    },

    // Feature several items, or take them out of the featured ones
    bulkFeatureItems: async (workId: string, itemSlugs: string[], featured: boolean) => {
        return serverMutation<BulkItemsSummary>({
            endpoint: `/works/${workId}/items/bulk-update`,
            data: { updates: itemSlugs.map((item_slug) => ({ item_slug, featured })) },
            method: 'POST',
            wrapInData: false,
        });
    },

    // Take the missing pictures of the items after the request is answered
    startItemPictures: async (workId: string) => {
        return serverMutation<ItemPicturesStarted>({
            endpoint: `/works/${workId}/bulk-capture-images`,
            data: { mode: 'missing', background: true },
            method: 'POST',
            wrapInData: false,
        });
    },

    // Find the links between the items after the request is answered
    startItemLinks: async (workId: string, data: FillItemRelationsDto) => {
        return serverMutation<FillItemRelationsResponseDto>({
            endpoint: `/works/${workId}/fill-relations`,
            data,
            method: 'POST',
            wrapInData: false,
        });
    },

    checkItemHealth: async (workId: string, data: CheckItemHealthDto) => {
        return serverMutation<CheckItemHealthResponseDto>({
            endpoint: `/works/${workId}/check-item-health`,
            data,
            method: 'POST',
            wrapInData: false,
        });
    },

    // Extract item details from URL
    extractItemDetails: async (data: ExtractItemDetailsDto) => {
        return serverMutation<ExtractItemDetailsResponse>({
            endpoint: '/extract-item-details',
            data,
            method: 'POST',
            wrapInData: false,
            changesNothing: true,
        });
    },

    // Regenerate markdown
    regenerateMarkdown: async (workId: string) => {
        return serverMutation<APIResponse<{ message?: string }>>({
            endpoint: `/works/${workId}/regenerate-markdown`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    // Get generator form schema
    getFormSchema: async (workId: string, pipelineId?: string) => {
        const queryParams = pipelineId ? `?pipelineId=${encodeURIComponent(pipelineId)}` : '';
        return serverFetch<GeneratorFormSchema>(`/works/${workId}/generator-form${queryParams}`);
    },

    // Get global generator form schema (no work context)
    getFormSchemaGlobal: async (pipelineId?: string) => {
        const queryParams = pipelineId ? `?pipelineId=${encodeURIComponent(pipelineId)}` : '';
        return serverFetch<GeneratorFormSchema>(`/generator-form${queryParams}`);
    },
};
