import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/app/actions/plugins', () => ({
    enableWorkPlugin: vi.fn(),
    disableWorkPlugin: vi.fn(),
    setActiveCapability: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import { WorkPluginsList } from './WorkPluginsList';

afterEach(cleanup);

function installedOnlyKnob(): Element | null {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <WorkPluginsList workId="work-1" plugins={[]} />
        </NextIntlClientProvider>,
    );
    const track = screen.getByRole('checkbox', { name: 'Show installed only' }).parentElement;
    return track?.firstElementChild ?? null;
}

describe('WorkPluginsList installed-only switch in a right-to-left page', () => {
    it('starts the knob at the inline start of the track', () => {
        const knob = installedOnlyKnob();

        expect(knob).toHaveClass('start-0.5');
        expect(knob).not.toHaveClass('left-0.5');
    });

    it('slides the knob leftward when on', () => {
        expect(installedOnlyKnob()).toHaveClass('translate-x-4', 'rtl:-translate-x-4');
    });

    it('keeps the knob at the start when off', () => {
        const knob = installedOnlyKnob();
        fireEvent.click(screen.getByRole('checkbox', { name: 'Show installed only' }));

        expect(knob).toHaveClass('translate-x-0');
        expect(knob).not.toHaveClass('rtl:-translate-x-4');
    });
});
