import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const api = vi.hoisted(() => ({ submitItem: vi.fn(), updateItem: vi.fn() }));
const page = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn(async () => ({ id: 'u-1' })) }));
vi.mock('@/lib/api', () => ({ itemsGeneratorAPI: api, screenshotAPI: {}, workAPI: {} }));
vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const messages = await import('@/lib/__tests__/locale-messages');
    return {
        getLocale: async () => page.locale,
        getTranslations: async (namespace: string) =>
            createTranslator({
                locale: page.locale,
                messages: messages.localeMessages(page.locale),
                namespace: namespace as 'dashboard.workDetail.items',
            }),
    };
});

import { addItem, updateItem } from './items';

const ENGLISH = 'The price needs a number or a currency sign';
const refused = { status: 'error', slug: 'mugs', item_name: 'Mug', message: ENGLISH };
const mug = { name: 'Mug', description: 'A mug', category: 'Kitchen', price: 'cheap' };

const refusedIn = (locale: string) =>
    localeMessages(locale).dashboard.workDetail.items.price.refused;

describe('a price the server refuses', () => {
    beforeEach(() => {
        page.locale = 'de';
        api.submitItem.mockReset();
        api.updateItem.mockReset();
    });

    it('is explained in the language of the page when it is edited', async () => {
        api.updateItem.mockResolvedValue({ ...refused, refusal_code: 'price_not_valid' });

        const answer = await updateItem('w-1', { item_slug: 'mug', price: 'cheap' });

        const [beforeExample] = refusedIn('de').notValid.split('{amount}');
        expect(answer.status).toBe('error');
        expect(answer.message).toContain(beforeExample);
        expect(answer.message).toContain('24,00');
    });

    it('is explained in the language of the page when an item is added', async () => {
        api.submitItem.mockResolvedValue({ ...refused, refusal_code: 'price_only_in_store' });

        const answer = await addItem('w-1', mug);

        expect(answer.message).toBe(refusedIn('de').onlyInStore);
    });

    it('keeps the text of a server that sends no code', async () => {
        api.updateItem.mockResolvedValue(refused);

        const answer = await updateItem('w-1', { item_slug: 'mug', price: 'cheap' });

        expect(answer.message).toBe(ENGLISH);
    });
});
