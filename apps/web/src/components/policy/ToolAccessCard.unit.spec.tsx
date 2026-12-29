import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ScopeToolAccessPayload, ToolGrantSource } from '@ever-works/contracts';
import type { AgentAccessLevelRow } from '@/components/agents/agent-access-levels.shared';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ToolAccessResult, ToolAccessView } from '@/lib/tool-access';

const getToolAccess = vi.fn();
const changeToolAccess = vi.fn();
const clearToolAccess = vi.fn();
const setToolAccessLevel = vi.fn();
const toastError = vi.hoisted(() => vi.fn());

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.mock('@/app/actions/tool-access', () => ({
    getToolAccessAction: (...args: unknown[]) => getToolAccess(...args),
    changeToolAccessAction: (...args: unknown[]) => changeToolAccess(...args),
    clearToolAccessAction: (...args: unknown[]) => clearToolAccess(...args),
    setToolAccessLevelAction: (...args: unknown[]) => setToolAccessLevel(...args),
}));

import { ToolAccessCard } from './ToolAccessCard';

const WORK = { scopeType: 'work', scopeId: 'work-1' } as const;

function tool(name: string, blockedBy?: ToolGrantSource) {
    return {
        name,
        description: `What ${name} does.`,
        source: 'facade' as const,
        decision: {
            allowed: blockedBy === undefined,
            toolName: name,
            source: blockedBy ?? ('default' as const),
        },
    };
}

/** The Organization blocks `sendEmail`; the Work itself blocks what is passed in. */
function viewWith(deny: string[]): ToolAccessView {
    const searchWebBlockedBy = deny.includes('searchWeb') ? 'work' : undefined;
    const access: ScopeToolAccessPayload = {
        ...WORK,
        tools: [tool('searchWeb', searchWebBlockedBy), tool('sendEmail', 'organization')],
        grants: {
            matrix: { allow: ['*'], deny: ['sendEmail', ...deny] },
            source: 'organization',
            chain: [
                { scope: 'default', id: null, allow: ['*'], deny: [], rejected: [] },
                { scope: 'organization', id: 'o1', allow: [], deny: ['sendEmail'], rejected: [] },
                { scope: 'work', id: 'work-1', allow: [], deny, rejected: [] },
            ],
        },
        grantRow: deny.length === 0 ? null : { id: 'g1', allow: null, deny, note: null },
    };
    return { access, levels: [] };
}

const READ_ONLY_GITHUB: AgentAccessLevelRow = {
    providerId: 'github',
    providerName: 'GitHub',
    presets: ['read', 'write'],
    state: {
        providerId: 'github',
        ...WORK,
        presets: ['read', 'write'],
        requested: 'read',
        effective: 'read',
        clampedBy: null,
        blockedByExistingDeny: ['commitToRepo'],
    },
};

async function showCard(deny: string[], levels: AgentAccessLevelRow[] = []) {
    await showView({ ...viewWith(deny), levels });
}

