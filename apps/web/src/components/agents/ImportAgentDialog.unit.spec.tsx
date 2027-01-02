import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { AGENT_FILE_MAX_BYTES } from '@/lib/agent-file';

const mocks = vi.hoisted(() => ({
    push: vi.fn(),
    importAgent: vi.fn(),
    exportAgent: vi.fn(),
    listPlaces: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
    useRouter: () => ({ push: mocks.push }),
}));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock('@/app/actions/agents', () => ({
    importAgentAction: mocks.importAgent,
    exportAgentAction: mocks.exportAgent,
    listAgentPlacesAction: mocks.listPlaces,
}));

import { ExportAgentButton } from './ExportAgentButton';
import { ImportAgentDialog } from './ImportAgentDialog';

const AGENT_FILE = {
    version: 1,
    meta: { exportedAt: '2026-12-28T10:00:00.000Z' },
    identity: {
        name: 'Press contact',
        slug: 'press-contact',
        title: 'Writes to journalists',
        capabilities: null,
        scope: 'tenant',
    },
    model: { aiProviderId: null, modelId: null, maxSkillContextTokens: 4000 },
    runtime: {
        permissions: { canAssignTasks: true, canSpend: false },
        heartbeatCadence: null,
        idleBehavior: 'propose',
        pauseAfterFailures: 3,
    },
    avatar: { mode: 'initials', icon: null, imageUploadId: null },
    files: { soulMd: '# Soul', agentsMd: 'Rules', heartbeatMd: null, toolsMd: null, agentYml: '' },
    skillBindings: [],
    budget: [],
};

const onClose = vi.fn();

function inEnglish(children: React.ReactNode) {
    return (
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            {children}
        </NextIntlClientProvider>
    );
}

async function choose(text: string, name = 'press-contact.agent.json') {
    const file = new File([text], name, { type: 'application/json' });
    // jsdom has no `File.text` in every version.
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) });
    await act(async () => {
        fireEvent.change(screen.getByTestId('agent-import-file'), { target: { files: [file] } });
    });
}

async function press(name: string) {
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
}

