import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type {
    AgentContextFile,
    AgentContextLoad,
    AgentContextSection,
    AgentFileBody,
} from '@/lib/api/agents';

/**
 * Karl pastes a long guide into TOOLS.md. A run reads only its last 1,500 tokens, and the page
 * used to say nothing about it.
 */
const { server } = vi.hoisted(() => ({
    server: { load: null as unknown, refuse: false, asked: 0, revision: 1 },
}));

vi.mock('@/app/actions/agents', () => ({
    writeAgentFileAction: vi.fn(async () => {
        server.revision += 1;
        return { ok: true, newHash: `hash-${server.revision}` };
    }),
}));

vi.mock('@/app/actions/agent-file-versions', () => ({
    readAgentContextLoadAction: vi.fn(async () => {
        server.asked += 1;
        if (server.refuse) return { ok: false, message: 'refused' };
        return { ok: true, data: server.load };
    }),
}));

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('./AgentFleetActionsSection', () => ({ AgentFleetActionsSection: () => null }));

import { AgentInstructionsEditor } from './AgentInstructionsEditor';

const SKIPPED_TEXT = 'Use the old search.\nAsk before you pay.\n';
const TOOLS_TEXT = `${SKIPPED_TEXT}Write short answers.`;

const FILES: AgentFileBody[] = [
    { name: 'SOUL.md', body: 'Be kind.', hash: 'hash-1', storage: 'db' },
    { name: 'AGENTS.md', body: '', hash: 'hash-1', storage: 'db' },
    { name: 'HEARTBEAT.md', body: '', hash: 'hash-1', storage: 'db' },
    { name: 'TOOLS.md', body: TOOLS_TEXT, hash: 'hash-1', storage: 'db' },
    { name: 'agent.yml', body: 'name: Scout', hash: 'hash-1', storage: 'db' },
];

function section(
    name: AgentContextSection['name'],
    values: Partial<AgentContextSection> = {},
): AgentContextSection {
    return { name, usedTokens: 0, budgetTokens: null, skippedTokens: 0, state: 'under', ...values };
}

function file(name: AgentContextFile['name'], values: Partial<AgentContextFile>): AgentContextFile {
    return {
        name,
        section: null,
        tokens: 0,
        characters: 0,
        skippedCharacters: 0,
        skippedTokens: 0,
        ...values,
    };
}

const LOAD: AgentContextLoad = {
    total: { usedTokens: 2_300, budgetTokens: 12_000, skippedTokens: 0, state: 'under' },
    sections: [
        section('identity', { usedTokens: 2 }),
        section('tools', {
            usedTokens: 2_200,
            budgetTokens: 1_500,
            skippedTokens: 700,
            state: 'over',
        }),
        section('recent-activity', { budgetTokens: 1_200 }),
    ],
    files: [
        file('SOUL.md', { section: 'identity', tokens: 2, characters: 8 }),
        file('TOOLS.md', {
            section: 'tools',
            tokens: 2_120,
            characters: TOOLS_TEXT.length,
            skippedCharacters: SKIPPED_TEXT.length,
            skippedTokens: 700,
        }),
        file('agent.yml', { tokens: 3, characters: 11 }),
    ],
    skills: { bound: 0, skipped: [] },
};

async function openPage() {
    render(
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={localeMessages('en')}>
            <AgentInstructionsEditor agentId="agent-1" files={FILES} />
        </NextIntlClientProvider>,
    );
    await passTime(500);
}

async function passTime(ms: number) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

function openFile(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
}

describe('how much of the files the Agent reads', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        Object.assign(server, { load: LOAD, refuse: false, asked: 0, revision: 1 });
    });

    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it('says how many tokens of a too long file are skipped and marks the skipped part', async () => {
        await openPage();
        openFile('TOOLS.md');

        const block = within(screen.getByTestId('agent-file-load'));
        const meter = block.getByRole('meter', { name: 'Length of TOOLS.md' });
        expect(meter.getAttribute('aria-valuetext')).toBe('2,200 of 1,500 tokens (147%)');
        expect(block.getByText('Over the limit, skipped: 700 tokens')).toBeTruthy();
        expect(block.getByText(/never sees the beginning of this file, up to line 2/)).toBeTruthy();
        expect(block.getByText(/what the Agent may do \(80 tokens\)/)).toBeTruthy();

        fireEvent.click(block.getByRole('button', { name: 'Show the skipped part' }));
        const marked = screen.getByTestId('agent-file-marked');
        expect(marked.querySelector('del')?.textContent).toBe(SKIPPED_TEXT);
        expect(marked.lastElementChild?.textContent).toBe('Write short answers.');
    });

    it('measures again after a save', async () => {
        await openPage();
        expect(server.asked).toBe(1);
        fireEvent.change(screen.getByRole('textbox', { name: 'SOUL.md' }), {
            target: { value: 'Be very kind.' },
        });
        await passTime(800);
        await passTime(500);
        expect(server.asked).toBe(2);
    });

    it('lists the sections with their own limits and names the empty ones', async () => {
        await openPage();
        fireEvent.click(
            screen.getByRole('button', { name: /Everything the Agent reads in a run/ }),
        );
        const list = within(screen.getByTestId('agent-context-sections'));
        expect(list.getByText('Tools (TOOLS.md and permissions)')).toBeTruthy();
        expect(screen.getByText('Empty in a scheduled run: Recent activity')).toBeTruthy();
    });

    it('says that a run does not read agent.yml', async () => {
        await openPage();
        openFile('agent.yml');
        expect(screen.getByText(/This file holds settings/)).toBeTruthy();
        expect(screen.queryByTestId('agent-file-load')).toBeNull();
    });

    it('offers to try again when the numbers could not be loaded, and keeps the editor', async () => {
        server.refuse = true;
        await openPage();
        expect(screen.getByRole('textbox', { name: 'SOUL.md' })).toBeTruthy();
        server.refuse = false;
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await passTime(500);
        expect(screen.getByTestId('agent-file-load')).toBeTruthy();
    });
});
