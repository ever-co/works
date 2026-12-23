import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Work } from '@/lib/api/types-only';

const WORK = { id: 'w-1', kind: 'directory', createdAt: '2026-12-01T10:00:00.000Z' } as Work;

const { statusLabel } = vi.hoisted(() => ({ statusLabel: { current: 'Error' } }));
vi.mock('next-intl', () => ({
    useTranslations: (namespace: string) => (key: string) =>
        namespace === 'dashboard.workDetail.status' ? statusLabel.current : key,
}));
vi.mock('../WorkDetailContext', () => ({ useWorkDetail: () => ({ work: WORK }) }));

import { WorkStats } from './WorkStats';

function renderStats() {
    render(
        <WorkStats
            categoriesCount={0}
            itemsCount={0}
            tagsCount={0}
            comparisonsCount={0}
            work={WORK}
        />,
    );
}

describe('WorkStats: a long label', () => {
    it('breaks beside its icon instead of running under it', () => {
        renderStats();
        expect(screen.getByText('generationStatus')).toHaveClass(
            'pe-5',
            'break-words',
            'hyphens-auto',
        );
    });
});

describe('WorkStats: the size of a value', () => {
    const status = () => screen.getByTestId('work-stat-value-generation-status');
    const lettersOf = (label: string) => {
        statusLabel.current = label;
        renderStats();
        return status().style.getPropertyValue('--letters');
    };

    it.each([
        ['a short word', 'Error', '5'],
        ['a long word', 'Abgebrochen', '11'],
        ['the longest of several words', 'Не е започнато', '9'],
        ['letters with marks', 'กำลังสร้าง', '8'],
    ])('depends on the letters of the status: %s', (_, label, letters) => {
        expect(lettersOf(label)).toBe(letters);
        expect(status().className).toContain('var(--letters)');
        const tile = screen.getByTestId('work-stat-tile-generation-status');
        expect(tile).toHaveClass('@container');
    });

    it('stays as it is for a number', () => {
        renderStats();
        const items = screen.getByTestId('work-stat-value-total-items');
        expect(items).toHaveClass('text-xl', 'sm:text-2xl');
    });
});
