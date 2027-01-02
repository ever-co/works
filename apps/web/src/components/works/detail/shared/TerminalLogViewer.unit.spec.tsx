import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { TerminalLogViewer } from './TerminalLogViewer';

describe('TerminalLogViewer', () => {
    it.each([
        ['en', '850ms'],
        ['de', '850 ms'],
        ['ru', '850 мс'],
    ])('writes how long a step took the way %s does', (locale, duration) => {
        const { container } = render(
            <NextIntlClientProvider locale={locale} messages={{}} timeZone="UTC">
                <TerminalLogViewer
                    logs={[
                        {
                            timestamp: '2026-12-01T09:00:00.000Z',
                            event: 'step_completed',
                            source: 'pipeline',
                            level: 'info',
                            message: 'Collected 12 items',
                            durationMs: 850,
                        },
                    ]}
                />
            </NextIntlClientProvider>,
        );
        expect(container).toHaveTextContent(duration);
    });
});
