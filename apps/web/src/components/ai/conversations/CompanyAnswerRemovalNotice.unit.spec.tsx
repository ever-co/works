import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import arMessages from '../../../../messages/ar.json';
import bgMessages from '../../../../messages/bg.json';
import deMessages from '../../../../messages/de.json';
import enMessages from '../../../../messages/en.json';
import esMessages from '../../../../messages/es.json';
import frMessages from '../../../../messages/fr.json';
import heMessages from '../../../../messages/he.json';
import hiMessages from '../../../../messages/hi.json';
import idMessages from '../../../../messages/id.json';
import itMessages from '../../../../messages/it.json';
import jaMessages from '../../../../messages/ja.json';
import koMessages from '../../../../messages/ko.json';
import nlMessages from '../../../../messages/nl.json';
import plMessages from '../../../../messages/pl.json';
import ptMessages from '../../../../messages/pt.json';
import ruMessages from '../../../../messages/ru.json';
import thMessages from '../../../../messages/th.json';
import trMessages from '../../../../messages/tr.json';
import ukMessages from '../../../../messages/uk.json';
import viMessages from '../../../../messages/vi.json';
import zhMessages from '../../../../messages/zh.json';
import { render, screen } from '@testing-library/react';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import {
    CompanyAnswerRemovalNotice,
    type CompanyAnswerRemoval,
} from './CompanyAnswerRemovalNotice';

const reasons = ['access', 'projects', 'tasks', 'documents', 'messages', 'employees'] as const;

const catalogues = {
    ar: arMessages.organizations.settings.companySi.removed,
    bg: bgMessages.organizations.settings.companySi.removed,
    de: deMessages.organizations.settings.companySi.removed,
    en: enMessages.organizations.settings.companySi.removed,
    es: esMessages.organizations.settings.companySi.removed,
    fr: frMessages.organizations.settings.companySi.removed,
    he: heMessages.organizations.settings.companySi.removed,
    hi: hiMessages.organizations.settings.companySi.removed,
    id: idMessages.organizations.settings.companySi.removed,
    it: itMessages.organizations.settings.companySi.removed,
    ja: jaMessages.organizations.settings.companySi.removed,
    ko: koMessages.organizations.settings.companySi.removed,
    nl: nlMessages.organizations.settings.companySi.removed,
    pl: plMessages.organizations.settings.companySi.removed,
    pt: ptMessages.organizations.settings.companySi.removed,
    ru: ruMessages.organizations.settings.companySi.removed,
    th: thMessages.organizations.settings.companySi.removed,
    tr: trMessages.organizations.settings.companySi.removed,
    uk: ukMessages.organizations.settings.companySi.removed,
    vi: viMessages.organizations.settings.companySi.removed,
    zh: zhMessages.organizations.settings.companySi.removed,
};
const english = catalogues.en;
const handling = DISPLAY_ONLY_CONTEXT;
function view(notice: unknown) {
    return (
        <NextIntlClientProvider
            locale="en"
            timeZone="UTC"
            messages={{
                organizations: { settings: { companySi: { removed: english } } },
            }}
        >
            <CompanyAnswerRemovalNotice notice={notice as CompanyAnswerRemoval} />
        </NextIntlClientProvider>
    );
}

it.each(reasons)('renders the approved %s line on its own', (removed) => {
    const notice: CompanyAnswerRemoval = { handling, removed };
    const { container } = render(view(notice));
    expect(screen.getByRole('status').textContent).toBe(english[removed]);
    expect(container.textContent).toBe(english[removed]);
    expect(container.querySelector('button, a, input')).toBeNull();
});

it('replaces a data-type notice on loss of access and clears it on an inconclusive read', () => {
    const { rerender, container } = render(view({ handling, removed: 'tasks' }));
    expect(container.textContent).toBe(english.tasks);
    rerender(view({ handling, removed: 'access' }));
    expect(container.textContent).toBe(english.access);
    rerender(view(undefined));
    expect(container.textContent).toBe('');
});

it('ignores live answers, incomplete receipts and malformed or extra fields', () => {
    const get = vi.fn(() => 'tasks');
    const valid = { handling, removed: 'tasks' };
    const { rerender, container } = render(view(valid));
    for (const invalid of [
        null,
        'tasks',
        [valid],
        { handling, answer: 'private answer', evidence: [] },
        { removed: 'tasks' },
        { ...valid, handling: 'unverified' },
        { ...valid, removed: 'constructor' },
        { ...valid, removed: ['tasks'] },
        { ...valid, removed: 'private reason' },
        { ...valid, requestId: 'private id' },
        { ...valid, answer: 'private answer' },
        { ...valid, [Symbol('metadata')]: 'private' },
        Object.create(valid),
        Object.defineProperty({ handling }, 'removed', { get, enumerable: true }),
        Object.defineProperty({ ...valid }, 'handling', { enumerable: false }),
    ]) {
        rerender(view(invalid));
        expect(container.textContent).toBe('');
    }
    expect(get).not.toHaveBeenCalled();
});

it('provides six distinct static removal notices in every shipped language', () => {
    const files = globSync('*.json', { cwd: resolve(import.meta.dirname, '../../../../messages') });
    expect(files.sort()).toEqual(
        Object.keys(catalogues)
            .map((locale) => locale + '.json')
            .sort(),
    );
    for (const [locale, copy] of Object.entries(catalogues)) {
        expect(Object.keys(copy).sort()).toEqual([...reasons].sort());
        const t = createTranslator({ locale, messages: copy });
        const lines = reasons.map((reason) => t(reason));
        expect(new Set(lines).size).toBe(reasons.length);
        for (const reason of reasons) {
            expect(t(reason).trim()).toBe(copy[reason]);
            expect(copy[reason].length).toBeGreaterThan(0);
            expect(copy[reason]).not.toMatch(/[{}<>]/);
            if (reason !== 'access') {
                expect(copy[reason]).toContain('Ever SI');
                expect(copy[reason]).toContain('Ever Works');
            }
        }
    }
});
