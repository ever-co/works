import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import type { KbSearchHit } from '@ever-works/contracts';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { KbSearchPalette } from './KbSearchPalette';
import { WorkbenchWikilinkSuggestionList } from './WorkbenchWikilinkSuggestionList';

vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const HIT: KbSearchHit = {
    documentId: 'document-1',
    path: 'brand/tone.md',
    title: 'Tone of voice',
    class: 'brand',
    snippet: 'How we write.',
    score: 0.9,
};

function renderInGerman(node: ReactElement) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
}

describe('the type of a document in the knowledge base of a Work', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('is written in the page language in the search results', async () => {
        const answer = { hits: [HIT], total: 1 };
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }))),
        );
        renderInGerman(<KbSearchPalette workId="work-1" defaultOpen debounceMs={0} />);
        const input = screen.getByTestId('kb-workbench-search-palette-input');
        fireEvent.change(input, { target: { value: 'tone' } });
        const type = await screen.findByTestId('kb-workbench-search-palette-result-class');
        expect(type).toHaveTextContent('Marke');
    });

    it('is written in the page language on the filter chips', () => {
        renderInGerman(<KbSearchPalette workId="work-1" defaultOpen />);
        const chips = screen.getAllByTestId('kb-workbench-search-palette-class-chip');
        const brand = chips.find((chip) => chip.dataset.kbClass === 'brand');
        expect(brand).toHaveTextContent('Marke');
    });

    it('is written in the page language in the link suggestions', () => {
        const items = [{ id: 'document-1', path: HIT.path, title: HIT.title, class: HIT.class }];
        renderInGerman(
            <WorkbenchWikilinkSuggestionList
                items={items}
                query="tone"
                loading={false}
                onSelect={vi.fn()}
            />,
        );
        const suggestion = screen.getByTestId('kb-workbench-wikilink-suggestion-item');
        expect(suggestion).toHaveTextContent('Marke');
    });
});
