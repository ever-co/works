'use client';

import {
    useEffect,
    useId,
    useRef,
    useState,
    useTransition,
    type Dispatch,
    type RefObject,
} from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ExternalLink, FileText } from 'lucide-react';
import { acceptTerms, markTermsNoticeSeen } from '@/app/actions/terms-notice';
import { Button } from '@/components/ui/button';
import type { PendingTermsDocument, PendingTermsNotice } from '@/lib/api/terms';
import { COMPANY_OWNER_WEBSITE } from '@/lib/constants';
import { setStored, useStored } from '@/lib/ever-platform/use-stored';
import { isPutOff, termsNoticeStorageKey } from '@/lib/terms-notice/put-off';

/** How much of the title must be on the screen for the notice to count as seen. */
const SEEN_RATIO = 0.9;

/** How long a title under an open dialog waits before it is looked at again. */
const LOOK_AGAIN_MS = 1000;

interface TermsUpdateNoticeProps {
    /** The new Terms this person has not accepted; `null` shows nothing. */
    notice: PendingTermsNotice;
    userId: string;
}

/**
 * "Our Terms of Service have changed", for a person whose account runs under the earlier Terms.
 *
 * The API decides who is told, and answers nothing unless the operator of the installation announces
 * a version. The notice blocks nothing: "Accept" records the acceptance and ends it, "Later" hides it
 * in this browser for a few days. It is not a warning, so it is not drawn as one.
 *
 * Nothing renders until `localStorage` has been read, so a person who chose "Later" never sees it flash.
 */
export function TermsUpdateNotice({ notice, userId }: TermsUpdateNoticeProps) {
    if (!notice) return null;
    const storageKey = termsNoticeStorageKey(userId, notice);
    return <PendingNotice key={storageKey} notice={notice} storageKey={storageKey} />;
}

function PendingNotice({
    notice,
    storageKey,
}: {
    notice: PendingTermsDocument;
    storageKey: string;
}) {
    const stored = useStored(storageKey);
    // Hides it at once even where the browser refuses to store anything.
    const [isClosed, setClosed] = useState(false);
    const stripRef = useRef<HTMLElement>(null);

    const isStorageRead = stored !== undefined;
    if (isClosed || !isStorageRead || isPutOff(stored, new Date())) return null;

    const close = () => {
        moveFocusToPage(stripRef.current);
        setClosed(true);
    };
    const putOff = () => {
        close();
        setStored(storageKey, new Date().toISOString());
    };
    return (
        <NoticeStrip ref={stripRef} notice={notice} onAccepted={close} onLater={putOff} />
    );
}

interface NoticeStripProps {
    ref: RefObject<HTMLElement | null>;
    notice: PendingTermsDocument;
    onAccepted: () => void;
    onLater: () => void;
}

function NoticeStrip({ ref, notice, onAccepted, onLater }: NoticeStripProps) {
    const t = useTranslations('dashboard.termsNotice');
    const format = useFormatter();
    const titleId = useId();
    const titleRef = useRef<HTMLHeadingElement>(null);
    const [hasFailed, setFailed] = useState(false);
    const [isAccepting, startAccepting] = useTransition();
    // A tab can wait in the background for days: the day counts from when it was looked at.
    const [dayOnFile, setDayOnFile] = useState<string | null>(null);
    useReportSeen(titleRef, notice, setDayOnFile);

    const appliesFrom = format.dateTime(new Date(dayOnFile ?? notice.appliesFrom), {
        dateStyle: 'long',
        timeZone: 'UTC',
    });
    const documentUrl = new URL(notice.url ?? '/tos', COMPANY_OWNER_WEBSITE).toString();

    const accept = () => {
        setFailed(false);
        startAccepting(async () => {
            const isRecorded = await recordAcceptance(notice);
            if (isRecorded) {
                onAccepted();
                return;
            }
            setFailed(true);
        });
    };

    return (
        <section
            ref={ref}
            aria-labelledby={titleId}
            data-testid="terms-update-notice"
            className="flex flex-col gap-3 border-b border-border bg-surface-secondary px-4 py-3 text-sm text-text @3xl/main:flex-row @3xl/main:items-center @3xl/main:gap-6 dark:border-border-dark dark:bg-surface-secondary-dark/40 dark:text-text-dark"
        >
            <div className="flex min-w-0 flex-1 items-start gap-3">
                <FileText
                    className="mt-0.5 h-4 w-4 shrink-0 text-text-muted dark:text-text-muted-dark"
                    aria-hidden="true"
                />
                <div className="min-w-0 space-y-1">
                    <h2 ref={titleRef} id={titleId} className="font-medium">
                        {t('title')}
                    </h2>
                    <p className="text-text-secondary dark:text-text-secondary-dark">
                        {t('inForce', { date: appliesFrom })}
                    </p>
                    <p className="flex flex-wrap gap-x-4 gap-y-1">
                        <NoticeLink href={documentUrl} label={t('read')} />
                        <NoticeLink href={notice.changesUrl} label={t('changes')} />
                    </p>
                    {/* Always there, so that a screen reader hears the message when it appears. */}
                    <p role="status" className="text-danger empty:hidden">
                        {hasFailed && t('failed')}
                    </p>
                </div>
            </div>
            <div className="flex shrink-0 gap-2 ps-7 @3xl/main:ps-0">
                <Button size="sm" onClick={accept} loading={isAccepting}>
                    {isAccepting ? t('accepting') : t('accept')}
                </Button>
                <Button size="sm" variant="ghost" onClick={onLater}>
                    {t('later')}
                </Button>
            </div>
        </section>
    );
}

