import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Work } from '@/lib/api';
import type { SubdomainState } from '@/lib/api/plugins-capabilities/deploy';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { getWorkSubdomain } = vi.hoisted(() => ({ getWorkSubdomain: vi.fn() }));

vi.mock('@/app/actions/dashboard/deploy', () => ({
    getWorkSubdomain,
    setWorkSubdomain: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SubdomainManagement } from './SubdomainManagement';

const work = { id: 'work-1' } as Work;

async function renderCard(state: SubdomainState) {
    getWorkSubdomain.mockResolvedValue({ success: true, subdomain: state });
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <SubdomainManagement work={work} />
        </NextIntlClientProvider>,
    );
    return screen.findByLabelText('Change subdomain');
}

describe('SubdomainManagement', () => {
    afterEach(() => cleanup());

    it('a Worker on the member’s own Cloudflare zone shows that zone next to the label', async () => {
        await renderCard({
            subdomain: 'crm',
            fqdn: 'crm.acme.dev',
            url: 'https://crm.acme.dev',
            recordOk: true,
            editable: true,
        });

        expect(screen.getByRole('link', { name: /crm\.acme\.dev/ })).toHaveAttribute(
            'href',
            'https://crm.acme.dev',
        );
        expect(screen.getByText('.acme.dev')).toBeInTheDocument();
        expect(screen.queryByText('.ever.works')).toBeNull();
    });

    it.each([
        ['a live', true],
        ['a waiting', false],
    ])('%s address of digits keeps its order on a page from right to left', async (_, recordOk) => {
        await renderCard({
            subdomain: '2026',
            fqdn: '2026.ever.works',
            url: 'https://2026.ever.works',
            recordOk,
            editable: true,
        });

        expect(screen.getByText('2026.ever.works')).toHaveAttribute('dir', 'ltr');
    });

    it('a Work on the platform zone keeps the platform suffix', async () => {
        await renderCard({
            subdomain: 'my-site',
            fqdn: 'my-site.ever.works',
            url: 'https://my-site.ever.works',
            recordOk: true,
            editable: true,
        });

        expect(screen.getByText('.ever.works')).toBeInTheDocument();
    });

    it('keeps the label in front of its zone on a page from right to left', async () => {
        const field = await renderCard({
            subdomain: 'my-site',
            fqdn: 'my-site.ever.works',
            url: 'https://my-site.ever.works',
            recordOk: true,
            editable: true,
        });

        const address = field.closest('[dir="ltr"]');
        expect(address).toContainElement(screen.getByText('.ever.works'));
    });

    it('gives the address its own line when the button does not fit beside it', async () => {
        const field = await renderCard({
            subdomain: 'crm',
            fqdn: 'crm.customers.harbour-lights.example',
            url: 'https://crm.customers.harbour-lights.example',
            recordOk: true,
            editable: true,
        });

        const address = field.closest('[dir="ltr"]');
        expect(address).toHaveClass('min-w-0', 'flex-1', 'basis-60');
        expect(address?.parentElement).toHaveClass('flex-wrap');
        const zone = screen.getByText('.customers.harbour-lights.example');
        expect(zone).toHaveClass('max-w-1/2', 'wrap-anywhere');
    });

    it('before a label is allocated the suffix is the platform one', async () => {
        await renderCard({
            subdomain: null,
            fqdn: null,
            url: null,
            recordOk: false,
            editable: true,
        });

        expect(screen.getByText('.ever.works')).toBeInTheDocument();
    });
});
