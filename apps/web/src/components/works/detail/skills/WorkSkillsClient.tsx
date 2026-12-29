'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
    createBindingAction,
    deleteBindingAction,
    loadWorkSkillsAction,
    updateBindingAction,
} from '@/app/actions/skills';
import { Button } from '@/components/ui/button';
import type { SkillBindingUse, TargetSkill, TargetSkillBinding } from '@/lib/api/skills';
import type { WorkSkills } from '@/lib/api/work-skills';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { AccountSkillsList } from './AccountSkillsList';
import { AttachSkillPanel } from './AttachSkillPanel';
import { WorkSkillRow } from './WorkSkillRow';

interface Props {
    workId: string;
    /** False for a kind of Work whose content is not generated. */
    hasGeneration: boolean;
    /** Null when the first load failed; `initialError` then says why. */
    initialSkills: WorkSkills | null;
    initialError: string | null;
}

const CARD =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark';

function subtitleKey(hasGeneration: boolean) {
    if (hasGeneration) return 'subtitle';
    return 'subtitleAgentsOnly';
}

function replaceRow(rows: TargetSkillBinding[], next: TargetSkillBinding): TargetSkillBinding[] {
    return rows.map((row) => {
        if (row.id === next.id) return next;
        return row;
    });
}

function withoutId(ids: ReadonlySet<string>, done: string): ReadonlySet<string> {
    return new Set([...ids].filter((id) => id !== done));
}

/** The Skills tab of a Work: which Skills it uses, and what each is used for. */
export function WorkSkillsClient({ workId, hasGeneration, initialSkills, initialError }: Props) {
    const t = useTranslations('dashboard.workSkills');
    const [skills, setSkills] = useState(initialSkills);
    const [error, setError] = useState(initialError);
    const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());

    const changeAttached = (change: (rows: TargetSkillBinding[]) => TargetSkillBinding[]) => {
        setSkills((current) => {
            if (!current) return current;
            return { ...current, attached: change(current.attached) };
        });
    };

    const run = async (id: string, task: () => Promise<void>, failedText: string) => {
        setBusyIds((ids) => new Set([...ids, id]));
        setError(null);
        try {
            await task();
            return true;
        } catch (failure) {
            const reason = readableErrorMessage(failure, failedText);
            // A line above a long list would go unseen and move the row from under the pointer.
            if (skills) toast.error(reason);
            else setError(reason);
            return false;
        } finally {
            setBusyIds((ids) => withoutId(ids, id));
        }
    };

    const reload = () =>
        run('reload', async () => setSkills(await loadWorkSkillsAction(workId)), t('loadFailed'));

    const attach = (skill: TargetSkill) =>
        run(
            'attach',
            async () => {
                const binding = await createBindingAction(skill.id, {
                    targetType: 'work',
                    targetId: workId,
                    injectIntoAgent: true,
                    injectIntoGenerator: hasGeneration,
                });
                changeAttached((rows) => [...rows, { ...binding, skill }]);
            },
            t('attachFailed'),
        );

    const changeUse = async (row: TargetSkillBinding, use: Partial<SkillBindingUse>) => {
        changeAttached((rows) => replaceRow(rows, { ...row, ...use }));
        const isSaved = await run(
            row.id,
            async () => {
                await updateBindingAction(row.id, use);
            },
            t('changeFailed'),
        );
        if (!isSaved) changeAttached((rows) => replaceRow(rows, row));
    };

    const detach = (row: TargetSkillBinding) =>
        run(
            row.id,
            async () => {
                await deleteBindingAction(row.id);
                changeAttached((rows) => rows.filter((other) => other.id !== row.id));
            },
            t('detachFailed'),
        );

    return (
        <div className="w-full space-y-6" data-testid="work-skills">
            <header>
                <h2 className="text-xl font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h2>
                <p className="mt-1 text-text-muted dark:text-text-muted-dark">
                    {t(subtitleKey(hasGeneration))}
                </p>
            </header>

            {error && (
                <div
                    role="alert"
                    className="rounded-lg border border-danger/40 bg-danger/5 p-4 text-sm text-danger"
                >
                    {error}
                </div>
            )}

            {skills ? (
                <>
                    <AttachSkillPanel
                        library={skills.library}
                        attached={skills.attached}
                        isBusy={busyIds.has('attach')}
                        onAttach={attach}
                        className={CARD}
                    />
                    <section className={CARD}>
                        {skills.attached.length === 0 ? (
                            <p className="p-6 text-center text-sm text-text-muted dark:text-text-muted-dark">
                                {t('empty')}
                            </p>
                        ) : (
                            <ul className="divide-y divide-border/40 dark:divide-border-dark/40">
                                {skills.attached.map((row) => (
                                    <WorkSkillRow
                                        key={row.id}
                                        row={row}
                                        hasGeneration={hasGeneration}
                                        isBusy={busyIds.has(row.id)}
                                        onChangeUse={(use) => changeUse(row, use)}
                                        onDetach={() => detach(row)}
                                    />
                                ))}
                            </ul>
                        )}
                    </section>
                    {skills.inherited.length > 0 && (
                        <AccountSkillsList
                            rows={skills.inherited}
                            hasGeneration={hasGeneration}
                            className={CARD}
                        />
                    )}
                </>
            ) : (
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={reload}
                    loading={busyIds.has('reload')}
                    disabled={busyIds.has('reload')}
                >
                    {t('tryAgain')}
                </Button>
            )}
        </div>
    );
}
