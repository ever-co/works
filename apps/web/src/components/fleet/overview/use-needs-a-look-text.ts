'use client';

import { useLocale, useTranslations } from 'next-intl';
import { usePageTimeZone } from '@/components/time-zone/PageTimeZone';
import {
    isFleetActionsJobDiagnosis,
    normalizeNeedsALookMessage,
    type AgentNotReadyNext,
    type NeedsALookFacts,
    type NeedsALookItem,
    type NeedsALookMessage,
    type NeedsALookMessageCode,
    type RunFailedCause,
} from '@ever-works/contracts';
import { isolateLeftToRight } from '@/lib/utils/bidi';
import { percentText } from '@/lib/utils/number-text';
import { fleetDuration } from '../fleet-duration.shared';
import { hourly, money } from '../cloud/cloud.shared';
import { cliDisplayName, formatBinaryBytes, formatInstant } from '../health/computer-state.shared';
import { jobDiagnosisLine } from '../runners/runners.shared';

/** What a row of "Needs a look" says. The row itself begins with the name of the computer. */
interface NeedsALookText {
    title: string;
    detail: string;
}

interface NamedNeedsALookText extends NeedsALookText {
    /** The computer as the item names it, for a row whose computer is not on the page. */
    name?: string;
}

type Writers = {
    [Code in NeedsALookMessageCode]: (
        facts: NeedsALookFacts<Code>,
        item: NeedsALookItem,
    ) => NeedsALookText;
};

/** Any of them: the code and the facts of a message belong together. */
type Writer = (facts: NeedsALookMessage['facts'], item: NeedsALookItem) => NeedsALookText;

const RUN_CAUSE_KEYS = {
    'disk-full': 'diskFull',
    network: 'network',
    'auth-refused': 'authRefused',
    'ref-not-found': 'refNotFound',
    timeout: 'timeout',
    'repository-cache-corrupt': 'repositoryCacheCorrupt',
    'permission-denied': 'permissionDenied',
} as const satisfies Record<RunFailedCause, string>;

const AGENT_NEXT_KEYS = {
    install: 'install',
    'sign-in': 'signIn',
    open: 'open',
} as const satisfies Record<AgentNotReadyNext, string>;

/** In the order the API names them. */
const AGENT_CAUSES = [
    'notInstalled',
    'sessionExpired',
    'signedOut',
    'accessDenied',
    'limitReached',
    'tooOld',
    'unsupported',
] as const satisfies readonly (keyof NeedsALookFacts<'agent-not-ready'>)[];

const WORK_FLAGS = ['--work', '--attend', '--manage'].map(isolateLeftToRight);

/** The API raises an idle machine below this share of its CPU. */
const IDLE_CPU_PERCENT = 5;

function sinceMinutes(minutes: number, locale: string): string {
    if (minutes < 60) return fleetDuration(minutes, 'minute', locale);
    return fleetDuration(Math.floor(minutes / 60), 'hour', locale);
}

function hasKey<Keys extends object>(keys: Keys, value: unknown): value is keyof Keys {
    return typeof value === 'string' && Object.hasOwn(keys, value);
}

/**
 * Writes an item in the language of the page from its code and facts. An item
 * without a code this build knows keeps the English sentence of the API.
 */
