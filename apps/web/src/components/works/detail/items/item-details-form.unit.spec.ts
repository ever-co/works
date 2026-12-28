import { describe, expect, it } from 'vitest';
import type { ItemData } from '@/lib/api/types-only';
import { itemDetailsForm, itemWithDetails, type ItemDetailsForm } from './item-details-form';

const teapot = {
    slug: 'teapot',
    name: 'Teapot',
    category: 'kitchen',
    brand: { id: 'acme', name: 'Acme', logo_url: 'https://example.com/acme.png' },
} as unknown as ItemData;

/** What the dialog shows when it is opened again after this change was saved. */
function formAfter(changed: Partial<ItemDetailsForm>): ItemDetailsForm {
    return itemDetailsForm({ ...teapot, ...itemWithDetails(teapot, changed) });
}

describe('the brand of an item that was just edited', () => {
    it('keeps the logo that is stored with it under its new name', () => {
        expect(formAfter({ brand: 'Acme Home' })).toMatchObject({
            brand: 'Acme Home',
            brand_logo_url: 'https://example.com/acme.png',
        });
    });

    it('does not show a logo again that was taken away', () => {
        expect(formAfter({ brand_logo_url: '' })).toMatchObject({
            brand: 'Acme',
            brand_logo_url: '',
        });
    });

    it('is gone when its name was emptied', () => {
        expect(itemWithDetails(teapot, { brand: '' })).toEqual({ brand: undefined });
    });
});
