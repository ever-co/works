import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { WorkPlugin } from '@/lib/api/plugins';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock('@/app/actions/plugins', () => ({ updateWorkPluginSettings: update }));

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

function dialog(open: boolean, plugin: WorkPlugin = PLUGIN, onOpenChange = vi.fn()) {
    return (
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <WorkPluginSettingsModal
                open={open}
                onOpenChange={onOpenChange}
                workId="work-1"
                plugin={plugin}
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

describe('Reset in WorkPluginSettingsModal', () => {
    const texts = localeMessages('de').dashboard;
    const changed = { ...PLUGIN, workSettings: { maxTurns: 5 } } as WorkPlugin;
    const resetButton = { name: texts.workPlugins.resetToDefaults };

    beforeEach(() => {
        update.mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    /** The button that asks for a confirmation, then the one that confirms. */
    async function reset() {
        await userEvent.click(await screen.findByRole('button', resetButton));
        await userEvent.click(await screen.findByRole('button', resetButton));
    }

    it.each([
        ['PLUGIN_LOAD_FAILED', texts.plugins.notSavedCouldNotLoad],
        [undefined, texts.plugins.saveError],
    ])('says that nothing was reset (code: %s)', async (code, text) => {
        update.mockResolvedValue({ success: false, error: 'Invalid plugin settings', code });
        const onOpenChange = vi.fn();
        render(dialog(true, changed, onOpenChange));
        await reset();

        expect(await screen.findByRole('alert')).toHaveTextContent(text);
        expect(onOpenChange).not.toHaveBeenCalled();
    });

    it('says so too when no answer arrives, and takes it back on the next try', async () => {
        update.mockRejectedValueOnce(new Error('fetch failed'));
        update.mockResolvedValueOnce({ success: true });
        const onOpenChange = vi.fn();
        render(dialog(true, changed, onOpenChange));
        await reset();
        expect(await screen.findByRole('alert')).toHaveTextContent(texts.plugins.saveError);

        await userEvent.click(screen.getByRole('button', resetButton));
        await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
