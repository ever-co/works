'use client';

import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import type { SkillOpenRepair } from '@ever-works/contracts';
import { useRelativeTimeText } from '@/components/ui/show-datetime';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';

/** Who repairs a Skill, and since when. */
export function useOpenRepairText(): (openRepair: SkillOpenRepair) => string {
    const t = useTranslations('dashboard.skillsPage.repair');
    const relativeTimeText = useRelativeTimeText();
    return ({ agentName, openedAt }) => {
        const who = agentName ? t('fixing', { agentName }) : t('fixingUnnamed');
        const ago = relativeTimeText(openedAt);
        if (!ago) return who;
        return `${who} ${t('openedAgo', { ago })}`;
    };
}

/** Stands in the place of the repair buttons while an Agent is on it. */
export function SkillOpenRepairNote({ openRepair }: { openRepair: SkillOpenRepair }) {
    const t = useTranslations('dashboard.skillsPage.repair');
    const openRepairText = useOpenRepairText();
    return (
        <div
            data-testid="skill-open-repair"
            className="rounded-md border border-info/30 bg-info/10 px-2.5 py-1.5 text-xs"
        >
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-1.5 font-medium text-info">
                    <Loader2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t('inProgress')}
                </span>
                <Link
                    href={ROUTES.DASHBOARD_TASK(openRepair.taskId)}
                    className="text-info underline underline-offset-2"
                >
                    {t('openTask')}
                </Link>
            </div>
            <p
                dir="auto"
                className="mt-1 break-words text-text-secondary dark:text-text-secondary-dark"
            >
                {openRepairText(openRepair)}
            </p>
        </div>
    );
}
