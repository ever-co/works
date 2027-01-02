import {
    FLEET_NODE_CLEAR_QUARANTINE_COMMAND,
    FLEET_NODE_UPGRADE_COMMAND,
    normalizeNeedsALookItem,
    type FleetNodeView,
    type NeedsALookItem,
    type NeedsALookMessage,
} from '@ever-works/contracts';
import { cloudIdleItems } from '../cloud/cloud-idle.producer';
import { agentNotReadyItems } from '../needs-a-look/producers/agent-not-ready.producer';
import {
    CONSENT_MISSING_START_COMMAND,
    consentMissingItems,
} from '../needs-a-look/producers/consent-missing.producer';
import { diskLowItems } from '../needs-a-look/producers/disk-low.producer';
import { helperUntrustedItems } from '../needs-a-look/producers/helper-untrusted.producer';
import { nodeQuarantinedItems } from '../needs-a-look/producers/node-quarantined.producer';
import { nodeThrottledItems } from '../needs-a-look/producers/node-throttled.producer';
import { nodeUpgradeRequiredItems } from '../needs-a-look/producers/node-upgrade-required.producer';
import { runFailedItems } from '../needs-a-look/producers/run-failed.producer';
import { jobUnassignableItems } from '../runners/fleet-actions-jobs-needs-a-look.producer';
import { runnerStoppedItems } from '../runners/fleet-actions-runners-needs-a-look.producer';
import { scheduleFailedItems } from '../schedules/fleet-schedule-needs-a-look.producer';
import { SessionNeedsYouProducer } from '../sessions/session-needs-you.producer';

const GIB = 1024 ** 3;
const NOW = new Date('2026-10-18T09:41:00.000Z');
const CONTEXT = { now: NOW, userId: 'u1' };
const RECENT_BEAT = '2026-10-18T09:40:12.000Z';
const RESET = '2026-10-18T11:00:00.000Z';
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

function node(overrides: Record<string, unknown> = {}): FleetNodeView {
    return {
        id: 'n1',
        name: 'design-mac',
        kind: 'node',
        status: 'online',
        version: '0.3.0',
        capabilities: ['claude-code'],
        lastHeartbeatAt: RECENT_BEAT,
        createdAt: '2026-10-01T00:00:00.000Z',
        persisted: true,
        ...overrides,
    } as unknown as FleetNodeView;
}

const disk = (freeGib: number, percent?: number) =>
    diskLowItems(
        [
            node({
                diskFreeBytes: freeGib * GIB,
                minFreeDiskBytes: 5 * GIB,
                health: { at: RECENT_BEAT, diskPercent: percent, diskTotalMiB: 100 * 1024 },
            }),
        ],
        CONTEXT,
    );

const limits = (...providers: string[]) =>
    nodeThrottledItems(
        [
            node({
                modelThrottles: providers.map((provider) => ({
                    provider,
                    until: RESET,
                    since: RECENT_BEAT,
                    reason: 'Usage limit reached',
                })),
            }),
        ],
        CONTEXT,
    );

const throttled = (overrides: Record<string, unknown>) =>
    nodeThrottledItems([node({ workerState: 'throttled', ...overrides })], CONTEXT);

const runs = (count: number, error: string | null) =>
    runFailedItems(
        [node()],
        new Map([
            [
                'n1',
                Array.from({ length: count }, (_, index) => ({
                    status: 'failed',
                    completedAt: minutesAgo(5 + index),
                    cancelRequestedAt: null,
                    error,
                })) as never,
            ],
        ]),
        CONTEXT,
    );

const agents = (...rows: Array<Record<string, unknown>>) =>
    agentNotReadyItems(
        [node({ agentReadiness: { anyReady: false, at: RECENT_BEAT, agents: rows } })],
        CONTEXT,
    );

const cloud = (overrides: Record<string, unknown>, status = 'online') =>
    cloudIdleItems(
        [
            node({
                status,
                cloud: {
                    providerName: 'DigitalOcean',
                    hourlyRateCents: 7,
                    currency: 'USD',
                    powerState: 'on',
                    powerStateAt: RECENT_BEAT,
                    phase: 'ready',
                    phaseAt: RECENT_BEAT,
                    pending: null,
                    idlePolicy: { afterHours: 2 },
                    cost: { hourlyCents: 7 },
                    ...overrides,
                },
            }),
        ],
        CONTEXT,
    );

