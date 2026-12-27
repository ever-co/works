'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { updateNotificationChannel } from '@/app/actions/notification-channels';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { NotificationChannel, UpdateChannelDto } from '@/lib/api/notification-channels';
import { NotificationChannelFields } from './NotificationChannelFields';
import { findProvider, providerLabel, type ProviderField } from './notification-channel-providers';

interface Props {
    channel: NotificationChannel;
    /** Every channel of the person, to tell a taken name before anything is sent. */
    channels: readonly NotificationChannel[];
    onClose: () => void;
    onSaved: (channel: NotificationChannel) => void;
}

const LONGEST_NAME = 120;

function savedValue(channel: NotificationChannel, key: string): string {
    const value = channel.targetConfig?.[key];
    if (value === undefined || value === null) return '';
    return String(value);
}

/** Tokens are never shown: their field starts empty. */
function initialValues(
    channel: NotificationChannel,
    fields: readonly ProviderField[],
): Record<string, string> {
    const shown = fields.filter((field) => field.type !== 'password');
    return Object.fromEntries(shown.map((field) => [field.key, savedValue(channel, field.key)]));
}

function savedSecretKeys(
    channel: NotificationChannel,
    fields: readonly ProviderField[],
): ReadonlySet<string> {
    const saved = fields.filter((field) => {
        const isSecret = field.type === 'password';
        return isSecret && savedValue(channel, field.key) !== '';
    });
    return new Set(saved.map((field) => field.key));
}

export function EditNotificationChannelDialog({ channel, channels, onClose, onSaved }: Props) {
    const t = useTranslations('notifications-v2.channels');
    const fields = findProvider(channel.pluginId)?.fields ?? [];
    const savedKeys = savedSecretKeys(channel, fields);
    const [name, setName] = useState(channel.name);
    const [values, setValues] = useState(() => initialValues(channel, fields));
    const [error, setError] = useState<string | null>(null);
    const [saving, startSaving] = useTransition();

    const newName = name.trim();

    function typedValue(field: ProviderField): string {
        return (values[field.key] ?? '').trim();
    }

    function isMissing(field: ProviderField): boolean {
        return !typedValue(field) && !savedKeys.has(field.key);
    }

    function isChanged(field: ProviderField): boolean {
        const typed = typedValue(field);
        if (!typed && savedKeys.has(field.key)) return false;
        return typed !== savedValue(channel, field.key);
    }

    function isNameTaken(): boolean {
        return channels.some((other) => {
            const isAnotherChannel = other.id !== channel.id;
            const isSameProvider = other.pluginId === channel.pluginId;
            return isAnotherChannel && isSameProvider && other.name === newName;
        });
    }

    function problem(): string | null {
        if (!newName) return t('errors.fieldRequired', { field: t('columns.name') });
        if (isNameTaken()) {
            return t('errors.nameTaken', { provider: providerLabel(channel.pluginId) });
        }
        const missing = fields.find(isMissing);
        if (!missing) return null;
        return t('errors.fieldRequired', { field: t(`fields.${missing.labelKey}`) });
    }

    function changes(): UpdateChannelDto {
        const input: UpdateChannelDto = {};
        if (newName !== channel.name) input.name = newName;
        const changedFields = fields.filter(isChanged);
        if (changedFields.length > 0) {
            const changed = changedFields.map((field) => [field.key, typedValue(field)]);
            // The API replaces the details as a whole: what this form does not show stays.
            input.targetConfig = { ...channel.targetConfig, ...Object.fromEntries(changed) };
        }
        return input;
    }

    const hasChanges = Object.keys(changes()).length > 0;

    /** A click beside the dialog must not throw away what was typed. */
    function closeWithoutLoss() {
        if (saving || hasChanges) return;
        onClose();
    }

    function save(event: FormEvent) {
        event.preventDefault();
        if (saving) return;
        const found = problem();
        setError(found);
        if (found) return;
        if (!hasChanges) {
            onClose();
            return;
        }
        startSaving(async () => {
            try {
                const result = await updateNotificationChannel(channel.id, changes());
                if (result.success && result.channel) {
                    onSaved(result.channel);
                    return;
                }
                setError(result.error || t('errors.updateFailed'));
            } catch {
                setError(t('errors.updateFailed'));
            }
        });
    }

    return (
        <Dialog open onOpenChange={closeWithoutLoss}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="text-lg font-semibold">
                        {t('editDialog.title')}
                    </DialogTitle>
                    <DialogDescription>{t('editDialog.description')}</DialogDescription>
                </DialogHeader>
                <form className="space-y-4" onSubmit={save} noValidate>
                    <label className="block space-y-1">
                        <span className="text-sm font-medium">{t('columns.name')}</span>
                        <input
                            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                            dir="auto"
                            maxLength={LONGEST_NAME}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                        />
                    </label>
                    <NotificationChannelFields
                        fields={fields}
                        values={values}
                        savedKeys={savedKeys}
                        onChange={(key, value) => setValues((prev) => ({ ...prev, [key]: value }))}
                    />
                    {error && (
                        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                            {error}
                        </p>
                    )}
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={onClose}
                            disabled={saving}
                        >
                            {t('dialog.cancel')}
                        </Button>
                        <Button type="submit" disabled={saving}>
                            {saving && t('editDialog.saving')}
                            {!saving && t('editDialog.save')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