describe('ImportAgentDialog', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.listPlaces.mockResolvedValue([]);
    });

    it('shows what is in the file, then imports it as a new Agent and opens it', async () => {
        mocks.importAgent.mockResolvedValue({
            ok: true,
            agentId: 'new-1',
            name: 'Press contact',
            replaced: false,
            scheduleLeftOut: false,
        });
        render(inEnglish(<ImportAgentDialog onClose={onClose} />));
        expect(screen.getByRole('button', { name: 'Import Agent' })).toBeDisabled();

        await choose(JSON.stringify(AGENT_FILE));

        const preview = screen.getByTestId('agent-import-preview');
        expect(preview).toHaveTextContent('Press contact');
        expect(preview).toHaveTextContent('Writes to journalists');
        expect(preview).toHaveTextContent('Instruction files2');
        expect(screen.getByRole('radio', { name: 'Import under a new name' })).toBeChecked();
        await press('Import Agent');

        expect(mocks.importAgent).toHaveBeenCalledWith(
            expect.objectContaining({ identity: AGENT_FILE.identity }),
            { onConflict: 'rename', overrideScope: 'tenant' },
        );
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(mocks.push).toHaveBeenCalledWith('/agents/new-1');
    });

    it('says what is wrong with a file that is no Agent, or too large', async () => {
        render(inEnglish(<ImportAgentDialog onClose={onClose} />));

        await choose('{"name":"some-package"}', 'package.json');
        expect(screen.getByRole('alert')).toHaveTextContent('This file is not an exported Agent.');

        await choose('x'.repeat(AGENT_FILE_MAX_BYTES + 1));
        expect(screen.getByRole('alert')).toHaveTextContent('This file is too large');
        expect(screen.getByRole('button', { name: 'Import Agent' })).toBeDisabled();
        expect(screen.queryByTestId('agent-import-preview')).toBeNull();
    });

    it('warns before an Agent is replaced, and stays open when the import is refused', async () => {
        mocks.importAgent.mockResolvedValue({ ok: false, reason: 'nameTaken' });
        render(inEnglish(<ImportAgentDialog onClose={onClose} />));
        await choose(JSON.stringify(AGENT_FILE));

        fireEvent.click(screen.getByRole('radio', { name: 'Replace that Agent' }));
        expect(screen.getByText(/This cannot be undone/)).toBeInTheDocument();
        await press('Import and replace');

        expect(screen.getByRole('alert')).toHaveTextContent('nothing was imported');
        expect(onClose).not.toHaveBeenCalled();
    });

    it.each([
        [false, /was left out/],
        [true, /own schedule stays as it was/],
    ])(
        'says what happened to a schedule that cannot be used (replaced: %s)',
        async (replaced, words) => {
            mocks.importAgent.mockResolvedValue({
                ok: true,
                agentId: 'a-1',
                name: 'Press contact',
                replaced,
                scheduleLeftOut: true,
            });
            render(inEnglish(<ImportAgentDialog onClose={onClose} />));
            await choose(JSON.stringify(AGENT_FILE));

            await press('Import Agent');

            expect(mocks.success).toHaveBeenCalledWith(expect.any(String), {
                description: expect.stringMatching(words),
            });
        },
    );

    it('says when the teams of an imported Agent were not updated', async () => {
        mocks.importAgent.mockResolvedValue({
            ok: true,
            agentId: 'a-1',
            name: 'Press contact',
            replaced: true,
            scheduleLeftOut: false,
            teamsNotUpdated: true,
        });
        render(inEnglish(<ImportAgentDialog onClose={onClose} />));
        await choose(JSON.stringify(AGENT_FILE));

        await press('Import Agent');

        expect(mocks.success).toHaveBeenCalledWith(expect.any(String), {
            description: expect.stringMatching(/^The teams it belongs to were not updated/),
        });
    });

    it('never tells to replace the Agent whose name a renamed copy could not have', async () => {
        mocks.importAgent.mockResolvedValue({
            ok: true,
            agentId: 'a-2',
            name: 'Press contact (imported)',
            replaced: false,
            scheduleLeftOut: false,
            teamsNotUpdated: true,
            renamed: true,
        });
        render(inEnglish(<ImportAgentDialog onClose={onClose} />));
        await choose(JSON.stringify(AGENT_FILE));

        await press('Import Agent');

        expect(mocks.success).toHaveBeenCalledWith(expect.any(String), {
            description:
                'The teams it belongs to were not updated. Delete this Agent, then import the file again.',
        });
    });

    it('needs a Mission before an Agent can go into one', async () => {
        render(inEnglish(<ImportAgentDialog onClose={onClose} />));
        await choose(JSON.stringify(AGENT_FILE));

        fireEvent.click(screen.getByTestId('agent-import-scope'));
        await act(async () => {
            fireEvent.click(await screen.findByRole('option', { name: 'Mission' }));
        });

        expect(mocks.listPlaces).toHaveBeenCalledWith('mission');
        await waitFor(() => expect(screen.getByText(/You have none yet/)).toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Import Agent' })).toBeDisabled();
    });
});

describe('ExportAgentButton', () => {
    it('saves the Agent under its own name', async () => {
        mocks.exportAgent.mockResolvedValue({ ok: true, file: AGENT_FILE });
        const createUrl = vi.fn(() => 'blob:agent');
        vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: createUrl }));
        Object.assign(URL, { revokeObjectURL: vi.fn() });
        const saved: string[] = [];
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
            this: HTMLAnchorElement,
        ) {
            saved.push(this.download);
        });
        render(inEnglish(<ExportAgentButton agentId="a-1" slug="press-contact" />));

        await press('Export');

        expect(mocks.exportAgent).toHaveBeenCalledWith('a-1');
        expect(saved).toEqual(['press-contact.agent.json']);
        expect(mocks.success).toHaveBeenCalledWith('The Agent was saved as a file.');
        click.mockRestore();
        vi.unstubAllGlobals();
    });

    it('says what to remove when a text looks like a key', async () => {
        mocks.exportAgent.mockResolvedValue({ ok: false, reason: 'looksSecret' });
        render(inEnglish(<ExportAgentButton agentId="a-1" slug="press-contact" />));

        await press('Export');

        expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining('password or key'));
    });
});
