import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ImportPreview } from '@/lib/api/account-transfer.types';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, unknown>) => {
        if (values === undefined) {
            return key;
        }
        return `${key} ${JSON.stringify(values)}`;
    },
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/account-transfer', () => ({ applyPull: vi.fn() }));
vi.mock('@/lib/account/account-import.client', () => ({
    applyAccountImport: vi.fn(),
    previewAccountImport: vi.fn(),
}));

import { ImportFlow } from './ImportFlow';

function preview(overrides: Partial<ImportPreview>): ImportPreview {
    return {
        valid: true,
        errors: [],
        version: 2,
        includesSecrets: false,
        hasMaskedSecrets: false,
        profile: { username: 'lena.hart', email: 'lena.hart@example.com' },
        workCount: 1,
        totalItemCount: 0,
        userPluginCount: 0,
        conflicts: [],
        missingPlugins: [],
        ...overrides,
    };
}

/** The value shown next to a label of the preview summary. */
function countBeside(label: string): string | null | undefined {
    return screen.getByText(label).nextElementSibling?.textContent;
}

describe('ImportFlow preview of the Agents, Skills and Tasks of a file', () => {
    it('shows how many Agents, Skills and Tasks the file holds before it is applied', () => {
        render(
            <ImportFlow
                onClose={vi.fn()}
                initialPreview={preview({ agentCount: 2, skillCount: 3, taskCount: 0 })}
            />,
        );

        expect(countBeside('agents')).toBe('2');
        expect(countBeside('skills')).toBe('3');
        expect(countBeside('tasks')).toBe('0');
        expect(countBeside('userPlugins')).toBe('0');
    });

    it('says under a count how many of them the import will skip, and why', () => {
        render(
            <ImportFlow
                onClose={vi.fn()}
                initialPreview={preview({
                    agentCount: 2,
                    skillCount: 3,
                    taskCount: 1,
                    agentsSkipped: 1,
                    skillsSkipped: 3,
                })}
            />,
        );

        expect(countBeside('agents')).toBe('2');
        expect(screen.getByText('willBeSkipped {"count":1}')).toBeInTheDocument();
        expect(screen.getByText('willBeSkipped {"count":3}')).toBeInTheDocument();
        expect(screen.getByText('skippedReason')).toBeInTheDocument();
    });

    it('says nothing about skipping when the import skips none', () => {
        render(
            <ImportFlow
                onClose={vi.fn()}
                initialPreview={preview({ agentCount: 2, skillCount: 3, agentsSkipped: 0 })}
            />,
        );

        expect(countBeside('agents')).toBe('2');
        expect(screen.queryByText(/willBeSkipped/)).toBeNull();
        expect(screen.queryByText('skippedReason')).toBeNull();
    });

    it('shows no such rows for a file without them', () => {
        render(<ImportFlow onClose={vi.fn()} initialPreview={preview({ version: 1 })} />);

        expect(screen.getByText('works')).toBeInTheDocument();
        expect(screen.queryByText('agents')).toBeNull();
        expect(screen.queryByText('skills')).toBeNull();
        expect(screen.queryByText('tasks')).toBeNull();
    });
});
