import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SkillPackageForm } from './SkillPackageForm';

const mocks = vi.hoisted(() => ({ build: vi.fn(), save: vi.fn() }));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, unknown>) => {
        if (!values) return key;
        return `${key}:${Object.values(values).join('/')}`;
    },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children?: React.ReactNode; href?: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/lib/utils/bidi', () => ({ isolateLeftToRight: (value: string) => value }));
vi.mock('@/lib/utils/save-blob', () => ({ saveBlob: mocks.save }));
vi.mock('@/lib/api/skill-package-client', () => ({ buildSkillPackage: mocks.build }));

const skills = [
    { id: 'skill-1', title: 'Release notes', slug: 'release-notes' },
    { id: 'skill-2', title: 'Brand voice', slug: 'brand--voice' },
];
const archive = new Blob(['zip']);

function submit() {
    fireEvent.click(screen.getByRole('button', { name: 'download' }));
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.build.mockResolvedValue({ ok: true, filename: 'my-skills.zip', archive });
});

describe('SkillPackageForm', () => {
    it('packs only the ticked skills and hands the file to the browser', async () => {
        const onClose = vi.fn();
        render(<SkillPackageForm skills={skills} onClose={onClose} />);
        expect(screen.getByRole('button', { name: 'download' })).toHaveProperty('disabled', true);

        fireEvent.click(screen.getByLabelText(/Release notes/));
        submit();

        await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(archive, 'my-skills.zip'));
        expect(mocks.build).toHaveBeenCalledWith('my-skills', [{ id: 'skill-1' }]);
        expect(onClose).toHaveBeenCalled();
    });

    it('packs a refused skill under the suggested name', async () => {
        mocks.build.mockResolvedValueOnce({
            ok: false,
            refusal: {
                kind: 'skills',
                problems: [
                    {
                        skillId: 'skill-2',
                        title: 'Brand voice',
                        reason: 'name_refused',
                        name: 'brand--voice',
                        suggestion: 'brand-voice',
                    },
                ],
            },
        });
        render(<SkillPackageForm skills={skills} onClose={vi.fn()} />);

        fireEvent.click(screen.getByRole('button', { name: 'chooseAll' }));
        submit();
        expect(await screen.findByText('nameRefused:brand--voice')).toBeTruthy();
        expect(mocks.save).not.toHaveBeenCalled();

        const useName = screen.getByRole('button', { name: 'useName:brand-voice' });
        expect(useName).toHaveClass('h-auto', 'max-w-full', 'whitespace-normal');
        fireEvent.click(useName);
        expect(screen.queryByText('skillsRefused')).toBeNull();
        submit();

        await waitFor(() => expect(mocks.save).toHaveBeenCalled());
        expect(mocks.build).toHaveBeenLastCalledWith('my-skills', [
            { id: 'skill-1' },
            { id: 'skill-2', name: 'brand-voice' },
        ]);
    });

    it('shows a refused skill first, also when the search leaves it out', async () => {
        const problem = { skillId: 'skill-2', title: 'Brand voice', reason: 'name_refused' };
        mocks.build.mockResolvedValueOnce({
            ok: false,
            refusal: { kind: 'skills', problems: [{ ...problem, name: 'brand--voice' }] },
        });
        render(<SkillPackageForm skills={skills} onClose={vi.fn()} />);
        fireEvent.click(screen.getByRole('button', { name: 'chooseAll' }));
        fireEvent.change(screen.getByLabelText('search'), { target: { value: 'release' } });
        const list = screen.getByRole('list');
        list.scrollTop = 120;

        submit();
        await screen.findByText('nameRefused:brand--voice');

        const rows = screen.getAllByRole('checkbox') as HTMLInputElement[];
        expect(rows).toHaveLength(2);
        expect(rows[0]).toBe(screen.getByLabelText(/Brand voice/));
        expect(list.scrollTop).toBe(0);
    });

    it('offers the suggested package name', async () => {
        const refusal = { kind: 'name', suggestion: 'maya-writing' };
        mocks.build.mockResolvedValueOnce({ ok: false, refusal });
        render(<SkillPackageForm skills={skills} onClose={vi.fn()} />);

        const name = screen.getByLabelText('nameLabel') as HTMLInputElement;
        fireEvent.change(name, { target: { value: 'Maya Writing' } });
        fireEvent.click(screen.getByLabelText(/Release notes/));
        submit();

        fireEvent.click(await screen.findByRole('button', { name: 'useName:maya-writing' }));
        expect(name.value).toBe('maya-writing');
        expect(screen.queryByText('nameRefused')).toBeNull();
    });
});
