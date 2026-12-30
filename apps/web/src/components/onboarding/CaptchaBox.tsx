'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import type { CaptchaBoxState } from './use-turnstile';

/**
 * Where a person solves the captcha of `useTurnstile`. Takes no room until Cloudflare asks for
 * something, then says what to do and scrolls itself into view.
 */
export function CaptchaBox({ box, className }: { box: CaptchaBoxState; className?: string }) {
    const t = useTranslations('onboarding.setup.captcha');
    const { hostRef, asking } = box;

    useEffect(() => {
        if (asking) hostRef.current?.scrollIntoView?.({ block: 'center' });
    }, [asking, hostRef]);

    return (
        <div data-testid="captcha-box" className={cn('w-full', asking && className)}>
            <p role="status" className="text-center text-sm text-text dark:text-text-dark">
                {asking ? t('ask') : null}
            </p>
            <div ref={hostRef} className={cn('flex justify-center', asking && 'mt-3')} />
        </div>
    );
}
