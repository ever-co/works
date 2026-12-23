import { NextRequest, NextResponse } from 'next/server';
import { rememberLanguage } from '@/lib/account/remember-language';
import { configuredPublicOrigin } from '@/lib/public-origin';

/**
 * `POST /api/me/language`: keeps the language a person switched to on their own account.
 *
 * A route handler and not a Server Action: the router waits for a Server Action before
 * it shows the next page, so the switch itself would wait for the API.
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

function siteOrigin(request: NextRequest): string | null {
    const configured = configuredPublicOrigin();
    if (configured !== null) {
        return configured;
    }
    if (process.env.NODE_ENV === 'production') {
        return null;
    }
    return request.nextUrl.origin;
}

/** Only this site's own pages, sending JSON, which a page elsewhere cannot do without asking first. */
function comesFromThisSite(request: NextRequest): boolean {
    const origin = siteOrigin(request);
    const sameOrigin = origin !== null && request.headers.get('origin') === origin;
    const contentType = request.headers.get('content-type') ?? '';
    const sendsJson = contentType.split(';')[0].trim().toLowerCase() === 'application/json';
    return sameOrigin && sendsJson;
}

async function localeOf(request: NextRequest): Promise<unknown> {
    try {
        const body: unknown = await request.json();
        if (body && typeof body === 'object') {
            return (body as { locale?: unknown }).locale;
        }
        return null;
    } catch {
        return null;
    }
}

export async function POST(request: NextRequest) {
    if (!comesFromThisSite(request)) {
        return new NextResponse(null, { status: 403, headers: NO_STORE });
    }
    await rememberLanguage(await localeOf(request));
    return new NextResponse(null, { status: 204, headers: NO_STORE });
}
