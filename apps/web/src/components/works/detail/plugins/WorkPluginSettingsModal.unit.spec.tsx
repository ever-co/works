import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { WorkPlugin } from '@/lib/api/plugins';

const { update } = vi.hoisted(() => ({ update: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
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

const OVERRIDDEN = { ...PLUGIN, workSettings: { maxTurns: 5 } } as unknown as WorkPlugin;

const texts = localeMessages('de').dashboard.workPlugins;
const { noAnswer } = localeMessages('de').api.errors;

function dialog(open: boolean, plugin = PLUGIN, onOpenChange = vi.fn()) {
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

describe('taking back the settings of a Work', () => {
    beforeEach(() => {
        update.mockReset();
    });

    async function reset(onOpenChange = vi.fn()) {
        render(dialog(true, OVERRIDDEN, onOpenChange));
        await userEvent.click(await screen.findByRole('button', { name: texts.resetToDefaults }));
        await confirmReset();
        return onOpenChange;
    }

    const confirmReset = () =>
        userEvent.click(screen.getByRole('button', { name: texts.resetToDefaults }));

    it('says that the plugin could not be loaded', async () => {
        update.mockResolvedValue({ success: false, error: 'x', code: 'PLUGIN_LOAD_FAILED' });

        const onOpenChange = await reset();

        expect((await screen.findByRole('alert')).textContent).toBe(texts.resetCouldNotLoad);
        expect(onOpenChange).not.toHaveBeenCalled();
    });

    it('asks to try again after any other failure, without the text of the server', async () => {
        update.mockResolvedValueOnce({ success: false, error: 'db-7.internal refused' });
        update.mockResolvedValueOnce({ success: true });

        const onOpenChange = await reset();
        expect((await screen.findByRole('alert')).textContent).toBe(texts.resetError);

        await confirmReset();
        await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('asks to try again when no answer came', async () => {
        update.mockRejectedValue(new Error('fetch failed'));

        await reset();

        expect((await screen.findByRole('alert')).textContent).toBe(noAnswer);
    });

    it('does not show an old refusal when the settings are opened again', async () => {
        update.mockResolvedValue({ success: false, error: 'x' });
        const { rerender } = render(dialog(true, OVERRIDDEN));
        await userEvent.click(await screen.findByRole('button', { name: texts.resetToDefaults }));
        await confirmReset();
        await screen.findByRole('alert');

        await userEvent.keyboard('{Escape}');
        rerender(dialog(false, OVERRIDDEN));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        rerender(dialog(true, OVERRIDDEN));

        await screen.findByRole('dialog');
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
