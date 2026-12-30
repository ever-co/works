import {
    EVENT_SOURCE_FAILURE_METADATA_KEY,
    EVENT_SOURCE_FAILURE_REASONS,
    EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY,
    type EventSourceFailure,
    type EventSourceUnreadPart,
} from '@ever-works/contracts';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { UserPlugin } from '@/lib/api/plugins';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/plugins', () => ({
    updatePluginSettings: vi.fn(),
    enablePlugin: vi.fn(),
    disablePlugin: vi.fn(),
}));
vi.mock('@/components/settings/PluginOAuthConnection', () => ({
    PluginOAuthConnection: () => null,
}));
vi.mock('./PluginReadme', () => ({ PluginReadme: () => null }));
vi.mock('./BringInOlderItems', () => ({ BringInOlderItems: () => null }));

import { PluginSettingsInline } from '@/components/settings/PluginSettingsInline';
import { PluginCard } from './PluginCard';
import { PluginSettings } from './PluginSettings';

const texts = localeMessages('de').dashboard.plugins;

const REFUSED: EventSourceFailure = {
    reason: 'credential_rejected',
    count: 1,
    firstFailedAt: '2026-12-17T12:05:00.000Z',
    lastFailedAt: '2026-12-17T12:05:00.000Z',
    lastReadAt: '2026-12-17T12:00:00.000Z',
};

function connector(failure: Partial<EventSourceFailure> | null, over = {}): UserPlugin {
    const metadata = failure
        ? { [EVENT_SOURCE_FAILURE_METADATA_KEY]: { ...REFUSED, ...failure } }
        : undefined;
    return {
        id: 'tracker-connector',
        pluginId: 'tracker-connector',
        name: 'Tracker Connector',
        category: 'connector',
        capabilities: ['connector', 'event-source'],
        state: 'loaded',
        installed: true,
        enabled: true,
        visibility: 'public',
        settings: {},
        settingsSchema: {
            type: 'object',
            properties: { apiToken: { type: 'string', title: 'API-Token', 'x-scope': 'user' } },
        },
        metadata,
        ...over,
    } as unknown as UserPlugin;
}

function show(element: ReactElement) {
    return render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            {element}
        </NextIntlClientProvider>,
    );
}

const PAGES = {
    'in Settings, Connectors': (plugin: UserPlugin) => (
        <PluginSettingsInline plugin={plugin} defaultExpanded />
    ),
    'on its own page': (plugin: UserPlugin) => <PluginSettings plugin={plugin} />,
};

