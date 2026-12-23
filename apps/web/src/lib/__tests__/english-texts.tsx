import { render, type RenderResult } from '@testing-library/react';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import messages from '../../../messages/en.json';

/** The app's own English texts around a component or a hook under test. */
export function EnglishTexts({ children }: { children: ReactNode }) {
    return (
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages}>
            {children}
        </NextIntlClientProvider>
    );
}

/** Renders a component with the app's own English texts, so a test reads what a person reads. */
export function renderInEnglish(ui: ReactElement): RenderResult {
    return render(ui, { wrapper: EnglishTexts });
}

/** The English texts of one group of the bundle, for code that takes a translator. */
export function englishTexts(namespace: string) {
    const t = createTranslator({ locale: 'en', messages, namespace: namespace as never });
    return t as unknown as (key: string, values?: Record<string, string | number>) => string;
}
