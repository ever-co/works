import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { updateLanguageMock, getAuthFromRequestMock } = vi.hoisted(() => ({
    updateLanguageMock: vi.fn(),
    getAuthFromRequestMock: vi.fn(),
}));

vi.mock('@/lib/api/auth', () => ({ authAPI: { updateLanguage: updateLanguageMock } }));
vi.mock('@/lib/auth', () => ({ getAuthFromRequest: getAuthFromRequestMock }));

import { SAVE_TIME_LIMIT_MS, rememberLanguage } from './remember-language';

const SIGNED_IN = { isAuthenticated: true, isExpired: false, isOpaqueToken: false };
const SIGNED_OUT = { isAuthenticated: false, isExpired: false, isOpaqueToken: false };

beforeEach(() => {
    updateLanguageMock.mockReset();
    updateLanguageMock.mockResolvedValue({});
    getAuthFromRequestMock.mockReset();
    getAuthFromRequestMock.mockResolvedValue(SIGNED_IN);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('rememberLanguage', () => {
    it('keeps the language on the signed-in account', async () => {
        await rememberLanguage('de');
        expect(updateLanguageMock).toHaveBeenCalledWith('de', expect.any(AbortSignal));
    });

    it('stores nothing without a session, or with an expired one', async () => {
        getAuthFromRequestMock.mockResolvedValueOnce(SIGNED_OUT);
        await rememberLanguage('de');
        getAuthFromRequestMock.mockResolvedValueOnce({ ...SIGNED_IN, isExpired: true });
        await rememberLanguage('de');
        expect(updateLanguageMock).not.toHaveBeenCalled();
    });

    it('stores nothing for a language the web app does not have', async () => {
        await rememberLanguage('xx');
        await rememberLanguage(42);
        expect(getAuthFromRequestMock).not.toHaveBeenCalled();
        expect(updateLanguageMock).not.toHaveBeenCalled();
    });

    it('never fails when the save does', async () => {
        updateLanguageMock.mockRejectedValueOnce(new Error('API down'));
        await expect(rememberLanguage('fr')).resolves.toBeUndefined();
    });

    it('gives up the request when the API does not answer in time', async () => {
        const controller = new AbortController();
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
        updateLanguageMock.mockImplementationOnce(
            (_locale: string, signal: AbortSignal) =>
                new Promise((_resolve, reject) => {
                    signal.addEventListener('abort', () => reject(signal.reason));
                }),
        );
        const saving = rememberLanguage('ja');
        await vi.waitFor(() => expect(updateLanguageMock).toHaveBeenCalled());
        controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
        await expect(saving).resolves.toBeUndefined();
        expect(timeout).toHaveBeenCalledWith(SAVE_TIME_LIMIT_MS);
        expect(updateLanguageMock).toHaveBeenCalledWith('ja', controller.signal);
    });
});
