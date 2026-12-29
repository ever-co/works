import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const { settings } = vi.hoisted(() => ({ settings: { current: {} as unknown } }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('./SettingsContext', () => ({ useSettings: () => settings.current }));
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));
vi.mock('../../OrganizationSelector', () => ({ OrganizationSelector: () => null }));
vi.mock('./AppLauncherExposureSetting', () => ({ AppLauncherExposureSetting: () => null }));
vi.mock('@/components/markdown/MarkdownField', async (original) => ({
    isOverMarkdownLimit: (await original<{ isOverMarkdownLimit: unknown }>()).isOverMarkdownLimit,
    MarkdownField: ({ variant, maxLength }: { variant: string; maxLength: number }) => (
        <p data-testid="description">{`${variant} ${maxLength}`}</p>
    ),
}));

import { GeneralSettings } from './GeneralSettings';

function open(kind: string, description: string) {
    const handleUpdate = vi.fn((event: React.FormEvent) => event.preventDefault());
    const work = { id: 'w1', kind, organization: false };
    settings.current = {
        context: { work, formData: { name: 'Move', description }, setFormData: vi.fn() },
        handleUpdate,
        isPending: false,
        canEditOrganization: false,
    };
    render(<GeneralSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'saveChanges' }));
    return handleUpdate;
}

describe('the description in the settings of a Work', () => {
    it('lets Omar rename his Project with a text of 900 characters', () => {
        const handleUpdate = open('project', 'x'.repeat(900));

        expect(screen.getByTestId('description')).toHaveTextContent('document 2000');
        expect(handleUpdate).toHaveBeenCalledOnce();
    });

    it('keeps one line of 500 characters for every other kind', () => {
        const handleUpdate = open('directory', 'x'.repeat(501));

        expect(screen.getByTestId('description')).toHaveTextContent('inline 500');
        expect(handleUpdate).not.toHaveBeenCalled();
    });
});
