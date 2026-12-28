// MemoryShell — document types and the filter chips read in the page's language, and the chips keep
// sending the stored values.

import React, { type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import {
    KB_DOCUMENT_CLASSES,
    KB_DOCUMENT_SOURCES,
    KB_DOCUMENT_STATUSES,
} from '@ever-works/contracts';
import { localeMessages, localeNames } from '@/lib/__tests__/locale-messages';
import type { MemoryDocument, MemoryFacet, MemoryResponse } from '@/lib/api/memory-types';

const { browserApiFetch } = vi.hoisted(() => ({ browserApiFetch: vi.fn() }));

vi.mock('./company-documents/NewCompanyDocumentButton', () => ({
    NewCompanyDocumentButton: () => <button type="button">new company document</button>,
}));
vi.mock('@/lib/api/browser-api', () => ({ browserApiFetch }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/components/help/HelpLink', () => ({ HelpLink: () => null }));
vi.mock('./MemoryReviewPanel', () => ({ MemoryReviewPanel: () => null }));
vi.mock('./MemoryFilesPanel', () => ({ MemoryFilesPanel: () => null }));
vi.mock('./MemoryUploadsPanel', () => ({ MemoryUploadsPanel: () => null }));
vi.mock('./AgentMemoryPanel', () => ({ AgentMemoryPanel: () => null }));
vi.mock('./MemoryConsolidationSettings', () => ({ MemoryConsolidationSettings: () => null }));
vi.mock('@/components/knowledge/LibraryPanel', () => ({ LibraryPanel: () => null }));

import { MemoryShell } from './MemoryShell';

function facet(value: string): MemoryFacet {
    return { value, label: value, count: 1 };
}

function memoryWith(facets: Partial<MemoryResponse['facets']>): MemoryResponse {
    return {
        documents: [],
        counts: { documents: 0, indexed: 0 },
        facets: { types: [], works: [], sources: [], statuses: [], ...facets },
    };
}

const everyValue = memoryWith({
    types: KB_DOCUMENT_CLASSES.map(facet),
    sources: KB_DOCUMENT_SOURCES.map(facet),
    statuses: KB_DOCUMENT_STATUSES.map(facet),
});

function renderShell(locale: string, initial: MemoryResponse, onError = vi.fn()) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} onError={onError}>
            <MemoryShell initial={initial} />
        </NextIntlClientProvider>,
    );
    return onError;
}

function chipLabel(chip: string): string | null {
    const button = screen.getByTestId(`memory-filter-chip-${chip}`);
    return button.firstElementChild?.textContent ?? null;
}

const brandDocument: MemoryDocument = {
    id: 'document-1',
    title: 'Tone of voice',
    description: null,
    path: 'brand/tone.md',
    workId: null,
    workName: null,
    class: 'brand',
    status: 'active',
    source: 'user',
    updatedAt: '2026-08-01T12:00:00.000Z',
    lastIndexedAt: null,
};

describe('MemoryShell — document type', () => {
    it.each([
        ['en', 'Brand'],
        ['de', 'Marke'],
        ['ar', 'العلامة التجارية'],
    ])('is written on the row in %s', (locale, label) => {
        renderShell(locale, { ...memoryWith({}), documents: [brandDocument] });
        const row = screen.getByTestId('memory-doc-document-1');
        expect(within(row).getByText(label)).toBeInTheDocument();
    });
});

describe('MemoryShell — filter labels', () => {
    beforeEach(() => {
        window.localStorage.clear();
        browserApiFetch.mockReset();
    });

    it.each([
        ['en', { type: 'Brand', source: 'User', status: 'Active' }],
        ['de', { type: 'Marke', source: 'Benutzer', status: 'Aktiv' }],
        ['ar', { type: 'العلامة التجارية', source: 'المستخدم', status: 'نشط' }],
    ])('shows the type, source and status in %s', (locale, expected) => {
        renderShell(locale, everyValue);
        expect(chipLabel('type:brand')).toBe(expected.type);
        expect(chipLabel('source:user')).toBe(expected.source);
        expect(chipLabel('status:active')).toBe(expected.status);
    });

    it.each(localeNames())('has a label for every value the API sends in %s', (locale) => {
        const onError = renderShell(locale, everyValue);
        const chips = [
            ...KB_DOCUMENT_CLASSES.map((value) => ['type', value]),
            ...KB_DOCUMENT_SOURCES.map((value) => ['source', value]),
            ...KB_DOCUMENT_STATUSES.map((value) => ['status', value]),
        ];
        for (const [kind, value] of chips) {
            expect(chipLabel(`${kind}:${value}`), `${kind} ${value}`).not.toBe(value);
        }
        expect(onError).not.toHaveBeenCalled();
    });

    it('shows a value it has no label for as it comes', () => {
        const onError = renderShell('de', memoryWith({ types: [facet('playbook')] }));
        expect(chipLabel('type:playbook')).toBe('playbook');
        expect(onError).not.toHaveBeenCalled();
    });

    it('filters by the stored value', async () => {
        browserApiFetch.mockResolvedValue(
            new Response(JSON.stringify(everyValue), {
                headers: { 'Content-Type': 'application/json' },
            }),
        );
        renderShell('de', everyValue);
        const chip = screen.getByTestId('memory-filter-chip-type:brand');
        fireEvent.click(within(chip).getByText('Marke'));
        await waitFor(() => expect(browserApiFetch).toHaveBeenCalled());
        expect(String(browserApiFetch.mock.calls[0][0])).toContain('type=brand');
    });
});

describe('MemoryShell: Missions and Teams', () => {
    const spring: MemoryFacet = { value: 'mission-1', label: 'Spring launch', count: 6 };
    const growth: MemoryFacet = { value: 'team-1', label: 'Growth', count: 5 };
    const grouped = memoryWith({ missions: [spring], teams: [growth] });

    beforeEach(() => {
        window.localStorage.clear();
        browserApiFetch.mockReset();
        browserApiFetch.mockImplementation(
            async () =>
                new Response(JSON.stringify(grouped), {
                    headers: { 'Content-Type': 'application/json' },
                }),
        );
    });

    const lastRequest = () => String(browserApiFetch.mock.calls.at(-1)?.[0]);

    it('narrows to the chosen Mission and Team, and clears them again', async () => {
        renderShell('en', grouped);

        fireEvent.click(screen.getByTestId('memory-filter-chip-mission:mission-1'));
        fireEvent.click(screen.getByTestId('memory-filter-chip-team:team-1'));
        await waitFor(() => expect(lastRequest()).toContain('mission=mission-1&team=team-1'));

        fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
        await waitFor(() => expect(lastRequest()).not.toContain('mission='));
        expect(lastRequest()).not.toContain('team=');
    });

    it('draws no empty rows when there are none', () => {
        renderShell('en', everyValue);

        expect(screen.queryByText('Mission')).not.toBeInTheDocument();
        expect(screen.queryByText('Team')).not.toBeInTheDocument();
    });
});
