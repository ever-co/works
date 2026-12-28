import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PaletteTarget } from '@/lib/palette/command-targets';
import { createEnTranslator } from '../__tests__/en-translator';
import { STATEFUL_COMMANDS } from './commands-stateful';
import { firstSelectableRow } from './sections';
import { targetRows } from './target-rows';
import type { PaletteStatefulCommand, PaletteStatefulCommandId } from './types';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn() }),
    usePathname: () => '/',
}));

const t = createEnTranslator();
const MESSAGES = join(__dirname, '../../../../messages');

function command(id: PaletteStatefulCommandId): PaletteStatefulCommand {
    const found = STATEFUL_COMMANDS.find((entry) => entry.id === id);
    if (!found) throw new Error(`No command ${id}`);
    return found;
}

function target(overrides: Partial<PaletteTarget> = {}): PaletteTarget {
    return {
        kind: 'agent',
        id: 'a1',
        name: 'Wren',
        detail: null,
        status: 'active',
        canChange: true,
        ...overrides,
    };
}

function reasonFor(id: PaletteStatefulCommandId, overrides: Partial<PaletteTarget>): string | null {
    return command(id).targetBlockedReason(t, target(overrides));
}

describe('commands that change something', () => {
    it('are the seven of the spec, each ending in dots because a question follows', () => {
        const labels = STATEFUL_COMMANDS.map((entry) => entry.label({ t } as never));
        expect(labels).toEqual([
            'Pause Agent…',
            'Resume Agent…',
            'Run Agent now…',
            'Pause Mission…',
            'Resume Mission…',
            'Run Work schedule now…',
            'Run Task…',
        ]);
    });

    it('are found by at least two other words in every language', () => {
        for (const file of readdirSync(MESSAGES)) {
            const messages = JSON.parse(readFileSync(join(MESSAGES, file), 'utf8'));
            const { aliases, commands } = messages.dashboard.commandPalette.stateful;
            for (const { id } of STATEFUL_COMMANDS) {
                const words = String(aliases[id]).split(',');
                const others = words.filter((word) => word.trim() !== commands[id]);
                expect(others.length, `${file} ${id}`).toBeGreaterThanOrEqual(2);
            }
        }
    });

    it('say what will happen before anything happens', () => {
        expect(command('pauseAgent').confirmation(t, target())).toEqual({
            title: 'Pause Wren?',
            body: 'A run in progress finishes first. After that, the Agent starts nothing new until you resume it.',
            action: 'Pause',
        });
    });

    it('cannot be chosen without a connection', () => {
        expect(command('runTask').blockedReason?.({ t, isOffline: true } as never)).toBe(
            "You're offline",
        );
        expect(command('runTask').blockedReason?.({ t, isOffline: false } as never)).toBeNull();
    });
});

describe('records a command cannot act on', () => {
    it("names the missing access on a colleague's record", () => {
        expect(reasonFor('pauseAgent', { canChange: false })).toBe('Needs owner access');
        expect(reasonFor('runTask', { kind: 'task', canChange: false })).toBe('Needs owner access');
        expect(reasonFor('runWorkSchedule', { kind: 'work', canChange: false })).toBe(
            'Needs editor access',
        );
    });

    it('follows the status of an Agent', () => {
        expect(reasonFor('pauseAgent', { status: 'running' })).toBeNull();
        expect(reasonFor('pauseAgent', { status: 'paused' })).toBe('Already paused');
        expect(reasonFor('resumeAgent', { status: 'paused' })).toBeNull();
        expect(reasonFor('resumeAgent', { status: 'active' })).toBe('Not paused');
        expect(reasonFor('runAgent', { status: 'paused' })).toBe('Resume it first');
        expect(reasonFor('runAgent', { status: 'draft' })).toBe('Not activated yet');
    });

    it('follows the status of a Mission', () => {
        expect(reasonFor('pauseMission', { kind: 'mission', status: 'active' })).toBeNull();
        expect(reasonFor('resumeMission', { kind: 'mission', status: 'failed' })).toBeNull();
        expect(reasonFor('resumeMission', { kind: 'mission', status: 'completed' })).toBe(
            'Already completed',
        );
    });

    it('needs a schedule that is on, of a Work that is on', () => {
        const work = { kind: 'work' as const };
        expect(reasonFor('runWorkSchedule', { ...work, status: 'active' })).toBeNull();
        expect(reasonFor('runWorkSchedule', { ...work, status: null })).toBe('No schedule');
        expect(reasonFor('runWorkSchedule', { ...work, status: 'paused' })).toBe(
            'Schedule is paused',
        );
        expect(
            reasonFor('runWorkSchedule', { ...work, status: 'active', isWorkPaused: true }),
        ).toBe('Work is paused');
    });

    it('come after the ones that can be chosen', () => {
        const rows = targetRows(t, command('pauseAgent'), [
            target({ id: 'a1', name: 'Asleep', status: 'paused' }),
            target({ id: 'a2', name: 'Wren', status: 'active' }),
        ]);
        expect(rows.map((row) => row.title)).toEqual(['Wren', 'Asleep']);
        expect(rows[1].disabledReason).toBe('Already paused');
        expect(firstSelectableRow(rows)?.title).toBe('Wren');
        expect(firstSelectableRow([rows[1]])).toBeNull();
    });
});
