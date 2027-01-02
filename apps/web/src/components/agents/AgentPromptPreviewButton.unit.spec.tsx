import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import type { AgentPromptPreview } from '@ever-works/contracts';

import messages from '../../../messages/en.json';
import { AgentPromptPreviewButton } from './AgentPromptPreviewButton';

const previewPrompt = vi.hoisted(() => vi.fn());
vi.mock('@/app/actions/agents', () => ({ previewAgentPromptAction: previewPrompt }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

const PREVIEW: AgentPromptPreview = {
    systemMessage: 'You write a friendly newsletter.',
    userMessage: 'Continue with your work.',
    parts: [
        { name: 'identity', tokens: 1200, originalTokens: null },
        { name: 'tools', tokens: 600, originalTokens: 900 },
    ],
    cutFromStart: null,
    systemTokens: 1800,
    userTokens: 10,
    toolTokens: 190,
    totalTokens: 2000,
    skills: [
        { slug: 'tone-of-voice', status: 'included', tokens: 100 },
        { slug: 'long-manual', status: 'no-room', tokens: 5000 },
    ],
    tools: ['createTask'],
    factsAreChosenLater: true,
    provider: { id: 'openrouter', name: 'OpenRouter' },
    modelId: 'some/model',
    inputCostUsd: 0.000042,
};

async function openPanel() {
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <AgentPromptPreviewButton agentId="agent-1" />
        </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Preview prompt' }));
    await waitFor(() => expect(previewPrompt).toHaveBeenCalledWith('agent-1'));
}

describe('AgentPromptPreviewButton', () => {
    beforeEach(() => {
        previewPrompt.mockReset();
        previewPrompt.mockResolvedValue({ ok: true, preview: PREVIEW });
    });

    it('shows what a run would send, and that nothing was sent', async () => {
        await openPanel();

        expect(await screen.findByText('Nothing was sent')).toBeInTheDocument();
        expect(screen.getByText('You write a friendly newsletter.')).toBeInTheDocument();
        expect(screen.getByText('Continue with your work.')).toBeInTheDocument();
        expect(screen.getByText('OpenRouter')).toBeInTheDocument();
        expect(screen.getByText('about $0.000042')).toBeInTheDocument();
        expect(screen.getByText('1,200 tokens')).toBeInTheDocument();
        expect(screen.getByText(/it has 900 tokens/)).toBeInTheDocument();
        expect(screen.getByText(/Left out: no room left/)).toBeInTheDocument();
        expect(screen.getByText('createTask')).toBeInTheDocument();
    });

    it('says that the cost is unknown instead of 0', async () => {
        previewPrompt.mockResolvedValue({ ok: true, preview: { ...PREVIEW, inputCostUsd: null } });
        await openPanel();

        expect(await screen.findByText('unknown')).toBeInTheDocument();
        expect(screen.queryByText(/\$0/)).not.toBeInTheDocument();
    });

    it('says what to do when no AI provider is set up', async () => {
        previewPrompt.mockResolvedValue({
            ok: true,
            preview: { ...PREVIEW, provider: null, modelId: null, inputCostUsd: null },
        });
        await openPanel();

        const link = await screen.findByRole('link', { name: 'Set up an AI provider' });
        expect(link).toHaveAttribute('href', '/plugins');
    });

    it('offers another try after a failure', async () => {
        previewPrompt.mockResolvedValueOnce({ ok: false });
        await openPanel();

        fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

        expect(await screen.findByText('Nothing was sent')).toBeInTheDocument();
        expect(previewPrompt).toHaveBeenCalledTimes(2);
    });
});
