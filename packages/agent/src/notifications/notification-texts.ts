import type { NotificationText, NotificationTextValue } from '@ever-works/contracts';
import { formatBudgetAmount } from '@src/budgets/budget-exceeded.exception';

/**
 * The sentences of the notifications.
 *
 * A notification is stored in English and, beside that, with the keys of its sentences and their
 * values (`metadata.text`), so that the web app can write it in the reader's language. Whoever
 * does not know the keys (the API, a chat channel) keeps reading the English.
 *
 * `apps/web/messages/en.json` carries the same strings under `dashboard.notificationTexts`, and
 * `notification-texts.spec.ts` fails when the two drift. A placeholder is only a `{name}`.
 */
export const NOTIFICATION_TEXTS = {
    titles: {
        aiCreditsDepleted: 'AI Credits Depleted',
        aiProviderError: 'AI Provider Error',
        gitAuthExpired: 'Git Authentication Expired',
        generationFailed: 'Generation Failed',
        importFailed: 'Import Failed',
        updateFailed: 'Update Failed',
        schedulePaused: 'Schedule Paused',
        budgetNear: 'Budget at {percent}',
        budgetReached: 'Budget cap reached',
        budgetOverage: 'Budget overage in progress',
        accountBudgetNear: 'Monthly spending cap at {percent}',
        accountBudgetReached: 'Monthly spending cap reached',
        agentTaskCompleted: 'Agent Task Completed',
        agentTaskFailed: 'Agent Task Failed',
        workPublished: 'Work Published',
        missionBlocked: 'Mission Blocked',
    },
    messages: {
        aiCreditsDepleted:
            'Your {provider} credits have been exhausted. Please add more credits to continue.',
        aiProviderError: 'Error with {provider}: {error}',
        gitAuthExpired: 'Your {provider} authentication has expired. Please reconnect.',
        generationFailedCause: 'Generation for "{work}" failed: {error}',
        generationFailed:
            'The generation for "{work}" stopped with an error. Open the Work to see what happened and to try again.',
        importFailed:
            'The import into "{work}" stopped with an error. Open the Work to see what happened and to try again.',
        updateFailed:
            'The scheduled update of "{work}" from its source repository stopped with an error. Open the Work to see what happened and to try again.',
        schedulePaused: 'Scheduled updates for "{work}" paused: {reason}',
        budgetWork: 'This Work has used {spent} of its {cap} budget this month.',
        budgetPlugin: 'The plugin "{plugin}" has used {spent} of its {cap} budget this month.',
        accountBudgetNear:
            'Your account spent {spent} of its monthly cap of {cap}. At the cap, new AI calls and Agent runs in the cloud stop until next month or until you raise it.',
        accountBudgetReached:
            'Your account spent {spent} of its monthly cap of {cap}. New AI calls and Agent runs in the cloud are stopped until next month. Raise the cap or allow overage to go on now.',
        accountBudgetOverage:
            'Your account spent {spent} of its monthly cap of {cap}. Overage is allowed, so nothing stops.',
        agentTaskCompleted: 'An Agent finished the Task "{task}".',
        agentTaskForReview:
            'An Agent finished its work on the Task "{task}". It is ready for your review.',
        agentTaskFailed: '{agent} could not finish the Task "{task}": {reason}.',
        workPublished: '"{work}" is live.',
        workPublishedAt: '"{work}" is live: {url}',
        missionBlocked:
            'The Mission "{mission}" stopped because {cause}. Nothing more happens until you resume it.',
    },
    actions: {
        addCredits: 'Add Credits',
        checkSettings: 'Check Settings',
        reconnect: 'Reconnect',
        viewWork: 'View Work',
        viewSchedule: 'View Schedule',
        manageBudgets: 'Manage budgets',
        openAccountBudgets: 'Open account-wide budgets',
        openTask: 'Open Task',
        viewDeployment: 'View deployment',
        viewMission: 'View Mission',
    },
    phrases: {
        anAgent: 'An Agent',
        aiProvider: 'AI Provider',
        gitProvider: 'Git Provider',
        noAiCredits: 'the AI provider has no credits left',
        aiProviderFailed: 'the AI provider returned an error',
        gitSignInExpired: 'the Git sign-in is no longer valid',
        budgetUsedUp: 'its budget is used up',
        noSignOfLife: 'the run gave no sign of life for too long',
        notStarted: 'the run could not be started',
        stepsUsedUp: 'it used up its steps before it was done',
        noRepositoryCopy: 'its copy of the repository could not be prepared',
        checksNotRun: 'its checks could not be run',
        changesNotSaved: 'its changes could not be saved',
        runFailed: 'the run ended with an error',
        lastRunFailed: 'its last run failed',
    },
} as const;

export type NotificationPhrase = keyof typeof NOTIFICATION_TEXTS.phrases;

export interface NotificationSentences {
    title: keyof typeof NOTIFICATION_TEXTS.titles;
    /** Left out when the message is text from outside, such as the error of a provider. */
    message?: keyof typeof NOTIFICATION_TEXTS.messages;
    action: keyof typeof NOTIFICATION_TEXTS.actions;
    values?: Readonly<Record<string, NotificationTextValue>>;
}

export interface WrittenNotification {
    title: string;
    message: string;
    actionLabel: string;
    text: NotificationText;
}

export function phrase(key: NotificationPhrase): NotificationTextValue {
    return { phrase: key };
}

function englishValue(value: NotificationTextValue): string {
    if (typeof value === 'string') {
        return value;
    }
    if ('phrase' in value) {
        return NOTIFICATION_TEXTS.phrases[value.phrase as NotificationPhrase];
    }
    if ('percent' in value) {
        return `${value.percent}%`;
    }
    return formatBudgetAmount(value.cents, value.currency);
}

function fill(sentence: string, values: NotificationSentences['values'] = {}): string {
    return sentence.replace(/\{(\w+)\}/g, (_placeholder, name: string) =>
        englishValue(values[name]),
    );
}

function englishMessageOf(sentences: NotificationSentences): string {
    if (!sentences.message) {
        return '';
    }
    return fill(NOTIFICATION_TEXTS.messages[sentences.message], sentences.values);
}

/**
 * `englishMessage`: the message as it is stored, for one that comes from outside or whose stored
 * words differ from the sentence in the app.
 */
export function writeNotification(
    sentences: NotificationSentences,
    englishMessage?: string,
): WrittenNotification {
    return {
        title: fill(NOTIFICATION_TEXTS.titles[sentences.title], sentences.values),
        message: englishMessage ?? englishMessageOf(sentences),
        actionLabel: NOTIFICATION_TEXTS.actions[sentences.action],
        text: sentences,
    };
}
