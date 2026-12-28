import type { NextRequest } from 'next/server';
import { relaySharedViewAnswer, requestSharedViewSession } from '@/lib/api/public-shared-view';

/**
 * Public. The page behind a share link renews its view session here. A route handler and not a
 * server action: in development Next.js logs the arguments of every action, and the token is one.
 */
export const dynamic = 'force-dynamic';

async function tokenOf(request: NextRequest): Promise<string> {
    try {
        const body: unknown = await request.json();
        const token = (body as { token?: unknown } | null)?.token;
        if (typeof token !== 'string') return '';
        return token;
    } catch {
        return '';
    }
}

export async function POST(request: NextRequest) {
    const token = await tokenOf(request);
    return relaySharedViewAnswer(requestSharedViewSession(token));
}
