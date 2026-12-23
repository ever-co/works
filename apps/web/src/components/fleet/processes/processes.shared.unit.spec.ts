import { describe, expect, it } from 'vitest';
import type { FleetGpuView } from '@ever-works/contracts';
import { gpuParts } from './processes.shared';

const GIB = 1024 ** 3;

function gpu(partial: Partial<FleetGpuView> = {}): FleetGpuView {
    return {
        vendor: 'nvidia',
        model: 'Example GPU',
        memUsedBytes: 9 * GIB,
        memTotalBytes: 24 * GIB,
        utilizationPercent: 61,
        ...partial,
    };
}

describe('gpuParts memory', () => {
    it('keeps used and total in reading order on a right-to-left page', () => {
        const memory = gpuParts(gpu(), 'en').memory ?? '';
        expect(memory.startsWith('\u2066')).toBe(true);
        expect(memory.endsWith('\u2069')).toBe(true);
        expect(memory).toContain(' / ');
    });

    it('shows the total alone when the used memory is unknown', () => {
        const memory = gpuParts(gpu({ memUsedBytes: null }), 'en').memory ?? '';
        expect(memory).not.toContain('/');
        expect(memory.length).toBeGreaterThan(0);
    });

    it('has no memory text when the total is unknown', () => {
        expect(gpuParts(gpu({ memTotalBytes: null }), 'en').memory).toBeNull();
    });
});
