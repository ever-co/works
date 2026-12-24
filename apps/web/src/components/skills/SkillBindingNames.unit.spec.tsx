// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { Skill, SkillBinding, SkillBindingTargetType } from '@/lib/api/skills';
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

function binding(
    id: string,
    targetType: SkillBindingTargetType,
    targetId: string | null,
): SkillBinding {
    return {
        id,
        skillId: SKILL.id,
        targetType,
        targetId,
        userId: 'user-1',
        injectIntoAgent: true,
        injectIntoGenerator: false,
        priority: 1,
        createdAt: '2026-12-01T08:00:00.000Z',
    };
}

const OPTIONS: Record<string, Array<{ id: string; label: string }>> = {
    agent: [{ id: 'agent-garden-1', label: 'Garden Editor (garden-editor)' }],
    work: [{ id: 'work-balcony-1', label: 'Balcony Gardens' }],
};

function renderWith(bindings: SkillBinding[]) {
    return render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <SkillDetailClient skill={SKILL} initialBindings={bindings} />
        </NextIntlClientProvider>,
    );
}

describe('targets in the bindings of a Skill', () => {
    afterEach(() => {
        cleanup();
        loadOptions.mockReset();
    });

    it('names each target the person can pick, and keeps the short id of any other', async () => {
        loadOptions.mockImplementation(async (type: string) => OPTIONS[type] ?? []);

        renderWith([
            binding('b1', 'agent', 'agent-garden-1'),
            binding('b2', 'work', 'work-balcony-1'),
            binding('b3', 'agent', 'agent-of-someone-else'),
        ]);

        expect(await screen.findByText('Garden Editor (garden-editor)')).toBeInTheDocument();
        expect(screen.getByText('Balcony Gardens')).toBeInTheDocument();
        expect(screen.getByText('agent-of…')).toBeInTheDocument();
        expect(loadOptions.mock.calls.map(([type]) => type).sort()).toEqual(['agent', 'work']);
    });

    it('shows a name in the text font and only a short id in the code font', async () => {
        loadOptions.mockImplementation(async (type: string) => OPTIONS[type] ?? []);

        renderWith([
            binding('b1', 'work', 'work-balcony-1'),
            binding('b2', 'agent', 'agent-of-someone-else'),
        ]);

        expect(await screen.findByText('Balcony Gardens')).not.toHaveClass('font-mono');
        expect(screen.getByText('agent-of…')).toHaveClass('font-mono');
    });

    it('keeps the short ids when the lists cannot be read', async () => {
        loadOptions.mockRejectedValue(new Error('offline'));

        renderWith([binding('b1', 'work', 'work-balcony-1')]);

        expect(await screen.findByText('work-bal…')).toBeInTheDocument();
        expect(loadOptions).toHaveBeenCalledWith('work');
    });

    it('reads no list for a Skill bound only to the whole workspace', () => {
        renderWith([binding('b1', 'tenant', null)]);

        expect(loadOptions).not.toHaveBeenCalled();
    });
});
