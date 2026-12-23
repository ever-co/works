// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { localeMessages, rawText } from '@/lib/__tests__/locale-messages';
import type { Skill } from '@/lib/api/skills';
import { SkillDetailClient } from './SkillDetailClient';

const loadOptions = vi.hoisted(() => vi.fn());

vi.mock('@/app/actions/skills', () => ({
    createBindingAction: vi.fn(),
    deleteBindingAction: vi.fn(),
    deleteSkillAction: vi.fn(),
    deleteSkillFileAction: vi.fn(),
    loadBindingTargetOptionsAction: loadOptions,
    updateSkillAction: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/components/skills/SkillMarkdownEditor', () => ({ SkillMarkdownEditor: () => null }));
vi.mock('@/components/skills/SkillReadinessPanel', () => ({ SkillReadinessPanel: () => null }));

const SKILL: Skill = {
    id: 'skill-1',
    userId: 'user-1',
    ownerType: 'tenant',
    ownerId: 'tenant-1',
    slug: 'watering-plan',
    title: 'Watering plan',
    description: 'When to water which plant',
    frontmatter: { name: 'watering-plan', description: 'When to water which plant' },
    instructionsMd: '# Watering',
    contentHash: 'hash',
    sourcePath: null,
    sourceCatalogSlug: null,
    sourceCatalogVersion: null,
    version: '1.0.0',
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
};

const german = localeMessages('de');

/** A page refresh hands the provider the same texts in a new object. */
function page() {
    return (
        <NextIntlClientProvider locale="de" messages={structuredClone(german)}>
            <SkillDetailClient skill={SKILL} initialBindings={[]} />
        </NextIntlClientProvider>
    );
}

async function pickAgentAsTarget() {
    const label = rawText('de', 'dashboard.skillsPage.detail.targetType');
    fireEvent.click(screen.getByLabelText(label));
    const agent = rawText('de', 'dashboard.skillsPage.detail.agent');
    fireEvent.click(await screen.findByRole('option', { name: agent }));
}

describe('target list of a Skill', () => {
    beforeAll(() => {
        // jsdom does not lay out, so it has no scrolling either.
        Element.prototype.scrollIntoView = vi.fn();
    });

    afterEach(() => {
        cleanup();
        loadOptions.mockReset();
    });

    it('stays open with the typed name when the page refreshes after a save', async () => {
        loadOptions.mockResolvedValue([
            { id: 'agent-1', label: 'Garden Editor' },
            { id: 'agent-2', label: 'Seed Buyer' },
        ]);
        const { rerender } = render(page());
        await pickAgentAsTarget();
        const field = await screen.findByRole('combobox', { expanded: false });
        fireEvent.focus(field);
        fireEvent.change(field, { target: { value: 'seed' } });
        expect(await screen.findByText('Seed Buyer')).toBeTruthy();

        rerender(page());

        expect(screen.getByText('Seed Buyer')).toBeTruthy();
        expect(screen.getByRole('combobox', { expanded: true })).toHaveProperty('value', 'seed');
        expect(loadOptions).toHaveBeenCalledTimes(1);
    });

    it('asks for an id when the list cannot be loaded', async () => {
        loadOptions.mockRejectedValue(new Error('offline'));
        render(page());
        await pickAgentAsTarget();
        const hint = rawText('de', 'dashboard.skillsPage.detail.picker.pasteUuid');
        await waitFor(() => expect(screen.getByPlaceholderText(hint)).toBeTruthy());
    });
});
