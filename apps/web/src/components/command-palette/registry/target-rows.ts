import { AGENT_STATUS_KEY } from '@/components/agents/agent-card.shared';
import type { PaletteTarget } from '@/lib/palette/command-targets';
import { PALETTE_KINDS, statusBadge } from './kinds';
import { PALETTE_FILTERED_ROWS, type PaletteRow } from './sections';
import type { PaletteStatefulCommand, PaletteTranslator } from './types';

function translatedOrNull(t: PaletteTranslator, key: string): string | null {
    if (!t.has(key)) return null;
    return t(key);
}

/** The status word the record's own pages use. A Work has none: its schedule decides. */
function targetBadge(t: PaletteTranslator, target: PaletteTarget): string | null {
    const { kind, status } = target;
    if (kind === 'work' || !status) return null;
    if (kind === 'mission') return translatedOrNull(t, `dashboard.missionsPage.statuses.${status}`);
    if (kind === 'agent') {
        const key = (AGENT_STATUS_KEY as Record<string, string | undefined>)[status];
        if (!key) return null;
        return translatedOrNull(t, `dashboard.agentsPage.card.${key}`);
    }
    return statusBadge(t, kind, status);
}

function targetRow(
    t: PaletteTranslator,
    command: PaletteStatefulCommand,
    target: PaletteTarget,
): PaletteRow {
    return {
        key: `target:${target.kind}:${target.id}`,
        icon: PALETTE_KINDS[target.kind].icon,
        title: target.name,
        subtitle: target.detail,
        badge: targetBadge(t, target),
        disabledReason: command.targetBlockedReason(t, target),
        action: { type: 'target', target },
        filter: null,
    };
}

/** The rows of the second step: what can be chosen first, then the rest with the reason why not. */
export function targetRows(
    t: PaletteTranslator,
    command: PaletteStatefulCommand,
    targets: readonly PaletteTarget[],
): PaletteRow[] {
    const rows = targets.map((target) => targetRow(t, command, target));
    const selectable = rows.filter((row) => !row.disabledReason);
    const blocked = rows.filter((row) => row.disabledReason);
    return [...selectable, ...blocked].slice(0, PALETTE_FILTERED_ROWS);
}
