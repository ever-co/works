'use server';

import { unstable_rethrow } from 'next/navigation';
import { getAuthFromCookie } from '@/lib/auth';

/** Whether the API answers right now. That the session has ended is an answer too. */
export async function serverAnswersAction(): Promise<boolean> {
    try {
        await getAuthFromCookie();
        return true;
    } catch (error) {
        unstable_rethrow(error);
        return false;
    }
}
