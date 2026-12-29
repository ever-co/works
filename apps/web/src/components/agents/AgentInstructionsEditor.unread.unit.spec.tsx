import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { AgentFileBody, AgentFileName } from '@/lib/api/agents';

/**
 * Ana opens the Instructions of her Agent while the server restarts. One file cannot be read, and
 * the page used to show it as empty, as if her text was gone.
 */
const { server } = vi.hoisted(() => ({
    server: { bodies: {} as Record<string, string>, unreadable: new Set<string>() },
}));

const { readFile } = vi.hoisted(() => ({
    readFile: vi.fn(async (_id: string, name: string) => {
        if (server.unreadable.has(name)) throw new Error('fetch failed');
        return { name, body: server.bodies[name], hash: 'hash-1', storage: 'db' };
    }),
}));

vi.mock('@/lib/api/agents', () => ({
    agentsAPI: { get: vi.fn(async () => ({ id: 'agent-1' })), readFile },
}));
vi.mock('@/lib/fleet-flags', () => ({
    readFleetFeatureFlags: () => ({ FLEET_SESSIONS_ENABLED: true }),
}));
vi.mock('@/app/actions/agents', () => ({
    writeAgentFileAction: vi.fn(async () => ({ ok: true, newHash: 'hash-2' })),
}));
vi.mock('@/app/actions/agent-file-versions', () => ({
    readAgentContextLoadAction: vi.fn(async () => ({ ok: false, message: 'not asked here' })),
    readAgentFileAction: vi.fn(async (id: string, name: string) => {
        try {
            return { ok: true, data: await readFile(id, name) };
        } catch {
            return { ok: false, message: 'fetch failed' };
        }
    }),
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('next/navigation', () => ({ notFound: vi.fn() }));
vi.mock('./AgentFleetActionsSection', () => ({
    AgentFleetActionsSection: () => <p>Fleet actions</p>,
}));

import AgentInstructionsPage from '@/app/[locale]/(dashboard)/agents/[id]/instructions/page';
import { writeAgentFileAction } from '@/app/actions/agents';

async function openPage() {
    const page = await AgentInstructionsPage({ params: Promise.resolve({ id: 'agent-1' }) });
    render(
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={localeMessages('en')}>
            {page}
        </NextIntlClientProvider>,
    );
}

function openFile(name: AgentFileName) {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
}

function field(name: AgentFileName) {
    return screen.queryByRole<HTMLTextAreaElement>('textbox', { name });
}

const TEXTS: Record<AgentFileBody['name'], string> = {
    'SOUL.md': 'Be kind.',
    'AGENTS.md': 'Work alone.',
    'HEARTBEAT.md': '',
    'TOOLS.md': 'Use the search.',
    'agent.yml': 'name: Scout',
};

describe('an instruction file that could not be read', () => {
    beforeEach(() => {
        server.bodies = { ...TEXTS };
        server.unreadable = new Set();
        vi.clearAllMocks();
    });

    afterEach(cleanup);

    it('says so in place of the field, and Try again brings the text', async () => {
        server.unreadable.add('SOUL.md');
        await openPage();

        expect(screen.getByText('We could not load SOUL.md.')).toBeTruthy();
        expect(field('SOUL.md')).toBeNull();
        expect(screen.queryByTestId('agent-file-versions-open')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(readFile).toHaveBeenCalledTimes(6));
        expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
        expect(field('SOUL.md')).toBeNull();

        server.unreadable.clear();
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(field('SOUL.md')?.value).toBe('Be kind.'));
        expect(screen.queryByText('We could not load SOUL.md.')).toBeNull();
        expect(screen.getByTestId('agent-file-versions-open')).toBeTruthy();
    });

    it('leaves the other files as they are and writes nothing over the unread one', async () => {
        server.unreadable.add('agent.yml');
        await openPage();

        expect(field('SOUL.md')?.value).toBe('Be kind.');
        openFile('agent.yml');
        expect(screen.getByText('We could not load agent.yml.')).toBeTruthy();
        expect(screen.queryByText('Fleet actions')).toBeNull();

        await act(async () => openFile('AGENTS.md'));
        expect(field('AGENTS.md')?.value).toBe('Work alone.');
        expect(writeAgentFileAction).not.toHaveBeenCalled();
    });

    it('shows a file that is really empty as an empty field', async () => {
        await openPage();
        openFile('HEARTBEAT.md');
        expect(field('HEARTBEAT.md')?.value).toBe('');
        expect(screen.queryByText('We could not load HEARTBEAT.md.')).toBeNull();
    });
});
