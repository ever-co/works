'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer } from '@/lib/lost-answer';
import type { PaletteTarget } from '@/lib/palette/command-targets';
import { cn } from '@/lib/utils/cn';
import { usePaletteKeyboard } from './hooks/use-palette-keyboard';
import { usePaletteTargets } from './hooks/use-palette-targets';
import { PaletteConfirm } from './PaletteConfirm';
import { PaletteHint } from './PaletteFooter';
import { PaletteRow } from './PaletteRow';
import { PaletteStepHeader } from './PaletteStepHeader';
import { PERFORM_COMMAND, type PaletteCommandOutcome } from './registry/perform-stateful';
import { firstSelectableRow, type PaletteRow as PaletteRowModel } from './registry/sections';
import { targetRows } from './registry/target-rows';
import type { PaletteStatefulCommand, PaletteTranslator } from './registry/types';

const TEXTS = 'dashboard.commandPalette.stateful';

const TARGET_PAGES: Record<PaletteTarget['kind'], string> = {
    agent: '/agents',
    mission: '/missions',
    task: '/tasks',
    work: '/works',
};

function targetHref(target: PaletteTarget): string {
    return `${TARGET_PAGES[target.kind]}/${encodeURIComponent(target.id)}`;
}

/** The palette's own keys that mean nothing in these steps. */
function doNothing(): void {
    return undefined;
}

interface PaletteStatefulStepsProps {
    t: PaletteTranslator;
    command: PaletteStatefulCommand;
    /** Back to the commands. */
    onBack: () => void;
    /** Close the palette. */
    onClose: () => void;
    /** Say something to screen readers. */
    announce: (text: string) => void;
}

/**
 * The steps of a command that changes data (AW-01 spec FR-23), in place of the results: which
 * record, then the question, and only then the change. Each step goes back to the one before.
 */
