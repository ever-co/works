'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { SharedViewSettingsDto } from '@ever-works/contracts/api';
import { getSharedView } from '@/app/actions/shared-view';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { useRouter } from '@/i18n/navigation';
import type { TeamsOrganization } from '@/lib/api/teams';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { ManageSharing } from './sharing/ManageSharing';
import { SharingReadOnly } from './sharing/SharingReadOnly';

function LiveBadge() {
    const t = useTranslations('dashboard.sharing');

    return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
            {t('live')}
        </span>
    );
}

function SharingSkeleton() {
    const t = useTranslations('organizations.settings');

    return (
        <div role="status" className="space-y-4" data-testid="sharing-loading">
            <span className="sr-only">{t('loading')}</span>
            <div className="h-9 rounded-lg bg-surface-secondary dark:bg-surface-secondary-dark motion-safe:animate-pulse" />
            <div className="h-24 rounded-lg bg-surface-secondary dark:bg-surface-secondary-dark motion-safe:animate-pulse" />
        </div>
    );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('dashboard.sharing');

    return (
        <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-lg border border-danger/20 bg-danger/10 p-4 text-sm text-danger"
        >
            <p>{t('errors.load')}</p>
            <Button size="sm" variant="secondary" onClick={onRetry}>
                {t('retry')}
            </Button>
        </div>
    );
}

function NoOrganization() {
    const t = useTranslations('organizations.settings.empty');
    const tSharing = useTranslations('dashboard.sharing');

    return (
        <div className="rounded-lg border border-border dark:border-border-dark p-6 text-center">
            <p className="text-sm font-medium text-text dark:text-text-dark">{t('title')}</p>
            <p className="mt-1 text-sm text-text-muted dark:text-text-muted-dark">
                {tSharing('noOrganization')}
            </p>
        </div>
    );
}

interface OrganizationChoiceProps {
    organizations: TeamsOrganization[];
    organizationId: string;
    onChoose: (organizationId: string) => void;
}

/** Always names the workspace: the person who shares must see whose board becomes public. */
function OrganizationChoice({ organizations, organizationId, onChoose }: OrganizationChoiceProps) {
    const t = useTranslations('organizations.settings');
    const [only] = organizations;

    if (organizations.length === 1) {
        return (
            <p className="text-sm text-text dark:text-text-dark">
                <span className="font-medium">{t('selectLabel')}</span>{' '}
                <bdi>{only.displayName || only.slug}</bdi>
            </p>
        );
    }

    return (
        <div>
            <p className="mb-2 text-sm font-medium text-text dark:text-text-dark">
                {t('selectLabel')}
            </p>
            <Select
                value={organizationId}
                onValueChange={onChoose}
                aria-label={t('selectLabel')}
                data-testid="sharing-organization"
            >
                {organizations.map((organization) => (
                    <option key={organization.id} value={organization.id}>
                        {organization.displayName || organization.slug}
                    </option>
                ))}
            </Select>
        </div>
    );
}

interface OpenedSharing {
    organizationId: string | null;
    /** `null` while they are being read, and when they could not be. */
    settings: SharedViewSettingsDto | null;
    isReading: boolean;
}

interface SharingSettingsProps {
    /** `null` when the list could not be read. */
    organizations: TeamsOrganization[] | null;
    organizationId: string | null;
    settings: SharedViewSettingsDto | null;
    publicOrigin: string;
}

export function SharingSettings({
    organizations,
    organizationId,
    settings,
    publicOrigin,
}: SharingSettingsProps) {
    const t = useTranslations('dashboard.sharing');
    const router = useRouter();
    const answerOf = useAnswerOf();
    const [changed, setChanged] = useState<OpenedSharing | null>(null);
    const opened = changed ?? { organizationId, settings, isReading: false };

    async function read(id: string) {
        setChanged({ organizationId: id, settings: null, isReading: true });
        const answer = await answerOf(getSharedView(id), { canRepeat: true });
        setChanged((latest) => {
            const isLeft = latest?.organizationId !== id;
            if (isLeft) return latest;
            if (!answer.success) return { organizationId: id, settings: null, isReading: false };
            return { organizationId: id, settings: answer.data, isReading: false };
        });
    }

    function retry() {
        if (opened.organizationId) void read(opened.organizationId);
        else router.refresh();
    }

    /** An answer for a workspace the person has left since must not land on the one now open. */
    function showSaved(id: string, saved: SharedViewSettingsDto) {
        setChanged((latest) => {
            const current = latest ?? opened;
            if (current.organizationId !== id) return latest;
            return { organizationId: id, settings: saved, isReading: false };
        });
    }

    function body(): ReactNode {
        if (organizations === null) return <LoadError onRetry={retry} />;
        if (opened.organizationId === null) return <NoOrganization />;
        if (opened.isReading) return <SharingSkeleton />;
        if (opened.settings === null) return <LoadError onRetry={retry} />;
        if (!opened.settings.canManage) return <SharingReadOnly settings={opened.settings} />;

        const id = opened.organizationId;
        return (
            <ManageSharing
                key={id}
                organizationId={id}
                settings={opened.settings}
                publicOrigin={publicOrigin}
                onSettings={(saved) => showSaved(id, saved)}
            />
        );
    }

    const isOn = opened.settings?.status === 'active';
    const isLive = isOn && opened.settings?.sections.board;

    return (
        <div className="space-y-6" data-testid="sharing-settings">
            <div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 className="text-xl font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </h2>
                    {isLive && <LiveBadge />}
                </div>
                <p className="mt-1 text-sm text-text-muted dark:text-text-muted-dark">
                    {t('subtitle')}
                </p>
            </div>
            <div className="max-w-2xl space-y-6">
                {organizations && opened.organizationId && (
                    <OrganizationChoice
                        organizations={organizations}
                        organizationId={opened.organizationId}
                        onChoose={(id) => void read(id)}
                    />
                )}
                {body()}
            </div>
        </div>
    );
}
