import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const table = { id: 'a', kind: 'table', title: 'Aufgaben nach Status', columns: [], rows: [] };
vi.mock('./CanvasProvider', () => ({
    useCanvas: () => ({ artifacts: [table], activeId: 'a', isOpen: true, close: vi.fn() }),
}));

import { CanvasOverlay } from './CanvasOverlay';

it('names the canvas and its close button in the language of the page', () => {
    render(
        <NextIntlClientProvider locale="fr" messages={localeMessages('fr')}>
            <CanvasOverlay />
        </NextIntlClientProvider>,
    );
    const { region, close, empty } = localeMessages('fr').dashboard.aiChat.canvas;
    expect(screen.getByRole('complementary', { name: region })).toBeTruthy();
    expect(screen.getByRole('button', { name: close })).toBeTruthy();
    expect(screen.getByText(empty.rows)).toBeTruthy();
    expect(close).not.toBe('Close canvas');
});