const schedule = (statuses: string[], overrides: Record<string, unknown> = {}) =>
    scheduleFailedItems(
        [node()],
        new Map([
            ['n1', [{ id: 's1', userId: 'u1', name: 'Nightly backup', ...overrides }]],
        ]) as never,
        new Map([
            ['s1', statuses.map((status, index) => ({ status, endedAt: minutesAgo(5 + index) }))],
        ]) as never,
        CONTEXT,
    );

const job = (overrides: Record<string, unknown>) =>
    jobUnassignableItems(
        [node()],
        [
            {
                repository: 'acme/api',
                name: 'build',
                jobId: 1,
                runId: 4822,
                runNumber: 17,
                unassignable: true,
                queuedAt: RECENT_BEAT,
                ...overrides,
            },
        ] as never,
        [{ nodeId: 'n1', removedAt: null, scope: 'repository', target: 'acme/api' }] as never,
    );

function sessions(role: 'owner' | 'viewer' | undefined, row: Record<string, unknown> = {}) {
    const session = {
        id: '3f6e2a10-1b2c-4d3e-8f4a-5b6c7d8e9f00',
        userId: 'u1',
        nodeId: 'n1',
        provider: 'claude-code',
        kind: 'shell',
        title: 'Fix the login page',
        stateChangedAt: RECENT_BEAT,
        attention: {
            key: 'fleet-session:3f6e2a10-1b2c-4d3e-8f4a-5b6c7d8e9f00:question:p1',
            reason: 'question',
            prompt: 'Run the migration?',
            options: [],
            raisedAt: RECENT_BEAT,
        },
        ...row,
    };
    const producer = new SessionNeedsYouProducer(
        {
            findNeedsYouForNodes: async () => [session],
            findUnconfirmedEndedSince: async () => [
                { nodeId: 'n1', endedReason: 'node-restart', endedAt: new Date(RECENT_BEAT) },
                { nodeId: 'n1', endedReason: 'node-restart', endedAt: new Date(RECENT_BEAT) },
            ],
        } as never,
        undefined,
        { findById: async () => ({ name: 'Atlas' }) } as never,
    );
    return producer.produce([node({ viewerRole: role })], CONTEXT);
}

const name = 'design-mac';
const machine = { name, provider: 'DigitalOcean' };
const price = { hourlyCents: 7, currency: 'USD' };

const CASES: Array<
    [string, () => NeedsALookItem[] | Promise<NeedsALookItem[]>, NeedsALookMessage]
