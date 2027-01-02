import { describe, expect, it } from 'vitest';
import { taskRefusalText, taskRefusalTextKey } from './task-refusal-text.shared';

describe('taskRefusalTextKey', () => {
    it.each([
        ['TASK_BLOCKERS_OPEN', 'blockersOpen'],
        ['TASK_MOVE_NOT_ALLOWED', 'moveNotAllowed'],
        ['TASK_NOT_PERMITTED', 'notPermitted'],
        ['TASK_APPROVAL_NOT_ASKED', 'approvalNotAsked'],
        ['TASK_NOT_IN_REVIEW', 'notInReview'],
    ])('names the text for %s', (code, key) => {
        expect(taskRefusalTextKey(code)).toBe(key);
    });

    it.each([undefined, '', 'TRANSITION_FAILED', 'TASK_PARENT_CYCLE', 'toString', '__proto__'])(
        'names no text for %p, so the page keeps its own',
        (code) => {
            expect(taskRefusalTextKey(code)).toBeUndefined();
        },
    );
});

describe('taskRefusalText', () => {
    const translate = (key: string) => `translated ${key}`;

    it("gives the code's translated text over the server's reason", () => {
        const refusal = { code: 'TASK_BLOCKERS_OPEN', message: 'has 2 open blocker(s).' };

        expect(taskRefusalText(refusal, translate, 'Could not move')).toBe(
            'translated blockersOpen',
        );
    });

    it("keeps the server's reason for a code it does not know", () => {
        const refusal = { code: 'TASK_APPROVALS_MISSING', message: 'Waiting for approvals.' };

        expect(taskRefusalText(refusal, translate, 'Could not move')).toBe(
            'Waiting for approvals.',
        );
    });

    it("gives the page's own text when there is no reason at all", () => {
        expect(
            taskRefusalText(
                { code: 'TRANSITION_FAILED', message: '' },
                translate,
                'Could not move',
            ),
        ).toBe('Could not move');
        expect(taskRefusalText(null, translate, 'Could not move')).toBe('Could not move');
    });
});
