import { serverAnswersAction } from '@/app/actions/server-answers';

let isAsking = false;

/**
 * For a page that reloads itself by a timer. A reload without an answer would put the error page in
 * its place, with everything typed on it gone, so the reload is left out then. The timer tries again.
 */
export async function refreshWhenServerAnswers(refresh: () => void): Promise<void> {
    if (isAsking) return;
    isAsking = true;
    const answers = await serverAnswersAction().catch(() => false);
    isAsking = false;
    if (answers) refresh();
}
