import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { AgentFileBody, AgentFileName } from '@/lib/api/agents';

/**
 * A person writes in the files of an Agent while the Agent, or another person, changes them too.
 * On the old page a refused save asked them to refresh, which threw their text away, and the hash
 * of all five files made a save of one file refuse the next save of every other one.
 */
const { server } = vi.hoisted(() => ({
    server: {
        bodies: {} as Record<string, string>,
        revision: 1,
        saves: [] as Array<{ name: string; body: string; keepReplaced?: boolean }>,
        keptAside: [] as string[],
        refuseWrites: false,
        savesBeforeList: 0,
    },
}));

function hash() {
    return `hash-${server.revision}`;
}

function changeOnServer(name: AgentFileName, body: string) {
    server.bodies[name] = body;
    server.revision += 1;
}

vi.mock('@/app/actions/agents', () => ({
    writeAgentFileAction: vi.fn(
        async (
            _agentId: string,
            name: AgentFileName,
            body: string,
            expectedHash?: string,
            keepReplaced?: boolean,
        ) => {
            if (server.refuseWrites) return { ok: false, message: 'refused', conflict: false };
            if (expectedHash !== hash()) return { ok: false, message: 'changed', conflict: true };
            changeOnServer(name, body);
            const choice = keepReplaced && { keepReplaced };
            server.saves.push({ name, body, ...choice });
            return { ok: true, newHash: hash() };
        },
    ),
}));

vi.mock('@/app/actions/agent-file-versions', () => ({
    readAgentFileAction: vi.fn(async (_agentId: string, name: AgentFileName) => ({
        ok: true,
        data: { name, body: server.bodies[name], hash: hash(), storage: 'db' },
    })),
    readAgentContextLoadAction: vi.fn(() => new Promise(() => undefined)),
    keepAgentFileVersionAction: vi.fn(async (_agentId: string, _name: string, body: string) => {
        server.keptAside.push(body);
        return { ok: true, data: {} };
    }),
    listAgentFileVersionsAction: vi.fn(async () => {
        server.savesBeforeList = server.saves.length;
        return {
            ok: true,
            data: {
                data: [
                    {
                        id: 'v2',
                        savedAt: '2026-01-02T12:00:00.000Z',
                        characters: 5,
                        authorKind: 'user',
                        byYou: true,
                        current: true,
                    },
                    {
                        id: 'v1',
                        savedAt: '2026-01-01T12:00:00.000Z',
                        characters: 9,
                        authorKind: 'agent',
                        byYou: false,
                        current: false,
                    },
                ],
                meta: { total: 2, limit: 20, offset: 0 },
            },
        };
    }),
    readAgentFileVersionAction: vi.fn(async () => ({ ok: true, data: { body: 'Old soul.' } })),
    restoreAgentFileVersionAction: vi.fn(async (_agentId: string, name: AgentFileName) => {
        const replacedHash = hash();
        changeOnServer(name, 'Old soul.');
        return { ok: true, data: { body: 'Old soul.', newHash: hash(), replacedHash } };
    }),
}));

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('./AgentFleetActionsSection', () => ({ AgentFleetActionsSection: () => null }));
vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

import { listAgentFileVersionsAction } from '@/app/actions/agent-file-versions';
import { AgentInstructionsEditor } from './AgentInstructionsEditor';

const NAMES: AgentFileName[] = ['SOUL.md', 'AGENTS.md', 'HEARTBEAT.md', 'TOOLS.md', 'agent.yml'];

function openEditor() {
    const files = NAMES.map(
        (name) =>
            ({ name, body: server.bodies[name], hash: hash(), storage: 'db' }) as AgentFileBody,
    );
    return render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="Etc/UTC">
            <AgentInstructionsEditor agentId="agent-1" files={files} />
        </NextIntlClientProvider>,
    );
}

function write(name: AgentFileName, text: string) {
    fireEvent.change(screen.getByRole('textbox', { name }), { target: { value: text } });
}

function button(name: string | RegExp) {
    return screen.getByRole('button', { name });
}

async function openAnotherFile(name: AgentFileName) {
    await act(async () => {
        fireEvent.click(button(new RegExp(`^${name}`)));
    });
}

beforeEach(() => {
    server.bodies = Object.fromEntries(NAMES.map((name) => [name, `${name} text`]));
    server.revision = 1;
    server.saves = [];
    server.keptAside = [];
    server.refuseWrites = false;
    server.savesBeforeList = 0;
});

afterEach(cleanup);

