import { describe, expect, it } from 'vitest';
import { taskLabelsAfter, typedTaskLabels } from './task-labels.shared';

describe('typedTaskLabels', () => {
    it('reads a line of labels separated by commas, each once and within the API cap', () => {
        expect(typedTaskLabels(' urgent, , Urgent,header ')).toEqual(['urgent', 'header']);
        expect(typedTaskLabels('x'.repeat(90))).toEqual(['x'.repeat(80)]);
    });
});

describe('taskLabelsAfter', () => {
    it('keeps the labels nobody touched', () => {
        const change = { add: ['urgent'], remove: ['website'] };
        expect(taskLabelsAfter(['website', 'added-by-an-agent'], change)).toEqual([
            'added-by-an-agent',
            'urgent',
        ]);
    });

    it('stores a Task without labels as null', () => {
        expect(taskLabelsAfter(['website'], { add: [], remove: ['website'] })).toBeNull();
    });
});
