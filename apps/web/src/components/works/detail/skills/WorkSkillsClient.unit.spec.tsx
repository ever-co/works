import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import en from '../../../../../messages/en.json';
import type { TargetSkill, TargetSkillBinding } from '@/lib/api/skills';
import type { WorkSkills } from '@/lib/api/work-skills';

const actions = vi.hoisted(() => ({
    createBindingAction: vi.fn(),
    deleteBindingAction: vi.fn(),
    loadWorkSkillsAction: vi.fn(),
    updateBindingAction: vi.fn(),
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('@/app/actions/skills', () => actions);
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import { WorkSkillsClient } from './WorkSkillsClient';

function makeSkill(id: string, title: string, over: Partial<TargetSkill> = {}): TargetSkill {
    return { id, slug: id, title, description: '', version: '1.0.0', cardState: 'ready', ...over };
}

function makeRow(skill: TargetSkill, over: Partial<TargetSkillBinding> = {}): TargetSkillBinding {
    return {
        id: `binding-${skill.id}`,
        skillId: skill.id,
        targetType: 'work',
        targetId: 'w1',
        priority: 100,
        injectIntoAgent: true,
        injectIntoGenerator: false,
        skill,
        ...over,
    };
}

const STYLE = makeSkill('style', 'House style');
const FACTS = makeSkill('facts', 'Check the facts');

function renderTab(skills: Partial<WorkSkills> | null, hasGeneration = true) {
    let initialSkills: WorkSkills | null = null;
    if (skills) initialSkills = { attached: [], inherited: [], library: [], ...skills };
    render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
            <WorkSkillsClient
                workId="w1"
                hasGeneration={hasGeneration}
                initialSkills={initialSkills}
                initialError={null}
            />
        </NextIntlClientProvider>,
    );
}

beforeEach(() => {
    vi.clearAllMocks();
});
afterEach(cleanup);

describe('Skills tab of a Work', () => {
    it('attaches a Skill of the library and uses it in generation from the start', async () => {
        actions.createBindingAction.mockResolvedValue(
            makeRow(FACTS, { injectIntoGenerator: true }),
        );
        renderTab({ attached: [makeRow(STYLE)], library: [STYLE, FACTS] });

        fireEvent.click(screen.getByRole('button', { name: 'Choose from your library' }));
        fireEvent.click(screen.getByText('Check the facts'));
        fireEvent.click(screen.getByRole('button', { name: 'Attach' }));

        const generation = await screen.findByRole('switch', {
            name: 'Generation: Check the facts',
        });
        expect(generation).toHaveAttribute('aria-checked', 'true');
        expect(actions.createBindingAction).toHaveBeenCalledWith('facts', {
            targetType: 'work',
            targetId: 'w1',
            injectIntoAgent: true,
            injectIntoGenerator: true,
        });
    });

    it('puts a switch back and says so when the change was not saved', async () => {
        actions.updateBindingAction.mockRejectedValue(new Error(''));
        renderTab({ attached: [makeRow(STYLE)], library: [STYLE] });

        fireEvent.click(screen.getByRole('switch', { name: 'Generation: House style' }));

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith('The change was not saved. Try again.'),
        );
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(actions.updateBindingAction).toHaveBeenCalledWith('binding-style', {
            injectIntoGenerator: true,
        });
        expect(screen.getByRole('switch', { name: 'Generation: House style' })).toHaveAttribute(
            'aria-checked',
            'false',
        );
    });

    it('cannot attach a Skill twice while another change is saved in between', async () => {
        actions.createBindingAction.mockReturnValue(new Promise(() => undefined));
        actions.updateBindingAction.mockResolvedValue({});
        renderTab({ attached: [makeRow(STYLE)], library: [STYLE, FACTS] });

        fireEvent.click(screen.getByRole('button', { name: 'Choose from your library' }));
        fireEvent.click(screen.getByText('Check the facts'));
        fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
        const generation = screen.getByRole('switch', { name: 'Generation: House style' });
        fireEvent.click(generation);

        await waitFor(() => expect(generation).toBeEnabled());
        expect(generation).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByRole('button', { name: 'Attaching…' })).toBeDisabled();
    });

    it('detaches a Skill and offers it again', async () => {
        actions.deleteBindingAction.mockResolvedValue({ deleted: true });
        renderTab({ attached: [makeRow(STYLE)], library: [STYLE] });

        fireEvent.click(screen.getByRole('button', { name: 'Detach House style' }));

        await waitFor(() =>
            expect(screen.getByText('No Skill is attached to this Work yet.')).toBeInTheDocument(),
        );
        expect(actions.deleteBindingAction).toHaveBeenCalledWith('binding-style');
        expect(
            screen.getByRole('button', { name: 'Choose from your library' }),
        ).toBeInTheDocument();
    });

    it('has no generation switch for a Work whose content is not generated', () => {
        renderTab({ attached: [makeRow(STYLE)], library: [STYLE] }, false);

        expect(screen.getAllByRole('switch')).toHaveLength(1);
        expect(screen.queryByText('Generation')).not.toBeInTheDocument();
    });

    it('says why no run uses a Skill that is switched off', () => {
        const off = makeSkill('off', 'Old style', { cardState: 'disabled' });
        renderTab({ attached: [makeRow(off)], library: [off] });

        expect(screen.getByText(/Switched off, so no run uses it/)).toBeInTheDocument();
    });

    it('loads the list again after a failed load', async () => {
        actions.loadWorkSkillsAction.mockResolvedValue({
            attached: [makeRow(STYLE)],
            inherited: [],
            library: [STYLE],
        });
        renderTab(null);

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(await screen.findByText('House style')).toBeInTheDocument();
    });

    it('says on the page why the list could not be loaded again', async () => {
        actions.loadWorkSkillsAction.mockRejectedValue(new Error(''));
        renderTab(null);

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    });
});
