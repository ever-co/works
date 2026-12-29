import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('next-intl', () => ({
    useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({
        href,
        children,
        ...rest
    }: {
        href: string;
        children: React.ReactNode;
    } & Record<string, unknown>) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}));

const enablePlugin = vi.fn();
const checkPluginConnection = vi.fn();
vi.mock('@/app/actions/plugins', () => ({
    enablePlugin: (...args: unknown[]) => enablePlugin(...args),
    checkPluginConnection: (...args: unknown[]) => checkPluginConnection(...args),
}));

// `OnboardingPluginStep` pulls in the whole plugin-settings stack
// (server actions, hooks). The step under test only has to RENDER it in
// place — the settings round-trip has its own coverage — so stub it with
// a marker element.
vi.mock('../OnboardingPluginStep', () => ({
    OnboardingPluginStep: ({
        plugin,
        onSaved,
    }: {
        plugin: { pluginId: string };
        onSaved?: () => void;
    }) => (
        <div data-testid="stub-plugin-settings">
            settings:{plugin.pluginId}
            <button onClick={onSaved}>Save</button>
        </div>
    ),
}));

// The Discord card has a spec of its own.
vi.mock('./DiscordChannelCard', () => ({
    DiscordChannelCard: ({ plugin }: { plugin?: { pluginId: string } | null }) => (
        <div data-testid="stub-discord-card">discord:{plugin?.pluginId ?? 'none'}</div>
    ),
}));

import { CommunicationStep, SLACK_CONNECTOR_PLUGIN_ID } from './CommunicationStep';
import type { UserPlugin } from '@/lib/api/plugins';

function slackPlugin(overrides: Partial<UserPlugin> = {}): UserPlugin {
    return {
        pluginId: SLACK_CONNECTOR_PLUGIN_ID,
        name: 'Slack Connector',
        category: 'connector',
        capabilities: ['connector', 'connector-slack'],
        installed: true,
        enabled: false,
        ...overrides,
    } as unknown as UserPlugin;
}

