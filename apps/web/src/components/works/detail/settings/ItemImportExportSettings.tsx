'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/number-input';
import { Switch } from '@/components/ui/switch';
import {
    Accordion,
    AccordionItem,
    AccordionTrigger,
    AccordionContent,
} from '@/components/ui/accordion';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { useNumbersToSave } from '@/lib/hooks/use-numbers-to-save';
import { storedWebsiteSettings } from '@/lib/works/stored-website-settings';
import { getWebsiteSettings, updateWebsiteSettings } from '@/app/actions/dashboard/works';
import { LoadFailedNotice } from '@/components/common/LoadFailedNotice';

interface ItemImportExportSettingsProps {
    workId: string;
}

interface FormState {
    export_enabled: boolean;
    import_enabled: boolean;
    import_max_rows: FieldNumber;
}

const DEFAULT_MAX_ROWS = 500;
const DEFAULT_FORM: FormState = {
    export_enabled: false,
    import_enabled: false,
    import_max_rows: DEFAULT_MAX_ROWS,
};
const MAX_ROWS_CEILING = 2000;

/**
 * Per-directory toggles for the CSV/Excel item import + export feature
 * (EW-533). Persisted under `settings.*` in `.works/works.yml` via the
 * existing `updateWebsiteSettings` action — only the three relevant keys
 * are sent, so the deep-merge on the server preserves every other setting.
 */
export function ItemImportExportSettings({ workId }: ItemImportExportSettingsProps) {
    const t = useTranslations('dashboard.workDetail.settings.itemImportExport');
    const tLoadFailed = useTranslations('dashboard.listLoadFailed');
    const [isExpanded, setIsExpanded] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [hasLoaded, setHasLoaded] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const [attempt, setAttempt] = useState(1);
    const [isSaving, setIsSaving] = useState(false);
    const [formData, setFormData] = useState<FormState>(DEFAULT_FORM);
    const numbersToSave = useNumbersToSave();

    useEffect(() => {
        if (!isExpanded || hasLoaded) {
            return;
        }
        let cancelled = false;
        setIsLoading(true);
        setLoadFailed(false);
        getWebsiteSettings(workId)
            .then((result) => {
                if (cancelled) {
                    return;
                }
                const stored = storedWebsiteSettings(result);
                setLoadFailed(stored === null);
                if (stored) {
                    const settings = stored.settings ?? {};
                    setFormData({
                        export_enabled: settings.export_enabled ?? false,
                        import_enabled: settings.import_enabled ?? false,
                        import_max_rows: settings.import_max_rows ?? DEFAULT_MAX_ROWS,
                    });
                    setHasLoaded(true);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setLoadFailed(true);
                    toast.error(t('loadFailed'));
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setIsLoading(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [isExpanded, hasLoaded, attempt, workId, t]);

    const loadAgain = () => setAttempt((previous) => previous + 1);

    const handleSave = async () => {
        const numbers = numbersToSave({
            maxRows: { label: t('maxRows'), value: formData.import_max_rows },
        });
        if (!numbers) return;
        setIsSaving(true);
        try {
            const result = await updateWebsiteSettings(workId, {
                export_enabled: formData.export_enabled,
                import_enabled: formData.import_enabled,
                import_max_rows: numbers.maxRows ?? DEFAULT_MAX_ROWS,
            });
            if (result.success) {
                toast.success(t('saved'));
            } else {
                toast.error(result.error || t('saveFailed'));
            }
        } catch {
            toast.error(t('saveFailed'));
        } finally {
            setIsSaving(false);
        }
    };

    const handleAccordionChange = (value: string) => {
        setIsExpanded(value === 'item-import-export');
    };

    return (
        <Accordion type="single" collapsible onValueChange={handleAccordionChange}>
            <AccordionItem
                value="item-import-export"
                className={cn(
                    'rounded-lg border overflow-hidden',
                    'bg-card dark:bg-card-primary-dark/30',
                    'border-card-border dark:border-border-secondary-dark',
                )}
            >
                <AccordionTrigger className="px-5 py-3.5 hover:no-underline hover:bg-surface/50 dark:hover:bg-surface-dark/50">
                    <div className="text-start">
                        <span className="text-sm font-semibold text-text dark:text-text-dark">
                            {t('title')}
                        </span>
                        <p className="text-xs text-text-muted dark:text-text-muted-dark mt-0.5 font-normal">
                            {t('description')}
                        </p>
                    </div>
                </AccordionTrigger>
                <AccordionContent className="px-5 pb-4 pt-2">
                    {isLoading && (
                        <div className="flex justify-center py-12">
                            <Loader2 className="animate-spin h-8 w-8 text-primary" />
                        </div>
                    )}
                    {!isLoading && loadFailed && (
                        <LoadFailedNotice
                            text={t('loadFailed')}
                            hint={tLoadFailed('hint')}
                            onRetry={loadAgain}
                        />
                    )}
                    {!isLoading && hasLoaded && (
                        <div className="space-y-4">
                            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('intro')}
                            </p>
                            <div className="grid grid-cols-1 @md/main:grid-cols-2 gap-4">
                                <Switch
                                    checked={formData.export_enabled}
                                    onChange={(checked) =>
                                        setFormData((prev) => ({
                                            ...prev,
                                            export_enabled: checked,
                                        }))
                                    }
                                    label={t('exportLabel')}
                                />
                                <Switch
                                    checked={formData.import_enabled}
                                    onChange={(checked) =>
                                        setFormData((prev) => ({
                                            ...prev,
                                            import_enabled: checked,
                                        }))
                                    }
                                    label={t('importLabel')}
                                />
                            </div>
                            <div className="grid grid-cols-1 @md/main:grid-cols-2 gap-4 pt-3 border-t border-card-border dark:border-border-secondary-dark">
                                <NumberInput
                                    label={t('maxRows')}
                                    value={formData.import_max_rows}
                                    onChange={(maxRows) =>
                                        setFormData((prev) => ({
                                            ...prev,
                                            import_max_rows: maxRows,
                                        }))
                                    }
                                    min={1}
                                    max={MAX_ROWS_CEILING}
                                    isWhole
                                    staysInside
                                    placeholder={String(DEFAULT_MAX_ROWS)}
                                    helperText={t('maxRowsHelp', {
                                        max: MAX_ROWS_CEILING,
                                        standard: DEFAULT_MAX_ROWS,
                                    })}
                                    variant="form"
                                />
                            </div>
                            <div className="flex justify-end pt-2">
                                <Button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={isSaving}
                                    loading={isSaving}
                                    className="text-sm"
                                >
                                    {t('save')}
                                </Button>
                            </div>
                        </div>
                    )}
                </AccordionContent>
            </AccordionItem>
        </Accordion>
    );
}
