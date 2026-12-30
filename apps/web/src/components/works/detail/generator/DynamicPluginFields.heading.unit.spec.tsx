import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FormFieldDefinition, FormFieldGroup } from '@/lib/api/types-only';
import { DynamicPluginFields } from './DynamicPluginFields';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

const FIELDS: FormFieldDefinition[] = [
    { name: 'region', type: 'text', label: 'Region', group: 'open' },
    { name: 'retries', type: 'text', label: 'Retries', group: 'folded' },
];

const GROUPS: FormFieldGroup[] = [
    { name: 'open', title: 'Open group' },
    { name: 'folded', title: 'Folded group', collapsible: true },
];

describe('DynamicPluginFields group headings', () => {
    // Both headings asked for `text-md`, which Tailwind does not build: the open group's
    // heading showed at the page's base size and the folded one at its trigger's `text-sm`.
    it('keeps each group heading at the size it showed', () => {
        render(
            <DynamicPluginFields fields={FIELDS} groups={GROUPS} values={{}} onChange={vi.fn()} />,
        );

        expect(screen.getByText('Open group')).toHaveClass('text-base');
        expect(screen.getByText('Folded group')).toHaveClass('text-sm');
    });
});
