import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswer, press } from '@/lib/__tests__/lost-connection';
import type { UserPlugin } from '@/lib/api/plugins';

const oauth = vi.hoisted(() => ({
    connectOAuthProvider: vi.fn(),
    getGitProviderOrganizations: vi.fn(),
}));

vi.mock('@/app/actions/dashboard/oauth', () => oauth);
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    usePathname: () => '/settings/plugins/github',
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

import { GitHubOrganizationsSettings } from './GitHubOrganizationsSettings';

const texts = messages.dashboard.plugins.githubOrganizations;
const GITHUB = { pluginId: 'github' } as UserPlugin;

afterEach(cleanup);

it('never says that there are no organizations when they could not be read', async () => {
    oauth.getGitProviderOrganizations.mockRejectedValueOnce(lostConnection());
    oauth.getGitProviderOrganizations.mockResolvedValueOnce({
        success: true,
        organizations: [{ login: 'garden-club' }],
    });
    renderInEnglish(<GitHubOrganizationsSettings plugin={GITHUB} connected />);

    expect(await screen.findByText(noAnswer)).toBeTruthy();
    expect(screen.queryByText(texts.noOrganizations)).toBeNull();
    await waitFor(() => press(messages.errors.dashboard.tryAgain));

    expect(await screen.findByText('@garden-club')).toBeTruthy();
    expect(screen.queryByText(noAnswer)).toBeNull();
});
