import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { AgentMemoryPanel } from './AgentMemoryPanel';

const german = localeMessages('de');
const texts = german.dashboard.memoryPage.agentMemory;

function answerAvailability(status: number, body: object) {
    const answer = new Response(JSON.stringify(body), { status });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer));
}

async function shownText() {
    render(
        <NextIntlClientProvider locale="de" messages={german}>
            <AgentMemoryPanel />
        </NextIntlClientProvider>,
    );
    const line = await screen.findByTestId('agent-memory-unavailable');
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

    it('does not send anyone to the plugins when the check itself failed', async () => {
        answerAvailability(500, {});
        expect(await shownText()).toBe(texts.unavailable);
    });
});
