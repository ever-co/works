'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import type { WorkSiteContent, WorkSiteContentPullRequest } from '@ever-works/contracts/api';
import { loadSiteContent, saveSiteContent } from '@/app/actions/dashboard/site-content';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { safeHttpsUrl } from '@/lib/utils/safe-link';
import { CopySectionCard } from './CopySectionCard';
import { ConflictDialog, LeaveDialog } from './HomePageDialogs';
import { HOME_PAGE_PARTS, type HomePagePart } from './home-page-sections';
import {
    changedParts,
    changedText,
    findProblems,
    toContent,
    toDraft,
    type CopyProblems,
    type DraftSection,
} from './home-page-draft';
import { useLeaveGuard } from './use-leave-guard';

export interface StoredCopy {
    content: WorkSiteContent;
    version: string;
}

const NO_PROBLEMS: CopyProblems = {};

/** The pull request that holds the change while the page keeps showing the published copy. */
function ProposedChange({ pullRequest }: { pullRequest: WorkSiteContentPullRequest }) {
    const t = useTranslations('dashboard.workDetail.homePage');
    const href = safeHttpsUrl(pullRequest.url);
    return (
        <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-card-border bg-card p-4 text-sm text-text dark:border-border-secondary-dark dark:bg-card-primary-dark/30 dark:text-text-dark"
        >
            <span>{t('pullRequest.opened', { number: pullRequest.number })}</span>
            {href && (
                <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-medium underline"
                >
                    {t('pullRequest.view')}
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
            )}
        </div>
    );
}

/** The home page copy as a form: one card per section the stored copy has, and one save for all. */
export function HomePageForm({
    workId,
    copy,
    isReadOnly,
}: {
    workId: string;
    copy: StoredCopy;
    isReadOnly: boolean;
}) {
    const t = useTranslations('dashboard.workDetail.homePage');
    const form = useRef<HTMLFormElement>(null);
    const [stored, setStored] = useState(copy);
    const [draft, setDraft] = useState(() => toDraft(copy.content));
    const [seenVersion, setSeenVersion] = useState(copy.version);
    const [isProposal, setIsProposal] = useState(false);
    const [pullRequest, setPullRequest] = useState<WorkSiteContentPullRequest | null>(null);
    const [failedSaves, setFailedSaves] = useState(0);
    const [hasConflict, setHasConflict] = useState(false);
    const [isSaving, startSaving] = useTransition();
    const [isLoading, startLoading] = useTransition();

    const changed = useMemo(() => changedParts(stored.content, draft), [stored, draft]);
    const hasChanges = changed.length > 0;
    const problems = useMemo(() => findProblems(draft, changed), [draft, changed]);
    const guard = useLeaveGuard(hasChanges);
    let shownProblems = NO_PROBLEMS;
    if (failedSaves > 0) {
        shownProblems = problems;
    }
    let saveLabel = t('save');
    if (isProposal) {
        saveLabel = t('propose');
    }

    const show = (next: StoredCopy) => {
        setStored(next);
        setDraft(toDraft(next.content));
        setFailedSaves(0);
    };

    // A run or another person changed the copy and the page was read again. Text that is not
    // saved yet stays: the save then says that the copy has changed.
    if (copy.version !== seenVersion) {
        setSeenVersion(copy.version);
        if (!hasChanges) {
            show(copy);
        }
    }

    useEffect(() => {
        if (failedSaves > 0) {
            form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
        }
    }, [failedSaves]);

    const edit = (part: HomePagePart, section: DraftSection) => {
        setDraft((current) => ({ ...current, [part]: section }));
    };

    const save = () => {
        if (Object.keys(problems).length > 0) {
            setFailedSaves((count) => count + 1);
            return;
        }
        startSaving(async () => {
            try {
                const result = await saveSiteContent(workId, {
                    content: toContent(stored.content, draft),
                    version: stored.version,
                    createPullRequest: isProposal,
                });
                if (result.status === 'changedMeanwhile') {
                    setHasConflict(true);
                    return;
                }
                if (result.status === 'failed') {
                    toast.error(result.message);
                    return;
                }
                const { saved } = result;
                setPullRequest(saved.pullRequest);
                if (saved.pullRequest) {
                    show(stored);
                    return;
                }
                show({ content: saved.content, version: saved.version });
                toast.success(t('saved'));
            } catch {
                toast.error(t('errors.noAnswer'));
            }
        });
    };

    const copyMine = async () => {
        const text = changedText(draft, changed, (part) => t(`sections.${part}`));
        try {
            await navigator.clipboard.writeText(text);
            toast.success(t('conflict.copied'));
        } catch {
            toast.error(t('conflict.copyFailed'));
        }
    };

    const loadTheirs = () => {
        startLoading(async () => {
            try {
                const result = await loadSiteContent(workId);
                if (result.status === 'failed') {
                    toast.error(result.message);
                    return;
                }
                const { content, version } = result.copy;
                if (!content || !version) {
                    toast.error(t('errors.notGenerated'));
                    return;
                }
                show({ content, version });
                setHasConflict(false);
            } catch {
                toast.error(t('errors.noAnswer'));
            }
        });
    };

    return (
        <form
            ref={form}
            noValidate
            className="space-y-4"
            onSubmit={(event) => {
                event.preventDefault();
                save();
            }}
        >
            {pullRequest && <ProposedChange pullRequest={pullRequest} />}
            {HOME_PAGE_PARTS.map((part) => {
                const section = draft[part];
                if (!section) {
                    return null;
                }
                return (
                    <CopySectionCard
                        key={part}
                        part={part}
                        section={section}
                        problems={shownProblems}
                        isReadOnly={isReadOnly || isSaving}
                        onChange={(next) => edit(part, next)}
                    />
                );
            })}
            {!isReadOnly && (
                <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-card-border bg-surface px-4 py-3 @sm/main:px-5 dark:border-border-secondary-dark dark:bg-surface-dark">
                    <Checkbox
                        variant="form"
                        label={t('createPullRequest')}
                        description={t('createPullRequestHelp')}
                        checked={isProposal}
                        disabled={isSaving}
                        onChange={(event) => setIsProposal(event.target.checked)}
                    />
                    <Button type="submit" loading={isSaving} disabled={isSaving || !hasChanges}>
                        {saveLabel}
                    </Button>
                </div>
            )}
            <LeaveDialog isOpen={guard.isAsking} onStay={guard.stay} onLeave={guard.leave} />
            <ConflictDialog
                isOpen={hasConflict}
                isLoading={isLoading}
                onClose={() => setHasConflict(false)}
                onCopyMine={copyMine}
                onLoadTheirs={loadTheirs}
            />
        </form>
    );
}
