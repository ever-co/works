// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { localeMessages, rawText } from '@/lib/__tests__/locale-messages';
import type { Skill, SkillBinding } from '@/lib/api/skills';
import { SkillDetailClient } from './SkillDetailClient';

const loadOptions = vi.hoisted(() => vi.fn());
const attachSkill = vi.hoisted(() => vi.fn());

vi.mock('@/app/actions/skills', () => ({
    attachSkillAction: attachSkill,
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

function attached(binding: Partial<SkillBinding>) {
    return { success: true, binding: { id: 'binding-1', targetType: 'tenant', ...binding } };
}

describe('priority of a Skill on a German page', () => {
    const text = (key: string) => rawText('de', `dashboard.skillsPage.detail.${key}`);

    afterEach(() => {
        cleanup();
        attachSkill.mockReset();
    });

    function addWithPriority(typed: string) {
        attachSkill.mockResolvedValue(attached({ priority: 1 }));
        render(page());
        const field = screen.getByLabelText(text('priority'));
        fireEvent.change(field, { target: { value: typed } });
        fireEvent.blur(field);
        fireEvent.click(screen.getByRole('button', { name: text('add') }));
        return field;
    }

    it.each([
        ['7', 7],
        ['1.000', 1000],
        ['', 100],
    ])('takes "%s" as %s', async (typed, priority) => {
        addWithPriority(typed);

        await waitFor(() =>
            expect(attachSkill).toHaveBeenCalledWith('skill-1', {
                targetType: 'tenant',
                targetId: null,
                priority,
            }),
        );
    });

    it.each([
        ['0', '1', 1],
        ['2000', '1000', 1000],
    ])('shows %s as %s before the Skill is added', async (typed, shown, priority) => {
        expect(addWithPriority(typed)).toHaveDisplayValue(shown);
        await waitFor(() =>
            expect(attachSkill).toHaveBeenCalledWith(
                'skill-1',
                expect.objectContaining({ priority }),
            ),
        );
    });

    it('takes the largest priority when Enter is pressed in the field', async () => {
        attachSkill.mockResolvedValue(attached({ priority: 1000 }));
        render(page());

        await userEvent.type(screen.getByLabelText(text('priority')), '00{Enter}');

        await waitFor(() =>
            expect(attachSkill).toHaveBeenCalledWith(
                'skill-1',
                expect.objectContaining({ priority: 1000 }),
            ),
        );
    });

    it('asks for a whole number instead of taking "1,5"', () => {
        expect(addWithPriority('1,5')).toHaveDisplayValue('1,5');

        const refusal = rawText('de', 'dashboard.plugins.wholeNumbersNeeded');
        const message = refusal.replace('{fields}', text('priority'));
        expect(screen.getByRole('alert')).toHaveTextContent(message);
        expect(attachSkill).not.toHaveBeenCalled();
    });

    it('says that the Skill could not be added when the answer gives no reason', async () => {
        render(page());
        attachSkill.mockRejectedValue(
            new Error('Minified React error #418; visit https://react.dev'),
        );

        fireEvent.click(screen.getByRole('button', { name: text('add') }));

        expect(await screen.findByRole('alert')).toHaveTextContent(text('bindFailed'));
    });
});
