'use client';

import { memo, KeyboardEvent } from 'react';
import { Camera, Loader2, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils/cn';
import { useItemsContext } from './ItemsContext';

interface ImagesFieldProps {
    images: string[];
    imageInput: string;
    setImageInput: (value: string) => void;
    onAddImage: () => void;
    onRemoveImage: (url: string) => void;
    /** Without it the field offers no screenshot. */
    onCaptureScreenshot?: () => void;
    isCapturingScreenshot?: boolean;
    sourceUrl?: string;
    isPending: boolean;
}

/** Two pictures of one site differ in the end of their address, so the end is never cut. */
const UNCUT_END = 20;

function ImageAddress({ url }: { url: string }) {
    const endStart = Math.max(0, url.length - UNCUT_END);
    return (
        <span dir="auto" title={url} className="flex min-w-0 whitespace-nowrap">
            <span dir="ltr" className="truncate">
                {url.slice(0, endStart)}
            </span>
            <span className="shrink-0">{url.slice(endStart)}</span>
        </span>
    );
}

/** The images of an item as chips, and a field to add one. */
export const ImagesField = memo(function ImagesField({
    images,
    imageInput,
    setImageInput,
    onAddImage,
    onRemoveImage,
    onCaptureScreenshot,
    isCapturingScreenshot = false,
    sourceUrl = '',
    isPending,
}: ImagesFieldProps) {
    const t = useTranslations('dashboard.workDetail.items.addModal');
    const tDetails = useTranslations('dashboard.workDetail.items.editDetails');
    const { screenshotProviders } = useItemsContext();
    const canCapture = onCaptureScreenshot !== undefined && screenshotProviders.length > 0;

    const isValidHttpUrl = (value: string) => {
        try {
            const url = new URL(value);
            return url.protocol === 'http:' || url.protocol === 'https:';
        } catch {
            return false;
        }
    };

    return (
        <div className="space-y-2">
            <label className="text-sm font-medium text-text dark:text-text-dark">
                {t('images')}
            </label>
            <div className="flex gap-2">
                <Input
                    type="url"
                    value={imageInput}
                    onChange={(e) => setImageInput(e.target.value)}
                    onKeyDown={(e: KeyboardEvent) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            onAddImage();
                        }
                    }}
                    placeholder={t('imagePlaceholder')}
                    aria-label={t('images')}
                    variant="form"
                    className="flex-1"
                    disabled={isPending}
                />
                <Button
                    type="button"
                    variant="secondary"
                    onClick={onAddImage}
                    disabled={isPending || !imageInput.trim()}
                    aria-label={tDetails('addImage')}
                >
                    <Plus className="w-4 h-4" />
                </Button>
            </div>
            {canCapture && (
                <div className="flex items-center gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={onCaptureScreenshot}
                        disabled={
                            isPending ||
                            isCapturingScreenshot ||
                            !sourceUrl ||
                            !isValidHttpUrl(sourceUrl)
                        }
                        className="shrink-0"
                    >
                        {isCapturingScreenshot ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                            <Camera className="w-4 h-4" />
                        )}
                        <span className="ms-2">{t('captureScreenshot')}</span>
                    </Button>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark">
                        {t('captureScreenshotHelp')}
                    </p>
                </div>
            )}
            {images.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                    {images.map((url) => (
                        <span
                            key={url}
                            className={cn(
                                'inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs max-w-full',
                                'bg-surface-secondary dark:bg-surface-secondary-dark',
                                'text-text dark:text-text-dark',
                            )}
                        >
                            <ImageAddress url={url} />
                            <button
                                type="button"
                                onClick={() => onRemoveImage(url)}
                                aria-label={tDetails('removeImage', { url })}
                                className="hover:opacity-70 shrink-0"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
});
