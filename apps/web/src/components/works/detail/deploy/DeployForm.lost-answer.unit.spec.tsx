import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import type { Work } from '@/lib/api';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswerToChange, press } from '@/lib/__tests__/lost-connection';

const actions = vi.hoisted(() => ({
    deploy: vi.fn(),
    getDeploymentTeams: vi.fn(),
    lookupExistingDeployment: vi.fn(),
    switchWebsiteTemplate: vi.fn(),
    updateWebsiteRepository: vi.fn(),
    updateWebsiteTemplateSettings: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => router }));
vi.mock('@/app/actions/server-answers', () => ({ serverAnswersAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/deploy', () => actions);
vi.mock('@/app/actions/dashboard/works', () => ({ updateWebsiteSettings: vi.fn() }));
vi.mock('../WorkDetailContext', () => ({ useWorkDetail: () => ({ config: null }) }));
vi.mock('./TeamSelectionDialog', () => ({ TeamSelectionDialog: () => null }));
vi.mock('./DeployConfigDialog', () => ({
    DeployConfigDialog: ({ open, onConfirm }: { open: boolean; onConfirm: (s: null) => void }) =>
        open ? <button onClick={() => onConfirm(null)}>Skip and deploy</button> : null,
}));
vi.mock('@/components/works/shared/WebsiteTemplateSelector', () => ({
    WebsiteTemplateSelector: () => null,
    resolveWebsiteTemplateSelection: () => ({
        effectiveTemplate: null,
        isInheritedSelection: true,
    }),
}));

import { DeployForm } from './DeployForm';

const teamsNotLoaded = /The teams of Vercel could not be loaded/;

const renderForm = () =>
    renderInEnglish(
        <DeployForm
            work={{ id: 'w1', website: 'https://site.example.com' } as Work}
            providerName="Vercel"
        />,
    );

describe('DeployForm when the connection drops', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        actions.getDeploymentTeams.mockResolvedValue({ success: true, teams: [] });
    });

    it('says a deployment may have started and offers to look, not to deploy again', async () => {
        actions.deploy.mockRejectedValue(lostConnection());
        renderForm();
        press('Deploy to Vercel');
        press('Skip and deploy');

        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        const [text, options] = toast.error.mock.calls[0];
        expect(text).toBe(noAnswerToChange);
        expect(options.description).toBe('It may have started all the same.');
        expect(options.action.label).toBe('Check now');
        options.action.onClick();
        expect(router.refresh).toHaveBeenCalledTimes(1);
        expect(actions.deploy).toHaveBeenCalledTimes(1);
    });

    it('says the teams could not be loaded, and reads them again', async () => {
        actions.getDeploymentTeams.mockRejectedValueOnce(lostConnection());
        renderForm();

        expect(await screen.findByText(teamsNotLoaded)).toBeInTheDocument();
        press('Try again');

        await waitFor(() => expect(screen.queryByText(teamsNotLoaded)).toBeNull());
        expect(actions.getDeploymentTeams).toHaveBeenCalledTimes(2);
    });

    it('gives the reason when the provider refuses to name its teams', async () => {
        const reason = 'Failed to get teams.';
        actions.getDeploymentTeams.mockResolvedValueOnce({
            success: false,
            teams: [],
            error: reason,
        });
        renderForm();

        expect(await screen.findByText(teamsNotLoaded)).toBeInTheDocument();
        expect(screen.getByText(reason)).toBeInTheDocument();
    });
});
