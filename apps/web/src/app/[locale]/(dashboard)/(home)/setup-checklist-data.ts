import 'server-only';

import { HOME_BLOCK_BUDGET_MS } from '@ever-works/contracts';
import type { InitialChecklist } from '@/components/get-started/use-setup-checklist';
import { onboardingAPI } from '@/lib/api/onboarding';

/**
 * The first read of the "Get set up" card (AW-20), within the time one block of
 * the morning read gets. The first check of a new person asks their AI provider,
 * which can take longer: the page then goes out without an answer (`undefined`)
 * and the card asks again from the browser. `null`: it could not be read.
 */
export async function getSetupChecklist(): Promise<InitialChecklist> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const outOfTime = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), HOME_BLOCK_BUDGET_MS);
    });
    try {
        const answer = onboardingAPI.getChecklist().then((checklist) => checklist ?? null);
        return await Promise.race([answer, outOfTime]);
    } catch (error) {
        console.error('[dashboard] Get set up: GET /api/onboarding/checklist failed', error);
        return null;
    } finally {
        clearTimeout(timer);
    }
}
