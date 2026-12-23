import { describe, expect, it } from 'vitest';
import { WorkMemberRole } from '@/lib/api/enums';
import { formatComparisonDate, scheduledComparisonsSwitch } from './comparison';

describe('scheduledComparisonsSwitch', () => {
    const directory = { kind: 'directory', userRole: WorkMemberRole.EDITOR };

    it('answers the saved value for an editor of a directory Work', () => {
        expect(scheduledComparisonsSwitch({ ...directory, comparisonsEnabled: true })).toBe(true);
        expect(scheduledComparisonsSwitch({ ...directory, comparisonsEnabled: false })).toBe(false);
    });

    it('answers off when an older API does not send the flag', () => {
        expect(scheduledComparisonsSwitch(directory)).toBe(false);
    });

    it('hides the switch when the Work could not be loaded', () => {
        expect(scheduledComparisonsSwitch(null)).toBeNull();
        expect(scheduledComparisonsSwitch(undefined)).toBeNull();
    });

    it('hides the switch from a member who may not edit the Work', () => {
        expect(
            scheduledComparisonsSwitch({ ...directory, userRole: WorkMemberRole.VIEWER }),
        ).toBeNull();
    });

    it.each(['repo', 'app', 'blog'])(
        'hides the switch for a %s Work, which has no comparisons',
        (kind) => {
            expect(scheduledComparisonsSwitch({ ...directory, kind })).toBeNull();
        },
    );
});

describe('formatComparisonDate', () => {
    it('writes the day in the language of the page', () => {
        expect(formatComparisonDate('2026-12-03T23:30:00.000Z', 'de')).toBe('3. Dez. 2026');
        expect(formatComparisonDate('2026-12-03', 'ja')).toBe('2026年12月3日');
        expect(formatComparisonDate('2026-12-03', 'en')).toBe('Dec 3, 2026');
    });

    it('leaves a value that is no day as it is', () => {
        expect(formatComparisonDate('soon', 'de')).toBe('soon');
        expect(formatComparisonDate('2026-13-45', 'de')).toBe('2026-13-45');
    });
});
