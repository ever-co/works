'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { TextDifference } from './TextDifference';

/**
 * Shown when a file changed elsewhere before the person's text could be saved. Both texts stay
 * until the person chooses, and the one they do not choose stays among the versions.
 */
export function AgentFileConflict({
    mine,
    other,
    busy,
    onKeepMine,
    onTakeOther,
}: {
    mine: string;
    other: string;
    busy: boolean;
    onKeepMine: () => void;
    /** Resolves to `false` when the person's text could not be kept, so nothing was changed. */
    onTakeOther: () => Promise<boolean>;
}) {
    const t = useTranslations('dashboard.agentsPage.instructions');
    const tVersions = useTranslations('dashboard.agentsPage.instructionVersions');
    const [comparing, setComparing] = useState(false);

    const takeOther = async () => {
        const taken = await onTakeOther();
        if (taken) {
            toast.success(tVersions('tookOther'));
            return;
        }
        toast.error(tVersions('asideFailed'));
    };

    return (
        <div
            className="space-y-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2"
            data-testid="agent-file-conflict"
        >
            <div role="alert" className="space-y-1 text-xs">
                <p className="text-warning">{t('conflict')}</p>
                <p className="text-text-secondary dark:text-text-secondary-dark">
                    {tVersions('conflictHint')}
                </p>
            </div>
            <div className="flex flex-wrap gap-2">
                <Button
                    size="sm"
                    variant="ghost"
                    aria-expanded={comparing}
                    onClick={() => setComparing((shown) => !shown)}
                >
                    {comparing ? tVersions('hideComparison') : tVersions('compare')}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    className="border border-border dark:border-border-dark"
                    disabled={busy}
                    onClick={() => void takeOther()}
                >
                    {tVersions('takeOther')}
                </Button>
                <Button size="sm" disabled={busy} onClick={onKeepMine}>
                    {tVersions('keepMine')}
                </Button>
            </div>
            {comparing ? (
                <div className="rounded-md bg-card p-3 dark:bg-card-primary-dark">
                    <TextDifference
                        before={other}
                        after={mine}
                        beforeLabel={tVersions('onlyInOther')}
                        afterLabel={tVersions('onlyInYours')}
                    />
                </div>
            ) : null}
        </div>
    );
}