describe('CommunicationStep', () => {
    beforeEach(() => {
        enablePlugin.mockReset();
        enablePlugin.mockResolvedValue({ success: true });
        checkPluginConnection.mockReset();
        checkPluginConnection.mockResolvedValue({ isConnected: false, code: 'token_missing' });
    });

    describe('what the switched on card says', () => {
        const TEXTS = 'onboarding.communicationStep.slack';
        const openCard = async () => {
            render(<CommunicationStep slackPlugin={slackPlugin({ enabled: true })} />);
            await userEvent.click(screen.getByTestId('onboarding-communication-connect-slack'));
        };
        const state = () => screen.getByTestId('onboarding-communication-slack-enabled');

        it('asks for a token, and says "connected" only once Slack has taken one', async () => {
            await openCard();
            await waitFor(() => expect(state()).toHaveTextContent(`${TEXTS}.tokenMissing`));
            expect(screen.queryByText(`${TEXTS}.connectedTo`)).toBeNull();

            const details = { team: 'Garden' };
            checkPluginConnection.mockResolvedValue({ isConnected: true, details });
            await userEvent.click(screen.getByRole('button', { name: 'Save' }));

            await waitFor(() => expect(state()).toHaveTextContent(`${TEXTS}.connectedTo`));
            expect(checkPluginConnection).toHaveBeenCalledTimes(2);
        });

        it.each([
            [
                'Slack refused the token',
                { isConnected: false, code: 'token_refused' },
                'tokenRefused',
            ],
            ['Slack did not answer', { isConnected: false, code: 'not_checked' }, 'notChecked'],
            ['the check did not get through', { isConnected: false }, 'notChecked'],
            ['the connector cannot check', { isConnected: true }, 'notChecked'],
        ])('says it when %s', async (_case, check, text) => {
            checkPluginConnection.mockResolvedValue(check);
            await openCard();
            await waitFor(() => expect(state()).toHaveTextContent(`${TEXTS}.${text}`));
        });

        it('checks nothing while Slack is off', async () => {
            render(<CommunicationStep slackPlugin={slackPlugin()} />);
            await userEvent.click(screen.getByTestId('onboarding-communication-connect-slack'));
            expect(checkPluginConnection).not.toHaveBeenCalled();
        });
    });

    it('falls back to the Settings link when the connector is not installed', () => {
        render(<CommunicationStep />);
        const action = screen.getByTestId('onboarding-communication-connect-slack');
        // A link OUT — the pre-existing degraded path, kept for images
        // that ship without the connector.
        expect(action.tagName).toBe('A');
        expect(action).toHaveAttribute('href', `/plugins/${SLACK_CONNECTOR_PLUGIN_ID}`);
        expect(screen.queryByTestId('onboarding-communication-slack-panel')).toBeNull();
    });

    it('connects IN PLACE (no navigation) when the connector is installed', async () => {
        render(<CommunicationStep slackPlugin={slackPlugin()} />);

        const action = screen.getByTestId('onboarding-communication-connect-slack');
        // A button, not an anchor — the user never leaves the wizard.
        expect(action.tagName).toBe('BUTTON');
        expect(action).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByTestId('onboarding-communication-slack-panel')).toBeNull();

        await userEvent.click(action);

        const panel = screen.getByTestId('onboarding-communication-slack-panel');
        expect(panel).toBeInTheDocument();
        // The connector's own settings panel renders inline.
        expect(screen.getByTestId('stub-plugin-settings')).toHaveTextContent(
            `settings:${SLACK_CONNECTOR_PLUGIN_ID}`,
        );
        expect(screen.getByTestId('onboarding-communication-connect-slack')).toHaveAttribute(
            'aria-expanded',
            'true',
        );
    });

    it('collapses the panel again on a second click', async () => {
        render(<CommunicationStep slackPlugin={slackPlugin()} />);
        const action = screen.getByTestId('onboarding-communication-connect-slack');
        await userEvent.click(action);
        expect(screen.getByTestId('onboarding-communication-slack-panel')).toBeInTheDocument();
        await userEvent.click(screen.getByTestId('onboarding-communication-connect-slack'));
        expect(screen.queryByTestId('onboarding-communication-slack-panel')).toBeNull();
    });

    it('enables the connector through the existing enablePlugin flow', async () => {
        const onConnected = vi.fn();
        render(<CommunicationStep slackPlugin={slackPlugin()} onConnected={onConnected} />);

        await userEvent.click(screen.getByTestId('onboarding-communication-connect-slack'));
        await userEvent.click(screen.getByTestId('onboarding-communication-slack-enable'));

        expect(enablePlugin).toHaveBeenCalledWith(SLACK_CONNECTOR_PLUGIN_ID);
        await waitFor(() => {
            expect(
                screen.getByTestId('onboarding-communication-slack-enabled'),
            ).toBeInTheDocument();
        });
        expect(onConnected).toHaveBeenCalledWith(SLACK_CONNECTOR_PLUGIN_ID);
        expect(screen.queryByTestId('onboarding-communication-slack-enable')).toBeNull();
    });

    it('keeps the Enable action available when the server rejects the enable', async () => {
        enablePlugin.mockResolvedValue({ success: false, error: 'nope' });
        const onConnected = vi.fn();
        render(<CommunicationStep slackPlugin={slackPlugin()} onConnected={onConnected} />);

        await userEvent.click(screen.getByTestId('onboarding-communication-connect-slack'));
        await userEvent.click(screen.getByTestId('onboarding-communication-slack-enable'));

        await waitFor(() => expect(enablePlugin).toHaveBeenCalledTimes(1));
        expect(onConnected).not.toHaveBeenCalled();
        expect(screen.getByTestId('onboarding-communication-slack-enable')).toBeInTheDocument();
        expect(screen.queryByTestId('onboarding-communication-slack-enabled')).toBeNull();
    });

    it('shows the connected state up-front for an already-enabled connector', async () => {
        render(<CommunicationStep slackPlugin={slackPlugin({ enabled: true })} />);
        await userEvent.click(screen.getByTestId('onboarding-communication-connect-slack'));
        expect(screen.getByTestId('onboarding-communication-slack-enabled')).toBeInTheDocument();
        expect(screen.queryByTestId('onboarding-communication-slack-enable')).toBeNull();
    });

    it('hands the Discord card the channel plugin of this installation', () => {
        const discordPlugin = { pluginId: 'discord-channel' } as unknown as UserPlugin;
        render(<CommunicationStep discordPlugin={discordPlugin} />);
        expect(screen.getByTestId('stub-discord-card')).toHaveTextContent(
            'discord:discord-channel',
        );
    });

    it('keeps the advanced-settings escape hatch', async () => {
        render(<CommunicationStep slackPlugin={slackPlugin()} />);

        await userEvent.click(screen.getByTestId('onboarding-communication-connect-slack'));
        expect(screen.getByTestId('onboarding-communication-slack-settings-link')).toHaveAttribute(
            'href',
            `/plugins/${SLACK_CONNECTOR_PLUGIN_ID}`,
        );
    });
});
