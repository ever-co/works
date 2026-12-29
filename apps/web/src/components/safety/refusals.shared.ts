import type {
    RailRefusalAgent,
    RailRefusalDto,
    RailRefusalGroupDto,
    RailRefusalListDto,
    SafetyReasonCode,
} from '@ever-works/contracts';

export interface AgentName {
    id: string;
    name: string;
}

/** One line of the log: a single stop, or a day on which the same stop came again and again. */
export type RefusalLine =
    | { kind: 'stop'; id: string; at: string; stop: RailRefusalDto }
    | { kind: 'group'; id: string; at: string; group: RailRefusalGroupDto };

/** Reasons whose own sentence leaves out a detail the API wrote down: which cap, tool or rule. */
const REASONS_WITH_DETAIL: readonly SafetyReasonCode[] = [
    'cap-reached',
    'grant-denied',
    'rule-blocked',
    'policy-refused',
];

/** Tools that act on a computer: a held call waits in My Decisions and runs once approved. */
const COMPUTER_TOOL_PREFIX = 'fleet_';

/** `rung-held` is `rungHeld` in the messages: their keys carry no dash. */
export function messageKey(id: string): string {
    return id.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

/** Everything read so far, newest first. */
export function refusalLines(log: RailRefusalListDto): RefusalLine[] {
    const stops: RefusalLine[] = log.items.map((stop) => ({
        kind: 'stop',
        id: stop.id,
        at: stop.createdAt,
        stop,
    }));
    const groups: RefusalLine[] = log.groups.map((group) => ({
        kind: 'group',
        id: group.collapseKey,
        at: group.lastAt,
        group,
    }));
    return [...stops, ...groups].sort((a, b) => b.at.localeCompare(a.at));
}

/** The next page after the pages before it. Pages can share their border row, so it is kept once. */
export function appendRefusals(
    before: RailRefusalListDto,
    page: RailRefusalListDto,
): RailRefusalListDto {
    const known = new Set(before.items.map((item) => item.id));
    const added = page.items.filter((item) => !known.has(item.id));
    return { ...page, items: [...before.items, ...added] };
}

export function requestedTool(stop: RailRefusalDto): string | null {
    const tool = stop.requested?.toolName;
    return typeof tool === 'string' ? tool : null;
}

export function reasonDetail(stop: RailRefusalDto): string | null {
    if (!REASONS_WITH_DETAIL.includes(stop.reasonCode)) return null;
    return stop.summary;
}

export function waitsInDecisions(stop: RailRefusalDto): boolean {
    if (stop.verdict !== 'held') return false;
    return requestedTool(stop)?.startsWith(COMPUTER_TOOL_PREFIX) ?? false;
}

/** The Agent of a line as the screen shows it. `none`: the line is about no Agent. */
export type AgentOfLine =
    | { kind: 'none' }
    | { kind: 'deleted' }
    /** The API sent no name and this page has none either. */
    | { kind: 'unnamed'; id: string }
    | { kind: 'named'; id: string; name: string; canOpen: boolean };

/** `loadedNames` serves an API that does not send the names with the log. */
export function agentOfLine(
    { agentId, agentName, canOpenAgent }: RailRefusalAgent,
    loadedNames: ReadonlyMap<string, string>,
): AgentOfLine {
    if (agentId === null) return { kind: 'none' };
    if (agentName === null) return { kind: 'deleted' };
    const name = agentName ?? loadedNames.get(agentId);
    if (name === undefined) return { kind: 'unnamed', id: agentId };
    return { kind: 'named', id: agentId, name, canOpen: canOpenAgent !== false };
}
