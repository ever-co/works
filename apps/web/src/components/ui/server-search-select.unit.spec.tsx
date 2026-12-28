import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ServerSearchSelect, type ServerSearchOption } from './server-search-select';

const SEARCH_TIMEOUT = { timeout: 3000 };
const FIRST_PAGE = {
    options: [
        { value: 'a-1', label: 'Atlas' },
        { value: 'a-2', label: 'Beacon' },
    ],
    hasMore: true,
};
const ZEPHYR: ServerSearchOption = { value: 'a-150', label: 'Zephyr' };
const ZENITH: ServerSearchOption = { value: 'a-151', label: 'Zenith' };

const search = vi.fn();
const findChosen = vi.fn();
const onChange = vi.fn();

function Picker({ initial }: { initial: string }) {
    const [value, setValue] = useState(initial);
    const change = (next: string) => {
        onChange(next);
        setValue(next);
    };
    return (
        <ServerSearchSelect
            value={value}
            onValueChange={change}
            firstPage={FIRST_PAGE}
            search={search}
            findChosen={findChosen}
            noneOption={{ value: '', label: 'No Agent' }}
            iconMap={{}}
            testId="picker"
        />
    );
}

function renderPicker({ value = '', locale = 'en' } = {}) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <Picker initial={value} />
        </NextIntlClientProvider>,
    );
    return screen.getByTestId('picker');
}

function open(trigger: HTMLElement): HTMLElement {
    fireEvent.click(trigger);
    return screen.getByRole('combobox');
}

function type(field: HTMLElement, text: string) {
    fireEvent.change(field, { target: { value: text } });
}

function rows(): string[] {
    const list = screen.getByRole('listbox');
    return within(list)
        .queryAllByRole('option')
        .map((row) => row.textContent ?? '');
}

function activeRow(): string | null | undefined {
    return document.querySelector('[data-active]')?.textContent;
}

beforeEach(() => {
    search.mockReset();
    findChosen.mockReset();
    onChange.mockReset();
    findChosen.mockResolvedValue(null);
});

describe('ServerSearchSelect', () => {
    it('opens with "none", the first page, and a line that says there are more', () => {
        renderPickerAndOpen();
        expect(rows()).toEqual(['No Agent', 'Atlas', 'Beacon']);
        expect(screen.getByRole('status')).toHaveTextContent(
            'Only the first 2 are shown. Type a name to find the others.',
        );
        expect(search).not.toHaveBeenCalled();
    });

    it('asks once for the text as typed last, and Enter takes the row the arrows reached', async () => {
        search.mockResolvedValue({ options: [ZEPHYR, ZENITH], hasMore: false });
        const trigger = renderPicker();
        const field = open(trigger);
        type(field, 'z');
        type(field, 'ze ');
        expect(screen.getByRole('status')).toHaveTextContent('Searching…');

        await waitFor(() => expect(rows()).toEqual(['Zephyr', 'Zenith']), SEARCH_TIMEOUT);
        expect(search).toHaveBeenCalledTimes(1);
        expect(search).toHaveBeenCalledWith('ze');

        expect(activeRow()).toBe('Zephyr');
        fireEvent.keyDown(field, { key: 'ArrowDown' });
        expect(activeRow()).toBe('Zenith');
        fireEvent.keyDown(field, { key: 'Enter' });

        expect(onChange).toHaveBeenCalledWith('a-151');
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(trigger).toHaveTextContent('Zenith');
        expect(trigger).toHaveFocus();
        expect(findChosen).not.toHaveBeenCalled();
    });

    it('names a chosen entry the first page lacks, and keeps it at the top of the list', async () => {
        findChosen.mockResolvedValue(ZEPHYR);
        const trigger = renderPicker({ value: ZEPHYR.value });
        await waitFor(() => expect(trigger).toHaveTextContent('Zephyr'));
        open(trigger);
        expect(rows()).toEqual(['No Agent', 'Zephyr', 'Atlas', 'Beacon']);
    });

    it('keeps the choice, by the start of its id, when its name cannot be read', async () => {
        findChosen.mockRejectedValue(new Error('down'));
        const trigger = renderPicker({ value: 'deadbeef-0000-0000' });
        await waitFor(() => expect(findChosen).toHaveBeenCalledTimes(1));
        expect(trigger).toHaveTextContent('deadbeef…');
    });

    it('lists "none" once after it was chosen', () => {
        const trigger = renderPicker({ value: 'a-1' });
        open(trigger);
        fireEvent.click(screen.getByRole('option', { name: 'No Agent' }));
        expect(onChange).toHaveBeenCalledWith('');

        open(trigger);
        expect(rows()).toEqual(['No Agent', 'Atlas', 'Beacon']);
    });

    it('keeps the choice when the text is taken back and Enter is pressed', () => {
        const field = open(renderPicker({ value: 'a-2' }));
        type(field, 'z');
        type(field, '');
        expect(activeRow()).toBe('Beacon');

        fireEvent.keyDown(field, { key: 'Enter' });
        expect(onChange).toHaveBeenCalledWith('a-2');
    });

    it('says that nothing was found', async () => {
        search.mockResolvedValue({ options: [], hasMore: false });
        type(renderPickerAndOpen(), 'qqq');
        await waitFor(
            () => expect(screen.getByRole('status')).toHaveTextContent('No matches for “qqq”'),
            SEARCH_TIMEOUT,
        );
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('says something else when the search failed, and Enter tries again', async () => {
        search.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        search.mockResolvedValueOnce({ options: [ZEPHYR], hasMore: false });
        const field = renderPickerAndOpen();
        type(field, 'zep');
        const alert = await screen.findByRole('alert', undefined, SEARCH_TIMEOUT);
        expect(alert).toHaveTextContent(
            'The search did not get through. Check your connection and try again.',
        );
        expect(onChange).not.toHaveBeenCalled();

        fireEvent.keyDown(field, { key: 'Enter' });
        await waitFor(() => expect(rows()).toEqual(['Zephyr']), SEARCH_TIMEOUT);
        expect(field).toHaveValue('zep');
    });

    it('closes on Escape and holds the key back from the dialog around it', () => {
        const trigger = renderPicker({ value: 'a-1' });
        const field = open(trigger);
        const isPassedOn = fireEvent.keyDown(field, { key: 'Escape' });
        expect(isPassedOn).toBe(false);
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(trigger).toHaveFocus();
        expect(trigger).toHaveTextContent('Atlas');
    });

    it('speaks the language of the page', () => {
        open(renderPicker({ locale: 'de' }));
        expect(screen.getByPlaceholderText('Nach Namen suchen…')).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('Nur die ersten 2 werden angezeigt.');
    });
});

function renderPickerAndOpen(): HTMLElement {
    return open(renderPicker());
}
