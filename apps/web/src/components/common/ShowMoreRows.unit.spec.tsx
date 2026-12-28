import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../messages/en.json';

const { replace, search } = vi.hoisted(() => ({ replace: vi.fn(), search: { value: '' } }));

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({ replace }) }));
vi.mock('next/navigation', () => ({
    usePathname: () => '/works/w1/tasks',
    useSearchParams: () => new URLSearchParams(search.value),
}));

import { ShowMoreRows } from './ShowMoreRows';

function renderRows(props: React.ComponentProps<typeof ShowMoreRows>) {
    return render(
        <NextIntlClientProvider locale="en" messages={en}>
            <ShowMoreRows {...props} />
        </NextIntlClientProvider>,
    );
}

beforeEach(() => {
    replace.mockReset();
    search.value = '';
});

describe('ShowMoreRows', () => {
    it('says how much of the list is on the page', () => {
        renderRows({ of: 'tasks', loaded: 100, total: 1240, step: 100 });
        expect(screen.getByText('100 of 1,240 Tasks')).toBeTruthy();
    });

    it('asks for the next rows and keeps the filters of the page', () => {
        search.value = 'delivery=open&shown=200';
        renderRows({ of: 'tasks', loaded: 200, total: 240, step: 100 });
        fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
        expect(replace).toHaveBeenCalledWith('/works/w1/tasks?delivery=open&shown=300', {
            scroll: false,
        });
    });

    it('moves on when the server had fewer rows than the address asked for', () => {
        search.value = 'shown=200';
        renderRows({ of: 'tasks', loaded: 199, total: 240, step: 100 });
        fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
        expect(replace.mock.calls[0][0]).toBe('/works/w1/tasks?shown=300');
    });

    it('offers no button that could do nothing', () => {
        search.value = 'shown=5000';
        renderRows({ of: 'agents', loaded: 5000, total: 6000, step: 50 });
        expect(screen.getByText('5,000 of 6,000 archived agents')).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });
});
