import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

it('offers a second try for a file whose type can be read by now', async () => {
    const skipped = { ...FAILED_UPLOAD, extractionStatus: 'skipped' };
    const prices = { ...skipped, id: 'prices', canBeRead: true };
    const photo = { ...skipped, id: 'photo', canBeRead: false };
    answer(200, { items: [skipped, prices, photo], total: 3 });
    answer(200, { upload: { ...prices, extractionStatus: 'succeeded' }, document: null });
    const onSettled = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<KbOriginalsPanel workId="work-1" onSettled={onSettled} />);

    fireEvent.click(await screen.findByTestId('kb-workbench-originals-retry'));

    expect(await screen.findByText('status.succeeded')).toBeTruthy();
    expect(String(fetchMock.mock.calls[1][0])).toContain('prices');
    expect(onSettled).toHaveBeenCalledTimes(1);
});

describe('a recording', () => {
    const running = { ...FAILED_UPLOAD, id: 'call', extractionStatus: 'running' };
    const settled = { ...running, extractionStatus: 'succeeded' };

    async function nextLook(): Promise<void> {
        await act(() => vi.advanceTimersByTimeAsync(5_000));
    }

    afterEach(() => vi.useRealTimers());

    it('says in the language of the person why it did not become text', async () => {
        const metadata = { recordingProblem: 'no-provider' };
        const failed = { ...FAILED_UPLOAD, metadata, extractionError: 'No provider is set up' };
        answer(200, { items: [failed], total: 1 });
        renderPanel();

        expect(await screen.findByText('recordingProblem.noProvider')).toBeTruthy();
        expect(screen.queryByText('No provider is set up')).toBeNull();
        expect(screen.getByTestId('kb-workbench-originals-retry')).toBeTruthy();
    });

    it('shows its text without a reload, once it is there', async () => {
        vi.useFakeTimers();
        answer(200, { items: [running], total: 1 });
        answer(200, { items: [running], total: 1 });
        answer(503, null);
        answer(200, { items: [settled], total: 1 });
        const onSettled = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        render(<KbOriginalsPanel workId="work-1" onSettled={onSettled} />);
        await act(() => vi.advanceTimersByTimeAsync(0));

        await nextLook();
        await nextLook();
        expect(screen.getByText('status.running')).toBeTruthy();
        expect(onSettled).not.toHaveBeenCalled();

        await nextLook();
        expect(screen.getByText('status.succeeded')).toBeTruthy();
        expect(onSettled).toHaveBeenCalledTimes(1);

        await nextLook();
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });
});
