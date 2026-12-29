import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';

const navigation = vi.hoisted(() => ({ pathname: '/settings/api-keys' }));
const actions = vi.hoisted(() => ({ createApiKey: vi.fn(), revokeApiKey: vi.fn() }));

vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }));
vi.mock('@/i18n/navigation', () => ({
    Link: 'a',
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/api-keys', () => actions);
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('@/components/ui/show-datetime', () => ({
    SHORT_DATE: {},
    useDateTimeText: () => () => '',
}));

import { ApiKeysSettings } from './ApiKeysSettings';

const SERVER_URL = 'https://mcp.example.com/mcp';
const NEW_KEY = 'ew_live_0123456789abcdef';
const TITLE = 'Connect your AI assistant';
const CONFIG = 'Configuration for your assistant';

const writeText = vi.fn();

function renderSettings(mcpServerUrl?: string | null) {
    return render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <ApiKeysSettings initialKeys={[]} mcpServerUrl={mcpServerUrl} />
        </NextIntlClientProvider>,
    );
}

function serverIn(config: string | null) {
    return JSON.parse(config ?? '').mcpServers['ever-works'];
}

beforeEach(() => {
    navigation.pathname = '/settings/api-keys';
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    actions.createApiKey.mockReset().mockResolvedValue({
        success: true,
        data: {
            id: 'k-1',
            name: 'Desktop assistant',
            key: NEW_KEY,
            prefix: 'ew_live_0123',
            expiresAt: null,
            createdAt: '2026-12-28T10:00:00.000Z',
        },
    });
});

afterEach(cleanup);

describe('Connect your AI assistant', () => {
    it('says nothing about assistants when the installation named no server', () => {
        renderSettings(null);
        expect(screen.queryByText(TITLE)).toBeNull();
        expect(document.body.textContent).not.toContain('mcp.ever.works');
    });

    it('offers a configuration for the personal workspace, with a placeholder for the key', async () => {
        renderSettings(SERVER_URL);
        const shown = screen.getByRole('region', { name: CONFIG }).textContent;
        expect(serverIn(shown)).toEqual({
            type: 'http',
            url: SERVER_URL,
            headers: { 'x-ever-works-jwt': 'YOUR_API_KEY' },
        });

        fireEvent.click(screen.getByRole('button', { name: 'Copy configuration' }));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(shown));
        expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
    });

    it('adds the organization of the page to the configuration', () => {
        navigation.pathname = '/org/acme/settings/api-keys';
        renderSettings(SERVER_URL);
        const shown = screen.getByRole('region', { name: CONFIG }).textContent;
        expect(serverIn(shown).headers['x-ever-works-scope']).toBe('acme');
    });

    it('fills a new key in while its dialog is open and forgets it afterwards', async () => {
        renderSettings(SERVER_URL);
        fireEvent.click(screen.getByRole('button', { name: 'Create API Key' }));
        const dialog = await screen.findByRole('dialog');
        fireEvent.change(within(dialog).getByPlaceholderText('e.g. My Integration'), {
            target: { value: 'Desktop assistant' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

        const filledIn = await within(dialog).findByRole('region', { name: CONFIG });
        expect(serverIn(filledIn.textContent).headers['x-ever-works-jwt']).toBe(NEW_KEY);

        fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
        await waitFor(() => expect(document.body.textContent).not.toContain(NEW_KEY));
    });

    it('tells a person to copy by hand when the browser refuses', async () => {
        writeText.mockRejectedValue(new Error('denied'));
        renderSettings(SERVER_URL);
        fireEvent.click(screen.getByRole('button', { name: 'Copy configuration' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Could not copy');
    });
});
