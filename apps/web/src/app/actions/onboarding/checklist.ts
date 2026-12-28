'use server';

import { unstable_rethrow } from 'next/navigation';
import type { ChecklistResponse, OnboardingMilestoneKey } from '@ever-works/contracts/api';
import type { ActionResult } from '@/app/actions/plugins';
import { onboardingAPI } from '@/lib/api/onboarding';

/**
 * AW-20 P2: server actions behind the "Get set up" card on Home and the Help
 * entry that brings it back. Results rather than thrown errors, because the
 * message of a thrown one is hidden in production.
 */
async function answer(
    request: Promise<ChecklistResponse>,
): Promise<ActionResult<ChecklistResponse>> {
    try {
        return { success: true, data: await request };
    } catch (error) {
        unstable_rethrow(error);
        console.error('Failed to reach the setup checklist:', error);
        return { success: false, error: 'Failed to reach the setup checklist' };
    }
}

export async function getChecklist(): Promise<ActionResult<ChecklistResponse>> {
    return answer(onboardingAPI.getChecklist());
}

export async function skipMilestone(
    milestone: OnboardingMilestoneKey,
): Promise<ActionResult<ChecklistResponse>> {
    return answer(onboardingAPI.changeMilestone('skip', milestone));
}

export async function unskipMilestone(
    milestone: OnboardingMilestoneKey,
): Promise<ActionResult<ChecklistResponse>> {
    return answer(onboardingAPI.changeMilestone('unskip', milestone));
}

export async function hideChecklist(): Promise<ActionResult<ChecklistResponse>> {
    return answer(onboardingAPI.changeChecklist('hide'));
}

export async function showChecklist(): Promise<ActionResult<ChecklistResponse>> {
    return answer(onboardingAPI.changeChecklist('show'));
}

export async function dismissChecklist(): Promise<ActionResult<ChecklistResponse>> {
    return answer(onboardingAPI.changeChecklist('dismiss'));
}
