import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { previewMock } = vi.hoisted(() => ({ previewMock: vi.fn() }));

vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getLocale: () => Promise.resolve('en'),
        getTranslations: (namespace: string) =>
            Promise.resolve(
                createTranslator({
                    locale: 'en',
                    messages: localeMessages('en'),
                    namespace,
                } as never),
            ),
    };
});
vi.mock('server-only', () => ({}));
vi.mock('@/lib/api/org-invite', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/api/org-invite')>()),
    orgInviteAPI: { preview: previewMock },
}));
vi.mock('@/components/org-invite/OrgInviteForm', () => ({ OrgInviteForm: () => null }));

import OrgInvitePage from './page';

/** The light-mode secondary grey is too dark for the dark card (about 2.4:1). */
const SECONDARY_TEXT = '[class~="text-text-secondary"]';
const DARK_SECONDARY_TEXT = 'dark:text-text-secondary-dark';

async function greyLines() {
    const page = await OrgInvitePage({ params: Promise.resolve({ token: 'a'.repeat(64) }) });
    const { container } = render(page);
    return [...container.querySelectorAll(SECONDARY_TEXT)];
}

describe('OrgInvitePage grey text in dark mode', () => {
    beforeEach(() => {
        previewMock.mockReset();
    });

    afterEach(() => {
        cleanup();
    });

    it('gives the address and the expiry of an invitation the dark token', async () => {
        previewMock.mockResolvedValue({
            organizationName: 'Acme Labs',
            invitedEmailMasked: 'i**@example.com',
            expiresAt: '2026-12-31T00:00:00.000Z',
        });

        const lines = await greyLines();

        expect(lines).toHaveLength(2);
        for (const line of lines) expect(line).toHaveClass(DARK_SECONDARY_TEXT);
    });

    it('gives the reason an invitation is unavailable the dark token', async () => {
        previewMock.mockRejectedValue(new Error('invitation_expired'));

        const [reason] = await greyLines();

        expect(screen.getByTestId('org-invite-error')).toContainElement(reason as HTMLElement);
        expect(reason).toHaveClass(DARK_SECONDARY_TEXT);
    });
});
