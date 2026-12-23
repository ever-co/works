import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Work } from '@/lib/api/types-only';

const WORK = { id: 'w-1', kind: 'directory', createdAt: '2026-12-01T10:00:00.000Z' } as Work;

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('../WorkDetailContext', () => ({ useWorkDetail: () => ({ work: WORK }) }));

import { WorkStats } from './WorkStats';

describe('WorkStats: a long label', () => {
    it('breaks beside its icon instead of running under it', () => {
        render(
            <WorkStats
                categoriesCount={0}
                itemsCount={0}
                tagsCount={0}
                comparisonsCount={0}
                work={WORK}
            />,
        );
        expect(screen.getByText('generationStatus')).toHaveClass(
            'pe-5',
            'break-words',
            'hyphens-auto',
        );
    });
});
