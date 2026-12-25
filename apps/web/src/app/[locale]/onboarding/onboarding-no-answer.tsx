'use client';

import { useTranslations } from 'next-intl';

/**
 * The session could not be checked because the API gave no answer. The address still holds the
 * prompt, so loading the page again goes on with it.
 */
export function OnboardingNoAnswer() {
    const t = useTranslations('errors.dashboard');
    const tApi = useTranslations('api.errors');

    return (
        <main className="min-h-screen grid place-items-center bg-surface dark:bg-surface-dark px-6">
            <div role="alert" className="max-w-md text-center space-y-4">
                <h1 className="text-lg font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h1>
                <p className="text-sm text-text/60 dark:text-text-dark/60">{tApi('noAnswer')}</p>
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="px-4 py-2 rounded-md text-sm bg-text text-white dark:bg-white dark:text-black"
                >
                    {t('tryAgain')}
                </button>
            </div>
        </main>
    );
}
