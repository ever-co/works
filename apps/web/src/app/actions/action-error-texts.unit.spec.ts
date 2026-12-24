import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Every method of every API client gives the same answer. */
const { getAuthFromCookie, api, answer } = vi.hoisted(() => {
    const answer = vi.fn();
    const api = new Proxy({}, { get: () => answer });
    return { getAuthFromCookie: vi.fn(), api, answer };
});

vi.mock('@/lib/auth', () => ({ getAuthFromCookie }));
vi.mock('@/lib/api', () => ({
    workAPI: api,
    websiteAPI: api,
    deployAPI: api,
    membersAPI: api,
    gitProvidersAPI: api,
    itemsGeneratorAPI: api,
    screenshotAPI: api,
}));
vi.mock('@/lib/api/works/activity-feed', () => ({ activityFeedAPI: api }));
vi.mock('@/lib/api/invitations', () => ({ invitationsAPI: api }));
vi.mock('@/lib/api/onboarding', () => ({ onboardingAPI: api }));
vi.mock('@/lib/api/onboarding-suggestions', () => ({ onboardingSuggestionsAPI: api }));
vi.mock('@/lib/api/agents', () => ({ agentsAPI: api }));
vi.mock('@/lib/api/work-proposals', () => ({ workProposalsAPI: api }));
vi.mock('@/lib/api/server-api', () => ({
    serverMutation: vi.fn(),
    ApiResponseError: class ApiResponseError extends Error {},
}));
vi.mock('./dashboard/oauth', () => ({ checkGitProviderConnection: vi.fn() }));
vi.mock('@/lib/feature-flags/work-kinds', () => ({ getDisabledWorkKinds: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: async (namespace: string) =>
            createTranslator({
                locale: 'de',
                messages: localeMessages('de'),
                namespace: namespace as 'api.errors',
            }),
    };
});

import { rawText } from '@/lib/__tests__/locale-messages';
import { WorkMemberRole } from '@/lib/api/enums';
import { getActivityFeed } from './dashboard/activity-feed';
import {
    addDomain,
    setWorkRuntimeEnv,
    setWorkRuntimeEnvVars,
    setWorkSubdomain,
    testWorkDbConnection,
} from './dashboard/deploy';
import { updateSourceValidationSettings } from './dashboard/items';
import { inviteMember, removeMember, updateMemberRole } from './dashboard/members';
import { getGitProviderOrganizations } from './dashboard/organizations';
import {
    createCategory,
    createCollection,
    createTag,
    deleteCategory,
    deleteCollection,
    deleteTag,
    updateCategory,
    updateCollection,
    updateTag,
} from './dashboard/taxonomy';
import { cancelWorkSchedule, runWorkSchedule, updateWorkSchedule } from './dashboard/work-schedule';
import {
    pauseWorkAction,
    resumeWorkAction,
    updateProviderRepositorySettings,
} from './dashboard/works';
import { createInvitation, revokeInvitation } from './invitations';
import {
    createAgentFromTemplateForOnboarding,
    seedRoleStarterAgents,
} from './onboarding/agent-suggestions';
import { completeOnboarding } from './onboarding/state';

type Case = [key: string, act: () => Promise<unknown>];

const TAXONOMY = 'dashboard.workDetail.items.taxonomy';
const MEMBERS = 'dashboard.workDetail.members';
const DEPLOY = 'dashboard.workDetail.deploy';
const SUGGESTIONS = 'onboarding.profileStep.suggestions';

/** The text of an answer. The actions call it `error` or `message`. */
function textOf(answer: unknown): string | undefined {
    const { error, message } = answer as { error?: string; message?: string };
    return error ?? message;
}

