import { getLocale, getTranslations } from 'next-intl/server';
import type { ItemResponse } from '@/lib/api';
import { examplePrice } from '@/lib/utils/example-price';

/** What the server answered about an item, a refusal it gave a code for in the language of the page. */
export async function itemAnswerText(answer: ItemResponse): Promise<string> {
    const t = await getTranslations('dashboard.workDetail.items.price.refused');

    if (answer.refusal_code === 'price_not_valid') {
        const locale = await getLocale();
        return t('notValid', { amount: examplePrice(locale) });
    }
    if (answer.refusal_code === 'price_only_in_store') {
        return t('onlyInStore');
    }
    return answer.message;
}
