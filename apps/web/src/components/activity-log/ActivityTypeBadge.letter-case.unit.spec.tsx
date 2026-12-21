import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ActivityTypeBadge } from './ActivityTypeBadge';

/**
 * The badge's labels are written in each locale's own letter case: German and
 * French keep their lowercase words ("Werk erstellt", "Tâche créée"). A
 * `capitalize` class on a translated label turns them into "Werk Erstellt" and
 * "Tâche Créée". Only the raw value of an unmapped type is capitalized.
 */

const state = vi.hoisted(() => ({ locale: 'de' }));

vi.mock('next-intl', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');

    return {
        useTranslations: (namespace: string) => (key: string) => {
            const bundle = JSON.parse(
                readFileSync(resolve(process.cwd(), 'messages', `${state.locale}.json`), 'utf8'),
            ) as Record<string, unknown>;

            let node: unknown = bundle;
            for (const part of `${namespace}.${key}`.split('.')) {
                if (node === null || typeof node !== 'object') return undefined;
                node = (node as Record<string, unknown>)[part];
            }
            return node;
        },
    };
});

describe('ActivityTypeBadge letter case', () => {
    it('shows a German label as written, without capitalizing every word', () => {
        state.locale = 'de';
        render(<ActivityTypeBadge actionType="work_created" />);

        const badge = screen.getByText('Werk erstellt');
        expect(badge.className).not.toMatch(/\bcapitalize\b/);
    });

    it('shows a French label as written', () => {
        state.locale = 'fr';
        render(<ActivityTypeBadge actionType="task_created" />);

        const badge = screen.getByText('Tâche créée');
        expect(badge.className).not.toMatch(/\bcapitalize\b/);
    });

    it('still capitalizes the raw value of a type with no label', () => {
        state.locale = 'de';
        render(<ActivityTypeBadge actionType="brand_new_type" />);

        const badge = screen.getByText('brand new type');
        expect(badge.className).toMatch(/\bcapitalize\b/);
    });
});
