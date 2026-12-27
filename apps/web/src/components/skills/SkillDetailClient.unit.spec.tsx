import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ChangeEventHandler, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Skill, SkillBinding, SkillFile } from '@/lib/api/skills';

const { translate } = vi.hoisted(() => ({
    translate: (key: string, values?: { command?: string }) => {
        if (values?.command) return `${key} ${values.command}`;
        return key;
    },
}));

vi.mock('next-intl', () => ({ useTranslations: () => translate, useLocale: () => 'en' }));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/app/actions/skills', () => ({
    createBindingAction: vi.fn(),
    deleteBindingAction: vi.fn(),
    deleteSkillAction: vi.fn(),
    deleteSkillFileAction: vi.fn(),
    loadBindingTargetOptionsAction: vi.fn(async () => []),
    saveSkillCommandAction: vi.fn(),
    updateSkillAction: vi.fn(),
}));
interface EditorProps {
    value: string;
    onChange: ChangeEventHandler<HTMLTextAreaElement>;
    headerExtra?: ReactNode;
}

vi.mock('./SkillMarkdownEditor', () => ({
    SkillMarkdownEditor: ({ value, onChange, headerExtra }: EditorProps) => (
        <div>
            {headerExtra}
            <textarea aria-label="instructions" value={value} onChange={onChange} />
        </div>
    ),
}));
vi.mock('./SkillReadinessPanel', () => ({ SkillReadinessPanel: () => null }));
vi.mock('./use-binding-target-names', () => ({ useBindingTargetNames: () => ({}) }));

import {
    deleteBindingAction,
    deleteSkillAction,
    deleteSkillFileAction,
    saveSkillCommandAction,
    updateSkillAction,
} from '@/app/actions/skills';
import { SkillDetailClient } from './SkillDetailClient';

const SKILL = {
    id: 'skill-1',
    slug: 'write-offers',
    title: 'Write offers',
    description: '',
    instructionsMd: '',
    ownerType: 'tenant',
    allowedTools: [],
    tags: [],
} as unknown as Skill;

function uploadAFile(container: HTMLElement): void {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['a'], 'example.md')] } });
}

afterEach(() => {
    vi.unstubAllGlobals();
});

it.each([
    ['serverFailedToChange', 500, { statusCode: 500, message: 'Internal server error' }],
    ['noAnswerToChange', 502, { error: 'Upload failed' }],
    ['The file is empty', 400, { message: 'The file is empty' }],
    ['uploadFailed', 413, { error: 'Upload failed' }],
])('shows "%s" when a file is answered with status %i', async (text, status, body) => {
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json(body, { status })),
    );
    const { container } = render(<SkillDetailClient skill={SKILL} initialBindings={[]} />);

    uploadAFile(container);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(text);
});

it('draws the icon of the chosen type inside the "Bind to" field', () => {
    const { container } = render(<SkillDetailClient skill={SKILL} initialBindings={[]} />);
    const field = container.querySelector('#skill-binding-target-type') as HTMLElement;
    expect(field.querySelector('.lucide-building-2')).not.toBeNull();

    fireEvent.click(field);
    fireEvent.click(screen.getByRole('option', { name: 'agent' }));

    expect(field.querySelector('.lucide-bot')).not.toBeNull();
    expect(field.querySelector('.lucide-building-2')).toBeNull();
});

describe('a change to a Skill that fails', () => {
    /** What a server action's error says in a production build. */
    const HIDDEN = new Error(
        'Minified React error #441; visit https://react.dev/errors/441 for the full message.',
    );
    const REASON = new Error('This Skill belongs to somebody else');
    const FILE = { id: 'file-1', filename: 'prices.md', kind: 'reference', sizeBytes: 12 };
    const BINDING = { id: 'binding-1', targetType: 'tenant', targetId: null, priority: 1 };

    function open(): void {
        render(
            <SkillDetailClient
                skill={SKILL}
                initialBindings={[BINDING as unknown as SkillBinding]}
                initialFiles={[FILE as unknown as SkillFile]}
            />,
        );
    }

    function saveCommand(command: string): void {
        const field = screen.getByTestId('skill-invocation-slug');
        fireEvent.change(field, { target: { value: command } });
        fireEvent.submit(field.closest('form') as HTMLFormElement);
    }

    function deleteSkill(): void {
        fireEvent.click(screen.getByRole('button', { name: 'delete' }));
        fireEvent.click(screen.getByRole('button', { name: 'confirm' }));
    }

    const removeFile = () => fireEvent.click(screen.getByRole('button', { name: 'remove' }));
    const removeBinding = () =>
        fireEvent.click(screen.getByRole('button', { name: 'removeBinding' }));

    it.each([
        [
            'the command for chats',
            saveSkillCommandAction,
            () => saveCommand('offers'),
            'saveFailed',
        ],
        ['removing a file', deleteSkillFileAction, removeFile, 'deleteFailed'],
        ['removing a binding', deleteBindingAction, removeBinding, 'unbindFailed'],
        ['deleting the Skill', deleteSkillAction, deleteSkill, 'failed'],
    ])('%s: shows the reason, else the text of the page', async (_name, action, press, text) => {
        vi.mocked(action).mockRejectedValueOnce(HIDDEN).mockRejectedValueOnce(REASON);
        open();

        press();
        expect((await screen.findByRole('alert')).textContent).toBe(text);

        press();
        await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(REASON.message));
    });

    it.each([
        ['my offers', 'invalid', 'commandInvalid'],
        ['offers', 'taken', 'commandTaken \u2066/offers\u2069'],
    ] as const)('the command "%s": says that it is %s', async (command, reason, text) => {
        vi.mocked(saveSkillCommandAction).mockResolvedValueOnce({ success: false, reason });
        open();

        saveCommand(command);

        expect((await screen.findByRole('alert')).textContent).toBe(text);
        expect(saveSkillCommandAction).toHaveBeenLastCalledWith(SKILL.id, command);
        expect(screen.getByTestId('skill-invocation-slug')).toHaveValue(command);
        expect(screen.queryByText('savedNote')).toBeNull();
    });

    it('the instructions: adds a line below the heading only for a reason', async () => {
        vi.mocked(updateSkillAction).mockRejectedValueOnce(HIDDEN).mockRejectedValueOnce(REASON);
        open();
        const field = screen.getByLabelText('instructions');

        fireEvent.change(field, { target: { value: 'Be brief.' } });
        await screen.findByText('body.saveFailed', undefined, { timeout: 5000 });
        expect(screen.queryByRole('alert')).toBeNull();

        fireEvent.change(field, { target: { value: 'Be brief and kind.' } });
        const alert = await screen.findByRole('alert', undefined, { timeout: 5000 });
        expect(alert.textContent).toBe(REASON.message);
    });
});
