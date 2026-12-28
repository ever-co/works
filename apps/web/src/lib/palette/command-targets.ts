/** The kinds of records a command of the search box can act on. */
export type PaletteTargetKind = 'agent' | 'mission' | 'work' | 'task';

/** One record a command can act on: only what its row and its question show. */
export interface PaletteTarget {
    kind: PaletteTargetKind;
    id: string;
    name: string;
    /** The role line of an Agent, the short name of a Task or a Work. */
    detail: string | null;
    /** The stored status; for a Work, the status of its schedule. */
    status: string | null;
    /** Whether the person may change it: its owner, or an editor of the Work. */
    canChange: boolean;
    /** A paused Work starts nothing, even while its schedule is active. */
    isWorkPaused?: boolean;
}

/** The targets of one read. */
export interface PaletteTargetPage {
    targets: PaletteTarget[];
    /** False when the workspace holds more than one read returns. */
    isComplete: boolean;
}
