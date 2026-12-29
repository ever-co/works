'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { workProposalsAPI } from '@/lib/api/work-proposals';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/** The settings page shows the switch, Home shows what it does to "Suggest more". */
const PAGES_WITH_IDEA_RESEARCH = [
    '/[locale]/(dashboard)/settings/work-agent',
    '/[locale]/(dashboard)/(home)',
];

/** Turns the research about the signed-in person on or off. The answer is what was stored. */
export async function updateIdeaResearchAction(isOn: boolean): Promise<{ isOn: boolean }> {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const saved = await workProposalsAPI.updateResearchPreference(!isOn);
    for (const page of PAGES_WITH_IDEA_RESEARCH) {
        revalidatePath(page, 'page');
    }
    return { isOn: !saved.optOut };
}