async function showView(view: ToolAccessView) {
    getToolAccess.mockResolvedValue({ success: true, view });
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <ToolAccessCard
                {...WORK}
                title="Tool access"
                subtitle="For every Agent of this Work."
                testIdPrefix="tools"
            />
        </NextIntlClientProvider>,
    );
    fireEvent.click(await screen.findByTestId('tools-group-facade'));
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('ToolAccessCard', () => {
    it('locks what the Organization blocks and says so', async () => {
        await showCard([]);

        expect(screen.getByTestId('tools-tool-sendEmail')).toBeDisabled();
        expect(screen.getByText('Blocked by the Organization')).toBeInTheDocument();
        expect(screen.getByTestId('tools-summary')).toHaveTextContent('Blocked tools: 1 of 2');
    });

    it('blocks a tool for the whole Work and shows the stored answer', async () => {
        await showCard([]);
        changeToolAccess.mockResolvedValue({ success: true, view: viewWith(['searchWeb']) });

        const allowSearch = screen.getByRole('switch', { name: 'Allow searchWeb' });
        fireEvent.click(allowSearch);

        await screen.findByText('Blocked here');
        expect(changeToolAccess).toHaveBeenCalledWith(WORK, {
            kind: 'tool',
            name: 'searchWeb',
            allowed: false,
        });
        expect(allowSearch).not.toBeChecked();
    });

    it('leaves the switch where it was when the change is not saved', async () => {
        await showCard([]);
        changeToolAccess.mockResolvedValue({ success: false, reason: 'failed' });

        fireEvent.click(screen.getByTestId('tools-tool-searchWeb'));

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith('The change was not saved. Try again.'),
        );
        expect(screen.getByTestId('tools-tool-searchWeb')).toBeChecked();
    });

    it('counts the whole group while a search shows only a part of it', async () => {
        await showCard([]);

        fireEvent.click(screen.getByTestId('tools-blocked-only'));

        expect(screen.queryByTestId('tools-tool-searchWeb')).not.toBeInTheDocument();
        expect(screen.getByTestId('tools-group-facade')).toHaveTextContent('Blocked: 1 of 2');
    });

    it('adds a rule for the tools of an MCP server and keeps a wrong name in the field', async () => {
        await showCard([]);
        const field = screen.getByTestId('tools-rule');

        fireEvent.change(field, { target: { value: 'two words' } });
        fireEvent.click(screen.getByTestId('tools-add-rule'));
        expect(changeToolAccess).not.toHaveBeenCalled();
        expect(field).toHaveValue('two words');

        changeToolAccess.mockResolvedValue({ success: true, view: viewWith(['mcp__crm__*']) });
        fireEvent.change(field, { target: { value: 'mcp__crm__*' } });
        fireEvent.click(screen.getByTestId('tools-add-rule'));

        await screen.findByTestId('tools-remove-rule-mcp__crm__*');
        expect(field).toHaveValue('');
        // On an Arabic page the star would otherwise move to the front of the name.
        expect(screen.getByText('mcp__crm__*')).toHaveAttribute('dir', 'ltr');
    });

    it('never says that no tool is blocked while a rule of the Organization blocks some', async () => {
        const view = viewWith([]);
        const { access } = view;
        const [, organization] = access.grants.chain;
        organization.deny = ['mcp__crm__*'];
        access.grants.matrix.deny = ['mcp__crm__*'];
        access.tools = [tool('searchWeb')];
        await showView(view);

        expect(screen.getByTestId('tools-summary')).toHaveTextContent('Blocked tools: 0 of 1');
        const rulesAbove = screen.getByTestId('tools-rules-above');
        expect(rulesAbove).toHaveTextContent('mcp__crm__*');
        expect(rulesAbove).toHaveTextContent('Blocked by the Organization');
        expect(screen.queryByTestId('tools-remove-rule-mcp__crm__*')).not.toBeInTheDocument();
    });

    it('asks before it removes every rule of the Work', async () => {
        await showCard(['searchWeb']);
        clearToolAccess.mockResolvedValue({ success: true, view: viewWith([]) });

        fireEvent.click(screen.getByTestId('tools-clear'));
        expect(clearToolAccess).not.toHaveBeenCalled();
        fireEvent.click(screen.getByTestId('tools-clear-confirm'));

        await waitFor(() => expect(screen.queryByTestId('tools-clear')).not.toBeInTheDocument());
        expect(clearToolAccess).toHaveBeenCalledWith(WORK);
    });

    it('keeps the question open when the rules could not be removed', async () => {
        await showCard(['searchWeb']);
        clearToolAccess.mockResolvedValue({ success: false, reason: 'failed' });

        fireEvent.click(screen.getByTestId('tools-clear'));
        fireEvent.click(screen.getByTestId('tools-clear-confirm'));

        await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
        expect(screen.getByTestId('tools-clear-confirm')).toBeEnabled();
    });

    it('chooses an access level for the whole Work and says when a rule holds it back', async () => {
        await showCard([], [READ_ONLY_GITHUB]);
        setToolAccessLevel.mockResolvedValue({ success: false, reason: 'reapproval' });

        expect(screen.getByText(/a rule you added here/)).toHaveTextContent('commitToRepo');
        fireEvent.click(screen.getByRole('radio', { name: 'Read and write' }));

        expect(await screen.findByText('Reconnect it in Plugins')).toBeInTheDocument();
        expect(setToolAccessLevel).toHaveBeenCalledWith(WORK, 'github', 'write');
        expect(screen.getByRole('radio', { name: 'Read only' })).toBeChecked();
    });

    it('locks the access levels while another change is being saved', async () => {
        await showCard([], [READ_ONLY_GITHUB]);
        const saving = Promise.withResolvers<ToolAccessResult>();
        changeToolAccess.mockReturnValue(saving.promise);
        const readAndWrite = screen.getByRole('radio', { name: 'Read and write' });

        fireEvent.click(screen.getByTestId('tools-tool-searchWeb'));
        expect(readAndWrite).toBeDisabled();

        saving.resolve({ success: true, view: viewWith(['searchWeb']) });
        await screen.findByText('Blocked here');
    });

    it('offers another try when the tools could not be loaded', async () => {
        getToolAccess.mockResolvedValueOnce({ success: false, reason: 'failed' });
        getToolAccess.mockResolvedValue({ success: true, view: viewWith([]) });
        render(
            <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
                <ToolAccessCard {...WORK} title="Tool access" subtitle="" testIdPrefix="tools" />
            </NextIntlClientProvider>,
        );

        fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

        expect(await screen.findByTestId('tools-group-facade')).toBeInTheDocument();
    });
});
