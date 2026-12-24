import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Skill } from '@/lib/api/skills';

const { translate } = vi.hoisted(() => ({ translate: (key: string) => key }));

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
    updateSkillAction: vi.fn(),
}));
vi.mock('./SkillMarkdownEditor', () => ({ SkillMarkdownEditor: () => null }));
vi.mock('./SkillReadinessPanel', () => ({ SkillReadinessPanel: () => null }));
vi.mock('./use-binding-target-names', () => ({ useBindingTargetNames: () => ({}) }));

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
