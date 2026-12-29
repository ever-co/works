import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NotificationText } from '@ever-works/contracts';
import { NotificationService } from '../notification.service';
import { NOTIFICATION_TEXTS } from '../notification-texts';

const EN = JSON.parse(
    readFileSync(resolve(__dirname, '../../../../../apps/web/messages/en.json'), 'utf8'),
) as { dashboard: { notificationTexts: typeof NOTIFICATION_TEXTS } };

const OCTOBER = new Date('2026-10-01T00:00:00.000Z');
const WORK = { userId: 'u', workId: 'w', workName: 'Tools' };
const TASK = { userId: 'u', taskId: 't', taskTitle: 'Fix login', runId: 'r' };
const WORK_BUDGET = {
    userId: 'u',
    workId: 'w',
    budgetId: 'b',
    threshold: '90' as const,
    scope: 'global' as const,
    currentSpendCents: 900,
    capCents: 1000,
    currency: 'usd',
    periodStart: OCTOBER,
};
const ACCOUNT_BUDGET = {
    userId: 'u',
    threshold: 80 as const,
    currentSpendCents: 8000,
    capCents: 10_000,
    currency: 'usd',
    allowOverage: false,
    periodStart: OCTOBER,
};

type Tell = (service: NotificationService) => Promise<unknown>;

/** What a call writes into the table, and what it hands on for e-mail and chat. */
async function stored(tell: Tell) {
    const create = jest.fn(async (dto) => ({ id: 'n', ...dto }));
    const repository = { create, findByDeduplicationKey: jest.fn().mockResolvedValue(null) };
    const emit = jest.fn();
    await tell(new NotificationService(repository as never, { emit } as never));
    const row = create.mock.calls[0][0];
    const [, handedOn] = emit.mock.calls[0];
    return { row, text: row.metadata.text as NotificationText, handedOn };
}

function placeholders(sentence: string): string[] {
    return [...sentence.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
}

describe('the sentences of the notifications', () => {
    it('are the same English in the web app', () => {
        expect(EN.dashboard.notificationTexts).toEqual(NOTIFICATION_TEXTS);
    });

    it.each<[string, Tell]>([
        ['used-up AI credits', (s) => s.notifyAiCreditsDepleted('u', 'OpenAI')],
        ['an AI provider error', (s) => s.notifyAiProviderError('u', 'OpenAI', 'Overloaded')],
        ['an expired Git sign-in', (s) => s.notifyGitAuthExpired('u', 'GitHub')],
        [
            'a generation that failed with a cause',
            (s) => s.notifyGenerationAccountError('u', 'w', 'Tools', 'Repository moved'),
        ],
        ['a failed generation', (s) => s.notifyGenerationFailed(WORK)],
        ['a failed import', (s) => s.notifyGenerationFailed({ ...WORK, operation: 'import' })],
        ['a failed update', (s) => s.notifyGenerationFailed({ ...WORK, operation: 'source-sync' })],
        ['a paused schedule', (s) => s.notifySchedulePaused('u', 'w', 'Tools', 'Too many errors')],
        ['the budget of a Work', (s) => s.notifyBudgetThresholdCrossed(WORK_BUDGET)],
        [
            'the budget of a plugin',
            (s) =>
                s.notifyBudgetThresholdCrossed({
                    ...WORK_BUDGET,
                    threshold: 'overage',
                    scope: 'plugin',
                    pluginId: 'openai',
                }),
        ],
        ['80% of the account cap', (s) => s.notifyAccountBudgetThreshold(ACCOUNT_BUDGET)],
        [
            'the account cap',
            (s) => s.notifyAccountBudgetThreshold({ ...ACCOUNT_BUDGET, threshold: 100 }),
        ],
        [
            'the account cap with overage',
            (s) => s.notifyAccountBudgetThreshold({ ...ACCOUNT_BUDGET, allowOverage: true }),
        ],
        ['a finished Task', (s) => s.notifyAgentTaskCompleted({ ...TASK, waitsForReview: false })],
        ['a Task to review', (s) => s.notifyAgentTaskCompleted({ ...TASK, waitsForReview: true })],
        [
            'a failed Task',
            (s) => s.notifyAgentTaskFailed({ ...TASK, agentName: '', reason: 'budgetUsedUp' }),
        ],
        ['a published Work', (s) => s.notifyWorkPublished({ ...WORK, deploymentId: 'd' })],
        [
            'a published Work with its address',
            (s) => s.notifyWorkPublished({ ...WORK, deploymentId: 'd', url: 'https://a.example' }),
        ],
        [
            'a blocked Mission',
            (s) => s.notifyMissionBlocked({ userId: 'u', missionId: 'm', missionTitle: 'Tea' }),
        ],
    ])('are stored with every value they need, for %s', async (_name, tell) => {
        const { text, handedOn } = await stored(tell);

        expect(handedOn.text).toEqual(text);
        const { titles, messages, actions } = NOTIFICATION_TEXTS;
        const sentences = [
            titles[text.title as keyof typeof titles],
            messages[text.message as keyof typeof messages],
            actions[text.action as keyof typeof actions],
        ];
        expect(sentences).toEqual([expect.any(String), expect.any(String), expect.any(String)]);
        expect(Object.keys(text.values)).toEqual(
            expect.arrayContaining(sentences.flatMap(placeholders)),
        );
    });

    it('keep amounts raw, and the words that were stored before', async () => {
        const { row, text } = await stored((s) => s.notifyBudgetThresholdCrossed(WORK_BUDGET));

        expect(row).toMatchObject({
            title: 'Budget at 90%',
            message: 'this Work has used 900 / 1000 USD cents this period.',
            actionLabel: 'Manage budgets',
        });
        expect(text).toMatchObject({
            title: 'budgetNear',
            message: 'budgetWork',
            values: { percent: { percent: 90 }, spent: { cents: 900, currency: 'usd' } },
        });
    });

    it('leave the error of a provider as it is', async () => {
        const { row, text } = await stored((s) =>
            s.notifyAiCreditsDepleted('u', 'OpenAI', 'You exceeded your current quota'),
        );

        expect(row.message).toBe('You exceeded your current quota');
        expect(text).toMatchObject({ title: 'aiCreditsDepleted', action: 'addCredits' });
        expect(text.message).toBeUndefined();
    });

    it('name a provider nobody named by a phrase', async () => {
        const { row, text } = await stored((s) => s.notifyGitAuthExpired('u', 'Git Provider'));

        expect(row.message).toBe('Your Git Provider authentication has expired. Please reconnect.');
        expect(text.values).toEqual({ provider: { phrase: 'gitProvider' } });
    });
});
