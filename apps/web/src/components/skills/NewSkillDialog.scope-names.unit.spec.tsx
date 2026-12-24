import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({
    useSearchParams: () => ({ get: () => null }),
}));

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import messages from '../../../messages/de.json';
import type { Skill } from '@/lib/api/skills';
import { NewSkillDialog } from './NewSkillDialog';

const { newPage, detail } = messages.dashboard.skillsPage;
const createSkill = () =>
    Promise.resolve({ success: true as const, skill: { id: 'skill-1' } as Skill });

function renderInGerman(ideas: { id: string; label: string }[]) {
    render(
        <NextIntlClientProvider locale="de" messages={messages} timeZone="UTC">
            <NewSkillDialog createSkill={createSkill} ideas={ideas} />
        </NextIntlClientProvider>,
    );
}

function withIdea(message: string): string {
    return message.replace('{scope}', detail.idea);
}

describe('NewSkillDialog scope names', () => {
    it('names every scope in the language of the page', () => {
        renderInGerman([]);

        const names = [
            newPage.scopeTenantLabel,
            detail.mission,
            detail.work,
            detail.idea,
            detail.agent,
        ];
        for (const name of names) {
            expect(screen.getByText(name)).toBeTruthy();
        }
    });

    it('names the chosen scope in the parent field and in the hint below it', () => {
        renderInGerman([{ id: 'idea-1', label: 'Newsletter' }]);

        fireEvent.click(screen.getByText(detail.idea));

        expect(screen.getByText(withIdea(newPage.parentLabel))).toBeTruthy();
        expect(screen.getByText(withIdea(newPage.pickParentHint))).toBeTruthy();
    });
});
