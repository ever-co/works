import {
    matchesAnyToolPattern,
    TOOL_GRANT_PATTERN,
    type AgentStoredToolGrant,
    type ScopeToolAccessPayload,
    type ScopeToolAccessRow,
    type ToolGrantChainEntry,
    type ToolGrantSource,
} from '@ever-works/contracts';
import type { AgentAccessLevelRow } from '@/components/agents/agent-access-levels.shared';
import {
    composeGrantForToggle,
    toolToggleState,
} from '@/components/agents/agent-capabilities.shared';

/**
 * Tool access card of a Work and an Organization: the rules, without React.
 * What a switch may do and what it writes comes from the same functions as the
 * Agent's Capabilities tab.
 */

export interface ToolAccessTarget {
    scopeType: 'organization' | 'work';
    scopeId: string;
}

export type ToolAccessChange =
    | { kind: 'tool'; name: string; allowed: boolean }
    | { kind: 'add-rule'; rule: string }
    | { kind: 'remove-rule'; rule: string };

export interface ToolAccessView {
    access: ScopeToolAccessPayload;
    levels: AgentAccessLevelRow[];
}

/** The `view` is null when the change is saved and only the fresh list is missing. */
export type ToolAccessResult =
    | { success: true; view: ToolAccessView | null }
    | { success: false; reason: 'reapproval' | 'failed' };

/** The levels above a Work or an Organization. `default`: above, without a name to give. */
export type LevelAbove = 'default' | 'tenant' | 'organization';

export type ToolAccessState =
    | { kind: 'allowed' }
    | { kind: 'blocked-here' }
    | { kind: 'blocked-by-rule' }
    | { kind: 'blocked-above'; level: LevelAbove };

export interface RuleAbove {
    rule: string;
    level: LevelAbove;
}

interface ToolGrantLists {
    allow?: string[];
    deny: string[];
    note?: string;
}

const normalized = (text: string): string => text.trim().toLowerCase();

function sameRule(left: string, right: string): boolean {
    return normalized(left) === normalized(right);
}

function hasRule(rules: readonly string[], rule: string): boolean {
    return rules.some((existing) => sameRule(existing, rule));
}

export function isToolRule(text: string): boolean {
    return TOOL_GRANT_PATTERN.test(text.trim());
}

/** A PUT replaces the whole row, so what the row already says is always sent along. */
function listsOf(row: AgentStoredToolGrant | null): ToolGrantLists {
    const lists: ToolGrantLists = { deny: [...(row?.deny ?? [])] };
    if (row?.allow) lists.allow = [...row.allow];
    if (row?.note) lists.note = row.note;
    return lists;
}

export function applyToolAccessChange(
    row: AgentStoredToolGrant | null,
    change: ToolAccessChange,
): ToolGrantLists {
    if (change.kind === 'tool') {
        return composeGrantForToggle({ name: change.name }, row, change.allowed);
    }
    const lists = listsOf(row);
    if (change.kind === 'remove-rule') {
        lists.deny = lists.deny.filter((rule) => !sameRule(rule, change.rule));
        return lists;
    }
    if (!hasRule(lists.deny, change.rule)) lists.deny.push(change.rule.trim());
    return lists;
}

/** Nothing left to say at this level: the row goes, and the level only inherits again. */
export function saysNothing(lists: ToolGrantLists): boolean {
    const narrowsNothing = lists.allow === undefined && lists.deny.length === 0;
    return narrowsNothing && !lists.note;
}

export function hasOwnRules(row: AgentStoredToolGrant | null): boolean {
    if (!row) return false;
    return row.allow !== null || (row.deny ?? []).length > 0;
}

/** The blocking rules of this level that no switch of the list stands for. */
export function rulesByName(access: ScopeToolAccessPayload): string[] {
    return unlistedRules(access, access.grantRow?.deny ?? []);
}

/** The same rules of the levels above. They count here too, and only their own level removes them. */
export function rulesByNameAbove(access: ScopeToolAccessPayload): RuleAbove[] {
    const above = access.grants.chain.filter((entry) => entry.scope !== access.scopeType);
    return above.flatMap((entry) => {
        const level = levelAbove(entry.scope);
        return unlistedRules(access, entry.deny).map((rule) => ({ rule, level }));
    });
}

function unlistedRules(access: ScopeToolAccessPayload, rules: readonly string[]): string[] {
    const listed = access.tools.map((tool) => tool.name);
    return rules.filter((rule) => !hasRule(listed, rule));
}

/** Some tool is blocked at this level, whether the list shows it or only a rule names it. */
export function blocksSomething(access: ScopeToolAccessPayload): boolean {
    const isListedToolBlocked = access.tools.some((tool) => !tool.decision.allowed);
    return isListedToolBlocked || access.grants.matrix.deny.length > 0;
}

function levelAbove(scope: ToolGrantSource | undefined): LevelAbove {
    if (scope === 'tenant' || scope === 'organization') return scope;
    return 'default';
}

/**
 * A tool that no allow list names is refused without a named level (`default`).
 * The level whose list leaves it out is the one a person has to change.
 */
function levelThatLeavesOut(
    chain: readonly ToolGrantChainEntry[],
    toolName: string,
    ownScope: ToolGrantSource,
): LevelAbove {
    const above = chain.filter((entry) => entry.scope !== ownScope);
    const narrowing = above.findLast((entry) => {
        const hasAllowList = entry.allow.length > 0 || entry.rejected.length > 0;
        return hasAllowList && !matchesAnyToolPattern(entry.allow, toolName);
    });
    return levelAbove(narrowing?.scope);
}

export function toolAccessState(
    tool: ScopeToolAccessRow,
    access: ScopeToolAccessPayload,
): ToolAccessState {
    const { chain } = access.grants;
    const state = toolToggleState(tool, access.grantRow, chain, access.scopeType);
    if (state.kind === 'pattern-denied') return { kind: 'blocked-by-rule' };
    if (state.kind === 'upstream-denied') {
        const named = levelAbove(state.scope);
        if (named !== 'default') return { kind: 'blocked-above', level: named };
        const level = levelThatLeavesOut(chain, tool.name, access.scopeType);
        return { kind: 'blocked-above', level };
    }
    if (tool.decision.allowed) return { kind: 'allowed' };
    // Two lists of allowed tools: adding the tool to the one of this level
    // changes nothing while the level above leaves it out.
    const leftOutBy = levelThatLeavesOut(chain, tool.name, access.scopeType);
    if (leftOutBy !== 'default') return { kind: 'blocked-above', level: leftOutBy };
    return { kind: 'blocked-here' };
}
