'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { TargetSkill } from '@/lib/api/skills';
import { ROUTES } from '@/lib/constants';

/** Name, version and description of an attached Skill, and why no run uses it when that is so. */
export function TargetSkillTitle({ skill }: { skill: TargetSkill }) {
    const t = useTranslations('dashboard.workSkills');
    const isSwitchedOff = skill.cardState === 'disabled';
    const isWaitingForReview = skill.cardState === 'needs_review';

    return (
        <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
                <Link
                    href={ROUTES.DASHBOARD_SKILL(skill.id)}
                    dir="auto"
                    className="max-w-full truncate text-sm font-medium text-text hover:underline dark:text-text-dark"
                >
                    {skill.title}
                </Link>
                <span className="font-mono text-xs text-text-muted dark:text-text-muted-dark">
                    v{skill.version}
                </span>
            </div>
            <p
                dir="auto"
                className="mt-0.5 line-clamp-2 text-xs text-text-muted dark:text-text-muted-dark"
            >
                {skill.description}
            </p>
            {isSwitchedOff && <NotUsed text={t('switchedOff')} />}
            {isWaitingForReview && <NotUsed text={t('waitingForReview')} />}
        </div>
    );
}

function NotUsed({ text }: { text: string }) {
    return <p className="mt-1 text-xs text-warning">{text}</p>;
}
