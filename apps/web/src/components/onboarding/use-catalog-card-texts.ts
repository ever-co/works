import { useTranslations } from 'next-intl';
import type { OnboardingCard } from '@ever-works/contracts/api';

export type CatalogBucket = 'ai' | 'storage' | 'db' | 'deploy' | 'desktop';

/** The deploy card names the number of active Works an account may have; the API sends it only inside this text. */
const ACTIVE_WORKS_LIMIT = /up to (\d+) active works/i;

/**
 * The choice cards come from the API in English. The ones this app knows by their id are shown in
 * the page's language, any other card keeps the API's own text.
 */
export function useCatalogCardTexts() {
    const t = useTranslations('onboarding.setup.cards');
    /** Any id may come from the API, so each key is looked up before it is used. */
    type TextKey = Parameters<typeof t>[0];

    return function translateCards<Choice extends string>(
        bucket: CatalogBucket,
        cards: ReadonlyArray<OnboardingCard<Choice>>,
    ): ReadonlyArray<OnboardingCard<Choice>> {
        return cards.map((card) => {
            const titleKey = `${bucket}.${card.choice}.title` as TextKey;
            const textKey = card.available ? 'description' : 'planned';
            const descriptionKey = `${bucket}.${card.choice}.${textKey}` as TextKey;
            const title = t.has(titleKey) ? t(titleKey) : card.title;

            if (!t.has(descriptionKey)) return { ...card, title };
            if (bucket !== 'deploy' || card.choice !== 'ever-works' || !card.available) {
                return { ...card, title, description: t(descriptionKey) };
            }

            const limit = ACTIVE_WORKS_LIMIT.exec(card.description)?.[1];
            if (!limit) return { ...card, title };
            return { ...card, title, description: t(descriptionKey, { limit: Number(limit) }) };
        });
    };
}
