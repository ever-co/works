// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { GENERATOR_SKILLS_TOKEN_CAP } from '@ever-works/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { Skill, SkillBinding } from '@/lib/api/skills';
import { SkillDetailClient } from './SkillDetailClient';

const actions = vi.hoisted(() => ({
    attachSkillAction: vi.fn(),
    deleteBindingAction: vi.fn(),
    deleteSkillAction: vi.fn(),
    deleteSkillFileAction: vi.fn(),
    loadBindingTargetOptionsAction: vi.fn(async () => []),
    updateBindingAction: vi.fn(),
    updateSkillAction: vi.fn(),
}));

vi.mock('@/app/actions/skills', () => actions);
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/components/skills/SkillMarkdownEditor', () => ({ SkillMarkdownEditor: () => null }));
vi.mock('@/components/skills/SkillReadinessPanel', () => ({ SkillReadinessPanel: () => null }));

const CONTENT_USE = 'Also use it when content is written';
const TOO_LONG = 'Too long for content runs: it would be left out.';

const SKILL = {
    id: 'skill-1',
    ownerType: 'tenant',
    slug: 'our-tone',
    title: 'Our tone',
    description: '',
    instructionsMd: 'Warm, plain words.',
    version: '1.0.0',
} as Skill;

function binding(id: string, over: Partial<SkillBinding> = {}): SkillBinding {
    return {
        id,
        skillId: SKILL.id,
        userId: 'user-1',
        targetType: 'tenant',
        targetId: null,
        injectIntoAgent: true,
        injectIntoGenerator: false,
        priority: 100,
        createdAt: '2026-12-01T08:00:00.000Z',
        ...over,
    };
}

function show(bindings: SkillBinding[], skill: Skill = SKILL) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <SkillDetailClient skill={skill} initialBindings={bindings} />
        </NextIntlClientProvider>,
    );
}

const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add' }));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

it('attaches a Skill for content runs as well when the box is ticked', async () => {
    const created = binding('b1', { injectIntoGenerator: true });
    actions.attachSkillAction.mockResolvedValue({ success: true, binding: created });
    show([]);

    fireEvent.click(screen.getByRole('checkbox', { name: CONTENT_USE }));
    add();

    await waitFor(() =>
        expect(actions.attachSkillAction).toHaveBeenCalledWith('skill-1', {
            targetType: 'tenant',
            targetId: null,
            priority: 100,
            injectIntoGenerator: true,
        }),
    );
    expect(await screen.findByText('Generator: on')).toBeInTheDocument();
});

it('says that the Skill is attached there already', async () => {
    actions.attachSkillAction.mockResolvedValue({ success: false, reason: 'alreadyAttached' });
    show([binding('b1')]);

    add();

    expect(await screen.findByRole('alert')).toHaveTextContent(
        'This Skill is attached there already.',
    );
});

it('changes an attached Skill with the same box, and goes back when that is not saved', async () => {
    actions.updateBindingAction.mockRejectedValue(new Error('offline'));
    show([binding('b1')]);
    const [box] = screen.getAllByRole('checkbox', { name: CONTENT_USE });

    fireEvent.click(box);

    expect(box).toBeChecked();
    expect(actions.updateBindingAction).toHaveBeenCalledWith('b1', { injectIntoGenerator: true });
    await waitFor(() => expect(box).not.toBeChecked());
    expect(screen.getByRole('alert')).toBeInTheDocument();
});

it('keeps what was changed at another place while the first one could not be saved', async () => {
    let failFirst: (error: Error) => void = () => {};
    const firstSave = new Promise<void>((_resolve, reject) => {
        failFirst = reject;
    });
    actions.updateBindingAction.mockReturnValueOnce(firstSave).mockResolvedValue(undefined);
    show([binding('b1'), binding('b2', { targetType: 'work', targetId: 'work-1' })]);
    const [workspaceBox, workBox] = screen.getAllByRole('checkbox', { name: CONTENT_USE });

    fireEvent.click(workspaceBox);
    fireEvent.click(workBox);
    failFirst(new Error('offline'));

    await waitFor(() => expect(workspaceBox).not.toBeChecked());
    expect(workBox).toBeChecked();
});

it('offers no box for a Skill attached to an Agent, which no content run reads', () => {
    show([binding('b1', { targetType: 'agent', targetId: 'agent-1' })]);

    // Only the one of the form, which stands on the whole workspace.
    expect(screen.getAllByRole('checkbox', { name: CONTENT_USE })).toHaveLength(1);
});

it('says at the box that the text is too long for content runs', () => {
    const instructionsMd = 'a'.repeat(GENERATOR_SKILLS_TOKEN_CAP * 4 + 1);
    show([], { ...SKILL, instructionsMd });

    expect(screen.getByText(TOO_LONG)).toBeInTheDocument();
});

it('shows a Skill attached twice once, and removes one without changing its use', async () => {
    actions.updateBindingAction.mockResolvedValue(undefined);
    actions.deleteBindingAction.mockResolvedValue({ deleted: true });
    show([
        binding('b1', { priority: 10 }),
        binding('b2', { priority: 20, injectIntoGenerator: true }),
    ]);
    expect(screen.getAllByRole('button', { name: 'Remove binding' })).toHaveLength(1);
    expect(screen.getByText('Attached twice')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove one' }));

    await waitFor(() => expect(actions.deleteBindingAction).toHaveBeenCalledWith('b2'));
    expect(actions.updateBindingAction).toHaveBeenCalledWith('b1', {
        injectIntoAgent: true,
        injectIntoGenerator: true,
    });
    expect(actions.deleteBindingAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Attached twice')).not.toBeInTheDocument();
    expect(screen.getByText('Generator: on')).toBeInTheDocument();
});
