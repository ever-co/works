import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemData } from '@/lib/api/types-only';
import { ItemsList } from './ItemsList';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));
vi.mock('./ItemCard', () => ({ ItemCard: ({ item }: { item: ItemData }) => <p>{item.name}</p> }));

const ITEMS = [
    { slug: 'clay-pot', name: 'Clay Pot', category: 'Pots' },
    { slug: 'herb-box', name: 'Herb Box', category: 'Pots' },
] as unknown as ItemData[];

/** The page has a size in the browser, but none in the test, and without one no row is in view. */
function givePageASize(): void {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
}

describe('ItemsList', () => {
    beforeEach(givePageASize);
    afterEach(() => vi.restoreAllMocks());

    it('draws the items at once, without anything else on the page changing', () => {
        render(
            <main id="main-content">
                <ItemsList items={ITEMS} />
            </main>,
        );

        expect(screen.getByText('Clay Pot')).toBeInTheDocument();
        expect(screen.getByText('Herb Box')).toBeInTheDocument();
    });
});
