import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { WorkPlugin } from '@/lib/api/plugins';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/plugins', () => ({ updateWorkPluginSettings: vi.fn() }));

import { WorkPluginSettingsModal } from './WorkPluginSettingsModal';

const PLUGIN = {
    pluginId: 'research-plugin',
    name: 'Research Plugin',
    version: '1.0.0',
    settingsSchema: {
        type: 'object',
        properties: { maxTurns: { type: 'integer', title: 'Max turns', minimum: 1 } },
    },
} as unknown as WorkPlugin;

function dialog(open: boolean) {
    return (
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <WorkPluginSettingsModal
                open={open}
                onOpenChange={vi.fn()}
                workId="work-1"
                plugin={PLUGIN}
            />
        </NextIntlClientProvider>
    );
}

describe('WorkPluginSettingsModal', () => {
    it('still shows an unreadable number after closing and opening', async () => {
        const { rerender } = render(dialog(true));
        await userEvent.type(await screen.findByRole('textbox'), '1,5');

        rerender(dialog(false));
        await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
        rerender(dialog(true));

        expect(await screen.findByRole('textbox')).toHaveDisplayValue('1,5');
    });
});