describe('AgentInstructionsEditor', () => {
    it('saves what was typed when the person opens another file', async () => {
        openEditor();
        write('SOUL.md', 'New soul.');
        await openAnotherFile('AGENTS.md');

        await waitFor(() => expect(server.saves).toEqual([{ name: 'SOUL.md', body: 'New soul.' }]));
        expect(screen.getByRole('textbox', { name: 'AGENTS.md' })).toHaveProperty(
            'value',
            'AGENTS.md text',
        );
    });

    it('saves a file although another file of the Agent was changed meanwhile', async () => {
        openEditor();
        changeOnServer('TOOLS.md', 'The Agent wrote this.');
        write('SOUL.md', 'New soul.');
        await openAnotherFile('AGENTS.md');

        await waitFor(() => expect(server.bodies['SOUL.md']).toBe('New soul.'));
        expect(server.bodies['TOOLS.md']).toBe('The Agent wrote this.');
        expect(screen.queryByTestId('agent-file-conflict')).toBeNull();
    });

    it('does not overwrite a change of another file it came past while saving', async () => {
        openEditor();
        changeOnServer('TOOLS.md', 'The Agent wrote this.');
        write('SOUL.md', 'New soul.');
        await openAnotherFile('TOOLS.md');
        await waitFor(() => expect(server.bodies['SOUL.md']).toBe('New soul.'));

        write('TOOLS.md', 'My tools.');
        await openAnotherFile('SOUL.md');
        await openAnotherFile('TOOLS.md');

        expect(await screen.findByTestId('agent-file-conflict')).toBeTruthy();
        expect(server.bodies['TOOLS.md']).toBe('The Agent wrote this.');
    });

    it('does not overwrite a change of another file after a version came back', async () => {
        openEditor();
        changeOnServer('TOOLS.md', 'The Agent wrote this.');
        fireEvent.click(button('Earlier versions'));
        fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

        await openAnotherFile('TOOLS.md');
        write('TOOLS.md', 'My tools.');
        await openAnotherFile('SOUL.md');
        await openAnotherFile('TOOLS.md');

        expect(await screen.findByTestId('agent-file-conflict')).toBeTruthy();
        expect(server.bodies['TOOLS.md']).toBe('The Agent wrote this.');
    });

    it('keeps both texts when the same file changed, and saves the one the person keeps', async () => {
        openEditor();
        changeOnServer('SOUL.md', 'The Agent wrote this.');
        write('SOUL.md', 'New soul.');
        await openAnotherFile('AGENTS.md');
        await openAnotherFile('SOUL.md');

        expect(await screen.findByTestId('agent-file-conflict')).toBeTruthy();
        expect(screen.getByRole('textbox', { name: 'SOUL.md' })).toHaveProperty(
            'value',
            'New soul.',
        );
        expect(server.bodies['SOUL.md']).toBe('The Agent wrote this.');

        fireEvent.click(button('Compare'));
        expect(screen.getByText('The Agent wrote this.')).toBeTruthy();

        fireEvent.click(button('Keep mine'));
        await waitFor(() => expect(server.bodies['SOUL.md']).toBe('New soul.'));
        expect(screen.queryByTestId('agent-file-conflict')).toBeNull();

        write('SOUL.md', 'New soul, longer.');
        await openAnotherFile('AGENTS.md');
        await waitFor(() =>
            expect(server.saves).toEqual([
                { name: 'SOUL.md', body: 'New soul.', keepReplaced: true },
                { name: 'SOUL.md', body: 'New soul, longer.' },
            ]),
        );
    });

    it("keeps the person's text as a version before it loads the other one", async () => {
        openEditor();
        changeOnServer('SOUL.md', 'The Agent wrote this.');
        write('SOUL.md', 'New soul.');
        await openAnotherFile('AGENTS.md');
        await openAnotherFile('SOUL.md');

        fireEvent.click(await screen.findByRole('button', { name: 'Load the other version' }));
        await waitFor(() =>
            expect(screen.getByRole('textbox', { name: 'SOUL.md' })).toHaveProperty(
                'value',
                'The Agent wrote this.',
            ),
        );
        expect(server.keptAside).toEqual(['New soul.']);
        expect(server.saves).toEqual([]);
    });

    it('keeps a text that could not be saved on the page and saves it on the next try', async () => {
        openEditor();
        server.refuseWrites = true;
        write('SOUL.md', 'New soul.');
        await openAnotherFile('AGENTS.md');
        await openAnotherFile('SOUL.md');

        const retry = await screen.findByRole('button', { name: 'Try again' });
        expect(screen.getByRole('textbox', { name: 'SOUL.md' })).toHaveProperty(
            'value',
            'New soul.',
        );

        server.refuseWrites = false;
        fireEvent.click(retry);
        await waitFor(() => expect(server.bodies['SOUL.md']).toBe('New soul.'));
    });

    it('brings an earlier version back, and saves the typed text before', async () => {
        openEditor();
        write('SOUL.md', 'New soul.');
        fireEvent.click(button('Earlier versions'));

        expect(await screen.findByText(/The Agent/)).toBeTruthy();
        expect(server.savesBeforeList).toBe(1);
        fireEvent.click(button('Show changes'));
        expect(await screen.findByText('Old soul.')).toBeTruthy();

        fireEvent.click(button('Restore'));
        await waitFor(() =>
            expect(screen.getByLabelText('SOUL.md')).toHaveProperty('value', 'Old soul.'),
        );
        expect(server.saves).toEqual([{ name: 'SOUL.md', body: 'New soul.' }]);
    });

    it('shows no list of the last time when the versions cannot be loaded again', async () => {
        openEditor();
        fireEvent.click(button('Earlier versions'));
        fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
        await waitFor(() => expect(screen.queryByText('Current')).toBeNull());

        const list = vi.mocked(listAgentFileVersionsAction);
        list.mockResolvedValueOnce({ ok: false, message: 'refused' });
        fireEvent.click(button('Earlier versions'));
        const retry = await screen.findByRole('button', { name: 'Try again' });
        expect(screen.queryByText('Current')).toBeNull();

        fireEvent.click(retry);
        expect(await screen.findByText('Current')).toBeTruthy();
        expect(list).toHaveBeenLastCalledWith('agent-1', 'SOUL.md', 0);
    });
});
