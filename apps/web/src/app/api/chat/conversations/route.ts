import { NextResponse } from 'next/server';
import { z } from 'zod';
import { bffProxy } from '@/lib/api/bff-proxy';
import { conversationsAPI } from '@/lib/api/conversations';
import { ApiResponseError } from '@/lib/api/server-api';

/** The three facts the Server Action takes. The API checks their length. */
const newConversation = z.object({
    providerId: z.string().optional(),
    title: z.string().optional(),
    model: z.string().optional(),
});

/**
 * Creates the conversation of a new chat, like the Server Action `createConversation`.
 * The browser runs the Server Actions of a page one after the other, so there the first
 * message had to wait for everything the page was still loading. A request to this address
 * goes out at once.
 */
export const POST = bffProxy(async ({ request }) => {
    const body = newConversation.safeParse(await request.json().catch(() => null));
    if (!body.success) {
        return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    try {
        return NextResponse.json(await conversationsAPI.create(body.data), { status: 201 });
    } catch (error) {
        if (!(error instanceof ApiResponseError)) throw error;
        // The code decides which notice the browser shows, so it travels as the API wrote it.
        const refusal = error.details ?? { code: error.code, message: error.message };
        return NextResponse.json(refusal, { status: error.statusCode });
    }
});
