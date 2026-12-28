'use client';

import { useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Pause } from 'lucide-react';
import { toast } from 'sonner';
import { AGENT_HALT_NOTE_MAX } from '@ever-works/contracts';
import { pauseAgentWithNoteAction } from '@/app/actions/agents';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

interface Props {
    agent: { id: string; name: string };
    /** Runs in progress right now. They finish, unless the person asks for a stop. */
    inFlightCount: number;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onPaused: () => void;
}

/** Pauses an Agent and records why, so the next person does not have to guess. */
export function AgentPauseDialog({ agent, inFlightCount, open, onOpenChange, onPaused }: Props) {
    const t = useTranslations('dashboard.agentsPage.pause');
    const tToast = useTranslations('dashboard.agentsPage.settings.toast');
    const [note, setNote] = useState('');
    const [stopInFlight, setStopInFlight] = useState(false);
    const [isPausing, setIsPausing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const hasRunInFlight = inFlightCount > 0;

    const close = () => {
        if (isPausing) return;
        setError(null);
        onOpenChange(false);
    };

    const pause = async () => {
        if (isPausing) return;
        setIsPausing(true);
        setError(null);
        try {
            const result = await pauseAgentWithNoteAction(agent.id, {
                note: note.trim(),
                stopInFlight: hasRunInFlight && stopInFlight,
            });
            if (!result.ok) {
                setError(t(result.reason));
                return;
            }
            if (result.alreadyPaused) toast.info(t('alreadyPaused'));
            else toast.success(tToast('paused'));
            setNote('');
            setStopInFlight(false);
            onOpenChange(false);
            onPaused();
        } catch {
            setError(t('failed'));
        } finally {
            setIsPausing(false);
        }
    };

    const confirmFromKeyboard = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        const isConfirm = event.key === 'Enter' && (event.metaKey || event.ctrlKey);
        if (!isConfirm) return;
        event.preventDefault();
        void pause();
    };

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <div className="flex items-start gap-3">
                        <div className="shrink-0 w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
                            <Pause className="w-4 h-4 text-primary" aria-hidden />
                        </div>
                        <div className="min-w-0">
                            <DialogTitle className="text-sm font-medium break-words text-text dark:text-text-dark">
                                {t('title', { name: agent.name })}
                            </DialogTitle>
                            <DialogDescription>{t('explainer')}</DialogDescription>
                        </div>
                    </div>
                </DialogHeader>

                <div className="space-y-3">
                    <Textarea
                        autoFocus
                        rows={3}
                        dir="auto"
                        label={t('noteLabel')}
                        placeholder={t('notePlaceholder')}
                        value={note}
                        maxLength={AGENT_HALT_NOTE_MAX}
                        onChange={(event) => setNote(event.target.value)}
                        onKeyDown={confirmFromKeyboard}
                        disabled={isPausing}
                        helperText={t('noteCounter', {
                            used: note.length,
                            max: AGENT_HALT_NOTE_MAX,
                        })}
                        data-testid="agent-pause-note-input"
                    />
                    {hasRunInFlight ? (
                        <div className="space-y-2">
                            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                                {t('inFlight', { count: inFlightCount })}
                            </p>
                            <Checkbox
                                label={t('stopInFlight')}
                                checked={stopInFlight}
                                onChange={(event) => setStopInFlight(event.target.checked)}
                                disabled={isPausing}
                                data-testid="agent-pause-stop-in-flight"
                            />
                        </div>
                    ) : null}
                    {error ? (
                        <p role="alert" className="text-xs text-danger">
                            {error}
                        </p>
                    ) : null}
                </div>

                <DialogFooter>
                    <Button variant="secondary" size="sm" onClick={close} disabled={isPausing}>
                        {t('cancel')}
                    </Button>
                    <Button
                        size="sm"
                        onClick={pause}
                        loading={isPausing}
                        data-testid="agent-pause-confirm"
                    >
                        {t('confirm')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
