import {
    buildAgentStatus,
    resolveAgentStatusReason,
    type AgentStatusReasonInput,
} from '../agent-status-reason';
import { AgentHaltReason, AgentStatus } from '../../entities/agent.entity';

/**
 * The resolver is the single source of the sentence every agent surface
 * prints. Its PRECEDENCE is the design, so the cases below walk the
 * ladder top to bottom: each one asserts that the rung it names beats
 * every rung under it.
 */
describe('resolveAgentStatusReason', () => {
    const base = {
        status: AgentStatus.ACTIVE as AgentStatus | string,
        lastRunAt: new Date('2026-09-01T10:00:00.000Z'),
    };

    it('1. archived beats everything below it', () => {
        expect(
            resolveAgentStatusReason({
                ...base,
                status: AgentStatus.ARCHIVED,
                inFlightRunId: 'run-1',
                haltReason: AgentHaltReason.CREDENTIAL,
                openDecisionCount: 4,
            }),
        ).toBe('archived');
    });

    it('2. working beats waitingOnYou — what it is doing now is the better sentence', () => {
        expect(
            resolveAgentStatusReason({ ...base, inFlightRunId: 'run-1', openDecisionCount: 3 }),
        ).toBe('working');
        expect(resolveAgentStatusReason({ ...base, status: AgentStatus.RUNNING })).toBe('working');
    });

    it('2b. a paused agent states its pause while its last run is still finishing', () => {
        const status = buildAgentStatus('agent-1', {
            ...base,
            status: AgentStatus.PAUSED,
            haltReason: AgentHaltReason.USER,
            haltNote: 'holding until the rebrand ships',
            haltedAt: new Date('2026-09-02T10:00:00.000Z'),
            inFlightRunId: 'run-1',
            inFlightCount: 1,
        });

        expect(status).toMatchObject({
            reason: 'pausedByYou',
            note: 'holding until the rebrand ships',
            inFlightCount: 1,
        });
    });

    it('3. a paused agent halted on a credential names the credential, not the pause', () => {
        expect(
            resolveAgentStatusReason({
                ...base,
                status: AgentStatus.PAUSED,
                haltReason: AgentHaltReason.CREDENTIAL,
            }),
        ).toBe('blockedOnCredential');
    });

    it('4-5. cap and platform halts keep their own reasons', () => {
        expect(
            resolveAgentStatusReason({
                ...base,
                status: AgentStatus.PAUSED,
                haltReason: AgentHaltReason.CAP,
            }),
        ).toBe('stoppedAtACap');
        expect(
            resolveAgentStatusReason({
                ...base,
                status: AgentStatus.PAUSED,
                haltReason: AgentHaltReason.PLATFORM,
            }),
        ).toBe('stoppedByThePlatform');
    });

    it('5b. a schedule halt says the schedule stopped it, not a person', () => {
        expect(
            resolveAgentStatusReason({
                ...base,
                status: AgentStatus.PAUSED,
                haltReason: AgentHaltReason.SCHEDULE,
            }),
        ).toBe('blockedOnSchedule');
    });

    it('6. a paused agent with NO stored reason still reads "paused by you"', () => {
        // Every agent paused before AW-23 shipped is this case — no
        // backfill invented a reason for them.
        expect(
            resolveAgentStatusReason({ ...base, status: AgentStatus.PAUSED, haltReason: null }),
        ).toBe('pausedByYou');
    });

    it('6b. a failures halt that landed on paused still reads as an error, not a pause', () => {
        expect(
            resolveAgentStatusReason({
                ...base,
                status: AgentStatus.PAUSED,
                haltReason: AgentHaltReason.FAILURES,
            }),
        ).toBe('stoppedByFailures');
    });

    it('7. status=error reads stoppedByFailures even with decisions open', () => {
        expect(
            resolveAgentStatusReason({
                ...base,
                status: AgentStatus.ERROR,
                openDecisionCount: 2,
            }),
        ).toBe('stoppedByFailures');
    });

    it('8. an open decision beats idle', () => {
        expect(resolveAgentStatusReason({ ...base, openDecisionCount: 1 })).toBe('waitingOnYou');
        expect(resolveAgentStatusReason({ ...base, openDecisionCount: 0 })).toBe('idle');
    });

    it('9. notStarted only when the agent is a draft or has never run', () => {
        expect(resolveAgentStatusReason({ ...base, status: AgentStatus.DRAFT })).toBe('notStarted');
        expect(resolveAgentStatusReason({ ...base, lastRunAt: null })).toBe('notStarted');
        expect(resolveAgentStatusReason(base)).toBe('idle');
    });
});

