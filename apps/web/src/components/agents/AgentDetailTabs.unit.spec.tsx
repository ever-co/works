import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { STRIP_FADE_CLASSES } from '@/components/works/detail/shared/strip-fade';
import { AgentDetailTabs } from './AgentDetailTabs';

const place = vi.hoisted(() => ({ pathname: '/en/agents/agent-1/inbox' }));
vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({
    usePathname: () => place.pathname,
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

describe('AgentDetailTabs', () => {
    it('has only the overview for a colleague’s Agent, also while the fleet is on', () => {
        render(<AgentDetailTabs agentId="agent-1" showComputer isReadOnly />);
        const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
        expect(hrefs).toEqual(['/agents/agent-1']);
    });

    it('reaches the Inbox by clicking, and keeps every existing tab where it was', () => {
        render(<AgentDetailTabs agentId="agent-1" />);
        const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
        expect(hrefs).toEqual([
            '/agents/agent-1',
            '/agents/agent-1/activity',
            '/agents/agent-1/terminal',
            '/agents/agent-1/instructions',
            '/agents/agent-1/skills',
            '/agents/agent-1/capabilities',
            '/agents/agent-1/mcp-servers',
            '/agents/agent-1/collaborators',
            '/agents/agent-1/budgets',
            '/agents/agent-1/safety',
            '/agents/agent-1/inbox',
            '/agents/agent-1/settings',
        ]);
    });

    it('marks the Inbox tab active on the inbox route', () => {
        render(<AgentDetailTabs agentId="agent-1" />);
        const inbox = screen.getByRole('link', { name: 'inbox' });
        expect(inbox.className).toContain('border-primary');
        expect(screen.getByRole('link', { name: 'settings' }).className).not.toContain(
            'border-primary',
        );
    });
});

describe('AgentDetailTabs on a page below a tab', () => {
    afterEach(() => {
        place.pathname = '/en/agents/agent-1/inbox';
    });

    it.each(['message-1', 'compose'])('keeps the Inbox tab open on inbox/%s', (page) => {
        place.pathname = `/org/acme/agents/agent-1/inbox/${page}`;
        render(<AgentDetailTabs agentId="agent-1" />);
        const open = screen
            .getAllByRole('link')
            .filter((link) => link.hasAttribute('aria-current'));
        expect(open.map((link) => link.textContent)).toEqual(['inbox']);
    });

    it('opens no other tab on the dashboard of the Agent', () => {
        place.pathname = '/org/acme/agents/agent-1';
        render(<AgentDetailTabs agentId="agent-1" />);
        const open = screen
            .getAllByRole('link')
            .filter((link) => link.hasAttribute('aria-current'));
        expect(open.map((link) => link.textContent)).toEqual(['dashboard']);
    });
});

describe('AgentDetailTabs keeps the open tab in sight', () => {
    // jsdom lays nothing out: the bar and the open tab get the places a browser would give them.
    const box = (left: number, right: number) => ({ left, right, width: right - left }) as DOMRect;

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('fades the side of the bar where more tabs are hidden', () => {
        vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300);
        vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900);

        render(<AgentDetailTabs agentId="agent-1" />);

        const bar = screen.getByRole('list');
        expect(bar).toHaveClass(...STRIP_FADE_CLASSES.split(' '));
        expect(bar).toHaveAttribute('data-more-right');
        expect(bar).not.toHaveAttribute('data-more-left');
    });

    it('scrolls the bar to an open tab behind its end', () => {
        vi.spyOn(HTMLUListElement.prototype, 'getBoundingClientRect').mockReturnValue(box(0, 300));
        vi.spyOn(HTMLAnchorElement.prototype, 'getBoundingClientRect').mockReturnValue(
            box(500, 560),
        );

        render(<AgentDetailTabs agentId="agent-1" />);

        expect(screen.getByRole('list').scrollLeft).toBeGreaterThanOrEqual(260);
        expect(screen.getByRole('link', { name: 'inbox' })).toHaveAttribute('aria-current', 'page');
        expect(screen.getByRole('link', { name: 'budgets' })).not.toHaveAttribute('aria-current');
    });
});

describe('AgentDetailTabs — the Computer tab', () => {
    it('is absent unless the fleet is on, leaving the strip exactly as it was', () => {
        render(<AgentDetailTabs agentId="agent-1" />);
        expect(screen.queryByRole('link', { name: 'computer' })).not.toBeInTheDocument();
        expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
            'dashboard',
            'activity',
            'terminal',
            'instructions',
            'skills',
            'capabilities',
            'mcpServers',
            'collaborators',
            'budgets',
            'safety',
            'inbox',
            'settings',
        ]);
    });

    it('sits immediately after Terminal when the fleet is on, and reaches the computer page', () => {
        render(<AgentDetailTabs agentId="agent-1" showComputer />);
        const labels = screen.getAllByRole('link').map((link) => link.textContent);
        expect(labels.indexOf('computer')).toBe(labels.indexOf('terminal') + 1);
        expect(screen.getByRole('link', { name: 'computer' })).toHaveAttribute(
            'href',
            '/agents/agent-1/computer',
        );
    });
});
