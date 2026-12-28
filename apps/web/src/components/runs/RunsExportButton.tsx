'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
    RUN_LEDGER_EXPORT_TOO_LARGE_CODE,
    type RunLedgerExportRefusal,
} from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import { browserApiFetch } from '@/lib/api/browser-api';
import { runsWindowParams, type RunsWindowQuery } from '@/lib/api/runs.shared';
import { answerOfThrownError, useFailedAnswerText } from '@/lib/hooks/use-failed-answer-text';

const FALLBACK_FILE_NAME = 'runs.csv';
/** The browser needs the object URL a moment longer than the click. */
const REVOKE_DELAY_MS = 1_000;

function tooManyRuns(body: unknown): RunLedgerExportRefusal | null {
    const refusal = body as Partial<RunLedgerExportRefusal> | null;
    const isTooLarge = refusal?.code === RUN_LEDGER_EXPORT_TOO_LARGE_CODE;
    if (isTooLarge && refusal.reason === 'rows') return refusal as RunLedgerExportRefusal;
    return null;
}

function fileNameOf(response: Response): string {
    const disposition = response.headers.get('content-disposition') ?? '';
    return /filename="([^"]+)"/.exec(disposition)?.[1] ?? FALLBACK_FILE_NAME;
}

function saveFile(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

/**
 * Runs ledger (AW-09) — **Download CSV** in the filter bar: every run the
 * window and the filters match, not only the rows loaded on screen. Fetched
 * rather than linked, so a refused download says what to narrow.
 */
export function RunsExportButton({
    query,
    windowLabel,
    filtered,
    empty,
}: {
    query: RunsWindowQuery;
    windowLabel: string;
    filtered: boolean;
    /** True once the view knows that nothing matches. */
    empty: boolean;
}) {
    const t = useTranslations('dashboard.runsPage.export');
    const failedAnswerText = useFailedAnswerText();
    const [busy, setBusy] = useState(false);

    const refusalText = (status: number, body: unknown): string => {
        const refusal = tooManyRuns(body);
        if (refusal) return t('tooManyRuns', { limit: refusal.limit });
        return failedAnswerText({ status, body }, { fallback: t('failed'), changesNothing: true });
    };

    const download = async () => {
        setBusy(true);
        try {
            const response = await browserApiFetch(`/api/runs/export?${runsWindowParams(query)}`, {
                method: 'GET',
                cache: 'no-store',
            });
            if (!response.ok) {
                const body: unknown = await response.json().catch(() => null);
                toast.error(refusalText(response.status, body));
                return;
            }
            saveFile(await response.blob(), fileNameOf(response));
            const done = filtered ? 'doneFiltered' : 'done';
            toast.success(t(done, { window: windowLabel }));
        } catch (error) {
            const { status, body } = answerOfThrownError(error);
            toast.error(refusalText(status, body));
        } finally {
            setBusy(false);
        }
    };

    const hintText = (): string => {
        if (empty) return t('nothing');
        if (filtered) return t('hintFiltered', { window: windowLabel });
        return t('hint', { window: windowLabel });
    };

    return (
        <Button
            variant="ghost"
            size="sm"
            className="border border-border dark:border-border-dark"
            onClick={() => void download()}
            disabled={busy || empty}
            title={hintText()}
            data-testid="runs-export-csv"
        >
            {busy ? (
                <Loader2 className="w-3.5 h-3.5 me-1 animate-spin" aria-hidden />
            ) : (
                <Download className="w-3.5 h-3.5 me-1" aria-hidden />
            )}
            {busy ? t('busy') : t('button')}
        </Button>
    );
}
