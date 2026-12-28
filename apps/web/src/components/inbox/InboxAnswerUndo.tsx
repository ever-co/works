'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, Undo2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { undoInboxAnswerAction } from '@/app/actions/dashboard/inbox';
import { runReceiptHref } from '@/components/runs/runs.shared';
import type {
    InboxAnswerUndo as InboxAnswerUndoState,
    InboxItem,
    InboxUndoOutcome,
    InboxUndoRefusalReason,
    InboxUndoResult,
} from '@/lib/api/inbox.shared';

interface InboxAnswerUndoProps {
    item: Pick<InboxItem, 'id' | 'undo'>;
    /** Who acted on the answer, when the screen knows. */
    agentName?: string | null;
    onSendingChange: (sending: boolean) => void;
    onUndone: (outcome: InboxUndoOutcome) => void;
}

interface Refusal {
    reason: InboxUndoRefusalReason;
    runId: string | null;
}

/**
 * Taking back an answer, under the answer itself: the button while the server
 * says it is possible, otherwise the reason why it is not. An item for which
 * undo is not a question (a notice, one an Agent closed) shows nothing.
 *
 * Key it by the item and `answeredAt`, so a second answer starts afresh.
 */
export function InboxAnswerUndo({
    item,
    agentName = null,
    onSendingChange,
    onUndone,
}: InboxAnswerUndoProps) {
    const t = useTranslations('dashboard.inbox.decisions.undo');
    const undo = item.undo ?? null;
    const isExpired = useExpiry(undo);
    const [refusal, setRefusal] = useState<Refusal | null>(null);
    const [hasFailed, setHasFailed] = useState(false);
    const [isUndoing, setIsUndoing] = useState(false);

    if (!undo) return null;

    const shownRefusal = refusal ?? refusalOf(undo, isExpired);
    if (shownRefusal) return <UndoRefused refusal={shownRefusal} agentName={agentName} />;

    const handleUndo = async () => {
        if (isUndoing) return;
        setIsUndoing(true);
        setHasFailed(false);
        onSendingChange(true);
        const result = await requestUndo(item.id);
        setIsUndoing(false);
        onSendingChange(false);
        if (result.ok) {
            onUndone(result.outcome);
            return;
        }
        if (result.reason) {
            setRefusal({ reason: result.reason, runId: result.runId });
            return;
        }
        setHasFailed(true);
    };

    return (
        <div className="space-y-2" data-testid="inbox-undo">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleUndo()}
                    loading={isUndoing}
                    aria-describedby="inbox-undo-hint"
                    data-testid="inbox-undo-button"
                >
                    {!isUndoing && <Undo2 className="w-4 h-4 rtl:-scale-x-100" />}
                    {t('undo')}
                </Button>
                <p
                    id="inbox-undo-hint"
                    className="min-w-0 flex-1 basis-56 text-xs text-text-secondary dark:text-text-secondary-dark"
                >
                    {t('hint')}
                </p>
            </div>
            {hasFailed && (
                <p
                    role="alert"
                    className="text-sm text-red-700 dark:text-red-300"
                    data-testid="inbox-undo-failed"
                >
                    {t('failed')}
                </p>
            )}
        </div>
    );
}

function UndoRefused({ refusal, agentName }: { refusal: Refusal; agentName: string | null }) {
    const t = useTranslations('dashboard.inbox.decisions.undo');

    const sentence = () => {
        if (refusal.reason === 'window') return t('window');
        if (refusal.reason === 'not-undoable') return t('notUndoable');
        if (agentName) return t('acted', { agent: agentName });
        return t('actedUnnamed');
    };

    return (
        <div
            role="status"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary dark:text-text-secondary-dark"
            data-testid="inbox-undo-refused"
            data-reason={refusal.reason}
        >
            <p>{sentence()}</p>
            {refusal.runId && (
                <Link
                    href={runReceiptHref(refusal.runId)}
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    data-testid="inbox-undo-run"
                >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {t('openRun')}
                </Link>
            )}
        </div>
    );
}

function refusalOf(undo: InboxAnswerUndoState, isExpired: boolean): Refusal | null {
    if (undo.reason) return { reason: undo.reason, runId: undo.runId };
    if (isExpired) return { reason: 'window', runId: null };
    return null;
}

/**
 * Turns true when the ten minutes end while the answer is on screen. A window
 * that looks over already leaves the button to the server: the clock of this
 * computer may be wrong.
 */
function useExpiry(undo: InboxAnswerUndoState | null): boolean {
    const until = undo?.allowed ? undo.until : null;
    const [isExpired, setIsExpired] = useState(false);

    useEffect(() => {
        if (!until) return;
        const remaining = Date.parse(until) - Date.now();
        if (!(remaining > 0)) return;
        const timer = setTimeout(() => setIsExpired(true), remaining);
        return () => clearTimeout(timer);
    }, [until]);

    return isExpired;
}

async function requestUndo(id: string): Promise<InboxUndoResult> {
    try {
        return await undoInboxAnswerAction(id);
    } catch {
        return { ok: false, reason: null, runId: null };
    }
}
