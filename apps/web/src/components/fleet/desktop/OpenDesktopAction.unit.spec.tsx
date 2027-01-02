import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FleetNodeView } from '@ever-works/contracts';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, unknown>) =>
        values ? `${key}:${Object.values(values).join(',')}` : key,
    useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('@/components/ui/tooltip', () => ({
    Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import '../modules/fl-07-desktop';
import { getComputerActions } from '../registry';
import OpenDesktopAction from './OpenDesktopAction';

const node = (over: Partial<FleetNodeView> = {}): FleetNodeView =>
    ({
        id: 'n1',
        name: 'build-01',
        kind: 'node',
        status: 'online',
        platform: 'linux/x64',
        capabilities: [],
        consents: { work: true, attend: true, manage: false },
        persisted: true,
        viewerRole: 'owner',
        ...over,
    }) as FleetNodeView;

const withoutAttend = { work: true, attend: false, manage: false, usageScan: false };
const theButton = () => screen.getByTestId('fleet-computer-desktop');

describe('the Desktop button of a computer header', () => {
    it('takes the place of the placeholder only while the desktop is switched on', () => {
        const on = getComputerActions('header', { FLEET_DESKTOP_ENABLED: true });
        expect(on.map((action) => action.replaces)).toEqual(['desktop']);
        expect(getComputerActions('header', {})).toEqual([]);
    });

    it('opens the Desktop tab of the computer', () => {
        render(<OpenDesktopAction node={node()} flags={{}} />);
        expect(theButton().getAttribute('href')).toBe('/fleet/computers/n1?tab=desktop');
    });

    it('names the start flag while the computer was not started for live viewing', () => {
        render(<OpenDesktopAction node={node({ consents: withoutAttend })} flags={{}} />);
        expect(theButton()).toBeDisabled();
        expect(theButton()).toHaveTextContent('consentMissing:--attend,build-01');
    });

    it('sends the owner of a desktop app to its tray, not to a command', () => {
        const desktopApp = node({
            kind: 'desktop-node',
            consents: withoutAttend,
            link: { state: 'connected' } as FleetNodeView['link'],
        });
        render(<OpenDesktopAction node={desktopApp} flags={{}} />);
        expect(theButton()).toBeDisabled();
        expect(theButton()).toHaveTextContent('consents.trayHint:consents.attend,build-01');
    });

    it('stays disabled for a person who may not see the screen', () => {
        render(<OpenDesktopAction node={node()} flags={{}} allowed={false} />);
        expect(theButton()).toBeDisabled();
        expect(theButton()).toHaveTextContent('permissionDenied.title:build-01');
    });
});
