import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ItemData } from '@/lib/api/types-only';

const mocks = vi.hoisted(() => ({
    startItemPictures: vi.fn(),
    startItemLinks: vi.fn(),
    readItemPictures: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock('@/i18n/navigation', () => ({ Link: 'a', useRouter: () => ({}) }));
vi.mock('@/app/actions/dashboard/item-runs', () => ({
    startItemPictures: mocks.startItemPictures,
    startItemLinks: mocks.startItemLinks,
    readItemPictures: mocks.readItemPictures,
}));

import { ItemsMoreMenu } from './ItemsMoreMenu';
import { useItemPicturesRun } from './use-item-pictures-run';

const messages = localeMessages('en');
const { runs, pictures, links } = messages.dashboard.workDetail.items;
const ITEMS = [
    { slug: 'clay-pot', name: 'Clay Pot', source_url: 'https://pot.example' },
    { slug: 'herb-box', name: 'Herb Box', source_url: 'https://box.example', images: ['a.png'] },
    { slug: 'tea-tin', name: 'Tea Tin', source_url: 'https://tin.example', relations: [{}] },
    { slug: 'no-page', name: 'No Page' },
] as unknown as ItemData[];

const onShow = vi.fn();

function counted(text: string, count: number): string {
    return text.replace('{count}', String(count));
}

function Page() {
    const run = useItemPicturesRun('w-1', onShow);
    return <ItemsMoreMenu workId="w-1" items={ITEMS} picturesRun={run} />;
}

function renderPage() {
    return render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <Page />
        </NextIntlClientProvider>,
    );
}

function click(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
}

async function choose(name: string) {
    click(runs.more);
    fireEvent.click(await screen.findByRole('menuitem', { name }));
}

async function startPictures() {
    await choose(counted(pictures.start, 2));
    fireEvent.click(await screen.findByRole('button', { name: counted(pictures.start, 2) }));
}

async function lookAgain() {
    await act(() => vi.advanceTimersByTimeAsync(5_000));
}

describe('what an editor can have done for all the items', () => {
    beforeEach(() => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        Object.values(mocks).forEach((mock) => mock.mockReset());
        onShow.mockReset();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('shows that the pictures are being taken, then what came of it', async () => {
        mocks.startItemPictures.mockResolvedValue({ started: true, activityId: 'a-1' });
        mocks.readItemPictures.mockResolvedValue({ name: 'running' });
        renderPage();

        await startPictures();
        expect(await screen.findByText(pictures.running)).toBeInTheDocument();

        await lookAgain();
        expect(screen.getByText(pictures.running)).toBeInTheDocument();

        const ended = { name: 'ended', saved: 1, failed: 1, stoppedEarly: false };
        mocks.readItemPictures.mockResolvedValue(ended);
        await lookAgain();
        expect(await screen.findByText(counted(pictures.saved, 1))).toBeInTheDocument();
        expect(screen.getByText(counted(pictures.failed, 1))).toBeInTheDocument();
        expect(mocks.success).not.toHaveBeenCalled();

        click(pictures.show);
        expect(onShow).toHaveBeenCalledTimes(1);
    });

    it('tells the result over the page when the window was closed meanwhile', async () => {
        mocks.startItemPictures.mockResolvedValue({ started: true, activityId: 'a-1' });
        const ended = { name: 'ended', saved: 2, failed: 0, stoppedEarly: false };
        mocks.readItemPictures.mockResolvedValue(ended);
        renderPage();

        await startPictures();
        await screen.findByText(pictures.running);
        click(runs.close);
        await lookAgain();

        await waitFor(() => {
            expect(mocks.success).toHaveBeenCalledWith(
                counted(pictures.saved, 2),
                expect.objectContaining({
                    action: expect.objectContaining({ label: pictures.show }),
                }),
            );
        });
    });

    it('tells over the page how many items got no picture, not only the good news', async () => {
        mocks.startItemPictures.mockResolvedValue({ started: true, activityId: 'a-1' });
        const ended = { name: 'ended', saved: 2, failed: 7, stoppedEarly: true };
        mocks.readItemPictures.mockResolvedValue(ended);
        renderPage();

        await startPictures();
        await screen.findByText(pictures.running);
        click(runs.close);
        await lookAgain();

        await waitFor(() => {
            expect(mocks.success).toHaveBeenCalledWith(
                counted(pictures.saved, 2),
                expect.objectContaining({ description: counted(pictures.failed, 7) }),
            );
        });
    });

    it('shows what most pages failed with', async () => {
        mocks.startItemPictures.mockResolvedValue({ started: true, activityId: 'a-1' });
        const mainError = 'Monthly budget cap reached for this Work.';
        const ended = { name: 'ended', saved: 0, failed: 20, stoppedEarly: true, mainError };
        mocks.readItemPictures.mockResolvedValue(ended);
        renderPage();

        await startPictures();
        await screen.findByText(pictures.running);
        await lookAgain();

        expect(await screen.findByText(mainError)).toBeInTheDocument();
    });

    it('says over the page that nothing started when the window was closed before the answer', async () => {
        let answer: (start: unknown) => void = () => undefined;
        const answered = new Promise((resolve) => {
            answer = resolve;
        });
        const refusal = { reason: 'other', message: 'The server is busy.' };
        mocks.startItemPictures.mockReturnValue(answered);
        mocks.startItemLinks.mockReturnValue(answered);
        renderPage();

        await startPictures();
        click(runs.close);
        await choose(links.title);
        fireEvent.click(await screen.findByRole('button', { name: counted(links.start, 2) }));
        click(runs.close);
        expect(mocks.error).not.toHaveBeenCalled();
        await act(async () => answer({ started: false, refusal }));

        expect(mocks.error).toHaveBeenCalledTimes(2);
        expect(mocks.error).toHaveBeenCalledWith(runs.notStarted, {
            description: refusal.message,
        });
    });

    it('leaves the result to Activity when its entry cannot be read', async () => {
        mocks.startItemPictures.mockResolvedValue({ started: true, activityId: 'a-1' });
        mocks.readItemPictures.mockResolvedValue(null);
        renderPage();

        await startPictures();
        await screen.findByText(pictures.running);
        for (let look = 0; look < 5; look += 1) {
            await lookAgain();
        }

        expect(await screen.findByText(runs.started)).toBeInTheDocument();
        expect(mocks.readItemPictures).toHaveBeenCalledTimes(5);
    });

    it('leads to the plugins when no screenshot plugin is on', async () => {
        const refusal = { reason: 'no-screenshot-plugin' };
        mocks.startItemPictures.mockResolvedValue({ started: false, refusal });
        renderPage();

        await startPictures();
        expect(await screen.findByText(runs.noScreenshotPlugin)).toBeInTheDocument();
        expect(screen.getByText(runs.openPlugins).closest('a')).toHaveAttribute(
            'href',
            '/works/w-1/plugins',
        );
    });

    it('finds the links of the chosen items and says where the result shows', async () => {
        mocks.startItemLinks.mockResolvedValue({ started: true });
        renderPage();

        await choose(links.title);
        expect(await screen.findByText(links.credits)).toBeInTheDocument();
        expect(screen.getByLabelText(counted(links.onlyMissing, 2))).toBeChecked();
        fireEvent.click(screen.getByLabelText(counted(links.all, 3)));
        click(counted(links.start, 3));

        expect(await screen.findByText(runs.started)).toBeInTheDocument();
        expect(mocks.startItemLinks).toHaveBeenCalledWith('w-1', 'all');
    });

    it.each([
        [{ reason: 'busy' }, runs.busy],
        [{ reason: 'other', message: 'No AI provider is set up.' }, 'No AI provider is set up.'],
    ])('says why the links are not looked for: %j', async (refusal, text) => {
        mocks.startItemLinks.mockResolvedValue({ started: false, refusal });
        renderPage();

        await choose(links.title);
        fireEvent.click(await screen.findByRole('button', { name: counted(links.start, 2) }));

        expect(await screen.findByText(text)).toBeInTheDocument();
    });
});
