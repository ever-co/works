import { renderHook } from '@testing-library/react';
import { getRedirectError } from 'next/dist/client/components/redirect';
import { notFound } from 'next/navigation';
import { describe, expect, it, vi } from 'vitest';
import { outdatedPageError } from '../__tests__/unanswered-action';
import { useAnswerOf } from './use-answer-of';

vi.mock('next-intl', () => ({
    useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
}));

const answerOf = () => renderHook(() => useAnswerOf()).result.current;

describe('useAnswerOf', () => {
    it('hands on the answer of the action', async () => {
        const answer = { success: false, error: 'Name is required' };

        await expect(answerOf()(Promise.resolve(answer))).resolves.toBe(answer);
    });

    it('stays the same function, so an effect that reads with it reads once', () => {
        const { result, rerender } = renderHook(() => useAnswerOf());
        const first = result.current;

        rerender();

        expect(result.current).toBe(first);
    });

    it('asks to look first when a second try could change something twice', async () => {
        const lost = Promise.reject(new TypeError('Failed to fetch'));

        await expect(answerOf()(lost)).resolves.toEqual({
            success: false,
            error: 'api.errors.noAnswerToChange',
            isLostAnswer: true,
        });
    });

    it('only asks to try again when a second try does no harm', async () => {
        const lost = Promise.reject(new TypeError('Failed to fetch'));

        await expect(answerOf()(lost, { canRepeat: true })).resolves.toMatchObject({
            error: 'api.errors.noAnswer',
        });
    });

    it('asks to reload a page that is older than the web app', async () => {
        await expect(answerOf()(Promise.reject(outdatedPageError()))).resolves.toMatchObject({
            error: 'api.errors.outdatedPage',
        });
    });

    it('leaves a redirect of the action to Next', async () => {
        const redirect = getRedirectError('/login', 'push');

        await expect(answerOf()(Promise.reject(redirect))).rejects.toBe(redirect);
    });

    it('leaves a not-found of the action to Next', async () => {
        const missing = async () => notFound();

        await expect(answerOf()(missing())).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    });
});
