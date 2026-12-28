import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth/cookies', () => ({ getAuthAccessCookie: vi.fn(async () => 'fake-jwt') }));
vi.mock('@/lib/constants', () => ({ API_URL: 'http://api.example' }));

import { GET, POST } from './route';

const URL_UNDER_TEST = 'http://web.example/api/skills/package';

function request(method: 'GET' | 'POST', body?: unknown) {
    return new NextRequest(URL_UNDER_TEST, {
        method,
        headers: { 'x-ever-workspace': 'personal' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

function skillPage(from: number, count: number, total: number) {
    const data = Array.from({ length: count }, (_, index) => ({
        id: `skill-${from + index}`,
        title: `Skill ${from + index}`,
        slug: `skill-${from + index}`,
        instructionsMd: 'private text the list does not need',
    }));
    return Response.json({ data, meta: { total } });
}

describe('/api/skills/package', () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        process.env.WEB_URL = 'http://web.example';
        fetchMock.mockReset();
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('lists every skill of the workspace across pages', async () => {
        fetchMock.mockResolvedValueOnce(skillPage(0, 200, 201));
        fetchMock.mockResolvedValueOnce(skillPage(200, 1, 201));

        const { skills } = await (await GET(request('GET'))).json();

        expect(skills).toHaveLength(201);
        expect(skills[200]).toEqual({ id: 'skill-200', title: 'Skill 200', slug: 'skill-200' });
    });

    it('does not cut the list of a large workspace', async () => {
        fetchMock.mockImplementation(async (url: string) => {
            const offset = Number(new URL(url).searchParams.get('offset'));
            return skillPage(offset, Math.min(200, 1201 - offset), 1201);
        });

        const { skills } = await (await GET(request('GET'))).json();

        expect(skills).toHaveLength(1201);
        expect(skills[1200].id).toBe('skill-1200');
    });

    it('passes the zip through, and a refusal with its reason', async () => {
        const disposition = 'attachment; filename="maya.zip"';
        fetchMock.mockResolvedValueOnce(
            new Response('zip', { headers: { 'content-disposition': disposition } }),
        );
        const body = { name: 'maya', skills: [{ id: 'skill-1' }] };

        const packed = await POST(request('POST', body));
        expect(packed.headers.get('content-type')).toBe('application/zip');
        expect(packed.headers.get('content-disposition')).toBe(disposition);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('http://api.example/agent-plugins/export');
        expect(JSON.parse(init.body)).toEqual(body);

        const refusal = { code: 'skill_package_name_refused', suggestion: 'maya' };
        fetchMock.mockResolvedValueOnce(Response.json(refusal, { status: 400 }));
        const refused = await POST(request('POST', body));
        expect(refused.status).toBe(400);
        expect(await refused.json()).toEqual(refusal);
    });
});
