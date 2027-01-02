'use client';

import { useDateTimeText, useRelativeTimeText } from '@/components/ui/show-datetime';
import { useMounted } from '@/lib/hooks/use-mounted';

const STACKED_DATE: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
};

const STACKED_TIME: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
};

export function ActivityTimestamp({
    value,
    variant = 'absolute',
    className,
}: {
    value: string;
    variant?: 'absolute' | 'relative' | 'stacked';
    className?: string;
}) {
    const mounted = useMounted();
    const dateTimeText = useDateTimeText();
    const relativeTimeText = useRelativeTimeText();

    if (!mounted || Number.isNaN(new Date(value).getTime())) {
        return <time dateTime={value} className={className} />;
    }

    const absoluteValue = dateTimeText(value);

    return (
        <time
            dateTime={value}
            title={variant === 'relative' ? absoluteValue : undefined}
            className={className}
        >
            {variant === 'relative' ? (
                relativeTimeText(value)
            ) : variant === 'stacked' ? (
                <span className="inline-flex flex-col leading-4 whitespace-nowrap">
                    <span>{dateTimeText(value, STACKED_DATE)}</span>
                    <span>{dateTimeText(value, STACKED_TIME)}</span>
                </span>
            ) : (
                absoluteValue
            )}
        </time>
    );
}