function NoticeLink({ href, label }: { href: string; label: string }) {
    const t = useTranslations('dashboard.termsNotice');
    return (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline underline-offset-2 hover:no-underline"
        >
            {label}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
            <span className="sr-only">{t('opensInNewTab')}</span>
        </a>
    );
}

/**
 * The buttons go away with the strip, and the next Tab would start at the top of the window again. It continues in the
 * page instead, unless the person has moved on to something else. The page takes the focus for this one time only, so a
 * click on its background does what it always did.
 */
function moveFocusToPage(strip: HTMLElement | null): void {
    const focused = document.activeElement;
    const isElsewhere = focused !== document.body && !strip?.contains(focused);
    const page = document.getElementById('main-content');
    if (isElsewhere || !page) return;

    page.tabIndex = -1;
    page.addEventListener('blur', () => page.removeAttribute('tabindex'), { once: true });
    page.focus({ preventScroll: true });
}

/** A lost connection rejects the action itself; the person is told the same as for a refused one. */
async function recordAcceptance(notice: PendingTermsDocument): Promise<boolean> {
    try {
        const { success } = await acceptTerms(notice);
        return success;
    } catch {
        return false;
    }
}

/** A dialog over the page, such as the setup wizard, hides the title from the person and not from the observer. */
function isCovered(element: HTMLElement): boolean {
    const { left, top, width, height } = element.getBoundingClientRect();
    const onTop = document.elementFromPoint(left + width / 2, top + height / 2);
    return !element.contains(onTop);
}

/**
 * Tell the API once that the title is on the screen: the new Terms apply to the person some time
 * after they first saw this. A tab in the background does not count, because the browser reports
 * nothing for it, and neither does a title under an open dialog, which is looked at again.
 */
function useReportSeen(
    titleRef: RefObject<HTMLElement | null>,
    { documentId, version, firstSeenAt }: PendingTermsDocument,
    onRecorded: Dispatch<string | null>,
): void {
    useEffect(() => {
        const title = titleRef.current;
        if (!title || firstSeenAt !== null) return;

        let nextLook: ReturnType<typeof setTimeout> | undefined;
        const reportUnlessCovered = () => {
            if (isCovered(title)) {
                nextLook = setTimeout(reportUnlessCovered, LOOK_AGAIN_MS);
                return;
            }
            observer.disconnect();
            // Lost with the connection: the next page load that shows it reports it again.
            markTermsNoticeSeen({ documentId, version })
                .then(onRecorded)
                .catch(() => undefined);
        };
        const observer = new IntersectionObserver(
            (entries) => {
                clearTimeout(nextLook);
                const isOnScreen = entries.some((entry) => entry.intersectionRatio >= SEEN_RATIO);
                if (isOnScreen) reportUnlessCovered();
            },
            { threshold: SEEN_RATIO },
        );
        observer.observe(title);
        return () => {
            clearTimeout(nextLook);
            observer.disconnect();
        };
    }, [titleRef, documentId, version, firstSeenAt, onRecorded]);
}
