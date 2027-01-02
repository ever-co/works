import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { work } = vi.hoisted(() => ({
    work: { id: 'work-1', kind: 'directory', communityPrEnabled: true, communityPrAutoClose: true },
}));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('./SettingsContext', () => ({ useSettings: () => ({ context: { work } }) }));
vi.mock('@/app/actions/dashboard/works', () => ({ updateCommunityPrSettings: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('./CommunityPrStatusPanel', () => ({ CommunityPrStatusPanel: () => <p>last check</p> }));

import { CommunityPrSettings } from './CommunityPrSettings';

function renderFor(kind: string, communityPrEnabled = true) {
    Object.assign(work, { kind, communityPrEnabled });
    render(<CommunityPrSettings />);
}

describe('CommunityPrSettings', () => {
    it('shows the last check of a Work whose pull requests are read', () => {
        renderFor('directory');

        expect(screen.getByText('last check')).toBeInTheDocument();
    });

    it('promises no check for an App Work, which the hourly check passes over', () => {
        renderFor('app');

        expect(screen.getByText('communityPrEnableLabel')).toBeInTheDocument();
        expect(screen.queryByText('last check')).not.toBeInTheDocument();
    });

    it('shows no check while the switch is off', () => {
        renderFor('directory', false);

        expect(screen.queryByText('last check')).not.toBeInTheDocument();
    });
});
