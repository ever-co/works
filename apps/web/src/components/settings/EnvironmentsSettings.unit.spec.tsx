import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { EnvironmentsSettings } from './EnvironmentsSettings';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useFormatter: () => ({ dateTime: () => '' }),
}));

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

vi.mock('@/app/actions/settings/environments', () => ({
    createEnvironmentAction: vi.fn(),
    deleteEnvironmentAction: vi.fn(),
    publishEnvironmentAction: vi.fn(),
    updateEnvironmentAction: vi.fn(),
}));

describe('EnvironmentsSettings', () => {
    it('reads package names and hosts from left to right on every page', () => {
        render(<EnvironmentsSettings initialEnvironments={[]} loadError={null} />);
        fireEvent.click(screen.getByTestId('environments-new'));
        fireEvent.click(screen.getByTestId('environment-networking-limited'));

        expect(screen.getByTestId('environment-pip-packages').getAttribute('dir')).toBe('ltr');
        expect(screen.getByTestId('environment-npm-packages').getAttribute('dir')).toBe('ltr');
        expect(screen.getByTestId('environment-allowed-hosts').getAttribute('dir')).toBe('ltr');
    });
});
