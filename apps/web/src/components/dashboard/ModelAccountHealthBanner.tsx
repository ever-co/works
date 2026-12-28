'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle, CalendarClock, X } from 'lucide-react';
import { daysUntilModelAccountExpiry, type ModelAccountView } from '@ever-works/contracts';
import { readModelAccountsForBannerAction } from '@/app/actions/dashboard/model-account-health';
import { Link, usePathname } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { setStored, useStored } from '@/lib/ever-platform/use-stored';
import { useWorkspaceScope } from '@/lib/hooks/use-workspace-scope';
import { serializeWorkspaceScope, withoutWorkspacePrefix } from '@/lib/workspace-scope';
import {
    modelAccountNotice,
    replacementOf,
    type ModelAccountNotice,
    type ModelAccountProblem,
} from './model-account-health';

const DISMISS_KEY = 'ew-model-account-banner-dismissed';
const NOTHING_CLOSED = '';

const ICONS = { stopped: AlertTriangle, expires: CalendarClock } as const;

/**
 * One line under the header when a provider account of this workspace has
 * stopped working or is about to expire, for the people who may change the
 * accounts. The worst problem comes first.
 *
 * It loads after the page, so it never delays one, and a failed read shows
 * nothing. Closing it lasts until the problem changes. Settings, Models shows
 * the accounts themselves, so the line is left out there and read again when
 * the person leaves that page.
 */
export function ModelAccountHealthBanner() {
    const pathname = usePathname();
    const scope = useWorkspaceScope();
    const workspaceKey = scope === null ? 'unknown' : serializeWorkspaceScope(scope);
    const isOnModelsPage = withoutWorkspacePrefix(pathname) === ROUTES.DASHBOARD_SETTINGS_MODELS;
    const accounts = useModelAccounts(workspaceKey, isOnModelsPage);
    const stopped = useOpenNotice('stopped', accounts, workspaceKey);
    const expires = useOpenNotice('expires', accounts, workspaceKey);
    const worst = stopped ?? expires;

    if (accounts === null || worst === null) return null;
    return <NoticeLine notice={worst.notice} accounts={accounts} onDismiss={worst.close} />;
}

/** The accounts of the workspace, or null while they are not known or not the reader's to change. */
function useModelAccounts(workspaceKey: string, isPaused: boolean): ModelAccountView[] | null {
    const [accounts, setAccounts] = useState<ModelAccountView[] | null>(null);

    useEffect(() => {
        if (isPaused) return;
        let isCurrent = true;
        const load = async () => {
            const answer = await readAccounts();
            if (isCurrent) setAccounts(answer);
        };
        void load();
        return () => {
            isCurrent = false;
            setAccounts(null);
        };
    }, [workspaceKey, isPaused]);

    return accounts;
}

async function readAccounts(): Promise<ModelAccountView[] | null> {
    try {
        return await readModelAccountsForBannerAction();
    } catch {
        // The connection was lost: the banner only reports what it knows.
        return null;
    }
}

interface OpenNotice {
    notice: ModelAccountNotice;
    close: () => void;
}

/** The notice about one kind of problem, unless there is none or the person has closed it. */
function useOpenNotice(
    problem: ModelAccountProblem,
    accounts: readonly ModelAccountView[] | null,
    workspaceKey: string,
): OpenNotice | null {
    const storageKey = `${DISMISS_KEY}:${workspaceKey}:${problem}`;
    const stored = useStored(storageKey);
    // Closes it at once even where the browser refuses to store anything.
    const [closed, setClosed] = useState(NOTHING_CLOSED);
    const notice = modelAccountNotice(problem, accounts ?? [], new Date());
    const isSolved = accounts !== null && notice === null;

    // The same account may break again later: that is a new problem.
    useEffect(() => {
        if (!isSolved) return;
        setClosed(NOTHING_CLOSED);
        setStored(storageKey, NOTHING_CLOSED);
    }, [isSolved, storageKey]);

    if (notice === null || stored === undefined) return null;
    if (stored === notice.signature || closed === notice.signature) return null;

    const close = () => {
        setClosed(notice.signature);
        setStored(storageKey, notice.signature);
    };
    return { notice, close };
}

interface NoticeProps {
    notice: ModelAccountNotice;
    accounts: readonly ModelAccountView[];
}

function NoticeLine({ onDismiss, ...text }: NoticeProps & { onDismiss: () => void }) {
    const t = useTranslations('dashboard.modelAccountBanner');
    const { problem } = text.notice;
    const Icon = ICONS[problem];

    return (
        <div
            role="status"
            data-testid="model-account-banner"
            data-problem={problem}
            className="flex items-start gap-3 border-b border-amber-300/60 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200"
        >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1 wrap-anywhere">
                <NoticeText {...text} />{' '}
                <Link
                    href={ROUTES.DASHBOARD_SETTINGS_MODELS}
                    className="underline underline-offset-2 hover:no-underline"
                    data-testid="model-account-banner-link"
                >
                    {t('review')}
                </Link>
            </p>
            <button
                type="button"
                onClick={onDismiss}
                aria-label={t('dismiss')}
                className="shrink-0 rounded p-1 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                data-testid="model-account-banner-dismiss"
            >
                <X className="h-4 w-4" aria-hidden="true" />
            </button>
        </div>
    );
}

function NoticeText({ notice, accounts }: NoticeProps) {
    const t = useTranslations('dashboard.modelAccountBanner');
    const now = new Date();
    const [account, ...others] = notice.accounts;
    if (others.length > 0) return t('several', { count: notice.accounts.length });

    const name = account.label;
    if (notice.problem === 'expires') {
        const days = daysUntilModelAccountExpiry(account.credentialExpiresAt, now) ?? 0;
        return t('expires', { name, days });
    }
    return (
        <>
            {t('stopped', { name })}{' '}
            <Consequence stopped={account} next={replacementOf(account, accounts, now)} />
        </>
    );
}

interface ConsequenceProps {
    stopped: ModelAccountView;
    next: ModelAccountView | null;
}

function Consequence({ stopped, next }: ConsequenceProps) {
    const t = useTranslations('dashboard.modelAccountBanner');
    const provider = stopped.providerName;
    if (next === null) return t('noOther', { provider });
    return t('other', { provider, next: next.label });
}
