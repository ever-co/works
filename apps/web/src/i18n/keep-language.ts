import { rememberLanguage } from '@/app/actions/language';

/**
 * Stores the language a person just picked on their account, in the background:
 * the page switches at once, whether the save works or not.
 */
export function keepLanguage(locale: string): void {
    rememberLanguage(locale).catch(() => undefined);
}