export function PaletteStatefulSteps({
    t,
    command,
    onBack,
    onClose,
    announce,
}: PaletteStatefulStepsProps) {
    const router = useRouter();
    const answerOf = useAnswerOf();
    const [query, setQuery] = useState('');
    const [selected, setSelected] = useState('');
    const [target, setTarget] = useState<PaletteTarget | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    const list = usePaletteTargets(command.targetKind, query);

    const isMountedRef = useRef(true);
    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const rows = useMemo(() => targetRows(t, command, list.targets), [t, command, list.targets]);
    useEffect(() => {
        const isStillThere = rows.some((row) => row.key === selected && !row.disabledReason);
        if (isStillThere) return;
        setSelected(firstSelectableRow(rows)?.key ?? '');
    }, [rows, selected]);

    const rowCount = rows.length;
    useEffect(() => {
        if (list.isLoading || rowCount === 0) return;
        announce(t('dashboard.commandPalette.announceResults', { count: rowCount }));
    }, [announce, list.isLoading, rowCount, t]);

    const choose = useCallback((row: PaletteRowModel) => {
        if (row.disabledReason || row.action.type !== 'target') return;
        setTarget(row.action.target);
    }, []);

    const onKeyDown = usePaletteKeyboard(
        { query, hasFilter: true, retryPending: list.failure !== null },
        {
            close: onClose,
            applyFilter: doNothing,
            removeFilter: onBack,
            openInNewTab: doNothing,
            activateIndex: (index) => {
                const row = rows[index];
                if (row) choose(row);
            },
            retry: list.retry,
        },
    );

    const showOutcome = (chosen: PaletteTarget, outcome: PaletteCommandOutcome) => {
        const action = {
            label: t('dashboard.commandPalette.footer.open'),
            onClick: () => router.push(targetHref(chosen)),
        };
        if (outcome.kind === 'done') {
            toast.success(outcome.notice ?? command.doneNotice(t, chosen), { action });
            return;
        }
        if (outcome.kind === 'unknown') {
            toast.error(outcome.message, { action });
            return;
        }
        toast.error(t(`${TEXTS}.refused`, { name: chosen.name }), {
            description: outcome.reason ?? undefined,
            action,
        });
    };

    const perform = async (chosen: PaletteTarget): Promise<PaletteCommandOutcome> => {
        const answer = await answerOf(PERFORM_COMMAND[command.id](t, chosen.id));
        if (isLostAnswer(answer)) return { kind: 'unknown', message: answer.error };
        return answer;
    };

    const confirm = async (chosen: PaletteTarget) => {
        setIsBusy(true);
        const outcome = await perform(chosen);
        showOutcome(chosen, outcome);
        if (outcome.kind === 'done') router.refresh();
        // The person may have closed the palette meanwhile, and opened it again for something else.
        if (!isMountedRef.current) return;
        if (outcome.kind === 'done') {
            onClose();
            return;
        }
        setIsBusy(false);
        setTarget(null);
        list.retry();
    };

    const leaveQuestion = () => {
        if (isBusy) {
            onClose();
            return;
        }
        setTarget(null);
    };

    const title = command.name(t);
    const backLabel = t(`${TEXTS}.back`);

    if (target) {
        return (
            <div className="flex min-h-0 flex-1 flex-col">
                <PaletteStepHeader
                    icon={command.icon}
                    title={title}
                    backLabel={backLabel}
                    onBack={leaveQuestion}
                />
                <PaletteConfirm
                    confirmation={command.confirmation(t, target)}
                    cancelLabel={t(`${TEXTS}.actions.cancel`)}
                    isBusy={isBusy}
                    onConfirm={() => void confirm(target)}
                    onCancel={leaveQuestion}
                />
            </div>
        );
    }

    const question = command.targetQuestion(t);
    const isEmpty = !list.isLoading && list.failure === null && rows.length === 0;
    const hasMoreToFind = list.hasMore || list.targets.length > rows.length;

    return (
        <Command
            label={question}
            shouldFilter={false}
            vimBindings={false}
            value={selected}
            onValueChange={setSelected}
            onKeyDown={onKeyDown}
            className="flex min-h-0 flex-1 flex-col"
        >
            <PaletteStepHeader
                icon={command.icon}
                title={title}
                backLabel={backLabel}
                onBack={onBack}
            />
            <div className="flex items-center gap-2 border-b border-border px-3 py-2 dark:border-border-dark">
                <Search className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
                <Command.Input
                    data-testid="command-palette-target-input"
                    autoFocus
                    value={query}
                    onValueChange={setQuery}
                    placeholder={question}
                    className={cn(
                        'min-h-9 min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm',
                        'text-text dark:text-text-dark placeholder:text-text-muted',
                    )}
                />
            </div>
            <Command.List
                data-testid="command-palette-targets"
                className={cn(
                    'min-h-0 flex-1 overflow-y-auto p-1 md:max-h-[55vh]',
                    list.isLoading && 'opacity-60',
                )}
            >
                {rows.map((row) => (
                    <PaletteRow key={row.key} row={row} onActivate={choose} onBlocked={announce} />
                ))}
            </Command.List>
            <div role="status" className="px-3 text-center text-sm text-text-muted">
                {list.isLoading && rows.length === 0 ? (
                    <p className="py-4">{t('dashboard.commandPalette.loading')}</p>
                ) : null}
                {isEmpty ? <p className="py-4">{emptyText(t, query)}</p> : null}
            </div>
            {list.failure !== null ? (
                <div
                    role="alert"
                    className="flex flex-col items-center gap-2 px-3 py-4 text-center text-sm text-text-secondary dark:text-text-secondary-dark"
                >
                    <p>{list.failure}</p>
                    <button
                        type="button"
                        tabIndex={-1}
                        onClick={list.retry}
                        className="min-h-11 rounded-md px-3 font-medium text-primary hover:underline md:min-h-0"
                    >
                        {t(`${TEXTS}.tryAgain`)}
                    </button>
                </div>
            ) : null}
            {hasMoreToFind && rows.length > 0 ? (
                <p className="px-3 pb-2 text-center text-xs text-text-muted">
                    {t(`${TEXTS}.typeToFindMore`)}
                </p>
            ) : null}
            <div className="hidden flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-3 py-2 text-xs text-text-muted md:flex dark:border-border-dark dark:text-text-muted-dark">
                <PaletteHint keys="↑↓" label={t('dashboard.commandPalette.footer.navigate')} />
                <PaletteHint keys="↵" label={t(`${TEXTS}.choose`)} />
                <PaletteHint keys="esc" label={backLabel} />
            </div>
        </Command>
    );
}

function emptyText(t: PaletteTranslator, query: string): string {
    const words = query.trim();
    if (words === '') return t('common.ui.nothingToChoose');
    return t('common.ui.noMatches', { query: words });
}
