'use client';

import { useTranslations } from 'next-intl';
import { RosterStep } from '@/components/onboarding/steps/RosterStep';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';

interface RosterSetupDialogProps {
    open: boolean;
    onClose: () => void;
}

/**
 * AW-20: the setup wizard's "Your agents" step outside the wizard, for a
 * person who skipped it. The step is the same one, with its progress and its
 * introduction.
 */
export function RosterSetupDialog({ open, onClose }: RosterSetupDialogProps) {
    const t = useTranslations('dashboard.getSetUp');

    return (
        <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent className="max-w-3xl">
                <DialogTitle className="sr-only">{t('milestones.meetAgents.title')}</DialogTitle>
                <RosterStep onLeave={onClose} />
                <DialogFooter>
                    <Button variant="ghost" size="sm" onClick={onClose}>
                        {t('close')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
