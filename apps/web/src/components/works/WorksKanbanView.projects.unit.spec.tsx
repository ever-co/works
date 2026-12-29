import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { Work } from '@/lib/api/work';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { WorksKanbanView } from './WorksKanbanView';

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

const work = (id: string, name: string, kind: string) => ({ id, name, kind, slug: id }) as Work;

function show(works: Work[]) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <WorksKanbanView works={works} />
        </NextIntlClientProvider>,
    );
}

const columnOf = (title: string) => screen.getByText(title).parentElement?.parentElement;

describe('Projects on the board of the Works', () => {
    it('stand in a column of their own, not in "Not Started"', () => {
        show([work('move', 'Office move', 'project'), work('tools', 'Garden tools', 'directory')]);

        expect(columnOf('Projects')).toHaveTextContent('Office move');
        expect(columnOf('Projects')).not.toHaveTextContent('Garden tools');
        expect(columnOf('Not Started')).toHaveTextContent('Garden tools');
        expect(columnOf('Not Started')).not.toHaveTextContent('Office move');
    });

    it('show their kind instead of a state and a count of items', () => {
        show([work('move', 'Office move', 'project')]);

        const card = screen.getByText('Office move').closest('a');
        expect(card).toHaveTextContent('Project');
        expect(card).not.toHaveTextContent(/not started|items/i);
    });

    it('add no column when there is none', () => {
        show([work('tools', 'Garden tools', 'directory')]);

        expect(screen.queryByText('Projects')).toBeNull();
    });
});
