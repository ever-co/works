'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import type { PackableSkill, SkillPackageProblem } from '@/lib/api/skill-package-client';
import { ROUTES } from '@/lib/constants';
import { isolateLeftToRight } from '@/lib/utils/bidi';

interface SkillPackageRowProps {
    skill: PackableSkill;
    chosen: boolean;
    /** The name the Skill takes in the package, when it cannot keep its own. */
    packageName?: string;
    problem?: SkillPackageProblem;
    onToggle: (id: string) => void;
    onRename: (id: string, name: string) => void;
}

function useProblemText() {
    const t = useTranslations('dashboard.skillPackage.problem');
    return (problem: SkillPackageProblem): string => {
        const detail = isolateLeftToRight(problem.detail ?? '');
        const name = isolateLeftToRight(problem.name ?? '');
        switch (problem.reason) {
            case 'name_refused':
                return t('nameRefused', { name });
            case 'name_repeated':
                return t('nameRepeated', { name });
            case 'description_missing':
                return t('descriptionMissing');
            case 'description_too_long':
                return t('descriptionTooLong', { max: problem.detail ?? '' });
            case 'tools_unusable':
                return t('toolsUnusable', { tools: detail });
            case 'file_unreadable':
                return t('fileUnreadable', { files: detail });
        }
    };
}

function ProblemNote({
    problem,
    onRename,
}: {
    problem: SkillPackageProblem;
    onRename: (id: string, name: string) => void;
}) {
    const t = useTranslations('dashboard.skillPackage');
    const problemText = useProblemText();
    const { skillId, suggestion } = problem;

    return (
        <div className="ms-6 mt-1 space-y-1.5" role="alert">
            <p className="text-xs text-danger">{problemText(problem)}</p>
            {suggestion && (
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onRename(skillId, suggestion)}
                >
                    {t('useName', { name: isolateLeftToRight(suggestion) })}
                </Button>
            )}
            {!suggestion && (
                <Link
                    href={ROUTES.DASHBOARD_SKILL(skillId)}
                    className="inline-block text-xs text-primary hover:underline"
                >
                    {t('openSkill')}
                </Link>
            )}
        </div>
    );
}

export function SkillPackageRow({
    skill,
    chosen,
    packageName,
    problem,
    onToggle,
    onRename,
}: SkillPackageRowProps) {
    const t = useTranslations('dashboard.skillPackage');

    return (
        <li className="px-3 py-2">
            <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                    type="checkbox"
                    checked={chosen}
                    onChange={() => onToggle(skill.id)}
                    className="mt-0.5 w-3.5 h-3.5 shrink-0 rounded border-border dark:border-border-dark text-primary focus:ring-primary"
                />
                <span className="min-w-0">
                    <span className="block text-xs font-medium text-text dark:text-text-dark break-words">
                        {skill.title}
                    </span>
                    <span
                        dir="ltr"
                        className="block text-[11px] font-mono text-text-muted dark:text-text-muted-dark break-all text-start"
                    >
                        {skill.slug}
                    </span>
                    {packageName && (
                        <span className="block text-[11px] text-text-secondary dark:text-text-secondary-dark break-words">
                            {t('packedAs', { name: isolateLeftToRight(packageName) })}
                        </span>
                    )}
                </span>
            </label>
            {problem && chosen && <ProblemNote problem={problem} onRename={onRename} />}
        </li>
    );
}
