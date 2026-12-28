import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Work } from '@/lib/api/types-only';
import type { AuthUser } from '@/lib/auth';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/actions/dashboard', () => ({ updateWork: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SettingsProvider, useSettings } from './SettingsContext';

const USER = { id: 'u-1' } as unknown as AuthUser;

function workOwnedBy(owner: string): Work {
    return { id: 'w-1', name: 'Recipes', description: 'Dishes', owner } as unknown as Work;
}

function FormProbe() {
    const { context } = useSettings();
    const { formData, setFormData } = context;
    return (
        <>
            <output>{`${formData.name} / ${formData.owner}`}</output>
            <button onClick={() => setFormData({ ...formData, name: 'Family recipes' })}>
                rename
            </button>
            <button onClick={() => setFormData({ ...formData, owner: 'marie' })}>choose</button>
        </>
    );
}

function settingsOf(owner: string) {
    return (
        <SettingsProvider user={USER} work={workOwnedBy(owner)}>
            <FormProbe />
        </SettingsProvider>
    );
}

describe('SettingsProvider: a Work that followed its repository to a new owner', () => {
    it('takes the new owner over and keeps what is typed', () => {
        const { rerender } = render(settingsOf('acme'));
        fireEvent.click(screen.getByText('rename'));

        rerender(settingsOf('acme-kitchen'));

        expect(screen.getByRole('status')).toHaveTextContent('Family recipes / acme-kitchen');
    });

    it('leaves an owner alone that the person has chosen in the form', () => {
        const { rerender } = render(settingsOf('acme'));
        fireEvent.click(screen.getByText('choose'));

        rerender(settingsOf('acme-kitchen'));

        expect(screen.getByRole('status')).toHaveTextContent('Recipes / marie');
    });
});
