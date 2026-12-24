import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { TenantRuntimeAllowlistResponse } from '@/lib/api/operator-tenant-runtime-allowlist';
import type { TenantJobRuntimeProviderId } from '@/lib/api/tenant-job-runtime';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn() }),
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/admin/tenant-runtime-allowlist', () => ({
    replaceTenantRuntimeAllowlistAction: vi.fn(),
    deleteTenantRuntimeAllowlistEntryAction: vi.fn(),
}));

import { TenantRuntimeAllowlistManager } from '../TenantRuntimeAllowlistManager';

function allowlist(providerIds: TenantJobRuntimeProviderId[]): TenantRuntimeAllowlistResponse {
    return {
        tenantId: 'tenant-1',
        providerIds,
        perTenantGatingEnabled: true,
    };
}

function renderManager(locale: string, providerIds: TenantJobRuntimeProviderId[]) {
    return render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <TenantRuntimeAllowlistManager tenantId="tenant-1" initial={allowlist(providerIds)} />
        </NextIntlClientProvider>,
    );
}

describe('Tenant runtime allowlist provider names', () => {
    it('names the Fleet nodes in German in the picker', () => {
        renderManager('de', []);

        const checkbox = screen.getByLabelText('Fleet-Nodes');

        expect(checkbox.id).toBe('runtime-allowlist-node');
    });

    it.each([
        ['de', 'Mandant beschränkt auf: Trigger.dev, Fleet-Nodes.', 'Fleet-Nodes entfernen'],
        ['fr', 'Client limité à : Trigger.dev, Nœuds Fleet.', 'Retirer Nœuds Fleet'],
    ])(
        'names the saved Fleet nodes in %s in the banner and on their remove button',
        (locale, banner, remove) => {
            const { container } = renderManager(locale, ['trigger', 'node']);

            expect(screen.getByText(banner)).toBeTruthy();
            expect(screen.getByRole('button', { name: remove })).toBeTruthy();
            expect(container.textContent).not.toContain('Fleet nodes');
        },
    );
});
