import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorkMemberRole } from '@/lib/api/enums';
import messages from '../../../messages/en.json';
import { isPausedForRuns, isWorkReason, queuedReasonKey, queuedReasonLink } from './queued-reason';

const ADMISSION_CHAIN = resolve(
    process.cwd(),
    '../../packages/agent/src/agents/run-admission-chain.ts',
);

/** Every code the admission chain parks a run with, read from its source. */
function parkingCodes(): string[] {
    const source = readFileSync(ADMISSION_CHAIN, 'utf8');
    const constants = source.matchAll(/export const QUEUED_REASON_\w+ =\s*'([^']+)'/g);
    return [...constants].map((match) => match[1]);
}

describe('queued reason', () => {
    it('has a sentence of its own for every code of the admission chain', () => {
        const codes = parkingCodes();
        expect(codes).toContain('work-budget');

        const withoutSentence = codes.filter((code) => queuedReasonKey(code) === 'other');
        expect(withoutSentence).toEqual([]);
        const keys = codes.map((code) => queuedReasonKey(code));
        expect(new Set(keys).size).toBe(codes.length);
        const sentences: Record<string, unknown> = messages.dashboard.queuedReason;
        for (const key of [...keys, 'other']) expect(sentences[key]).toBeTypeOf('string');
    });

    it('knows a code by how it begins, and never guesses', () => {
        expect(queuedReasonKey('concurrency:3')).toBe('concurrency');
        expect(queuedReasonKey('admission-probe-failed')).toBe('other');
        expect(queuedReasonKey(null)).toBe('other');
    });

    it('does not call an Agent paused that runs again', () => {
        expect(queuedReasonKey('agent-paused')).toBe('agentPaused');
        expect(queuedReasonKey('agent-paused', { isAgentPaused: false })).toBe('other');
    });

    it('counts an archived Agent as one that holds its runs', () => {
        expect(isPausedForRuns('paused')).toBe(true);
        expect(isPausedForRuns('archived')).toBe(true);
        expect(isPausedForRuns('active')).toBe(false);
        expect(isPausedForRuns('error')).toBe(false);
    });

    it('leads to the cap only a person who may change it', () => {
        const linkFor = (workRole?: WorkMemberRole) =>
            queuedReasonLink('workBudget', { workId: 'w1', workRole });

        expect(linkFor(WorkMemberRole.MANAGER)).toEqual({
            labelKey: 'changeTheCap',
            href: '/works/w1/settings/budgets-usage',
        });
        expect(linkFor(WorkMemberRole.EDITOR)).toBeNull();
        expect(linkFor(undefined)).toBeNull();
    });

    it('leads to a paused Work a person who may resume it', () => {
        const linkFor = (workRole: WorkMemberRole) =>
            queuedReasonLink('workPaused', { workId: 'w1', workRole });

        expect(linkFor(WorkMemberRole.EDITOR)?.href).toBe('/works/w1');
        expect(linkFor(WorkMemberRole.VIEWER)).toBeNull();
    });

    it('asks for the role in a Work only when the Work is the reason', () => {
        expect(isWorkReason('work-paused')).toBe(true);
        expect(isWorkReason('work-budget')).toBe(true);
        expect(isWorkReason('concurrency-limit')).toBe(false);
        expect(isWorkReason(undefined)).toBe(false);
    });
});
