import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { AgentMemoryPanel } from './AgentMemoryPanel';

const german = localeMessages('de');
const texts = german.dashboard.memoryPage.agentMemory;

const READY = { available: true, activeProvider: { id: 'p1', name: 'Memory Box' } };

function answerWith(answers: Record<string, [status: number, body: object]>) {
    const asked = vi.fn(async (address: string) => {
        const path = address.replace('/api/agent-memory/', '').split('?')[0];
        const [status, body] = answers[path];
        return new Response(JSON.stringify(body), { status });
    });
    vi.stubGlobal('fetch', asked);
    return asked;
}

function answerAvailability(status: number, body: object) {
    return answerWith({ 'check-availability': [status, body] });
}

async function shownText(testId = 'agent-memory-unavailable', workId?: string) {
    render(
        <NextIntlClientProvider locale="de" messages={german}>
            <AgentMemoryPanel workId={workId} />
        </NextIntlClientProvider>,
    );
    const line = await screen.findByTestId(testId);
    return line.textContent;
}

describe('AgentMemoryPanel without a provider', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('says in the page language what is missing and where to enable it', async () => {
        answerAvailability(200, {
            available: false,
            message: 'No agent-memory provider is enabled. Install + enable a plugin.',
        });
        const hint = texts.unavailableHint.replace('{plugins}', 'Plugins');
        expect(await shownText()).toBe(`${texts.unavailable} ${hint}`);
    });

    it('asks for no sessions while the plugin is on and not set up', async () => {
        const asked = answerAvailability(200, { available: true, activeProvider: null });
        const line = await shownText('agent-memory-not-set-up');
        expect(line).toBe(texts.notSetUp.replace('{plugins}', 'Plugins'));
        expect(asked).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('agent-memory-empty')).toBeNull();
    });
});

describe('AgentMemoryPanel when the list does not come', () => {
    const failed = german.common.ui.listLoadFailed;

    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('shows a failed check as an error, not as a missing plugin', async () => {
        answerAvailability(500, {});
        expect(await shownText('agent-memory-error')).toBe(failed);
        expect(screen.queryByTestId('agent-memory-unavailable')).toBeNull();
    });

    it('shows a failed list as an error, not as an empty list', async () => {
        answerWith({ 'check-availability': [200, READY], sessions: [400, {}] });
        expect(await shownText('agent-memory-error')).toBe(failed);
        expect(screen.queryByTestId('agent-memory-empty')).toBeNull();
    });

    it('shows a provider that could not be read as an error, not as one to set up', async () => {
        const unreadable = { available: true, activeProvider: null, providerUnknown: true };
        answerWith({ 'check-availability': [200, unreadable], sessions: [500, {}] });
        expect(await shownText('agent-memory-error')).toBe(failed);
        expect(screen.queryByTestId('agent-memory-not-set-up')).toBeNull();
    });

    it('says that a provider has no list of sessions', async () => {
        const noList = { message: 'does not support listSessions', operation: 'listSessions' };
        answerWith({ 'check-availability': [200, READY], sessions: [404, noList] });
        const line = await shownText('agent-memory-no-list');
        expect(line).toBe(texts.cannotList.replace('{provider}', 'Memory Box'));
    });

    it('asks both questions for the Work it stands in', async () => {
        const asked = answerWith({
            'check-availability': [200, READY],
            sessions: [200, { sessions: [] }],
        });
        expect(await shownText('agent-memory-empty', 'w1')).toBe(texts.empty);
        const addresses = asked.mock.calls.map(([address]) => address);
        expect(addresses).toEqual([
            '/api/agent-memory/check-availability?workId=w1',
            '/api/agent-memory/sessions?workId=w1&limit=20',
        ]);
    });
});
