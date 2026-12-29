'use client';

import { createContext, useContext } from 'react';
import type { Collection, ProviderOption } from '@/lib/api/types-only';
import type { ItemsName } from './item-words';

interface ItemsContextType {
    workId: string;
    canEdit: boolean;
    workWebsite?: string;
    /** The categories of the Work an item can be put in, as its items store them. */
    categoryChoices?: string[];
    /** The collections of the Work, which an item can be put in. */
    collections?: Collection[];
    screenshotAvailable: boolean;
    screenshotProviders: ProviderOption[];
    activeScreenshotProvider?: ProviderOption | null;
    /** The items are the products of a store, each with a price. */
    hasPrice?: boolean;
    /** What the items of this Work are called, "items" when it is left out. */
    itemsName?: ItemsName;
}

const ItemsContext = createContext<ItemsContextType>({
    workId: '',
    canEdit: false,
    screenshotAvailable: false,
    screenshotProviders: [],
    activeScreenshotProvider: null,
});

export const ItemsProvider = ItemsContext.Provider;

export function useItemsContext() {
    return useContext(ItemsContext);
}
