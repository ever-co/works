'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { raiseAgentTimeLimitAction } from '@/app/actions/agents';
import {
    longerTimeLimits,
    timeLimitInForce,
    type AgentTimeLimit,
    type RaiseTimeLimitResult,
    type TimedRunKind,
} from '@/components/agents/agent-time-limit.shared';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { useTimeLimitText } from '@/lib/hooks/use-time-limit-text';

interface Props {
    agentId: string;
    agentName: string;
    kind: TimedRunKind;
    limit: AgentTimeLimit;
    isOpen: boolean;
    onClose: () => void;
    onChanged: (seconds: number) => void;
}

/** Asks before an Agent gets more time, and says what it applies to. */
export function RaiseTimeLimitDialog({
    agentId,
    agentName,
    kind,
    limit,
    isOpen,
    onClose,
    onChanged,
}: Props) {
    const t = useTranslations('dashboard.runsPage.receipt.timeLimit');
    const limitText = useTimeLimitText();
    const steps = longerTimeLimits(limit, kind);
    const [chosen, setChosen] = useState<number | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const isOnOffer = chosen !== null && steps.includes(chosen);
    const target = isOnOffer ? chosen : steps[0];
    const inForce = limitText(timeLimitInForce(limit, kind));
    const isDefault = limit.ownSeconds === null;

    const finish = (result: RaiseTimeLimitResult) => {
        if (result.status === 'failed') {
            toast.error(t('failed'));
            return;
        }
        const values = { agent: agentName, limit: limitText(result.seconds) };
        if (result.status === 'raised') toast.success(t('raised', values));
        else toast.info(t('unchanged', values));
        onClose();
        onChanged(result.seconds);
    };

    const raise = async () => {
        setIsSaving(true);
        try {
            finish(await raiseAgentTimeLimitAction(agentId, kind, target));
        } catch {
            toast.error(t('failed'));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-md">
                <DialogTitle className="text-base font-semibold text-text dark:text-text-dark break-words">
                    {t('dialogTitle', { agent: agentName })}
                </DialogTitle>
                <dl className="mt-4 grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 text-sm text-text dark:text-text-dark">
                    <dt className="text-text-secondary dark:text-text-secondary-dark">
                        {t('now')}
                    </dt>
                    <dd data-testid="raise-time-limit-now">
                        {isDefault ? t('isDefault', { limit: inForce }) : inForce}
                    </dd>
                    <dt className="text-text-secondary dark:text-text-secondary-dark">
                        {t('after')}
                    </dt>
                    <dd>
                        <Select
                            value={String(target)}
                            onValueChange={(value) => setChosen(Number(value))}
                            size="sm"
                            className="w-40"
                            disabled={isSaving}
                            aria-label={t('after')}
                            data-testid="raise-time-limit-choice"
                        >
                            {steps.map((step) => (
                                <option key={step} value={String(step)}>
                                    {limitText(step)}
                                </option>
                            ))}
                        </Select>
                    </dd>
                </dl>
                <DialogDescription className="mt-4">{t('scope')}</DialogDescription>
                <DialogFooter>
                    <Button variant="ghost" size="sm" onClick={onClose} disabled={isSaving}>
                        {t('cancel')}
                    </Button>
                    <Button
                        size="sm"
                        onClick={raise}
                        loading={isSaving}
                        data-testid="raise-time-limit-confirm"
                    >
                        {t('confirm', { limit: limitText(target) })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
