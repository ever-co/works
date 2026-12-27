import type { NextRequest } from 'next/server';
import { relaySharedViewAnswer, requestPublishedBoard } from '@/lib/api/public-shared-view';

/** Public. The live board of a published view, for the view session in the `Authorization` header. */
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    const authorization = request.headers.get('authorization') ?? '';
    return relaySharedViewAnswer(requestPublishedBoard(authorization));
}
