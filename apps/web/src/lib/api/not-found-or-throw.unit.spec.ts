import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { NoAnswerError } from '@/lib/no-answer-error';
import { isNotThere, notFoundOrThrow } from './not-found-or-throw';
import { ApiResponseError } from './server-api';

const PAGE_NOT_FOUND = new Error('page not found');

vi.mock('next/navigation', () => ({
    notFound: () => {
        throw PAGE_NOT_FOUND;
    },
}));

const DASHBOARD_FOLDER = path.resolve(__dirname, '../../app/[locale]/(dashboard)');
const CATCH_THAT_HIDES_THE_FAILURE = /catch\s*(\([^)]*\))?\s*\{[^{}]*\bnotFound\(\)/;

function whatIsShownFor(error: unknown): unknown {
    try {
        notFoundOrThrow(error);
    } catch (shown) {
        return shown;
    }
}

function pagesThatHideAFailure(): string[] {
    const files = readdirSync(DASHBOARD_FOLDER, { recursive: true, encoding: 'utf8' });
    const pages = files.filter((file) => /(page|layout)\.tsx$/.test(file));
    return pages.filter((file) => {
        const source = readFileSync(path.join(DASHBOARD_FOLDER, file), 'utf8');
        return CATCH_THAT_HIDES_THE_FAILURE.test(source);
    });
}

describe('notFoundOrThrow', () => {
    it('shows one and the same page for no record and for a record of somebody else', () => {
        expect(whatIsShownFor(new ApiResponseError('No such Work', 404))).toBe(PAGE_NOT_FOUND);
        expect(whatIsShownFor(new ApiResponseError('Not your Work', 403))).toBe(PAGE_NOT_FOUND);
    });

    it('shows that page for a malformed id', () => {
        expect(whatIsShownFor(new ApiResponseError('uuid expected', 400))).toBe(PAGE_NOT_FOUND);
    });

    it.each([401, 429, 500, 502, 503, 504])('passes a %i on to the error page', (status) => {
        const failure = new ApiResponseError('failed', status);

        expect(isNotThere(failure)).toBe(false);
        expect(whatIsShownFor(failure)).toBe(failure);
    });

    it('passes a lost connection on to the error page', () => {
        const lost = new NoAnswerError('no answer', new TypeError('fetch failed'));

        expect(whatIsShownFor(lost)).toBe(lost);
    });
});

describe('the pages of the dashboard', () => {
    it('never turn every failed read into "Page not found"', () => {
        expect(pagesThatHideAFailure()).toEqual([]);
    });
});
