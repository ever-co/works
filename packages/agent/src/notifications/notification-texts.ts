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
        creditsBalanceExhausted: 'Credits Balance Exhausted',
        paygNear: 'Pay-as-you-go at {percent} of cap',
        paygReached: 'Pay-as-you-go cap reached',
        paygPastDue: 'Pay-as-you-go payment failed',
        trialEnding: 'Your free trial ends soon',
        generationFinished: 'Generation Finished',
        importFinished: 'Import Finished',
        updateFinished: 'Update Finished',
        runQueuedTooLong: 'Agent run queued too long',
        agentRunFinished: 'Agent Run Finished',
        missionCompleted: 'Mission Completed',
        agentEmail: 'Agent Received an Email',
        sessionNeedsYou: '{who} needs you on {node}',
        sessionFinished: '{who} finished on {node}',
        sessionFailed: '{who} failed on {node}',
        agentNeedsDecision: 'Agent needs a decision',
        sharedViewOpened: 'Shared view opened',
        taskAssigned: 'Assigned: {slug}',
        taskMentioned: 'Mentioned in {slug}',
        taskMoved: '{slug} → {status}',
        taskApproval: '{slug} waits for your approval',
        taskBlocked: '{slug} blocked',
        taskDueSoon: '{slug} due soon',
        taskRecurrence: 'New recurrence: {slug}',
        taskNeedsAgent: '{slug} needs an agent',
        taskStalled: '{slug} has not moved in {days} days',
        repeatFailing: 'A schedule keeps failing',
        repeatPaused: 'A schedule was paused',
        goalCheckFailing: "A Goal's number cannot be read",
    },
    messages: {
        aiCreditsDepleted:
            'Your {provider} credits have been exhausted. Please add more credits to continue.',
        aiProviderError: 'Error with {provider}: {error}',
        aiProviderBusy: '{provider} limits how often it can be asked. Try again in a few minutes.',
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
        creditsBalanceExhausted:
            "A run's metered usage needed {needed} credits but your balance is {balance}. The run finished normally; the uncovered remainder was not debited. Top up credits to keep usage billing normally.",
        paygNear:
            'Your pay-as-you-go usage is at {used} of {cap} credits this cycle ({percent}). Raise the cap in Billing if you want to keep going past it.',
        paygNearUntil:
            'Your pay-as-you-go usage is at {used} of {cap} credits this cycle ({percent}). Raise the cap in Billing if you want to keep going past it. The cycle resets on {date}.',
        paygReached:
            'Your pay-as-you-go usage reached your monthly cap ({used} of {cap} credits). New runs that need credits are paused until you raise the cap, buy a credit pack, or the cycle resets.',
        paygReachedUntil:
            'Your pay-as-you-go usage reached your monthly cap ({used} of {cap} credits). New runs that need credits are paused until you raise the cap, buy a credit pack, or the cycle resets. The cycle resets on {date}.',
        paygPastDue:
            'We could not collect your latest pay-as-you-go invoice. Pay-as-you-go is paused until it is settled; prepaid credits keep working. Update your card or retry the payment from Billing.',
        paygPastDueAmount:
            'We could not collect your latest pay-as-you-go invoice ({amount}). Pay-as-you-go is paused until it is settled; prepaid credits keep working. Update your card or retry the payment from Billing.',
        trialEnding:
            'Your {plan} free trial ends on {date}. Your card will be charged then unless you cancel from Billing before that date.',
        generationFinished: 'The generation for "{work}" finished.',
        importFinished: 'The import into "{work}" finished.',
        updateFinished: 'The scheduled update of "{work}" from its source repository finished.',
        runQueuedTooLong:
            'An agent run has been queued for {minutes} minutes without starting. It has NOT been cancelled.',
        runQueuedFor:
            'An agent run has been queued for {minutes} minutes without starting (waiting on: {reason}). It has NOT been cancelled.',
        agentRunFinished: '{agent} finished a run. Open it to see what was done.',
        missionCompleted: '{by} completed the Mission "{mission}".',
        agentEmail: 'An email from {sender} arrived for {agent}.',
        sharedViewOpened: 'Your shared view was opened for the first time.',
        taskAssigned: '{actor} assigned you to "{task}".',
        taskMentioned: '{actor} mentioned you in "{task}".',
        taskMoved: '{actor} moved "{task}" from {from} to {to}.',
        taskApproval: '"{task}" is in review and waits for you to approve or reject it.',
        taskBlocked: '"{task}" is blocked.',
        taskMovedByYou: 'You moved "{task}" from {from} to {to}.',
        taskMovedAutomatically: '"{task}" was moved from {from} to {to} automatically.',
        taskBlockedBy: '{actor} moved "{task}" to blocked.',
        taskBlockedByYou: 'You moved "{task}" to blocked.',
        taskApprovalBy:
            '{actor} moved "{task}" to review. It waits for you to approve or reject it.',
        taskApprovalByYou:
            'You moved "{task}" to review. It waits for you to approve or reject it.',
        taskDueSoon: '"{task}" is due soon.',
        taskRecurrence: 'A new instance of recurring Task "{task}" was created.',
        taskNeedsAgent:
            'Scheduled Task "{task}" fired but has no Agent to run it — assign one to dispatch it.',
        taskStalled:
            '"{task}" is in progress, but nothing is running for it. Open it to see where it stopped.',
        sessionNeedsYou: '{who} needs you on {node}',
        sessionNeedsYouText: '{who} needs you on {node} — {text}',
        sessionFinished: '{who} finished on {node}',
        sessionFinishedText: '{who} finished on {node} — {text}',
        sessionFailed: '{who} failed on {node}',
        sessionFailedText: '{who} failed on {node} — {text}',
        repeatFailing:
            '"{schedule}" failed {failures} times in a row. It pauses itself after {limit} failures in a row.',
        repeatFailingError:
            '"{schedule}" failed {failures} times in a row. Last error: {error} It pauses itself after {limit} failures in a row.',
        repeatPaused:
            '"{schedule}" failed {failures} times in a row and is paused. Fix the cause, then resume it in Schedules.',
        repeatPausedError:
            '"{schedule}" failed {failures} times in a row and is paused. Last error: {error} Fix the cause, then resume it in Schedules.',
        goalCheckFailing:
            'The last {failures} checks of "{goal}" failed. {reason} The number it shows may be old.',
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
        topUpCredits: 'Top Up Credits',
        managePayg: 'Manage pay-as-you-go',
        fixPayment: 'Fix payment',
        manageBilling: 'Manage billing',
        viewSessions: 'View sessions',
        viewRun: 'View run',
        readEmail: 'Read email',
        openSession: 'Open session',
        review: 'Review',
        openSharing: 'Open sharing',
        seeFailedRun: 'See the failed run',
        openSchedules: 'Open Schedules',
        openGoal: 'Open the Goal',
    },
    phrases: {
        anAgent: 'An Agent',
        aiProvider: 'AI Provider',
        gitProvider: 'Git Provider',
        noAiCredits: 'the AI provider has no credits left',
        aiProviderFailed: 'the AI provider returned an error',
        aiProviderBusy: 'the AI provider limits how often it can be asked',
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
        anIntegration: 'An integration',
        oneOfYourAgents: 'one of your Agents',
        unknownSender: 'an unknown sender',
        aSession: 'A session',
        aComputer: 'a computer',
        statusBacklog: 'Backlog',
        statusTodo: 'To do',
        statusInProgress: 'In progress',
        statusInReview: 'In review',
        statusBlocked: 'Blocked',
        statusDone: 'Done',
        statusCancelled: 'Cancelled',
        someone: 'Someone',
        goalKeyRefused: 'The source refused the key.',
        goalNotReachable: 'The source could not be reached.',
        goalNumberMissing: 'The source has no such number.',
        goalCapReached: 'The spending limit is reached, so the source was not asked.',
        goalNotConnected: 'The source is not installed, or it is switched off.',
        goalSettingsMissing: 'A setting of the source is missing or wrong.',
        goalNoAnswer: 'The source gave no usable answer.',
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
    if ('number' in value) {
        return String(value.number);
    }
    if ('date' in value) {
        return value.date;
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
