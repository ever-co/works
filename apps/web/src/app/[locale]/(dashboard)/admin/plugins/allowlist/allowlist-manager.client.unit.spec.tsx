import React from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages, rawText } from '@/lib/__tests__/locale-messages';
import { AllowlistManager } from './allowlist-manager.client';

const text = (key: string) => rawText('de', `dashboard.adminPluginAllowlist.${key}`);

const ENTRY = {
    id: 'entry-1',
    packageName: '@some-vendor/cool-plugin',
    versionRange: '^2.0.0',
    source: 'npm' as const,
    enabled: true,
    createdAt: '2026-12-01T09:00:00.000Z',
};
const OTHER = { ...ENTRY, id: 'entry-2', packageName: '@some-vendor/other-plugin' };

describe('AllowlistManager', () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        vi.stubGlobal('confirm', () => true);
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
                <AllowlistManager initial={[ENTRY]} />
            </NextIntlClientProvider>,
        );
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        fetchMock.mockReset();
    });

    function press(label: string) {
        fireEvent.click(screen.getByRole('button', { name: text(label) }));
    }

    function addOther() {
        fireEvent.change(screen.getByLabelText(text('packageName')), {
            target: { value: OTHER.packageName },
        });
        fireEvent.change(screen.getByLabelText(text('versionRange')), {
            target: { value: OTHER.versionRange },
        });
        press('submit');
    }

    it('adds a package and shows it in the list', async () => {
        fetchMock.mockResolvedValue(Response.json(OTHER, { status: 201 }));

        addOther();

        expect(await screen.findByText(OTHER.packageName)).toBeInTheDocument();
        const [address, init] = fetchMock.mock.calls[0];
        expect(address).toBe('/api/admin/plugins/allowlist');
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body)).toEqual({
            packageName: OTHER.packageName,
            versionRange: OTHER.versionRange,
            source: 'npm',
            enabled: true,
        });
    });

    it('switches an entry off', async () => {
        fetchMock.mockResolvedValue(Response.json({ ...ENTRY, enabled: false }));

        press('enabled');

        expect(await screen.findByRole('button', { name: text('disabled') })).toBeInTheDocument();
        const [address, init] = fetchMock.mock.calls[0];
        expect(address).toBe('/api/admin/plugins/allowlist/entry-1');
        expect(init.method).toBe('PATCH');
        expect(init.body).toBe(JSON.stringify({ enabled: false }));
    });

    it('removes an entry, which is answered without a text', async () => {
        fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

        press('remove');

        await waitFor(() => expect(screen.queryByText(ENTRY.packageName)).not.toBeInTheDocument());
        expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/plugins/allowlist/entry-1');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows the reason of the API and keeps the list', async () => {
        const message = 'Platform admin access required';
        fetchMock.mockResolvedValue(Response.json({ message }, { status: 403 }));

        press('remove');

        expect(await screen.findByRole('alert')).toHaveTextContent(message);
        expect(screen.getByText(ENTRY.packageName)).toBeInTheDocument();
    });

    it('says it in the language of the page when the answer has no reason', async () => {
        fetchMock.mockResolvedValue(new Response('<html></html>', { status: 409 }));

        addOther();

        expect(await screen.findByRole('alert')).toHaveTextContent(text('changeFailed'));
        expect(screen.getByLabelText(text('packageName'))).toHaveValue(OTHER.packageName);
    });

    it('never shows the text of the browser when no answer comes', async () => {
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

        press('enabled');

        const alert = await screen.findByRole('alert');
        expect(alert).not.toHaveTextContent('Failed to fetch');
        expect(alert).not.toBeEmptyDOMElement();
    });
});
