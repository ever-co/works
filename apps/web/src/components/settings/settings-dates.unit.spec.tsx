import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps, ReactElement } from 'react';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ApiKeysSettings } from './ApiKeysSettings';
import { FleetTokensSection } from './FleetTokensSection';
import { RepositoriesSettings } from './RepositoriesSettings';

vi.mock('@/app/actions/api-keys', () => ({}));
vi.mock('@/app/actions/repo-connections', () => ({}));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));

const NOON = '2026-08-01T12:00:00.000Z';
const NEXT_MONTH = '2026-09-01T12:00:00.000Z';

const API_KEY = {
    id: 'key-1',
    name: 'Deploy key',
    prefix: 'ew_live',
    expiresAt: NEXT_MONTH,
    lastUsedAt: null,
    isActive: true,
    createdAt: NOON,
};

const TOKEN = {
    id: 'token-1',
    name: 'Build machine',
    kind: 'node',
    issuedAt: NOON,
    expiresAt: NEXT_MONTH,
    expired: false,
} as unknown as ComponentProps<typeof FleetTokensSection>['tokens'][number];

const REPOSITORY = {
    id: 'repository-1',
    name: 'tasks-app',
    sourceType: 'github',
    updatedAt: NOON,
} as unknown as ComponentProps<typeof RepositoriesSettings>['repos'][number];

function germanText(node: ReactElement) {
    const { container } = render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
    return container.textContent;
}

describe('the dates on the German settings', () => {
    it('shows when an API key was made and when it ends', () => {
        const text = germanText(<ApiKeysSettings initialKeys={[API_KEY]} />);
        expect(text).toContain('1. Aug. 2026');
        expect(text).toContain('1. Sept. 2026');
    });

    it('shows when an enrollment token was issued and when it ends', () => {
        const section = (
            <FleetTokensSection
                tokens={[TOKEN]}
                loading={false}
                error={null}
                isPending={false}
                onRefresh={vi.fn()}
                onRevoke={vi.fn()}
            />
        );
        const text = germanText(section);
        expect(text).toMatch(/1\. Aug\., \d{2}:\d{2}/);
        expect(text).toMatch(/1\. Sept\., \d{2}:\d{2}/);
    });

    it('shows when a repository was changed', () => {
        const settings = <RepositoriesSettings repos={[REPOSITORY]} installations={[]} />;
        expect(germanText(settings)).toContain('1. Aug. 2026');
    });
});