export function useNeedsALookText(): (item: NeedsALookItem) => NamedNeedsALookText {
    const t = useTranslations('fleet.overview.needsALook.messages');
    const tState = useTranslations('fleet.stateSentences');
    const tDiagnosis = useTranslations('fleet.runners.diagnosis');
    const tTabs = useTranslations('fleet.computer.tabs');
    const locale = useLocale();
    const timeZone = usePageTimeZone();

    const size = (bytes: number) => formatBinaryBytes(bytes, locale) ?? '';
    const listOf = (names: readonly string[], type: 'conjunction' | 'disjunction') =>
        new Intl.ListFormat(locale, { type }).format(names);
    const limitValues = ({ provider, until }: NeedsALookFacts<'model-limit'>) => ({
        cli: cliDisplayName(provider),
        time: formatInstant(until, locale, timeZone)?.local ?? until,
    });

    const writers: Writers = {
        'disk-critical': ({ freeBytes, floorBytes, percent }) => {
            const values = { free: size(freeBytes), floor: size(floorBytes) };
            const detail = t('diskCriticalNext');
            if (percent === undefined) return { title: t('diskLeftStops', values), detail };
            const share = percentText(percent, locale);
            return { title: t('diskFullStops', { ...values, percent: share }), detail };
        },
        'disk-low': ({ freeBytes, percent }) => {
            const free = size(freeBytes);
            const detail = t('diskLowNext');
            if (percent === undefined) return { title: t('diskLeft', { free }), detail };
            const share = percentText(percent, locale);
            return { title: t('diskFull', { free, percent: share }), detail };
        },
        'model-limit': (facts, { detail }) => ({
            title: tState('limited', limitValues(facts)),
            detail,
        }),
        'model-limits': (facts, { detail }) => ({
            title: tState('limitedMany', limitValues(facts)),
            detail,
        }),
        'cpu-above-ceiling': ({ value, limit }, { detail }) => ({
            title: tState('throttledCpu', { value, limit }),
            detail,
        }),
        'memory-above-ceiling': ({ valueMb, limitMb }, { detail }) => ({
            title: tState('throttledMemory', { value: valueMb, limit: limitMb }),
            detail,
        }),
        'disk-below-floor': ({ freeBytes, floorBytes }, { detail }) => ({
            title: tState('throttledDisk', { value: size(freeBytes), limit: size(floorBytes) }),
            detail,
        }),
        'work-paused': ({ reason }, { detail }) => {
            if (reason) return { title: tState('throttled', { reason }), detail };
            return { title: tState('throttledNoReason'), detail };
        },
        quarantined: ({ name, reason, command }) => {
            const detail = t('quarantinedNext', { name, command });
            if (reason) return { title: tState('quarantined', { reason }), detail };
            return { title: tState('quarantinedNoReason'), detail };
        },
        'upgrade-required': ({ name, version, minVersion, command }) => {
            const detail = t('upgradeNext', { name, command });
            if (!version || !minVersion) return { title: t('upgradeRequiredUnknown'), detail };
            return { title: t('upgradeRequired', { version, minVersion }), detail };
        },
        'reports-health-only': ({ name, command }) => ({
            title: t('healthOnly', { flags: listOf(WORK_FLAGS, 'disjunction') }),
            detail: t('healthOnlyNext', { name, command }),
        }),
        'helper-changed': ({ name, command }) => ({
            title: t('helperChanged'),
            detail: t('helperChangedNext', { name, command }),
        }),
        'helper-reduced-trust': () => ({
            title: t('helperReducedTrust'),
            detail: t('helperReducedTrustNext'),
        }),
        'runs-failed': ({ count, more, cause }) => {
            const title = more ? t('runsFailedAtLeast', { count }) : t('runsFailed', { count });
            if (!hasKey(RUN_CAUSE_KEYS, cause)) return { title, detail: t('runsFailedNext') };
            const causeText = t(`runCauses.${RUN_CAUSE_KEYS[cause]}`);
            return { title, detail: t('runsFailedCause', { cause: causeText }) };
        },
        'agent-not-ready': (facts) => {
            const causes = AGENT_CAUSES.flatMap((cause) => {
                const names = facts[cause];
                if (!names) return [];
                const values = { names: listOf(names, 'conjunction'), count: names.length };
                return [t(`agentCauses.${cause}`, values)];
            });
            if (causes.length === 0) causes.push(t('agentCauses.none'));
            const together = causes.reduce((first, next) =>
                t('agentCauses.together', { first, next }),
            );
            const next = hasKey(AGENT_NEXT_KEYS, facts.next) ? AGENT_NEXT_KEYS[facts.next] : 'open';
            return {
                title: t('agentNotReady', { causes: together }),
                detail: t(`agentNext.${next}`),
            };
        },
        'session-waiting': ({ agent, provider, prompt }, { detail }) => {
            let waiting = t('waitingSession');
            if (provider) waiting = t('waitingProvider', { provider });
            if (agent) waiting = t('waitingAgent', { agent });
            if (prompt) return { title: t('waitingAsks', { waiting, prompt }), detail };
            return { title: waiting, detail };
        },
        'sessions-ended': ({ count }) => ({
            title: t('sessionsEnded', { count }),
            detail: t('sessionsEndedNext', { tab: tTabs('sessions') }),
        }),
        'schedule-missed': ({ schedule, paused, pauseAfter }) => {
            const detail = paused
                ? t('schedulePausedNext', { count: pauseAfter })
                : t('scheduleAsleepNext');
            if (!schedule) return { title: t('scheduleMissedUnnamed'), detail };
            return { title: t('scheduleMissed', { schedule }), detail };
        },
        'schedule-failed': ({ schedule, count, paused, pauseAfter }) => {
            const detail = paused
                ? t('schedulePausedNext', { count: pauseAfter })
                : t('schedulePausesNext', { count: pauseAfter });
            if (!schedule) return { title: t('scheduleFailedUnnamed', { count }), detail };
            return { title: t('scheduleFailed', { schedule, count }), detail };
        },
        'machine-unclaimed': ({ provider, hourlyCents, currency }) => {
            const title = t('machineUnclaimed', { provider });
            if (hourlyCents === undefined) {
                return { title, detail: t('machineUnclaimedNext', { provider }) };
            }
            const rate = hourly(hourlyCents, currency, locale);
            return { title, detail: t('machineUnclaimedBills', { provider, rate }) };
        },
        'machine-gone': ({ provider }) => ({
            title: t('machineGone', { provider }),
            detail: t('machineGoneNext'),
        }),
        'machine-refused': ({ provider }) => ({
            title: t('machineNotCreated'),
            detail: t('machineRefusedNext', { provider }),
        }),
        'machine-failed': (_facts, { detail }) => ({ title: t('machineNotCreated'), detail }),
        'machine-powered-off': (facts, { title, detail }) => {
            const { provider, hours, billsWhileOff, hourlyCents, currency } = facts;
            const idle = { duration: fleetDuration(hours, 'hour', locale) };
            if (!billsWhileOff) {
                return { title: t('machinePoweredOff', idle), detail: t('machinePoweredOffNext') };
            }
            if (provider === undefined || hourlyCents === undefined) return { title, detail };
            const rate = hourly(hourlyCents, currency, locale);
            return {
                title: t('machinePoweredOffBills', idle),
                detail: t('machinePoweredOffBillsNext', { provider, rate }),
            };
        },
        'machine-idle': ({ hours, idleCents, hourlyCents, currency }) => {
            const idle = { duration: fleetDuration(hours, 'hour', locale) };
            const detail = t('machineIdleNext', {
                percent: percentText(IDLE_CPU_PERCENT, locale),
                rate: hourly(hourlyCents, currency, locale),
            });
            if (idleCents === undefined) return { title: t('machineIdle', idle), detail };
            const cost = money(idleCents, currency, locale);
            return { title: t('machineIdleCost', { ...idle, cost }), detail };
        },
        'machine-not-enrolled': ({ minutes, provider, hourlyCents, currency }) => ({
            title: t('machineNotEnrolled', { rate: hourly(hourlyCents, currency, locale) }),
            detail: t('machineNotEnrolledNext', {
                duration: sinceMinutes(minutes, locale),
                provider,
            }),
        }),
        'job-without-runner': ({ repository, job, run, reason, subject }) => {
            const values = { repository: isolateLeftToRight(repository), job };
            const diagnosis = reason === 'runner-offline' ? 'offline-matching-runner' : reason;
            const line = jobDiagnosisLine({
                diagnosis: isFleetActionsJobDiagnosis(diagnosis) ? diagnosis : null,
                diagnosisDetail: subject ?? null,
                repository,
            });
            const detail = line ? tDiagnosis(line.key, line.values) : t('jobNotTaken');
            if (run === undefined) return { title: t('jobWithoutRunner', values), detail };
            const number = isolateLeftToRight(`#${run}`);
            return { title: t('jobWithoutRunnerRun', { ...values, run: number }), detail };
        },
        'runner-stopped': ({ runner, target, minutes }) => ({
            title: t('runnerStopped', { runner }),
            detail: t('runnerStoppedNext', { target, duration: sinceMinutes(minutes, locale) }),
        }),
    };

    return (item) => {
        const message = normalizeNeedsALookMessage(item.message);
        if (!message) return { title: item.title, detail: item.detail };
        const write = writers[message.code] as Writer;
        const name = 'name' in message.facts ? message.facts.name : undefined;
        return { ...write(message.facts, item), name };
    };
}