describe.each(Object.entries(PAGES))('an event source that cannot be read, %s', (_where, page) => {
    it('says since when and what to do, above the form', () => {
        show(page(connector(REFUSED)));

        const sinceWhen = screen.getByText(
            'Seit dem 17. Dez. 2026 wurden keine neuen Ereignisse von Tracker gelesen.',
        );
        expect(screen.getByText(texts.eventSource.credentialRejected)).toBeTruthy();
        const field = screen.getByText('API-Token');
        const order = sinceWhen.compareDocumentPosition(field);
        expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('does not name a date for a source that never worked', () => {
        show(page(connector({ lastReadAt: null })));

        expect(screen.getByText('Von Tracker wurden noch keine Ereignisse gelesen.')).toBeTruthy();
    });

    it('says that a limit of the service needs nothing from the person', () => {
        show(page(connector({ reason: 'rate_limited', count: 3 })));

        expect(screen.getByText(texts.eventSource.rateLimited)).toBeTruthy();
    });

    it.each([
        ['it was read the last time', connector(null)],
        ['only two pulls failed', connector({ reason: 'unreachable', count: 2 })],
        ['the plugin is off', connector(REFUSED, { enabled: false })],
    ])('says nothing while %s', (_case, plugin) => {
        show(page(plugin));

        expect(screen.queryByRole('status')).toBeNull();
        expect(screen.queryByText(texts.eventSource.notReading)).toBeNull();
    });
});

describe('the label of an event source that cannot be read', () => {
    it('stands beside "Enabled" in Settings, Connectors, also while the block is closed', () => {
        show(<PluginSettingsInline plugin={connector(REFUSED)} />);

        expect(screen.getByText(texts.enabled)).toBeTruthy();
        expect(screen.getByText(texts.eventSource.notReading)).toBeTruthy();
    });

    it('stands on the card in Plugins', () => {
        show(<PluginCard plugin={connector(REFUSED)} />);

        expect(screen.getByText(texts.eventSource.notReading)).toBeTruthy();
    });

    it('is not on the card of a source that works', () => {
        show(<PluginCard plugin={connector(null)} />);

        expect(screen.queryByText(texts.eventSource.notReading)).toBeNull();
    });
});

describe('an event source of which only a part can be read', () => {
    const inPart = { count: 3, lastPartReadAt: REFUSED.lastFailedAt };

    it.each([
        ['on the card', PluginCard],
        ['in Settings, Connectors', PluginSettingsInline],
    ])('does not say that nothing is read %s', (_place, Place) => {
        show(<Place plugin={connector(inPart)} />);

        expect(screen.getByText(texts.eventSource.notReadingAll)).toBeVisible();
        expect(screen.queryByText(texts.eventSource.notReading)).toBeNull();
    });

    it('says since when not all of it has been read', () => {
        show(<PluginSettings plugin={connector(inPart)} />);

        expect(screen.getByRole('status').textContent).toContain(
            'Seit dem 17. Dez. 2026 wurden nicht alle Ereignisse von Tracker gelesen.',
        );
    });

    it('names the day the last part was read once nothing is read any more', () => {
        const failure = {
            lastFailedAt: '2026-12-20T12:00:00.000Z',
            lastPartReadAt: '2026-12-19T12:00:00.000Z',
        };
        show(<PluginSettings plugin={connector(failure)} />);

        expect(screen.getByRole('status').textContent).toContain(
            'Seit dem 19. Dez. 2026 wurden keine neuen Ereignisse von Tracker gelesen.',
        );
    });
});

describe('an event source that is read except for some of its parts', () => {
    const unread = (part: string, over: Partial<EventSourceUnreadPart> = {}) => ({
        part,
        reason: 'permission_missing',
        count: 3,
        firstFailedAt: '2026-12-17T12:05:00.000Z',
        lastFailedAt: '2026-12-17T12:15:00.000Z',
        start: { since: '2026-12-17T12:00:00.000Z', backfill: false },
        failedInThisSweep: false,
        ...over,
    });
    const withUnread = (...parts: unknown[]) =>
        connector(null, { metadata: { [EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY]: parts } });

    it.each(Object.entries(PAGES))('names them and says what to do, %s', (_where, page) => {
        show(page(withUnread(unread('deals'), unread('persons'))));

        expect(screen.getByRole('status').textContent).toBe(
            'Seit dem 17. Dez. 2026 wurden nicht alle Ereignisse von Tracker gelesen.' +
                `Nicht gelesen: deals und persons. ${texts.eventSource.permissionMissing}`,
        );
    });

    it('says what to do for each reason, and names the first day', () => {
        const failed = unread('team@example.com', {
            reason: 'failed',
            firstFailedAt: '2026-12-15T12:05:00.000Z',
        });
        show(<PluginSettings plugin={withUnread(unread('deals'), failed)} />);

        const text = screen.getByRole('status').textContent;
        expect(text).toContain('Seit dem 15. Dez. 2026');
        expect(text).toContain(`Nicht gelesen: deals. ${texts.eventSource.permissionMissing}`);
        expect(text).toContain(`Nicht gelesen: team@example.com. ${texts.eventSource.failed}`);
    });

    it('uses the name the service gave a channel, and else the id from the settings', () => {
        const garden = unread('C012', { name: '#garden', reason: 'not_a_member' });
        const hidden = unread('C034', { reason: 'not_a_member' });
        show(<PluginSettings plugin={withUnread(garden, hidden)} />);

        expect(screen.getByRole('status').textContent).toContain(
            `Nicht gelesen: #garden und C034. ${texts.eventSource.notAMember}`,
        );
    });

    it('has the label for a part on the card and in Settings, Connectors', () => {
        const plugin = withUnread(unread('deals'));
        show(<PluginCard plugin={plugin} />);
        show(<PluginSettingsInline plugin={plugin} />);

        expect(screen.getAllByText(texts.eventSource.notReadingAll)).toHaveLength(2);
    });

    it('says nothing before the third failed read, nor for a connector that is switched off', () => {
        show(<PluginSettings plugin={withUnread(unread('deals', { count: 2 }))} />);
        show(<PluginSettings plugin={{ ...withUnread(unread('deals')), enabled: false }} />);

        expect(screen.queryByRole('status')).toBeNull();
    });

    it('speaks of the source alone while nothing of it can be read', () => {
        const metadata = {
            [EVENT_SOURCE_FAILURE_METADATA_KEY]: REFUSED,
            [EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY]: [unread('deals')],
        };
        show(<PluginSettings plugin={connector(null, { metadata })} />);

        const text = screen.getByRole('status').textContent;
        expect(text).toContain(texts.eventSource.credentialRejected);
        expect(text).not.toContain('deals');
    });
});

it('has something to do for every reason an event source cannot be read', () => {
    const notices = EVENT_SOURCE_FAILURE_REASONS.map((reason) => {
        const { unmount } = show(<PluginSettings plugin={connector({ reason, count: 3 })} />);
        const text = screen.getByRole('status').textContent;
        unmount();
        return text;
    });

    expect(new Set(notices).size).toBe(EVENT_SOURCE_FAILURE_REASONS.length);
});
