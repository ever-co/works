import 'server-only';
import { API_URL } from '@/lib/constants';

/** The cap `./app-launcher.ts` uses: a slow API must not hold up a page. */
const PROJECT_WORKS_BUDGET_MS = 1500;

/**
 * Whether this installation creates Projects (`EVER_WORKS_PROJECT_WORKS_ENABLED` on the API).
 *
 * Asked over HTTP and not read from this process: the web and the API are deployed apart, and a
 * second copy of the switch would one day offer a form the API refuses. Anything but a clear yes
 * is a no, so a Project is never offered where it cannot be created. Never throws.
 */
export async function isProjectWorksEnabled(): Promise<boolean> {
    try {
        const response = await fetch(`${API_URL}/config`, {
            cache: 'no-store',
            signal: AbortSignal.timeout(PROJECT_WORKS_BUDGET_MS),
        });
        if (!response.ok) return false;

        const body = (await response.json()) as {
            features?: { projectWorksEnabled?: unknown };
        };
        return body.features?.projectWorksEnabled === true;
    } catch {
        return false;
    }
}
