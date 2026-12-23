import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Work } from '@/lib/api/types-only';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/components/ui/show-datetime', () => ({ useDateTimeText: () => () => '' }));
vi.mock('@/components/ui/InfoPopover', () => ({ InfoPopover: () => null }));
vi.mock('../../shared/WorkKindBadge', () => ({ WorkKindBadge: () => null }));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ repoLinks: {}, oauthConnection: null }),
}));

import { WorkInfo } from './WorkInfo';

const WORK = {
    id: 'w-1',
    slug: 'balcony-gardens',
    gitProvider: 'github',
    deployProvider: 'vercel',
    createdAt: '2026-12-01T10:00:00.000Z',
} as unknown as Work;

describe('WorkInfo: a long label', () => {
    it('breaks instead of pushing its icon away', () => {
        render(<WorkInfo work={WORK} config={null} />);
        const label = screen.getByText('deployProvider');
        expect(label).toHaveClass('min-w-0', 'break-words', 'hyphens-auto');
        expect(label.parentElement).toHaveClass('[&>svg]:shrink-0');
    });
});
