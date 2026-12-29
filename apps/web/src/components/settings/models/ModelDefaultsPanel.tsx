'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle } from 'lucide-react';
import type { ModelProviderView } from '@ever-works/contracts';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import type { WorkspaceModelPolicy } from '@/lib/api/model-policies';
import { ModelDefaultsForm } from './ModelDefaultsForm';
import { ModelKeyNotice } from './ModelKeyNotice';
import { isEmptyChoice, providerNameOf, toModelChoice } from './model-choice';

interface ModelDefaultsPanelProps {
    /** Null when the stored default could not be read. */
    defaults: WorkspaceModelPolicy | null;
    /** Null when the installed providers could not be read. */
    providers: ModelProviderView[] | null;
}

const NO_PROVIDERS: ModelProviderView[] = [];

/** Settings → Models: the model of every Agent that has not chosen one itself. */
export function ModelDefaultsPanel({ defaults, providers }: ModelDefaultsPanelProps) {
    const t = useTranslations('dashboard.settings.modelDefaults');

    return (
        <section
            className="space-y-4 border-t border-border pt-6 dark:border-border-dark"
            aria-labelledby="model-defaults-title"
            data-testid="model-defaults"
        >
            <div>
                <h3
                    id="model-defaults-title"
                    className="mb-1 text-base font-semibold text-text dark:text-text-dark"
                >
                    {t('title')}
                </h3>
                <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('help')}</p>
            </div>
            <ModelDefaultsContent defaults={defaults} providers={providers} />
        </section>
    );
}

function ModelDefaultsContent({ defaults, providers }: ModelDefaultsPanelProps) {
    const t = useTranslations('dashboard.settings.modelDefaults');

    if (defaults === null) {
        return <ReadAgain title={t('loadError.title')} body={t('loadError.body')} />;
    }

    const canChoose = defaults.canManage && providers !== null && providers.length > 0;
    if (canChoose) {
        return <ModelDefaultsForm policy={defaults.policy} providers={providers} />;
    }

    return (
        <>
            <CurrentDefault defaults={defaults} providers={providers ?? NO_PROVIDERS} />
            {!defaults.canManage && (
                <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('readOnly')}</p>
            )}
            {defaults.canManage && providers === null && <ReadAgain title={t('providersError')} />}
            {defaults.canManage && providers?.length === 0 && (
                <p className="text-sm text-text-muted dark:text-text-muted-dark">
                    {t('noProviders')}
                </p>
            )}
        </>
    );
}

interface CurrentDefaultProps {
    defaults: WorkspaceModelPolicy;
    providers: readonly ModelProviderView[];
}

/** The default as plain text, for somebody who can't change it. */
function CurrentDefault({ defaults, providers }: CurrentDefaultProps) {
    const t = useTranslations('dashboard.settings.modelDefaults');
    const choice = toModelChoice(defaults.policy?.primaryModel);

    if (isEmptyChoice(choice)) {
        return <p className="text-sm text-text dark:text-text-dark">{t('none')}</p>;
    }

    return (
        <>
            <p
                className="flex flex-wrap items-baseline gap-x-2 text-sm text-text dark:text-text-dark"
                data-testid="model-defaults-current"
            >
                <bdi className="min-w-0 break-all font-medium">{choice.modelId}</bdi>
                <bdi className="text-text-muted dark:text-text-muted-dark">
                    {providerNameOf(choice.providerPluginId, providers)}
                </bdi>
            </p>
            <ModelKeyNotice
                providerPluginId={choice.providerPluginId}
                providers={providers}
                canManage={defaults.canManage}
            />
        </>
    );
}

/** Says that something could not be read, and reads the page again. */
function ReadAgain({ title, body }: { title: string; body?: string }) {
    const t = useTranslations('dashboard.settings.modelDefaults');
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const readAgain = () => startTransition(() => router.refresh());

    return (
        <div
            role="alert"
            className="flex flex-wrap items-start gap-3 rounded-lg border border-warning/20 bg-warning/10 p-4"
        >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="min-w-0 flex-1 basis-60 space-y-1">
                <p className="text-sm font-medium text-text dark:text-text-dark">{title}</p>
                {body && (
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">{body}</p>
                )}
            </div>
            <Button size="sm" onClick={readAgain} loading={pending}>
                {t('retry')}
            </Button>
        </div>
    );
}
