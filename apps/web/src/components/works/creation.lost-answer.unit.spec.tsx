import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import messages from '../../../messages/en.json';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswerToChange, press, type } from '@/lib/__tests__/lost-connection';

const actions = vi.hoisted(() => ({
    createWork: vi.fn(),
    createWorkWithAI: vi.fn(),
    checkWorkSlug: async (slug: string) => ({ available: true, slug }),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }));
// One stable object, so the schema effect does not re-run on every render.
const providerSelection = vi.hoisted(() => ({
    providers: {},
    handleProviderChange: () => undefined,
    buildSelectedProviders: () => ({}),
    getUnconfiguredProviders: () => [],
    syncResolvedPipeline: () => undefined,
}));

vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => router }));
vi.mock('@/app/actions/dashboard', () => actions);
vi.mock('@/app/actions/dashboard/generator-form', () => ({
    getGlobalFormSchema: async () => ({ success: true, data: { pluginFields: [] } }),
}));
vi.mock('@/lib/hooks/use-provider-selection', () => ({
    useProviderSelection: () => providerSelection,
}));
vi.mock('./RepositoryOwnerCard', () => ({ RepositoryOwnerCard: () => null }));
vi.mock('./shared/ProviderSelectionSection', () => ({ ProviderSelectionSection: () => null }));
vi.mock('./shared/WorkTemplatePicker', () => ({ WorkTemplatePicker: () => null }));

import { RepositoryWorkForm } from './RepositoryWorkForm';
import { WorkAICreator } from './WorkAICreator';

const { workNamePlaceholder: namePlaceholder, generateButton: generate } =
    messages.dashboard.workCreation.ai;
const PROMPT = 'A directory of garden tools';

describe('creating a Work when the connection drops', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        actions.createWork.mockRejectedValue(lostConnection());
        actions.createWorkWithAI.mockRejectedValue(lostConnection());
    });

    it('keeps the repository form and says what to check', async () => {
        renderInEnglish(<RepositoryWorkForm gitProvider="github" />);
        const url = screen.getByTestId('repository-work-url');
        type(url, 'https://github.com/acme/garden-tools');
        screen.getByTestId('repository-work-submit').click();

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(noAnswerToChange));
        expect(url).toHaveValue('https://github.com/acme/garden-tools');
        expect(router.push).not.toHaveBeenCalled();
    });

    afterEach(() => window.history.replaceState(null, '', '/'));

    it('keeps the prompt and offers to look for the Work instead of a second generation', async () => {
        window.history.replaceState(null, '', '/org/acme/works/new');
        const openTab = vi.spyOn(window, 'open').mockReturnValue(null);
        renderInEnglish(<WorkAICreator websiteTemplates={[]} initialPrompt={PROMPT} />);
        type(screen.getByPlaceholderText(namePlaceholder), 'Garden tools');
        press(generate);

        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        const [text, options] = toast.error.mock.calls[0];
        expect(text).toBe(noAnswerToChange);
        expect(options.description).toBe('It may have started all the same.');
        options.action.onClick();
        expect(openTab).toHaveBeenCalledWith('/org/acme/works', '_blank', 'noopener');
        expect(screen.getByDisplayValue(PROMPT)).toBeInTheDocument();
        expect(actions.createWorkWithAI).toHaveBeenCalledTimes(1);
    });
});
