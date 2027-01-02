import { fireEvent, render, screen } from '@testing-library/react';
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
function givePageASize(width = 1200): void {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
}

function giveRowsAHeightOf(height: number): void {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(height);
}

const rowOf = (name: string) => screen.getByText(name).closest<HTMLElement>('[data-index]');

describe('ItemsList', () => {
    beforeEach(() => givePageASize());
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

    it('moves the rows together on a phone when the list view is chosen', () => {
        givePageASize(343);
        giveRowsAHeightOf(200);
        const { container } = render(
            <main id="main-content">
                <ItemsList items={ITEMS} />
            </main>,
        );
        expect(rowOf('Herb Box')?.style.transform).toBe('translateY(216px)');

        giveRowsAHeightOf(80);
        fireEvent.click(container.querySelector('.lucide-list')!);

        expect(rowOf('Herb Box')?.style.transform).toBe('translateY(96px)');
    });

    it('leaves the same small distance under cards with little text', () => {
        givePageASize(343);
        giveRowsAHeightOf(130);
        render(
            <main id="main-content">
                <ItemsList items={ITEMS} />
            </main>,
        );

        expect(rowOf('Herb Box')?.style.transform).toBe('translateY(146px)');
    });
});
