import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Work } from '@/lib/api/types-only';

const WORK = { id: 'w-1', kind: 'directory', createdAt: '2026-12-01T10:00:00.000Z' } as Work;

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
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
    it('follows the width of the tile for the status, and stays as it is for a number', () => {
        renderStats();

        const status = screen.getByTestId('work-stat-value-generation-status');
        expect(status).toHaveClass('text-base', '@[12.5rem]:text-xl', 'sm:@[14rem]:text-2xl');
        expect(status).not.toHaveClass('sm:text-2xl');
        const tile = screen.getByTestId('work-stat-tile-generation-status');
        expect(tile).toHaveClass('@container');

        const items = screen.getByTestId('work-stat-value-total-items');
        expect(items).toHaveClass('text-xl', 'sm:text-2xl');
        expect(items).not.toHaveClass('text-base');
    });
});