describe('buildAgentStatus', () => {
    it('never renders a reason without the fields its sentence needs', () => {
        const status = buildAgentStatus('agent-1', {
            status: AgentStatus.PAUSED,
            haltReason: AgentHaltReason.USER,
            haltNote: 'holding until the rebrand ships Friday',
            haltedAt: new Date('2026-09-01T14:02:00.000Z'),
            haltRepeatCount: 1,
            inFlightCount: 1,
            heldCount: 2,
        });
        expect(status).toMatchObject({
            agentId: 'agent-1',
            reason: 'pausedByYou',
            note: 'holding until the rebrand ships Friday',
            since: '2026-09-01T14:02:00.000Z',
            repeatCount: 1,
            inFlightCount: 1,
            heldCount: 2,
        });
    });

    it('links a failure halt to the run that caused it, in one click', () => {
        const status = buildAgentStatus('agent-1', {
            status: AgentStatus.ERROR,
            haltedRunId: 'run-9',
            consecutiveFailures: 3,
            lastRunAt: new Date(),
        });
        expect(status.linkKind).toBe('run');
        expect(status.linkId).toBe('run-9');
        expect(status.failureCount).toBe(3);
    });

    it('falls back to the newest failed run when nothing was stored on the halt', () => {
        const status = buildAgentStatus('agent-1', {
            status: AgentStatus.ERROR,
            lastFailedRunId: 'run-newest',
            lastRunAt: new Date(),
        });
        expect(status.linkId).toBe('run-newest');
    });

    it('names the rejected connection on a credential halt and nothing else', () => {
        const status = buildAgentStatus('agent-1', {
            status: AgentStatus.PAUSED,
            haltReason: AgentHaltReason.CREDENTIAL,
            haltSubjectLabel: 'Model provider',
            haltedRunId: 'run-4',
            haltRepeatCount: 2,
            lastRunAt: new Date(),
        });
        expect(status).toMatchObject({
            reason: 'blockedOnCredential',
            subjectLabel: 'Model provider',
            linkKind: 'run',
            linkId: 'run-4',
            repeatCount: 2,
        });
        // Nothing resembling a secret can reach the payload: the only
        // free-text field on this branch is the caller-supplied label.
        expect(JSON.stringify(status)).not.toContain('sk-');
    });

    it('dates a schedule halt and counts its repeats', () => {
        const status = buildAgentStatus('agent-1', {
            status: AgentStatus.PAUSED,
            haltReason: AgentHaltReason.SCHEDULE,
            haltedAt: new Date('2028-02-29T09:00:30.000Z'),
            haltRepeatCount: 2,
            lastRunAt: new Date('2028-02-29T09:00:00.000Z'),
        });
        expect(status).toMatchObject({
            reason: 'blockedOnSchedule',
            since: '2028-02-29T09:00:30.000Z',
            repeatCount: 2,
        });
        expect(status.note).toBeUndefined();
    });

    it('points a waiting agent at its oldest open decision when one is known', () => {
        expect(
            buildAgentStatus('agent-1', {
                status: AgentStatus.ACTIVE,
                openDecisionCount: 2,
                openDecisionId: 'escalation-7',
                lastRunAt: new Date(),
            }),
        ).toMatchObject({ reason: 'waitingOnYou', linkKind: 'decision', linkId: 'escalation-7' });
    });

    describe('what refuses every run although nobody paused the agent', () => {
        const base = {
            status: AgentStatus.ACTIVE as AgentStatus | string,
            lastRunAt: new Date('2026-09-01T10:00:00.000Z'),
        };
        const ownCap = { kind: 'cap', scope: 'agent' } as const;
        const refusedKey = {
            kind: 'credential',
            accountId: 'account-1',
            accountLabel: 'Team key',
        } as const;

        it('an agent that has spent its whole budget is stopped, not idle', () => {
            const status = buildAgentStatus('agent-1', {
                ...base,
                nextHeartbeatAt: new Date('2026-09-01T11:00:00.000Z'),
                liveBlock: ownCap,
            });
            expect(status).toMatchObject({ reason: 'stoppedAtACap', capScope: 'agent' });
            expect(status.since).toBeUndefined();
        });

        it('says when the cap is the one of the whole account', () => {
            const status = buildAgentStatus('agent-1', {
                ...base,
                liveBlock: { kind: 'cap', scope: 'account' },
            });
            expect(status).toMatchObject({ reason: 'stoppedAtACap', capScope: 'account' });
        });

        it('names the AI account that is refused, and never an older halt', () => {
            const status = buildAgentStatus('agent-1', {
                ...base,
                status: AgentStatus.ERROR,
                haltedRunId: 'run-old',
                haltSubjectLabel: 'Another provider',
                haltRepeatCount: 4,
                liveBlock: refusedKey,
            });
            expect(status).toMatchObject({
                reason: 'blockedOnCredential',
                subjectLabel: 'Team key',
                linkKind: 'connection',
                linkId: 'account-1',
            });
            expect(status.repeatCount).toBeUndefined();
        });

        it('comes before a decision that waits: answering it starts nothing', () => {
            expect(
                resolveAgentStatusReason({ ...base, openDecisionCount: 2, liveBlock: ownCap }),
            ).toBe('stoppedAtACap');
        });

        it('a run that is still going, a pause and a draft keep their own sentence', () => {
            const reasonOf = (over: Partial<AgentStatusReasonInput>) =>
                resolveAgentStatusReason({ ...base, liveBlock: ownCap, ...over });

            expect(reasonOf({ inFlightRunId: 'run-1' })).toBe('working');
            expect(reasonOf({ status: AgentStatus.DRAFT })).toBe('notStarted');
            const paused = { status: AgentStatus.PAUSED, haltReason: AgentHaltReason.USER };
            expect(reasonOf(paused)).toBe('pausedByYou');
            const refusedAndPaused = buildAgentStatus('agent-1', {
                ...base,
                status: AgentStatus.PAUSED,
                haltReason: AgentHaltReason.CAP,
                liveBlock: refusedKey,
            });
            expect(refusedAndPaused.reason).toBe('stoppedAtACap');
            expect(refusedAndPaused.subjectLabel).toBeUndefined();
        });
    });

    it('always reports counts, never undefined', () => {
        const status = buildAgentStatus('agent-1', { status: AgentStatus.DRAFT });
        expect(status.inFlightCount).toBe(0);
        expect(status.heldCount).toBe(0);
        expect(status.reason).toBe('notStarted');
    });
});
