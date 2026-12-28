import { act } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

import GlobalError from './global-error';

afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
});

it('is dark for somebody who picked dark', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    window.localStorage.setItem('theme', 'dark');
    const root = createRoot(document);

    await act(async () => {
        root.render(<GlobalError error={new Error('down')} retry={vi.fn()} />);
    });

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    await act(async () => root.unmount());
});