> = [
    [
        'a disk at its floor',
        () => disk(6, 94),
        {
            code: 'disk-critical',
            facts: { freeBytes: 6 * GIB, floorBytes: 5 * GIB, percent: 94 },
        },
    ],
    [
        'a disk that fills up',
        () => disk(9, 91),
        { code: 'disk-low', facts: { freeBytes: 9 * GIB, percent: 91 } },
    ],
    [
        'one model limit',
        () => limits('claude-code'),
        { code: 'model-limit', facts: { provider: 'Claude Code', until: RESET } },
    ],
    [
        'two model limits',
        () => limits('claude-code', 'codex'),
        { code: 'model-limits', facts: { provider: 'Claude Code', until: RESET } },
    ],
    [
        'a busy processor',
        () =>
            throttled({
                health: { at: RECENT_BEAT, cpuPercent: 92 },
                effectiveLimits: { maxConcurrentJobs: 1, maxCpuPercent: 85, maxMemoryMb: null },
            }),
        { code: 'cpu-above-ceiling', facts: { value: 92, limit: 85 } },
    ],
    ['paused without a reason', () => throttled({}), { code: 'work-paused', facts: {} }],
    [
        'a computer that stopped itself',
        () =>
            nodeQuarantinedItems(
                [node({ workerState: 'quarantined', workerStateReason: 'an earlier job may run' })],
                CONTEXT,
            ),
        {
            code: 'quarantined',
            facts: {
                name,
                reason: 'an earlier job may run',
                command: FLEET_NODE_CLEAR_QUARANTINE_COMMAND,
            },
        },
    ],
    [
        'an old node',
        () =>
            nodeUpgradeRequiredItems(
                [node({ upgradeRequired: true, minNodeVersion: '0.5.0' })],
                CONTEXT,
            ),
        {
            code: 'upgrade-required',
            facts: {
                name,
                version: '0.3.0',
                minVersion: '0.5.0',
                command: FLEET_NODE_UPGRADE_COMMAND,
            },
        },
    ],
    [
        'a computer that only reports health',
        () =>
            consentMissingItems(
                [node({ consents: { work: false, attend: false, manage: false } })],
                CONTEXT,
            ),
        { code: 'reports-health-only', facts: { name, command: CONSENT_MISSING_START_COMMAND } },
    ],
    [
        'a changed helper',
        () => helperUntrustedItems([node({ desktop: { reasons: ['helper-untrusted'] } })], CONTEXT),
        {
            code: 'helper-changed',
            facts: { name, command: 'ever-works-node helper status' },
        },
    ],
    [
        'a helper with reduced trust',
        () => helperUntrustedItems([node({ helperTrust: 'hash-pinned' })], CONTEXT),
        { code: 'helper-reduced-trust', facts: { name } },
    ],
    [
        'one failed run',
        () => runs(1, 'The fetch failed (cause: disk-full)'),
        { code: 'runs-failed', facts: { name, count: 1, more: false, cause: 'disk-full' } },
    ],
    [
        'more failed runs than are read, with a cause nobody knows',
        () => runs(10, 'The fetch failed (cause: moon-phase)'),
        { code: 'runs-failed', facts: { name, count: 10, more: true } },
    ],
    [
        'no Agent CLI',
        () => agents({ provider: 'claude-code', status: 'not_installed' }),
        {
            code: 'agent-not-ready',
            facts: { name, next: 'install', notInstalled: ['Claude Code'] },
        },
    ],
    [
        'Agent CLIs that are signed out',
        () =>
            agents(
                {
                    provider: 'claude-code',
                    status: 'not_signed_in',
                    reasonCode: 'session_expired',
                    installed: true,
                },
                { provider: 'codex', status: 'not_signed_in', installed: true },
            ),
        {
            code: 'agent-not-ready',
            facts: {
                name,
                next: 'sign-in',
                sessionExpired: ['Claude Code'],
                signedOut: ['Codex'],
            },
        },
    ],
    [
        'an Agent CLI that is too old',
        () =>
            agents({
                provider: 'codex',
                status: 'unsupported',
                reasonCode: 'cli_too_old',
                installed: true,
            }),
        { code: 'agent-not-ready', facts: { name, next: 'open', tooOld: ['Codex'] } },
    ],
    [
        'a session of the owner that waits',
        () => sessions(undefined),
        {
            code: 'session-waiting',
            facts: { name, provider: 'Claude Code', prompt: 'Run the migration?' },
        },
    ],
    [
        'a session of an Agent on a shared computer, without what it asks',
        () => sessions('viewer', { kind: 'agent', agentId: 'a1' }),
        { code: 'session-waiting', facts: { name, agent: 'Atlas' } },
    ],
    [
        'sessions that ended with the computer',
        async () => (await sessions(undefined)).slice(1),
        { code: 'sessions-ended', facts: { name, count: 2 } },
    ],
    [
        'a machine nobody created here',
        () => cloud({ unclaimedAt: RECENT_BEAT }),
        { code: 'machine-unclaimed', facts: { ...machine, ...price } },
    ],
    [
        'a machine nobody created here that costs nothing',
        () => cloud({ unclaimedAt: RECENT_BEAT, hourlyRateCents: 0 }),
        { code: 'machine-unclaimed', facts: { ...machine, currency: 'USD' } },
    ],
    [
        'a machine that is gone',
        () => cloud({ powerState: 'gone' }),
        { code: 'machine-gone', facts: machine },
    ],
    [
        'a machine the provider refused',
        () => cloud({ phase: 'failed', error: null }),
        { code: 'machine-refused', facts: machine },
    ],
    [
        'a machine the provider refused with a reason',
        () => cloud({ phase: 'failed', error: 'The size is sold out.' }),
        { code: 'machine-failed', facts: { name } },
    ],
    [
        'a machine the idle rule powered off',
        () => cloud({ powerState: 'off', poweredOffByPolicyAt: RECENT_BEAT, billsWhileOff: true }),
        {
            code: 'machine-powered-off',
            facts: { ...machine, ...price, hours: 2, billsWhileOff: true },
        },
    ],
    [
        'a machine the idle rule powered off that bills nothing while it is off',
        () => cloud({ powerState: 'off', poweredOffByPolicyAt: RECENT_BEAT, billsWhileOff: false }),
        { code: 'machine-powered-off', facts: { name, hours: 2, billsWhileOff: false } },
    ],
    [
        'an idle machine',
        () => cloud({ idleWindowReached: true, idleSince: minutesAgo(180) }),
        { code: 'machine-idle', facts: { name, hours: 3, idleCents: 21, ...price } },
    ],
    [
        'a machine that never came online',
        () => cloud({ machineCreatedAt: minutesAgo(90) }, 'enrolling'),
        { code: 'machine-not-enrolled', facts: { ...machine, ...price, minutes: 90 } },
    ],
    [
        'a schedule that failed',
        () => schedule(['failed', 'timeout', 'done']),
        {
            code: 'schedule-failed',
            facts: { name, schedule: 'Nightly backup', count: 2, paused: false, pauseAfter: 5 },
        },
    ],
    [
        'a schedule without a name that slept',
        () => schedule(['skipped-offline'], { name: null, pausedReason: 'failures' }),
        { code: 'schedule-missed', facts: { name, paused: true, pauseAfter: 5 } },
    ],
    [
        'a job that asks for an unknown label',
        () => job({ diagnosis: 'missing-label', diagnosisDetail: 'windows' }),
        {
            code: 'job-without-runner',
            facts: {
                repository: 'acme/api',
                job: 'build',
                run: 17,
                reason: 'missing-label',
                subject: 'windows',
            },
        },
    ],
    [
        'a job no runner has taken',
        () => job({ diagnosis: null, diagnosisDetail: null, runNumber: null }),
        {
            code: 'job-without-runner',
            facts: { repository: 'acme/api', job: 'build', reason: 'not-taken' },
        },
    ],
    [
        'a runner that stopped',
        () =>
            runnerStoppedItems(
                [node()],
                new Map([
                    [
                        'n1',
                        [
                            {
                                id: 'r1',
                                name: 'design-mac-1',
                                target: 'acme/api',
                                state: 'offline',
                                stoppedByOwner: false,
                                lastSeenAt: minutesAgo(42),
                            },
                        ],
                    ],
                ]) as never,
                CONTEXT,
            ),
        {
            code: 'runner-stopped',
            facts: { runner: 'design-mac-1', target: 'acme/api', minutes: 42 },
        },
    ],
];

/** Facts that name a case or a moment, which the English sentence says in words. */
const CODED_FACTS = new Set(['next', 'cause', 'until', 'currency']);

function textFacts(message: NeedsALookMessage): string[] {
    const codedReason = message.code === 'job-without-runner';
    return Object.entries(message.facts)
        .filter(([fact]) => !CODED_FACTS.has(fact) && !(codedReason && fact === 'reason'))
        .flatMap(([, value]) => value)
        .filter((value): value is string => typeof value === 'string');
}

describe('the code and the facts of a "needs a look" item', () => {
    it.each(CASES)('%s', async (_case, produce, message) => {
        const item = normalizeNeedsALookItem((await produce())[0]);
        expect(item?.message).toEqual(message);
    });

    it.each(CASES)('%s: no text beyond the sentence itself', async (_case, produce) => {
        const item = normalizeNeedsALookItem((await produce())[0]);
        const sentence = `${item?.title} ${item?.detail}`;
        for (const text of textFacts(item!.message!)) expect(sentence).toContain(text);
    });
});
