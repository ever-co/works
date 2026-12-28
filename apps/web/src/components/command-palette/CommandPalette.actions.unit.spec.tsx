import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PaletteTarget } from '@/lib/palette/command-targets';

const mocks = vi.hoisted(() => ({
    push: vi.fn(),
    refresh: vi.fn(),
    list: vi.fn(),
    pauseAgent: vi.fn(),
    runTask: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock('next-intl', async () => {
    const { createEnTranslator } = await import('./__tests__/en-translator');
    const root = createEnTranslator();
    const scoped = (namespace: string) => {
        const translate = (key: string, values?: Record<string, string | number | Date>) =>
            root(`${namespace}.${key}`, values);
        translate.has = (key: string) => root.has(`${namespace}.${key}`);
        return translate;
    };
    // As in the library, one namespace answers with the same function on every render.
    const known = new Map<string, ReturnType<typeof scoped>>();
    return {
        useLocale: () => 'en',
        useTranslations: (namespace?: string) => {
            if (!namespace) return root;
            const translate = known.get(namespace) ?? scoped(namespace);
            known.set(namespace, translate);
            return translate;
        },
    };
});
vi.mock('@/i18n/navigation', () => {
    const router = { push: mocks.push, refresh: mocks.refresh, replace: vi.fn() };
    return { Link: 'a', useRouter: () => router, usePathname: () => '/dashboard' };
});
vi.mock('@/i18n/navigation-client', () => ({ withWorkspaceHref: (href: string) => href }));
vi.mock('@/app/actions/auth', () => ({ logout: vi.fn() }));
vi.mock('@/app/actions/agents', () => ({ runAgentNowAction: vi.fn() }));
vi.mock('@/app/actions/tasks', () => ({ runTaskAction: mocks.runTask }));
vi.mock('@/app/actions/dashboard/work-schedule', () => ({ runWorkSchedule: vi.fn() }));
vi.mock('@/app/actions/dashboard/palette-commands', () => ({
    listPaletteTargetsAction: mocks.list,
    pauseAgentFromPaletteAction: mocks.pauseAgent,
    resumeAgentFromPaletteAction: vi.fn(),
    pauseMissionFromPaletteAction: vi.fn(),
    resumeMissionFromPaletteAction: vi.fn(),
}));
vi.mock('@/components/ai/ChatProvider', () => ({ useChatContextOptional: () => null }));
vi.mock('@/lib/hooks/use-theme', () => ({
    useTheme: () => ({ theme: 'light', isDark: false, toggleTheme: vi.fn(), mounted: true }),
}));
vi.mock('@/lib/hooks/use-organizations', () => ({
    useOrganizations: () => ({ organizations: [], isLoading: false, error: null, mutate: vi.fn() }),
}));
vi.mock('@/lib/hooks/use-active-scope', () => ({
    useActiveScope: () => ({ slug: null, activeOrganization: null }),
}));
vi.mock('@/lib/api/browser-api', () => ({
    browserApiFetch: async () =>
        Response.json({ query: '', groups: [], degradedKinds: [], servedBy: 'fanout', tookMs: 1 }),
}));
vi.mock('sonner', () => ({
    toast: { success: mocks.toastSuccess, error: mocks.toastError, info: vi.fn() },
}));

import { __resetShortcutRegistryForTests } from '@/lib/keyboard/shortcut-registry';
import { CommandPalette } from './CommandPalette';
import { CommandPaletteProvider } from './CommandPaletteProvider';
import { CommandPaletteTrigger } from './CommandPaletteTrigger';

function agent(id: string, name: string, overrides: Partial<PaletteTarget> = {}): PaletteTarget {
    return {
        kind: 'agent',
        id,
        name,
        detail: null,
        status: 'active',
        canChange: true,
        ...overrides,
    };
}

const WREN = agent('a1', 'Wren');
const ROOK = agent('a2', 'Rook');
const ASLEEP = agent('a3', 'Heron', { status: 'paused' });
const COLLEAGUES = agent('a4', 'Magpie', { canChange: false });

function found(targets: PaletteTarget[], isComplete = true) {
    return { ok: true, page: { targets, isComplete } };
}

async function openPalette() {
    render(
        <CommandPaletteProvider>
            <CommandPaletteTrigger />
            <CommandPalette
                userId="u1"
                onOpenHelp={vi.fn()}
                chatOpen={false}
                onChatOpenChange={vi.fn()}
            />
        </CommandPaletteProvider>,
    );
    fireEvent.click(screen.getByTestId('command-palette-trigger'));
    return screen.findByTestId('command-palette-input');
}

/** Opens the palette, types the words and chooses the command. */
async function choose(words: string, label: string) {
    const input = await openPalette();
    fireEvent.change(input, { target: { value: words } });
    fireEvent.click(await screen.findByText(label));
    return screen.findByTestId('command-palette-target-input');
}

function press(element: Element, key: string, init: KeyboardEventInit = {}) {
    fireEvent.keyDown(element, { key, ...init });
}

function selectedRow(): string | null | undefined {
    return document.querySelector('[cmdk-item][data-selected="true"]')?.textContent;
}

function setOnline(isOnline: boolean) {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(isOnline);
}

describe('a command that changes something', () => {
    beforeAll(() => {
        Element.prototype.scrollIntoView ??= () => undefined;
    });

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.list.mockResolvedValue(found([ASLEEP, WREN, COLLEAGUES, ROOK]));
        mocks.pauseAgent.mockResolvedValue({ ok: true });
        window.localStorage.clear();
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        __resetShortcutRegistryForTests();
    });

    it('asks for its target, then for a yes, and only then acts', async () => {
        const input = await choose('stop agent', 'Pause Agent…');
        expect(input).toHaveAttribute('placeholder', 'Which Agent?');
        await screen.findByText('Wren');
        expect(selectedRow()).toContain('Wren');

        press(input, 'Enter');
        expect(await screen.findByText('Pause Wren?')).toBeInTheDocument();
        expect(screen.getByText(/A run in progress finishes first/)).toBeInTheDocument();
        expect(mocks.pauseAgent).not.toHaveBeenCalled();
        const yes = screen.getByTestId('command-palette-confirm-action');
        expect(yes).toHaveFocus();

        fireEvent.click(yes);
        await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalled());
        expect(mocks.pauseAgent).toHaveBeenCalledWith('a1');
        const [notice, options] = mocks.toastSuccess.mock.lastCall ?? [];
        expect(notice).toBe('Wren is paused.');
        options.action.onClick();
        expect(mocks.push).toHaveBeenCalledWith('/agents/a1');
        expect(mocks.refresh).toHaveBeenCalled();
        await waitFor(() => expect(screen.queryByTestId('command-palette')).toBeNull());
    });

    it('narrows the targets while typing, without asking the server again', async () => {
        const input = await choose('pause agent', 'Pause Agent…');
        await screen.findByText('Wren');
        fireEvent.change(input, { target: { value: 'roo' } });
        await waitFor(() => expect(screen.queryByText('Wren')).toBeNull());
        expect(screen.getByText('Rook')).toBeInTheDocument();
        expect(mocks.list).toHaveBeenCalledTimes(1);
    });

    it('asks the server when it holds more than the first list', async () => {
        mocks.list.mockImplementation(async (_kind: string, words: string) => {
            if (words === 'plover') return found([agent('a9', 'Plover')]);
            return found([WREN], false);
        });
        const input = await choose('pause agent', 'Pause Agent…');
        await screen.findByText('Wren');
        expect(
            screen.getByText('Not all are shown. Type a name to find the others.'),
        ).toBeInTheDocument();
        fireEvent.change(input, { target: { value: 'plover' } });
        expect(await screen.findByText('Plover')).toBeInTheDocument();
    });

    it('shows a target that cannot be chosen with its reason, and the keys skip it', async () => {
        const input = await choose('pause agent', 'Pause Agent…');
        await screen.findByText('Wren');
        expect(screen.getByText('Already paused')).toBeInTheDocument();
        const colleagues = screen.getByText('Magpie').closest('[cmdk-item]') as Element;
        expect(colleagues).toHaveAttribute('aria-disabled', 'true');
        expect(colleagues).toHaveTextContent('Needs owner access');

        press(input, 'ArrowDown');
        expect(selectedRow()).toContain('Rook');
        press(input, 'ArrowDown');
        expect(selectedRow()).toContain('Rook');

        fireEvent.click(colleagues);
        expect(screen.queryByTestId('command-palette-confirm')).toBeNull();
        expect(screen.getByTestId('command-palette-announcer')).toHaveTextContent(
            'Needs owner access',
        );
    });

    it('does nothing on Enter when no target can be chosen', async () => {
        mocks.list.mockResolvedValue(found([COLLEAGUES]));
        const input = await choose('pause agent', 'Pause Agent…');
        await screen.findByText('Magpie');
        press(input, 'Enter');
        expect(screen.queryByTestId('command-palette-confirm')).toBeNull();
        expect(mocks.pauseAgent).not.toHaveBeenCalled();
    });

    it('is itself shown disabled with the reason while offline', async () => {
        setOnline(false);
        const input = await openPalette();
        fireEvent.change(input, { target: { value: 'pause agent' } });
        const row = (await screen.findByText('Pause Agent…')).closest('[cmdk-item]') as Element;
        expect(row).toHaveAttribute('aria-disabled', 'true');
        expect(row).toHaveTextContent("You're offline");
        fireEvent.click(row);
        expect(screen.queryByTestId('command-palette-target-input')).toBeNull();
    });

    it('says what the server refused and returns to the targets', async () => {
        mocks.pauseAgent.mockResolvedValue({
            ok: false,
            message: 'Cannot pause an archived Agent.',
        });
        const input = await choose('pause agent', 'Pause Agent…');
        await screen.findByText('Wren');
        press(input, 'Enter');
        fireEvent.click(await screen.findByTestId('command-palette-confirm-action'));

        await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
        const [title, options] = mocks.toastError.mock.lastCall ?? [];
        expect(title).toBe('Nothing changed for Wren');
        expect(options.description).toBe('Cannot pause an archived Agent.');
        expect(mocks.toastSuccess).not.toHaveBeenCalled();
        expect(await screen.findByTestId('command-palette-target-input')).toBeInTheDocument();
        await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    });

    it('does not claim that nothing changed when no answer arrived', async () => {
        mocks.pauseAgent.mockRejectedValue(new TypeError('Failed to fetch'));
        const input = await choose('pause agent', 'Pause Agent…');
        await screen.findByText('Wren');
        press(input, 'Enter');
        fireEvent.click(await screen.findByTestId('command-palette-confirm-action'));
        await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
        const [title] = mocks.toastError.mock.lastCall ?? [];
        expect(title).toBe(
            'The server did not answer. Check whether your change is there before you try again.',
        );
    });

    it('explains a Task without an Agent in words the page already uses', async () => {
        mocks.list.mockResolvedValue(
            found([
                {
                    kind: 'task',
                    id: 't1',
                    name: 'Write the release note',
                    detail: 'T-12',
                    status: 'todo',
                    canChange: true,
                },
            ]),
        );
        mocks.runTask.mockResolvedValue({ ok: false, code: 'RUN_NO_AGENT', message: 'No agent' });
        const input = await choose('run task', 'Run Task…');
        await screen.findByText('Write the release note');
        press(input, 'Enter');
        fireEvent.click(await screen.findByTestId('command-palette-confirm-action'));
        await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
        const [, options] = mocks.toastError.mock.lastCall ?? [];
        expect(options.description).toMatch(/Agent/);
        expect(options.description).not.toBe('No agent');
    });

    it('goes one step back on Escape, and keeps the typed words', async () => {
        const input = await choose('pause agent', 'Pause Agent…');
        await screen.findByText('Wren');
        fireEvent.change(input, { target: { value: 'wre' } });
        press(input, 'Enter');
        const question = await screen.findByTestId('command-palette-confirm');

        press(question, 'Escape');
        const targets = await screen.findByTestId('command-palette-target-input');
        expect(targets).toHaveValue('wre');
        expect(mocks.pauseAgent).not.toHaveBeenCalled();

        press(targets, 'Escape');
        expect(await screen.findByTestId('command-palette-input')).toHaveValue('pause agent');
    });

    it('does not take a held Enter for a yes', async () => {
        const input = await choose('pause agent', 'Pause Agent…');
        await screen.findByText('Wren');
        press(input, 'Enter');
        const yes = await screen.findByTestId('command-palette-confirm-action');
        const wasLeftAlone = fireEvent.keyDown(yes, { key: 'Enter', repeat: true });
        expect(wasLeftAlone).toBe(false);
        expect(fireEvent.keyDown(yes, { key: 'Enter' })).toBe(true);
    });

    it('offers to try again when the targets cannot be read', async () => {
        mocks.list.mockResolvedValueOnce({ ok: false, message: null });
        await choose('pause agent', 'Pause Agent…');
        expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        });
        expect(await screen.findByText('Wren')).toBeInTheDocument();
    });
});
