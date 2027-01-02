import { NextResponse } from 'next/server';
import { API_URL } from '@/lib/constants';
import { bffProxy } from '@/lib/api/bff-proxy';

/**
 * Same-origin proxy for `GET /api/works/website-templates`: the Website
 * Templates the signed-in person may build a Work with. `/new` reads it when a
 * Work kind is picked, so the page itself does not wait for the catalog.
 */
export const GET = bffProxy(async ({ headers }) => {
    const upstream = await fetch(`${API_URL}/works/website-templates`, {
        method: 'GET',
        headers,
        cache: 'no-store',
    });
    if (!upstream.ok) {
        return NextResponse.json(
            { error: 'Failed to fetch website templates' },
            { status: upstream.status },
        );
    }
    return NextResponse.json(await upstream.json());
});
