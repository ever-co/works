import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getFreshProfile: vi.fn(), forgotPassword: vi.fn() }));

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/api/auth', () => ({ authAPI: { getFreshProfile: mocks.getFreshProfile } }));
vi.mock('./auth', () => ({ forgotPassword: mocks.forgotPassword }));

import { sendMyPasswordLink } from './password-link';

describe('sendMyPasswordLink', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('mails the address of the account and names it', async () => {
        mocks.getFreshProfile.mockResolvedValue({ email: 'marie@example.com' });
        mocks.forgotPassword.mockResolvedValue({ success: true });

        await expect(sendMyPasswordLink()).resolves.toEqual({
            success: true,
            email: 'marie@example.com',
        });
        expect(mocks.forgotPassword).toHaveBeenCalledWith('marie@example.com');
    });

    it('mails nobody when the person is not signed in any more', async () => {
        mocks.getFreshProfile.mockRejectedValue(new Error('Unauthorized'));

        await expect(sendMyPasswordLink()).resolves.toEqual({
            success: false,
            error: 'forgotPasswordFailed',
        });
        expect(mocks.forgotPassword).not.toHaveBeenCalled();
    });

    it('says so when the mail could not be asked for', async () => {
        mocks.getFreshProfile.mockResolvedValue({ email: 'marie@example.com' });
        mocks.forgotPassword.mockResolvedValue({ success: false, error: 'x' });

        await expect(sendMyPasswordLink()).resolves.toMatchObject({ success: false });
    });
});
