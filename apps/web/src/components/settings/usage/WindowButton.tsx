import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';

interface WindowButtonProps {
    isChosen: boolean;
    testId: string;
    onClick: () => void;
    children: React.ReactNode;
}

const CHOSEN = { variant: 'primary', border: 'border-transparent' } as const;
const OTHER = { variant: 'ghost', border: 'border-border dark:border-border-dark' } as const;

function lookOf(isChosen: boolean) {
    if (isChosen) return CHOSEN;
    return OTHER;
}

/** One time window of the Usage & Credits tabs. Only the chosen one is filled. */
export function WindowButton({ isChosen, testId, onClick, children }: WindowButtonProps) {
    const look = lookOf(isChosen);
    return (
        <Button
            variant={look.variant}
            className={cn('border px-3 py-1 text-xs', look.border)}
            data-testid={testId}
            aria-pressed={isChosen}
            onClick={onClick}
        >
            {children}
        </Button>
    );
}