describe('what an action answers when something went wrong', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        getAuthFromCookie.mockResolvedValue({ id: 'user-1' });
    });

    async function expectGermanText(key: string, act: Case[1]) {
        const text = rawText('de', key);

        expect(textOf(await act())).toBe(text);
        expect(text).not.toBe(rawText('en', key));
    }

    it.each<Case>([
        [
            `${MEMBERS}.invite.errors.failed`,
            () => inviteMember('w', 'a@example.com', WorkMemberRole.EDITOR),
        ],
        [`${MEMBERS}.errors.updateFailed`, () => updateMemberRole('w', 'm', WorkMemberRole.EDITOR)],
        [`${MEMBERS}.errors.removeFailed`, () => removeMember('w', 'm')],
        [`${TAXONOMY}.categories.createFailed`, () => createCategory('w', {})],
        [`${TAXONOMY}.categories.updateFailed`, () => updateCategory('w', 'c', {})],
        [`${TAXONOMY}.categories.deleteFailed`, () => deleteCategory('w', 'c')],
        [`${TAXONOMY}.tags.createFailed`, () => createTag('w', {})],
        [`${TAXONOMY}.tags.updateFailed`, () => updateTag('w', 't', {})],
        [`${TAXONOMY}.tags.deleteFailed`, () => deleteTag('w', 't')],
        [`${TAXONOMY}.collections.createFailed`, () => createCollection('w', {})],
        [`${TAXONOMY}.collections.updateFailed`, () => updateCollection('w', 'c', {})],
        [`${TAXONOMY}.collections.deleteFailed`, () => deleteCollection('w', 'c')],
    ])('says %s when the API refuses', async (key, act) => {
        answer.mockResolvedValue({ status: 'error' });

        await expectGermanText(key, act);
    });

    it.each<Case>([
        ['dashboard.workDetail.activity.loadFailed', () => getActivityFeed('w')],
        [
            'dashboard.workDetail.settings.providerRepoUpdateFailed',
            () => updateProviderRepositorySettings('w', {}),
        ],
        ['organizations.settings.members.errors.revokeFailed', () => revokeInvitation('w', 'i')],
        [`${MEMBERS}.invite.errors.failed`, () => createInvitation('w', {} as never)],
        [`${SUGGESTIONS}.createFailed`, () => createAgentFromTemplateForOnboarding('writer')],
        [`${SUGGESTIONS}.seedFailed`, () => seedRoleStarterAgents(['founder'])],
        ['onboarding.setup.saveFailed', () => completeOnboarding()],
    ])('says %s when the API does not answer', async (key, act) => {
        answer.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.1'));

        await expectGermanText(key, act);
    });

    it.each<Case>([
        [`${DEPLOY}.runtimeEnvVars.saveFailed`, () => setWorkRuntimeEnvVars('w', {})],
        [
            `${DEPLOY}.runtimeEnv.invalidDatabaseUrl`,
            () => setWorkRuntimeEnv('w', { mode: 'custom', databaseUrl: 'mysql://db' }),
        ],
        [`${DEPLOY}.runtimeEnv.invalidDatabaseUrl`, () => testWorkDbConnection('w', 'mysql://db')],
        [`${DEPLOY}.subdomain.invalidFormat`, () => setWorkSubdomain('w', '-atlas-')],
        [`${DEPLOY}.domains.invalidFormat`, () => addDomain('w', 'atlas')],
    ])('says %s for a value it does not send', async (key, act) => {
        await expectGermanText(key, act);
        expect(answer).not.toHaveBeenCalled();
    });

    it.each<[name: string, act: Case[1]]>([
        [
            'updateSourceValidationSettings',
            () => updateSourceValidationSettings('w', { enabled: true }),
        ],
        ['getGitProviderOrganizations', () => getGitProviderOrganizations('github')],
        ['updateWorkSchedule', () => updateWorkSchedule('w', {} as never)],
        ['runWorkSchedule', () => runWorkSchedule('w')],
        ['cancelWorkSchedule', () => cancelWorkSchedule('w')],
        ['pauseWorkAction', () => pauseWorkAction('w')],
        ['resumeWorkAction', () => resumeWorkAction('w')],
    ])('%s asks to sign in again when the session is over', async (_name, act) => {
        getAuthFromCookie.mockResolvedValue(null);

        await expectGermanText('api.errors.unauthorizedLogin', act);
        expect(answer).not.toHaveBeenCalled();
    });
});
