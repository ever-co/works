'use client';

import { useRef, useState, useTransition, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    buildSkillPackage,
    type PackableSkill,
    type PackageSkillChoice,
    type SkillPackageProblem,
    type SkillPackageRefusal,
} from '@/lib/api/skill-package-client';
import { isolateLeftToRight } from '@/lib/utils/bidi';
import { saveBlob } from '@/lib/utils/save-blob';
import { SkillPackageRow } from './SkillPackageRow';

const DEFAULT_NAME = 'my-skills';
const MAX_SKILLS = 100;

interface SkillPackageFormProps {
    skills: PackableSkill[];
    onClose: () => void;
}

function matches(skill: PackableSkill, search: string): boolean {
    const wanted = search.trim().toLowerCase();
    const titleMatches = skill.title.toLowerCase().includes(wanted);
    return titleMatches || skill.slug.includes(wanted);
}

function problemsById(refusal: SkillPackageRefusal | null): Map<string, SkillPackageProblem> {
    if (refusal?.kind !== 'skills') return new Map();
    return new Map(refusal.problems.map((problem) => [problem.skillId, problem]));
}

function withoutProblem(
    refusal: SkillPackageRefusal | null,
    skillId: string,
): SkillPackageRefusal | null {
    if (refusal?.kind !== 'skills') return refusal;
    const problems = refusal.problems.filter((problem) => problem.skillId !== skillId);
    if (problems.length === 0) return null;
    return { kind: 'skills', problems };
}

/** Refused skills come first, whatever the search says: each of them holds up the download. */
function shownSkills(
    skills: PackableSkill[],
    search: string,
    problems: Map<string, SkillPackageProblem>,
): PackableSkill[] {
    const refused = skills.filter((skill) => problems.has(skill.id));
    const others = skills.filter((skill) => !problems.has(skill.id) && matches(skill, search));
    return [...refused, ...others];
}

function useSummaryText() {
    const t = useTranslations('dashboard.skillPackage');
    return (refusal: SkillPackageRefusal | null): string | null => {
        switch (refusal?.kind) {
            case 'skills':
                return t('skillsRefused');
            case 'tooLarge':
                return t('tooLarge', { max: refusal.limitMb });
            case 'failed':
                return t('failed');
            default:
                return null;
        }
    };
}

