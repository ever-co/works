import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReadinessDto, ResolvedLadder, ResolvedLadderEntry } from '@ever-works/contracts';
import en from '../../../messages/en.json';

const refresh = vi.hoisted(() => vi.fn());

vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh }), Link: 'a' }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/settings/safety', () => ({
    setSafetyRungAction: vi.fn(),
    revertSafetyRungAction: vi.fn(),
}));

import { toast } from 'sonner';
import { revertSafetyRungAction, setSafetyRungAction } from '@/app/actions/settings/safety';
import { TrustLadderTable } from './TrustLadderTable';

const setRung = vi.mocked(setSafetyRungAction);
const revertRung = vi.mocked(revertSafetyRungAction);

const publish: ResolvedLadderEntry = {
    category: 'publish.external',
    rung: 'draft',
    decidedBy: 'workspace',
    ceiling: 'ask',
    draftable: true,
    defaultRung: 'ask',
    workspaceRung: null,
    grantId: 'grant-publish',
    enforced: true,
};
const browse: ResolvedLadderEntry = {
    ...publish,
    category: 'read.external',
    rung: 'ask',
    ceiling: 'auto',
    draftable: false,
    defaultRung: 'auto',
    grantId: 'grant-browse',
};
const money: ResolvedLadderEntry = {
    ...publish,
    category: 'spend.commitment',
    rung: 'off',
    decidedBy: 'default',
    ceiling: 'off',
    draftable: false,
    defaultRung: 'off',
    grantId: null,
    enforced: false,
};

function ladderOf(...entries: ResolvedLadderEntry[]): ResolvedLadder {
    return { agentId: null, entries, safeMode: false };
}

const ready: ReadinessDto = {
    category: 'publish.external',
    ready: true,
    windowDays: 30,
    answered: 43,
    approved: 42,
    rejected: 1,
    withdrawn: 0,
    approvalRate: 0.97,
    otherRefusals: 0,
    nextRung: 'ask',
    blockedBy: null,
};

function table({ canEdit = true, ladder = ladderOf(publish, browse, money) } = {}) {
    return (
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
            <TrustLadderTable
                ladder={ladder}
                readiness={[ready]}
                workspaceScopeId="org-1"
                canEdit={canEdit}
            />
        </NextIntlClientProvider>
    );
}

function show(props: Parameters<typeof table>[0] = {}) {
    return render(table(props));
}

const cell = (id: string) => screen.getByTestId(`rung-${id}`);

async function click(element: HTMLElement) {
    fireEvent.click(element);
    await act(() => Promise.resolve());
}

beforeEach(() => {
    vi.clearAllMocks();
    setRung.mockResolvedValue({
        success: true,
        data: ladderOf({ ...publish, rung: 'off' }),
        error: null,
    });
});

