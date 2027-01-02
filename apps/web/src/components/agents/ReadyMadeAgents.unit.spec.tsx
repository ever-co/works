import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { AgentTemplateSummary } from '@/lib/api/agents';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ReadyMadeAgents } from './ReadyMadeAgents';

const createReadyMadeAgentAction = vi.fn();
const push = vi.fn();
const refresh = vi.fn();

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ push, refresh }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/agent-templates', () => ({
    createReadyMadeAgentAction: (...args: unknown[]) => createReadyMadeAgentAction(...args),
}));

function templateOf(slug: string, name: string): AgentTemplateSummary {
    return {
        slug,
        name,
        title: `${name} in the words of the API`,
        category: 'marketing',
        description: `What ${name} does`,
        capabilities: '',
        suggestedSkills: [],
        suggestedPipeline: null,
        suggestedRoles: [],
    };
}

const MARKETER = templateOf('content-marketer', 'Content Marketer');
const NEWCOMER = templateOf('a-newer-one', 'Newcomer');

function show(templates: AgentTemplateSummary[] | null, locale = 'en') {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <ReadyMadeAgents templates={templates} />
        </NextIntlClientProvider>,
    );
}

describe('ReadyMadeAgents', () => {
    beforeEach(() => {
        createReadyMadeAgentAction
            .mockReset()
            .mockResolvedValue({ success: true, agentId: 'new-1' });
        push.mockReset();
        refresh.mockReset();
    });

    it('creates the Agent in one click and opens its page', async () => {
        show([MARKETER]);

        await userEvent.click(screen.getByTestId('ready-made-create-content-marketer'));

        await waitFor(() => expect(push).toHaveBeenCalledWith('/agents/new-1'));
        expect(createReadyMadeAgentAction).toHaveBeenCalledTimes(1);
        expect(createReadyMadeAgentAction).toHaveBeenCalledWith('content-marketer');
    });

    it('says that the name is taken on the card itself, and stays usable', async () => {
        createReadyMadeAgentAction.mockResolvedValue({ success: false, reason: 'nameTaken' });
        show([MARKETER, NEWCOMER]);

        await userEvent.click(screen.getByTestId('ready-made-create-content-marketer'));

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Content Marketer');
        expect(alert).toHaveTextContent('it is archived or in another workspace');
        expect(within(alert).getByRole('link')).toHaveAttribute('href', '/agents');
        expect(push).not.toHaveBeenCalled();
        await waitFor(() =>
            expect(screen.getByTestId('ready-made-create-a-newer-one')).toBeEnabled(),
        );
    });

    it('says that nothing was created, or leads to the Agent that is still there', async () => {
        createReadyMadeAgentAction.mockResolvedValueOnce({ success: false, reason: 'setupFailed' });
        createReadyMadeAgentAction.mockResolvedValueOnce({
            success: false,
            reason: 'setupLeft',
            agentId: 'half-1',
        });
        show([MARKETER]);
        const create = screen.getByTestId('ready-made-create-content-marketer');

        await userEvent.click(create);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Nothing was created. Try again.');
        expect(within(alert).queryByRole('link')).toBeNull();

        await waitFor(() => expect(create).toBeEnabled());
        await userEvent.click(create);
        expect(await screen.findByRole('link', { name: 'Open Content Marketer' })).toHaveAttribute(
            'href',
            '/agents/half-1/settings',
        );
    });

    it('asks to look first when no answer arrived, because the Agent may exist by now', async () => {
        createReadyMadeAgentAction.mockRejectedValue(new Error('Failed to fetch'));
        show([MARKETER]);

        await userEvent.click(screen.getByTestId('ready-made-create-content-marketer'));

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Check whether your change is there');
        expect(push).not.toHaveBeenCalled();
    });

    it('describes a known Agent in the language of the page, and a newer one as the API does', () => {
        show([MARKETER, NEWCOMER], 'de');

        expect(screen.queryByText(MARKETER.description)).toBeNull();
        expect(screen.getByText(NEWCOMER.description)).toBeInTheDocument();
    });

    it('offers another try when the list could not be read', async () => {
        show(null);

        await userEvent.click(within(screen.getByRole('alert')).getByRole('button'));

        expect(refresh).toHaveBeenCalled();
    });

    it('says so when there is none', () => {
        show([]);

        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.getByText('There are no ready-made Agents here yet.')).toBeInTheDocument();
    });
});
