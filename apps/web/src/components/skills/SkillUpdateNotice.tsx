'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpCircle } from 'lucide-react';
import { toast } from 'sonner';
import { updateSkillFromCatalogAction, type SkillUpdateRefusal } from '@/app/actions/skills';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { Skill } from '@/lib/api/skills';
import { readableErrorMessage } from '@/lib/readable-error-message';

const REFUSAL_KEYS = {
    changedMeanwhile: 'changedMeanwhile',
    upToDate: 'upToDate',
} as const satisfies Record<SkillUpdateRefusal, string>;

/** What the confirmation says about the person's own changes. Null when there are none to lose. */
function lostChangesKey(changedSinceInstall: boolean | null | undefined) {
    if (changedSinceInstall === true) return 'changed';
    if (changedSinceInstall === false) return null;
    return 'maybeChanged';
}

/** Offers the newer version the catalog has of an installed Skill. Nothing changes before a confirmation. */
export function SkillUpdateNotice({ skill }: { skill: Skill }) {
    const t = useTranslations('dashboard.skillsPage.update');
    const [isAsking, setIsAsking] = useState(false);
    const [isUpdating, setIsUpdating] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const version = skill.latestCatalogVersion;
    if (!skill.updateAvailable || !version) return null;

    const changesKey = lostChangesKey(skill.changedSinceInstall);

    const ask = () => {
        setError(null);
        setIsAsking(true);
    };

    // Escape and a click outside end here too: the dialog stays until the answer is there.
    const requestClose = (isOpen: boolean) => {
        if (isUpdating) return;
        setIsAsking(isOpen);
    };

    const update = async () => {
        setIsUpdating(true);
        setError(null);
        try {
            const result = await updateSkillFromCatalogAction(skill.id, skill.contentHash);
            if (!result.success) {
                setError(t(REFUSAL_KEYS[result.reason]));
                return;
            }
            toast.success(t('updated', { skill: result.title, version: result.version }));
            setIsAsking(false);
        } catch (failure) {
            setError(readableErrorMessage(failure, t('failed')));
        } finally {
            setIsUpdating(false);
        }
    };

    return (
        <section
            data-testid="skill-update-notice"
            className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
            <p className="flex items-start gap-2 text-sm text-text dark:text-text-dark">
                <ArrowUpCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                />
                {t('notice', {
                    version,
                    installed: skill.sourceCatalogVersion ?? skill.version,
                })}
            </p>
            <Button size="sm" onClick={ask} className="shrink-0">
                {t('open', { version })}
            </Button>

            <Dialog open={isAsking} onOpenChange={requestClose}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-sm font-medium text-text dark:text-text-dark">
                            {t('title', { skill: skill.title, version })}
                        </DialogTitle>
                        <DialogDescription>{t('description')}</DialogDescription>
                    </DialogHeader>
                    {changesKey && <p className="text-sm text-warning">{t(changesKey)}</p>}
                    {error && (
                        <p role="alert" className="text-sm text-danger">
                            {error}
                        </p>
                    )}
                    <DialogFooter>
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => requestClose(false)}
                            disabled={isUpdating}
                        >
                            {t('cancel')}
                        </Button>
                        <Button
                            size="sm"
                            onClick={update}
                            loading={isUpdating}
                            disabled={isUpdating}
                        >
                            {t('confirm')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}
