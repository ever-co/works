import { beforeEach, describe, expect, it, vi } from 'vitest';

const { updateProfileMock, getAuthFromRequestMock } = vi.hoisted(() => ({
    updateProfileMock: vi.fn(),
    getAuthFromRequestMock: vi.fn(),
}));

vi.mock('@/lib/api/auth', () => ({ authAPI: { updateProfile: updateProfileMock } }));
vi.mock('@/lib/auth', () => ({ getAuthFromRequest: getAuthFromRequestMock }));

import { rememberLanguage } from './language';

const SIGNED_IN = { isAuthenticated: true, isExpired: false, isOpaqueToken: false };
const SIGNED_OUT = { isAuthenticated: false, isExpired: false, isOpaqueToken: false };

beforeEach(() => {
    updateProfileMock.mockReset();
    updateProfileMock.mockResolvedValue({});
    getAuthFromRequestMock.mockReset();
    getAuthFromRequestMock.mockResolvedValue(SIGNED_IN);
});

describe('rememberLanguage', () => {
    it('keeps the language on the signed-in account', async () => {
        await rememberLanguage('de');
        expect(updateProfileMock).toHaveBeenCalledWith({ locale: 'de' });
    });

    it('stores nothing without a session, or with an expired one', async () => {
        getAuthFromRequestMock.mockResolvedValueOnce(SIGNED_OUT);
        await rememberLanguage('de');
        getAuthFromRequestMock.mockResolvedValueOnce({ ...SIGNED_IN, isExpired: true });
        await rememberLanguage('de');
        expect(updateProfileMock).not.toHaveBeenCalled();
    });

    it('stores nothing for a language the web app does not have', async () => {
        await rememberLanguage('xx');
        expect(getAuthFromRequestMock).not.toHaveBeenCalled();
        expect(updateProfileMock).not.toHaveBeenCalled();
    });

    it('never fails the switch when the save does', async () => {
        updateProfileMock.mockRejectedValueOnce(new Error('API down'));
        await expect(rememberLanguage('fr')).resolves.toBeUndefined();
    });
});
