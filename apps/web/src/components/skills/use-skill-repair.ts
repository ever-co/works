'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { SkillOpenRepair } from '@ever-works/contracts';
import { repairSkillAction, type SkillRepairRefusal } from '@/app/actions/skills';
import type { RepairSkillInput, SkillReadiness, SkillRepairAnswer } from '@/lib/api/skills';

const REFUSAL_KEYS = {
    alreadyAttached: 'alreadyAttached',
    nothingToRepair: 'nothingToRepair',
    notAllowed: 'notAllowed',
    notFound: 'notFound',
    tooMany: 'tooMany',
} as const satisfies Record<SkillRepairRefusal, string>;

export interface SkillRepairCallbacks {
    /** The Skill as it is after the repair. */
    onRepaired: (readiness: SkillReadiness) => void;
    /** An Agent is on it already, asked in another tab or on another device. */
    onAlreadyOpen?: (openRepair: SkillOpenRepair) => void;
}

/** One repair at a time. Answers with null when it did not happen; `error` then says why. */
export function useSkillRepair(
    skillId: string,
    { onRepaired, onAlreadyOpen }: SkillRepairCallbacks,
) {
    const t = useTranslations('dashboard.skillsPage.repair');
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [openRepair, setOpenRepair] = useState<SkillOpenRepair | null>(null);

    const request = async (input: RepairSkillInput): Promise<SkillRepairAnswer | null> => {
        const result = await repairSkillAction(skillId, input);
        if (result.success) {
            onRepaired(result.repair.readiness);
            return result.repair;
        }
        if (result.reason !== 'repairInProgress') {
            setError(t(REFUSAL_KEYS[result.reason]));
            return null;
        }
        if (!result.openRepair) {
            setError(t('alreadyOpen'));
            return null;
        }
        setOpenRepair(result.openRepair);
        onAlreadyOpen?.(result.openRepair);
        return null;
    };

    const repair = async (input: RepairSkillInput): Promise<SkillRepairAnswer | null> => {
        setError(null);
        setIsBusy(true);
        try {
            return await request(input);
        } catch {
            setError(t('failed'));
            return null;
        } finally {
            setIsBusy(false);
        }
    };

    return { isBusy, error, openRepair, repair };
}
