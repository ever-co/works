import { describe, expect, it } from 'vitest';
import { importOutcome } from './import-result-outcome';

describe('importOutcome', () => {
    it('is a success when every Work arrived with its content', () => {
        expect(importOutcome({ success: true })).toBe('success');
        expect(importOutcome({ success: true, worksWithoutContent: [] })).toBe('success');
    });

    it('is partial when the content of a Work stayed in the file', () => {
        expect(importOutcome({ success: true, worksWithoutContent: ['atlases'] })).toBe('partial');
    });

    it('stays a failure whatever else the result says', () => {
        expect(importOutcome({ success: false, worksWithoutContent: ['atlases'] })).toBe('failed');
    });
});
