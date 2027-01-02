import { describe, expect, it } from 'vitest';
import { canPauseAgent, canResumeAgent } from './agent-status-actions';

describe('Agent status actions', () => {
    it.each(['active', 'running'] as const)(
        'offers Pause, not Resume, for a %s Agent',
        (status) => {
            expect(canPauseAgent(status)).toBe(true);
            expect(canResumeAgent(status)).toBe(false);
        },
    );

    it.each(['draft', 'paused', 'error'] as const)(
        'offers Resume, not Pause, for a %s Agent',
        (status) => {
            expect(canPauseAgent(status)).toBe(false);
            expect(canResumeAgent(status)).toBe(true);
        },
    );

    it('offers neither for an archived Agent', () => {
        expect(canPauseAgent('archived')).toBe(false);
        expect(canResumeAgent('archived')).toBe(false);
    });
});