export function SkillPackageForm({ skills, onClose }: SkillPackageFormProps) {
    const t = useTranslations('dashboard.skillPackage');
    const summaryText = useSummaryText();
    const [name, setName] = useState(DEFAULT_NAME);
    const [search, setSearch] = useState('');
    const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
    const [packageNames, setPackageNames] = useState<Record<string, string>>({});
    const [refusal, setRefusal] = useState<SkillPackageRefusal | null>(null);
    const [pending, startTransition] = useTransition();
    const listRef = useRef<HTMLUListElement>(null);

    const problems = problemsById(refusal);
    const shown = shownSkills(skills, search, problems);
    const summary = summaryText(refusal);
    const nameRefusal = refusal?.kind === 'name' ? refusal : null;
    const allShownChosen = shown.length > 0 && shown.every((skill) => chosen.has(skill.id));
    const tooMany = chosen.size > MAX_SKILLS;
    const hasName = name.trim().length > 0;
    const canDownload = hasName && chosen.size > 0 && !tooMany && !pending;

    const changeName = (next: string) => {
        setName(next);
        if (nameRefusal) setRefusal(null);
    };

    const toggle = (id: string) => {
        const next = new Set(chosen);
        if (!next.delete(id)) next.add(id);
        setChosen(next);
        setRefusal((current) => withoutProblem(current, id));
    };

    const toggleShown = () => {
        const next = new Set(chosen);
        for (const skill of shown) {
            if (allShownChosen) {
                next.delete(skill.id);
            } else {
                next.add(skill.id);
            }
        }
        setChosen(next);
        setRefusal(null);
    };

    const rename = (id: string, packageName: string) => {
        setPackageNames((current) => ({ ...current, [id]: packageName }));
        setRefusal((current) => withoutProblem(current, id));
    };

    const choices = (): PackageSkillChoice[] => {
        const picked = skills.filter((skill) => chosen.has(skill.id));
        return picked.map((skill) => {
            const packageName = packageNames[skill.id];
            if (!packageName) return { id: skill.id };
            return { id: skill.id, name: packageName };
        });
    };

    const download = async () => {
        try {
            const result = await buildSkillPackage(name.trim(), choices());
            if (!result.ok) {
                setRefusal(result.refusal);
                if (listRef.current) listRef.current.scrollTop = 0;
                return;
            }
            saveBlob(result.archive, result.filename);
            toast.success(t('done', { name: isolateLeftToRight(result.filename) }));
            onClose();
        } catch {
            setRefusal({ kind: 'failed' });
        }
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!canDownload) return;
        setRefusal(null);
        startTransition(download);
    };

    return (
        <form onSubmit={submit} className="space-y-4" data-testid="skill-package-form">
            <div>
                <Input
                    variant="form"
                    dir="ltr"
                    label={t('nameLabel')}
                    value={name}
                    onChange={(event) => changeName(event.target.value)}
                    maxLength={200}
                    autoComplete="off"
                    spellCheck={false}
                    className="h-8 px-2.5 text-xs font-mono"
                    helperText={t('nameHint')}
                    error={nameRefusal ? t('nameRefused') : undefined}
                />
                {nameRefusal?.suggestion && (
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="mt-2"
                        onClick={() => changeName(nameRefusal.suggestion ?? name)}
                    >
                        {t('useName', { name: isolateLeftToRight(nameRefusal.suggestion) })}
                    </Button>
                )}
            </div>

            <fieldset className="space-y-2 min-w-0">
                <legend className="text-xs font-medium text-text dark:text-text-dark mb-2">
                    {t('skillsLabel')}
                </legend>
                <Input
                    type="search"
                    variant="form"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t('search')}
                    aria-label={t('search')}
                    className="h-8 px-2.5 text-xs"
                />
                <div className="flex items-center justify-between gap-2">
                    <p
                        className="text-xs text-text-muted dark:text-text-muted-dark"
                        aria-live="polite"
                    >
                        {t('chosen', { count: chosen.size })}
                    </p>
                    {shown.length > 0 && (
                        <Button type="button" variant="ghost" size="sm" onClick={toggleShown}>
                            {allShownChosen && t('clearAll')}
                            {!allShownChosen && t('chooseAll')}
                        </Button>
                    )}
                </div>
                {shown.length === 0 && (
                    <p className="text-xs text-text-muted dark:text-text-muted-dark py-4 text-center">
                        {t('noMatch')}
                    </p>
                )}
                {shown.length > 0 && (
                    <ul
                        ref={listRef}
                        className="max-h-64 overflow-y-auto rounded-lg border border-border/60 dark:border-border-dark/60 divide-y divide-border/60 dark:divide-border-dark/60"
                    >
                        {shown.map((skill) => (
                            <SkillPackageRow
                                key={skill.id}
                                skill={skill}
                                chosen={chosen.has(skill.id)}
                                packageName={packageNames[skill.id]}
                                problem={problems.get(skill.id)}
                                onToggle={toggle}
                                onRename={rename}
                            />
                        ))}
                    </ul>
                )}
                {tooMany && (
                    <p className="text-xs text-danger" role="alert">
                        {t('tooMany', { max: MAX_SKILLS })}
                    </p>
                )}
            </fieldset>

            {summary && (
                <p className="text-xs text-danger" role="alert">
                    {summary}
                </p>
            )}

            <DialogFooter>
                <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                    {t('cancel')}
                </Button>
                <Button type="submit" size="sm" disabled={!canDownload} loading={pending}>
                    {t('download')}
                </Button>
            </DialogFooter>
        </form>
    );
}
