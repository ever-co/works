import { NextRequest, NextResponse } from 'next/server';
import { rememberLanguage, rememberLanguagePatiently } from '@/lib/account/remember-language';
import { configuredPublicOrigin } from '@/lib/public-origin';

/**
 * `POST /api/me/language`: keeps the language a person switched to on their own account.
 *
 * A route handler and not a Server Action: the router waits for a Server Action before
 * it shows the next page, so the switch itself would wait for the API.
 *
 * Answers 204, or 202 when the API took too long: the language is not stored then, and the
 * page sends it once more with `waitLonger`.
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

interface LanguageChoice {
    locale?: unknown;
    waitLonger?: unknown;
}

async function choiceOf(request: NextRequest): Promise<LanguageChoice> {
    try {
        const body: unknown = await request.json();
        if (body && typeof body === 'object') {
            return body;
        }
        return { locale: null };
    } catch {
        return { locale: null };
    }
}

export async function POST(request: NextRequest) {
    if (!comesFromThisSite(request)) {
        return new NextResponse(null, { status: 403, headers: NO_STORE });
    }
    const { locale, waitLonger } = await choiceOf(request);
    let wasTooSlow: boolean;
    if (waitLonger === true) {
        wasTooSlow = await rememberLanguagePatiently(locale, request.signal);
    } else {
        wasTooSlow = await rememberLanguage(locale);
    }
    const status = wasTooSlow ? 202 : 204;
    return new NextResponse(null, { status, headers: NO_STORE });
}
