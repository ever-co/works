'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
    ArrowDown,
    ArrowUp,
    KeyRound,
    MoreHorizontal,
    Pause,
    Pencil,
    Play,
    RefreshCw,
    Trash2,
} from 'lucide-react';
import type { ModelAccountView } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useRelativeTimeText } from '@/components/ui/show-datetime';
import { ModelAccountHealthBadge } from './ModelAccountHealthBadge';

export type ModelAccountRowAction =
    'moveUp' | 'moveDown' | 'check' | 'rename' | 'replaceKey' | 'togglePause' | 'remove';

interface ModelAccountRowProps {
    account: ModelAccountView;
    isFirst: boolean;
    isLast: boolean;
    /** The account the next call of this provider uses. */
    isInUse: boolean;
    /** False when the provider is not installed: a key can be neither checked nor replaced then. */
    hasProvider: boolean;
    disabled: boolean;
    onAction: (action: ModelAccountRowAction) => void;
}

export function ModelAccountRow({
    account,
    isFirst,
    isLast,
    isInUse,
    hasProvider,
    disabled,
    onAction,
}: ModelAccountRowProps) {
    const t = useTranslations('dashboard.settings.models');
    const relativeTimeText = useRelativeTimeText();
    const isOutOfService = account.health === 'invalid' || account.health === 'expired';
    const needsNewKey = isOutOfService && hasProvider;
    const isPaused = !account.enabled;
    const checkedText = relativeTimeText(account.lastCheckedAt);
    const usedText = relativeTimeText(account.lastUsedAt);

    return (
        <li
            className="flex items-start gap-3 p-4"
            data-testid={`model-account-${account.id}`}
            data-position={account.position}
        >
            <span
                className="mt-0.5 w-5 shrink-0 text-sm tabular-nums text-text-muted dark:text-text-muted-dark"
                aria-hidden="true"
            >
                {account.position}
            </span>
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span
                        dir="auto"
                        className="min-w-0 break-words text-sm font-medium text-text dark:text-text-dark"
                    >
                        {account.label}
                    </span>
                    <ModelAccountHealthBadge account={account} />
                    {isInUse && (
                        <span className="text-xs text-text-muted dark:text-text-muted-dark">
                            {t('row.inUse')}
                        </span>
                    )}
                </div>
                <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-text-muted dark:text-text-muted-dark">
                    {account.lastCheckedAt && (
                        <span>{checkedText && t('row.checked', { when: checkedText })}</span>
                    )}
                    {account.lastUsedAt ? (
                        <span>{usedText && t('row.used', { when: usedText })}</span>
                    ) : (
                        <span>{t('row.neverUsed')}</span>
                    )}
                </p>
                {needsNewKey && (
                    <Button
                        variant="ghost"
                        size="sm"
                        className="mt-2 border border-border dark:border-border-dark"
                        disabled={disabled}
                        onClick={() => onAction('replaceKey')}
                        data-testid={`model-account-reconnect-${account.id}`}
                    >
                        <KeyRound className="h-3.5 w-3.5" />
                        {t('actions.replaceKey')}
                    </Button>
                )}
            </div>
            <div className="shrink-0">
                <DropdownMenu>
                    <DropdownMenuTrigger
                        className="h-8 w-8 rounded-md text-text-muted transition-colors hover:bg-surface-secondary hover:text-text disabled:cursor-not-allowed disabled:opacity-50 dark:text-text-muted-dark dark:hover:bg-surface-secondary-dark dark:hover:text-text-dark"
                        aria-label={t('row.menu', { name: account.label })}
                        disabled={disabled}
                    >
                        <MoreHorizontal className="h-4 w-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-[11rem]">
                        <RowMenuItem
                            icon={<ArrowUp className="h-3.5 w-3.5" />}
                            disabled={isFirst}
                            onClick={() => onAction('moveUp')}
                        >
                            {t('actions.moveUp')}
                        </RowMenuItem>
                        <RowMenuItem
                            icon={<ArrowDown className="h-3.5 w-3.5" />}
                            disabled={isLast}
                            onClick={() => onAction('moveDown')}
                        >
                            {t('actions.moveDown')}
                        </RowMenuItem>
                        <DropdownMenuSeparator />
                        {hasProvider && (
                            <RowMenuItem
                                icon={<RefreshCw className="h-3.5 w-3.5" />}
                                disabled={isPaused}
                                onClick={() => onAction('check')}
                            >
                                {t('actions.check')}
                            </RowMenuItem>
                        )}
                        <RowMenuItem
                            icon={<Pencil className="h-3.5 w-3.5" />}
                            onClick={() => onAction('rename')}
                        >
                            {t('actions.rename')}
                        </RowMenuItem>
                        {hasProvider && (
                            <RowMenuItem
                                icon={<KeyRound className="h-3.5 w-3.5" />}
                                onClick={() => onAction('replaceKey')}
                            >
                                {t('actions.replaceKey')}
                            </RowMenuItem>
                        )}
                        {isPaused ? (
                            <RowMenuItem
                                icon={<Play className="h-3.5 w-3.5" />}
                                onClick={() => onAction('togglePause')}
                            >
                                {t('actions.resume')}
                            </RowMenuItem>
                        ) : (
                            <RowMenuItem
                                icon={<Pause className="h-3.5 w-3.5" />}
                                onClick={() => onAction('togglePause')}
                            >
                                {t('actions.pause')}
                            </RowMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <RowMenuItem
                            icon={<Trash2 className="h-3.5 w-3.5" />}
                            className="text-danger"
                            onClick={() => onAction('remove')}
                        >
                            {t('actions.remove')}
                        </RowMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </li>
    );
}

interface RowMenuItemProps {
    icon: ReactNode;
    children: ReactNode;
    disabled?: boolean;
    className?: string;
    onClick: () => void;
}

function RowMenuItem({ icon, children, disabled, className, onClick }: RowMenuItemProps) {
    return (
        <DropdownMenuItem onClick={onClick} disabled={disabled} className={className}>
            <span className="me-2 inline-flex">{icon}</span>
            {children}
        </DropdownMenuItem>
    );
}
