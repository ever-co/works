import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { WorkSiteContent } from '@ever-works/contracts/api';
import messages from '../../../../../messages/en.json';

const actions = vi.hoisted(() => ({ loadSiteContent: vi.fn(), saveSiteContent: vi.fn() }));
const permissions = vi.hoisted(() => ({ canEdit: true, canGenerate: true }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/app/actions/dashboard/site-content', () => actions);
vi.mock('../WorkDetailContext', () => ({ useWorkPermissions: () => permissions }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import { Link } from '@/i18n/navigation';
import { HomePageEditor } from './HomePageEditor';

const CONTENT: WorkSiteContent = {
    name: 'Harbor Coffee',
    tagline: '',
    description: '',
    author: 'Ben',
    hero: {
        title: 'Fresh coffee',
        highlight: 'every week',
        subtitle: '',
        primary: { label: 'Get started', href: '/contact' },
    },
    faq: {
        title: 'Questions',
        items: [
            { question: 'Do you ship?', answer: 'Yes.' },
            { question: 'Is it fresh?', answer: 'Always.' },
        ],
    },
};

function loaded(content: WorkSiteContent | null, version: string | null = 'v1') {
    const copy = { status: 'success' as const, kind: 'landing-page' as const, content, version };
    return { status: 'loaded' as const, copy };
}

type Initial = Parameters<typeof HomePageEditor>[0]['initial'];

function page(initial: Initial) {
    return (
        <NextIntlClientProvider locale="en" messages={messages}>
            <Link href="/works/w1/tasks">Tasks</Link>
            <HomePageEditor workId="w1" initial={initial} />
        </NextIntlClientProvider>
    );
}

function show(initial: Initial = loaded(CONTENT)) {
    return render(page(initial));
}

const headline = () => screen.getByLabelText<HTMLInputElement>('Headline');
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

describe('HomePageEditor', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        permissions.canEdit = true;
        actions.saveSiteContent.mockImplementation(async (_id, { content }) => ({
            status: 'saved',
            saved: { content, version: 'v2', changed: true, pullRequest: null },
        }));
    });

    it('saves a new headline and a question that moved up, on top of the version it read', async () => {
        show();
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

        type(headline(), 'Better coffee');
        fireEvent.click(screen.getByRole('button', { name: 'Move Question 2 up' }));
        save();

        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        const [workId, request] = actions.saveSiteContent.mock.calls[0];
        expect(workId).toBe('w1');
        expect(request).toMatchObject({
            version: 'v1',
            createPullRequest: false,
            content: {
                hero: { title: 'Better coffee' },
                faq: { items: [{ question: 'Is it fresh?' }, { question: 'Do you ship?' }] },
            },
        });
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it('sends nothing while an added question is empty, and goes to it', () => {
        show();
        fireEvent.click(screen.getByRole('button', { name: 'Add a question' }));
        save();

        const added = within(screen.getByRole('listitem', { name: 'Question 3' }));
        expect(added.getAllByText('Fill this in.')).toHaveLength(2);
        expect(added.getByLabelText('Question')).toHaveFocus();
        expect(actions.saveSiteContent).not.toHaveBeenCalled();
    });

    it('keeps the typed text when somebody else saved, and loads theirs on request', async () => {
        actions.saveSiteContent.mockResolvedValue({ status: 'changedMeanwhile' });
        const theirs = { ...CONTENT, hero: { ...CONTENT.hero!, title: 'Coffee by Paula' } };
        actions.loadSiteContent.mockResolvedValue(loaded(theirs, 'v9'));
        show();
        type(headline(), 'Better coffee');
        save();

        const loadTheirs = await screen.findByRole('button', { name: 'Load their version' });
        expect(screen.getByDisplayValue('Better coffee')).toBeInTheDocument();
        fireEvent.click(loadTheirs);

        expect(await screen.findByDisplayValue('Coffee by Paula')).toBeInTheDocument();
    });

    it('keeps the typed text when the page is read again and the repository does not answer', () => {
        const { rerender } = show();
        type(headline(), 'Better coffee');

        rerender(page({ status: 'failed', message: 'The repository did not answer.' }));

        expect(headline()).toHaveValue('Better coffee');
        expect(screen.queryByText('The repository did not answer.')).toBeNull();
    });

    it('links the pull request and shows the published text again', async () => {
        const pullRequest = { number: 7, url: 'https://git.example.com/pull/7', branch: 'b' };
        actions.saveSiteContent.mockResolvedValue({
            status: 'saved',
            saved: { content: CONTENT, version: 'v1', changed: true, pullRequest },
        });
        show();
        type(headline(), 'Better coffee');
        fireEvent.click(screen.getByRole('checkbox', { name: /Create Pull Request/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Save as pull request' }));

        const link = await screen.findByRole('link', { name: 'Open the pull request' });
        expect(link).toHaveAttribute('href', pullRequest.url);
        expect(headline()).toHaveValue('Fresh coffee');
        expect(actions.saveSiteContent.mock.calls[0][1].createPullRequest).toBe(true);
    });

    it('asks before a link leaves unsaved text behind', async () => {
        show();
        const link = screen.getByRole('link', { name: 'Tasks' });
        type(headline(), 'Better coffee');

        expect(fireEvent.click(link)).toBe(false);
        fireEvent.click(await screen.findByRole('button', { name: 'Stay on this page' }));
        expect(headline()).toHaveValue('Better coffee');
    });

    it('lets a viewer read, without fields to change or a save', () => {
        permissions.canEdit = false;
        show();
        expect(headline()).toHaveAttribute('readonly');
        expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Add a question' })).toBeNull();
    });

    it('sends to the Worker tab before the first run, and offers a new try after a failure', async () => {
        const { unmount } = show(loaded(null, null));
        expect(screen.getByRole('link', { name: 'Go to the Worker tab' })).toHaveAttribute(
            'href',
            '/works/w1/generator',
        );
        unmount();

        actions.loadSiteContent.mockResolvedValue(loaded(CONTENT));
        show({ status: 'failed', message: 'The repository did not answer.' });
        expect(screen.getByText('The repository did not answer.')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByDisplayValue('Fresh coffee')).toBeInTheDocument();
    });
});
