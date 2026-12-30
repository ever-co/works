import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { rememberLanguageMock, rememberLanguagePatientlyMock } = vi.hoisted(() => ({
    rememberLanguageMock: vi.fn(),
    rememberLanguagePatientlyMock: vi.fn(),
}));

vi.mock('@/lib/account/remember-language', () => ({
    rememberLanguage: rememberLanguageMock,
    rememberLanguagePatiently: rememberLanguagePatientlyMock,
}));

import { POST } from './route';

const SITE = 'https://app.example.test';
const URL_OF_ROUTE = `${SITE}/api/me/language`;

function request(headers: Record<string, string>, body: string): NextRequest {
    return new NextRequest(URL_OF_ROUTE, { method: 'POST', headers, body });
}

const FROM_THIS_SITE = { origin: SITE, 'content-type': 'application/json' };

beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_WEB_URL', SITE);
    vi.stubEnv('WEB_URL', SITE);
    rememberLanguageMock.mockReset();
    rememberLanguageMock.mockResolvedValue(false);
    rememberLanguagePatientlyMock.mockReset();
    rememberLanguagePatientlyMock.mockResolvedValue(false);
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe('POST /api/me/language', () => {
    it('keeps the language a page of this site sends', async () => {
        const response = await POST(request(FROM_THIS_SITE, JSON.stringify({ locale: 'de' })));
        expect(response.status).toBe(204);
        expect(rememberLanguageMock).toHaveBeenCalledWith('de');
        expect(rememberLanguagePatientlyMock).not.toHaveBeenCalled();
    });

    it('answers 202 when the API was too slow, so the page can try again', async () => {
        rememberLanguageMock.mockResolvedValueOnce(true);
        const response = await POST(request(FROM_THIS_SITE, JSON.stringify({ locale: 'de' })));
        expect(response.status).toBe(202);
    });

    it('gives a second try more time, until the page ends the request', async () => {
        const second = request(FROM_THIS_SITE, JSON.stringify({ locale: 'de', waitLonger: true }));
        const response = await POST(second);
        expect(response.status).toBe(204);
        expect(rememberLanguagePatientlyMock).toHaveBeenCalledWith('de', second.signal);
        expect(rememberLanguageMock).not.toHaveBeenCalled();
    });

    it('refuses a page of another site, and a form that is not JSON', async () => {
        const elsewhere = { ...FROM_THIS_SITE, origin: 'https://elsewhere.example' };
        const form = { ...FROM_THIS_SITE, 'content-type': 'text/plain' };
        const noOrigin = { 'content-type': 'application/json' };
        const body = JSON.stringify({ locale: 'de' });
        expect((await POST(request(elsewhere, body))).status).toBe(403);
        expect((await POST(request(form, body))).status).toBe(403);
        expect((await POST(request(noOrigin, body))).status).toBe(403);
        expect(rememberLanguageMock).not.toHaveBeenCalled();
    });

    it('answers a body it cannot read without failing', async () => {
        const response = await POST(request(FROM_THIS_SITE, 'not json'));
        expect(response.status).toBe(204);
        expect(rememberLanguageMock).toHaveBeenCalledWith(null);
    });
});
