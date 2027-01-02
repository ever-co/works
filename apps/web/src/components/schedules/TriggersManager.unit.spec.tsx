import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { TriggersManager } from './TriggersManager';

const TRIGGER = {
    id: 'trigger-1',
    name: 'Shop orders',
    description: null,
    status: 'active',
    lastFiredAt: null,
    createdAt: '2026-12-01T09:00:00.000Z',
};

vi.mock('@/app/actions/dashboard/inbound-triggers', () => ({
    listInboundTriggersAction: () => Promise.resolve({ success: true, data: [TRIGGER] }),
    rotateInboundTriggerSecretAction: () =>
        Promise.resolve({ success: true, data: { trigger: TRIGGER, secret: 'bench-secret' } }),
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));

const messages = localeMessages('ar') as {
    dashboard: { triggers: { actions: { rotate: string } } };
};

/** On an Arabic page a long address is otherwise cut at its start, and the command loses its line ends. */
it('shows the address, the secret and the command from left to right on an Arabic page', async () => {
    render(
        <NextIntlClientProvider locale="ar" messages={localeMessages('ar')}>
            <TriggersManager />
        </NextIntlClientProvider>,
    );
    fireEvent.click(
        await screen.findByRole('button', { name: messages.dashboard.triggers.actions.rotate }),
    );

    const secret = await screen.findByText('bench-secret');
    const address = screen.getByText(/\/api\/inbound-triggers\/trigger-1\/fire$/);
    const command = screen.getByText(/openssl dgst -sha256/);

    for (const value of [secret, address, command]) {
        expect(value.closest('[dir]')).toHaveAttribute('dir', 'ltr');
    }
});
