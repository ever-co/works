import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { createProjectWork, push } = vi.hoisted(() => ({
    createProjectWork: vi.fn(),
    push: vi.fn(),
}));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }), Link: () => null }));
vi.mock('@/app/actions/dashboard/project-works', () => ({ createProjectWork }));

import ProjectFormClient from './project-form-client';

/** Marie plans the office move: tasks and people, no repository. */
describe('the Project form', () => {
    beforeEach(() => {
        push.mockReset();
        createProjectWork
            .mockReset()
            .mockResolvedValue({ success: true, project: { id: 'w7', name: 'Office move' } });
    });

    it('waits for a name', async () => {
        render(<ProjectFormClient />);
        const submit = screen.getByTestId('project-submit');
        expect(submit).toBeDisabled();

        await userEvent.type(screen.getByLabelText('nameLabel'), '   ');
        expect(submit).toBeDisabled();

        await userEvent.type(screen.getByLabelText('nameLabel'), 'Office move');
        expect(submit).toBeEnabled();
    });

    it('opens the new Project, and cannot be sent twice', async () => {
        render(<ProjectFormClient />);
        await userEvent.type(screen.getByLabelText('nameLabel'), 'Office move');
        await userEvent.type(screen.getByLabelText('descriptionLabel'), 'Before March');
        await userEvent.click(screen.getByTestId('project-submit'));

        expect(createProjectWork).toHaveBeenCalledExactlyOnceWith({
            name: 'Office move',
            description: 'Before March',
        });
        expect(push).toHaveBeenCalledWith('/works/w7');
        expect(screen.getByTestId('project-submit')).toBeDisabled();
    });

    it.each([
        [
            'what went wrong',
            { success: false, isDisabled: false, error: 'Too many Works' },
            'failed',
        ],
        ['that Projects are off', { success: false, isDisabled: true }, 'unavailable'],
    ])('says %s and keeps what was typed', async (_what, answer, text) => {
        createProjectWork.mockResolvedValue(answer);
        render(<ProjectFormClient />);
        await userEvent.type(screen.getByLabelText('nameLabel'), 'Office move');
        await userEvent.click(screen.getByTestId('project-submit'));

        const problem = await screen.findByRole('alert');
        expect(problem).toHaveTextContent(text);
        if ('error' in answer) expect(problem).toHaveTextContent('Too many Works');
        expect(screen.getByLabelText('nameLabel')).toHaveValue('Office move');
        expect(screen.getByTestId('project-submit')).toBeEnabled();
        expect(push).not.toHaveBeenCalled();
    });

    it('asks to look first when the answer of the API was lost', async () => {
        const error = 'Check whether your change is there';
        createProjectWork.mockResolvedValue({ success: false, error, isLostAnswer: true });
        render(<ProjectFormClient />);
        await userEvent.type(screen.getByLabelText('nameLabel'), 'Office move');
        await userEvent.click(screen.getByTestId('project-submit'));

        expect((await screen.findByRole('alert')).textContent).toBe(error);
    });

    it('asks to look first when the web app gave no answer', async () => {
        createProjectWork.mockRejectedValue(new TypeError('Failed to fetch'));
        render(<ProjectFormClient />);
        await userEvent.type(screen.getByLabelText('nameLabel'), 'Office move');
        await userEvent.click(screen.getByTestId('project-submit'));

        expect((await screen.findByRole('alert')).textContent).toBe('noAnswerToChange');
        expect(screen.getByLabelText('nameLabel')).toHaveValue('Office move');
    });
});
