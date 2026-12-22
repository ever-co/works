import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ActivityTypeBadge } from './ActivityTypeBadge';

/**
 * The badge's labels are written in each locale's own letter case: German and
 * French keep their lowercase words ("Werk erstellt", "Tâche créée"). A
 * `capitalize` class on a translated label turns them into "Werk Erstellt" and
 * "Tâche Créée". Only the raw value of an unmapped type is capitalized.
 */

function renderBadge(locale: string, actionType: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <ActivityTypeBadge actionType={actionType} />
        </NextIntlClientProvider>,
    );
}

describe('ActivityTypeBadge letter case', () => {
    it('shows a German label as written, without capitalizing every word', () => {
        renderBadge('de', 'work_created');

        const badge = screen.getByText('Werk erstellt');
        expect(badge.className).not.toMatch(/\bcapitalize\b/);
    });

    it('shows a French label as written', () => {
        renderBadge('fr', 'task_created');

        const badge = screen.getByText('Tâche créée');
        expect(badge.className).not.toMatch(/\bcapitalize\b/);
    });

    it('still capitalizes the raw value of a type with no label', () => {
        renderBadge('de', 'brand_new_type');

        const badge = screen.getByText('brand new type');
        expect(badge.className).toMatch(/\bcapitalize\b/);
    });
});
