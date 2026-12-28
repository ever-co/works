import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import en from '../../../messages/en.json';
import type { Skill } from '@/lib/api/skills';

const { updateSkillFromCatalogAction } = vi.hoisted(() => ({
    updateSkillFromCatalogAction: vi.fn(),
}));
vi.mock('@/app/actions/skills', () => ({ updateSkillFromCatalogAction }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

import { SkillUpdateNotice } from './SkillUpdateNotice';

function renderNotice(over: Partial<Skill> = {}) {
    const skill = {
        id: 'sk-1',
        title: 'House style',
        contentHash: 'seen-hash',
        version: '1.0.0',
        sourceCatalogVersion: '1.0.0',
        updateAvailable: true,
        latestCatalogVersion: '1.1.0',
        changedSinceInstall: false,
        ...over,
    } as Skill;
    render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
            <SkillUpdateNotice skill={skill} />
        </NextIntlClientProvider>,
    );
}

const openDialog = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Update to 1.1.0' }));
    return screen.findByRole('dialog');
};

beforeEach(() => {
    vi.clearAllMocks();
});
afterEach(cleanup);

describe('SkillUpdateNotice', () => {
    it('is absent for a Skill that is up to date', () => {
        renderNotice({ updateAvailable: false, latestCatalogVersion: null });

        expect(screen.queryByTestId('skill-update-notice')).not.toBeInTheDocument();
    });

    it('updates only after the confirmation, for the text the person saw', async () => {
        updateSkillFromCatalogAction.mockResolvedValue({
            success: true,
            title: 'House style',
            version: '1.1.0',
        });
        renderNotice();

        await openDialog();
        expect(updateSkillFromCatalogAction).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Update' }));

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(updateSkillFromCatalogAction).toHaveBeenCalledWith('sk-1', 'seen-hash');
    });

    it.each([
        [true, /^You changed this Skill after you installed it/],
        [null, /^If you changed this Skill after you installed it/],
    ])('warns that changes are replaced (changed: %s)', async (changedSinceInstall, warning) => {
        renderNotice({ changedSinceInstall });

        await openDialog();

        expect(screen.getByText(warning)).toBeInTheDocument();
    });

    it('says what to do when the Skill was changed in the meantime', async () => {
        updateSkillFromCatalogAction.mockResolvedValue({
            success: false,
            reason: 'changedMeanwhile',
        });
        renderNotice();

        await openDialog();
        fireEvent.click(screen.getByRole('button', { name: 'Update' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('Reload the page');
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
});
