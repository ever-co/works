import { unstable_isUnrecognizedActionError } from 'next/navigation';
import { serverAnswersAction } from '@/app/actions/server-answers';

let isAsking = false;

/**
 * A new version of the web app doesn't know the actions of a page that was opened before it. That is
 * an answer too: the reload then brings the new version.
 */
function isAnswerOfNewVersion(error: unknown): boolean {
    return unstable_isUnrecognizedActionError(error);
}

/**
 * For a page that reloads itself by a timer. A reload without an answer would put the error page in
 * its place, with everything typed on it gone, so the reload is left out then. The timer tries again.
 */
export async function refreshWhenServerAnswers(refresh: () => void): Promise<void> {
    if (isAsking) return;
    isAsking = true;
    const answers = await serverAnswersAction().catch(isAnswerOfNewVersion);
    isAsking = false;
    if (answers) refresh();
}
