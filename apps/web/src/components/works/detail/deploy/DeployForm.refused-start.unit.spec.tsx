import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Work } from '@/lib/api';

const actions = vi.hoisted(() => ({
    deploy: vi.fn(),
    getDeploymentTeams: vi.fn(),
    lookupExistingDeployment: vi.fn(),
    switchWebsiteTemplate: vi.fn(),
    updateWebsiteRepository: vi.fn(),
    updateWebsiteTemplateSettings: vi.fn(),
}));
const toast = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
}));
const translate = vi.hoisted(() => vi.fn((key: string) => key));

vi.mock('next-intl', () => ({
    useTranslations: () => translate,
    useFormatter: () => ({ relativeTime: () => '2 hours ago' }),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/server-answers', () => ({ serverAnswersAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/deploy', () => actions);
vi.mock('@/app/actions/dashboard/works', () => ({ updateWebsiteSettings: vi.fn() }));
vi.mock('../WorkDetailContext', () => ({ useWorkDetail: () => ({ config: null }) }));
vi.mock('./DeployConfigDialog', () => ({
    DeployConfigDialog: ({ open, onConfirm }: { open: boolean; onConfirm: (s: null) => void }) =>
        open ? <button onClick={() => onConfirm(null)}>confirm</button> : null,
}));
vi.mock('./TeamSelectionDialog', () => ({ TeamSelectionDialog: () => null }));
vi.mock('@/components/works/shared/WebsiteTemplateSelector', () => ({
    WebsiteTemplateSelector: () => null,
    resolveWebsiteTemplateSelection: () => ({
        effectiveTemplate: null,
        isInheritedSelection: true,
    }),
}));

import { DeployForm } from './DeployForm';

describe('DeployForm: a deploy that GitHub refused to start', () => {
    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
    });

    it('says why and starts the same deploy again from the message', async () => {
        actions.getDeploymentTeams.mockResolvedValue({ teams: [] });
        const refused = { success: false, data: null, error: 'GitHub is limiting requests' };
        actions.deploy.mockResolvedValue({ ...refused, canTryAgain: true });
        const work = { id: 'w1', website: 'https://site.example.com' } as Work;
        render(<DeployForm work={work} />);

        fireEvent.click(screen.getByRole('button', { name: 'form.deployment.deployButton' }));
        fireEvent.click(await screen.findByRole('button', { name: 'confirm' }));

        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        const [message, options] = toast.error.mock.calls[0];
        expect(message).toBe('GitHub is limiting requests');
        expect(options.action.label).toBe('form.messages.deployTryAgain');

        await act(async () => options.action.onClick());
        await waitFor(() => expect(actions.deploy).toHaveBeenCalledTimes(2));
        expect(actions.deploy).toHaveBeenLastCalledWith('w1', undefined);
    });

    it('takes the message away when the next deploy begins, so it starts no second one', async () => {
        actions.getDeploymentTeams.mockResolvedValue({ teams: [] });
        const refused = { success: false, data: null, error: 'GitHub is limiting requests' };
        actions.deploy.mockResolvedValueOnce({ ...refused, canTryAgain: true });
        actions.deploy.mockResolvedValue({ success: true, data: { status: 'success' } });
        toast.error.mockReturnValue('refused-1');
        const work = { id: 'w1', website: 'https://site.example.com' } as Work;
        render(<DeployForm work={work} />);
        const pressDeploy = async () => {
            const button = screen.getByRole('button', { name: 'form.deployment.deployButton' });
            await waitFor(() => expect(button).toHaveProperty('disabled', false));
            fireEvent.click(button);
            fireEvent.click(await screen.findByRole('button', { name: 'confirm' }));
        };

        await pressDeploy();
        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        expect(toast.dismiss).not.toHaveBeenCalled();

        await pressDeploy();
        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        expect(toast.dismiss).toHaveBeenCalledWith('refused-1');
    });

    it('says that the start file of a new hosting provider was added', async () => {
        actions.getDeploymentTeams.mockResolvedValue({ teams: [] });
        const addedStartFiles = ['.github/workflows/deploy_k8s.yaml'];
        actions.deploy.mockResolvedValue({
            success: true,
            data: { status: 'pending', addedStartFiles },
        });
        const work = { id: 'w1', website: 'https://site.example.com' } as Work;
        render(<DeployForm work={work} providerName="Kubernetes" />);

        fireEvent.click(screen.getByRole('button', { name: 'form.deployment.deployButton' }));
        fireEvent.click(await screen.findByRole('button', { name: 'confirm' }));

        await waitFor(() =>
            expect(toast.info).toHaveBeenCalledWith('form.messages.startFileAdded'),
        );
        expect(translate).toHaveBeenCalledWith('form.messages.startFileAdded', {
            provider: 'Kubernetes',
        });
    });
});
