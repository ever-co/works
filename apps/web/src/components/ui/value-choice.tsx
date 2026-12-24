import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

export interface ChoiceProps {
    choices: readonly number[];
    disabled: boolean;
    onChoose: (value: number) => void;
}

interface ValueChoiceProps extends ChoiceProps {
    question: string;
    textOf: (value: number) => string;
    testId: string;
}

/** Below a field for a number: asks which of the two is meant and takes the one that is clicked. */
export function ValueChoice({
    choices,
    disabled,
    onChoose,
    question,
    textOf,
    testId,
}: ValueChoiceProps) {
    const questionRef = useRef<HTMLDivElement>(null);

    // The scroll margin below brings along the field, which stands right above the question.
    useEffect(() => {
        questionRef.current?.scrollIntoView?.({ block: 'nearest' });
    }, [choices]);

    if (choices.length === 0) return null;

    return (
        <div ref={questionRef} role="alert" className="scroll-mt-28 space-y-2" data-testid={testId}>
            <p className="text-sm text-text dark:text-text-dark">{question}</p>
            <div className="flex flex-wrap gap-2">
                {choices.map((value) => (
                    <Button
                        key={value}
                        size="sm"
                        variant="secondary"
                        disabled={disabled}
                        onClick={() => onChoose(value)}
                    >
                        {textOf(value)}
                    </Button>
                ))}
            </div>
        </div>
    );
}
