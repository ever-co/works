import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import {
    CompanyAnswerRemovalNotice,
    type CompanyAnswerRemoval,
} from './CompanyAnswerRemovalNotice';

const directory = resolve(import.meta.dirname, '../../../../messages');
const reasons = ['access', 'projects', 'tasks', 'documents', 'messages', 'employees'] as const;

function messages(locale: string) {
    const raw = readFileSync(resolve(directory, locale + '.json'), 'utf8');
    return JSON.parse(raw).organizations.settings.companySi.removed as Record<string, string>;
}

const english = messages('en');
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
    const files = readdirSync(directory).filter((file) => file.endsWith('.json'));
    expect(files).toContain('en.json');
    for (const file of files) {
        const locale = file.slice(0, -5);
        const copy = messages(locale);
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
