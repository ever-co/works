import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));

import { ItemImportWizard } from './ItemImportWizard';
import { ItemsProvider } from './ItemsContext';

/**
 * The import of items was written in English in its code, from the first step to the result, on
 * every translated page. Someone who reads German goes through all five steps in German.
 */
const ENGLISH =
    /\b(Mapping|Preview|Browse|Drag|Back|Continue|Confirm|rows?|skip|Valid|Invalid|Duplicates?|existing|Applied|Summary|Created|Updated|Skipped|Errors?|opened|Items?)\b/;

const headers = ['Titel', 'Link'];
const suggestedMapping = { Titel: 'name', Link: 'source_url' };
const validationResults = [
    { rowIndex: 0, valid: true, errors: [], warnings: [] },
    {
        rowIndex: 1,
        valid: true,
        errors: [],
        warnings: [],
        duplicate: { slug: 'rezepte-nord' },
    },
    { rowIndex: 2, valid: false, errors: ['name fehlt'], warnings: [] },
];
const summary = { total: 3, valid: 2, invalid: 1, duplicates: 1 };
const result = {
    total: 3,
    created: 1,
    updated: 0,
    skipped: 1,
    errors: [{ rowIndex: 2, message: 'name fehlt' }],
    pr_url: 'https://github.com/example/rezepte-data/pull/7',
    pr_number: 7,
};

interface Answer {
    ok: boolean;
    status: number;
    json: () => Promise<unknown>;
}

function answer(body: unknown, status = 200): Answer {
    return { ok: status < 400, status, json: () => Promise.resolve(body) };
}

let answers: Record<string, Answer>;

beforeEach(() => {
    answers = {
        '/import-items/settings': answer({ import_max_rows: 750 }),
        '/import-items/validate': answer({ headers, suggestedMapping, validationResults, summary }),
        '/import-items': answer(result),
    };
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) => {
            const path = url.replace('/api/works/work-1', '');
            return Promise.resolve(answers[path]);
        }),
    );
});

afterEach(() => {
    vi.unstubAllGlobals();
});

function open(locale: string, hasPrice = false): void {
    const items = { workId: 'work-1', canEdit: true, screenshotAvailable: false, hasPrice };
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <ItemsProvider value={{ ...items, screenshotProviders: [] }}>
                <ItemImportWizard workId="work-1" isOpen onClose={vi.fn()} />
            </ItemsProvider>
        </NextIntlClientProvider>,
    );
}

function chooseFile(name: string, browse = 'Datei auswählen'): void {
    const file = new File(['Titel,Link'], name, { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText(browse), { target: { files: [file] } });
}

function press(name: string): void {
    fireEvent.click(screen.getByRole('button', { name }));
}

describe('ItemImportWizard', () => {
    it('reads German in all five steps', async () => {
        open('de');

        expect(await screen.findByText(/Höchstens 750 Zeilen/)).toBeInTheDocument();
        expect(screen.getByText('Einträge importieren')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Schließen' })).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent(ENGLISH);

        chooseFile('rezepte.csv');
        expect(await screen.findByText('Spalte der Datei')).toBeInTheDocument();
        expect(screen.getAllByText('(überspringen)')).toHaveLength(headers.length);
        expect(document.body).not.toHaveTextContent(ENGLISH);

        press('Weiter');
        expect(await screen.findByText('Zeilen gesamt')).toBeInTheDocument();
        expect(screen.getByText(/Duplikat eines vorhandenen Eintrags/)).toHaveTextContent(
            'Duplikat eines vorhandenen Eintrags (slug: rezepte-nord)',
        );
        expect(document.body).not.toHaveTextContent(ENGLISH);

        press('Weiter');
        expect(screen.getByText(/Bereit zum Import/)).toHaveTextContent(
            'klicken Sie dann auf Import bestätigen.',
        );
        expect(screen.getByText(/^Neue Einträge:/)).toHaveTextContent('Neue Einträge: 1');
        expect(document.body).not.toHaveTextContent(ENGLISH);

        press('Import bestätigen');
        expect(await screen.findByText('Import abgeschlossen.')).toBeInTheDocument();
        expect(screen.getByText('Pull Request #7 geöffnet')).toBeInTheDocument();
        expect(screen.getByText('Zeile 3:').parentElement).toHaveTextContent('Zeile 3: name fehlt');
        expect(screen.queryByText(/erneuert/)).toBeNull();
        expect(document.body).not.toHaveTextContent(ENGLISH);
    });

    it('says how many pages still show the old text', async () => {
        answers['/import-items'] = answer({ ...result, pages_not_renewed: 2 });
        open('de');

        chooseFile('rezepte.csv');
        await screen.findByText('Spalte der Datei');
        press('Weiter');
        await screen.findByText('Zeilen gesamt');
        press('Weiter');
        press('Import bestätigen');

        expect(
            await screen.findByText('2 Seiten konnten nicht erneuert werden.'),
        ).toBeInTheDocument();
    });

    it.each([
        [true, 1],
        [false, 0],
    ])('offers a column for the price in a store only', async (hasPrice, count) => {
        answers['/import-items/validate'] = answer({
            headers: ['Titel'],
            suggestedMapping: {},
            validationResults,
            summary,
        });
        open('de', hasPrice);

        chooseFile('rezepte.csv');

        await screen.findByText('Spalte der Datei');
        expect(screen.queryAllByRole('option', { name: 'price' })).toHaveLength(count);
    });

    it('keeps all five steps in the window on a phone', async () => {
        open('de');
        const firstStep = await screen.findByText('Hochladen');

        expect(firstStep.parentElement?.parentElement).toHaveClass('flex-wrap');
    });

    it('says in German which files it takes', async () => {
        open('de');

        chooseFile('rezepte.pdf');

        expect(
            await screen.findByText('Die Datei muss .csv, .xls oder .xlsx sein'),
        ).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Ausblenden' })).toBeInTheDocument();
    });

    it('names the status in German when the server gives no reason', async () => {
        answers['/import-items/validate'] = answer({}, 502);
        open('de');

        chooseFile('rezepte.csv');

        expect(await screen.findByText('Anfrage fehlgeschlagen (502)')).toBeInTheDocument();
    });

    it('counts what an update writes, in English too', async () => {
        open('en');

        chooseFile('recipes.csv', 'Browse file');
        await screen.findByText('File column');
        press('Continue');
        await screen.findByText('Total rows');
        press('Continue');
        expect(screen.getByText(/^Items to create:/)).toHaveTextContent('Items to create: 1');

        const [duplicates] = screen.getAllByRole('combobox');
        fireEvent.change(duplicates, { target: { value: 'update' } });

        expect(screen.getByText(/^Items to create or update:/)).toHaveTextContent(
            'Items to create or update: 2',
        );
        expect(screen.getByText('Existing items to overwrite: 1')).toBeInTheDocument();
    });
});
