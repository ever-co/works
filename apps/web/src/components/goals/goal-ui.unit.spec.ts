import { describe, expect, it } from 'vitest';
import { formatMetricValue } from './goal-ui';

describe('formatMetricValue', () => {
    it('writes the number the way the language of the page does', () => {
        expect(formatMetricValue(12_345.678, 'en')).toBe('12,345.68');
        expect(formatMetricValue(12_345.678, 'de')).toBe('12.345,68');
    });

    it('keeps the unit of the Goal as it was typed', () => {
        expect(formatMetricValue(1_200, 'de', 'visits')).toBe('1.200 visits');
    });

    it('shows a dash for a value nobody measured yet', () => {
        expect(formatMetricValue(null, 'de', 'visits')).toBe('—');
    });
});
