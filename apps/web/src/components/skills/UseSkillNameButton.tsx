'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { isolateLeftToRight } from '@/lib/utils/bidi';
import { cn } from '@/lib/utils/cn';

/** A name of up to 64 characters takes a second line instead of leaving the dialog of a phone. */
const WRAPPING_BUTTON =
    'h-auto min-h-8 max-w-full whitespace-normal wrap-anywhere py-1.5 text-start';

interface UseSkillNameButtonProps {
    name: string;
    onUse: (name: string) => void;
    className?: string;
}

/** Takes over the name the server proposed for a refused one. */
export function UseSkillNameButton({ name, onUse, className }: UseSkillNameButtonProps) {
    const t = useTranslations('dashboard.skillPackage');

    return (
        <Button
            type="button"
            variant="secondary"
            size="sm"
            className={cn(WRAPPING_BUTTON, className)}
            onClick={() => onUse(name)}
        >
            {t('useName', { name: isolateLeftToRight(name) })}
        </Button>
    );
}
