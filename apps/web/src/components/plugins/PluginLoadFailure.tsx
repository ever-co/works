import { useTranslations } from 'next-intl';

/** A plugin that failed to load has no fields either, so its place must not say "no settings". */
export function PluginLoadFailure() {
    const t = useTranslations('dashboard.plugins');

    return (
        <p className="text-sm text-text-muted dark:text-text-muted-dark" role="status">
            {t('couldNotLoad')}
        </p>
    );
}
