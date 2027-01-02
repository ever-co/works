import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useActivityTimeText } from './conversations/ConversationListPanel';

const NOW = new Date('2026-08-12T12:00:00.000Z');

function LastMessage({ at }: { at: string }) {
    const activityTimeText = useActivityTimeText();
    return <p data-testid="text">{activityTimeText(at, NOW)}</p>;
}

describe('when a conversation last moved', () => {
    it.each([
        ['today', '2026-08-12T12:00:00.000Z', /^\d{2}:\d{2}$/],
        ['this week', '2026-08-10T12:00:00.000Z', /^Mo$/],
        ['before that', '2026-08-01T12:00:00.000Z', /^1\. Aug\.$/],
    ])('reads in German: %s', (_when, at, shown) => {
        render(
            <NextIntlClientProvider locale="de" messages={{}}>
                <LastMessage at={at} />
            </NextIntlClientProvider>,
        );
        expect(screen.getByTestId('text').textContent).toMatch(shown);
    });
});
