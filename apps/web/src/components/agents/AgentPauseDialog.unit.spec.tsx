import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { AgentPauseDialog } from './AgentPauseDialog';

const pauseAgentWithNoteAction = vi.fn();
const toastSuccess = vi.fn();
const toastInfo = vi.fn();

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('sonner', () => ({
    toast: {
        success: (...args: unknown[]) => toastSuccess(...args),
        info: (...args: unknown[]) => toastInfo(...args),
    },
}));
vi.mock('@/app/actions/agents', () => ({
    pauseAgentWithNoteAction: (...args: unknown[]) => pauseAgentWithNoteAction(...args),
}));

function open(inFlightCount = 0) {
    const onOpenChange = vi.fn();
    const onPaused = vi.fn();
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <AgentPauseDialog
                agent={{ id: 'a1', name: 'Nora' }}
                inFlightCount={inFlightCount}
                open
                onOpenChange={onOpenChange}
                onPaused={onPaused}
            />
        </NextIntlClientProvider>,
    );
    return { onOpenChange, onPaused };
}

const confirm = () => userEvent.click(screen.getByRole('button', { name: 'Pause Agent' }));

describe('AgentPauseDialog', () => {
    beforeEach(() => {
        pauseAgentWithNoteAction.mockReset().mockResolvedValue({ ok: true, alreadyPaused: false });
        toastSuccess.mockReset();
        toastInfo.mockReset();
    });

    it('pauses with the note, and leaves what runs alone unless asked', async () => {
        const { onOpenChange, onPaused } = open(1);

        await userEvent.type(screen.getByRole('textbox'), 'Waiting for the price list');
        await confirm();

        await waitFor(() => expect(onPaused).toHaveBeenCalled());
        expect(pauseAgentWithNoteAction).toHaveBeenCalledWith('a1', {
            note: 'Waiting for the price list',
            stopInFlight: false,
        });
        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(toastSuccess).toHaveBeenCalledWith('Agent paused');
    });

    it('stops what runs when the person asks for it', async () => {
        const { onPaused } = open(2);

        await userEvent.click(screen.getByRole('checkbox'));
        await confirm();

        await waitFor(() => expect(onPaused).toHaveBeenCalled());
        expect(pauseAgentWithNoteAction).toHaveBeenCalledWith('a1', {
            note: '',
            stopInFlight: true,
        });
    });

    it('offers no stop when nothing runs', () => {
        open(0);

        expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('keeps the note when the pause is refused because it holds a secret', async () => {
        pauseAgentWithNoteAction.mockResolvedValue({ ok: false, reason: 'noteLooksSecret' });
        const { onOpenChange, onPaused } = open();

        await userEvent.type(screen.getByRole('textbox'), 'the key is in here');
        await confirm();

        expect((await screen.findByRole('alert')).textContent).toMatch(/looks like a secret/);
        expect(screen.getByRole('textbox')).toHaveProperty('value', 'the key is in here');
        expect(onOpenChange).not.toHaveBeenCalled();
        expect(onPaused).not.toHaveBeenCalled();
    });

    it('says that an earlier pause stays when the Agent was already paused', async () => {
        pauseAgentWithNoteAction.mockResolvedValue({ ok: true, alreadyPaused: true });
        const { onPaused } = open();

        await confirm();

        await waitFor(() => expect(onPaused).toHaveBeenCalled());
        expect(toastInfo).toHaveBeenCalled();
        expect(toastSuccess).not.toHaveBeenCalled();
    });
});
