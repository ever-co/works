import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
}));
const push = vi.fn();
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }), Link: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const startFromPrompt = vi.fn();
vi.mock('@/lib/hooks/use-start-from-prompt', () => ({ useStartFromPrompt: () => startFromPrompt }));
vi.mock('@/lib/hooks/use-chat-panel', () => ({ useChatPanel: () => null }));
vi.mock('@/app/actions/dashboard/missions', () => ({ createMissionAction: vi.fn() }));
const browserApiFetch = vi.fn();
vi.mock('@/lib/api/browser-api', () => ({
    browserApiFetch: (...args: unknown[]) => browserApiFetch(...args),
}));

import { NewPageClient } from './NewPageClient';

const TEMPLATES = ['web', 'classic', 'one', 'two', 'three', 'four', 'five', 'six'].map((id) => ({
    id,
    name: `Template ${id}`,
    description: `About ${id}`,
    isDefault: id === 'classic',
    sourceType: 'built_in',
    originType: 'standard',
    defaultForWorkKinds: id === 'web' ? ['website'] : [],
}));

function answer(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status });
}

function shownTemplates(): string[] {
    return screen
        .getAllByRole('button', { name: /^Template / })
        .map((button) => button.getAttribute('data-testid') ?? '');
}

function describeAndSubmit() {
    fireEvent.change(screen.getByTestId('new-prompt'), {
        target: { value: 'A site for our bakery in Lyon' },
    });
    fireEvent.click(screen.getByTestId('new-prompt-submit'));
}

beforeEach(() => {
    push.mockClear();
    startFromPrompt.mockClear();
    browserApiFetch.mockReset();
    browserApiFetch.mockImplementation(async (path: string) => {
        if (path === '/api/works/website-templates') {
            return answer({ status: 'success', templates: TEMPLATES });
        }
        return answer([]);
    });
});

afterEach(cleanup);

describe('/new — start a Work from a template', () => {
    it('shows six templates of the kind, the default first, and the rest on demand', async () => {
        render(<NewPageClient initialType="website" />);
        expect(await screen.findByTestId('new-template-web')).toBeTruthy();
        expect(shownTemplates()).toHaveLength(6);
        expect(shownTemplates()[0]).toBe('new-template-web');
        fireEvent.click(screen.getByTestId('new-template-all'));
        expect(shownTemplates()).toHaveLength(8);
    });

    it('carries the chosen template to the create form and to the chat', async () => {
        render(<NewPageClient initialType="website" />);
        fireEvent.click(await screen.findByTestId('new-template-classic'));
        describeAndSubmit();
        expect(push).toHaveBeenCalledWith('/works/new?mode=ai&kind=website&template=classic');
        expect(startFromPrompt.mock.calls[0][1]).toMatchObject({
            websiteTemplate: { id: 'classic', name: 'Template classic' },
        });
    });

    it('sends no template when none is chosen, or when the kind changes afterwards', async () => {
        render(<NewPageClient initialType="website" />);
        fireEvent.click(await screen.findByTestId('new-template-classic'));
        fireEvent.click(screen.getByTestId('new-chip-blog'));
        describeAndSubmit();
        expect(push).toHaveBeenCalledWith('/works/new?mode=ai&kind=blog');
    });

    it('asks for no templates while the kind is not a Work with a website', () => {
        render(<NewPageClient initialType="mission" />);
        fireEvent.click(screen.getByTestId('new-chip-repo'));
        expect(browserApiFetch).not.toHaveBeenCalled();
    });

    it('says when the templates could not be loaded, and tries again', async () => {
        browserApiFetch.mockResolvedValueOnce(answer({}, 502));
        render(<NewPageClient initialType="website" />);
        fireEvent.click(await screen.findByText('dashboard.newPage.templates.retry'));
        expect(await screen.findByTestId('new-template-web')).toBeTruthy();
    });
});
