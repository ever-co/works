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

const REPEATING = {
    userId: 'u',
    scheduleName: 'Daily report',
    templateId: 't',
    failedTaskId: 'f',
    failures: 3,
    pausesAfter: 5,
    error: 'Overloaded.',
};
const QUEUED = { userId: 'u', runId: 'r', waitedMinutes: 30 };
const SESSION = {
    userId: 'u',
    event: 'needs-you' as const,
    sessionId: 's',
    attentionKey: 'k',
    who: '',
    nodeName: '',
    text: 'May I run the tests?',
};
const PAYG = {
    userId: 'u',
    percent: 80 as const,
    usedCredits: 4000,
    capCredits: 5000,
    periodEnd: OCTOBER,
};

type Tell = (service: NotificationService) => Promise<unknown>;

/** What a call writes into the table, and what it hands on for e-mail and chat. */
async function stored(tell: Tell) {
    const create = jest.fn(async (dto) => ({ id: 'n', ...dto }));
    const repository = { create, findByDeduplicationKey: jest.fn().mockResolvedValue(null) };
    const emit = jest.fn();
    const isOn = { isSwitchedOn: async () => true };
    await tell(new NotificationService(repository as never, { emit } as never, isOn as never));
    const row = create.mock.calls[0][0];
    const [, handedOn] = emit.mock.calls[0] ?? [];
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
        ['a repeating Task that keeps failing', (s) => s.notifyTaskScheduleFailing(REPEATING)],
        [
            'a repeating Task that keeps failing without a word',
            (s) => s.notifyTaskScheduleFailing({ ...REPEATING, error: null }),
        ],
        ['a paused repeating Task', (s) => s.notifyTaskSchedulePaused(REPEATING)],
        [
            'a paused repeating Task without a word',
            (s) => s.notifyTaskSchedulePaused({ ...REPEATING, error: null }),
        ],
        ['a generation that finished', (s) => s.notifyWorkGenerationFinished(WORK)],
        [
            'a finished import',
            (s) => s.notifyWorkGenerationFinished({ ...WORK, operation: 'import' }),
        ],
        [
            'a finished update',
            (s) => s.notifyWorkGenerationFinished({ ...WORK, operation: 'source-sync' }),
        ],
        ['a run nobody starts', (s) => s.notifyAgentRunQueuedTooLong(QUEUED)],
        [
            'a run that waits for something',
            (s) => s.notifyAgentRunQueuedTooLong({ ...QUEUED, queuedReason: 'no-runner' }),
        ],
        [
            'a finished run',
            (s) => s.notifyAgentRunFinished({ userId: 'u', runId: 'r', agentName: '' }),
        ],
        [
            'a completed Mission',
            (s) =>
                s.notifyMissionCompleted({
                    userId: 'u',
                    missionId: 'm',
                    missionTitle: 'Tea',
                    completedBy: '',
                }),
        ],
        [
            'an e-mail to an Agent',
            (s) =>
                s.notifyAgentInboundEmail({
                    userId: 'u',
                    agentId: 'a',
                    agentName: '',
                    emailMessageId: 'e',
                    from: 'nobody',
                }),
        ],
        ['a session that waits', (s) => s.notifyFleetSession(SESSION)],
        [
            'a session that ended without a word',
            (s) => s.notifyFleetSession({ ...SESSION, event: 'finished', text: '' }),
        ],
        ['a session that failed', (s) => s.notifyFleetSession({ ...SESSION, event: 'failed' })],
        [
            'a used-up balance',
            (s) =>
                s.notifyCreditsBalanceExhausted({
                    userId: 'u',
                    runId: 'r',
                    requiredCredits: 12,
                    balanceCredits: 3,
                }),
        ],
        ['80% of the pay-as-you-go cap', (s) => s.notifyPaygCapThreshold(PAYG)],
        ['the pay-as-you-go cap', (s) => s.notifyPaygCapThreshold({ ...PAYG, percent: 100 })],
        [
            'the pay-as-you-go cap of a cycle without an end',
            (s) => s.notifyPaygCapThreshold({ ...PAYG, percent: 100, periodEnd: null }),
        ],
        [
            'an unpaid invoice',
            (s) => s.notifyPaygPastDue({ userId: 'u', amountCents: 1250, periodEnd: OCTOBER }),
        ],
        [
            'an unpaid invoice without an amount',
            (s) => s.notifyPaygPastDue({ userId: 'u', amountCents: null }),
        ],
        [
            'a shared view that was opened',
            (s) =>
                s.notifySharedViewFirstView({ userId: 'u', sharedViewId: 'v', rotationCount: 0 }),
        ],
        [
            'a Goal whose number cannot be read',
            (s) =>
                s.notifyGoalCheckFailing({
                    userId: 'u',
                    goalId: 'g',
                    goalTitle: 'Orders',
                    failures: 3,
                    reason: 'goalKeyRefused',
                }),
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
        expect(Object.keys(text.values ?? {})).toEqual(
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

    it('name no day for a pay-as-you-go cycle whose end is not known', async () => {
        const { text } = await stored((s) =>
            s.notifyPaygCapThreshold({ ...PAYG, percent: 100, periodEnd: null }),
        );

        expect(text.message).toBe('paygReached');
        expect(text.values).toEqual({
            percent: { percent: 100 },
            used: { number: 4000 },
            cap: { number: 5000 },
        });
    });

    it('tell the end of a trial with its day', async () => {
        const { row, text } = await stored((s) =>
            s.notifyTrialEnding({
                userId: 'u',
                subscriptionId: 's',
                lead: '7d',
                planName: 'Pro',
                trialEnd: OCTOBER,
            }),
        );

        expect(row.message).toBe(
            'Your Pro free trial ends on 2026-10-01. Your card will be charged then unless you ' +
                'cancel from Billing before that date.',
        );
        expect(text).toEqual({
            title: 'trialEnding',
            message: 'trialEnding',
            action: 'manageBilling',
            values: { plan: 'Pro', date: { date: '2026-10-01' } },
        });
    });

    it('are the English words that were stored before', async () => {
        const paused = await stored((s) => s.notifyTaskSchedulePaused(REPEATING));
        const session = await stored((s) => s.notifyFleetSession(SESSION));
        const cap = await stored((s) => s.notifyPaygCapThreshold({ ...PAYG, percent: 100 }));

        expect(paused.row.message).toBe(
            '"Daily report" failed 3 times in a row and is paused. Last error: Overloaded. ' +
                'Fix the cause, then resume it in Schedules.',
        );
        expect(session.row.title).toBe('A session needs you on a computer');
        expect(session.row.message).toBe(
            'A session needs you on a computer — May I run the tests?',
        );
        expect(cap.row.message).toBe(
            'Your pay-as-you-go usage reached your monthly cap (4000 of 5000 credits). New runs ' +
                'that need credits are paused until you raise the cap, buy a credit pack, or the ' +
                'cycle resets. The cycle resets on 2026-10-01.',
        );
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
