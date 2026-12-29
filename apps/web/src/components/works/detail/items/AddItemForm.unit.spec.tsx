import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { SiteEntry } from './site-entry';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/app/actions/dashboard/items', () => ({
    extractItemDetails: vi.fn(),
    captureScreenshot: vi.fn(),
}));
vi.mock('./MarkdownBodyField', () => ({
    MarkdownBodyField: () => <input aria-label="body" />,
}));
vi.mock('./ScreenshotProviderDialog', () => ({ ScreenshotProviderDialog: () => null }));

import { AddItemForm, type ItemFormData } from './AddItemForm';
import { ItemsProvider } from './ItemsContext';

const EMPTY: ItemFormData = {
    name: '',
    description: '',
    source_url: '',
    categories: [],
    tags: [],
    price: '',
    collection: '',
    featured: false,
    pay_and_publish_now: true,
    slug: '',
    brand: '',
    brand_logo_url: '',
    images: [],
    markdown: '',
};

const ITEMS = {
    workId: 'work-1',
    canEdit: true,
    screenshotAvailable: true,
    screenshotProviders: [{ id: 'camera', name: 'Camera', configured: true, isDefault: true }],
};

function Form({ entry }: { entry?: SiteEntry }) {
    const [formData, setFormData] = useState(EMPTY);
    return (
        <AddItemForm
            entry={entry}
            categories={[]}
            formData={formData}
            setFormData={setFormData}
            updateWithPR={false}
            setUpdateWithPR={vi.fn()}
            isPending={false}
        />
    );
}

function renderForm(entry?: SiteEntry) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <ItemsProvider value={ITEMS}>
                <Form entry={entry} />
            </ItemsProvider>
        </NextIntlClientProvider>,
    );
}

function linkField() {
    return screen.getByPlaceholderText(/^https:\/\/example\.com\/(my-post|page)$/);
}

function isBefore(first: HTMLElement, second: HTMLElement) {
    const order = first.compareDocumentPosition(second);
    return Boolean(order & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe('AddItemForm', () => {
    afterEach(() => cleanup());

    it('starts a post with its title and text, and puts the link behind them', () => {
        renderForm('posts');

        const title = screen.getByPlaceholderText('Enter the title of the post');
        const body = screen.getByLabelText('body');
        expect(isBefore(title, body)).toBe(true);
        expect(isBefore(body, linkField())).toBe(true);
    });

    it.each([
        ['posts', 'https://example.com/my-post'],
        ['articles', 'https://example.com/page'],
    ] as const)('shows a link of its own kind as the example for %s', (entry, example) => {
        renderForm(entry);

        expect(screen.getByPlaceholderText(example)).toBeInTheDocument();
        expect(screen.queryByPlaceholderText('https://example.com/product')).toBeNull();
    });

    it('offers to retrieve details and take a screenshot once a post has a link', () => {
        renderForm('posts');
        expect(screen.queryByRole('button', { name: 'Retrieve' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Capture Screenshot' })).toBeNull();

        fireEvent.change(linkField(), { target: { value: 'https://example.com/story' } });

        expect(screen.getByRole('button', { name: 'Retrieve' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Capture Screenshot' })).toBeTruthy();
    });

    it('starts an item of any other Work with its link, as before', () => {
        renderForm();

        const name = screen.getByLabelText('Name *');
        expect(isBefore(linkField(), name)).toBe(true);
        expect(screen.getByRole('button', { name: 'Retrieve' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Capture Screenshot' })).toBeTruthy();
    });
});
