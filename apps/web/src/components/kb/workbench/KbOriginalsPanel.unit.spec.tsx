import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const { translate } = vi.hoisted(() => ({ translate: (key: string) => key }));
vi.mock('next-intl', () => ({ useTranslations: () => translate }));

import { KbOriginalsPanel } from './KbOriginalsPanel';

const FAILED_UPLOAD = {
    id: 'upload-1',
    originalFilename: 'price-list.pdf',
    extractionStatus: 'failed',
    extractionError: null,
};
const UNEXPECTED = { statusCode: 500, message: 'Internal server error' };

const fetchMock = vi.fn();

function answer(status: number, body: unknown): void {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}

function renderPanel(): void {
    vi.stubGlobal('fetch', fetchMock);
    render(<KbOriginalsPanel workId="work-1" />);
}

async function expectError(text: string): Promise<void> {
    const note = await screen.findByTestId('kb-workbench-originals-error');
    await waitFor(() => expect(note.textContent).toContain(text));
}

afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
});

it.each([
    ['serverFailed', 500, UNEXPECTED],
    ['noAnswer', 503, null],
    ['This Work is archived', 409, { message: 'This Work is archived' }],
    ['error', 404, null],
])('shows "%s" when the list answers with status %i', async (text, status, body) => {
    answer(status, body);
    renderPanel();

    await expectError(text);
});

it('asks to look first when a second try to read a file fails on the server', async () => {
    answer(200, { items: [FAILED_UPLOAD], total: 1 });
    answer(500, UNEXPECTED);
    renderPanel();

    fireEvent.click(await screen.findByTestId('kb-workbench-originals-retry'));

    await expectError('serverFailedToChange');
});
