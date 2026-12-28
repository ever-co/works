import { NextResponse } from 'next/server';
import { bffProxy } from '@/lib/api/bff-proxy';
import type { PackableSkill } from '@/lib/api/skill-package-client';
import { API_URL } from '@/lib/constants';

const PAGE_SIZE = 200;
const MAX_PAGES = 5;
const FALLBACK_DISPOSITION = 'attachment; filename="skills.zip"';

interface SkillPage {
    data: PackableSkill[];
    meta: { total: number };
}

function toPackable({ id, title, slug }: PackableSkill): PackableSkill {
    return { id, title, slug };
}

/** Every Skill of the workspace, so the list is not cut at the shelf's page or filters. */
export const GET = bffProxy(async ({ headers }) => {
    const skills: PackableSkill[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const query = `limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}&sort=name`;
        const upstream = await fetch(`${API_URL}/skills?${query}`, { headers, cache: 'no-store' });
        if (!upstream.ok) {
            return NextResponse.json({ error: 'Request failed' }, { status: upstream.status });
        }
        const body = (await upstream.json()) as SkillPage;
        skills.push(...body.data.map(toPackable));
        const isLastPage = body.data.length === 0 || skills.length >= body.meta.total;
        if (isLastPage) break;
    }
    return NextResponse.json({ skills });
});

function safeDisposition(upstream: Response): string {
    const disposition = upstream.headers.get('content-disposition');
    if (!disposition) return FALLBACK_DISPOSITION;
    if (/[\r\n]/.test(disposition)) return FALLBACK_DISPOSITION;
    return disposition;
}

/** Builds the package. A refusal keeps the platform's answer, which says what to change. */
export const POST = bffProxy(async ({ request, headers }) => {
    headers.set('Content-Type', 'application/json');
    headers.set('Accept', 'application/zip, application/json');
    const upstream = await fetch(`${API_URL}/agent-plugins/export`, {
        method: 'POST',
        headers,
        body: await request.text(),
        cache: 'no-store',
    });
    if (!upstream.ok) {
        const body = await upstream.json().catch(() => ({ error: 'Request failed' }));
        return NextResponse.json(body, { status: upstream.status });
    }
    return new Response(upstream.body, {
        status: 200,
        headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': safeDisposition(upstream),
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
        },
    });
});
