import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswer, press } from '@/lib/__tests__/lost-connection';
import type { DigestSettingsResponse } from '@/lib/api/digest';

const digest = vi.hoisted(() => ({ updateDigestSettingsAction: vi.fn() }));
const transfer = vi.hoisted(() => ({ getSyncStatus: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/app/actions/settings/digest', () => digest);
vi.mock('@/app/actions/account-transfer', () => transfer);
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('./ImportFlow', () => ({ ImportFlow: () => null }));
vi.mock('sonner', () => ({ toast }));

import { DigestSettings } from './DigestSettings';
import { GitHubSync } from './GitHubSync';

const sync = messages.dashboard.settings.data.sync;
const saved: DigestSettingsResponse = {
    personal: { enabled: false, cadence: 'weekly' },
    organization: null,
    aiConfigured: true,
};

afterEach(cleanup);

describe('the account settings when the server never answers', () => {
    it('keeps the chosen digest and says that no answer came', async () => {
        digest.updateDigestSettingsAction.mockRejectedValue(lostConnection());
        renderInEnglish(<DigestSettings initialSettings={saved} loadError={null} />);
        fireEvent.click(screen.getByRole('switch'));
        press(messages.dashboard.settings.digest.actions.save);

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(noAnswer));
        expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    });

    it('offers to read the GitHub sync again', async () => {
        transfer.getSyncStatus.mockRejectedValueOnce(lostConnection());
        const data = { configured: false, hasOAuth: true };
        transfer.getSyncStatus.mockResolvedValue({ success: true, data, error: null });
        renderInEnglish(<GitHubSync />);

        expect(await screen.findByText(noAnswer)).toBeTruthy();
        const { tryAgain } = messages.errors.dashboard;
        fireEvent.click(await screen.findByRole('button', { name: tryAgain }));

        expect(await screen.findByText(sync.setupSync)).toBeTruthy();
    });
});
