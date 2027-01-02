import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ImagesField } from './ImagesField';
import { ItemsProvider } from './ItemsContext';

vi.mock('@/i18n/navigation', () => ({ Link: 'a', useRouter: () => ({}) }));

const SAME_START = `https://example.com/api/screenshot/image/${'WzEsInNjcmVlbnNob3QiLCJodHRw'.repeat(5)}`;
const CONTEXT = {
    workId: 'w-1',
    canEdit: true,
    screenshotAvailable: false,
    screenshotProviders: [],
};

/** Long addresses are cut on a phone, and the crosses beside them take a picture away. */
it('keeps the end of a long address, so two captures of one site can be told apart', () => {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <ItemsProvider value={CONTEXT}>
                <ImagesField
                    images={[`${SAME_START}.front.png`, `${SAME_START}.back.png`]}
                    imageInput=""
                    setImageInput={vi.fn()}
                    onAddImage={vi.fn()}
                    onRemoveImage={vi.fn()}
                    isPending={false}
                />
            </ItemsProvider>
        </NextIntlClientProvider>,
    );

    const front = screen.getByTitle(`${SAME_START}.front.png`);
    const back = screen.getByTitle(`${SAME_START}.back.png`);
    expect(front).toHaveTextContent(`${SAME_START}.front.png`);
    expect(front.lastElementChild).toHaveTextContent(/front\.png$/);
    expect(front.lastElementChild).not.toHaveClass('truncate');
    expect(back.lastElementChild).toHaveTextContent(/back\.png$/);
});