describe('TrustLadderTable', () => {
    it('says in words what each rung is, never by colour alone', () => {
        show();
        expect(cell('publish.external-draft')).toHaveAccessibleName(
            'Publish or merge: Draft, current rung',
        );
        expect(cell('publish.external-auto')).toHaveAccessibleName(
            'Publish or merge: Auto, above the limit for this kind of work',
        );
    });

    it('lowers a rung at once, for the workspace the API named', async () => {
        show();
        await click(cell('publish.external-off'));

        expect(setRung).toHaveBeenCalledWith({
            scopeType: 'workspace',
            scopeId: 'org-1',
            category: 'publish.external',
            rung: 'off',
        });
        expect(toast.success).toHaveBeenCalledWith('“Publish or merge” is now on Off.');
        expect(cell('publish.external-off')).toHaveAttribute('data-state', 'current');
    });

    it('asks before it raises a rung, with the record of the last days', async () => {
        show();
        await click(cell('publish.external-ask'));

        const dialog = screen.getByTestId('rung-dialog');
        expect(within(dialog).getByText(/Decisions answered: 43/)).toBeInTheDocument();
        expect(within(dialog).getByText(/Nothing graduates itself/)).toBeInTheDocument();
        expect(setRung).not.toHaveBeenCalled();

        await click(screen.getByTestId('rung-dialog-confirm'));
        expect(setRung).toHaveBeenCalledWith(expect.objectContaining({ rung: 'ask' }));
    });

    it('keeps the question open when the new rung was not saved', async () => {
        setRung.mockRejectedValueOnce(new Error('Failed to fetch'));
        show();
        await click(cell('publish.external-ask'));
        await click(screen.getByTestId('rung-dialog-confirm'));

        expect(toast.error).toHaveBeenCalled();
        expect(screen.getByTestId('rung-dialog')).toBeInTheDocument();

        setRung.mockResolvedValueOnce({
            success: true,
            data: ladderOf({ ...publish, rung: 'ask' }, browse, money),
            error: null,
        });
        await click(screen.getByTestId('rung-dialog-confirm'));
        expect(screen.queryByTestId('rung-dialog')).toBeNull();
    });

    it('wants the name typed before anything goes to Auto', async () => {
        show();
        await click(cell('read.external-auto'));
        expect(screen.getByTestId('rung-dialog-confirm')).toBeDisabled();

        fireEvent.change(screen.getByTestId('rung-dialog-name'), {
            target: { value: 'browse the web' },
        });
        expect(screen.getByTestId('rung-dialog-confirm')).toBeEnabled();
    });

    it('answers a skipped rung with the step that works', async () => {
        show({ ladder: ladderOf({ ...publish, rung: 'off' }) });
        await click(cell('publish.external-ask'));

        const note = screen.getByTestId('ladder-note-skip');
        expect(note).toHaveTextContent('Move it to Draft first, then to Ask');
        await click(within(note).getByRole('button', { name: 'Move to Draft' }));
        expect(screen.getByTestId('rung-dialog')).toBeInTheDocument();
        expect(setRung).not.toHaveBeenCalled();
    });

    it('explains a limit, and never moves money', async () => {
        show();
        await click(cell('publish.external-auto'));
        expect(screen.getByTestId('ladder-note-ceiling')).toBeInTheDocument();

        await click(cell('spend.commitment-ask'));
        expect(screen.getByTestId('ladder-note-money')).toBeInTheDocument();
        expect(setRung).not.toHaveBeenCalled();
    });

    it('warns before the starting setting comes back, because nothing enforces it', async () => {
        const onAsk = { ...publish, rung: 'ask' as const };
        const starting: ResolvedLadderEntry = {
            ...onAsk,
            decidedBy: 'default',
            grantId: null,
            enforced: false,
        };
        revertRung.mockResolvedValue({ success: true, data: ladderOf(starting), error: null });
        show({ ladder: ladderOf(onAsk) });

        await click(screen.getByTestId('go-back-publish.external'));
        expect(screen.getByTestId('rung-dialog')).toHaveTextContent('without asking you');
        expect(screen.getByTestId('rung-dialog-confirm')).toBeDisabled();

        fireEvent.change(screen.getByTestId('rung-dialog-name'), {
            target: { value: 'Publish or merge' },
        });
        await click(screen.getByTestId('rung-dialog-confirm'));
        expect(revertRung).toHaveBeenCalledWith('grant-publish');
        expect(toast.success).toHaveBeenCalledWith(
            'Publish or merge: Ask, starting setting, not enforced yet',
        );
    });

    it('drops the question when the page shows that the rung is gone already', async () => {
        const onAsk = { ...publish, rung: 'ask' as const };
        const starting = { ...onAsk, decidedBy: 'default' as const, grantId: null };
        revertRung.mockResolvedValue({ success: false, data: null, error: 'Rung not found' });
        const { rerender } = show({ ladder: ladderOf(onAsk) });
        await click(screen.getByTestId('go-back-publish.external'));
        fireEvent.change(screen.getByTestId('rung-dialog-name'), {
            target: { value: 'Publish or merge' },
        });
        await click(screen.getByTestId('rung-dialog-confirm'));
        expect(screen.getByTestId('rung-dialog')).toBeInTheDocument();

        rerender(table({ ladder: ladderOf(starting) }));
        expect(screen.queryByTestId('rung-dialog')).toBeNull();
    });

    it('shows everything and changes nothing for a member who is not the owner', async () => {
        show({ canEdit: false });
        await click(cell('publish.external-off'));

        expect(setRung).not.toHaveBeenCalled();
        expect(cell('publish.external-off')).toHaveAttribute('aria-disabled', 'true');
        expect(screen.queryByTestId('go-back-publish.external')).toBeNull();
        expect(screen.queryByTestId('ready-publish.external')).toBeNull();
    });

    it('keeps the ladder and reads the page again when the API refuses', async () => {
        setRung.mockResolvedValue({ success: false, data: null, error: 'One rung at a time.' });
        show();
        await click(cell('publish.external-off'));

        expect(toast.error).toHaveBeenCalledWith('One rung at a time.');
        expect(refresh).toHaveBeenCalled();
        expect(cell('publish.external-draft')).toHaveAttribute('data-state', 'current');
    });

    it('is one stop of the Tab key, and the arrows move inside it', () => {
        show();
        const stops = screen
            .getAllByTestId(/^rung-/)
            .filter((button) => button.getAttribute('tabindex') === '0');
        expect(stops).toHaveLength(1);

        fireEvent.keyDown(cell('publish.external-off'), { key: 'ArrowRight' });
        expect(cell('publish.external-draft')).toHaveFocus();
        fireEvent.keyDown(cell('publish.external-draft'), { key: 'ArrowDown' });
        expect(cell('read.external-draft')).toHaveFocus();
    });
});
