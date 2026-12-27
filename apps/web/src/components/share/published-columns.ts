import type { PublishedColumnKey } from '@ever-works/contracts/api';

interface ColumnLook {
    /** Leaf of `share.columns`. */
    nameKey: 'backlog' | 'inFlight' | 'needsYou' | 'done';
    dotClass: string;
    headerClass: string;
    countClass: string;
}

/** The four published columns in board order, in the colours the private board gives their work. */
export const PUBLISHED_COLUMN_ORDER: readonly PublishedColumnKey[] = [
    'backlog',
    'in_flight',
    'needs_you',
    'done',
];

export const PUBLISHED_COLUMN_LOOKS: Readonly<Record<PublishedColumnKey, ColumnLook>> = {
    backlog: {
        nameKey: 'backlog',
        dotClass: 'bg-slate-400',
        headerClass: 'bg-slate-50 dark:bg-slate-950/20 border-slate-200 dark:border-slate-700/40',
        countClass: 'bg-slate-100 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300',
    },
    in_flight: {
        nameKey: 'inFlight',
        dotClass: 'bg-warning',
        headerClass: 'bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/40',
        countClass: 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300',
    },
    needs_you: {
        nameKey: 'needsYou',
        dotClass: 'bg-violet-500',
        headerClass:
            'bg-violet-50 dark:bg-violet-950/20 border-violet-200 dark:border-violet-800/40',
        countClass: 'bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300',
    },
    done: {
        nameKey: 'done',
        dotClass: 'bg-success',
        headerClass:
            'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40',
        countClass: 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300',
    },
};
